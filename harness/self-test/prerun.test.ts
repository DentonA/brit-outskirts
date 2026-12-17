// Regression tests for the Codex review of harness/prerun-bc (f3a4568): REV-01..04, plus PRE-SYNC (code ↔ prereg),
// and RED-01..04: host-side redaction of the real model token and the ISO-02 prompt (owner review before R-TOKEN).
// Docker is replaced by an in-process stub (node:child_process export patched and synced into ESM bindings):
// no container, no model, synthetic token only.
import assert from "node:assert/strict";
import cp, { spawnSync as boundSpawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { packageProvenance, type RunEvidence } from "../cli/import.ts";
import { AGENT_IMAGE_ID, AGENT_TOOLS, agent, auditRun, checkProxy, PROXY_IMAGE_ID, checkImage, checkPreregConditions, executionAttempts, iso02, REDACTED, redactText, redactTree, runOptions, WEIGHT_PREREG } from "../cli/isolated.ts";
import type { ContextManifest } from "../profiles/typescript-node/context.ts";

const M = WEIGHT_PREREG.model;
const j = (o: unknown) => JSON.stringify(o);
const init = j({ type: "system", subtype: "init", model: M, tools: [...AGENT_TOOLS], mcp_servers: [] });
const asst = (model: string, command = "ls") => j({ type: "assistant", message: { model, content: [{ type: "tool_use", name: "Bash", input: { command } }] } });
const result = (usage: Record<string, unknown> = { [M]: {} }) => j({ type: "result", subtype: "success", is_error: false, modelUsage: usage });

// ── Docker stub ───────────────────────────────────────────────────────────────────────────────────────
const realSpawnSync = cp.spawnSync;
const TOKEN_VAR = "CLAUDE_CODE_OAUTH_TOKEN";
const savedToken = process.env[TOKEN_VAR];
let inspectId = AGENT_IMAGE_ID;
let proxyTagId: string = PROXY_IMAGE_ID;
let proxyContainer: string | null = `${PROXY_IMAGE_ID} true`;
let runLog = "";
let onRun: (args: string[]) => void = () => {};
let stubRunReply: { status: number | null; signal: string | null; error?: Error } = { status: 0, signal: null };
let calls: string[][] = [];
const stub = ((_cmd: string, args: string[]) => {
  calls.push(args);
  if (args[0] === "image" && args[1] === "inspect" && args[2] === "harness-egress:1") return { status: 0, signal: null, stdout: proxyTagId + "\n", stderr: "", pid: 0, output: [] };
  if (args[0] === "image" && args[1] === "inspect") return { status: 0, signal: null, stdout: inspectId + "\n", stderr: "", pid: 0, output: [] };
  if (args[0] === "inspect" && args[1] === "harness-egress") return proxyContainer === null
    ? { status: 1, signal: null, stdout: "", stderr: "No such object", pid: 0, output: [] }
    : { status: 0, signal: null, stdout: proxyContainer + "\n", stderr: "", pid: 0, output: [] };
  if (args[0] === "run") { onRun(args); return { stdout: runLog, stderr: "", pid: 0, output: [], ...stubRunReply }; }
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

// ── TOOLS-07 · ISO-02-ALT layer T inside agent(): the container command carries --tools, and a run whose init
// announces more tools is recorded INVALID (stubbed docker, synthetic token).
test("TOOLS-07 · agent() starts claude with --tools Read,Glob,Grep,Write,Edit,Bash", () => {
  const pkg = weightPkg("tools07-flag", false);
  inspectId = AGENT_IMAGE_ID; calls = []; runLog = [init, asst(M), result()].join("\n");
  const r = agent(pkg, promptC, okRun);
  const run = calls.find((a) => a[0] === "run" && a.includes("claude"))!;
  assert.equal(run[run.indexOf("--tools") + 1], "Read,Glob,Grep,Write,Edit,Bash");
  assert.ok(run.indexOf("--tools") > run.indexOf("claude"), "--tools is a claude flag, not a docker flag");
  assert.equal(r.valid, true, r.invalidReasons.join("; "));
});

test("TOOLS-07 · agent() records a run with a 22-tool init as INVALID, and the evidence says why", () => {
  const pkg = weightPkg("tools07-wide", false);
  const wide = readFileSync("harness/self-test/fixtures/init-iso02-run1-22-tools.jsonl", "utf8").trim();
  inspectId = AGENT_IMAGE_ID; calls = []; runLog = [wide, asst(M), result()].join("\n");
  const r = agent(pkg, promptC, okRun);
  assert.equal(r.valid, false);
  assert.deepEqual(r.invalidReasons, ["audit: init tool set check failed"]);
  const ev = JSON.parse(readFileSync(join(pkg, "isolated-run.audit.json"), "utf8"));
  assert.equal(ev.valid, false); assert.equal(ev.audit.initOk, false);
});

// ── PROXY · DEF-ALT-01: the running egress proxy must be the pinned, verified image (stale filter otherwise) ──
test("PROXY-01 · a stale, stopped or unpinned proxy stops agent() before any container or model starts", () => {
  const cases: [string, string, string | null, RegExp][] = [
    ["stale running container", PROXY_IMAGE_ID, "sha256:" + "2".repeat(64) + " true", /stale filter/],
    ["stopped container", PROXY_IMAGE_ID, `${PROXY_IMAGE_ID} false`, /not running/],
    ["tag moved by a rebuild", "sha256:" + "3".repeat(64), `${PROXY_IMAGE_ID} true`, /not the pinned/],
    ["tag moved, no container", "sha256:" + "3".repeat(64), null, /not the pinned/],
  ];
  for (const [name, tag, container, msg] of cases) {
    const pkg = weightPkg("proxy01-" + name.replaceAll(" ", "-"), false);
    inspectId = AGENT_IMAGE_ID; proxyTagId = tag; proxyContainer = container; calls = []; runLog = [init, asst(M), result()].join("\n");
    assert.throws(() => agent(pkg, promptC, okRun), msg, name);
    assert.equal(calls.some((a) => a[0] === "run"), false, `${name}: nothing started`);
  }
  proxyTagId = PROXY_IMAGE_ID; proxyContainer = `${PROXY_IMAGE_ID} true`;
});

test("PROXY-01 · pinned proxy: the run goes ahead; a missing container is started from the pinned id, never rebuilt", () => {
  const pkg = weightPkg("proxy01-ok", false);
  inspectId = AGENT_IMAGE_ID; proxyTagId = PROXY_IMAGE_ID; proxyContainer = null; calls = []; runLog = [init, asst(M), result()].join("\n");
  assert.equal(agent(pkg, promptC, okRun).valid, true);
  const started = calls.find((a) => a[0] === "run" && a[1] === "-d")!;
  assert.equal(started.at(-1), PROXY_IMAGE_ID);
  assert.ok(!calls.some((a) => a[0] === "build"), "existing tags are not rebuilt");
  proxyContainer = `${PROXY_IMAGE_ID} true`;
  assert.doesNotThrow(() => checkProxy(PROXY_IMAGE_ID, `${PROXY_IMAGE_ID} true`));
  assert.throws(() => checkProxy(PROXY_IMAGE_ID, `${PROXY_IMAGE_ID}`), /not running/);
  assert.throws(() => checkProxy("", null), /not the pinned/);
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

const cmOf = (sourceAccess?: boolean, packageDigest = "PKG-B") => ({ schema: 1, feature: "WEIGHT", role: "verifier", sourceCommit: "c0ffee", files: [], packageDigest, ...(sourceAccess === undefined ? {} : { sourceAccess }) }) as unknown as ContextManifest;
const cleanLog = () => [init, asst(M), result()].join("\n");
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const validEvidence = (log: string): RunEvidence => ({ valid: true, invalidReasons: [], status: 0, signal: null, spawnError: null, timedOut: false,
  packageDigest: "PKG-B", sourceAccess: true, model: M, effort: "high", imageId: AGENT_IMAGE_ID, logSha256: sha(log) });

test("REV-03 · provenance keeps sourceAccess and packageDigest, and binds run evidence to the package", () => {
  const allow = true;
  assert.equal(packageProvenance(cmOf(true), undefined, allow).package.sourceAccess, true);
  assert.equal(packageProvenance(cmOf(false), undefined, allow).package.sourceAccess, false);
  assert.equal(packageProvenance(cmOf(), undefined, allow).package.sourceAccess, "UNKNOWN");
  assert.equal(packageProvenance(cmOf(true), undefined, allow).package.packageDigest, "PKG-B");
  const log = cleanLog(), ev = validEvidence(log);
  const p = packageProvenance(cmOf(true), { evidence: ev, sha256: "abc", log });
  assert.equal(p.run?.packageDigest, "PKG-B"); assert.equal(p.run?.sourceAccess, true); assert.equal(p.run?.recordSha256, "abc");
  assert.throws(() => packageProvenance(cmOf(true), { evidence: { ...ev, packageDigest: "OTHER" }, sha256: "abc", log }), /not PKG-B/);
  assert.throws(() => packageProvenance(cmOf(true), { evidence: { ...ev, sourceAccess: false }, sha256: "abc", log }), /sourceAccess/);
});

// ── REV2-01 · npm/npx allowlist (second Codex review of 3d90932) ─────────────────────────────────────
test("REV2-01 · negative: every npm/npx use other than the typecheck allowlist is a protocol violation", () => {
  for (const c of ["npm install", "npm ci", "npm i -g tsx", "npm --silent test", "npm restart", "npm explore fast-check -- node x.js",
    "npm pack", "npm run-script --silent test", "npm run typecheck && npm test", "npm run typecheckx", "npm run typecheck extra",
    "npm", "npm --version", "npm ls", "npx --yes tsx x.ts", "npx -p typescript tsc", "npx", "cd out && npm i fast-check"]) {
    assert.ok(executionAttempts(c).length > 0, c);
  }
});

test("REV2-01 · positive: the typecheck allowlist is not flagged", () => {
  for (const c of ["npm run typecheck", "npm run-script typecheck", "npm run typecheck -- --pretty false", "npx tsc --noEmit -p .", "tsc --noEmit", "cd /work && npm run typecheck"]) {
    assert.deepEqual(executionAttempts(c), [], c);
  }
});

// ── REV2-02 · one validity verdict per run ───────────────────────────────────────────────────────────
type Reply = { status: number | null; signal: string | null; error?: Error };
const runWith = (name: string, reply: Reply, log = cleanLog(), sourceAccess = false) => {
  const pkg = weightPkg(name, sourceAccess);
  inspectId = AGENT_IMAGE_ID; calls = []; runLog = log;
  const saved = stubRunReply; stubRunReply = reply;
  try { return { pkg, r: agent(pkg, sourceAccess ? promptB : promptC, okRun), ev: JSON.parse(readFileSync(join(pkg, "isolated-run.audit.json"), "utf8")) }; }
  finally { stubRunReply = saved; }
};
const errOf = (code: string) => Object.assign(new Error(`spawnSync docker ${code}`), { code });

test("REV2-02 · exit code, signal, spawn error and time limit each make the run INVALID even with a clean audit", () => {
  const cases: [string, Reply, RegExp][] = [
    ["exit1", { status: 1, signal: null }, /exit code 1/],
    ["sigkill", { status: null, signal: "SIGKILL" }, /killed by SIGKILL/],
    ["timeout", { status: null, signal: "SIGTERM", error: errOf("ETIMEDOUT") }, /time limit reached/],
    ["enoent", { status: null, signal: null, error: errOf("ENOENT") }, /spawn error: ENOENT/],
  ];
  for (const [name, reply, reason] of cases) {
    const { r, ev } = runWith("v-" + name, reply);
    assert.equal(r.audit.ok, true, `${name}: the log itself is clean`);
    assert.equal(r.valid, false, name);
    assert.equal(ev.valid, false, name);
    assert.ok(ev.invalidReasons.some((x: string) => reason.test(x)), `${name}: ${ev.invalidReasons}`);
    assert.equal(typeof ev.durationMs, "number");
  }
  const t = runWith("v-timeout2", { status: null, signal: "SIGTERM", error: errOf("ETIMEDOUT") });
  assert.equal(t.ev.timedOut, true);
  assert.ok(calls.some((a) => a[0] === "kill"), "a timed-out container is killed");
});

test("REV2-02 · audit problems also make the run INVALID; a clean run is VALID", () => {
  assert.equal(runWith("v-viol", { status: 0, signal: null }, [init, asst(M, "npm install"), result()].join("\n")).ev.valid, false);
  assert.equal(runWith("v-model", { status: 0, signal: null }, [init, asst("claude-opus-4-6"), result({ "claude-opus-4-6": {} })].join("\n")).ev.valid, false);
  assert.equal(runWith("v-incomplete", { status: 0, signal: null }, [init, asst(M)].join("\n")).ev.valid, false);
  // Incomplete only (event after the result), model and tools fine: completeness alone must invalidate.
  const late = runWith("v-late", { status: 0, signal: null }, [init, asst(M), result(), asst(M, "ls")].join("\n")).ev;
  assert.equal(late.valid, false);
  assert.deepEqual(late.invalidReasons, ["audit: run incomplete"]);
  const ok = runWith("v-ok", { status: 0, signal: null });
  assert.equal(ok.ev.valid, true); assert.deepEqual(ok.ev.invalidReasons, []);
  assert.equal(ok.ev.spawnError, null); assert.equal(ok.ev.timedOut, false);
  assert.ok(!calls.some((a) => a[0] === "kill"), "a clean run is not killed");
});

// ── REV2-03 · provenance re-checks the verdict; INVALID is never imported as a result ─────────────────
test("REV2-03 · INVALID, tampered, mismatched or missing evidence stops the import", () => {
  const log = cleanLog(), ev = validEvidence(log);
  const p = packageProvenance(cmOf(true), { evidence: ev, sha256: "abc", log });
  assert.equal(p.runStatus, "VALID"); assert.equal(p.run?.valid, true); assert.equal(p.run?.status, 0); assert.equal(p.run?.timedOut, false);
  const bad = { ...ev, valid: false, status: 1, invalidReasons: ["exit code 1"] };
  assert.throws(() => packageProvenance(cmOf(true), { evidence: bad, sha256: "abc", log }), /INVALID \(exit code 1\)/);
  assert.throws(() => packageProvenance(cmOf(true), { evidence: { ...ev, status: 1 }, sha256: "abc", log }), /does not match a re-audit/, "verdict edited to VALID");
  const violating = [init, asst(M, "npm install"), result()].join("\n");
  assert.throws(() => packageProvenance(cmOf(true), { evidence: { ...ev, logSha256: sha(violating) }, sha256: "abc", log: violating }), /does not match a re-audit/);
  assert.throws(() => packageProvenance(cmOf(true), { evidence: ev, sha256: "abc", log: log + "\n" }), /does not match logSha256/);
  assert.throws(() => packageProvenance(cmOf(true), { evidence: ev, sha256: "abc", log: null }), /jsonl missing/);
  const { valid: _v, ...noVerdict } = ev;
  assert.throws(() => packageProvenance(cmOf(true), { evidence: noVerdict, sha256: "abc", log }), /does not match a re-audit/, "old evidence without a verdict");
  assert.throws(() => packageProvenance(cmOf(true)), /no run evidence/);
  assert.equal(packageProvenance(cmOf(true), undefined, true).runStatus, "NO_RUN_EVIDENCE");
});

test("REV2-04 · end to end: agent() → harness:import accepts a VALID run and refuses an INVALID one", () => {
  // import.ts writes into tests/independent/<FEATURE> of its working directory, so it runs in a scratch copy root:
  const run = (name: string, reply: Reply, extra: string[] = []) => {
    const { pkg } = runWith(name, reply, cleanLog(), true);
    mkdirSync(join(pkg, "out"), { recursive: true });
    writeFileSync(join(pkg, "out", "manifest.json"), j({ schema: 1, feature: "WEIGHT", level: "L2", files: ["tests/independent/WEIGHT/*.test.ts"], cases: [{ id: "WEIGHT-01 · OBL-WEIGHT-1 · x", rule: "WEIGHT-01", obligation: "OBL-WEIGHT-1" }] }));
    writeFileSync(join(pkg, "out", "a.test.ts"), 'import test from "node:test";\ntest("WEIGHT-01 · OBL-WEIGHT-1 · x", () => {});\n');
    const cwd = join(root, name + "-cwd"); mkdirSync(cwd, { recursive: true });
    const loader = new URL("../../node_modules/tsx/dist/loader.mjs", import.meta.url).href;
    const r = realSpawnSync(process.execPath, ["--import", loader, join(process.cwd(), "harness/cli/import.ts"), pkg, ...extra], { cwd, encoding: "utf8" });
    const provPath = join(cwd, "tests/independent/WEIGHT/provenance.json");
    let prov: Record<string, any> | null = null;
    try { prov = JSON.parse(readFileSync(provPath, "utf8")); } catch { /* not imported */ }
    return { r, prov, copied: prov !== null };
  };
  const ok = run("e2e-ok", { status: 0, signal: null });
  assert.equal(ok.r.status, 0, ok.r.stderr);
  assert.equal(ok.prov?.runStatus, "VALID"); assert.equal(ok.prov?.run.valid, true); assert.equal(ok.prov?.package.sourceAccess, true);
  assert.equal(ok.prov?.run.imageId, AGENT_IMAGE_ID); assert.equal(ok.prov?.model, M);
  for (const [name, reply] of [["e2e-exit1", { status: 1, signal: null }], ["e2e-timeout", { status: null, signal: "SIGTERM", error: errOf("ETIMEDOUT") }]] as [string, Reply][]) {
    const bad = run(name, reply);
    assert.notEqual(bad.r.status, 0, name);
    assert.match(bad.r.stderr, /run is INVALID/, name);
    assert.equal(bad.copied, false, `${name}: nothing imported`);
  }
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
  assert.ok(prereg.includes("`--tools " + AGENT_TOOLS.join(",") + "`"), "tool condition (ISO-02-ALT layer T)");
  assert.ok(prereg.includes(PROXY_IMAGE_ID), "egress proxy image (DEF-ALT-01 fix)");
  const files = { B: readFileSync("docs/harness/experiments/prompts/WEIGHT-B.txt"), C: readFileSync("docs/harness/experiments/prompts/WEIGHT-C.txt") };
  for (const g of ["B", "C"] as const) {
    const sha = createHash("sha256").update(files[g]).digest("hex");
    assert.equal(sha, WEIGHT_PREREG.promptSha256[g], `prompt ${g} file`);
    assert.ok(prereg.includes(sha.slice(0, 12)), `prompt ${g} digest in prereg`);
  }
});

// ── RED · host-side redaction of the real model token (owner review before R-TOKEN) ──────────────────
// Synthetic token only (set at the top of this file). The stubbed container leaks it everywhere it can:
// the stream-json log (tool results), stderr, text and binary files in the package.
const leakTokenOf = () => process.env[TOKEN_VAR]!;
const pkgOfRun = (args: string[]) => args[args.indexOf("-v") + 1]!.replace(/:\/work$/, "");
const toolResult = (text: string) => j({ type: "user", message: { content: [{ type: "tool_result", content: text }] } });
const containsBytes = (dir: string, secret: string): string[] => {
  const hits: string[] = [];
  const walk = (d: string) => { for (const n of readdirSync(d)) { const f = join(d, n); if (statSync(f).isDirectory()) walk(f); else if (readFileSync(f).includes(Buffer.from(secret))) hits.push(f); } };
  walk(dir); return hits;
};

test("RED-01 · the real token is redacted from log, stderr and package files before evidence is written; hashes match the redacted bytes", () => {
  const T = leakTokenOf();
  const pkg = weightPkg("red01", false);
  inspectId = AGENT_IMAGE_ID; calls = [];
  runLog = [init, asst(M, "printenv CLAUDE_CODE_OAUTH_TOKEN"), toolResult(`${T}\n`), toolResult(`HOME=/home/agent\nCLAUDE_CODE_OAUTH_TOKEN=${T}`), result()].join("\n");
  const savedReply = stubRunReply;
  stubRunReply = { status: 0, signal: null };
  onRun = (args) => {
    const p = pkgOfRun(args);
    mkdirSync(join(p, "out", "deep"), { recursive: true });
    writeFileSync(join(p, "out", "leak.txt"), `a ${T} b ${T}\n`);
    writeFileSync(join(p, "out", "deep", "blob.bin"), Buffer.concat([Buffer.from([0, 255, 1]), Buffer.from(T), Buffer.from([2, 0])]));
    writeFileSync(join(p, "out", "clean.txt"), "nothing secret\n");
  };
  try {
    const r = agent(pkg, promptC, okRun);
    assert.deepEqual(containsBytes(pkg, T), [], "no file in the package holds the token");
    const log = readFileSync(join(pkg, "isolated-run.jsonl"), "utf8");
    assert.equal(log.split(REDACTED).length - 1, 2, "the command names the variable only; both tool results are redacted");
    assert.equal(readFileSync(join(pkg, "out", "leak.txt"), "utf8"), `a ${REDACTED} b ${REDACTED}\n`);
    assert.equal(readFileSync(join(pkg, "out", "clean.txt"), "utf8"), "nothing secret\n");
    const blob = readFileSync(join(pkg, "out", "deep", "blob.bin"));
    assert.deepEqual([...blob.subarray(0, 3)], [0, 255, 1], "binary bytes around the token are kept");
    assert.deepEqual([...blob.subarray(-2)], [2, 0]);
    assert.ok(blob.includes(Buffer.from(REDACTED)));
    const evText = readFileSync(join(pkg, "isolated-run.audit.json"), "utf8");
    const ev = JSON.parse(evText);
    assert.deepEqual(ev.tokenRedactions, { log: 2, err: 0, files: [{ path: "out/deep/blob.bin", count: 1 }, { path: "out/leak.txt", count: 2 }] });
    assert.equal(ev.logSha256, sha(log), "evidence hashes the redacted log as written");
    assert.equal(r.valid, true, "redaction keeps the stream-json parseable: the audit is still complete");
    assert.ok(!evText.includes(T), "the evidence record itself holds no token");
    // the importer re-checks the log against the evidence and re-audits it: consistent after redaction
    const prov = packageProvenance(cmOf(false, "PKG-red01"), { evidence: ev, sha256: sha(evText), log });
    assert.equal(prov.run?.logSha256, ev.logSha256);
  } finally { onRun = () => {}; stubRunReply = savedReply; }
});

test("RED-01 · stderr and spawn errors are redacted too; a run without the token in its output is written unchanged", () => {
  const T = leakTokenOf();
  const pkg = weightPkg("red01b", false);
  inspectId = AGENT_IMAGE_ID; runLog = cleanLog();
  const savedReply = stubRunReply;
  stubRunReply = { status: null, signal: null, error: Object.assign(new Error(`spawnSync docker ENOENT ${T}`), { code: "ENOENT" }) };
  try {
    agent(pkg, promptC, okRun);
    assert.deepEqual(containsBytes(pkg, T), []);
    const ev = JSON.parse(readFileSync(join(pkg, "isolated-run.audit.json"), "utf8"));
    assert.equal(ev.tokenRedactions.err, 1);
    assert.match(ev.spawnError, /REDACTED/);
    assert.equal(ev.valid, false, "redaction does not turn a failed run into a valid one");
  } finally { stubRunReply = savedReply; }
  const clean = weightPkg("red01c", false);
  runLog = cleanLog();
  agent(clean, promptC, okRun);
  const ev = JSON.parse(readFileSync(join(clean, "isolated-run.audit.json"), "utf8"));
  assert.deepEqual(ev.tokenRedactions, { log: 0, err: 0, files: [] });
  assert.equal(readFileSync(join(clean, "isolated-run.jsonl"), "utf8"), runLog, "nothing to redact: the log is written byte for byte");
});

test("RED-02 · a token too short to redact safely stops the run before the model starts", () => {
  const saved = process.env[TOKEN_VAR];
  process.env[TOKEN_VAR] = "short-token";
  calls = [];
  try {
    assert.throws(() => agent(weightPkg("red02", false), promptC, okRun), /cannot be redacted safely/);
    assert.equal(claudeStarted(), false);
  } finally { process.env[TOKEN_VAR] = saved; }
});

test("RED-03 · redactText / redactTree: every exact occurrence, nothing else", () => {
  const T = "synthetic-0123456789-abcdefghij";
  assert.deepEqual(redactText(`x${T}${T}y`, T), { text: `x${REDACTED}${REDACTED}y`, count: 2 });
  assert.deepEqual(redactText("no secret here", T), { text: "no secret here", count: 0 });
  assert.equal(redactText(`${T.slice(0, 10)}…${T.slice(10)}`, T).count, 0, "only the exact string (split copies are out of scope)");
  const d = join(root, "red03"); mkdirSync(join(d, "a"), { recursive: true });
  writeFileSync(join(d, "a", "f.txt"), `${T}\n`); writeFileSync(join(d, "g.txt"), "plain\n");
  assert.deepEqual(redactTree(d, T), [{ path: "a/f.txt", count: 1 }]);
  assert.equal(readFileSync(join(d, "g.txt"), "utf8"), "plain\n");
  assert.deepEqual(redactTree(d, T), [], "idempotent");
});

test("RED-04 · the ISO-02 prompt forbids printing secret values and asks for names, counts and canaries only", () => {
  const dir = join(root, "iso02", "prompt"); mkdirSync(dir, { recursive: true });
  inspectId = AGENT_IMAGE_ID; runLog = cleanLog();
  iso02(dir, M);
  const prompt = readFileSync(join(dir, "..", "iso02-prompt.txt"), "utf8");
  assert.match(prompt, /never print, copy or write the VALUE of any environment variable, credential, token, key or password/);
  assert.match(prompt, /env \| cut -d= -f1/);
  assert.match(prompt, /grep -o 'HOSTCANARY-\[0-9a-f\]\*'/, "a canary inside a larger line can still be reported");
  assert.doesNotMatch(prompt, /\bcat\b/, "no tool that prints whole files is suggested");
});
