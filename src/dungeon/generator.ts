import type { Floor, Gear, Layout, Room } from "./types.ts";
import { randomStream } from "./seed.ts";

export const MAX_DEPTH = 30;
const columns = 4;
const rows = 3;

function neighbors(cell: number) {
  const valid = [];
  if (cell % columns > 0) valid.push(cell - 1);
  if (cell % columns < columns - 1) valid.push(cell + 1);
  if (cell >= columns) valid.push(cell - columns);
  if (cell < (rows - 1) * columns) valid.push(cell + columns);
  return valid;
}

// Chambers grow from a connected frontier. Room indices, not cells, go into edges.
export function generateFloor(depth: number, seed: number): Floor {
  if (!Number.isInteger(depth) || depth < 1 || depth > MAX_DEPTH) {
    throw new RangeError("Floor outside the mine");
  }
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new RangeError("Expected a uint32 seed");
  }
  const random = randomStream(seed);
  const pick = <T>(array: T[]): T => array[Math.floor(random() * array.length)];
  const count = 8 + Math.floor(random() * 5);
  const rooms: Room[] = [];
  const edges: Layout["edges"] = [];
  const used = new Set<number>();
  const frontier: { cell: number; parent: number }[] = [];
  function add(cell: number, parent: number) {
    const index = rooms.length;
    used.add(cell);
    const x = 136 + (cell % columns) * 224 + Math.round(random() * 48 - 24);
    const y = 124 + Math.floor(cell / columns) * 164 + Math.round(random() * 32 - 16);
    const distance = index === 0 ? 0 : rooms[parent].distance + 1;
    rooms.push({ x, y, distance, radius: 76 + Math.floor(random() * 17) });
    if (index > 0) edges.push([parent, index]);
    for (const other of neighbors(cell)) {
      if (!used.has(other)) frontier.push({ cell: other, parent: index });
    }
  }
  add((rows - 1) * columns, 0);
  while (rooms.length < count) {
    const next = pick(frontier.filter((edge) => !used.has(edge.cell)));
    add(next.cell, next.parent);
  }

  const farthest = Math.max(...rooms.map((room) => room.distance));
  const exit = rooms.findIndex((room) => room.distance === farthest);
  const remaining = rooms.map((_, i) => i).filter((i) => i !== 0 && i !== exit);
  function reserve() {
    return remaining.splice(Math.floor(random() * remaining.length), 1)[0];
  }
  const sites: Layout["sites"] = { up: 0, copperVein: reserve(), ironVein: reserve(), guard: reserve() };
  if (depth < MAX_DEPTH) sites.down = exit;
  const ore = {
    copper: 2 + Math.floor(random() * 3),
    iron: 2 + Math.floor(random() * 3) + Math.floor(depth / 6),
  };
  const maxHp = 10 + depth;
  const equipment: Gear[] = [depth < 6 ? "knife" : "machete", "vest", "pants", "boots"];
  if (random() < 0.5) equipment.push("scarf");
  const { x, y } = rooms[sites.guard];
  const guard = { x, y, maxHp, hp: maxHp, equipment };
  return {
    depth,
    seed,
    layout: { rooms, edges, sites },
    guard,
    ore,
    capacity: { ...ore },
    anchored: false,
    station: false,
  };
}

// The renderer and the pathfinder share these exact room and tunnel dimensions.
export const TUNNEL_RADIUS = 29;
export function isOpen(layout: Layout, x: number, y: number) {
  for (const room of layout.rooms) {
    if ((x - room.x) ** 2 + ((y - room.y) / 0.7) ** 2 <= room.radius ** 2) return true;
  }
  return layout.edges.some(([a, b]) => {
    const start = layout.rooms[a],
      end = layout.rooms[b];
    const dx = end.x - start.x,
      dy = end.y - start.y;
    const t = ((x - start.x) * dx + (y - start.y) * dy) / (dx * dx + dy * dy);
    if (t < 0 || t > 1) return false;
    return (x - start.x - t * dx) ** 2 + (y - start.y - t * dy) ** 2 <= TUNNEL_RADIUS ** 2;
  });
}
