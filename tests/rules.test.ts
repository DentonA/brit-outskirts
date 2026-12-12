import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { checkRules } from "../scripts/rules.ts";

test("DOC-01 · passing a different layer cannot replace a required browser scenario", () => {
  const markdown = "| ID | Layer |\n| --- | --- |\n| SAVE-01 | Chromium |\n| TRADE-01 | Node |";
  assert.equal(checkRules(markdown, ["TRADE-01"], ["SAVE-01"]), 2);
  assert.throws(() => checkRules(markdown, ["SAVE-01", "TRADE-01"], []), /SAVE-01/);
  assert.throws(() => checkRules(markdown, [], ["SAVE-01"]), /TRADE-01/);
  assert.throws(() => checkRules(markdown + "\n| SAVE-01 | Node |", ["TRADE-01"], ["SAVE-01"]), /duplicate/);
  assert.throws(() => checkRules("", [], []), /Missing/);
});

test("DOC-02 · repository navigation points to real files", () => {
  const files = ["AGENTS.md", "ARCHITECTURE.md", "README.md", "docs/prd.md", "docs/harness.md", "docs/observability.md"];
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    for (const [, target] of source.matchAll(/\]\(([^)#]+)(?:#[^)]*)?\)/g)) {
      if (/^https?:/.test(target)) continue;
      assert.ok(existsSync(resolve(dirname(file), target)), file + " has a broken link to " + target);
    }
  }
});
