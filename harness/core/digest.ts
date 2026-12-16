// Content digests (core). Digests are over content, never over commit ids, so evidence never has to
// name the commit that contains it.
import { createHash } from "node:crypto";

export const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");

/** Order-independent digest of a set of (path, content digest) pairs. Line endings are normalised. */
export function bundleDigest(files: { path: string; content: string | Uint8Array }[]): { digest: string; files: { path: string; sha256: string }[] } {
  const entries = files
    .map((f) => ({ path: f.path.replaceAll("\\", "/"), sha256: sha256(typeof f.content === "string" ? f.content.replace(/\r\n/g, "\n") : f.content) }))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { digest: sha256(entries.map((e) => e.path + "\0" + e.sha256).join("\n")), files: entries };
}
