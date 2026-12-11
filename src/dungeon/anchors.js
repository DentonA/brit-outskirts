import { currentFloor } from "#dungeon/floor-state.js";

export function anchorLimit(dungeon) {
  return 1 + Math.floor(dungeon.deepest / 5);
}

export function anchors(dungeon) {
  return Object.values(dungeon.floors).filter(floor => floor.anchored);
}

export function anchorFloor(dungeon) {
  const floor = currentFloor(dungeon);
  if (!floor || floor.anchored || floor.guard.hp > 0) return false;
  if (anchors(dungeon).length >= anchorLimit(dungeon)) return false;
  floor.anchored = true;
  return true;
}

export function releaseAnchor(dungeon, depth) {
  const floor = dungeon.floors[depth];
  if (!floor?.anchored) return false;
  floor.station = false;
  floor.anchored = false;
  return true;
}
