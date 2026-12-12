import type { Dungeon, Ore } from "./types.ts";
import { currentFloor } from "./floor-state.ts";
import { anchors } from "./anchors.ts";

interface Plan {
  reach: number;
  cost: Partial<Ore>;
}

interface InventoryItem {
  kind: string;
  owner: string;
}

const tiers: Plan[] = [
  { reach: 5, cost: { copper: 2, iron: 1 } },
  { reach: 10, cost: { copper: 3, iron: 3 } },
  { reach: 20, cost: { copper: 4, iron: 5 } },
  { reach: 30, cost: { copper: 5, iron: 8 } },
];

export function liftReach(dungeon: Dungeon) {
  return tiers[dungeon.liftTier - 1]?.reach ?? 0;
}

// Construction only uses items carried in the main pack.
export function blueprint(dungeon: Dungeon): Plan | null {
  const floor = currentFloor(dungeon);
  if (!floor) return tiers[dungeon.liftTier] ?? null;
  if (!floor.anchored || floor.station || floor.depth > liftReach(dungeon)) return null;
  return { reach: floor.depth, cost: { iron: 1 } };
}

export function buildLift(dungeon: Dungeon, items: InventoryItem[]) {
  const plan = blueprint(dungeon);
  if (!plan) return false;
  const payment = [];
  for (const [kind, count] of Object.entries(plan.cost)) {
    const stock = items.filter((item) => item.owner === "pack" && item.kind === kind);
    if (stock.length < count) return false;
    payment.push(...stock.slice(0, count));
  }
  for (const item of payment) item.owner = "used";
  const floor = currentFloor(dungeon);
  if (floor) floor.station = true;
  else dungeon.liftTier++;
  return true;
}

export function destinations(dungeon: Dungeon) {
  const floor = currentFloor(dungeon);
  if (floor && !floor.station) return [];
  const served = anchors(dungeon)
    .filter((stop) => stop.station && stop.depth <= liftReach(dungeon))
    .map((stop) => stop.depth);
  return [0, ...served].filter((depth) => depth !== dungeon.depth);
}

export function ride(dungeon: Dungeon, target: number) {
  if (!destinations(dungeon).includes(target)) return false;
  dungeon.depth = target;
  return true;
}
