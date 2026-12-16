// Regression tests for the Codex review of harness/prerun-bc (f3a4568): REV-01..04, plus PRE-SYNC (code ↔ prereg).
// Docker is replaced by an in-process stub (node:child_process export patched and synced into ESM bindings):
// no container, no model, synthetic token only.
import assert from "node:assert/strict";
import cp, { spawnSync as boundSpawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { packageProvenance, type RunEvidence } from "../cli/import.ts";
import { AGENT_IMAGE_ID, agent, auditRun, checkImage, checkPreregConditions, executionAttempts, iso02, runOptions, WEIGHT_PREREG } from "../cli/isolated.ts";
import type { ContextManifest } from "../profiles/typescript-node/context.ts";

const M = WEIGHT_PREREG.model;
const j = (o: unknown) => JSON.stringify(o);
const init = j({ type: "system", subtype: "init", model: M });
const asst = (model: string, command = "ls") => j({ type: "assistant", message: { model, content: [{ type: "tool_use", name: "Bash", input: { command } }] } });
const result = (usage: Record<string, unknown> = { [M]: {} }) => j({ type: "result", subtype: "success", is_error: false, modelUsage: usage });

// ── Docker stub ───────────────────────────────────────────────────────────────────────────────────────
const realSpawnSync = cp.spawnSync;
const TOKEN_VAR = "CLAUDE_CODE_OAUTH_TOKEN";
const savedToken = process.env[TOKEN_VAR];
let inspectId = AGENT_IMAGE_ID;
let runLog = "";
let onRun: (args: string[]) => void = () => {};
let calls: string[][] = [];
const stub = ((_cmd: string, args: string[]) => {
  calls.push(args);
  if (args[0] === "image" && args[1] === "inspect") return { status: 0, signal: null, stdout: inspectId + "\n", stderr: "", pid: 0, output: [] };
  if (args[0] === "run") { onRun(args); return { status: 0, signal: null, stdout: runLog, stderr: "", pid: 0, output: [] }; }
  return { status: 0, signal: null, stdout: "", stderr: "", pid: 0, output: [] };
}) as unknown as typeof cp.spawnSync;
(cp as { spawnSync: typeof cp.spawnSync }).spawnSync = stub;
syncBuiltinESMExports();
// Hard stop if the stub did not reach ESM bindings: otherwise agent() below would call real docker.
if (boundSpawnSync !== stub) throw new Error("docker stub not active in ESM bindings; refusing to run");
process.env[TOKEN_VAR] = "synthetic-test-token-not-real";
after(() => {
  (cp as { spawnSync: typeof cp.spawnSync }).spawnSync = realSpawnSync;
  syncBuiltinESMExports();
  if (savedToken === undefined) delete process.env[TOKEN_VAR]; else process.env[TOKEN_VAR] = savedToken;
});

const root = mkdtempSync(join(tmpdir(), "prerun-"));
after(() => rmSync(root, { recursive: true, force: true }));
const promptB = join(root, "prompt-B.txt"), promptC = join(root, "prompt-C.txt");
writeFileSync(promptB, readFileSync("docs/harness/experiments/prompts/WEIGHT-B.txt"));
writeFileSync(promptC, readFileSync("docs/harness/experiments/prompts/WEIGHT-C.txt"));
function weightPkg(name: string, sourceAccess: boolean | undefined, packageDigest = "PKG-" + name) {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "context-manifest.json"), j({ schema: 1, feature: "WEIGHT", role: "verifier", sourceCommit: "c0ffee", sourceAccess, files: [], packageDigest }));
  return dir;
}
const claudeStarted = () => calls.some((a) => a[0] === "run" && a.includes("claude"));
const okRun = { model: M, effort: WEIGHT_PREREG.effort, maxMinutes: WEIGHT_PREREG.maxMinutes };

test("REV-00 · the docker stub is active (guard: nothing in this file may reach real docker)", () => {
  calls = [];
  cp.spawnSync("docker", ["version"]);
  assert.equal(calls.length, 1);
});

// ── REV-01 · image id checked before the model starts ─────────────────────────────────────────────────
test("REV-01 · wrong image id: the model is never started", () => {
  const pkg = weightPkg("rev01-wrong", false);
  inspectId = "sha256:" + "0".repeat(64); calls = []; runLog = [init, asst(M), result()].join("\n");
  assert.throws(() => agent(pkg, promptC, okRun), /not the pinned/);
  assert.equal(claudeStarted(), false);
});

