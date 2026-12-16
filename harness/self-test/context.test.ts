import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import test from "node:test";
import { loadConfig } from "../core/config.ts";
import { buildPackage, manifestFor, selectInputs } from "../profiles/typescript-node/context.ts";

const cfg = loadConfig();
const tracked = [
  "harness/roles/verifier.md", "harness/roles/challenger.md", "harness/roles/implementer.md",
  "specs/WEIGHT/spec.yaml", "specs/WEIGHT/model.md", "specs/BAG/spec.yaml",
  "contracts/weight.d.ts", "contracts/bag.d.ts", "contracts/sdk.d.ts",
  "tests/sdk/state.ts", "tests/weight.test.ts", "tests/independent/WEIGHT/oracle.ts",
  "src/model.ts", "src/api/weight.ts", "docs/prd.md",
];

test("CTX-01 · package holds only approved inputs for the feature and role", () => {
  assert.deepEqual(selectInputs(cfg, "WEIGHT", "verifier", tracked), [
    "contracts/sdk.d.ts", "contracts/weight.d.ts", "harness/roles/verifier.md", "specs/WEIGHT/model.md", "specs/WEIGHT/spec.yaml",
  ]);
  assert.deepEqual(selectInputs(cfg, "WEIGHT", "challenger", tracked).filter((f) => f.startsWith("harness/")), ["harness/roles/challenger.md"]);
});

test("CTX-01 · positive: a config that would leak source or developer tests is refused", () => {
  const leaky = { ...cfg, contextPackage: { include: ["src/**", "tests/*.test.ts"], deny: [] } };
  assert.throws(() => selectInputs(leaky, "WEIGHT", "verifier", tracked), /would leak/);
});

test("CTX-01 · manifest digest is reproducible and order-independent", () => {
  const files = [{ path: "b", sha256: "2" }, { path: "a", sha256: "1" }];
  const m1 = manifestFor("WEIGHT", "verifier", "c0ffee", files);
  const m2 = manifestFor("WEIGHT", "verifier", "c0ffee", [...files].reverse());
  assert.equal(m1.packageDigest, m2.packageDigest);
  assert.notEqual(m1.packageDigest, manifestFor("WEIGHT", "verifier", "c0ffee", [{ path: "a", sha256: "X" }, files[0]!]).packageDigest);
});

test("CTX-01 · built package contains no src, developer tests or git metadata", () => {
  const repo = mkdtempSync(join(tmpdir(), "ctx-repo-"));
  const out = mkdtempSync(join(tmpdir(), "ctx-out-"));
  try {
    for (const f of tracked) {
      const p = join(repo, f);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, "content of " + f);
    }
    const m = buildPackage({ cfg, feature: "WEIGHT", role: "verifier", repoRoot: repo, tracked, sourceCommit: "c0ffee",
      out, toolVersions: { typescript: "5.9.3" }, guardSource: "// guard" });
    const all = listFiles(out).map((f) => relative(out, f).replaceAll("\\", "/"));
    assert.ok(!all.some((f) => f.includes("src/") || /tests\/[^/]+\.test\.ts$/.test(f) || f.startsWith(".git")), all.join(","));
    assert.ok(!all.some((f) => f.includes("tests/sdk/")), "SDK implementation stays out");
    assert.ok(existsSync(join(out, ".harness-guard.json")) && existsSync(join(out, "out")));
    assert.equal(JSON.parse(readFileSync(join(out, "context-manifest.json"), "utf8")).packageDigest, m.packageDigest);
  } finally {
    rmSync(repo, { recursive: true, force: true });
    rmSync(out, { recursive: true, force: true });
  }
});

function listFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? listFiles(join(dir, e.name)) : [join(dir, e.name)]);
}
