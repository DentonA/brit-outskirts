import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { workingFiles } from "../profiles/git/changes.ts";
import { layerViolations } from "../profiles/typescript-node/layers.ts";

test("HARNESS-ARCH-01 · harness layers and the test side respect their dependency rules", () => {
  const files = workingFiles().filter((f) => /\.(ts|mts)$/.test(f) && /^(harness|specs|tests\/(sdk|independent|protected))\//.test(f));
  assert.ok(files.length > 10, "expected to scan harness sources");
  const violations = files.flatMap((f) => layerViolations(f, readFileSync(f, "utf8")));
  assert.deepEqual(violations, []);
});

test("HARNESS-ARCH-01 · positive controls: each forbidden edge is reported", () => {
  const cases: [string, string][] = [
    ["harness/core/x.ts", 'import { a } from "../profiles/git/changes.ts";'],
    ["harness/core/x.ts", 'import { b } from "../../src/model.ts";'],
    ["harness/profiles/p/x.ts", 'import { c } from "../../cli/verify.ts";'],
    ["harness/profiles/p/x.ts", 'import { c } from "../../project/applicability.ts";'],
    ["harness/cli/x.ts", 'import { d } from "../../src/api/weight.ts";'],
    ["tests/sdk/x.ts", 'import { e } from "../../src/model.ts";'],
    ["tests/independent/WEIGHT/oracle.ts", 'import { f } from "#weight";'],
    ["tests/independent/WEIGHT/oracle.ts", 'import { g } from "#sdk";'],
    ["tests/independent/WEIGHT/oracle.ts", 'import { h } from "../../../src/items.ts";'],
    ["tests/independent/WEIGHT/a.test.ts", 'import { i } from "../../../src/model.ts";'],
    ["tests/independent/WEIGHT/a.test.ts", 'const m = await import("#weight");'],
  ];
  for (const [file, src] of cases) assert.ok(layerViolations(file, src).length > 0, `${file}: ${src}`);
  assert.deepEqual(layerViolations("tests/independent/WEIGHT/a.test.ts", 'import { buy } from "#weight"; import { freshGame } from "#sdk"; import { limit } from "./oracle.ts";'), []);
  assert.deepEqual(layerViolations("tests/sdk/state.ts", 'import { gameState } from "#weight";'), []);
});
