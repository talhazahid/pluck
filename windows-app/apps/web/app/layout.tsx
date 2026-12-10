import { APP_NAME } from "@pluck/shared";
import type { ReactNode } from "react";
import "@pluck/tokens/styles.css";
import "@pluck/ui/styles.css";

export const metadata = { title: APP_NAME };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
