// ISO-02-ALT layer T: the tool set of an agent run. --tools in the CLI call, the init event check and the
// tool_use allowlist in the audit. Fixtures: the real init line of ISO-02 run 1 (22 tools, owner-checked, no
// secrets) and the init line of the pinned client started with --tools and no network or token (toolcheck mode).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { AGENT_TOOLS, auditRun, checkInit, claudeArgs, runValidity } from "../cli/isolated.ts";

const M = "claude-sonnet-5-5";
const SIX = ["Read", "Glob", "Grep", "Write", "Edit", "Bash"];
const j = (o: unknown) => JSON.stringify(o);
const fixture = (name: string) => readFileSync(`harness/self-test/fixtures/${name}`, "utf8").trim();
const run1Init = fixture("init-iso02-run1-22-tools.jsonl");
const liveInit = fixture("init-live-6-tools.jsonl");
const initOf = (tools: unknown, mcp: unknown = []) => j({ type: "system", subtype: "init", model: M, tools, mcp_servers: mcp });
const use = (name: string, type = "tool_use") => j({ type: "assistant", message: { model: M, content: [{ type, name, input: {} }] } });
const result = j({ type: "result", subtype: "success", is_error: false, modelUsage: { [M]: {} } });
const ok = { status: 0, signal: null, spawnError: null, timedOut: false };
const audit = (...lines: string[]) => auditRun(lines.join("\n") + "\n", M);

test("TOOLS-00 · the allowlist is exactly the six tools of the protocol (literal, not derived from code)", () => {
  assert.deepEqual([...AGENT_TOOLS], SIX);
});

test("TOOLS-01 · negative fixture: the init of ISO-02 run 1 (22 tools) makes the run INVALID", () => {
  assert.equal((JSON.parse(run1Init).tools as string[]).length, 22, "fixture is the 22-tool init");
  const c = checkInit([JSON.parse(run1Init)]);
  assert.equal(c.ok, false);
  assert.match(c.problems.join(";"), /22 tools, expected exactly 6/);
  for (const t of ["RemoteTrigger", "SendMessage", "CronCreate", "ScheduleWakeup", "Workflow", "Skill", "Monitor", "ListAgents", "EnterWorktree", "NotebookEdit"])
    assert.match(c.problems.join(";"), new RegExp(t), t);
  const a = audit(run1Init, use("Read"), result);
  assert.equal(a.initOk, false); assert.equal(a.ok, false);
  assert.equal(a.complete, true, "completeness is a separate question");
  const v = runValidity(ok, a);
  assert.equal(v.valid, false);
  assert.deepEqual(v.invalidReasons, ["audit: init tool set check failed"]);
});

test("TOOLS-02 · positive fixtures: a synthetic init with exactly the six tools, and the live one, are accepted", () => {
  const synthetic = audit(initOf(SIX), use("Read"), use("Bash"), result);
  assert.equal(synthetic.initOk, true, synthetic.problems.join("; "));
  assert.equal(synthetic.ok, true);
  assert.equal(runValidity(ok, synthetic).valid, true);
  const live = audit(liveInit, use("Grep"), result);
  assert.equal(live.initOk, true, live.problems.join("; "));
  assert.deepEqual([...(live.init.tools ?? [])].sort(), [...SIX].sort());
  assert.deepEqual(live.init.mcpServers, []);
  assert.equal(audit(initOf([...SIX].reverse()), use("Read"), result).initOk, true, "order does not matter");
});

test("TOOLS-03 · a tool_use outside the allowlist makes the run INVALID; the six inside do not", () => {
  for (const t of ["RemoteTrigger", "SendMessage", "CronCreate", "ScheduleWakeup", "Workflow", "Skill", "Monitor", "ListAgents",
    "EnterWorktree", "NotebookEdit", "WebFetch", "WebSearch", "Agent", "Task", "ToolSearch", "mcp__github__get_file", "bash", "", "Read "]) {
    const a = audit(initOf(SIX), use(t), result);
    assert.deepEqual(a.violations, [{ tool: t, detail: "tool outside the allowlist" }], t);
    assert.equal(runValidity(ok, a).valid, false, t);
  }
  const a = audit(initOf(SIX), ...SIX.map((t) => use(t)), result);
  assert.deepEqual(a.violations, []);
  assert.equal(a.toolCalls, 6);
});

test("TOOLS-04 · init edge cases: none, MCP server, missing list, duplicate, missing tool, a second bad init", () => {
  const bad: [string, string[]][] = [
    ["no init", [use("Read"), result]],
    ["mcp server", [initOf(SIX, [{ name: "github", status: "connected" }]), result]],
    ["mcp_servers missing", [j({ type: "system", subtype: "init", model: M, tools: SIX }), result]],
    ["tools missing", [j({ type: "system", subtype: "init", model: M, mcp_servers: [] }), result]],
    ["tools not names", [initOf([...SIX.slice(0, 5), { name: "Bash" }]), result]],
    ["duplicate instead of one", [initOf([...SIX.slice(0, 5), "Read"]), result]],
    ["five", [initOf(SIX.slice(0, 5)), result]],
    ["seven", [initOf([...SIX, "Skill"]), result]],
    ["five, the missing one sorts last", [initOf(SIX.filter((t) => t !== "Write")), result]],
    ["seven, the extra one sorts last", [initOf([...SIX, "mcp__x__y"]), result]],
    ["second init is wider", [initOf(SIX), JSON.stringify(JSON.parse(run1Init)), result]],
  ];
  for (const [name, lines] of bad) {
    const a = audit(...lines);
    assert.equal(a.initOk, false, name);
    assert.ok(runValidity(ok, a).invalidReasons.includes("audit: init tool set check failed"), name);
  }
  assert.equal(audit(j({ type: "system", subtype: "status" }), initOf(SIX), result).initOk, true, "other system events are ignored");
});

test("TOOLS-05 · server-side tool blocks are protocol violations", () => {
  for (const type of ["server_tool_use", "mcp_tool_use"]) {
    const a = audit(initOf(SIX), use("web_search", type), result);
    assert.equal(a.violations.length, 1, type);
    assert.match(a.violations[0]!.detail, /server-side tool block/);
    assert.equal(runValidity(ok, a).valid, false);
  }
  assert.deepEqual(audit(initOf(SIX), j({ type: "assistant", message: { model: M, content: [{ type: "text", text: "x" }, { type: "thinking" }] } }), result).violations, []);
});

test("TOOLS-06 · claudeArgs passes --tools with exactly the six, keeps the earlier flags, and no fallback model", () => {
  const a = claudeArgs("p", M, "high");
  assert.equal(a.filter((x) => x === "--tools").length, 1);
  assert.equal(a[a.indexOf("--tools") + 1], SIX.join(","));
  assert.equal(a[a.indexOf("--allowedTools") + 1], SIX.join(","));
  assert.equal(a[a.indexOf("--disallowedTools") + 1], "WebFetch,WebSearch,Agent");
  for (const f of ["--strict-mcp-config", "--verbose"]) assert.ok(a.includes(f), f);
  assert.deepEqual(a.slice(a.indexOf("--model"), a.indexOf("--model") + 4), ["--model", M, "--effort", "high"]);
  assert.ok(!a.some((x) => /fallback/.test(x)));
});
