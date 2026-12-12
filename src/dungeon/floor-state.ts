import type { Direction, Dungeon, Floor } from "./types.ts";
import { floorSeed } from "./seed.ts";
import { generateFloor, MAX_DEPTH } from "./generator.ts";

export function createDungeon(rootSeed = crypto.getRandomValues(new Uint32Array(1))[0]): Dungeon {
  return { version: 1, rootSeed, sequence: 0, depth: 0, deepest: 0, floors: {}, liftTier: 0 };
}

export function currentFloor(dungeon: Dungeon): Floor | null {
  return dungeon.floors[dungeon.depth] ?? null;
}

function rollFloor(dungeon: Dungeon, depth: number) {
  const seed = floorSeed(dungeon.rootSeed, dungeon.sequence);
  const floor = generateFloor(depth, seed);
  dungeon.sequence++;
  dungeon.floors[depth] = floor;
  return floor;
}

// Only descending replaces an existing, unanchored floor. Save the exact snapshot
// so reloading or walking upstairs keeps collected items and wounded guards.
export function takeStairs(dungeon: Dungeon, direction: "down"): Floor;
export function takeStairs(dungeon: Dungeon, direction: Direction): Floor | null;
export function takeStairs(dungeon: Dungeon, direction: Direction): Floor | null {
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

export function replenish(dungeon: Dungeon) {
  for (const floor of Object.values(dungeon.floors)) {
    floor.ore = { ...floor.capacity };
  }
}
