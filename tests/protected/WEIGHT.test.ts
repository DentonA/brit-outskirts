// L1 protected examples for WEIGHT: drivers for the boundary table T-WEIGHT-3 and the legacy over-limit
// table T-WEIGHT-4 of specs/WEIGHT/spec.yaml. Expected values come from the tables and the spec's data
// only. Arrange uses setup-only operations (makeItem via the SDK, direct state fields) plus `equip`, so
// every state is on the 10 g grid and satisfies the spec's structural invariants.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parse } from "yaml";
import { advanceDay, belongs, buy, carriedGrams, craft, equip, extractOre, oreStock, reinforce, sell, smith, takePick, transfer, unlockVault, type GameState, type Item, type Kind, type Metal } from "#weight";
import { assertRefusedWithoutChange, freshGame, place, snapshot } from "#sdk";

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
const noEffect = () => undefined; // refused rows only: the frame check covers them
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
// to the row's weight (setup only), then acts. Accepted rows must take their effect (OBL-WEIGHT-11: a no-op
// must not pass) and change carried weight by exactly the table's value (never upward); refused rows must
// leave the state deep-equal.
interface Case4 {
  arrange: (s: GameState) => unknown;
  act: (s: GameState, x: any) => unknown;
  refused: (r: unknown) => boolean;
  /** The observable effect of an accepted operation, beyond the weight change. */
  took: (s: GameState, x: any, before: GameState, r: any) => void;
}
const bool = (r: unknown) => r === false;
const nullish = (r: unknown) => r === null;
const product = (kind: Kind) => (_s: GameState, _x: unknown, _b: GameState, r: Item) => { assert.equal(r?.kind, kind); assert.equal(r.owner, "pack"); };
function overCase(op: string): Case4 {
  switch (op) {
    case "equip vest from the pack": return { arrange: (s) => place(s, "vest", "pack")[0], act: (s, v) => equip(s, v), refused: bool,
      took: (s, v) => { assert.equal(v.owner, "equipped"); assert.ok(belongs(s, "pack").some((i) => i.kind === "tunic"), "the replaced tunic goes to the pack"); } };
    case "craft a pouch": return { arrange: (s) => { place(s, "leather", "pack", 2); place(s, "thread", "pack"); }, act: (s) => craft(s, 0), refused: nullish, took: product("pouch") };
    case "smith a clasp": return { arrange: (s) => place(s, "copper", "pack", 2), act: (s) => smith(s, "clasp", 0), refused: nullish, took: product("clasp") };
    case "smith a blade": return { arrange: (s) => { place(s, "iron", "pack", 2); place(s, "copper", "pack"); }, act: (s) => smith(s, "blade", 0), refused: nullish, took: product("blade") };
    case "reinforce a pouch in the pack": return { arrange: (s) => { place(s, "clasp", "pack"); return place(s, "pouch", "pack")[0]; }, act: (s, p) => reinforce(s, p), refused: bool,
      took: (_s, p) => assert.equal(p.reinforced, true) };
    case "sell a brooch": return { arrange: (s) => place(s, "brooch", "pack")[0], act: (s, b) => sell(s, b), refused: bool,
      took: (s, b, before) => { assert.equal(b.owner, "sold"); assert.ok(s.money > before.money, "the price is paid"); } };
    case "unlock the vault with a key from the pack": return { arrange: (s) => place(s, "key", "pack")[0], act: (s) => unlockVault(s), refused: bool,
      took: (s, k) => { assert.equal(k.owner, "used"); assert.equal(s.mine.locker, true); } };
    case "move mug from pack to chest": return { arrange: (s) => place(s, "mug", "pack")[0], act: (s, m) => transfer(s, m, "chest"), refused: moveRefused,
      took: (_s, m) => assert.equal(m.owner, "chest") };
    case "move mug from pack into a pocket of a pack pouch": return {
      arrange: (s) => ({ bag: place(s, "pouch", "pack")[0]!, mug: place(s, "mug", "pack")[0]! }),
      act: (s, x) => transfer(s, x.mug, "pocket-" + x.bag.id), refused: moveRefused,
      took: (_s, x) => assert.equal(x.mug.owner, "pocket-" + x.bag.id) };
    case "advance the day": return { arrange: (s) => { s.visited = true; }, act: (s) => advanceDay(s), refused: () => false,
      took: (s, _x, before) => assert.equal(s.day, before.day + 1, "the day must actually change") };
    // Weight-gaining operations: these rows are refused, so there is no effect to check.
    case "buy crafting kit": return { arrange: (s) => { s.money = spec.data.craftingKit.price; }, act: (s) => buy(s), refused: bool, took: noEffect };
    case "take pick from merchant": return { arrange: (s) => { s.money = spec.data.pick.merchantPrice; }, act: (s) => takePick(s, "merchant"), refused: bool, took: noEffect };
    case "take pick as mine loan": return { arrange: () => undefined, act: (s) => takePick(s, "mine"), refused: bool, took: noEffect };
    case "move mug from chest to pack": return { arrange: (s) => place(s, "mug", "chest")[0], act: (s, m) => transfer(s, m, "pack"), refused: moveRefused, took: noEffect };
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
      const prior = snapshot(s);
      const r = c.act(s, x);
      assert.ok(!c.refused(r), `expected acceptance, got ${JSON.stringify(r)}`);
      c.took(s, x, prior, r);
      assert.ok(change <= 0, "table: an accepted operation in the over-limit state never adds weight");
      assert.equal(carriedGrams(s), before + change);
      assert.equal(specCarried(s), before + change);
    }
  });
});

