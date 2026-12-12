import * as z from "zod/mini";
import { MAX_DEPTH } from "./dungeon/generator.ts";
import { goods, type Kind } from "./items.ts";
import type { GameState } from "./model.ts";

const count = z.int().check(z.minimum(0));
const positive = z.int().check(z.minimum(1));
const depth = z.int().check(z.minimum(0), z.maximum(MAX_DEPTH));
const point = { x: z.number(), y: z.number() };
const ore = { copper: count, iron: count };
const gear = z.enum(["knife", "machete", "vest", "pants", "boots", "scarf"]);
const item = z.strictObject({
  ...point, id: positive, owner: z.string().check(z.minLength(1)),
  kind: z.enum(Object.keys(goods) as Kind[]), q: z.literal([0, 1, 2]), z: count,
  stored: z.optional(z.boolean()), reinforced: z.optional(z.boolean()),
});
const floor = z.strictObject({
  depth, seed: z.uint32(), anchored: z.boolean(), station: z.boolean(),
  ore: z.strictObject(ore), capacity: z.strictObject(ore),
  guard: z.strictObject({ ...point, hp: count, maxHp: positive, equipment: z.array(gear) }),
  layout: z.strictObject({
    rooms: z.array(z.strictObject({ ...point, distance: count, radius: positive })),
    edges: z.array(z.tuple([count, count])),
    sites: z.strictObject({
      up: count, down: z.optional(count), copperVein: count, ironVein: count, guard: count,
    }),
  }),
}).check(z.refine((f) => {
  const { rooms, edges, sites } = f.layout;
  const indices = Object.values(sites);
  return f.depth > 0 && (sites.down !== undefined) === (f.depth < MAX_DEPTH)
    && new Set(indices).size === indices.length && indices.every((i) => i < rooms.length)
    && edges.every(([a, b]) => a !== b && a < rooms.length && b < rooms.length)
    && f.guard.hp <= f.guard.maxHp && (!f.station || f.anchored)
    && f.ore.iron <= f.capacity.iron && f.ore.copper <= f.capacity.copper;
}));

const v1 = z.strictObject({
  ...point, version: z.literal(1), region: z.enum(["surface", "mine"]),
  day: positive, next: positive, z: count, money: count, hp: count, skill: count,
  visited: z.boolean(), found: z.boolean(), clue: z.boolean(),
  log: z.array(z.string()), result: z.string(), items: z.array(item),
  kills: z.partialRecord(z.enum(["scout", "raider", "foreman"]), z.strictObject(point)),
  mine: z.strictObject({ ...ore, smithing: count, locker: z.boolean(), loanTaken: z.boolean() }),
  dungeon: z.strictObject({
    version: z.literal(1), rootSeed: z.uint32(), sequence: count, depth, deepest: depth,
    liftTier: z.int().check(z.minimum(0), z.maximum(4)),
    floors: z.record(z.string().check(z.regex(/^[1-9]\d?$/)), floor),
  }),
}).check(z.refine(({ items, dungeon: d, region, next }) =>
  new Set(items.map((i) => i.id)).size === items.length &&
  items.every((i) => i.id < next) &&
  (region === "mine" || d.depth === 0) && d.depth <= d.deepest &&
  Object.keys(d.floors).length === d.deepest &&
  Object.entries(d.floors).every(([key, f]) => f.depth === Number(key) && f.depth <= d.deepest)
));

export function decodeSave(raw: string): GameState | null {
  try {
    const result = v1.safeParse(JSON.parse(raw));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}
