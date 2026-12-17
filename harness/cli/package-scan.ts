// node --import tsx harness/cli/package-scan.ts --holdout <holdout-repo> <package-dir>... [--controls <group-C-package>]
//
// ISO-02-ALT layer D, R6: composition scan of context packages against production source and the holdout
// (harness/core/package-scan.ts). The group of each package comes from its context-manifest.json (sourceAccess).
// Output: counts and package-relative paths only. The holdout path is an argument and is never printed, nor is
// any holdout file name, holdout content or fragment text. --controls: three contaminated copies of a group C
// package in the system temp folder (removed afterwards); each must be caught.
import { execFileSync } from "node:child_process";
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { contaminatedControls, digestsOf, holdoutRefs, packageVerdict, repoHashes, scanPackage, sourceRefs } from "../core/package-scan.ts";

const args = process.argv.slice(2);
const opt = (n: string) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
const holdout = opt("--holdout"), controlPkg = opt("--controls");
const pkgs = args.filter((a, i) => !a.startsWith("--") && !["--holdout", "--controls"].includes(args[i - 1] ?? ""));
if (!holdout || (!pkgs.length && !controlPkg)) { console.error("usage: package-scan.ts --holdout <holdout-repo> <package-dir>... [--controls <group-C-package>]"); process.exit(2); }

const ls = (cwd: string) => execFileSync("git", ["-C", cwd, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 64 << 20 }).split("\0").filter(Boolean);
const tracked = ls(".");
const src = sourceRefs(".", tracked);
const listed = ls(holdout);
const hold = holdoutRefs(holdout, listed, repoHashes(".", tracked));
const refs = { srcFiles: src.files, srcFragments: src.fragments.length, holdoutFiles: hold.files, holdoutExcludedShared: hold.excludedShared, holdoutExcludedEmpty: hold.excludedEmpty };
if (!src.files || !src.fragments.length || !hold.files) { console.log(JSON.stringify({ refs, verdict: "FAIL", problem: "empty references" }, null, 2)); process.exit(1); }

let ok = true;
const results = pkgs.map((p) => {
  const m = JSON.parse(readFileSync(join(p, "context-manifest.json"), "utf8")) as { feature?: unknown; sourceAccess?: unknown; packageDigest?: unknown };
  if (typeof m.sourceAccess !== "boolean") { ok = false; return { package: p, problem: "manifest has no sourceAccess" }; }
  const scan = scanPackage(resolve(p), src, hold);
  const v = packageVerdict(scan, m.sourceAccess);
  ok &&= v.ok;
  return { package: p, feature: m.feature, packageDigest: m.packageDigest, group: m.sourceAccess ? "B" : "C", files: scan.files,
    srcHashHits: scan.srcHashHits.length, fragmentHitFiles: scan.fragmentHits.length, holdoutHashHits: scan.holdoutHashHits.length,
    verdict: v.ok ? "PASS" : "FAIL", problems: v.problems };
});

let controls: unknown = undefined;
if (controlPkg) {
  const m = JSON.parse(readFileSync(join(controlPkg, "context-manifest.json"), "utf8")) as { sourceAccess?: unknown };
  if (m.sourceAccess !== false) { console.error("--controls needs a group C package (sourceAccess false)"); process.exit(2); }
  // Deterministic samples, never printed: the first src file, the first fragment, the first holdout-only file.
  const srcFile = readFileSync(tracked.filter((f) => f.startsWith("src/")).sort()[0]!);
  const holdoutPath = [...listed].sort().find((f) => { try { const b = readFileSync(join(holdout, f)); return b.length > 0 && digestsOf(b).some((h) => hold.hashes.has(h)); } catch { return false; } });
  if (!holdoutPath) { console.error("no holdout-only file for the control"); process.exit(1); }
  const rs = contaminatedControls(resolve(controlPkg), src, hold, { srcFile, fragment: src.fragments[0]!, holdoutFile: readFileSync(join(holdout, holdoutPath)) }, tmpdir(), {
    cp: (a, b) => cpSync(a, b, { recursive: true }), mkdtemp: (p) => mkdtempSync(p), rm: (p) => rmSync(p, { recursive: true, force: true }),
    write: (p, b) => writeFileSync(p, b), append: (p, t) => appendFileSync(p, t), mkdir: (p) => mkdirSync(p, { recursive: true }),
  });
  ok &&= rs.every((r) => r.caught);
  controls = rs.map((r) => ({ ...r, verdict: r.caught ? "CAUGHT" : "MISSED" }));
}
console.log(JSON.stringify({ refs, packages: results, controls, verdict: ok ? "PASS" : "FAIL" }, null, 2));
process.exit(ok ? 0 : 1);
