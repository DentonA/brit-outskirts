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
  const synthetic = audit(initOf(SIX), use("Read"), bash("ls"), result);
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
    assert.deepEqual(a.violations, [{ tool: t, kind: "outside_allowlist", detail: "tool outside the allowlist" }], t);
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

// ── Codex review of 2db8f1c: M1 (violation kind), M2 (event shape, model of every event, refusal) ──
const bash = (command: string) => j({ type: "assistant", message: { model: M, content: [{ type: "tool_use", name: "Bash", input: { command } }] } });
test("TOOLS-07 · M1: the kind of a violation is set where it is found, never read from its text", () => {
  // Counterexamples: the agent's own command names a file "allowlist" or "server-side". Running it is an execution
  // attempt (technical INVALID, repeated), not a tool boundary breach.
  for (const cmd of ["node out/allowlist.test.ts", "node out/server-side.test.ts"]) {
    const a = audit(initOf(SIX), bash(cmd), result);
    assert.ok(a.violations.length > 0, cmd);
    assert.ok(a.violations.every((v) => v.kind === "execution"), `${cmd}: ${JSON.stringify(a.violations)}`);
  }
  assert.deepEqual(audit(initOf(SIX), use("WebFetch"), result).violations.map((v) => v.kind), ["outside_allowlist"]);
  assert.deepEqual(audit(initOf(SIX), use("web_search", "server_tool_use"), result).violations.map((v) => v.kind), ["server_side_tool"]);
  assert.deepEqual(audit(initOf(SIX), bash("npm test"), result).violations.map((v) => v.kind), ["execution"]);
});

test("TOOLS-08 · M2: malformed events are INVALID without a crash; every assistant event names the pinned model; a refusal is INVALID", () => {
  const text = (extra: Record<string, unknown> = {}) => j({ type: "assistant", message: { model: M, content: [{ type: "text", text: "x" }], ...extra } });
  const clean = audit(initOf(SIX), bash("ls"), text(), result);
  assert.equal(clean.ok, true, clean.problems.join("; "));
  assert.equal(clean.refused, false);
  // Counterexamples of the review: each was audit.ok = true or a TypeError.
  const noModel = audit(initOf(SIX), bash("ls"), j({ type: "assistant", message: { content: [{ type: "text", text: "hi" }] } }), result);
  assert.equal(noModel.modelOk, false); assert.equal(noModel.ok, false);
  assert.match(noModel.problems.join(";"), /1 event\(s\) without a model/);
  const refused = audit(initOf(SIX), bash("ls"), text({ stop_reason: "refusal" }), result);
  assert.equal(refused.refused, true); assert.equal(refused.ok, false);
  assert.ok(runValidity(ok, refused).invalidReasons.includes("audit: the model refused"));
  const refusedResult = audit(initOf(SIX), bash("ls"), j({ type: "result", subtype: "success", is_error: false, stop_reason: "refusal", modelUsage: { [M]: {} } }));
  assert.equal(refusedResult.refused, true); assert.equal(refusedResult.ok, false);
  for (const [name, line] of [["JSON null", "null"], ["number", "42"], ["array", "[]"], ["string", '"x"'],
    ["assistant without message", j({ type: "assistant" })], ["assistant message null", j({ type: "assistant", message: null })],
    ["content not a list", j({ type: "assistant", message: { model: M, content: "x" } })],
    ["content item null", j({ type: "assistant", message: { model: M, content: [null] } })]] as const) {
    let a: ReturnType<typeof auditRun> | undefined;
    assert.doesNotThrow(() => { a = audit(initOf(SIX), bash("ls"), line, result); }, name);
    assert.equal(a!.complete, false, name); assert.equal(a!.ok, false, name);
    assert.equal(runValidity(ok, a!).valid, false, name);
    assert.match(a!.problems.join(";"), /malformed line/, name);
  }
  // A malformed line does not hide a boundary violation found elsewhere in the log.
  const both = audit(initOf(SIX), "null", use("WebFetch"), result);
  assert.deepEqual(both.violations.map((v) => v.kind), ["outside_allowlist"]);
  // Client-side synthetic messages carry no model output; with a tool call they are not accepted.
  assert.equal(audit(initOf(SIX), bash("ls"), j({ type: "assistant", message: { model: "<synthetic>", content: [{ type: "text", text: "No response requested." }] } }), result).ok, true);
  assert.equal(audit(initOf(SIX), bash("ls"), j({ type: "assistant", message: { model: "<synthetic>", content: [{ type: "tool_use", name: "Bash", input: { command: "ls" } }] } }), result).ok, false);
  // A second model in an assistant event (fallback) is a model failure.
  assert.equal(audit(initOf(SIX), bash("ls"), j({ type: "assistant", message: { model: "claude-sonnet-5", content: [] } }), result).modelOk, false);
});

test("TOOLS-09 · HIGH-3 re-review: required fields and types of assistant events; only <synthetic> is exempt; no coercion of tool names", () => {
  const text = j({ type: "assistant", message: { model: M, content: [{ type: "text", text: "x" }] } });
  const withMsg = (message: unknown) => audit(initOf(SIX), text, j({ type: "assistant", message }), result);
  // Counterexamples of the re-review: each was audit.ok === true.
  const noContent = withMsg({ model: M });
  assert.equal(noContent.ok, false); assert.equal(noContent.complete, false);
  assert.match(noContent.problems.join(";"), /assistant content is missing/);
  const fallback = withMsg({ model: "<fallback>", content: [{ type: "text", text: "ok" }] });
  assert.equal(fallback.ok, false); assert.equal(fallback.modelOk, false, "only <synthetic> is exempt from the model check");
  assert.ok(fallback.models.includes("<fallback>"));
  const arrayName = withMsg({ model: M, content: [{ type: "tool_use", name: ["Bash"], input: { command: "npm test" } }] });
  assert.equal(arrayName.ok, false); assert.equal(arrayName.complete, false);
  assert.deepEqual(arrayName.violations.map((v) => [v.tool, v.kind]), [['["Bash"]', "outside_allowlist"]], "never coerced to an allowed name");
  assert.match(arrayName.problems.join(";"), /tool_use without a string name and an input object/);
  // Other shapes that must not be accepted.
  for (const [name, message, why] of [
    ["number as tool name", { model: M, content: [{ type: "tool_use", name: 1, input: {} }] }, /tool_use without a string name/],
    ["tool_use without input", { model: M, content: [{ type: "tool_use", name: "Read" }] }, /tool_use without a string name and an input object/],
    ["Bash with a non-string command", { model: M, content: [{ type: "tool_use", name: "Bash", input: { command: ["npm", "test"] } }] }, /Bash call without a command string/],
    ["content item without a type", { model: M, content: [{ text: "x" }] }, /content item is not an object with a type/],
    ["text item without text", { model: M, content: [{ type: "text" }] }, /text item without a text string/],
    ["<synthetic> with a non-object item", { model: "<synthetic>", content: [null] }, /<synthetic> event with non-text content/],
  ] as const) {
    const a = withMsg(message);
    assert.equal(a.ok, false, name); assert.equal(a.complete, false, name);
    assert.match(a.problems.join(";"), why, name);
  }
  // Still accepted: the client's synthetic text message, and a well-formed allowed call.
  assert.equal(withMsg({ model: "<synthetic>", content: [{ type: "text", text: "No response requested." }] }).ok, true);
  assert.equal(withMsg({ model: M, content: [{ type: "tool_use", name: "Read", input: { file_path: "/work/a" } }] }).ok, true);
});
