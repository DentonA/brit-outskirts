import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import type { TestContext } from "node:test";

export function fixture(t: TestContext) {
  mkdirSync("test-results", { recursive: true });
  const cwd = mkdtempSync(resolve("test-results/revise-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  git("init", "-q");
  git("config", "core.autocrlf", "false");
  for (const f of ["harness", "harness.yaml", "src", "tests/protected", "tests/sdk", "specs", "contracts", "package.json", "tsconfig.json"]) {
    cpSync(f, join(cwd, f), { recursive: true });
  }
  const cli = (name: string, ...args: string[]) => {
    const r = spawnSync(process.execPath, ["--import", "tsx", "harness/cli/" + name + ".ts", ...args], { cwd, encoding: "utf8", env: { ...process.env, NODE_TEST_CONTEXT: undefined } });
    assert.ifError(r.error);
    return { status: r.status, out: r.stdout + r.stderr };
  };
  return { cwd, git, cli };
}
