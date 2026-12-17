// Host-side redaction of the real model token (R-TOKEN). Shared by the run (harness/cli/isolated.ts) and the
// process sampler (harness/cli/proc-sampler.ts), so that nothing the harness writes to disk carries the token:
// text is redacted in memory before it is written; files the container left are redacted in place, names included.
// Only the exact token string is replaced (transformed copies, e.g. base64, are out of scope).
import { existsSync, lstatSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

export const REDACTED = "[REDACTED:CLAUDE_CODE_OAUTH_TOKEN]";
/** File names cannot hold ":" or "[" on Windows: the marker used inside a redacted file or folder name. */
export const REDACTED_NAME = "REDACTED_TOKEN";

function replaceAll(buf: Buffer, secret: Buffer, by: Buffer): { out: Buffer; count: number } {
  const parts: Buffer[] = []; let at = 0, count = 0;
  for (let i = buf.indexOf(secret); i !== -1; i = buf.indexOf(secret, at)) { parts.push(buf.subarray(at, i), by); at = i + secret.length; count++; }
  return count ? { out: Buffer.concat([...parts, buf.subarray(at)]), count } : { out: buf, count };
}

export function redactText(text: string, secret: string): { text: string; count: number } {
  const r = replaceAll(Buffer.from(text, "utf8"), Buffer.from(secret, "utf8"), Buffer.from(REDACTED));
  return { text: r.count ? r.out.toString("utf8") : text, count: r.count };
}

/**
 * Byte-level, in place, every regular file below dir (symlinks are not followed). A file or folder whose NAME holds
 * the token is renamed first (token → REDACTED_NAME), so neither the disk nor the returned paths keep it. Returns the
 * entries changed: path (already redacted), occurrences replaced (content and name), renamed if the name changed.
 */
export function redactTree(dir: string, secret: string, base = dir): { path: string; count: number; renamed?: true }[] {
  const changed: { path: string; count: number; renamed?: true }[] = [];
  const s = Buffer.from(secret, "utf8"), by = Buffer.from(REDACTED);
  for (const name of readdirSync(dir)) {
    let f = join(dir, name), nameCount = 0;
    if (name.includes(secret)) {
      nameCount = name.split(secret).length - 1;
      const clean = name.split(secret).join(REDACTED_NAME);
      let target = join(dir, clean);
      for (let k = 2; existsSync(target); k++) target = join(dir, `${clean}-${k}`);
      renameSync(f, target); f = target;
    }
    const path = relative(base, f).replaceAll("\\", "/");
    const st = lstatSync(f);
    if (nameCount) changed.push({ path, count: nameCount, renamed: true });
    if (st.isSymbolicLink()) continue;
    if (st.isDirectory()) { changed.push(...redactTree(f, secret, base)); continue; }
    if (!st.isFile()) continue;
    const r = replaceAll(readFileSync(f), s, by);
    if (!r.count) continue;
    writeFileSync(f, r.out);
    const done = nameCount ? changed.at(-1)! : undefined;
    if (done) done.count += r.count; else changed.push({ path, count: r.count });
  }
  return changed;
}
