import test from "node:test";
import assert from "node:assert/strict";
import { gameState } from "../src/expedition.ts";
import { takeStairs } from "../src/dungeon/floor-state.ts";
import { decodeSave } from "../src/save-schema.ts";

test("SAVE-03 · v1 snapshots round-trip on the surface and at maximum depth", () => {
  const s = gameState();
  assert.deepEqual(decodeSave(JSON.stringify(s)), s);
  s.region = "mine";
  s.kills.scout = { x: 123.5, y: 200 };
  for (let n = 0; n < 30; n++) takeStairs(s.dungeon, "down");
  s.dungeon.floors[3].guard.hp = 0;
  s.dungeon.floors[3].anchored = true;
  assert.deepEqual(decodeSave(JSON.stringify(s)), s);
});

test("SAVE-03 · reject incomplete, incompatible and inconsistent snapshots", () => {
  assert.equal(decodeSave("{"), null);
  const s = gameState();
  s.region = "mine";
  takeStairs(s.dungeon, "down");
  const invalid = [
    { version: 1, items: [], dungeon: { version: 1 } },
    { ...s, version: 2 }, { ...s, day: 0 }, { ...s, money: -1 },
    { ...s, items: [...s.items, s.items[0]] },
    { ...s, items: [{ ...s.items[0], kind: "unknown" }] },
    { ...s, dungeon: { ...s.dungeon, floors: {} } },
    { ...s, region: "surface" },
  ];
  for (const snapshot of invalid) assert.equal(decodeSave(JSON.stringify(snapshot)), null);
  s.dungeon.floors[1].layout.sites.guard = 999;
  assert.equal(decodeSave(JSON.stringify(s)), null);
});
