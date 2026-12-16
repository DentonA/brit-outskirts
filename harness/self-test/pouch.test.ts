import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fixture } from "./fixture.ts";

test("WEIGHT-01 detects an omitted equipped pouch", t => {
  const { cwd, cli } = fixture(t);
  const model = join(cwd, "src/model.ts");
  const source = readFileSync(model, "utf8");
  const mutant = source.replace("owners.has(i.owner) ?", 'owners.has(i.owner) && !(i.kind === "pouch" && i.owner === "equipped") ?');
  assert.notEqual(mutant, source);
  writeFileSync(model, mutant);
  const r = cli("verify", "WEIGHT");
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /AssertionError/);
  assert.match(r.out, /UNEXPECTED_STATUS WEIGHT-01 · OBL-WEIGHT-1 · equipped pouch/);
});
