import { currentFloor } from "#dungeon/floor-state.js";
import { anchors } from "#dungeon/anchors.js";

const tiers = [
  { reach: 0 },
  { reach: 5, cost: { copper: 2, iron: 1 } },
  { reach: 10, cost: { copper: 3, iron: 3 } },
  { reach: 20, cost: { copper: 4, iron: 5 } },
  { reach: 30, cost: { copper: 5, iron: 8 } }
];

export function liftReach(dungeon) {
  return tiers[dungeon.liftTier].reach;
}

// Construction only uses items carried in the main pack.
export function blueprint(dungeon) {
  const floor = currentFloor(dungeon);
  if (!floor) return tiers[dungeon.liftTier + 1] ?? null;
  if (!floor.anchored || floor.station || floor.depth > liftReach(dungeon)) return null;
  return { reach: floor.depth, cost: { iron: 1 } };
}

export function buildLift(dungeon, items) {
  const plan = blueprint(dungeon);
  if (!plan) return false;
  const payment = [];
  for (const [kind, count] of Object.entries(plan.cost)) {
    const stock = items.filter(item => item.owner === "pack" && item.kind === kind);
    if (stock.length < count) return false;
    payment.push(...stock.slice(0, count));
  }
  for (const item of payment) item.owner = "used";
  const floor = currentFloor(dungeon);
  if (floor) floor.station = true;
  else dungeon.liftTier++;
  return true;
}

export function destinations(dungeon) {
  const floor = currentFloor(dungeon);
  if (floor && !floor.station) return [];
  const served = anchors(dungeon)
    .filter(stop => stop.station && stop.depth <= liftReach(dungeon))
    .map(stop => stop.depth);
  return [0, ...served].filter(depth => depth !== dungeon.depth);
}

export function ride(dungeon, target) {
  if (!destinations(dungeon).includes(target)) return false;
  dungeon.depth = target;
  return true;
}
