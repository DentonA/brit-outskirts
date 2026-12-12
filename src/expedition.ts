import { createDungeon, replenish } from "./dungeon/floor-state.ts";
import { makeItem, position, belongs, type GameState } from "./model.ts";
import type { Kind } from "./items.ts";
const hideouts = [
  {
    x: 103,
    y: 427,
    name: "Старая пристань",
    hint: "Ищи под досками старой пристани, у самой воды.",
    reward: "thimble",
  },
  { x: 467, y: 324, name: "Колодец", hint: "Загляни под обод колодца к востоку от дома.", reward: "jade" },
  { x: 867, y: 393, name: "Телега", hint: "На юге от лавки стоит телега. Осмотри колесо.", reward: "swift" },
] as const;
export function currentSpot(s: GameState) {
  return hideouts[(s.day - 1) % hideouts.length];
}
export function discover(s: GameState) {
  if (!s.clue || s.found) return false;
  s.found = true;
  const reward = currentSpot(s).reward;
  makeItem(s, reward, "cache", 33, 42);
  makeItem(s, "thread", "cache", 72, 30);
  makeItem(s, "leather", "cache", 53, 66);
  if (s.day > 1) makeItem(s, "brooch", "cache", 75, 72);
  return true;
}
export function advanceDay(s: GameState) {
  if (!s.visited) return;
  const expired = new Set(["sold", "used", "cache", ...Object.keys(s.kills)]);
  // Personal stored items survive the change of day.
  for (const i of s.items) {
    if (i.stored && (i.owner === "cache" || Object.hasOwn(s.kills, i.owner))) position(s, i, "chest");
  }
  s.items = s.items.filter((i) => !expired.has(i.owner));
  for (const id of Object.keys(s.kills)) outfit(s, id);
  s.kills = {};
  s.mine.copper = 4;
  s.mine.iron = 3;
  replenish(s.dungeon);
  s.region = "surface";
  s.day++;
  s.visited = false;
  s.clue = false;
  s.found = false;
  s.hp = 36;
  s.x = 650;
  s.y = 360;
  const stock = belongs(s, "chest");
  const needed: Kind[] = ["leather", "leather", "thread", s.day % 2 === 0 ? "scarf" : "brooch"];
  for (const kind of needed) {
    const n = stock.findIndex((i) => i.kind === kind);
    if (n >= 0) stock.splice(n, 1);
    else {
      const item = makeItem(s, kind, "day");
      position(s, item, "chest");
    }
  }
}
export function outfit(s: GameState, role: string) {
  const outfits: Record<string, Kind[]> = {
    scout: ["knife", "vest", "pants", "boots"],
    raider: ["machete", "scarf", "shirt", "pants", "boots"],
    foreman: ["pick", "scarf", "vest", "pants", "boots", s.mine?.locker ? "iron" : "key"],
  };
  const equipment = outfits[role];
  equipment.forEach((kind, i) => makeItem(s, kind, role, 18 + (i % 3) * 31, 30 + Math.floor(i / 3) * 40));
}
export function drawEffects(c: CanvasRenderingContext2D, seconds: number, s: GameState) {
  c.save();
  if (s.day % 2 === 0) {
    const light = c.createLinearGradient(0, 0, 600, 580);
    light.addColorStop(0, "#ffe5a32b");
    light.addColorStop(1, "#e4f2dc05");
    c.fillStyle = light;
    c.fillRect(0, 0, 960, 580);
  }
  for (const [x, y] of [
    [711, 307],
    [695, 145],
    [634, 146],
    [391, 226],
    [744, 231],
  ]) {
    const radius = 30 + Math.sin(seconds * 4 + x) * 3;
    const glow = c.createRadialGradient(x, y, 0, x, y, radius);
    glow.addColorStop(0, "#ffbe504c");
    glow.addColorStop(1, "#ff982700");
    c.fillStyle = glow;
    c.fillRect(x - 35, y - 35, 70, 70);
  }
  for (let n = 0; n < 40; n++) {
    c.fillStyle = "rgba(210,240,235," + (0.15 + 0.11 * Math.sin(seconds * 1.6 + n)) + ")";
    c.fillRect(7 + ((n * 13) % 26) + Math.sin(seconds + n) * 4, (17 * n) % 580, 3 + (n % 9), 1);
  }
  if (s.clue && !s.found) {
    const spot = currentSpot(s);
    c.translate(spot.x, spot.y - 9);
    const pulse = 3 + Math.sin(seconds * 3) * 2;
    c.fillStyle = "#fff3ba";
    c.fillRect(-pulse, 0, 2 * pulse + 1, 1);
    c.fillRect(0, -pulse, 1, 2 * pulse + 1);
  }
  c.restore();
}

export function gameState() {
  const s: GameState = {
    version: 1,
    region: "surface",
    day: 1,
    visited: false,
    clue: false,
    found: false,
    mine: { smithing: 0, copper: 4, iron: 3, locker: false, loanTaken: false },
    dungeon: createDungeon(),
    next: 1,
    items: [],
    money: 0,
    skill: 0,
    hp: 36,
    x: 650,
    y: 360,
    kills: {},
    log: ["Ты вышел за юго-западные ворота."],
    result: "",
    z: 0,
  };
  for (const [kind, x, y] of [
    ["brooch", 54, 49],
    ["leather", 23, 66],
    ["leather", 35, 72],
    ["thread", 75, 36],
    ["mug", 49, 44],
  ] as const)
    makeItem(s, kind, "chest", x, y);
  for (const k of ["knife", "tunic", "pants", "boots"] as const) makeItem(s, k, "equipped");
  for (const role of ["scout", "raider", "foreman"]) outfit(s, role);
  return s;
}
