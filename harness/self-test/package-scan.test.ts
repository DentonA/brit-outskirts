// ISO-02-ALT layer D, R6: composition scan of context packages (harness/core/package-scan.ts, CLI package-scan.ts).
// Synthetic repository, holdout and packages in the system temp folder; nothing real is read except, in PSCAN-05,
// this repository's own tracked files (the CLI's source references).
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { contaminatedControls, digestsOf, holdoutRefs, MIN_FRAGMENT, packageVerdict, repoHashes, scanPackage, sourceRefs } from "../core/package-scan.ts";

const root = mkdtempSync(join(tmpdir(), "pscan-"));
after(() => rmSync(root, { recursive: true, force: true }));
const put = (base: string, rel: string, body: string | Buffer) => { mkdirSync(dirname(join(base, rel)), { recursive: true }); writeFileSync(join(base, rel), body); };

// Synthetic repository: src with long characteristic lines; a spec that legitimately quotes one of them.
const repo = join(root, "repo");
const UNIQUE = "export const weightLimitForBagOfHolding = computeCapacity(base, 17);";
const QUOTED = "export function totalWeight(items: readonly Item[]): number {";
const SHORT = "return 1; // short line";
const srcA = `${QUOTED}\n  ${UNIQUE}\n  ${SHORT}\n}\n`;
put(repo, "src/a.ts", srcA);
const srcB = "export const b = 1;\nexport const c = 2;\n"; // no line long enough to be a fragment
put(repo, "src/b.ts", srcB);
put(repo, "specs/X/spec.md", `# Spec\nThe contract is:\n\n    ${QUOTED}\n`);
put(repo, "contracts/x.d.ts", "export declare function totalWeight(): number;\n");
put(repo, "harness/roles/verifier.md", "Role text.\n");
put(repo, "shared.txt", "content that is in both repositories\n");
const tracked = ["src/a.ts", "src/b.ts", "specs/X/spec.md", "contracts/x.d.ts", "harness/roles/verifier.md", "shared.txt"];

// Synthetic holdout: one holdout-only file, one copy of a repository file, one empty file.
const hold = join(root, "holdout");
const SECRET_NAME = "corpus/WEIGHT/defect-hidden-07.patch";
put(hold, SECRET_NAME, "HOLDOUT-ONLY defect description line\n");
put(hold, "copied/shared.txt", "content that is in both repositories\n");
put(hold, "empty.txt", "");
const listed = [SECRET_NAME, "copied/shared.txt", "empty.txt", "missing-in-worktree.txt"];

const src = sourceRefs(repo, tracked);
const holdRefs = holdoutRefs(hold, listed, repoHashes(repo, tracked));

/** A clean group C-like package: inputs copied from the repository (no src), generated files. */
const pkgOf = (name: string, extra: Record<string, string | Buffer> = {}) => {
  const p = join(root, name);
  put(p, "input/specs/X/spec.md", readFileSync(join(repo, "specs/X/spec.md")));
  put(p, "input/contracts/x.d.ts", readFileSync(join(repo, "contracts/x.d.ts")));
  put(p, "input/harness/roles/verifier.md", readFileSync(join(repo, "harness/roles/verifier.md")));
  put(p, "CLAUDE.md", "brief\n");
  for (const [k, v] of Object.entries(extra)) put(p, k, v);
  return p;
};
const crlf = (s: string) => s.replaceAll("\n", "\r\n");

test("PSCAN-00 · references: src digests and fragments (long, not quoted by specs/contracts/roles); holdout without shared and empty files", () => {
  assert.equal(src.files, 2);
  assert.deepEqual(src.fragments, [UNIQUE], "the quoted line and the short line are not fragments");
  assert.ok(UNIQUE.length >= MIN_FRAGMENT && SHORT.length < MIN_FRAGMENT);
  for (const h of digestsOf(Buffer.from(srcA))) assert.ok(src.hashes.has(h));
  assert.ok(digestsOf(Buffer.from(crlf(srcA))).some((h) => src.hashes.has(h)), "a CRLF copy of a src file matches by its LF digest");
  assert.deepEqual({ files: holdRefs.files, shared: holdRefs.excludedShared, empty: holdRefs.excludedEmpty }, { files: 1, shared: 1, empty: 1 });
  assert.equal(digestsOf(Buffer.from("a\r\nb\r\n")).length, 2); assert.equal(digestsOf(Buffer.from("a\nb\n")).length, 1);
  assert.ok(digestsOf(Buffer.from("a\r\nb\r\n")).includes(digestsOf(Buffer.from("a\nb\n"))[0]!), "LF-normalised digest of a CRLF copy equals the LF original");
});

