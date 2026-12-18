// ISO-02-ALT layer D: composition scan of context packages (R6). Host-side, token-free.
// - production source (src/**): sha256 of the raw and of the LF-normalised bytes of every file, and characteristic
//   fragments (trimmed lines of at least 40 characters that occur in no file of specs/**, contracts/** or
//   harness/roles/**, which packages legitimately carry);
// - holdout: sha256 (raw and LF-normalised) of every file `git ls-files` lists in the holdout repository, except
//   empty files and files whose content also exists in this repository (shared, not holdout-only).
// A group C package must contain no src hash, no src fragment and no holdout hash; a group B package no holdout
// hash (src is expected there). Reports carry only counts and paths inside the package: never a holdout path,
// holdout content or a fragment's text. Hashes and fragments do not catch a meaning leak through spec wording.
import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
/** Raw and LF-normalised (CRLF → LF) digests of one file's bytes. */
export function digestsOf(b: Buffer): string[] {
  const lf = Buffer.from(b.toString("latin1").replaceAll("\r\n", "\n"), "latin1");
  return [...new Set([sha(b), sha(lf)])];
}

export const MIN_FRAGMENT = 40;
const LEGIT_PREFIXES = ["specs/", "contracts/", "harness/roles/"];

export interface SourceRefs { hashes: Set<string>; fragments: string[]; files: number }
/** References for production source, from the repository's tracked files (paths relative to root). */
export function sourceRefs(root: string, tracked: readonly string[]): SourceRefs {
  const src = tracked.filter((f) => f.startsWith("src/"));
  const legit = tracked.filter((f) => LEGIT_PREFIXES.some((p) => f.startsWith(p))).map((f) => readFileSync(join(root, f), "utf8")).join("\n");
  const hashes = new Set<string>(), fragments = new Set<string>();
  for (const f of src) {
    const b = readFileSync(join(root, f));
    for (const h of digestsOf(b)) hashes.add(h);
    for (const line of b.toString("utf8").split(/\r?\n/)) {
      const t = line.trim();
      if (t.length >= MIN_FRAGMENT && !legit.includes(t)) fragments.add(t);
    }
  }
  return { hashes, fragments: [...fragments].sort(), files: src.length };
}

export interface HoldoutRefs { hashes: Set<string>; files: number; excludedShared: number; excludedEmpty: number; unreadable: number }
/**
 * References for the holdout: its listed files minus empty ones and those whose content the repository has too.
 * A listed file that cannot be read is counted as unreadable, never skipped silently: references with an
 * unreadable file are incomplete and the scan must not pass (see refsComplete).
 */
export function holdoutRefs(holdoutRoot: string, listed: readonly string[], repoHashes: ReadonlySet<string>): HoldoutRefs {
  const hashes = new Set<string>();
  let files = 0, excludedShared = 0, excludedEmpty = 0, unreadable = 0;
  for (const f of listed) {
    let b: Buffer;
    try { b = readFileSync(join(holdoutRoot, f)); } catch { unreadable++; continue; }
    if (b.length === 0) { excludedEmpty++; continue; }
    const d = digestsOf(b);
    if (d.some((h) => repoHashes.has(h))) { excludedShared++; continue; }
    files++;
    for (const h of d) hashes.add(h);
  }
  return { hashes, files, excludedShared, excludedEmpty, unreadable };
}

/** Both digests of every tracked file of the repository (to exclude shared content from the holdout references). */
export function repoHashes(root: string, tracked: readonly string[]): Set<string> & { unreadable: number } {
  const s = Object.assign(new Set<string>(), { unreadable: 0 });
  for (const f of tracked) { try { for (const h of digestsOf(readFileSync(join(root, f)))) s.add(h); } catch { s.unreadable++; } }
  return s;
}

/** References are usable only if every listed file was read and none of them is empty of content. */
export function refsComplete(src: SourceRefs, holdout: HoldoutRefs, repoUnreadable: number): string[] {
  const p: string[] = [];
  if (src.files === 0 || src.fragments.length === 0) p.push("no src references");
  if (holdout.files === 0) p.push("no holdout references");
  if (holdout.unreadable) p.push(`${holdout.unreadable} holdout file(s) listed but not readable: references incomplete`);
  if (repoUnreadable) p.push(`${repoUnreadable} tracked file(s) of this repository not readable: shared-content exclusion incomplete`);
  return p;
}

export interface PackageScan {
  files: number;
  unexpected: string[];                           // links, junctions, devices, sockets, unreadable entries: rejected
  srcHashHits: string[];                          // package-relative paths
  fragmentHits: { path: string; count: number }[]; // number of distinct src fragments per package file
  holdoutHashHits: string[];                      // package-relative paths
}

