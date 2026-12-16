// L1 protected examples for WEIGHT: drivers for the boundary table T-WEIGHT-3 and the legacy over-limit
// table T-WEIGHT-4 of specs/WEIGHT/spec.yaml. Expected values come from the tables and the spec's data
// only. Arrange uses setup-only operations (makeItem via the SDK, direct state fields) plus `equip`, so
// every state is on the 10 g grid and satisfies the spec's structural invariants.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parse } from "yaml";
import { advanceDay, buy, carriedGrams, craft, equip, extractOre, oreStock, reinforce, sell, smith, takePick, transfer, unlockVault, type GameState, type Item, type Kind, type Metal } from "#weight";
import { assertRefusedWithoutChange, freshGame, place } from "#sdk";

type Row = [string, number, number, "accepted" | "refused"];
type Row4 = [string, number, "accepted" | "refused", number];
const spec = parse(readFileSync("specs/WEIGHT/spec.yaml", "utf8")) as {
  data: { itemGrams: Record<Kind, number>; craftingKit: { price: number }; pick: { merchantPrice: number }; reinforcedPouchExtraGrams: number };
  tables: { id: string; rows: unknown[][] }[];
};
const weights = spec.data.itemGrams;
const rowsOf = <R>(id: string) => spec.tables.find((t) => t.id === id)!.rows as R[];

/** Carried weight by the spec: pack, worn, and pockets of carried pouches (T-WEIGHT-1). */
function specCarried(s: GameState) {
  const carried = new Set(["pack", "equipped"]);
  for (const i of s.items) if (i.kind === "pouch" && carried.has(i.owner)) carried.add("pocket-" + i.id);
  return s.items.filter((i) => carried.has(i.owner)).reduce((g, i) => g + weights[i.kind] + (i.reinforced ? spec.data.reinforcedPouchExtraGrams : 0), 0);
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

interface Case {
  obligation: string;
  arrange: (s: GameState) => Item | undefined;
  act: (s: GameState, it?: Item) => unknown;
  refused: (r: unknown) => boolean;
  /** Where the moved or added item must end up on acceptance (default: the pack). */
  destination?: (s: GameState) => string;
}
const metal = (op: string): Metal => (op.includes("iron") ? "iron" : "copper");
const wieldPick = (s: GameState) => { const [pick] = place(s, "pick", "pack"); equip(s, pick!); return undefined; };
const fromChest = (kind: Kind) => (s: GameState) => place(s, kind, "chest")[0];
const moveRefused = (r: unknown) => r !== "";
let packPouch = 0; // id of the destination pouch of the pocket-to-pocket rows (set by arrange)

function caseFor(op: string): Case {
  if (op === "buy crafting kit") return { obligation: "OBL-WEIGHT-4", arrange: (s) => { s.money = spec.data.craftingKit.price; return undefined; }, act: (s) => buy(s), refused: (r) => r === false };
  if (op === "take pick from merchant") return { obligation: "OBL-WEIGHT-5", arrange: (s) => { s.money = spec.data.pick.merchantPrice; return undefined; }, act: (s) => takePick(s, "merchant"), refused: (r) => r === false };
  if (op === "take pick as mine loan") return { obligation: "OBL-WEIGHT-5", arrange: () => undefined, act: (s) => takePick(s, "mine"), refused: (r) => r === false };
  if (op.startsWith("mine ")) return { obligation: "OBL-WEIGHT-6", arrange: wieldPick, act: (s) => extractOre(s, metal(op), op.endsWith("precisely")), refused: (r) => r === 0 };
  if (op === "move pouch with 2 thread from chest to pack") return { obligation: "OBL-WEIGHT-3",
    arrange: (s) => { const [bag] = place(s, "pouch", "chest"); place(s, "thread", "pocket-" + bag!.id, 2); return bag; },
    act: (s, it) => transfer(s, it!, "pack"), refused: moveRefused };
  if (op === "move reinforced pouch from chest to pack") return { obligation: "OBL-WEIGHT-3",
    arrange: (s) => { const [bag] = place(s, "pouch", "chest"); bag!.reinforced = true; return bag; },
    act: (s, it) => transfer(s, it!, "pack"), refused: moveRefused };
  if (op === "move mug from a pocket of a chest pouch into a pocket of a pack pouch") return { obligation: "OBL-WEIGHT-3",
    arrange: (s) => { const [chestBag] = place(s, "pouch", "chest"); const [mug] = place(s, "mug", "pocket-" + chestBag!.id); packPouch = place(s, "pouch", "pack")[0]!.id; return mug; },
    act: (s, it) => transfer(s, it!, "pocket-" + packPouch), refused: moveRefused, destination: () => "pocket-" + packPouch };
  const moved = /^move (\w+) from chest to pack$/.exec(op);
  if (moved) return { obligation: "OBL-WEIGHT-3", arrange: fromChest(moved[1] as Kind), act: (s, it) => transfer(s, it!, "pack"), refused: moveRefused };
  throw new Error(`T-WEIGHT-3: no driver for operation "${op}"`);
}

export const caseName = (row: Row, index: number) => `WEIGHT-01 · ${caseFor(row[0]).obligation} · T-WEIGHT-3 #${index + 1} ${row[0]} at ${row[1]} g → ${row[3]}`;

rowsOf<Row>("T-WEIGHT-3").forEach((row, index) => {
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
      if (item) assert.equal(item.owner, c.destination?.(s) ?? "pack");
    }
  });
});

