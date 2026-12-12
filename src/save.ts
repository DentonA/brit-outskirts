import { gameState } from "./expedition.ts";
import type { GameState } from "./model.ts";
import { decodeSave } from "./save-schema.ts";

export const storageKey = "brit-outskirts-ts-v1";
export type StorageStatus = "ready" | "invalid" | "unavailable";

export function loadGame(): { state: GameState; status: StorageStatus } {
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw === null) return { state: gameState(), status: "ready" };
    const state = decodeSave(raw);
    if (state) return { state, status: "ready" };
    return { state: gameState(), status: "invalid" };
  } catch {
    return { state: gameState(), status: "unavailable" };
  }
}

export function storeGame(state: GameState): boolean {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}
