// ISO-02-ALT layer D, R6: composition scan of context packages (harness/core/package-scan.ts, CLI package-scan.ts).
// Synthetic repository, holdout and packages in the system temp folder; nothing real is read except, in PSCAN-05,
// this repository's own tracked files (the CLI's source references).
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { contaminatedControls, digestsOf, holdoutRefs, MIN_FRAGMENT, packageVerdict, refsComplete, repoHashes, scanPackage, sourceRefs } from "../core/package-scan.ts";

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
  assert.deepEqual({ files: holdRefs.files, shared: holdRefs.excludedShared, empty: holdRefs.excludedEmpty, unreadable: holdRefs.unreadable }, { files: 1, shared: 1, empty: 1, unreadable: 1 });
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
  assert.equal(packageVerdict({ files: 0, unexpected: [], srcHashHits: [], fragmentHits: [], holdoutHashHits: [] }, false).ok, false, "an empty package proves nothing");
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

// ── Owner review of 4b: no silent exclusions, no links, expected group independent of the manifest ──────────
test("PSCAN-06 · incomplete references never pass: an unreadable listed holdout file or repository file", () => {
  assert.deepEqual(refsComplete(src, { ...holdRefs, unreadable: 0 }, 0), []);
  assert.match(refsComplete(src, holdRefs, 0).join(";"), /1 holdout file\(s\) listed but not readable: references incomplete/);
  const repoMissing = repoHashes(repo, [...tracked, "src/deleted.ts"]);
  assert.equal(repoMissing.unreadable, 1);
  assert.match(refsComplete(src, { ...holdRefs, unreadable: 0 }, repoMissing.unreadable).join(";"), /not readable: shared-content exclusion incomplete/);
  assert.match(refsComplete({ hashes: new Set(), fragments: [], files: 0 }, { ...holdRefs, unreadable: 0 }, 0).join(";"), /no src references/);
  assert.match(refsComplete(src, { ...holdRefs, files: 0, unreadable: 0 }, 0).join(";"), /no holdout references/);
});

test("PSCAN-07 · links and junctions in a package are rejected, even when they point at clean content", () => {
  const target = pkgOf("link-target");
  const j = pkgOf("with-junction");
  symlinkSync(join(target, "input"), join(j, "input", "linked-dir"), "junction"); // no admin rights needed on Windows
  const sj = scanPackage(j, src, holdRefs);
  assert.deepEqual(sj.unexpected, ["input/linked-dir (link)"]);
  assert.equal(sj.files, 4, "the link target is not walked");
  assert.match(packageVerdict(sj, false).problems.join(";"), /1 unexpected entr\(ies\): input\/linked-dir \(link\)/);
  assert.equal(packageVerdict(sj, true).ok, false, "rejected for group B too");
  const f = pkgOf("with-file-link");
  let fileLink = true;
  try { symlinkSync(join(target, "CLAUDE.md"), join(f, "input", "linked.md")); } catch { fileLink = false; /* file symlinks may need rights on Windows */ }
  if (fileLink) assert.deepEqual(scanPackage(f, src, holdRefs).unexpected, ["input/linked.md (link)"]);
});

