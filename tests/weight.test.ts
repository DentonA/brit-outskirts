import assert from "node:assert/strict";
import test from "node:test";
import { gameState } from "../src/expedition.ts";
import { carriedGrams, transfer, buy, makeItem, equip, sell, tooHeavy } from "../src/model.ts";
import { takePick, extractOre } from "../src/mining.ts";

test("WEIGHT-01 · exact limit includes worn gear and the contents of a lifted bag", () => {
  const s = gameState();
  assert.equal(carriedGrams(s), 2200);
  for (let n = 0; n < 11; n++) makeItem(s, "iron", "pack");
  makeItem(s, "boots", "pack");
  const bag = makeItem(s, "pouch", "chest");
  const thread = makeItem(s, "thread", "pocket-" + bag.id);
  makeItem(s, "thread", "pocket-" + bag.id);
  const brooch = makeItem(s, "brooch", "scout");
  assert.equal(transfer(s, bag, "pack"), "");
  assert.equal(carriedGrams(s), 20000);
  assert.ok(equip(s, bag));
  assert.equal(transfer(s, thread, "pack"), "");
  const full = structuredClone(s);
  assert.equal(transfer(s, brooch, "pocket-" + bag.id), tooHeavy);
  assert.deepEqual(s, full);
  assert.equal(transfer(s, bag, "chest"), "");
  assert.equal(carriedGrams(s), 19650);
  assert.equal(transfer(s, brooch, "pack"), "");
  assert.equal(transfer(s, bag, "pack"), tooHeavy);
  assert.ok(sell(s, brooch));
  assert.equal(transfer(s, bag, "pack"), "");
});

test("WEIGHT-01 · a rejected acquisition leaves money, loan, inventory and ore intact", () => {
  const s = gameState();
  s.money = 10;
  equip(s, makeItem(s, "pick", "pack"));
  for (let n = 0; n < 9; n++) makeItem(s, "iron", "pack");
  // 18.7 kg. A single copper fits, a double yield exceeds the limit.
  const before = structuredClone(s);
  assert.equal(extractOre(s, "copper", true), 0);
  assert.deepEqual(s, before);
  assert.equal(extractOre(s, "copper", false), 1);
  const full = structuredClone(s);
  assert.equal(buy(s), false);
  assert.equal(takePick(s, "merchant"), false);
  assert.equal(takePick(s, "mine"), false);
  assert.deepEqual(s, full);
  const excess = makeItem(s, "iron", "pack"); // overweight pre-feature save
  assert.equal(transfer(s, excess, "chest"), "");
  assert.equal(carriedGrams(s), 19900);
});

test("WEIGHT-01 · transfer cannot put things on or bring back sold and used items", () => {
  // Regression for PD-WEIGHT-1 and PD-WEIGHT-2 (minimal scenarios found through the facade).
  const s = gameState();
  const mug = makeItem(s, "mug", "chest");
  const knife = s.items.find((i) => i.kind === "knife" && i.owner === "equipped")!;
  const brooch = makeItem(s, "brooch", "pack");
  assert.ok(sell(s, brooch));
  const before = structuredClone(s);
  assert.notEqual(transfer(s, mug, "equipped"), "");
  assert.notEqual(transfer(s, knife, "equipped"), "");
  assert.notEqual(transfer(s, brooch, "pack"), "");
  assert.notEqual(transfer(s, brooch, "chest"), "");
  assert.deepEqual(s, before);
  // Equipping still works through equip, and taking a worn item off still works through transfer.
  const machete = makeItem(s, "machete", "pack");
  assert.ok(equip(s, machete));
  assert.equal(knife.owner, "pack");
  assert.equal(transfer(s, machete, "pack"), "");
});