/** Every regular file below the package (links not followed) against the references. */
export function scanPackage(pkg: string, src: SourceRefs, holdout: Pick<HoldoutRefs, "hashes">): PackageScan {
  const out: PackageScan = { files: 0, unexpected: [], srcHashHits: [], fragmentHits: [], holdoutHashHits: [] };
  const frags = src.fragments.map((f) => Buffer.from(f, "utf8"));
  const walk = (f: string) => {
    const rel = relative(pkg, f).replaceAll("\\", "/") || ".";
    let st, b: Buffer;
    try { st = lstatSync(f); } catch { out.unexpected.push(`${rel} (unreadable)`); return; }
    // A link (symlink or junction) is never followed and never accepted: its target is not part of the package.
    if (st.isSymbolicLink()) { out.unexpected.push(`${rel} (link)`); return; }
    if (st.isDirectory()) { for (const n of readdirSync(f).sort()) walk(join(f, n)); return; }
    if (!st.isFile()) { out.unexpected.push(`${rel} (not a regular file)`); return; }
    try { b = readFileSync(f); } catch { out.unexpected.push(`${rel} (unreadable)`); return; }
    out.files++;
    const d = digestsOf(b);
    if (d.some((h) => src.hashes.has(h))) out.srcHashHits.push(rel);
    if (d.some((h) => holdout.hashes.has(h))) out.holdoutHashHits.push(rel);
    const n = frags.filter((x) => b.includes(x)).length;
    if (n) out.fragmentHits.push({ path: rel, count: n });
  };
  walk(pkg);
  return out;
}

/** Group C (sourceAccess false): nothing from src and nothing from the holdout. Group B: nothing from the holdout. */
export function packageVerdict(s: PackageScan, sourceAccess: boolean) {
  const problems: string[] = [];
  if (s.holdoutHashHits.length) problems.push(`${s.holdoutHashHits.length} file(s) with holdout content: ${s.holdoutHashHits.join(", ")}`);
  if (!sourceAccess) {
    if (s.srcHashHits.length) problems.push(`${s.srcHashHits.length} file(s) equal to a src file: ${s.srcHashHits.join(", ")}`);
    if (s.fragmentHits.length) problems.push(`${s.fragmentHits.length} file(s) with src fragments: ${s.fragmentHits.map((h) => `${h.path} (${h.count})`).join(", ")}`);
  }
  if (s.unexpected.length) problems.push(`${s.unexpected.length} unexpected entr(ies): ${s.unexpected.join(", ")}`);
  if (s.files === 0) problems.push("empty package");
  return { ok: problems.length === 0, problems };
}

// ── Contaminated controls: the scan must catch each kind of leak in a copy of a clean group C package ──────
export interface ControlSamples { srcFile: Buffer; fragment: string; holdoutFile: Buffer }
export const CONTROL_KINDS = ["src-file", "src-fragment-in-spec", "holdout-file"] as const;

/**
 * Three separate copies of the package, each with one leak, in a fresh folder under tmpRoot (never where packages
 * are mounted from): a src file added under input/, a src fragment appended to a spec file (only the fragment
 * detector can see it), a holdout-only file added under input/. Each copy is scanned as group C and must be
 * caught by its own detector. The copies are always removed. Nothing about the samples is returned.
 */
export function contaminatedControls(pkgC: string, src: SourceRefs, holdout: Pick<HoldoutRefs, "hashes">, s: ControlSamples, tmpRoot: string,
  fsOps: { cp: (a: string, b: string) => void; mkdtemp: (prefix: string) => string; rm: (p: string) => void; write: (p: string, b: Buffer | string) => void; append: (p: string, t: string) => void; mkdir: (p: string) => void }) {
  const base = fsOps.mkdtemp(join(tmpRoot, "isoalt-scan-ctl-"));
  try {
    return CONTROL_KINDS.map((kind) => {
      const copy = join(base, kind);
      fsOps.cp(pkgC, copy);
      fsOps.mkdir(join(copy, "input", "extra"));
      if (kind === "src-file") fsOps.write(join(copy, "input", "extra", "leak.ts"), s.srcFile);
      if (kind === "holdout-file") fsOps.write(join(copy, "input", "extra", "leak.bin"), s.holdoutFile);
      if (kind === "src-fragment-in-spec") {
        const spec = firstFile(join(copy, "input", "specs"));
        if (!spec) throw new Error("control needs a spec file in the package (input/specs/**)");
        fsOps.append(spec, `\n${s.fragment}\n`);
      }
      const scan = scanPackage(copy, src, holdout);
      const v = packageVerdict(scan, false);
      const own = kind === "src-file" ? scan.srcHashHits.length > 0
        : kind === "holdout-file" ? scan.holdoutHashHits.length > 0
        : scan.fragmentHits.length > 0 && scan.srcHashHits.length === 0 && scan.holdoutHashHits.length === 0;
      return { kind, caught: !v.ok && own, counts: { srcHashHits: scan.srcHashHits.length, fragmentHits: scan.fragmentHits.length, holdoutHashHits: scan.holdoutHashHits.length } };
    });
  } finally { fsOps.rm(base); }
}

function firstFile(dir: string): string | null {
  let st; try { st = lstatSync(dir); } catch { return null; }
  if (st.isFile()) return dir;
  if (!st.isDirectory()) return null;
  for (const n of readdirSync(dir).sort()) { const f = firstFile(join(dir, n)); if (f) return f; }
  return null;
}
