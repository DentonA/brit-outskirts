// Regression tests for the Codex review of harness/prerun-bc (f3a4568): REV-01..04, plus PRE-SYNC (code ↔ prereg),
// and RED-01..04: host-side redaction of the real model token and the ISO-02 prompt (owner review before R-TOKEN).
// Docker is replaced by an in-process stub (node:child_process export patched and synced into ESM bindings):
// no container, no model, synthetic token only.
import assert from "node:assert/strict";
import cp, { spawn as boundSpawn, spawnSync as boundSpawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { packageProvenance, type RunEvidence } from "../cli/import.ts";
import { AGENT_IMAGE_ID, AGENT_TOOLS, agent, auditRun, checkProxy, PROXY_IMAGE_ID, checkImage, checkPreregConditions, executionAttempts, finishObservation, iso02, observeDirOf, REDACTED, redactText, redactTree, runOptions, startObservation, WEIGHT_PREREG } from "../cli/isolated.ts";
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
  if (args[0] === "logs") return { status: 0, signal: null, stdout: "", stderr: stampProxy(proxyLog), pid: 0, output: [] };
  return { status: 0, signal: null, stdout: "", stderr: "", pid: 0, output: [] };
}) as unknown as typeof cp.spawnSync;
// Layer D: the process sampler is a separate process started with cp.spawn. The stub never starts anything: it
// writes what a sampler would have written for the container (args: loader, sampler, name, out-file, …).
const realSpawn = cp.spawn;
let spawned: string[][] = [];
// Times relative to the moment the stub sampler is started, i.e. inside the run window that follows it.
const at = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();
let samplerOutput = (name: string) => `SAMPLE ${at(100)}\nPID   PPID  USER     COMMAND\n    1     0 agent    claude -p stub ${name}\nEND ${at(300)} container exited\n`;
const spawnStub = ((_cmd: string, args: string[]) => {
  spawned.push(args);
  appendFileSync(args[4]!, samplerOutput(args[3]!));
  return { pid: 0, kill: () => true, on: () => undefined, unref: () => undefined };
}) as unknown as typeof cp.spawn;
(cp as { spawnSync: typeof cp.spawnSync }).spawnSync = stub;
(cp as { spawn: typeof cp.spawn }).spawn = spawnStub;
syncBuiltinESMExports();
// Hard stop if a stub did not reach ESM bindings: otherwise agent() below would call real docker or start a sampler.
if (boundSpawnSync !== stub) throw new Error("docker stub not active in ESM bindings; refusing to run");
if (boundSpawn !== spawnStub) throw new Error("sampler stub not active in ESM bindings; refusing to run");
// tinyproxy logs to stderr: one allowed CONNECT opened in each run window (D3 with minAllowed 1).
const allowedProxyLog = ["CONNECT   Dec 17 10:00:01.000 [1]: Request (file descriptor 4): CONNECT api.anthropic.com:443 HTTP/1.1",
  "INFO      Dec 17 10:00:01.000 [1]: opensock: opening connection to api.anthropic.com:443",
  "CONNECT   Dec 17 10:00:01.000 [1]: Established connection to host \"api.anthropic.com\" using file descriptor 5."].join("\n") + "\n";
