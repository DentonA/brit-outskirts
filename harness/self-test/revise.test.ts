import assert from "node:assert/strict";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fixture } from "./fixture.ts";
import { evaluateRun, parseRunLog } from "../core/manifest-eval.ts";
import { checkEvidence } from "../core/evidence.ts";
import { digestOf, featureDigests, featureFiles } from "../profiles/typescript-node/target.ts";

test("reject concatenated runs and out-of-order events", () => {
  const start = { type: "run:start", runId: "new" };
  const end = { type: "run:end" };
  const pass = { type: "test", name: "abc", file: "a", status: "pass" };
  for (const events of [[{ ...start, runId: "old" }, pass, end, start], [start, end, pass], [pass, start, end], [start, pass, end, end]]) {
    const log = parseRunLog(events.map(e => JSON.stringify(e)).join("\n"));
    assert.ok(evaluateRun({ expectedRunId: "new", exitCode: 0, signal: null }, log).length);
  }
});

test("reject inconsistent evidence and wrong feature", () => {
  const target = { headSha: null, dirty: true, specDigest: "s", contractDigest: "c", testBundleDigest: "t", sutDigest: "u", feature: "X" };
  const run = { runId: "id", exitCode: 0, signal: null, counts: { pass: 1 }, eventsDigest: "abc" };
  const record = { schema: 1, feature: "X", level: "E1", limitations: ["local"], producedAt: "t",
    target: { headSha: null, dirty: true, specDigest: "s", contractDigest: "c", testBundleDigest: "t", sutDigest: "u" }, run, verdict: "PASS", findings: [] };
  assert.ok(checkEvidence(record, target).ok);
  for (const patch of [{ feature: "OTHER" }, { findings: [{ code: "MISSING", detail: "abc" }] },
    { run: { ...run, counts: { fail: 1 } } }, { run: { ...run, eventsDigest: "none" } }]) {
    assert.equal(checkEvidence({ ...record, ...patch }, target).ok, false);
  }
});

test("verify rejects a second copy of L1 in the L2 slot", t => {
  const { cwd, cli } = fixture(t);
  const dir = join(cwd, "tests/independent/WEIGHT");
  mkdirSync(dir, { recursive: true });
  cpSync(join(cwd, "tests/protected/WEIGHT.manifest.json"), join(dir, "manifest.json"));
  const r = cli("verify", "WEIGHT");
  assert.match(r.out, /INVALID_MANIFEST/);
  assert.equal(r.status, 1);
});

test("trace cannot reuse an old pass or a generic log", t => {
  const { cwd, cli } = fixture(t);
  const r = cli("verify", "WEIGHT");
  assert.equal(r.status, 0, r.out);
  const path = join(cwd, "test-results/events-WEIGHT.jsonl");
  cpSync(path, join(cwd, "test-results/events-independent.jsonl"));
  assert.match(cli("trace", "WEIGHT").out, /Obligations closed: [1-9]/);
  writeFileSync(join(cwd, "src/new.ts"), "export {};");
  assert.match(cli("trace", "WEIGHT").out, /Obligations closed: 0\//);
  rmSync(join(cwd, "src/new.ts"));
  writeFileSync(path, readFileSync(path, "utf8") + "\n");
  assert.match(cli("trace", "WEIGHT").out, /Obligations closed: 0\//);
});

test("execution inputs invalidate evidence", t => {
  const { cwd, git } = fixture(t);
  const ff = featureFiles("WEIGHT", git("ls-files", "--others").split("\n"), cwd);
  for (const f of ["package.json", "harness/cli/verify.ts", "harness/core/manifest-eval.ts", "harness/profiles/typescript-node/event-reporter.ts"]) {
    const before = featureDigests(ff, cwd);
    writeFileSync(join(cwd, f), "\n", { flag: "a" });
    assert.notDeepEqual(featureDigests(ff, cwd), before, f);
  }
});

test("reject a contradictory reporter summary", () => {
  const events = [{ type: "run:start", runId: "new" }, { type: "test", name: "abc", file: "a", status: "pass" },
    { type: "run:end", counts: { fail: 1 } }];
  const log = parseRunLog(events.map(e => JSON.stringify(e)).join("\n"));
  assert.ok(evaluateRun({ expectedRunId: "new", exitCode: 0, signal: null }, log).length);
});

test("accept a frozen L2 suite and reject added files", t => {
  const { cwd, cli } = fixture(t);
  const base = "tests/independent/WEIGHT";
  const dir = join(cwd, base);
  mkdirSync(dir, { recursive: true });
  const id = "WEIGHT-01 · fixture";
  writeFileSync(join(dir, "a.test.ts"), 'import test from "node:test"; test("' + id + '", () => {});');
  writeFileSync(join(dir, "manifest.json"), JSON.stringify({ schema: 1, feature: "WEIGHT", level: "L2",
    files: [base + "/*.test.ts"], cases: [{ rule: "WEIGHT-01", id }] }));
  const files = [base + "/a.test.ts", base + "/manifest.json"];
  writeFileSync(join(dir, "provenance.json"), JSON.stringify({ schema: 1, role: "verifier", feature: "WEIGHT",
    frozen: { files, digest: digestOf(files, cwd) } }));
  const r = cli("verify", "WEIGHT");
  assert.equal(r.status, 0, r.out);
  writeFileSync(join(dir, "oracle.ts"), "export {};");
  assert.match(cli("verify", "WEIGHT").out, /FROZEN_BUNDLE_CHANGED/);
});

test("verify fails when a manifest has no executable tests", t => {
  const { cwd, cli } = fixture(t);
  rmSync(join(cwd, "tests/protected/WEIGHT.test.ts"));
  const r = cli("verify", "WEIGHT");
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /NO_RESULTS/);
  const record = JSON.parse(readFileSync(join(cwd, "test-results/evidence-WEIGHT.json"), "utf8"));
  assert.equal(record.verdict, "FAIL");
});
