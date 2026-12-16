// Test SDK (TCB). Reaches the game only through the public facade (#weight). It builds states and
// checks frames; it never computes expected business values: those come from the spec.
import assert from "node:assert/strict";
import { gameState, makeItem, type GameState, type Item, type Kind } from "#weight";

/** New game exactly as a player starts it. */
export function freshGame(): GameState {
  return gameState();
}

/** Puts `count` new items of `kind` at `owner` with no rule checks (setup only). */
export function place(s: GameState, kind: Kind, owner: string, count = 1): Item[] {
  return Array.from({ length: count }, () => makeItem(s, kind, owner));
}

/** Deep copy for later comparison. */
export function snapshot(s: GameState): GameState {
  return structuredClone(s);
}

/** Asserts that `s` is deep-equal to `before` (every field, including item positions and counters). */
export function assertUnchanged(s: GameState, before: GameState, message?: string): void {
  assert.deepEqual(s, before, message ?? "state changed although the operation was refused");
}

/** Runs `act`, asserts `refused(result)` and that the state did not change at all. */
export function assertRefusedWithoutChange<R>(s: GameState, act: (s: GameState) => R, refused: (r: R) => boolean, message?: string): R {
  const before = snapshot(s);
  const result = act(s);
  assert.ok(refused(result), message ?? "operation was expected to be refused, got " + JSON.stringify(result));
  assertUnchanged(s, before, message);
  return result;
}