test("PSCAN-08 · CLI: expected group from the command line; manifest mismatch, unreadable references, links → FAIL; no path leaks", () => {
  // A synthetic holdout git repository (index only: ls-files needs no commit): a tracked and an untracked holdout file.
  const h = join(root, "cli-holdout-secret-location");
  put(h, "corpus/WEIGHT/secret-defect-name.patch", "HOLDOUT-ONLY synthetic content for the CLI test\n");
  execFileSync("git", ["init", "-q", h]); execFileSync("git", ["-C", h, "add", "."]);
  put(h, "results/secret-untracked-output.json", "{\"HOLDOUT-ONLY\": \"untracked result\"}\n");
  const manifest = (sourceAccess: unknown) => JSON.stringify({ schema: 1, feature: "SYN", role: "verifier", sourceAccess, files: [], packageDigest: "SYN" });
  const mk = (name: string, sourceAccess: unknown, extra: Record<string, string | Buffer> = {}) => {
    const p = join(root, name); put(p, "context-manifest.json", manifest(sourceAccess)); put(p, "input/specs/SYN/spec.md", "# synthetic spec\n");
    for (const [k, v] of Object.entries(extra)) put(p, k, v);
    return p;
  };
  const c = mk("cli-c", false), b = mk("cli-b", true), cClaimsB = mk("cli-c-claims-b", true), bClaimsC = mk("cli-b-claims-c", false), cNoClaim = mk("cli-c-noclaim", undefined);
  const leaky = mk("cli-leaky", false, { "input/extra/x.patch": readFileSync(join(h, "corpus/WEIGHT/secret-defect-name.patch")) });
  const leakyUntracked = mk("cli-leaky-untracked", false, { "input/extra/y.json": readFileSync(join(h, "results/secret-untracked-output.json")) });
  const linked = mk("cli-linked", false); symlinkSync(join(c, "input"), join(linked, "input", "lnk"), "junction");
  // Claims group B and carries a real src file of this repository, but is expected as C: scanned as C.
  const firstSrc = execFileSync("git", ["ls-files", "src"], { encoding: "utf8" }).split("\n").filter(Boolean).sort()[0]!;
  const cWithSrc = mk("cli-c-claims-b-with-src", true, { "input/extra/s.ts": readFileSync(firstSrc) });
  const loader = new URL("../../node_modules/tsx/dist/loader.mjs", import.meta.url).href;
  const cli = (...a: string[]) => spawnSync(process.execPath, ["--import", loader, "harness/cli/package-scan.ts", "--holdout", h, ...a], { encoding: "utf8" });
  const r = cli("--c", c, "--b", b, "--c", cClaimsB, "--b", bClaimsC, "--c", cNoClaim, "--c", leaky, "--c", leakyUntracked, "--c", linked, "--c", cWithSrc, "--controls", c);
  const out = r.stdout + r.stderr;
  assert.equal(r.status, 1, out.slice(0, 400));
  const j = JSON.parse(r.stdout);
  assert.equal(j.refs.holdoutListedUntracked, 1); assert.equal(j.refs.holdoutFiles, 2); assert.equal(j.refs.holdoutUnreadable, 0);
  assert.deepEqual(j.packages.map((p: { verdict: string }) => p.verdict), ["PASS", "PASS", "FAIL", "FAIL", "FAIL", "FAIL", "FAIL", "FAIL", "FAIL"]);
  assert.ok(j.packages[8].srcHashHits >= 1);
  assert.match(j.packages[8].problems.join(";"), /equal to a src file/, "the scan verdict follows the expected group, not the manifest");
  assert.match(j.packages[2].problems[0], /manifest sourceAccess true does not match the expected group C/);
  assert.match(j.packages[3].problems[0], /manifest sourceAccess false does not match the expected group B/);
  assert.match(j.packages[4].problems[0], /manifest sourceAccess undefined does not match/);
  assert.equal(j.packages[5].holdoutHashHits, 1); assert.equal(j.packages[6].holdoutHashHits, 1, "an untracked holdout file is a reference too");
  assert.equal(j.packages[7].unexpected, 1);
  assert.deepEqual(j.controls.map((x: { verdict: string }) => x.verdict), ["CAUGHT", "CAUGHT", "CAUGHT"]);
  for (const s of ["cli-holdout-secret-location", "secret-defect-name", "secret-untracked-output", "HOLDOUT-ONLY", "corpus/WEIGHT", "results/"]) assert.ok(!out.includes(s), s);
  assert.ok(!existsSync(join(c, "input", "extra")), "the control package itself is untouched");
  // The group must be given: a bare package path is refused.
  assert.equal(cli(c).status, 2);
  assert.equal(cli("--c", c, b).status, 2, "a package without its group beside valid ones is refused too");
  // A tracked holdout file that cannot be read: references incomplete, nothing passes.
  rmSync(join(h, "corpus/WEIGHT/secret-defect-name.patch"));
  const inc = cli("--c", c);
  assert.equal(inc.status, 1);
  const ji = JSON.parse(inc.stdout);
  assert.equal(ji.verdict, "FAIL"); assert.equal(ji.refs.holdoutUnreadable, 1);
  assert.match(ji.problems.join(";"), /references incomplete/);
  assert.equal(ji.packages, undefined, "no package verdict on incomplete references");
  assert.ok(!(inc.stdout + inc.stderr).includes("secret-defect-name"));
});
