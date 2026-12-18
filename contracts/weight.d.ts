// WEIGHT public contract (hand-written, self-contained; Revision 4 fallback because the emitted
// facade declarations re-export whole modules). No business constants appear here: weights and the
// carry limit come from specs/WEIGHT/spec.yaml. Conformance: tests/controls/contract-weight.test.ts.

export type Kind =
  | "knife" | "machete" | "tunic" | "vest" | "shirt" | "boots" | "pants" | "scarf" | "brooch" | "mug"
  | "leather" | "thread" | "pouch" | "thimble" | "jade" | "swift" | "pick" | "copper" | "iron" | "key"
  | "clasp" | "blade" | "lantern";
export type Quality = 0 | 1 | 2;
export type Metal = "copper" | "iron";

/** Location of an item is its `owner`: "pack", "equipped", "chest", "cache", "vault", "sold", "used",
 *  NPC ids ("scout", "raider", "foreman"), "guard:<depth>", or "pocket-<pouch id>". */
export interface Item {
  id: number; kind: Kind; owner: string; q: Quality; x: number; y: number; z: number;
  stored?: boolean; reinforced?: boolean;
}

/** Game state. Mutated in place by every operation. Fields not listed are opaque. */
export interface GameState {
  version: 1;
  region: "surface" | "mine";
  money: number;
  items: Item[];
  next: number;
  z: number;
  visited: boolean;
  day: number;
  mine: { smithing: number; copper: number; iron: number; locker: boolean; loanTaken: boolean };
}

/** New game. */
export declare function gameState(): GameState;
/** Next day (only after an outing). */
export declare function advanceDay(s: GameState): void;
/** SETUP ONLY: creates an item directly in any location, without game rules. Use it to build test states; it is not a game action and is outside every business invariant (spec data.operations.setupOnly). */
export declare function makeItem(s: GameState, kind: Kind, owner: string, x?: number, y?: number, q?: Quality): Item;
export declare function belongs(s: GameState, owner: string): Item[];
/** Grams currently carried. */
export declare function carriedGrams(s: GameState): number;
/** Moves an item; returns "" on success or a player-facing refusal message. */
export declare function transfer(s: GameState, item: Item, owner: string, x?: number, y?: number): string;
export declare function equip(s: GameState, item: Item): boolean;
export declare function sell(s: GameState, item: Item): boolean;
/** Buys the crafting kit. */
export declare function buy(s: GameState): boolean;
export declare function craft(s: GameState, roll?: number): Item | null;
export declare function takePick(s: GameState, source: "merchant" | "mine"): boolean;
/** Returns the number of ore pieces added to the pack (0 when refused). */
export declare function extractOre(s: GameState, kind: Metal, precise: boolean): number;
/** Ore left at the current mining site. */
export declare function oreStock(s: GameState): Record<Metal, number>;
export declare function smith(s: GameState, kind: "clasp" | "blade", roll?: number): Item | null;
export declare function reinforce(s: GameState, bag: Item): boolean;
export declare function unlockVault(s: GameState): boolean;
