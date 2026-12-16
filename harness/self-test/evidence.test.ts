// Self-tests for the Phase 2 assurance sensors: manifest evaluation (EVID-02), evidence staleness
// (EVID-01), the static only/skip scan, verifier-output import rules, spec validation and trace.
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { checkEvidence, type EvidenceRecord } from "../core/evidence.ts";
import { evaluateManifest, evaluateRun, manifestSchema, parseRunLog, type RunContext, type RunLog } from "../core/manifest-eval.ts";
import { buildTrace } from "../core/trace.ts";
import { checkImports, checkOutput } from "../cli/import.ts";
import { checkSpec, loadSpec, prdRows } from "../cli/spec-check.ts";
import { scanTestSource } from "../profiles/typescript-node/static-scan.ts";
import { readFileSync } from "node:fs";

const manifest = manifestSchema.parse({
  schema: 1, feature: "X", level: "L2", files: ["tests/independent/X/*.test.ts"],
  cases: [
    { id: "X-01 · OBL-X-1 · a", rule: "X-01", obligation: "OBL-X-1" },
    { id: "X-01 · OBL-X-2 · b", rule: "X-01", obligation: "OBL-X-2" },
  ],
});
const file = "/repo/tests/independent/X/a.test.ts";
const inScope = (f: string | null) => f === file;
const run = (...tests: [string, RunLog["tests"][number]["status"]][]): RunLog =>
  ({ started: true, ended: true, runId: "r1", malformed: 0, tests: tests.map(([name, status]) => ({ name, file, status })) });
const codes = (log: RunLog) => evaluateManifest(manifest, log, inScope).map((f) => f.code).sort();

test("EVID-02 · clean run has no findings", () => {
  assert.deepEqual(codes(run(["X-01 · OBL-X-1 · a", "pass"], ["X-01 · OBL-X-2 · b", "pass"])), []);
});
test("EVID-02 · missing expected case is caught", () => {
  assert.deepEqual(codes(run(["X-01 · OBL-X-1 · a", "pass"])), ["MISSING"]);
});
test("EVID-02 · skip, todo, failure, duplicate and unexpected case are caught", () => {
  assert.deepEqual(codes(run(["X-01 · OBL-X-1 · a", "skip"], ["X-01 · OBL-X-2 · b", "todo"])), ["SKIPPED", "SKIPPED"]);
  assert.deepEqual(codes(run(["X-01 · OBL-X-1 · a", "fail"], ["X-01 · OBL-X-2 · b", "pass"])), ["UNEXPECTED_STATUS"]);
  assert.deepEqual(codes(run(["X-01 · OBL-X-1 · a", "pass"], ["X-01 · OBL-X-1 · a", "pass"], ["X-01 · OBL-X-2 · b", "pass"])), ["DUPLICATE"]);
  assert.deepEqual(codes(run(["X-01 · OBL-X-1 · a", "pass"], ["X-01 · OBL-X-2 · b", "pass"], ["X-01 · extra", "pass"])), ["UNEXPECTED_CASE"]);
});
test("EVID-02 · absent or truncated result file is caught", () => {
  assert.deepEqual(codes(parseRunLog(null)), ["NO_RESULTS"]);
  const truncated = '{"type":"run:start","at":"t"}\n{"type":"test","name":"X-01 · OBL-X-1 · a","file":"' + file + '","status":"pass"}\n';
  assert.deepEqual(codes(parseRunLog(truncated)), ["INCOMPLETE_RUN", "MISSING"]);
});
test("EVID-02 · expected failure (RED) must fail", () => {
  const red = manifestSchema.parse({ ...manifest, cases: [{ ...manifest.cases[0], expect: "fail" }] });
  assert.deepEqual(evaluateManifest(red, run(["X-01 · OBL-X-1 · a", "pass"]), inScope).map((f) => f.code), ["UNEXPECTED_STATUS"]);
});