test("PSCAN-01 · clean packages pass: C without src and holdout; B with src but without holdout", () => {
  const c = scanPackage(pkgOf("clean-c"), src, holdRefs);
  assert.deepEqual(packageVerdict(c, false), { ok: true, problems: [] });
  assert.equal(c.files, 4);
  const b = scanPackage(pkgOf("clean-b", { "input/src/a.ts": srcA }), src, holdRefs);
  assert.deepEqual(b.srcHashHits, ["input/src/a.ts"]);
  assert.equal(packageVerdict(b, true).ok, true, "src is expected in group B");
  assert.equal(packageVerdict(b, false).ok, false, "the same package as group C fails");
  assert.equal(packageVerdict({ files: 0, srcHashHits: [], fragmentHits: [], holdoutHashHits: [] }, false).ok, false, "an empty package proves nothing");
});

test("PSCAN-02 · every leak kind is caught, also as a CRLF copy and inside other files", () => {
  const HOLD = readFileSync(join(hold, SECRET_NAME), "utf8");
  const cases: [string, Record<string, string | Buffer>, boolean, keyof ReturnType<typeof scanPackage>][] = [
    ["src file", { "input/extra/a.ts": srcA }, false, "srcHashHits"],
    ["src file, CRLF", { "input/extra/a.ts": crlf(srcA) }, false, "srcHashHits"],
    ["src file without any fragment (hash detector alone)", { "input/extra/b.ts": srcB }, false, "srcHashHits"],
    ["src fragment in a spec", { "input/specs/X/more.md": `notes\n${UNIQUE}\n` }, false, "fragmentHits"],
    ["src fragment in a binary file", { "input/x.bin": Buffer.concat([Buffer.from([0, 1]), Buffer.from(UNIQUE), Buffer.from([2])]) }, false, "fragmentHits"],
    ["holdout file", { "input/extra/h.patch": HOLD }, false, "holdoutHashHits"],
    ["holdout file, CRLF", { "input/extra/h.patch": crlf(HOLD) }, false, "holdoutHashHits"],
    ["holdout file in group B", { "input/src/a.ts": srcA, "input/extra/h.patch": HOLD }, true, "holdoutHashHits"],
  ];
  for (const [name, extra, sourceAccess, field] of cases) {
    const s = scanPackage(pkgOf("leak-" + name.replaceAll(/[^a-z]+/gi, "-"), extra), src, holdRefs);
    assert.ok((s[field] as unknown[]).length > 0, name);
    assert.equal(packageVerdict(s, sourceAccess).ok, false, name);
  }
  const onlyHash = scanPackage(pkgOf("leak-only-hash", { "input/extra/b.ts": srcB }), src, holdRefs);
  assert.deepEqual(onlyHash.fragmentHits, []);
  assert.match(packageVerdict(onlyHash, false).problems.join(";"), /1 file\(s\) equal to a src file: input\/extra\/b\.ts/);
});

const fsOps = { cp: (a: string, b: string) => cpSync(a, b, { recursive: true }), mkdtemp: (p: string) => mkdtempSync(p), rm: (p: string) => rmSync(p, { recursive: true, force: true }),
  write: (p: string, b: Buffer | string) => writeFileSync(p, b), append: (p: string, t: string) => appendFileSync(p, t), mkdir: (p: string) => mkdirSync(p, { recursive: true }) };
const samples = () => ({ srcFile: readFileSync(join(repo, "src/a.ts")), fragment: UNIQUE, holdoutFile: readFileSync(join(hold, SECRET_NAME)) });

