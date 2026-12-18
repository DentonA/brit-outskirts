import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import test from "node:test";
import ts from "typescript";

const dungeon = readdirSync("src/dungeon")
  .filter((name) => name.endsWith(".ts") && name !== "renderer.ts")
  .map((name) => join("src/dungeon", name));
const rules = ["items", "model", "mining", "expedition"].map((name) => join("src", name + ".ts"));
// Public facades (src/api) may depend on rules and dungeon logic only; nothing in the domain imports them.
const facades = readdirSync("src/api").filter((name) => name.endsWith(".ts")).map((name) => join("src/api", name));

test("ARCH-01 · dungeon → dungeon only, game rules → rules or dungeon, facades → rules or dungeon, no cycles", () => {
  const edges = new Map<string, string[]>();
  for (const file of [...dungeon, ...rules, ...facades]) {
    const source = readFileSync(file, "utf8");
    const imports = ts.preProcessFile(source).importedFiles;
    const allowed = dungeon.includes(file) ? dungeon : [...rules, ...dungeon];
    const targets = imports.map(({ fileName, pos }) => {
      const target = relative(process.cwd(), resolve(dirname(file), fileName));
      const line = source.slice(0, pos).split("\n").length;
      assert.ok(fileName.startsWith(".") && allowed.includes(target),
        file + ":" + line + " cannot import " + fileName +
        ". Pass data into the rules. Keep UI, rendering and storage in adapters (docs/harness.md).");
      return target;
    });
    edges.set(file, targets);
  }

  const visited = new Set<string>();
  function visit(file: string, path: string[]) {
    assert.ok(!path.includes(file), "Dependency cycle: " + [...path, file].join(" → "));
    if (visited.has(file)) return;
    for (const target of edges.get(file)!) visit(target, [...path, file]);
    visited.add(file);
  }
  for (const file of edges.keys()) visit(file, []);
});
