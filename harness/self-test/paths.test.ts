import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { globToRegExp, loadConfig } from "../core/config.ts";
import { classifyChange, summarize, type Change } from "../core/paths.ts";
import { parseRaw } from "../profiles/git/changes.ts";
import { computeClosure } from "../profiles/typescript-node/closure.ts";

const cfg = loadConfig();
const cls = (c: Change, closure?: Set<string>) => classifyChange(c, cfg, closure).class;

test("GLOB-01 · globs match segments, recursion and alternation", () => {
  assert.ok(globToRegExp("tests/*.test.ts").test("tests/weight.test.ts"));
  assert.ok(!globToRegExp("tests/*.test.ts").test("tests/independent/WEIGHT/a.test.ts"));
  assert.ok(globToRegExp("harness/**").test("harness/core/paths.ts"));
  assert.ok(globToRegExp("harness/**/*.ts").test("harness/cli/classify.ts"));
  assert.ok(globToRegExp("tests/**").test("tests/a.ts"));
  assert.ok(globToRegExp("vitest*.config.ts").test("vitest.mutation.config.ts"));
  assert.ok(globToRegExp("contracts/{weight,bag}.d.ts").test("contracts/bag.d.ts"));
  assert.ok(!globToRegExp("contracts/{weight,bag}.d.ts").test("contracts/durability.d.ts"));
});

test("TCB-01 · positive: TCB edits, renames out of TCB, deletions, symlinks and unknown paths need approval", () => {
  assert.equal(cls({ status: "M", path: "tests/independent/WEIGHT/frame.test.ts" }), "tcb");
  assert.equal(cls({ status: "M", path: "harness/project/impact-map.yaml" }), "tcb");
  assert.equal(cls({ status: "M", path: "package-lock.json" }), "tcb");
  assert.equal(cls({ status: "M", path: "stryker.config.json" }), "tcb");
  assert.equal(cls({ status: "M", path: ".github/workflows/quality.yml" }), "tcb");
  // Renaming a protected test into a developer path is still a TCB change.
  assert.equal(cls({ status: "R", oldPath: "tests/independent/WEIGHT/frame.test.ts", path: "tests/frame.test.ts" }), "tcb");
  assert.equal(cls({ status: "D", path: "specs/WEIGHT/spec.yaml" }), "tcb");
  // Symlink into the TCB cannot be approved; symlink elsewhere needs review.
  assert.equal(cls({ status: "A", path: "tests/sdk/state.ts", newMode: "120000" }), "forbidden");
  assert.equal(cls({ status: "A", path: "src/link.ts", newMode: "120000" }), "REQUIRES_REVIEW");
  // Unknown and environment paths.
  assert.equal(cls({ status: "A", path: "totally/new/thing.ts" }), "REQUIRES_REVIEW");
  assert.equal(cls({ status: "A", path: "logs/pre_tool_use.json" }), "forbidden");
  assert.equal(cls({ status: "A", path: ".claude/data/sessions/x.json" }), "forbidden");
  const s = summarize([{ status: "M", path: "src/model.ts" }, { status: "A", path: "weird.bin" }], cfg);
  assert.equal(s.requiresOwnerApproval, true);
});

test("TCB-01 · negative: production code, developer tests and docs do not need approval", () => {
  assert.equal(cls({ status: "M", path: "src/model.ts" }), "implementation");
  assert.equal(cls({ status: "A", path: "tests/durability.test.ts" }), "implementation");
  assert.equal(cls({ status: "M", path: "docs/prd.md" }), "docs");
  assert.equal(cls({ status: "R", oldPath: "src/a.ts", path: "src/b.ts" }), "implementation");
  const s = summarize([{ status: "M", path: "src/model.ts" }, { status: "M", path: "tests/weight.test.ts" }, { status: "M", path: "README.md" }], cfg);
  assert.equal(s.requiresOwnerApproval, false);
  assert.equal(s.rejected, false);
});

test("TCB-01 · git raw parser keeps renames, deletions and symlink modes", () => {
  const raw = [
    ":100644 100644 a b M", "src/model.ts",
    ":100644 100644 a b R087", "tests/independent/x.test.ts", "tests/x.test.ts",
    ":100644 000000 a 0 D", "specs/WEIGHT/spec.yaml",
    ":000000 120000 0 b A", "tests/sdk/link.ts", "",
  ].join("\0");
  assert.deepEqual(parseRaw(raw), [
    { status: "M", path: "src/model.ts", oldMode: "100644", newMode: "100644" },
    { status: "R", oldPath: "tests/independent/x.test.ts", path: "tests/x.test.ts", oldMode: "100644", newMode: "100644" },
    { status: "D", path: "specs/WEIGHT/spec.yaml", oldMode: "100644", newMode: "000000" },
    { status: "A", path: "tests/sdk/link.ts", oldMode: "000000", newMode: "120000" },
  ]);
});

test("TCB-02 · a helper imported or read by a trusted entry point becomes TCB; SUT stays outside", () => {
  const root = mkdtempSync(join(tmpdir(), "harness-closure-"));
  try {
    const files: Record<string, string> = {
      "package.json": JSON.stringify({ imports: { "#weight": "./src/api/weight.ts" } }),
      "scripts/rule-reporter.ts": 'import { fmt } from "./format.ts";\nimport x from "zod";\nexport default fmt;',
      "scripts/format.ts": 'import { readFileSync } from "node:fs";\nexport const fmt = readFileSync("docs/ids.txt", "utf8");',
      "tests/independent/W/a.test.ts": 'import { canCarry } from "#weight";\nimport { model } from "../../../src/model.ts";\nconst m = await import(name);',
      "src/api/weight.ts": "export const canCarry = 1;",
      "src/model.ts": "export const model = 1;",
      "docs/ids.txt": "W-01",
    };
    for (const [f, body] of Object.entries(files)) {
      mkdirSync(dirname(join(root, f)), { recursive: true });
      writeFileSync(join(root, f), body);
    }
    const r = computeClosure(cfg, Object.keys(files), root);
    assert.ok(r.closure.has("scripts/format.ts"), "imported helper is TCB");
    assert.ok(r.closure.has("docs/ids.txt"), "literal read is TCB");
    assert.ok(!r.closure.has("src/api/weight.ts") && !r.closure.has("src/model.ts"), "SUT never TCB");
    assert.deepEqual(r.boundaryViolations, ["tests/independent/W/a.test.ts → src/model.ts"]);
    assert.ok(r.unresolved.some((u) => u.includes("non-literal dynamic import")));
    assert.ok(r.packages.has("zod"));
    // Positive control: a change to the helper is classified as TCB, not implementation.
    assert.equal(cls({ status: "M", path: "scripts/format.ts" }), "implementation");
    assert.equal(cls({ status: "M", path: "scripts/format.ts" }, r.closure), "tcb");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
