// Public types of the test SDK (tests/sdk). The SDK implementation is not part of the context package.
// Import in verification tests as "#sdk".
import type { GameState, Item, Kind } from "#weight";

/** New game exactly as a player starts it. */
export declare function freshGame(): GameState;
/** Puts `count` new items of `kind` at `owner` with no rule checks (setup only). */
export declare function place(s: GameState, kind: Kind, owner: string, count?: number): Item[];
/** Deep copy for later comparison. */
export declare function snapshot(s: GameState): GameState;
/** Asserts that `s` is deep-equal to `before` (every field, including item positions and counters). */
export declare function assertUnchanged(s: GameState, before: GameState, message?: string): void;
/** Runs `act`, asserts `refused(result)` and that the state did not change at all. */
export declare function assertRefusedWithoutChange<R>(s: GameState, act: (s: GameState) => R, refused: (r: R) => boolean, message?: string): R;
