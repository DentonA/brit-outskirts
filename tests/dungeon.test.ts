import test from "node:test";
import assert from "node:assert/strict";
import { floorSeed } from "../src/dungeon/seed.ts";
import { MAX_DEPTH, generateFloor, isOpen } from "../src/dungeon/generator.ts";
import { createDungeon, currentFloor, takeStairs, replenish } from "../src/dungeon/floor-state.ts";
import { anchorLimit, anchorFloor, releaseAnchor } from "../src/dungeon/anchors.ts";
import { blueprint, buildLift, destinations, liftReach, ride } from "../src/dungeon/elevator.ts";

function stock(copper: number, iron: number) {
  const materials = (kind: string, count: number) =>
    Array.from({ length: count }, () => ({ kind, owner: "pack" }));
  return [...materials("copper", copper), ...materials("iron", iron)];
}

test("floor seed is reproducible and independent of visits to anchored floors", () => {
  const d = createDungeon(0);
  const first = takeStairs(d, "down");
  assert.deepEqual(first, generateFloor(1, floorSeed(0, 0)));
  first.guard.hp = 0;
  assert.ok(anchorFloor(d));
  takeStairs(d, "up");
  assert.equal(takeStairs(d, "down"), first);
  assert.equal(takeStairs(d, "down").seed, floorSeed(0, 1));
  assert.deepEqual(generateFloor(12, 0xffffffff), generateFloor(12, 0xffffffff));
  assert.throws(() => generateFloor(2, -1), RangeError);
});

test("3,000 layouts have distinct sites, connected rooms and traversable tunnel centers", () => {
  for (let depth = 1; depth <= MAX_DEPTH; depth++) {
    for (let n = 0; n < 100; n++) {
      const { layout } = generateFloor(depth, floorSeed(depth, n));
      const { rooms, edges, sites } = layout;
      assert.equal(new Set(Object.values(sites)).size, Object.keys(sites).length);
      assert.equal(Object.hasOwn(sites, "down"), depth < MAX_DEPTH);
      const reached = new Set([sites.up]);
      for (const [a, b] of edges) {
        assert.ok(reached.has(a));
        reached.add(b);
        const start = rooms[a],
          end = rooms[b];
        for (let i = 0; i <= 50; i++) {
          const x = start.x + ((end.x - start.x) * i) / 50;
          const y = start.y + ((end.y - start.y) * i) / 50;
          assert.ok(isOpen(layout, Math.round(x / 8) * 8, Math.round(y / 8) * 8));
        }
      }
      assert.equal(reached.size, rooms.length);
      for (const site of Object.values(sites)) assert.ok(reached.has(site));
    }
  }
});

test("stairs reject invalid directions and depth without changing the save", () => {
  const d = createDungeon(99);
  assert.throws(() => takeStairs(d, "up"), RangeError);
  assert.throws(() => Reflect.apply(takeStairs, undefined, [d, "bad"]));
  for (let i = 1; i <= MAX_DEPTH; i++) {
    takeStairs(d, "down");
    assert.equal(anchorLimit(d), 1 + Math.floor(i / 5));
  }
  assert.equal(d.depth, 30);
  const before = structuredClone(d);
  assert.throws(() => takeStairs(d, "down"), RangeError);
  assert.deepEqual(d, before);
});

test("DEPTH-01 · up keeps a wound and remaining ore, down rerolls only the intervening floor", () => {
  const d = createDungeon(2003);
  const one = takeStairs(d, "down");
  one.guard.hp = 0;
  assert.ok(anchorFloor(d));
  const two = takeStairs(d, "down");
  two.guard.hp = 2;
  two.ore.iron = 0;
  const three = takeStairs(d, "down");
  takeStairs(d, "down");
  takeStairs(d, "down");
  takeStairs(d, "up");
  takeStairs(d, "up");
  three.guard.hp = 0;
  assert.ok(anchorFloor(d));
  assert.deepEqual(takeStairs(d, "up"), two);
  assert.equal(takeStairs(d, "up"), one);
  assert.notEqual(takeStairs(d, "down").seed, two.seed);
  assert.equal(takeStairs(d, "down"), three);
});