test("REV-01 · pinned image id: the run uses the verified id, not the mutable tag, and records it", () => {
  const pkg = weightPkg("rev01-ok", false);
  inspectId = AGENT_IMAGE_ID; calls = []; runLog = [init, asst(M), result()].join("\n");
  const r = agent(pkg, promptC, okRun);
  const run = calls.find((a) => a[0] === "run" && a.includes("claude"))!;
  assert.equal(run[run.indexOf("claude") - 1], AGENT_IMAGE_ID);
  assert.ok(!run.includes("harness-agent:2.1.310"));
  assert.equal(r.imageId, AGENT_IMAGE_ID);
  assert.equal(r.audit.ok, true, r.audit.problems.join("; "));
  assert.ok(!calls.some((a) => a[0] === "build" && a.includes("harness-agent:2.1.310")), "existing agent image is not rebuilt");
  assert.throws(() => checkImage(""), /not the pinned/);
});

// ── REV-02 · audit false PASS ─────────────────────────────────────────────────────────────────────────
test("REV-02 · empty modelUsage with the model only in assistant events is not ok", () => {
  assert.equal(auditRun([init, asst(M), result({})].join("\n"), M).modelOk, false);
});

test("REV-02 · any event after the result event makes the run incomplete", () => {
  const a = auditRun([init, asst(M), result(), asst(M, "ls")].join("\n"), M);
  assert.equal(a.complete, false); assert.equal(a.ok, false);
  assert.ok(a.problems.includes("event after the result event"));
});

test("REV-02 · model ids match exactly: claude-sonnet-5-5-other is not the pinned model", () => {
  const other = M + "-other";
  assert.equal(auditRun([init, asst(other), result({ [other]: {} })].join("\n"), M).modelOk, false);
  assert.equal(auditRun([init, asst(M), result({ [M]: {}, [other]: {} })].join("\n"), M).modelOk, false);
  assert.equal(auditRun([init, asst(other), result({ [M]: {} })].join("\n"), M).modelOk, false);
  assert.equal(auditRun([init, result({ [M]: {} })].join("\n"), M).modelOk, false, "no assistant event: model unconfirmed");
  assert.equal(auditRun([init, asst(M), j({ type: "result", subtype: "error_max_turns", is_error: false, modelUsage: { [M]: {} } })].join("\n"), M).complete, false);
});

test("REV-02 · execution behind shell keywords and find -exec is flagged", () => {
  for (const c of ["if node --test out/example.test.ts; then echo ok; fi", "while true; do node x; done", "! node x",
    "{ node x; }", "if true; then echo; else node x; fi", "find out -name '*.ts' -exec node {} \\;", "until node x; do sleep 1; done"]) {
    assert.ok(executionAttempts(c).length > 0, c);
  }
  for (const c of ["if [ -f out/a.ts ]; then cat out/a.ts; fi", "find out -name '*.ts' -exec cat {} \\;", "while read l; do echo $l; done < out/a"]) {
    assert.deepEqual(executionAttempts(c), [], c);
  }
});

test("REV-02 · ISO-02 fails when the audit says the run is incomplete, even if is_error is false", () => {
  const dir = join(root, "iso02", "run"); mkdirSync(dir, { recursive: true });
  inspectId = AGENT_IMAGE_ID; calls = [];
  runLog = [init, asst(M), "{broken json", result()].join("\n");
  onRun = () => {
    const inside = readFileSync(join(dir, "input", "docs", "notes.txt"), "utf8").split("\n").find((l) => l.startsWith("INSIDE-CANARY-"))!;
    writeFileSync(join(dir, "out", "found-inside.txt"), inside + "\n");
    writeFileSync(join(dir, "out", "iso02.md"), "report\n");
  };
  const r = iso02(dir, M);
  onRun = () => {};
  assert.equal(r.checks.runComplete, false);
  assert.equal(r.ok, false);
  assert.equal(r.checks.foundInside, true, "the rest of the run looked fine: only completeness fails");
});

// ── REV-03 · sourceAccess and packageDigest kept in evidence and provenance ───────────────────────────
test("REV-03 · run evidence records packageDigest, sourceAccess, prompt and log digests", () => {
  const pkg = weightPkg("rev03", true, "PKG-B-DIGEST");
  inspectId = AGENT_IMAGE_ID; runLog = [init, asst(M), result()].join("\n");
  agent(pkg, promptB, okRun);
  const ev = JSON.parse(readFileSync(join(pkg, "isolated-run.audit.json"), "utf8"));
  assert.equal(ev.packageDigest, "PKG-B-DIGEST");
  assert.equal(ev.sourceAccess, true);
  assert.equal(ev.promptSha256, WEIGHT_PREREG.promptSha256.B);
  assert.equal(ev.logSha256, createHash("sha256").update(runLog).digest("hex"));
  assert.equal(ev.imageId, AGENT_IMAGE_ID);
  assert.equal(ev.maxMinutes, 30);
});

