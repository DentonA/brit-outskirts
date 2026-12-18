// Public facade for the WEIGHT feature (contract-first, Revision 4). Independent tests, the test SDK
// and JiT tests reach the game only through src/api/*. Weight tables and limits are deliberately
// NOT re-exported: oracles must take them from the approved specification.
export type { GameState } from "../model.ts";
export type { Item, Kind, Quality } from "../items.ts";
export type { Metal } from "../dungeon/types.ts";
export { gameState, advanceDay } from "../expedition.ts";
export { makeItem, belongs, carriedGrams, transfer, equip, sell, buy, craft } from "../model.ts";
export { takePick, extractOre, oreStock, smith, reinforce, unlockVault } from "../mining.ts";
