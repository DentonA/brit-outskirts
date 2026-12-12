import type { Dungeon } from "./types.ts";
import { currentFloor } from "./floor-state.ts";

export function anchorLimit(dungeon: Dungeon) {
  return 1 + Math.floor(dungeon.deepest / 5);
}

export function anchors(dungeon: Dungeon) {
  return Object.values(dungeon.floors).filter((floor) => floor.anchored);
}

export function anchorFloor(dungeon: Dungeon) {
  const floor = currentFloor(dungeon);
  if (!floor || floor.anchored || floor.guard.hp > 0) return false;
  if (anchors(dungeon).length >= anchorLimit(dungeon)) return false;
  floor.anchored = true;
  return true;
}

export function releaseAnchor(dungeon: Dungeon, depth: number) {
  const floor = dungeon.floors[depth];
  if (!floor?.anchored) return false;
  floor.station = false;
  floor.anchored = false;
  return true;
}
