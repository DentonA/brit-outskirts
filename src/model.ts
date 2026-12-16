import type { Dungeon, Ore } from "./dungeon/types.ts";
import { goods, grams, itemGrams, type Kind, type Item, type Quality } from "./items.ts";

export interface Position {
  x: number;
  y: number;
}
export interface GameState extends Position {
  version: 1;
  region: "surface" | "mine";
  next: number;
  z: number;
  money: number;
  hp: number;
  skill: number;
  items: Item[];
  kills: Record<string, Position>;
  log: string[];
  result: string;
  visited: boolean;
  found: boolean;
  clue: boolean;
  day: number;
  mine: Ore & { smithing: number; locker: boolean; loanTaken: boolean };
  dungeon: Dungeon;
}
const qualities = ["Обычная", "Exceptional", "Perfect"];
export function wearing(s: GameState, kind: Kind) {
  return s.items.some((i) => i.kind === kind && i.owner === "equipped");
}
export function odds(s: GameState) {
  const level = Math.min(5, s.skill);
  const perfect = (level ? 6 + level * 2 : 5) + (wearing(s, "thimble") ? 10 : 0);
  const exceptional = level ? 30 + level * 2 : 25;
  return [100 - perfect - exceptional, exceptional, perfect];
}
export function bagCapacity(bag: Item) {
  return 3 + bag.q + (bag.reinforced ? 1 : 0);
}
export function makeItem(s: GameState, kind: Kind, owner: string, x = 0, y = 0, q: Quality = 0) {
  const id = s.next++,
    item = { id, kind, owner, x, y, q, z: ++s.z };
  s.items.push(item);
  return item;
}
export function belongs(s: GameState, owner: string) {
  return s.items.filter((i) => i.owner === owner);
}
export function price(i: Item) {
  if (i.kind === "blade") return [12, 16, 24][i.q];
  return i.kind === "pouch" ? [5, 7, 10][i.q] : goods[i.kind][1];
}
export function itemName(i: Item) {
  return (
    goods[i.kind][0] +
    (["pouch", "blade"].includes(i.kind) ? " · " + qualities[i.q] : "") +
    (i.reinforced ? " · с пряжкой" : "")
  );
}
export function position(s: GameState, item: Item, owner: string, x?: number, y?: number) {
  if (x == null || y == null) {
    const others = belongs(s, owner).filter((i) => i.id !== item.id);
    let farthest = -1;
    for (let row = 0; row < 3; row++) {
      for (let column = 0; column < 4; column++) {
        const left = 14 + column * 24,
          top = 19 + row * 31;
        const clearance = others.reduce(
          (minimum, other) => Math.min(minimum, Math.hypot((left - other.x) * 2.1, (top - other.y) * 1.6)),
          Infinity,
        );
        if (clearance > farthest) {
          x = left;
          y = top;
          farthest = clearance;
        }
        if (farthest >= 44) break;
      }
      if (farthest >= 44) break;
    }
  }
  Object.assign(item, { owner, x, y, z: ++s.z });
}
export const carryLimit = 20000;
export const tooHeavy = "Слишком тяжело. Освободи место по весу.";

function carriedOwners(s: GameState) {
  const owners = new Set(["pack", "equipped"]);
  for (const i of s.items) {
    if (i.kind === "pouch" && (i.owner === "pack" || i.owner === "equipped"))
      owners.add("pocket-" + i.id);
  }
  return owners;
}

export function carriedGrams(s: GameState) {
  const owners = carriedOwners(s);
  return s.items.reduce((weight, i) => weight + (owners.has(i.owner) ? itemGrams(i) : 0), 0);
}

export function liftedGrams(s: GameState, item: Item) {
  const contents = item.kind === "pouch" ? belongs(s, "pocket-" + item.id) : [];
  return contents.reduce((weight, child) => weight + itemGrams(child), itemGrams(item));
}

export function canCarry(s: GameState, extraGrams: number) {
  return extraGrams <= 0 || carriedGrams(s) + extraGrams <= carryLimit;
}

export function transfer(s: GameState, item: Item, owner: string, x?: number, y?: number) {
  // Putting things on goes only through equip (pack only, replaced item back to the pack).
  if (owner === "equipped") return "Надеть вещь можно только из рюкзака.";
  // Sold and used items are gone for good.
  if (item.owner === "sold" || item.owner === "used") return "Этой вещи больше нет.";
  if (owner.startsWith("guard:") && owner !== item.owner)
    return "Вещи в выработке могут пропасть. Оставь их в доме.";
  if (owner.startsWith("pocket-")) {
    const bag = s.items.find((i) => "pocket-" + i.id === owner);
    if (!bag || !["pack", "equipped"].includes(bag.owner)) return "Сумка недоступна.";
    if (
      !["brooch", "thread", "leather", "knife", "scarf", "mug", "thimble", "jade", "key", "clasp"].includes(
        item.kind,
      )
    )
      return "Сюда помещаются только мелкие вещи.";
    if (item.owner !== owner && belongs(s, owner).length >= bagCapacity(bag)) return "Сумка полна.";
  }
  const owners = carriedOwners(s);
  if (owners.has(owner) && !owners.has(item.owner) && !canCarry(s, liftedGrams(s, item))) return tooHeavy;
  if (item.owner !== owner && ["scout", "raider", "foreman", "cache"].includes(owner)) item.stored = true;
  position(s, item, owner, x, y);
  return "";
}
export function equip(s: GameState, item: Item) {
  const slot = goods[item.kind][2];
  if (!slot || item.owner !== "pack") return false;
  const old = belongs(s, "equipped").find((i) => goods[i.kind][2] === slot);
  if (old) position(s, old, "pack");
  item.owner = "equipped";
  return true;
}
export function sell(s: GameState, item: Item) {
  if (!item || item.owner !== "pack" || belongs(s, "pocket-" + item.id).length) return false;
  s.money += price(item);
  item.owner = "sold";
  return true;
}
export function buy(s: GameState) {
  if (s.money < 6 || !canCarry(s, 2 * grams.leather + grams.thread)) return false;
  s.money -= 6;
  for (const k of ["leather", "leather", "thread"] as const) {
    const item = makeItem(s, k, "stock");
    position(s, item, "pack");
  }
  return true;
}
export function craft(s: GameState, roll = Math.random()) {
  const pack = belongs(s, "pack"),
    skin = pack.filter((i) => i.kind === "leather"),
    spool = pack.find((i) => i.kind === "thread");
  if (skin.length < 2 || !spool) return null;
  [skin[0], skin[1], spool].forEach((i) => (i.owner = "used"));
  const [ordinary, exceptional] = odds(s);
  const q = roll * 100 < ordinary ? 0 : roll * 100 < ordinary + exceptional ? 1 : 2;
  s.clue = true;
  s.visited = true;
  s.skill++;
  const bag = makeItem(s, "pouch", "new", 0, 0, q);
  position(s, bag, "pack");
  s.result = itemName(bag);
  return bag;
}
