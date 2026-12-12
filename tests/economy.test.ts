import assert from "node:assert/strict";
import test from "node:test";
import { advanceDay, discover, gameState } from "../src/expedition.ts";
import { addToPack, unlockVault } from "../src/mining.ts";
import { belongs, buy, craft, sell, transfer } from "../src/model.ts";

// Expected outcomes live outside the implementation. See docs/harness.md.
test("TRADE-01 · one sale pays once and a failed purchase changes nothing", () => {
  const s = gameState();
  const brooch = addToPack(s, "brooch");
  assert.equal(sell(s, brooch), true);
  assert.equal(s.money, 8);
  const sold = structuredClone(s);
  assert.equal(sell(s, brooch), false);
  assert.deepEqual(s, sold);

  assert.equal(buy(s), true);
  assert.equal(s.money, 2);
  assert.deepEqual(belongs(s, "pack").map((i) => i.kind).sort(), ["leather", "leather", "thread"]);
  const paid = structuredClone(s);
  assert.equal(buy(s), false);
  assert.deepEqual(s, paid);
});

for (const [roll, quality, coins] of [
  [0, 0, 5], [0.6999, 0, 5], [0.70, 1, 7], [0.9499, 1, 7], [0.95, 2, 10],
] as const) {
  test("CRAFT-01 · novice roll " + roll + " yields quality " + quality + " worth " + coins, () => {
    const s = gameState();
    s.money = 6;
    assert.ok(buy(s));
    assert.equal(s.money, 0);
    const materials = belongs(s, "pack");
    const bag = craft(s, roll);
    assert.ok(bag);
    assert.equal(bag.q, quality);
    assert.equal(s.skill, 1);
    assert.ok(materials.every((item) => item.owner === "used"));
    assert.deepEqual(belongs(s, "pack"), [bag]);
    const after = structuredClone(s);
    assert.equal(craft(s, roll), null);
    assert.deepEqual(s, after);
    assert.ok(sell(s, bag));
    assert.equal(s.money, coins);
  });
}

test("BAG-01 · a full bag rejects another item and keeps its contents", () => {
  const s = gameState();
  const bag = addToPack(s, "pouch");
  const pocket = "pocket-" + bag.id;
  for (let i = 0; i < 3; i++) assert.equal(transfer(s, addToPack(s, "thread"), pocket), "");
  const extra = addToPack(s, "brooch");
  const full = structuredClone(s);
  assert.notEqual(transfer(s, extra, pocket), "");
  assert.equal(sell(s, bag), false);
  assert.deepEqual(s, full);
});

test("VAULT-01 · a carried key opens the vault exactly once, even after reload", () => {
  const s = gameState();
  const locked = structuredClone(s);
  assert.equal(unlockVault(s), false);
  assert.deepEqual(s, locked);
  const key = belongs(s, "foreman").find((item) => item.kind === "key");
  assert.ok(key);
  const bag = addToPack(s, "pouch");
  assert.equal(transfer(s, key, "pocket-" + bag.id), "");
  assert.ok(unlockVault(s));
  assert.equal(key.owner, "used");
  assert.equal(s.mine.locker, true);
  assert.deepEqual(belongs(s, "vault").map((item) => item.kind).sort(), ["brooch", "iron", "lantern", "mug"]);
  const restored = JSON.parse(JSON.stringify(s)) as typeof s;
  addToPack(restored, "key");
  const before = structuredClone(restored);
  assert.equal(unlockVault(restored), false);
  assert.deepEqual(restored, before);
});

test("DAY-01 · personal items return from the cache once and unclaimed loot expires", () => {
  const s = gameState();
  s.clue = s.visited = true;
  assert.ok(discover(s));
  const loot = belongs(s, "cache");
  assert.ok(loot.length > 0);
  const personal = addToPack(s, "mug");
  assert.equal(transfer(s, personal, "cache"), "");
  advanceDay(s);
  assert.equal(s.day, 2);
  assert.deepEqual(s.items.filter((item) => item.id === personal.id), [personal]);
  assert.equal(personal.owner, "chest");
  assert.ok(loot.every((old) => !s.items.some((item) => item.id === old.id)));
  const morning = structuredClone(s);
  advanceDay(s);
  assert.deepEqual(s, morning);
});
