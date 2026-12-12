import test from "node:test";
import assert from "node:assert/strict";
import { gameState } from "../src/expedition.ts";
import { bagCapacity, belongs, craft, equip, sell, transfer, wearing } from "../src/model.ts";
import { addToPack, extractOre, reinforce, smith } from "../src/mining.ts";

test("a fresh game has independent inventories and distinct NPC equipment", () => {
  const state = gameState();
  assert.ok(wearing(state, "knife"));
  assert.ok(belongs(state, "scout").some((item) => item.kind === "knife"));
  const machete = belongs(state, "raider").find((item) => item.kind === "machete");
  assert.ok(machete);
  transfer(state, machete, "pack");
  assert.ok(equip(state, machete));
  assert.ok(wearing(state, "machete"));
  assert.ok(belongs(state, "pack").some((item) => item.kind === "knife"));
  assert.ok(wearing(gameState(), "knife"));
});

test("chest materials yield one perfect bag, which cannot be sold while holding an item", () => {
  const state = gameState();
  for (const item of belongs(state, "chest")) transfer(state, item, "pack");
  const bag = craft(state, 0.99);
  assert.ok(bag);
  assert.equal(bag.q, 2);
  assert.equal(bagCapacity(bag), 5);
  assert.equal(craft(state), null);
  assert.equal(state.skill, 1);
  const brooch = belongs(state, "pack").find((item) => item.kind === "brooch");
  assert.ok(brooch);
  transfer(state, brooch, "pocket-" + bag.id);
  assert.equal(sell(state, bag), false);
  transfer(state, brooch, "pack");
  assert.ok(sell(state, bag));
  assert.equal(state.money, 10);
});

test("one precise copper strike supplies one fitting for one bag", () => {
  const state = gameState();
  assert.equal(extractOre(state, "copper", true), 0);
  assert.ok(equip(state, addToPack(state, "pick")));
  assert.equal(extractOre(state, "copper", true), 2);
  assert.equal(state.mine.copper, 3);
  assert.ok(smith(state, "clasp"));
  assert.equal(smith(state, "clasp"), null);
  const bag = addToPack(state, "pouch");
  assert.ok(reinforce(state, bag));
  assert.equal(bagCapacity(bag), 4);
  assert.equal(reinforce(state, bag), false);
  assert.equal(state.mine.smithing, 1);
});