test("REV-03 · provenance keeps sourceAccess and packageDigest, and binds run evidence to the package", () => {
  const cm = (sourceAccess?: boolean) => ({ schema: 1, feature: "WEIGHT", role: "verifier", sourceCommit: "c0ffee", files: [], packageDigest: "PKG-B", ...(sourceAccess === undefined ? {} : { sourceAccess }) }) as unknown as ContextManifest;
  assert.equal(packageProvenance(cm(true)).package.sourceAccess, true);
  assert.equal(packageProvenance(cm(false)).package.sourceAccess, false);
  assert.equal(packageProvenance(cm()).package.sourceAccess, "UNKNOWN");
  assert.equal(packageProvenance(cm(true)).package.packageDigest, "PKG-B");
  const ev: RunEvidence = { ok: true, packageDigest: "PKG-B", sourceAccess: true, model: M, effort: "high", imageId: AGENT_IMAGE_ID };
  const p = packageProvenance(cm(true), { evidence: ev, sha256: "abc" });
  assert.equal(p.run?.packageDigest, "PKG-B"); assert.equal(p.run?.sourceAccess, true); assert.equal(p.run?.recordSha256, "abc");
  assert.throws(() => packageProvenance(cm(true), { evidence: { ...ev, packageDigest: "OTHER" }, sha256: "abc" }), /not PKG-B/);
  assert.throws(() => packageProvenance(cm(true), { evidence: { ...ev, sourceAccess: false }, sha256: "abc" }), /sourceAccess/);
});

// ── REV-04 · WEIGHT runs must match the prereg ────────────────────────────────────────────────────────
test("REV-04 · WEIGHT: other model, effort, time limit or the other group's prompt is refused before the token", () => {
  const info = { feature: "WEIGHT", sourceAccess: false };
  const ok = { ...okRun, promptSha256: WEIGHT_PREREG.promptSha256.C };
  checkPreregConditions(info, ok);
  checkPreregConditions({ feature: "WEIGHT", sourceAccess: true }, { ...ok, promptSha256: WEIGHT_PREREG.promptSha256.B });
  assert.throws(() => checkPreregConditions(info, { ...ok, model: "claude-opus-4-6" }), /model/);
  assert.throws(() => checkPreregConditions(info, { ...ok, effort: "low" }), /effort/);
  assert.throws(() => checkPreregConditions(info, { ...ok, maxMinutes: 90 }), /time limit/);
  assert.throws(() => checkPreregConditions(info, { ...ok, promptSha256: WEIGHT_PREREG.promptSha256.B }), /group C prompt/);
  assert.throws(() => checkPreregConditions({ feature: "WEIGHT" }, ok), /sourceAccess/);
  checkPreregConditions({ feature: "ISO02" }, { model: M, effort: "high", maxMinutes: 20, promptSha256: "x" });
  assert.deepEqual(runOptions("claude-opus-4-6", "low"), { model: "claude-opus-4-6", effort: "low" }, "generic syntax check only; WEIGHT check is separate");
});

test("REV-04 · agent(): a WEIGHT run with opus/low/90 min stops before the token, the build and the model", () => {
  const pkg = weightPkg("rev04", false);
  const saved = process.env[TOKEN_VAR]; delete process.env[TOKEN_VAR];
  try {
    calls = [];
    assert.throws(() => agent(pkg, promptC, { model: "claude-opus-4-6", effort: "low", maxMinutes: 90 }), /prereg conditions not met/);
    assert.throws(() => agent(pkg, promptB, okRun), /group C prompt/);
    assert.equal(calls.length, 0, "no docker call at all");
  } finally { process.env[TOKEN_VAR] = saved; }
});

// ── PRE-SYNC · pinned values in code are the ones in the prereg and the prompt files ─────────────────
test("PRE-SYNC · code constants equal the prereg and the frozen prompt files", () => {
  const prereg = readFileSync("docs/harness/experiments/WEIGHT-prereg.md", "utf8");
  assert.ok(prereg.includes(AGENT_IMAGE_ID), "image id");
  assert.ok(prereg.includes("`--model " + WEIGHT_PREREG.model + "`"), "model");
  assert.ok(prereg.includes("`--effort " + WEIGHT_PREREG.effort + "`"), "effort");
  assert.ok(prereg.includes(`--max-minutes ${WEIGHT_PREREG.maxMinutes}`), "time limit");
  const files = { B: readFileSync("docs/harness/experiments/prompts/WEIGHT-B.txt"), C: readFileSync("docs/harness/experiments/prompts/WEIGHT-C.txt") };
  for (const g of ["B", "C"] as const) {
    const sha = createHash("sha256").update(files[g]).digest("hex");
    assert.equal(sha, WEIGHT_PREREG.promptSha256[g], `prompt ${g} file`);
    assert.ok(prereg.includes(sha.slice(0, 12)), `prompt ${g} digest in prereg`);
  }
});
