// Live negative controls: the real node:test runner with the harness event reporter, in a temp folder.
// They show that evaluateRun rejects what an actual broken run produces, not only hand-made logs.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { evaluateManifest, evaluateRun, manifestSchema, parseRunLog } from "../core/manifest-eval.ts";

// An absolute Windows path ("c:\...") is not a valid ESM specifier; it must be a file:// URL.
const reporter = pathToFileURL(resolve("harness/profiles/typescript-node/event-reporter.ts")).href;
const dir = mkdtempSync(join(tmpdir(), "harness-live-"));
const runner = (events: string, files: string[], extra: string[] = []) => [
  "--import", "tsx", ...extra, "--test", `--test-reporter=${reporter}`, `--test-reporter-destination=${events}`, ...files,
];
const run = (runId: string, args: string[]) => {
  // Inside `node --test`, NODE_TEST_CONTEXT would turn the nested runner into a reporting child.
  const { NODE_TEST_CONTEXT: _context, NODE_TEST_WORKER_ID: _worker, ...env } = process.env;
  return spawnSync(process.execPath, args, { env: { ...env, HARNESS_RUN_ID: runId }, stdio: "ignore", timeout: 60_000 });
};

test("EVID-04 · live: a file that dies after a passing test gives exit ≠ 0 and is rejected", () => {
  const file = join(dir, "dies.test.mjs");
  writeFileSync(file, 'import test from "node:test";\ntest("X-01 · OBL-X-1 · a", () => {});\ntest("X-01 · OBL-X-2 · b", () => { process.exit(7); });\n');
  const events = join(dir, "dies.jsonl");
  const r = run("live-1", runner(events, [file]));
  const log = parseRunLog(readFileSync(events, "utf8"));
  // Observed with Node 24: the runner reports only a file-level failure; per-test events are lost.
  assert.equal(log.runId, "live-1", "runner did not start");
  assert.ok(log.ended && log.tests.some((t) => t.status === "fail"), "the run ended with a failure record");
  assert.deepEqual(evaluateRun({ expectedRunId: "live-1", exitCode: r.status, signal: r.signal }, log).map((f) => f.code), ["RUNNER_EXIT"]);
  const manifest = manifestSchema.parse({ schema: 1, feature: "X", level: "L2", files: ["*"],
    cases: [{ id: "X-01 · OBL-X-1 · a", rule: "X-01" }, { id: "X-01 · OBL-X-2 · b", rule: "X-01" }] });
  assert.ok(evaluateManifest(manifest, log, () => true).some((f) => f.code === "MISSING"));
});

test("EVID-04 · live: a runner that never starts leaves the old log, which is rejected as stale", () => {
  const events = join(dir, "stale.jsonl");
  writeFileSync(events, '{"type":"run:start","at":"t","runId":"old"}\n{"type":"test","name":"X-01 · OBL-X-1 · a","file":"x","status":"pass"}\n{"type":"run:end","at":"t","counts":{"pass":1}}\n');
  const r = run("live-2", runner(events, [join(dir, "missing.test.mjs")], ["--no-such-flag"]));
  const codes = evaluateRun({ expectedRunId: "live-2", exitCode: r.status, signal: r.signal }, parseRunLog(readFileSync(events, "utf8"))).map((f) => f.code).sort();
  assert.deepEqual(codes, ["RUNNER_EXIT", "STALE_RESULTS"]);
});

test("EVID-04 · live: a runner killed mid-run is rejected", () => {
  // The test file kills its own runner (the parent process), as an external kill or a crash would.
  const file = join(dir, "kills.test.mjs");
  writeFileSync(file, 'import test from "node:test";\ntest("X-01 · OBL-X-1 · a", () => {});\ntest("X-01 · OBL-X-2 · b", async () => { process.kill(process.ppid); await new Promise((r) => setTimeout(r, 500)); });\n');
  const events = join(dir, "kills.jsonl");
  const r = run("live-3", runner(events, [file]));
  const log = parseRunLog(existsSync(events) ? readFileSync(events, "utf8") : null);
  // Guard against passing for the wrong reason: the run must really have started under this id.
  assert.equal(log.runId, "live-3", "runner did not start: " + (existsSync(events) ? readFileSync(events, "utf8") : "no log"));
  assert.equal(log.ended, false);
  const codes = evaluateRun({ expectedRunId: "live-3", exitCode: r.status, signal: r.signal }, log).map((f) => f.code);
  assert.ok(codes.includes("RUNNER_EXIT"), `run findings: ${codes.join()} (status ${r.status}, signal ${r.signal})`);
  const manifest = manifestSchema.parse({ schema: 1, feature: "X", level: "L2", files: ["*"],
    cases: [{ id: "X-01 · OBL-X-1 · a", rule: "X-01" }, { id: "X-01 · OBL-X-2 · b", rule: "X-01" }] });
  const m = evaluateManifest(manifest, log, () => true).map((f) => f.code);
  assert.ok(m.includes("NO_RESULTS") || m.includes("INCOMPLETE_RUN"), `manifest findings: ${m.join()}`);
});

test("EVID-04 · live: assertion failures are told apart from crashes and timeouts", () => {
  const file = join(dir, "kinds.test.mjs");
  writeFileSync(file, [
    'import test from "node:test"; import assert from "node:assert/strict";',
    'test("X-01 · assertion", () => { assert.equal(1, 2); });',
    'test("X-01 · crash", () => { null.x; });',
    'test("X-01 · timeout", { timeout: 50 }, () => new Promise((r) => setTimeout(r, 2000)));',
  ].join("\n"));
  const events = join(dir, "kinds.jsonl");
  run("live-4", runner(events, [file]));
  const log = parseRunLog(readFileSync(events, "utf8"));
  assert.equal(log.runId, "live-4", "runner did not start");
  const by = (n: string) => log.tests.find((t) => t.name === n);
  assert.deepEqual([by("X-01 · assertion")?.status, by("X-01 · assertion")?.failureKind], ["fail", "assertion"]);
  assert.deepEqual([by("X-01 · crash")?.status, by("X-01 · crash")?.failureKind], ["fail", "error"]);
  assert.notEqual(by("X-01 · timeout")?.failureKind, "assertion");
  assert.ok(by("X-01 · timeout")?.status === "cancelled" || by("X-01 · timeout")?.status === "fail");
});
