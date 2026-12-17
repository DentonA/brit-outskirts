// node --import tsx harness/cli/package-scan.ts --holdout <holdout-repo> [--c <package-dir>]... [--b <package-dir>]... [--controls <group-C-package>]
//
// ISO-02-ALT layer D, R6: composition scan of context packages against production source and the holdout
// (harness/core/package-scan.ts). The expected group of each package is given on the command line (--c / --b),
// independently of the package; its manifest's sourceAccess must agree (B = true, C = false), else FAIL. The scan
// verdict uses the expected group, never the manifest. Holdout references: tracked files and untracked files that
// are not ignored; any listed file that cannot be read makes the references incomplete (FAIL).
// Output: counts and package-relative paths only. The holdout path is an argument and is never printed, nor is
// any holdout file name, holdout content or fragment text. --controls: three contaminated copies of a group C
// package in the system temp folder (removed afterwards); each must be caught.
import { execFileSync } from "node:child_process";
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { contaminatedControls, digestsOf, holdoutRefs, packageVerdict, refsComplete, repoHashes, scanPackage, sourceRefs } from "../core/package-scan.ts";

const args = process.argv.slice(2);
const opt = (n: string) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
const holdout = opt("--holdout"), controlPkg = opt("--controls");
const expected: { pkg: string; group: "B" | "C" }[] = args.flatMap((a, i) => (a === "--c" || a === "--b") && args[i + 1] ? [{ pkg: args[i + 1]!, group: a === "--b" ? "B" as const : "C" as const }] : []);
const known = new Set(["--holdout", "--controls", "--c", "--b"]);
const stray = args.filter((a, i) => !known.has(a) && !known.has(args[i - 1] ?? ""));
if (!holdout || stray.length || (!expected.length && !controlPkg)) {
  console.error("usage: package-scan.ts --holdout <holdout-repo> [--c <package-dir>]... [--b <package-dir>]... [--controls <group-C-package>] (each package needs its expected group)");
  process.exit(2);
}

const git = (cwd: string, extra: string[]) => execFileSync("git", ["-C", cwd, "ls-files", "-z", ...extra], { encoding: "utf8", maxBuffer: 64 << 20 }).split("\0").filter(Boolean);
const tracked = git(".", []);
const src = sourceRefs(".", tracked);
const holdTracked = git(holdout, []), holdUntracked = git(holdout, ["--others", "--exclude-standard"]);
const listed = [...holdTracked, ...holdUntracked];
const repo = repoHashes(".", tracked);
const hold = holdoutRefs(holdout, listed, repo);
const refs = { srcFiles: src.files, srcFragments: src.fragments.length, holdoutListedTracked: holdTracked.length, holdoutListedUntracked: holdUntracked.length,
  holdoutFiles: hold.files, holdoutExcludedShared: hold.excludedShared, holdoutExcludedEmpty: hold.excludedEmpty, holdoutUnreadable: hold.unreadable, repoUnreadable: repo.unreadable };
const refProblems = refsComplete(src, hold, repo.unreadable);
if (refProblems.length) { console.log(JSON.stringify({ refs, verdict: "FAIL", problems: refProblems }, null, 2)); process.exit(1); }

let ok = true;
const results = expected.map(({ pkg: p, group }) => {
  const m = JSON.parse(readFileSync(join(p, "context-manifest.json"), "utf8")) as { feature?: unknown; sourceAccess?: unknown; packageDigest?: unknown };
  const scan = scanPackage(resolve(p), src, hold);
  const v = packageVerdict(scan, group === "B");
  const problems = [...v.problems];
  // The manifest is the package's own claim: it must agree with the expected group, it never decides it.
  if (m.sourceAccess !== (group === "B")) problems.unshift(`manifest sourceAccess ${JSON.stringify(m.sourceAccess)} does not match the expected group ${group}`);
  ok &&= problems.length === 0;
  return { package: p, feature: m.feature, packageDigest: m.packageDigest, expectedGroup: group, manifestSourceAccess: m.sourceAccess, files: scan.files,
    unexpected: scan.unexpected.length, srcHashHits: scan.srcHashHits.length, fragmentHitFiles: scan.fragmentHits.length, holdoutHashHits: scan.holdoutHashHits.length,
    verdict: problems.length ? "FAIL" : "PASS", problems };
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
