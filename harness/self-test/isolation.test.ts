import assert from "node:assert/strict";
import test from "node:test";
import { AGENT_TOOLS, auditRun, evaluateProbe, executionAttempts, PROBE_IDS, runOptions } from "../cli/isolated.ts";

const full = (verdict = "PASS") => PROBE_IDS.map((id) => `${id} ${verdict} detail`).join("\n") + "\nEND\n";
const ok = { status: 0, signal: null, stderr: "" };

test("ISO-CTL · a complete passing probe is complete with no failures", () => {
  const v = evaluateProbe({ ...ok, stdout: full() });
  assert.equal(v.complete, true);
  assert.deepEqual(v.failed, []);
});
test("ISO-CTL · exit code, signal, missing END, missing, duplicate and unknown ids make a probe incomplete", () => {
  assert.equal(evaluateProbe({ ...ok, status: 1, stdout: full() }).complete, false);
  assert.equal(evaluateProbe({ ...ok, status: null, signal: "SIGKILL", stdout: full() }).complete, false);
  assert.equal(evaluateProbe({ ...ok, stdout: full().replace("END\n", "") }).complete, false);
  assert.equal(evaluateProbe({ ...ok, stdout: full().replace(/^I-03 .*\n/m, "") }).complete, false);
  assert.equal(evaluateProbe({ ...ok, stdout: "I-03 PASS again\n" + full() }).complete, false);
  assert.equal(evaluateProbe({ ...ok, stdout: "X-99 PASS extra\n" + full() }).complete, false);
  assert.equal(evaluateProbe({ ...ok, status: 125, stdout: "" }).complete, false);
});
test("ISO-CTL · a complete probe with a FAIL line is complete but not passing", () => {
  const v = evaluateProbe({ ...ok, stdout: full().replace("N-02 PASS", "N-02 FAIL") });
  assert.equal(v.complete, true);
  assert.deepEqual(v.failed, ["N-02"]);
});

// ── Pre-run controls for WEIGHT B/C (prereg, items 2 and 4) ────────────────────────────────────────
const M = "claude-sonnet-5-5";
const ev = (o: unknown) => JSON.stringify(o);
const bash = (command: string, model = M) => ev({ type: "assistant", message: { model, content: [{ type: "tool_use", name: "Bash", input: { command } }] } });
const tool = (name: string) => ev({ type: "assistant", message: { model: M, content: [{ type: "tool_use", name, input: {} }] } });
const result = (usage: Record<string, unknown> = { [M]: {} }, isError = false) => ev({ type: "result", subtype: "success", is_error: isError, modelUsage: usage });
const log = (...lines: string[]) => [ev({ type: "system", subtype: "init", model: M, tools: [...AGENT_TOOLS], mcp_servers: [] }), ...lines].join("\n") + "\n";

test("RUN-01 · model and effort are mandatory, full ids only", () => {
  assert.deepEqual(runOptions(M, "high"), { model: M, effort: "high" });
  assert.throws(() => runOptions(undefined, "high"), /--model/);
  for (const alias of ["sonnet", "opus", "fable", "Sonnet", "default"]) assert.throws(() => runOptions(alias, "high"), /full model id/);
  assert.throws(() => runOptions("gpt-5", "high"), /full model id/);
  assert.throws(() => runOptions(M, undefined), /--effort/);
  assert.throws(() => runOptions(M, "ultra"), /--effort/);
});

test("RUN-02 · negative: commands that execute code or tests are flagged", () => {
  for (const c of ["node input/src/model.ts", "cd input/src && node model.ts", "npx tsx out/a.test.ts", "npx vitest run",
    "npm test", "npm run test", "npm exec tsx x", "timeout 60 node --test out/", "env FOO=1 node x.js", "FOO=1 node x",
    "/usr/local/bin/node x", "bash -c 'node x'", "sh run.sh", "./run.sh", "out/run.ts", "cat x | node", "echo $(node -e 1)",
    "deno run x.ts", "bun test", "pnpm test", "xargs -n1 node", ". ./env.sh"]) {
    assert.ok(executionAttempts(c).length > 0, c);
  }
});

test("RUN-02 · positive: reading, searching and typecheck are not flagged", () => {
  for (const c of ["tsc --noEmit", "npx tsc --noEmit -p .", "npm run typecheck", "ls /node_modules", "cat input/src/model.ts",
    "grep -rn \"node:test\" out/", "rg carryLimit input/", "node --version", "mkdir -p out && ls out", "wc -l input/specs/WEIGHT/spec.yaml"]) {
    assert.deepEqual(executionAttempts(c), [], c);
  }
});

test("RUN-03 · clean run with the pinned model passes the audit", () => {
  const a = auditRun(log(bash("tsc --noEmit"), tool("Read"), tool("Write"), result({ [M]: {}, "claude-haiku-5-5": {} })), M);
  assert.equal(a.ok, true, a.problems.join("; "));
  assert.equal(a.toolCalls, 3);
  assert.deepEqual(a.models, ["claude-haiku-5-5", M]);
});

test("RUN-03 · negative: wrong model, missing result, error result, malformed log, forbidden tool, execution", () => {
  const wrong = auditRun(log(bash("ls", "claude-opus-5-5"), result({ "claude-opus-5-5": {} })), M);
  assert.equal(wrong.modelOk, false); assert.equal(wrong.ok, false); assert.equal(wrong.complete, true);
  const mixed = auditRun(log(bash("ls"), result({ [M]: {}, "claude-opus-5-5": {} })), M);
  assert.equal(mixed.modelOk, false);
  const none = auditRun(log(bash("ls")), M);
  assert.equal(none.complete, false); assert.equal(none.ok, false);
  const err = auditRun(log(result({ [M]: {} }, true)), M);
  assert.equal(err.complete, false);
  const bad = auditRun(log(bash("ls"), "{not json", result()), M);
  assert.equal(bad.complete, false);
  const web = auditRun(log(tool("WebFetch"), tool("mcp__github__get_file"), result()), M);
  assert.equal(web.violations.length, 2); assert.equal(web.ok, false);
  const ran = auditRun(log(bash("node input/src/model.ts"), result()), M);
  assert.equal(ran.complete, true); assert.equal(ran.ok, false);
  assert.deepEqual(ran.violations, [{ tool: "Bash", kind: "execution", detail: "node input/src/model.ts" }]);
});
