import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import {
  MAX_SNAPSHOT_BYTES,
  heartbeatOutputSchema,
  SYNC_HOST,
  SYNC_PORT,
  pairInputSchema,
  pairOutputSchema,
  pairTicketSchema,
  snapshotSchema,
  syncErrorSchema,
  syncOutputSchema,
  tokenSchema,
} from "@pluck/shared";
import { LibraryStore } from "./library-store";

class BridgeError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const sha256 = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const sameSecret = (a: string, b: string) =>
  timingSafeEqual(Buffer.from(a), Buffer.from(b));
const allowedOrigins = new Set([
  "null",
  "https://www.figma.com",
  "https://figma.com",
]);

async function readJson(request: IncomingMessage, limit: number) {
  if (
    !request.headers["content-type"]
      ?.toLowerCase()
      .startsWith("application/json")
  ) {
    request.resume();
    throw new BridgeError(415, "CONTENT_TYPE", "Send a JSON request.");
  }
  if (Number(request.headers["content-length"]) > limit) {
    request.resume();
    throw new BridgeError(
      413,
      "TOO_LARGE",
      "The library snapshot is too large.",
    );
  }
  return new Promise<unknown>((resolve, reject) => {
    let length = 0;
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => {
      length += chunk.length;
      if (length <= limit) chunks.push(chunk);
      else
        reject(
          new BridgeError(
            413,
            "TOO_LARGE",
            "The library snapshot is too large.",
          ),
        );
    });
    request.once("error", reject);
    request.once("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(
          new BridgeError(
            400,
            "INVALID_JSON",
            "The request contains invalid JSON.",
          ),
        );
      }
    });
  });
}

function respond(response: ServerResponse, status: number, data?: unknown) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(data === undefined ? undefined : JSON.stringify(data));
}

export class FigmaBridge {
  private lastSeen = 0;
  private presenceTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly instance = randomBytes(16).toString("hex");
  private ticket: { code: string; expires: number } | null = null;
  private buckets = new Map<string, { reset: number; count: number }>();
  private server = createServer(
    { requestTimeout: 30_000, maxHeaderSize: 8_192 },
    (req, res) => {
      void this.dispatch(req, res);
    },
  );
  private ipv6Server = createServer(
    { requestTimeout: 30_000, maxHeaderSize: 8_192 },
    (req, res) => {
      void this.dispatch(req, res);
    },
  );
  constructor(
    private readonly store: LibraryStore,
    private readonly onPresenceChange: () => void = () => {},
  ) {
    this.server.maxConnections = 24;
    this.ipv6Server.maxConnections = 24;
  }

