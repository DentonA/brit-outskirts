import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fixture } from "./fixture.ts";

test("classify includes new untracked tests", t => {
  const { git, cwd, cli } = fixture(t);
  git("add", ".");
  git("-c", "user.name=test", "-c", "user.email=test@example.invalid", "commit", "-qm", "base");
  writeFileSync(join(cwd, "tests/protected/new.test.ts"), "");
  const r = cli("classify", "--base", "HEAD", "--strict");
  assert.match(r.out, /tcb\s+A tests\/protected\/new.test.ts/);
  assert.equal(r.status, 1);
});

test("classify --head uses committed closure instead of local edits", t => {
  const { git, cwd, cli } = fixture(t);
  mkdirSync(join(cwd, "scripts"));
  writeFileSync(join(cwd, "scripts/helper.ts"), "export {};");
  const entry = join(cwd, "harness/entry.ts");
  writeFileSync(entry, 'import "../scripts/helper.ts";');
  git("add", ".");
  const commit = () => git("-c", "user.name=test", "-c", "user.email=test@example.invalid", "commit", "-qam", "fixture");
  commit();
  writeFileSync(join(cwd, "scripts/helper.ts"), "export const x = 1;");
  commit();
  writeFileSync(entry, "");
  const r = cli("classify", "--base", "HEAD~1", "--head", "HEAD");
  assert.match(r.out, /tcb\s+M scripts\/helper.ts/);
});

test("strict classification rejects unresolved reads and SUT boundary violations", t => {
  const { cwd, git, cli } = fixture(t);
  writeFileSync(join(cwd, "harness/edge.ts"), 'import "../src/model.ts"; readFileSync(dynamic);');
  git("add", ".");
  git("-c", "user.name=test", "-c", "user.email=test@example.invalid", "commit", "-qm", "base");
  const r = cli("classify", "--base", "HEAD", "--strict");
  assert.match(r.out, /SUT boundary violations/);
  assert.match(r.out, /Unresolved/);
  assert.equal(r.status, 1);
});
