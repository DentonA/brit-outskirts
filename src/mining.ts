import { currentFloor } from "./dungeon/floor-state.ts";
import type { Metal } from "./dungeon/types.ts";
import { goods, grams, type Item, type Kind, type Quality } from "./items.ts";
import { canCarry, equip, belongs, makeItem, position, wearing, type GameState } from "./model.ts";
export const miningSites = {
  mineExit: { x: 160, y: 412, name: "На поверхность" },
  copperVein: { x: 390, y: 350, name: "Медная жила" },
  ironVein: { x: 698, y: 225, name: "Железная жила" },
  forge: { x: 660, y: 408, name: "Старый горн" },
  foreman: { x: 535, y: 285, name: "Штейгер" },
  vault: { x: 813, y: 262, name: "Ящик штейгера" },
};
export const forgeRecipes = {
  clasp: { name: "Выковать пряжку", cost: { copper: 2 } },
  blade: { name: "Выковать тесак", cost: { iron: 2, copper: 1 } },
};
export type Recipe = keyof typeof forgeRecipes;
export function addToPack(s: GameState, kind: Kind, quality: Quality = 0) {
  const item = makeItem(s, kind, "new", 0, 0, quality);
  position(s, item, "pack");
  return item;
}
export function takePick(s: GameState, source: "merchant" | "mine") {
  if (!canCarry(s, grams.pick)) return false;
  if (source === "merchant") {
    if (s.money < 4) return false;
    s.money -= 4;
  } else {
    if (s.mine.loanTaken) return false;
    s.mine.loanTaken = true;
  }
  const pick = addToPack(s, "pick");
  if (source === "mine") equip(s, pick);
  return true;
}

export function weaponDamage(s: GameState) {
  const hand = belongs(s, "equipped").find((i) => goods[i.kind][2] === "hand");
  if (!hand) return 2;
  if (hand.kind === "blade") return [9, 11, 14][hand.q];
  const damage: Partial<Record<Kind, number>> = { knife: 5, machete: 8, pick: 4 };
  return damage[hand.kind] ?? 2;
}
export function oreStock(s: GameState) {
  return currentFloor(s.dungeon)?.ore ?? s.mine;
}
export function miningRules(s: GameState, kind: Metal) {
  if (!wearing(s, "pick")) return "Возьми кирку в руку.";
  if (!oreStock(s)[kind]) return "Жила исчерпана до следующего утра.";
  return "";
}
export function extractOre(s: GameState, kind: Metal, precise: boolean) {
  if (miningRules(s, kind)) return 0;
  const count = precise ? 2 : 1;
  if (!canCarry(s, count * grams[kind])) return 0;
  oreStock(s)[kind]--;
  s.visited = true;
  for (let n = 0; n < count; n++) addToPack(s, kind);
  return count;
}
export function forgeMaterials(s: GameState, kind: Recipe) {
  const pack = belongs(s, "pack");
  const materials = [];
  for (const [type, needed] of Object.entries(forgeRecipes[kind].cost)) {
    const stock = pack.filter((i) => i.kind === type).slice(0, needed);
    if (stock.length < needed) return null;
    materials.push(...stock);
  }
  return materials;
}
export function smithOdds(s: GameState) {
  const level = Math.min(8, s.mine.smithing);
  const exceptional = 20 + level * 3,
    perfect = 4 + level * 2;
  return [100 - exceptional - perfect, exceptional, perfect];
}
export function smith(s: GameState, kind: Recipe, roll = Math.random()) {
  const materials = forgeMaterials(s, kind);
  if (!materials) return null;
  const [ordinary, exceptional] = smithOdds(s);
  const quality = kind === "clasp" || roll * 100 < ordinary ? 0 : roll * 100 < ordinary + exceptional ? 1 : 2;
  for (const item of materials) item.owner = "used";
  const product = addToPack(s, kind, quality);
  s.mine.smithing++;
  s.visited = true;
  return product;
}
export function reinforce(s: GameState, bag: Item) {
  const fitting = belongs(s, "pack").find((i) => i.kind === "clasp");
  if (!fitting || !bag || bag.kind !== "pouch" || bag.reinforced || !["pack", "equipped"].includes(bag.owner))
    return false;
  bag.reinforced = true;
  fitting.owner = "used";
  return true;
}
export function unlockVault(s: GameState) {
  if (s.mine.locker) return false;
  const pockets = new Set(
    belongs(s, "pack")
      .concat(belongs(s, "equipped"))
      .filter((i) => i.kind === "pouch")
      .map((i) => "pocket-" + i.id),
  );
  const key = s.items.find((i) => i.kind === "key" && (i.owner === "pack" || pockets.has(i.owner)));
  if (!key) return false;
  key.owner = "used";
  s.mine.locker = true;
  makeItem(s, "lantern", "vault", 58, 48);
  makeItem(s, "iron", "vault", 28, 61);
  makeItem(s, "brooch", "vault", 71, 33);
  makeItem(s, "mug", "vault", 67, 28);
  return true;
}