test("anchors require victory and a free slot, release defers reroll", () => {
  const d = createDungeon(82);
  const one = takeStairs(d, "down");
  assert.equal(anchorFloor(d), false);
  one.guard.hp = 0;
  assert.ok(anchorFloor(d));
  assert.equal(anchorFloor(d), false);
  const two = takeStairs(d, "down");
  two.guard.hp = 0;
  assert.equal(anchorFloor(d), false);
  assert.ok(releaseAnchor(d, 1));
  assert.ok(anchorFloor(d));
  assert.equal(takeStairs(d, "up"), one);
  takeStairs(d, "up");
  assert.notEqual(takeStairs(d, "down").seed, one.seed);
});

test("hydration and overnight replenishment keep the layout and defeated guard", () => {
  const d = createDungeon(11);
  const one = takeStairs(d, "down");
  one.guard.hp = 0;
  anchorFloor(d);
  one.ore.iron = 0;
  const restored: ReturnType<typeof createDungeon> = JSON.parse(JSON.stringify(d));
  assert.deepEqual(currentFloor(restored), one);
  replenish(restored);
  assert.equal(currentFloor(restored)?.ore.iron, one.capacity.iron);
  assert.equal(currentFloor(restored)?.guard.hp, 0);
  assert.deepEqual(currentFloor(restored)?.layout, one.layout);
});

test("failed purchase is atomic, lift only uses pack and respects all tiers", () => {
  const d = createDungeon(25);
  const short = stock(2, 1);
  short[2].owner = "chest";
  const before = structuredClone(short);
  assert.equal(buildLift(d, short), false);
  assert.deepEqual(short, before);
  assert.equal(liftReach(d), 0);
  const items = stock(14, 17);
  for (const reach of [5, 10, 20, 30]) {
    assert.ok(buildLift(d, items));
    assert.equal(liftReach(d), reach);
  }
  assert.ok(items.every((item) => item.owner === "used"));
  assert.equal(blueprint(d), null);
  assert.equal(buildLift(d, items), false);
});

test("station costs iron, survives reload and loses access on release", () => {
  const d = createDungeon(7);
  const items = stock(2, 2);
  assert.ok(buildLift(d, items));
  const one = takeStairs(d, "down");
  assert.equal(buildLift(d, items), false);
  one.guard.hp = 0;
  assert.ok(anchorFloor(d));
  assert.equal(ride(d, 0), false);
  assert.ok(buildLift(d, items));
  assert.equal(buildLift(d, items), false);
  assert.ok(ride(d, 0));
  const restored: ReturnType<typeof createDungeon> = JSON.parse(JSON.stringify(d));
  assert.deepEqual(destinations(restored), [1]);
  assert.equal(ride(restored, 2), false);
  assert.ok(ride(restored, 1));
  assert.deepEqual(currentFloor(restored), one);
  assert.ok(ride(restored, 0));
  assert.ok(releaseAnchor(restored, 1));
  assert.equal(ride(restored, 1), false);
  assert.equal(restored.floors[1].station, false);
});

test("no station beyond lift reach, upgrade opens construction", () => {
  const d = createDungeon(3);
  const items = stock(6, 6);
  buildLift(d, items);
  for (let i = 0; i < 6; i++) takeStairs(d, "down");
  const floor = currentFloor(d);
  assert.ok(floor);
  floor.guard.hp = 0;
  anchorFloor(d);
  assert.equal(buildLift(d, items), false);
  while (d.depth) takeStairs(d, "up");
  assert.ok(buildLift(d, items));
  while (d.depth < 6) takeStairs(d, "down");
  assert.ok(buildLift(d, items));
  assert.ok(ride(d, 0));
  assert.ok(ride(d, 6));
});
