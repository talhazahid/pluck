import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import {
  MAX_SNAPSHOT_BYTES,
  profileSchema,
  snapshotSchema,
  storedSourceSchema,
  type LibrarySnapshot,
} from "@pluck/shared";

const diskSchema = z.object({
  connection: z
    .object({
      profile: profileSchema,
      hash: z.string().regex(/^[a-f0-9]{64}$/),
    })
    .nullable(),
  sources: z.array(storedSourceSchema).max(40),
});
type DiskState = z.infer<typeof diskSchema>;

export async function readSnapshot(path: string) {
  if ((await stat(path)).size > MAX_SNAPSHOT_BYTES)
    throw new Error("This library snapshot is too large.");
  try {
    return snapshotSchema.parse(JSON.parse(await readFile(path, "utf8")));
  } catch {
    throw new Error("Select a valid Pluck library snapshot.");
  }
}

export class LibraryStore {
  private data: DiskState = { connection: null, sources: [] };
  private pending = Promise.resolve();

  constructor(
    private readonly path: string,
    private readonly onChange: () => void,
  ) {}

  async load() {
    try {
      this.data = diskSchema.parse(
        JSON.parse(await readFile(this.path, "utf8")),
      );
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }

  get connection() {
    return this.data.connection;
  }
  get sources() {
    return this.data.sources;
  }

  setConnection(connection: DiskState["connection"]) {
    return this.update((current) => ({ ...current, connection }));
  }

  save(snapshot: LibrarySnapshot, expectedHash?: string) {
    const syncedAt = new Date().toISOString();
    return this.update((current) => {
      if (expectedHash && current.connection?.hash !== expectedHash)
        throw new Error("Figma was disconnected. Pair the plugin again.");
      const sources = current.sources.filter(
        (source) => source.snapshot.source.key !== snapshot.source.key,
      );
      if (sources.length === 40)
        throw new Error("This workspace has reached its 40-library limit.");
      const next = {
        ...current,
        sources: [{ snapshot, syncedAt }, ...sources],
      };
      if (Buffer.byteLength(JSON.stringify(next)) > 64 * 1024 * 1024)
        throw new Error("This workspace has reached its local storage limit.");
      return next;
    }).then(() => ({ count: snapshot.items.length, syncedAt }));
  }

  private update(mutate: (current: DiskState) => DiskState) {
    const operation = this.pending.then(async () => {
      const next = mutate(this.data);
      await mkdir(dirname(this.path), { recursive: true });
      await writeFile(`${this.path}.tmp`, JSON.stringify(next), {
        mode: 0o600,
      });
      await rename(`${this.path}.tmp`, this.path);
      this.data = next;
      this.onChange();
    });
    this.pending = operation.catch(() => {});
    return operation;
  }
}