// T-WEIGHT-4: legacy over-limit state. Arrange builds the operation's inputs first, then overloads the pack
// to the row's weight (setup only), then acts. Accepted rows must change carried weight by exactly the
// table's value (never upward); refused rows must leave the state deep-equal.
interface Case4 { arrange: (s: GameState) => unknown; act: (s: GameState, x: any) => unknown; refused: (r: unknown) => boolean }
const bool = (r: unknown) => r === false;
const nullish = (r: unknown) => r === null;
function overCase(op: string): Case4 {
  switch (op) {
    case "equip vest from the pack": return { arrange: (s) => place(s, "vest", "pack")[0], act: (s, v) => equip(s, v), refused: bool };
    case "craft a pouch": return { arrange: (s) => { place(s, "leather", "pack", 2); place(s, "thread", "pack"); }, act: (s) => craft(s, 0), refused: nullish };
    case "smith a clasp": return { arrange: (s) => place(s, "copper", "pack", 2), act: (s) => smith(s, "clasp", 0), refused: nullish };
    case "smith a blade": return { arrange: (s) => { place(s, "iron", "pack", 2); place(s, "copper", "pack"); }, act: (s) => smith(s, "blade", 0), refused: nullish };
    case "reinforce a pouch in the pack": return { arrange: (s) => { place(s, "clasp", "pack"); return place(s, "pouch", "pack")[0]; }, act: (s, p) => reinforce(s, p), refused: bool };
    case "sell a brooch": return { arrange: (s) => place(s, "brooch", "pack")[0], act: (s, b) => sell(s, b), refused: bool };
    case "unlock the vault with a key from the pack": return { arrange: (s) => place(s, "key", "pack"), act: (s) => unlockVault(s), refused: bool };
    case "move mug from pack to chest": return { arrange: (s) => place(s, "mug", "pack")[0], act: (s, m) => transfer(s, m, "chest"), refused: moveRefused };
    case "move mug from pack into a pocket of a pack pouch": return {
      arrange: (s) => ({ bag: place(s, "pouch", "pack")[0]!, mug: place(s, "mug", "pack")[0]! }),
      act: (s, x) => transfer(s, x.mug, "pocket-" + x.bag.id), refused: moveRefused };
    case "advance the day": return { arrange: (s) => { s.visited = true; }, act: (s) => advanceDay(s), refused: () => false };
    case "buy crafting kit": return { arrange: (s) => { s.money = spec.data.craftingKit.price; }, act: (s) => buy(s), refused: bool };
    case "take pick from merchant": return { arrange: (s) => { s.money = spec.data.pick.merchantPrice; }, act: (s) => takePick(s, "merchant"), refused: bool };
    case "take pick as mine loan": return { arrange: () => undefined, act: (s) => takePick(s, "mine"), refused: bool };
    case "move mug from chest to pack": return { arrange: (s) => place(s, "mug", "chest")[0], act: (s, m) => transfer(s, m, "pack"), refused: moveRefused };
  }
  throw new Error(`T-WEIGHT-4: no driver for operation "${op}"`);
}

export const overCaseName = (row: Row4, index: number) => `WEIGHT-01 · OBL-WEIGHT-11 · T-WEIGHT-4 #${index + 1} ${row[0]} at ${row[1]} g → ${row[2]}`;

rowsOf<Row4>("T-WEIGHT-4").forEach((row, index) => {
  const [op, before, result, change] = row;
  test(overCaseName(row, index), () => {
    const c = overCase(op);
    const s = freshGame();
    const x = c.arrange(s);
    fillTo(s, before);
    if (result === "refused") {
      assertRefusedWithoutChange(s, (st) => c.act(st, x), c.refused);
    } else {
      const r = c.act(s, x);
      assert.ok(!c.refused(r), `expected acceptance, got ${JSON.stringify(r)}`);
      assert.ok(change <= 0, "table: an accepted operation in the over-limit state never adds weight");
      assert.equal(carriedGrams(s), before + change);
      assert.equal(specCarried(s), before + change);
    }
  });
});
