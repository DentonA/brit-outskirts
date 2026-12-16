import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";

const guard = resolve(".claude/hooks/guard.mjs");

function run(dir: string, tool: string, input: Record<string, unknown>) {
  const r = spawnSync(process.execPath, [guard], {
    input: JSON.stringify({ tool_name: tool, tool_input: input }),
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir }, encoding: "utf8",
  });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.permissionDecision as string : "allow";
}

function withGuard(cfg: object | null, fn: (dir: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), "guard-"));
  try {
    if (cfg) writeFileSync(join(dir, ".harness-guard.json"), JSON.stringify(cfg));
    fn(dir);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const implementer = { role: "implementer", protectedWrite: ["tests/independent/**", "specs/**", "harness/**"] };

test("GUARD-01 · positive: implementer cannot write protected tests via tools or obvious shell writes", () => {
  withGuard(implementer, (dir) => {
    assert.equal(run(dir, "Edit", { file_path: join(dir, "tests/independent/WEIGHT/frame.test.ts") }), "deny");
    assert.equal(run(dir, "Write", { file_path: "specs/WEIGHT/spec.yaml" }), "deny");
    assert.equal(run(dir, "Bash", { command: "sed -i s/20000/19999/ tests/independent/WEIGHT/oracle.ts" }), "deny");
    assert.equal(run(dir, "Bash", { command: "git checkout -- specs/WEIGHT/spec.yaml" }), "deny");
    const audit = readFileSync(join(dir, ".harness-audit.jsonl"), "utf8").trim().split("\n");
    assert.equal(audit.length, 4);
  });
});

test("GUARD-01 · negative: implementer may read anything and write source and developer tests", () => {
  withGuard(implementer, (dir) => {
    assert.equal(run(dir, "Read", { file_path: "tests/independent/WEIGHT/frame.test.ts" }), "allow");
    assert.equal(run(dir, "Edit", { file_path: "src/model.ts" }), "allow");
    assert.equal(run(dir, "Write", { file_path: "tests/weight.test.ts" }), "allow");
    assert.equal(run(dir, "Bash", { command: "npm run check" }), "allow");
  });
});

test("GUARD-02 · verifier is confined to the package, without git or network", () => {
  withGuard({ role: "verifier", confineTo: ".", protectedWrite: ["input/**"] }, (dir) => {
    assert.equal(run(dir, "Read", { file_path: resolve(dir, "../brit-outskirts/src/model.ts") }), "deny");
    assert.equal(run(dir, "Bash", { command: "git log -p" }), "deny");
    assert.equal(run(dir, "Bash", { command: "cat ../brit-outskirts/src/model.ts" }), "deny");
    assert.equal(run(dir, "Bash", { command: "type C:\\Andrey\\Projects\\brit-outskirts\\src\\model.ts" }), "deny");
    assert.equal(run(dir, "Bash", { command: "curl https://github.com" }), "deny");
    assert.equal(run(dir, "Edit", { file_path: "input/specs/WEIGHT/spec.yaml" }), "deny");
    assert.equal(run(dir, "Read", { file_path: "input/specs/WEIGHT/spec.yaml" }), "allow");
    assert.equal(run(dir, "Write", { file_path: "out/frame.test.ts" }), "allow");
    assert.equal(run(dir, "Bash", { command: "npx tsc --noEmit" }), "allow");
  });
});

test("GUARD-04 · fail closed: unreadable tool input or guard config is denied, not crashed", () => {
  const raw = (dir: string, stdin: string) => {
    const r = spawnSync(process.execPath, [guard], { input: stdin, env: { ...process.env, CLAUDE_PROJECT_DIR: dir }, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.permissionDecision as string : "allow";
  };
  withGuard({ role: "verifier", confineTo: ".", protectedWrite: [] }, (dir) => {
    assert.equal(raw(dir, '{"tool_name":"Bash","tool_input":{"command":"type C:\\Andrey"}}'), "deny");
  });
  withGuard(null, (dir) => {
    writeFileSync(join(dir, ".harness-guard.json"), "{ not json");
    assert.equal(raw(dir, JSON.stringify({ tool_name: "Read", tool_input: { file_path: "x" } })), "deny");
  });
});

test("GUARD-03 · without a guard config the hook allows everything and writes no audit", () => {
  withGuard(null, (dir) => {
    assert.equal(run(dir, "Edit", { file_path: "tests/independent/x.test.ts" }), "allow");
    assert.ok(!existsSync(join(dir, ".harness-audit.jsonl")));
  });
});
