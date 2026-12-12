import { gameState } from "./expedition.ts";
import type { GameState } from "./model.ts";

const storage = "brit-outskirts-ts-v1";

export function loadGame(): GameState {
  try {
    const raw = localStorage.getItem(storage);
    if (raw) {
      const saved: GameState = JSON.parse(raw);
      if (saved?.version === 1 && saved.dungeon?.version === 1 && Array.isArray(saved.items)) return saved;
    }
  } catch {
    // Local files can run without access to browser storage.
  }
  return gameState();
}

export function storeGame(state: GameState): boolean {
  try {
    localStorage.setItem(storage, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}