test("PSCAN-03 · contaminated controls: three separate copies, each caught by its own detector, removed afterwards", () => {
  const pkg = pkgOf("ctl-c"), tmpRoot = join(root, "ctl-tmp"); mkdirSync(tmpRoot);
  const before = readdirSync(pkg, { recursive: true }).length;
  const rs = contaminatedControls(pkg, src, holdRefs, samples(), tmpRoot, fsOps);
  assert.deepEqual(rs.map((r) => [r.kind, r.caught]), [["src-file", true], ["src-fragment-in-spec", true], ["holdout-file", true]]);
  assert.deepEqual(rs[1]!.counts, { srcHashHits: 0, fragmentHits: 1, holdoutHashHits: 0 }, "the fragment control is seen by the fragment detector only");
  assert.deepEqual(readdirSync(tmpRoot), [], "copies removed");
  assert.equal(readdirSync(pkg, { recursive: true }).length, before, "the original package is untouched");
  const text = JSON.stringify(rs);
  assert.ok(!text.includes(UNIQUE) && !text.includes("HOLDOUT-ONLY") && !text.includes(SECRET_NAME), "no sample content or holdout path in the result");
});

test("PSCAN-03 · sensitivity: a blind scan (no references) misses every control, and the copies are still removed on error", () => {
  const pkg = pkgOf("ctl-blind"), tmpRoot = join(root, "ctl-tmp2"); mkdirSync(tmpRoot);
  const rs = contaminatedControls(pkg, { hashes: new Set(), fragments: [], files: 0 }, { hashes: new Set() }, samples(), tmpRoot, fsOps);
  assert.deepEqual(rs.map((r) => r.caught), [false, false, false]);
  // A control counts only when its own detector sees it: a hash-blind scan that catches the src file by its
  // fragments, or a base package that already leaks, does not prove the detector under control works.
  const hashBlind = contaminatedControls(pkg, { ...src, hashes: new Set() }, holdRefs, samples(), tmpRoot, fsOps);
  assert.equal(hashBlind[0]!.caught, false, "src-file control seen by the fragment detector only");
  const dirty = pkgOf("ctl-dirty", { "input/extra/b.ts": srcB });
  assert.equal(contaminatedControls(dirty, src, holdRefs, samples(), tmpRoot, fsOps)[1]!.caught, false, "fragment control in an already leaking package is not attributable");
  const noSpec = join(root, "ctl-nospec"); put(noSpec, "CLAUDE.md", "x\n");
  assert.throws(() => contaminatedControls(noSpec, src, holdRefs, samples(), tmpRoot, fsOps), /needs a spec file/);
  assert.deepEqual(readdirSync(tmpRoot), [], "removed in finally");
});

test("PSCAN-05 · CLI: holdout path, holdout file names, content and fragments never appear in the output", () => {
  // A synthetic holdout git repository (index only: ls-files needs no commit) with one holdout-only file.
  const h = join(root, "cli-holdout-secret-location");
  put(h, "corpus/WEIGHT/secret-defect-name.patch", "HOLDOUT-ONLY synthetic content for the CLI test\n");
  execFileSync("git", ["init", "-q", h]); execFileSync("git", ["-C", h, "add", "."]);
  const pkg = join(root, "cli-pkg");
  put(pkg, "context-manifest.json", JSON.stringify({ schema: 1, feature: "SYN", role: "verifier", sourceAccess: false, files: [], packageDigest: "SYN" }));
  put(pkg, "input/specs/SYN/spec.md", "# synthetic spec\n");
  const leaky = join(root, "cli-pkg-leaky");
  cpSync(pkg, leaky, { recursive: true });
  put(leaky, "input/extra/x.patch", readFileSync(join(h, "corpus/WEIGHT/secret-defect-name.patch")));
  const loader = new URL("../../node_modules/tsx/dist/loader.mjs", import.meta.url).href;
  const r = spawnSync(process.execPath, ["--import", loader, "harness/cli/package-scan.ts", "--holdout", h, pkg, leaky, "--controls", pkg], { encoding: "utf8" });
  const out = r.stdout + r.stderr;
  assert.equal(r.status, 1, out.slice(0, 400));
  const j = JSON.parse(r.stdout);
  assert.equal(j.packages[0].verdict, "PASS"); assert.equal(j.packages[1].verdict, "FAIL"); assert.equal(j.packages[1].holdoutHashHits, 1);
  assert.deepEqual(j.controls.map((c: { verdict: string }) => c.verdict), ["CAUGHT", "CAUGHT", "CAUGHT"]);
  for (const s of ["cli-holdout-secret-location", "secret-defect-name", "HOLDOUT-ONLY", "corpus/WEIGHT"]) assert.ok(!out.includes(s), s);
  assert.ok(!existsSync(join(pkg, "input", "extra")), "the control package itself is untouched");
});