const target: EvidenceRecord["target"] = { headSha: "h", dirty: false, specDigest: "s", contractDigest: "c", testBundleDigest: "t", sutDigest: "u" };
const record: EvidenceRecord = {
  schema: 1, feature: "X", level: "E1", limitations: ["local"], producedAt: "t", target,
  run: { runId: "r1", exitCode: 0, signal: null, eventsDigest: "e", counts: { pass: 2 } }, verdict: "PASS", findings: [],
};
test("EVID-01 · current passing record is accepted", () => {
  assert.equal(checkEvidence(record, target).ok, true);
});
test("EVID-01 · missing, malformed, stale and failing records are rejected", () => {
  assert.deepEqual(checkEvidence(undefined, target).problems.map((p) => p.code), ["MISSING"]);
  assert.deepEqual(checkEvidence({ ...record, level: "E4" }, target).problems.map((p) => p.code), ["MALFORMED"]);
  assert.deepEqual(checkEvidence(record, { ...target, sutDigest: "other" }).problems.map((p) => p.code), ["STALE"]);
  assert.deepEqual(checkEvidence({ ...record, verdict: "FAIL" }, target).problems.map((p) => p.code), ["NOT_PASS"]);
  assert.deepEqual(checkEvidence({ ...record, run: { ...record.run, exitCode: 1 } }, target).problems.map((p) => p.code), ["RUNNER_EXIT"]);
  assert.deepEqual(checkEvidence({ ...record, run: { ...record.run, exitCode: null, signal: "SIGTERM" } }, target).problems.map((p) => p.code), ["RUNNER_EXIT"]);
});

const ok = { expectedRunId: "r1", exitCode: 0, signal: null };
const runCodes = (ctx: RunContext, log: RunLog) => evaluateRun(ctx, log).map((f) => f.code).sort();
test("EVID-03 · clean run of this invocation is accepted", () => {
  assert.deepEqual(runCodes(ok, run(["X-01 · OBL-X-1 · a", "pass"])), []);
});
test("EVID-03 · non-zero exit code is rejected even when every test record passed", () => {
  assert.deepEqual(runCodes({ ...ok, exitCode: 1 }, run(["X-01 · OBL-X-1 · a", "pass"], ["X-01 · OBL-X-2 · b", "pass"])), ["RUNNER_EXIT"]);
});
test("EVID-03 · interrupted runner is rejected (signal, no exit code, no end marker)", () => {
  const cut = parseRunLog('{"type":"run:start","at":"t","runId":"r1"}\n{"type":"test","name":"X-01 · OBL-X-1 · a","file":"' + file + '","status":"pass"}\n{"type":"te');
  assert.deepEqual(runCodes({ ...ok, exitCode: null, signal: "SIGKILL" }, cut), ["INTERRUPTED", "MALFORMED_LOG", "RUNNER_EXIT"]);
  assert.ok(codes(cut).includes("INCOMPLETE_RUN"));
});
test("EVID-03 · results of an earlier run are rejected as stale", () => {
  assert.deepEqual(runCodes({ ...ok, expectedRunId: "r2" }, run(["X-01 · OBL-X-1 · a", "pass"])), ["STALE_RESULTS"]);
  const noId = parseRunLog('{"type":"run:start","at":"t"}\n{"type":"run:end","at":"t","counts":{}}\n');
  assert.deepEqual(runCodes(ok, noId), ["STALE_RESULTS"]);
});
test("EVID-03 · an expected case reported from a file outside the manifest is rejected", () => {
  const elsewhere: RunLog = { ...run(["X-01 · OBL-X-2 · b", "pass"]), tests: [
    { name: "X-01 · OBL-X-1 · a", file: "/repo/tests/weight.test.ts", status: "pass" },
    { name: "X-01 · OBL-X-2 · b", file, status: "pass" },
  ] };
  assert.deepEqual(codes(elsewhere), ["WRONG_FILE"]);
});

test("STATIC-01 · only, skip and todo are found in code but not in comments or strings", () => {
  const src = [
    'test.only("a", () => {});',
    'test("b", { skip: true }, () => {});',
    'test("c", { todo: "later" }, () => {});',
    "// test.skip(\"x\")",
    'const s = "test.only";',
    'test("d", () => {});',
  ].join("\n");
  assert.deepEqual(scanTestSource("f.ts", src).map((f) => f.line), [1, 2, 3]);
});

