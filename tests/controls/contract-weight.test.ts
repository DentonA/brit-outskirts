// CONTRACT-01: the hand-written WEIGHT contract and the real facade must not drift apart.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type * as C from "../../contracts/weight.d.ts";
import * as F from "../../src/api/weight.ts";
import type * as Real from "../../src/api/weight.ts";

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
type Bivariant<Fn> = Fn extends (...args: infer A) => infer R ? { m(...args: A): R }["m"] : never;
type Api<M> = { [K in keyof M as M[K] extends (...args: never[]) => unknown ? K : never]: Bivariant<M[K]> };

// Compile-time checks (npm run typecheck): shared types are identical, the real state carries at least
// the contract fields, and every contract function is implemented with a compatible signature.
const kinds: Equal<C.Kind, Real.Kind> = true;
const items: Equal<C.Item, Real.Item> = true;
const metals: Equal<C.Metal, Real.Metal> = true;
const state: C.GameState = {} as Real.GameState;
const api: Api<typeof C> = F;
void [kinds, items, metals, state, api];

test("CONTRACT-01 · facade exports exactly the functions declared in contracts/weight.d.ts", () => {
  const declared = [...readFileSync("contracts/weight.d.ts", "utf8").matchAll(/export declare function (\w+)/g)].map((m) => m[1]).sort();
  const exported = Object.keys(F).filter((k) => typeof (F as Record<string, unknown>)[k] === "function").sort();
  assert.deepEqual(exported, declared);
});