// T-WEIGHT-5: equip only through equip(), never through transfer; sold and used items stay gone.
// Sold and used items are made reachable with business operations (sell, unlockVault), not with setup.
interface Case5 { obligation: string; arrange: (s: GameState) => any; act: (s: GameState, x: any) => unknown; refused: (r: unknown) => boolean; took: (s: GameState, x: any) => void }
const worn = (s: GameState, kind: Kind) => belongs(s, "equipped").find((i) => i.kind === kind)!;
const soldBrooch = (s: GameState) => { const [b] = place(s, "brooch", "pack"); assert.equal(sell(s, b!), true, "arrange: sell"); return b; };
function equipCase(op: string): Case5 {
  switch (op) {
    case "transfer mug from chest to equipped": return { obligation: "OBL-WEIGHT-13", arrange: (s) => place(s, "mug", "chest")[0], act: (s, m) => transfer(s, m, "equipped"), refused: moveRefused, took: noEffect };
    case "transfer vest from pack to equipped": return { obligation: "OBL-WEIGHT-13", arrange: (s) => place(s, "vest", "pack")[0], act: (s, v) => transfer(s, v, "equipped"), refused: moveRefused, took: noEffect };
    case "transfer worn knife to equipped": return { obligation: "OBL-WEIGHT-13", arrange: (s) => worn(s, "knife"), act: (s, k) => transfer(s, k, "equipped"), refused: moveRefused, took: noEffect };
    case "transfer sold brooch to pack": return { obligation: "OBL-WEIGHT-14", arrange: soldBrooch, act: (s, b) => transfer(s, b, "pack"), refused: moveRefused, took: noEffect };
    case "transfer sold brooch to chest": return { obligation: "OBL-WEIGHT-14", arrange: soldBrooch, act: (s, b) => transfer(s, b, "chest"), refused: moveRefused, took: noEffect };
    case "transfer used key to pack": return { obligation: "OBL-WEIGHT-14",
      arrange: (s) => { const [k] = place(s, "key", "pack"); assert.equal(unlockVault(s), true, "arrange: unlockVault"); return k; },
      act: (s, k) => transfer(s, k, "pack"), refused: moveRefused, took: noEffect };
    case "equip machete from pack (knife goes to pack)": return { obligation: "OBL-WEIGHT-13",
      arrange: (s) => ({ machete: place(s, "machete", "pack")[0]!, knife: worn(s, "knife") }), act: (s, x) => equip(s, x.machete), refused: bool,
      took: (_s, x) => { assert.equal(x.machete.owner, "equipped"); assert.equal(x.knife.owner, "pack"); } };
    case "transfer worn knife to pack": return { obligation: "OBL-WEIGHT-8", arrange: (s) => worn(s, "knife"), act: (s, k) => transfer(s, k, "pack"), refused: moveRefused,
      took: (_s, k) => assert.equal(k.owner, "pack") };
  }
  throw new Error(`T-WEIGHT-5: no driver for operation "${op}"`);
}

type Row5 = [string, "accepted" | "refused"];
export const equipCaseName = (row: Row5, index: number) => `WEIGHT-01 · ${equipCase(row[0]).obligation} · T-WEIGHT-5 #${index + 1} ${row[0]} → ${row[1]}`;

rowsOf<Row5>("T-WEIGHT-5").forEach((row, index) => {
  const [op, result] = row;
  test(equipCaseName(row, index), () => {
    const c = equipCase(op);
    const s = freshGame();
    const x = c.arrange(s);
    if (result === "refused") {
      assertRefusedWithoutChange(s, (st) => c.act(st, x), c.refused);
    } else {
      const grams = carriedGrams(s);
      const r = c.act(s, x);
      assert.ok(!c.refused(r), `expected acceptance, got ${JSON.stringify(r)}`);
      c.took(s, x);
      assert.equal(carriedGrams(s), grams, "a move between carried places does not change carried weight");
    }
  });
});

test("WEIGHT-01 · OBL-WEIGHT-1 · equipped pouch retains its weight and contents", () => {
  const s = freshGame();
  const before = specCarried(s);
  const [bag] = place(s, "pouch", "pack");
  place(s, "thread", "pocket-" + bag.id);
  const expected = before + weights.pouch + weights.thread;
  assert.equal(carriedGrams(s), expected);
  assert.equal(equip(s, bag), true);
  assert.equal(bag.owner, "equipped");
  assert.equal(carriedGrams(s), expected);
});