test("IMPORT-01 · oracle may not import the system under test or the SDK", () => {
  assert.deepEqual(checkImports("oracle.ts", 'import x from "node:assert";', "weight"), []);
  assert.equal(checkImports("oracle.ts", 'import { buy } from "#weight";', "weight").length, 1);
  assert.equal(checkImports("oracle.ts", 'import { freshGame } from "#sdk";', "weight").length, 1);
  assert.equal(checkImports("a.test.ts", 'import { buy } from "../../src/model.ts";', "weight").length, 1);
  assert.equal(checkImports("a.test.ts", 'const m = await import("#weight");', "weight").length, 1);
  assert.deepEqual(checkImports("a.test.ts", 'import { buy } from "#weight"; import { limit } from "./oracle.ts";', "weight"), []);
});
test("IMPORT-01 · output folder is validated (files, manifest scope, case naming)", () => {
  const dir = mkdtempSync(join(tmpdir(), "harness-import-"));
  writeFileSync(join(dir, "oracle.ts"), "export const limit = 20000;\n");
  writeFileSync(join(dir, "boundary.test.ts"), 'import test from "node:test";\n');
  writeFileSync(join(dir, "manifest.json"), JSON.stringify({ schema: 1, feature: "WEIGHT", level: "L2", files: ["tests/independent/WEIGHT/*.test.ts"],
    cases: [{ id: "WEIGHT-01 · OBL-WEIGHT-3 · x", rule: "WEIGHT-01", obligation: "OBL-WEIGHT-3" }] }));
  assert.deepEqual(checkOutput(dir, "WEIGHT").problems, []);
  writeFileSync(join(dir, "run.sh"), "curl x");
  mkdirSync(join(dir, "nested"));
  writeFileSync(join(dir, "manifest.json"), JSON.stringify({ schema: 1, feature: "WEIGHT", level: "L2", files: ["tests/**"],
    cases: [{ id: "wrong name", rule: "WEIGHT-01" }] }));
  const problems = checkOutput(dir, "WEIGHT").problems.map((p) => p.detail);
  assert.equal(problems.length, 4, problems.join("\n"));
});

test("SPEC-01 · WEIGHT draft is structurally valid; approval needs closed questions", () => {
  const prd = prdRows(readFileSync("docs/prd.md", "utf8"));
  const spec = loadSpec("WEIGHT");
  assert.deepEqual(checkSpec(spec, prd, () => true), []);
  const approved = { ...spec, status: "approved" as const, openQuestions: [{ id: "Q-WEIGHT-9", text: "open" }] };
  assert.ok(checkSpec(approved, prd, () => true).length > 0);
});
test("SPEC-01 · broken references are reported", () => {
  const prd = prdRows(readFileSync("docs/prd.md", "utf8"));
  const spec = loadSpec("WEIGHT");
  const broken = { ...spec, rules: spec.rules.map((r) => ({ ...r, obligations: [...r.obligations, "OBL-WEIGHT-99"] })) };
  assert.ok(checkSpec(broken, prd, () => true).some((e) => e.includes("OBL-WEIGHT-99")));
  assert.ok(checkSpec(spec, prd, () => false).some((e) => e.includes("contract")));
  assert.ok(checkSpec(spec, new Map(), () => true).some((e) => e.includes("docs/prd.md")));
});

test("TRACE-01 · an obligation is closed only by passing L1/L2 cases; L3 never closes it", () => {
  const t = buildTrace({
    rules: [{ id: "X-01", level: "Node", obligations: ["OBL-X-1", "OBL-X-2", "OBL-X-3"] }],
    obligations: [{ id: "OBL-X-1", rule: "X-01" }, { id: "OBL-X-2", rule: "X-01" }, { id: "OBL-X-3", rule: "X-01" }],
    cases: [{ id: "X-01 · OBL-X-1 · a", rule: "X-01", obligation: "OBL-X-1", level: "L2" }, { id: "X-01 · OBL-X-2 · b", rule: "X-01", obligation: "OBL-X-2", level: "L1" }],
    results: new Map([["X-01 · OBL-X-1 · a", ["pass"]], ["X-01 · OBL-X-2 · b", ["fail"]], ["X-01 · developer test", ["pass"]]]),
  });
  assert.deepEqual(t.open, ["OBL-X-2", "OBL-X-3"]);
  assert.deepEqual(t.developer.get("X-01")!.map((d) => d.name), ["X-01 · developer test"]);
});