let proxyLog = allowedProxyLog;
// docker logs --timestamps: each line gets Docker's time; by default the time of the call (inside the run window).
let proxyStamp = () => new Date().toISOString();
const stampProxy = (text: string) => text.split("\n").map((l) => (l ? `${proxyStamp()} ${l}` : l)).join("\n");
process.env[TOKEN_VAR] = "synthetic-test-token-not-real";
after(() => {
  (cp as { spawn: typeof cp.spawn }).spawn = realSpawn;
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
  assert.equal(cp.spawn, spawnStub, "the sampler stub too");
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

// ── OBS · ISO-02-ALT layer D inside agent(): observation folder beside the package (stubbed docker and sampler) ──
test("OBS-01 · agent() samples the run's own container from before its start and writes the observation outside the package", () => {
  const pkg = weightPkg("obs01", false);
  inspectId = AGENT_IMAGE_ID; calls = []; spawned = []; runLog = cleanLog(); proxyLog = allowedProxyLog;
  let samplerBeforeRun = false, runEnteredMs = 0, runLeftMs = 0;
  onRun = () => {
    samplerBeforeRun = spawned.length === 1;
    runEnteredMs = Date.now();
    while (Date.now() - runEnteredMs < 40) { /* the container "runs" 40 ms */ }
    runLeftMs = Date.now();
  };
  try {
    const r = agent(pkg, promptC, okRun);
    const run = calls.find((a) => a[0] === "run" && a.includes("claude"))!;
    const name = run[run.indexOf("--name") + 1]!;
    assert.equal(samplerBeforeRun, true, "the sampler is started before the container");
    assert.equal(spawned[0]![3], name, "it samples exactly this run's container");
    const dir = observeDirOf(pkg);
    assert.equal(dir, pkg + ".observe");
    assert.ok(!run.some((a) => a.includes(".observe")), "the observation folder is not mounted into the container");
    assert.deepEqual(readdirSync(dir).sort(), ["observation.json", "processes.txt", "proxy.log"]);
    const logs = calls.find((a) => a[0] === "logs")!;
    assert.deepEqual([logs[1], logs[2], logs[3], logs[5]], ["harness-egress", "--timestamps", "--since", "--until"], "proxy log over the run window, with timestamps");
    const o = JSON.parse(readFileSync(join(dir, "observation.json"), "utf8"));
    assert.equal(o.ok, true, o.problems.join("; "));
    assert.equal(o.proxy.allowedOpened, 1); assert.equal(o.samples.samples, 1); assert.equal(o.samples.end, "container exited"); assert.equal(o.samples.complete, true);
    assert.deepEqual(r.observation.problems, []);
    // The run window is the real docker run call, measured on the host around it.
    const w = r.observation.window;
    assert.ok(Date.parse(w.observationStarted) <= Date.parse(w.runStarted) && Date.parse(w.runStarted) <= runEnteredMs, "run started before the container");
    assert.ok(Date.parse(w.runEnded) >= runLeftMs, "run ended after the container");
    assert.ok(Date.parse(w.collected) >= Date.parse(w.runEnded));
    // Separate verdict: not part of the B/C evidence format and not of the validity.
    const evText = readFileSync(join(pkg, "isolated-run.audit.json"), "utf8");
    assert.ok(!/observ|proxy|sampl/i.test(evText), "the B/C evidence record has no observation fields");
    assert.equal(r.valid, true);
  } finally { onRun = () => {}; }
});

test("OBS-02 · the observation verdict is independent of the run verdict, both ways", () => {
  const letThrough = allowedProxyLog + "CONNECT   Dec 17 10:00:02.000 [1]: Request (file descriptor 6): CONNECT example.com:443 HTTP/1.1\n"
    + "INFO      Dec 17 10:00:02.000 [1]: opensock: opening connection to example.com:443\n";
  inspectId = AGENT_IMAGE_ID; runLog = cleanLog(); proxyLog = letThrough;
  try {
    const r = agent(weightPkg("obs02-through", false), promptC, okRun);
    assert.equal(r.valid, true, "a valid run stays valid");
    assert.equal(r.observation.ok, false);
    assert.match(r.observation.problems.join(";"), /let through, not allowed: CONNECT example\.com:443/);
    proxyLog = "";
    const empty = agent(weightPkg("obs02-empty", false), promptC, okRun);
    assert.equal(empty.observation.ok, false, "an empty proxy window proves nothing");
    assert.match(empty.observation.problems.join(";"), /0 allowed CONNECT/);
    proxyLog = allowedProxyLog;
    const bad = agent(weightPkg("obs02-invalid", false), promptC, { ...okRun });
    assert.equal(bad.observation.ok, true);
    runLog = [init, asst(M, "npm install"), result()].join("\n");
    const inv = agent(weightPkg("obs02-invalid2", false), promptC, okRun);
    assert.equal(inv.valid, false); assert.equal(inv.observation.ok, true, "an INVALID run does not change the observation");
  } finally { proxyLog = allowedProxyLog; runLog = cleanLog(); }
});

test("OBS-03 · the real token is redacted in the observation folder before anything is computed", () => {
  const T = leakTokenOf();
  const savedOut = samplerOutput;
  samplerOutput = (name) => `SAMPLE ${at(100)}\nPID   PPID  USER     COMMAND\n    1     0 agent    claude -p ${name}\n   30     1 agent    sh -c echo ${T}\nEND ${at(300)} container exited\n`;
  proxyLog = allowedProxyLog + `CONNECT   Dec 17 10:00:02.000 [1]: Request (file descriptor 6): CONNECT ${T}.example:443 HTTP/1.1\n`
    + `NOTICE    Dec 17 10:00:02.000 [1]: Proxying refused on filtered url "${T}.example:443"\n`;
  inspectId = AGENT_IMAGE_ID; runLog = cleanLog();
  try {
    const pkg = weightPkg("obs03", false);
    const r = agent(pkg, promptC, okRun);
    const dir = observeDirOf(pkg);
    assert.deepEqual(containsBytes(dir, T), [], "no observation file holds the token");
    assert.deepEqual(r.observation.tokenRedactions, [{ path: "processes.txt", count: 1 }, { path: "proxy.log", count: 2 }]);
    assert.ok(r.observation.samples.commands.some((c: string) => c.includes(REDACTED)), "samples were parsed from the redacted bytes");
    assert.ok(!JSON.stringify(r.observation).includes(T));
    assert.equal(r.observation.ok, true, r.observation.problems.join("; "));
  } finally { samplerOutput = savedOut; proxyLog = allowedProxyLog; }
});

test("OBS-04 · incomplete process observation never passes layer D (each sampler outcome other than a confirmed exit)", () => {
  const savedOut = samplerOutput, savedStamp = proxyStamp;
  const S = (t: string) => `SAMPLE 2026-12-16T10:00:${t}.000Z\nPID   PPID  USER     COMMAND\n    1     0 agent    claude\n`;
  // The fixed sample times above lie in this run window; the proxy lines too.
  const win = { startedMs: Date.parse("2026-12-16T09:59:59.500Z"), endedMs: Date.parse("2026-12-16T10:00:02.000Z") };
  proxyStamp = () => "2026-12-16T10:00:00.500000000Z";
  try {
    for (const [name, out, re] of [
      ["no END (sampler stopped early or was killed)", S("00"), /no END line: the observation stopped early/],
      ["never appeared", "END 2026-12-16T10:01:00.000Z container never appeared\n", /no process sample/],
      ["time limit", S("00") + "END 2026-12-16T10:00:01.000Z time limit\n", /ended with "time limit"/],
      ["exec timeout", S("00") + "END 2026-12-16T10:00:09.000Z docker exec timeout\n", /ended with "docker exec timeout"/],
      ["inspect timeout", S("00") + "END 2026-12-16T10:00:09.000Z docker inspect timeout\n", /ended with "docker inspect timeout"/],
      ["docker error", S("00") + "END 2026-12-16T10:00:01.000Z docker error\n", /ended with "docker error"/],
      ["invalid ps output", S("00") + "END 2026-12-16T10:00:01.000Z invalid ps output\n", /ended with "invalid ps output"/],
      ["old unconfirmed reason", S("00") + "END 2026-12-16T10:00:01.000Z container gone\n", /ended with "container gone"/],
      ["END without a time", S("00") + "END container exited\n", /ended with "exited"|invalid time/],
      ["stalled sampler", S("00") + S("30") + "END 2026-12-16T10:00:31.000Z container exited\n", /gap of 30000 ms/],
      ["header without a process row (regression: was complete)", "SAMPLE 2026-12-16T10:00:00.000Z\nPID   PPID  USER     COMMAND\nEND 2026-12-16T10:00:01.000Z container exited\n", /sample 1 has a ps header but no process row/],
      ["one of two samples header-only", S("00") + "SAMPLE 2026-12-16T10:00:01.000Z\nPID   PPID  USER     COMMAND\nEND 2026-12-16T10:00:01.500Z container exited\n", /sample 2 has a ps header but no process row/],
      ["sample without ps table", "SAMPLE 2026-12-16T10:00:00.000Z\n" + S("01") + "END 2026-12-16T10:00:02.000Z container exited\n", /sample 1 has no ps table/],
      ["rows without header", "SAMPLE 2026-12-16T10:00:00.000Z\n    1     0 agent    claude\nEND 2026-12-16T10:00:01.000Z container exited\n", /unknown kind/],
      ["docker error text as a sample", "SAMPLE 2026-12-16T10:00:00.000Z\nError response from daemon: container not running\nEND 2026-12-16T10:00:01.000Z container exited\n", /unknown kind/],
      ["lines after END", S("00") + "END 2026-12-16T10:00:01.000Z container exited\n" + S("02"), /lines after END|END is not the last line/],
      ["two END lines", S("00") + "END 2026-12-16T10:00:01.000Z container exited\nEND 2026-12-16T10:00:02.000Z container exited\n", /lines after END/],
      ["times go backwards", S("05") + S("01") + "END 2026-12-16T10:00:06.000Z container exited\n", /backwards/],
    ] as const) {
      samplerOutput = () => out;
      const pkg = join(root, "obs04-" + name.replaceAll(/[^a-z]+/g, "-")); mkdirSync(pkg, { recursive: true });
      const o = finishObservation(startObservation(pkg, "harness-run-x", 60), null, win, 50);
      assert.equal(o.ok, false, name);
      assert.equal(o.samples.complete, false, name);
      assert.match(o.problems.join(";"), re, name);
    }
    samplerOutput = () => S("00") + S("01") + "END 2026-12-16T10:00:02.200Z container exited\n";
    const pkg = join(root, "obs04-positive"); mkdirSync(pkg, { recursive: true });
    const good = finishObservation(startObservation(pkg, "harness-run-x", 60), null, win, 50);
    assert.equal(good.samples.complete, true, good.problems.join("; "));
    assert.equal(good.ok, true, "positive control: a complete sample log with the allowed proxy window passes: " + good.problems.join("; "));
  } finally { samplerOutput = savedOut; proxyStamp = savedStamp; }
});

test("OBS-05 · an existing observation folder stops agent() before the container starts (evidence is never mixed)", () => {
  const pkg = weightPkg("obs05", false);
  mkdirSync(observeDirOf(pkg));
  inspectId = AGENT_IMAGE_ID; calls = []; runLog = cleanLog();
  assert.throws(() => agent(pkg, promptC, okRun), /observation evidence of two runs is never mixed/);
  assert.equal(claudeStarted(), false);
});

test("OBS-06 · a stale or partial observation of another time cannot pass: samples and proxy lines must lie in this run's window", () => {
  const savedOut = samplerOutput, savedStamp = proxyStamp;
  const hourAgo = (ms = 0) => new Date(Date.now() - 3_600_000 + ms).toISOString();
  try {
    inspectId = AGENT_IMAGE_ID; runLog = cleanLog();
    // A complete, well-formed sample log of an earlier run (an hour ago) in place of this run's samples.
    samplerOutput = () => `SAMPLE ${hourAgo()}\nPID   PPID  USER     COMMAND\n    1     0 agent    claude\nEND ${hourAgo(500)} container exited\n`;
    const stale = agent(weightPkg("obs06-stale-samples", false), promptC, okRun);
    assert.equal(stale.observation.samples.complete, true, "the log itself is well formed");
    assert.equal(stale.observation.ok, false);
    assert.match(stale.observation.problems.join(";"), /before the run started .*stale log/);
    assert.match(stale.observation.problems.join(";"), /END at .* outside the run window/);
    samplerOutput = savedOut;
    // Proxy lines of an earlier window (docker logs returned old lines), and lines without a Docker timestamp.
    proxyStamp = () => hourAgo();
    const oldProxy = agent(weightPkg("obs06-stale-proxy", false), promptC, okRun);
    assert.equal(oldProxy.observation.ok, false);
    assert.match(oldProxy.observation.problems.join(";"), /3 proxy log line\(s\) outside the run window/);
    proxyStamp = () => "";
    const untimed = agent(weightPkg("obs06-untimed-proxy", false), promptC, okRun);
    assert.match(untimed.observation.problems.join(";"), /without a Docker timestamp/);
    assert.equal(untimed.observation.ok, false);
    proxyStamp = savedStamp;
    assert.equal(agent(weightPkg("obs06-ok", false), promptC, okRun).observation.ok, true, "positive control in the same setup");
  } finally { samplerOutput = savedOut; proxyStamp = savedStamp; }
});