  async start(port = SYNC_PORT) {
    const listen = (
      server: typeof this.server,
      host: string,
      listenPort: number,
    ) =>
      new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(listenPort, host, () => {
          server.off("error", reject);
          resolve();
        });
      });
    await listen(this.server, SYNC_HOST, port);
    const address = this.server.address();
    const actualPort =
      typeof address === "object" && address ? address.port : port;
    try {
      await listen(this.ipv6Server, "::1", actualPort);
    } catch (error) {
      if (
        !["EAFNOSUPPORT", "EADDRNOTAVAIL"].includes(
          (error as NodeJS.ErrnoException).code ?? "",
        )
      ) {
        this.close();
        throw error;
      }
    }
    return actualPort;
  }

  close() {
    if (this.presenceTimer) clearTimeout(this.presenceTimer);
    for (const server of [this.server, this.ipv6Server]) {
      if (server.listening) {
        server.close();
        server.closeAllConnections();
      }
    }
  }

  pair() {
    const expires = Date.now() + 5 * 60_000;
    this.ticket = {
      code: randomBytes(4).toString("hex").toUpperCase(),
      expires,
    };
    this.buckets.delete("pair");
    return pairTicketSchema.parse({
      code: this.ticket.code,
      expiresAt: new Date(expires).toISOString(),
    });
  }

  async disconnect() {
    this.ticket = null;
    this.lastSeen = 0;
    if (this.presenceTimer) clearTimeout(this.presenceTimer);
    await this.store.setConnection(null);
  }

  get pluginOnline() {
    return this.lastSeen > 0 && Date.now() - this.lastSeen < 16000;
  }

  private markPresent() {
    const wasOnline = this.pluginOnline;
    this.lastSeen = Date.now();
    if (this.presenceTimer) clearTimeout(this.presenceTimer);
    this.presenceTimer = setTimeout(() => {
      this.lastSeen = 0;
      this.onPresenceChange();
    }, 16000);
    if (!wasOnline) this.onPresenceChange();
  }

  private take(bucket: string, limit: number) {
    const now = Date.now();
    const current = this.buckets.get(bucket);
    if (!current || current.reset <= now)
      this.buckets.set(bucket, { count: 1, reset: now + 60_000 });
    else if (++current.count > limit)
      throw new BridgeError(
        429,
        "RATE_LIMIT",
        "Too many attempts. Wait a minute and try again.",
      );
  }

  private async dispatch(request: IncomingMessage, response: ServerResponse) {
    try {
      const origin = request.headers.origin;
      if (origin && !allowedOrigins.has(origin))
        throw new BridgeError(
          403,
          "ORIGIN",
          "This request must come from the Figma plugin.",
        );
      if (
        !/^(127\.0\.0\.1|localhost):[0-9]{1,5}$/.test(
          request.headers.host ?? "",
        )
      ) {
        throw new BridgeError(403, "HOST", "Use the local Pluck connection.");
      }
      if (origin) {
        response.setHeader("Access-Control-Allow-Origin", origin);
        response.setHeader("Vary", "Origin");
      }
      if (
        request.url !== "/v1/pair" &&
        request.url !== "/v1/library" &&
        request.url !== "/v1/status"
      )
        throw new BridgeError(404, "NOT_FOUND", "Unknown sync route.");
      if (request.method === "OPTIONS") {
        response.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
        response.setHeader(
          "Access-Control-Allow-Headers",
          "Content-Type, Authorization",
        );
        response.setHeader("Access-Control-Allow-Private-Network", "true");
        return respond(response, 204);
      }
      if (request.method !== "POST")
        throw new BridgeError(405, "METHOD", "Use POST for local sync.");
      if (request.url === "/v1/pair") {
        this.take("pair", 12);
        const pair = pairInputSchema.safeParse(await readJson(request, 1024));
        if (!pair.success)
          throw new BridgeError(
            400,
            "PAIR_INPUT",
            "Enter the connection code from Pluck.",
          );
        const ticket = this.ticket;
        if (
          !ticket ||
          ticket.expires <= Date.now() ||
          !sameSecret(ticket.code, pair.data.code)
        ) {
          throw new BridgeError(
            401,
            "BAD_CODE",
            "That code is invalid or has expired. Generate a new code in Pluck.",
          );
        }
        this.ticket = null;
        const token = randomBytes(32).toString("base64url");
        await this.store.setConnection({
          profile: pair.data.profile,
          hash: sha256(token),
        });
        this.markPresent();
        return respond(response, 200, pairOutputSchema.parse({ token }));
      }

      this.take(
        request.url === "/v1/status" ? "status" : "sync",
        request.url === "/v1/status" ? 30 : 24,
      );
      const token = tokenSchema.safeParse(
        request.headers.authorization?.match(/^Bearer (.+)$/)?.[1],
      );
      const connection = this.store.connection;
      if (
        !token.success ||
        !connection ||
        !sameSecret(connection.hash, sha256(token.data))
      ) {
        request.resume();
        throw new BridgeError(
          401,
          "DISCONNECTED",
          "Pair the plugin with Pluck again.",
        );
      }
      if (request.url === "/v1/status") {
        const payload = await readJson(request, 1024);
        if (
          !payload ||
          typeof payload !== "object" ||
          Array.isArray(payload) ||
          Object.keys(payload).length !== 0
        )
          throw new BridgeError(400, "STATUS_INPUT", "Invalid status request.");
        this.markPresent();
        return respond(
          response,
          200,
          heartbeatOutputSchema.parse({ instance: this.instance }),
        );
      }
      const snapshot = snapshotSchema.safeParse(
        await readJson(request, MAX_SNAPSHOT_BYTES),
      );
      if (!snapshot.success)
        throw new BridgeError(
          400,
          "SNAPSHOT",
          "The plugin sent an invalid library snapshot.",
        );
      this.markPresent();
      const result = await this.store.save(snapshot.data, connection.hash);
      respond(response, 200, syncOutputSchema.parse(result));
    } catch (error) {
      const failure =
        error instanceof BridgeError
          ? error
          : new BridgeError(
              500,
              "SYNC",
              "Pluck could not save this library. Check local storage and try again.",
            );
      respond(
        response,
        failure.status,
        syncErrorSchema.parse({
          error: { code: failure.code, message: failure.message },
        }),
      );
    }
  }
}
