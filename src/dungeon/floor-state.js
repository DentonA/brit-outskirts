import { floorSeed } from "#dungeon/seed.js";
import { generateFloor, MAX_DEPTH } from "#dungeon/generator.js";

export function createDungeon(rootSeed = crypto.getRandomValues(new Uint32Array(1))[0]) {
  return { version: 1, rootSeed, sequence: 0, depth: 0, deepest: 0, floors: {}, liftTier: 0 };
}

export function currentFloor(dungeon) {
  return dungeon.floors[dungeon.depth] ?? null;
}

function rollFloor(dungeon, depth) {
  const seed = floorSeed(dungeon.rootSeed, dungeon.sequence);
  const floor = generateFloor(depth, seed);
  dungeon.sequence++;
  dungeon.floors[depth] = floor;
  return floor;
}

// Only descending replaces an existing, unanchored floor. Save the exact snapshot
// so reloading or walking upstairs keeps collected items and wounded guards.
export function takeStairs(dungeon, direction) {
  if (direction !== "up" && direction !== "down") throw new Error("Unknown direction");
  const target = dungeon.depth + (direction === "up" ? -1 : 1);
  if (target < 0 || target > MAX_DEPTH) throw new RangeError("No stairs here");
  let floor = dungeon.floors[target];
  if (target && (!floor || (direction === "down" && !floor.anchored))) {
    floor = rollFloor(dungeon, target);
  }
  dungeon.depth = target;
  dungeon.deepest = Math.max(target, dungeon.deepest);
  return floor ?? null;
}

export function replenish(dungeon) {
  for (const floor of Object.values(dungeon.floors)) {
    floor.ore = { ...floor.capacity };
  }
}
