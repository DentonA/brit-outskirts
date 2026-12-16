// L1 protected examples for WEIGHT: a driver for the boundary table T-WEIGHT-3 of specs/WEIGHT/spec.yaml.
// Expected values come from the table and the spec's data only. Arrange uses setup-only operations
// (makeItem via the SDK) plus `equip`, so every state is reachable on the 10 g grid.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parse } from "yaml";
import { belongs, buy, carriedGrams, equip, extractOre, oreStock, takePick, transfer, type GameState, type Item, type Kind, type Metal } from "#weight";
import { assertRefusedWithoutChange, freshGame, place } from "#sdk";

type Row = [string, number, number, "accepted" | "refused"];
const spec = parse(readFileSync("specs/WEIGHT/spec.yaml", "utf8")) as {
  data: { itemGrams: Record<Kind, number>; craftingKit: { price: number }; pick: { merchantPrice: number } };
  tables: { id: string; rows: Row[] }[];
};
const weights = spec.data.itemGrams;
const table = spec.tables.find((t) => t.id === "T-WEIGHT-3")!;

/** Carried weight by the spec: pack, worn, and pockets of carried pouches (T-WEIGHT-1). */
function specCarried(s: GameState) {
  const carried = new Set(["pack", "equipped"]);
  for (const i of s.items) if (i.kind === "pouch" && carried.has(i.owner)) carried.add("pocket-" + i.id);
  return s.items.filter((i) => carried.has(i.owner)).reduce((g, i) => g + weights[i.kind] + (i.reinforced ? weights.clasp : 0), 0);
}

/** Fills the pack with neutral items until the carried weight is exactly `target` (multiples of 10 g). */
function fillTo(s: GameState, target: number) {
  let missing = target - specCarried(s);
  assert.ok(missing >= 0 && missing % 10 === 0, `cannot reach ${target} g from ${specCarried(s)} g`);
  for (const kind of ["lantern", "mug", "brooch", "thimble"] as const) {
    const n = Math.floor(missing / weights[kind]);
    place(s, kind, "pack", n);
    missing -= n * weights[kind];
  }
  assert.equal(specCarried(s), target);
  assert.equal(carriedGrams(s), target, "arrange: the game's carried weight differs from the spec's composition");
}

interface Case { obligation: string; arrange: (s: GameState) => Item | undefined; act: (s: GameState, it?: Item) => unknown; refused: (r: unknown) => boolean }
const metal = (op: string): Metal => (op.includes("iron") ? "iron" : "copper");
const wieldPick = (s: GameState) => { const [pick] = place(s, "pick", "pack"); equip(s, pick!); return undefined; };
const fromChest = (kind: Kind) => (s: GameState) => place(s, kind, "chest")[0];

function caseFor(op: string): Case {
  if (op === "buy crafting kit") return { obligation: "OBL-WEIGHT-4", arrange: (s) => { s.money = spec.data.craftingKit.price; return undefined; }, act: (s) => buy(s), refused: (r) => r === false };
  if (op === "take pick from merchant") return { obligation: "OBL-WEIGHT-5", arrange: (s) => { s.money = spec.data.pick.merchantPrice; return undefined; }, act: (s) => takePick(s, "merchant"), refused: (r) => r === false };
  if (op === "take pick as mine loan") return { obligation: "OBL-WEIGHT-5", arrange: () => undefined, act: (s) => takePick(s, "mine"), refused: (r) => r === false };
  if (op.startsWith("mine ")) return { obligation: "OBL-WEIGHT-6", arrange: wieldPick, act: (s) => extractOre(s, metal(op), op.endsWith("precisely")), refused: (r) => r === 0 };
  if (op === "move pouch with 2 thread from chest to pack") return { obligation: "OBL-WEIGHT-3",
    arrange: (s) => { const [bag] = place(s, "pouch", "chest"); place(s, "thread", "pocket-" + bag!.id, 2); return bag; },
    act: (s, it) => transfer(s, it!, "pack"), refused: (r) => r !== "" };
  const moved = /^move (\w+) from chest to pack$/.exec(op);
  if (moved) return { obligation: "OBL-WEIGHT-3", arrange: fromChest(moved[1] as Kind), act: (s, it) => transfer(s, it!, "pack"), refused: (r) => r !== "" };
  throw new Error(`T-WEIGHT-3: no driver for operation "${op}"`);
}

export const caseName = (row: Row, index: number) => `WEIGHT-01 · ${caseFor(row[0]).obligation} · T-WEIGHT-3 #${index + 1} ${row[0]} at ${row[1]} g → ${row[3]}`;

table.rows.forEach((row, index) => {
  const [op, before, added, result] = row;
  test(caseName(row, index), () => {
    const c = caseFor(op);
    const s = freshGame();
    const item = c.arrange(s);
    fillTo(s, before);
    if (op.startsWith("mine ")) assert.ok(oreStock(s)[metal(op)] > 0, "arrange: the vein must not be empty");
    if (result === "refused") {
      assertRefusedWithoutChange(s, (st) => c.act(st, item), c.refused);
    } else {
      const r = c.act(s, item);
      assert.ok(!c.refused(r), `expected acceptance, got ${JSON.stringify(r)}`);
      assert.equal(carriedGrams(s), before + added);
      assert.equal(specCarried(s), before + added);
      if (item) assert.ok(belongs(s, "pack").includes(item));
    }
  });
});
