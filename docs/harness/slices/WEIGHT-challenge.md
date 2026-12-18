# WEIGHT · specification challenge

Inputs read: `specs/WEIGHT/spec.yaml` (v1, draft, retrospective), `specs/WEIGHT/model.md`,
`contracts/weight.d.ts`, `contracts/sdk.d.ts`. No production source was used.

Everything below is advisory. Each item is a question for the owner, not a decision. "Proposed" outcomes
are the challenger's guess at intent and must be confirmed or rejected.

Severity:
- **High**: a path where carried weight could exceed `limitGrams` without a check, or a gap that blocks approval.
- **Medium**: an ambiguity that changes the test oracle.
- **Low**: wording or a missing example.

Setup-only `makeItem` / SDK `place` are used below only to **build** start states. None of them is
reported as a way to break WEIGHT-01 or OBL-WEIGHT-10.

## Summary

| id | severity | area | one line |
| --- | --- | --- | --- |
| CH-WEIGHT-01 | High | T-WEIGHT-1 | Nested pouches: carried status of pockets inside pockets is undefined |
| CH-WEIGHT-02 | High | T-WEIGHT-1 / sell / advanceDay | Pocket of a pouch that was sold, used or removed (dangling `pocket-<id>`) |
| CH-WEIGHT-03 | High | T-WEIGHT-1 | `Item.stored` and `mine.locker` are in the contract but not in the spec |
| CH-WEIGHT-04 | High | T-WEIGHT-2 | `transfer(…, "equipped")` from a non-carried place: gross or net check, and where the displaced item goes |
| CH-WEIGHT-05 | High | equip / FIM | `equip` on an item that is not carried is an unchecked weight gain if it is allowed |
| CH-WEIGHT-06 | High | contradiction | WEIGHT-01 names loot pickup, but OBL-10 and GAP-1 leave combat loot and defeat recovery without any obligation |
| CH-WEIGHT-07 | Medium | T-WEIGHT-2 / FIM | Transfer out of `sold`, `used`, `vault`, NPC or `guard:` is not distinguished |
| CH-WEIGHT-08 | Medium | advanceDay | Expiry, NPC returns and the loan pick at day change are not specified |
| CH-WEIGHT-09 | Medium | over-limit | Over-limit behaviour is defined only for moves (Q-WEIGHT-2), not for other operations |
| CH-WEIGHT-10 | Medium | takePick | Mine loan puts the pick on the hero; the displaced worn item is not specified |
| CH-WEIGHT-11 | Medium | T-WEIGHT-1 | Is the pouch the only container? Pocket cycles |
| CH-WEIGHT-12 | Medium | contradiction | "always possible" (WEIGHT-01) vs the guard ban and BAG rules vs "never refused for weight" (OBL-9) |
| CH-WEIGHT-13 | Medium | contradiction | model.md says check order is observable and non-weight checks come first, then says no order is required |
| CH-WEIGHT-14 | Medium | contradiction | Frame scope: refusals for weight only (spec) vs every refusal (model) |
| CH-WEIGHT-15 | Medium | retrospective | No partial yield, no fallback from precise to normal, and x/y/z frame are flagged as possible implementation artifacts |
| CH-WEIGHT-16 | Medium | WEIGHT-02 | Rule with `obligations: []`; display rounding; assumed start state |
| CH-WEIGHT-17 | Medium | reachability | What "reachable state" means in OBL-10 |
| CH-WEIGHT-18 | Low | wording | "crafting kit" is three items, not one; there is no `kit` Kind |
| CH-WEIGHT-B* | Medium/Low | boundaries | Missing boundary rows (below / at / above) |
| CH-WEIGHT-F* | High/Medium | FIM | UNKNOWN and unjustified matrix cells, missing rows and dimensions |

---

## 1. Missing states and transitions

### CH-WEIGHT-01 · High · Nested pouches

T-WEIGHT-1 defines pockets one level deep only ("pocket of a pouch that is in the pack / equipped / chest").
It says nothing about a pouch that is itself in a pocket. If BAG allows a pouch inside a pocket and the
implementation resolves only one level, items two levels down are never counted, and weight can be
stacked past the limit with no check.

| start (built by setup) | operation | carried before | expected? |
| --- | --- | --- | --- |
| pouch A in `pack`; pouch B in `pocket-A`; 10 × copper in `pocket-B` (12000 g) | `carriedGrams` | ? | 2200 + 300 + 300 + 12000 = 14800 if counted recursively; 2500 if one level only |
| pouch A in `chest`; B in `pocket-A`; mug in `pocket-B`; carried 19400 | `transfer(A, "pack")` | 19400 | moved = 300 + 300 + 250 = 850 → 20250 → **refused**? |
| carried 19400; pouch A in pack; pouch B (empty) in chest | `transfer(B, "pocket-A")` then `transfer(mug chest → pocket-B)` | 19400 → 19700 → 19950 | both checked as non-carried → carried? |

Rows that should exist in T-WEIGHT-1, with the value left to the owner:
- `[pocket of a pouch that is in a pocket of a carried pouch, ?]`
- `[pocket of a pouch that is in a pocket of a non-carried pouch, false]`

**Question:** Does BAG allow a pouch in a pocket? If yes, is "carried" resolved recursively up to the
first non-pocket owner, and does the "moved weight" in T-WEIGHT-2 include every nesting level? If no,
please state "a pouch can never be in a pocket" as an invariant, with a refused transfer row.

### CH-WEIGHT-02 · High · Dangling `pocket-<id>`

T-WEIGHT-1 has no row for an item whose `pocket-<id>` refers to a pouch that is `sold` or `used`, or
that `advanceDay` has removed. The spec also does not say what `sell` does with a pouch that still holds items.

| start | operation | expected? |
| --- | --- | --- |
| pouch P in pack, 2 × iron in `pocket-P` (carried 5500) | `sell(P)` | refused while not empty? / contents moved to pack (no weight change, 5500 − 300) / contents sold with P (5500 − 3300)? |
| after `sell(P)` with contents left in `pocket-P` | `advanceDay` (P removed) | iron owner = `pocket-P` with no item P: counted? reachable by transfer? |
| same | `transfer(iron, "pack")` at carried 18600 | source counts as non-carried → checked: 18600 + 1500 = 20100 → refused? |

Missing row: `[pocket of a pouch that does not exist / is sold / is used, ?]`.

**Question:** Can a pouch with contents be sold? If it can, where do the contents go? Can a dangling
pocket owner ever exist? If it cannot, please add that as an invariant.

### CH-WEIGHT-03 · High · `stored` flag and mine locker

`weight.d.ts` has `Item.stored?: boolean` and `GameState.mine.locker: boolean`. Neither appears in
spec.yaml, in T-WEIGHT-1 or in the state table in model.md. If "storing" is a flag on an item whose
owner stays `pack`, then T-WEIGHT-1 (keyed on owner only) counts it. If the game treats a stored item as
left in a locker, it does not. Un-storing would then be a weight gain that no row covers.

| start | operation | expected? |
| --- | --- | --- |
| iron with `owner: "pack", stored: true`, carried 19000 incl. it | `carriedGrams` | 19000 (counted) or 17500 (not counted)? |
| same, carried 18500 without it, other 1500 g added | un-store (whatever operation does it) | checked: 20000 → accepted; 20010 → refused? |

**Question:** What do `stored` and `locker` mean? Is the locker a location? Which public operation
stores and un-stores items, and is un-storing a checked "non-carried → carried" move? If it is out of
scope, please record a gap.

### CH-WEIGHT-04 · High · Transfer into `equipped` from a non-carried place

T-WEIGHT-2 refuses when `carried + moved weight > limitGrams`. That formula ignores the item that a swap
displaces. It is not stated whether `"equipped"` is a valid `transfer` target, or where the displaced item goes.

| start | operation | gross formula | net if displaced item goes to chest | net if displaced item goes to pack |
| --- | --- | --- | --- | --- |
| carried 19600 wearing tunic 450; vest 850 in chest | `transfer(vest, "equipped")` | 20450 → refused | 20000 → accepted? | 20450 → refused |
| carried 20000 wearing boots 900; boots in chest | `transfer(boots₂, "equipped")` | 20900 → refused | 20000 → accepted? | 20900 → refused |

**Question:** Is `transfer(x, "equipped")` from a non-carried location allowed? If it is, does the
displaced item go to the pack or to the source location, and is the check on the gross amount or the net amount?

### CH-WEIGHT-05 · High · `equip` on a non-carried item

model.md gives the precondition for `equip` as "item in pack and equippable". The contract
`equip(s, item)` accepts any item, and the FIM says "Weight: no-impact". If `equip` works on an item in
the chest, a vault, an NPC or a pocket of a chest pouch, it is an unchecked weight gain.

| start | operation | expected? |
| --- | --- | --- |
| carried 20000; vest (850) in `chest` | `equip(vest)` | `false`, state unchanged? (otherwise 20850 or 20400 with no check) |
| carried 20000; vest in `pocket-P`, P in pack | `equip(vest)` | allowed (carried → carried, 20000)? |
| carried 20000; vest in `pocket-P`, P in chest | `equip(vest)` | refused? |

**Question:** Is `equip` limited to items in the pack, or to carried items? If it accepts non-carried
items, is it subject to the T-WEIGHT-2 check? Please add a T-WEIGHT-2 or T-WEIGHT-3 row.

### CH-WEIGHT-07 · Medium · Transfer out of `sold`, `used`, `vault`, NPC or `guard:`

T-WEIGHT-2 treats every non-carried source the same. Whether every one of them is a legal source is not stated.

| start | operation | expected? |
| --- | --- | --- |
| mug sold (money +p), carried 19750 | `transfer(mug, "pack")` | refused (sold items are gone) / accepted with weight check (20000) and money kept? |
| key `used` by `unlockVault` | `transfer(key, "pack")` | refused? |
| iron held by `raider`, carried 18500 | `transfer(iron, "pack")` | checked: 20000 accepted, 18510 refused; money unchanged? |
| loot at `guard:3`, carried 19760 | `transfer(mug, "pack")` | 20010 → refused (T-WEIGHT-2); is a guard a legal source? |

**Question:** Which non-carried owners can be a `transfer` source? If `sold` and `used` can, the FIM cell
"transfer Money no-impact" allows buy-back for free (see F-08).

### CH-WEIGHT-08 · Medium · advanceDay transitions

The FIM says advanceDay "removes sold/used/expired items and restocks the chest". The following are not specified:
- Which items expire, and can carried items expire?
- Can advanceDay put items into carried locations, for example scout or raider returning items to the pack, the cache emptying into the pack, or the loan pick being taken back or left in place?
- What happens to pockets of removed pouches (CH-WEIGHT-02)?

| start | operation | expected? |
| --- | --- | --- |
| carried 20000; mug (250) held by `scout` | `advanceDay` | carried stays ≤ 20000 (mug never placed into the pack without a check)? |
| carried 20000 incl. loaned pick worn | `advanceDay` | pick stays (loan per game), or is removed (carried 17000)? |
| `visited = false` | `advanceDay` | refused (void), state deep-equal? |

**Question:** Please list advanceDay's effects on each owner in T-WEIGHT-1. Proposed: it never moves an
item into a carried location; it may only remove items.

### CH-WEIGHT-09 · Medium · Over-limit state, operations other than moves

Q-WEIGHT-2 and OBL-9 cover moves. WEIGHT-01 says decreases are "always possible". No row covers the
other operations when carried > limit.

| start (old save, built by setup) | operation | proposed |
| --- | --- | --- |
| carried 21000 | `equip(vest in pack)` (neutral) | allowed? |
| carried 21000 | `craft` (−550) | allowed? |
| carried 21000 | `smith("clasp")` (−2300) | allowed? |
| carried 21000 | `reinforce(pouch in pack)` with clasp in pack (0) | allowed? |
| carried 21000 | `sell(mug)` (−250) | allowed? |
| carried 21000 | `unlockVault` (−50) | allowed? |
| carried 21000, money 100 | `buy` | refused, unchanged |
| carried 20010 (one step over) | `transfer(mug pack → pocket-P)`, P in pack | allowed, 20010 |

**Question:** Please confirm each row. Can a non-increasing operation leave the state over the limit
(for example 21000 → 20450 after `craft`)?

### CH-WEIGHT-10 · Medium · Mine loan pick and the displaced worn item

`mineLoanIsEquipped: true`. The spec does not say what happens to an item already worn in the pick's
slot, or whether a second pick may be worn.

| start | operation | expected? |
| --- | --- | --- |
| carried 17000, merchant pick worn, `loanTaken=false` | `takePick("mine")` | refused (already wearing a pick) / accepted: old pick → pack (20000) / old pick → elsewhere (17000)? |
| carried 17000, knife worn (if it shares the slot) | `takePick("mine")` | knife → pack, carried 20000? |
| `region: "surface"` | `takePick("mine")` | refused? |

**Question:** Please specify the slot, the destination of the displaced item and the region precondition.

### CH-WEIGHT-11 · Medium · Containers other than pouch; pocket cycles

T-WEIGHT-1 talks about "pouch"; `reinforce(s, bag)` uses "bag". It is not said whether any other Kind
(for example vest) has pockets. Cycles (A in `pocket-B`, B in `pocket-A`, or A in `pocket-A`) are not excluded.

| start | operation | expected? |
| --- | --- | --- |
| vest in pack, carried 19750 | `transfer(mug chest → "pocket-<vest id>")` | refused (not a container)? |
| pouch A in pack | `transfer(A, "pocket-A")` | refused? (otherwise A becomes non-carried and drops out of `carriedGrams`) |

**Question:** Please add the invariant "an owner `pocket-<id>` refers only to an existing pouch, with no cycles".

---

## 2. Contradictions

### CH-WEIGHT-06 · High · Loot pickup named in the rule, covered by no obligation

- WEIGHT-01: *"Every way of gaining weight (**picking up loot** or a pouch, …) is refused when it would exceed the limit."*
- OBL-WEIGHT-10: *"no sequence of business operations (data.operations.business) …"*. The list has no loot or combat operation.
- GAP-WEIGHT-1: *"Combat loot placement, defeat recovery … live in DOM modules and are not reachable through the facade; only browser tests can observe them."*
- WEIGHT-02 (Chromium): `obligations: []`.

So two weight-gain paths named or implied by the rule have no obligation at any level.

| path | carried before | added | expected | covered by |
| --- | --- | --- | --- | --- |
| combat loot auto-placed into pack | 19900 | 250 (mug) | refused / left at `guard:<d>`? | nothing |
| defeat recovery returns items to pack | 19000 | 1500 | refused / partial / allowed over limit? | nothing |

**Question:** Should a Chromium obligation be added for combat loot placement and defeat recovery? Or
should WEIGHT-01 be narrowed and the gap marked as accepted risk? Is defeat recovery allowed to produce
an over-limit state?

### CH-WEIGHT-12 · Medium · "always possible" vs the guard ban and BAG rules

- WEIGHT-01 failure: *"Moving items out of the carried locations is **always possible**, even when an old save is already over the limit."*
- model.md, transfer precondition: *"Правила сумок (BAG) и запрет класть в `guard:`"*.
- OBL-WEIGHT-9: *"… is **never refused for weight** …"*.

| start | operation | WEIGHT-01 says | model says |
| --- | --- | --- | --- |
| carried 21000 | `transfer(mug pack → "guard:3")` | possible | refused (guard ban) |
| carried 21000, chest has no free x/y cell | `transfer(mug pack → chest)` | possible | refused (BAG)? |

**Question:** Should "always possible" become "never refused for weight"? Is there always at least one
non-carried destination available (for example the chest never full), so that an over-limit save can
always be fixed?

### CH-WEIGHT-13 · Medium · Check order in model.md

- *"**Порядок проверок наблюдаем.** Если не выполнено предусловие, отличное от веса, отказ происходит по нему."*
  (Check order is observable. If a non-weight precondition fails, the refusal is for that precondition.)
- *"Спека не требует определённого порядка между денежной и весовой проверками."*
  (The spec does not require any order between the money check and the weight check.)

The first sentence fixes an order (non-weight before weight). The second says no order is required.
For `transfer` the refusal message makes the order observable.

| start | operation | message expected? |
| --- | --- | --- |
| carried 19760, mug in chest, target cell occupied (BAG fails) | `transfer(mug, "pack", x, y)` | BAG message or weight message? |
| carried 19160, money 5 | `buy` | `false` either way: unobservable |

**Question:** Is the refusal message of `transfer` part of the contract when several preconditions fail?
If it is not, please delete "отказ происходит по нему" and keep only "state unchanged".

### CH-WEIGHT-14 · Medium · Frame scope

- spec WEIGHT-01 failure / OBL-WEIGHT-7: frame applies to *"a refused acquisition"* / *"every acquisition refused **for weight**"*.
- model.md: *"В этом случае state тоже не меняется"* (state is also unchanged for non-weight refusals). Model operation table: `equip` refusal is "—".

| start | operation | refused because | frame required by spec? | by model? |
| --- | --- | --- | --- | --- |
| money 5 | `buy` | money | no | yes |
| `loanTaken=true` | `takePick("mine")` | loan | no | yes |
| stock 0 | `extractOre("iron", false)` | vein | no | yes |
| item not equippable | `equip(mug)` | kind | no | "—" |
| no clasp | `reinforce(P)` | material | no | not listed |

**Question:** Does OBL-WEIGHT-7 (deep-equal) cover every refusal of every business operation, or only weight refusals?

### CH-WEIGHT-15 · Medium · Retrospective risk: implementation details stated as intent

model.md "Known risks" says no partial yield and unchanged `z`/`x`/`y` on refusal may come from the
implementation. spec.yaml asserts both as normative (OBL-6, OBL-7, WEIGHT-01 failure "position, order").
A related case is not stated anywhere: falling back from precise to normal mining.

| start | operation | spec | alternative intent? |
| --- | --- | --- | --- |
| carried 17610, pick worn, copper stock ≥1 | `extractOre("copper", true)` | 0, unchanged | auto-downgrade to normal: 1 piece → 18810 |
| carried 18800, pick worn, copper stock ≥1 | `extractOre("copper", true)` | 0, unchanged (18800 + 2400 = 21200) | partial yield: 1 piece → 20000 |
| refused `transfer` | — | `x/y/z/next` unchanged | `next`/`z` may advance? |

**Question:** Please confirm all three explicitly as intent: no partial yield, no automatic downgrade,
and counters and layout untouched on refusal.

### CH-WEIGHT-16 · Medium · WEIGHT-02

- `obligations: []`. GAP-WEIGHT-2 says only "no **Node** obligations". No Chromium obligation exists either, so the rule cannot be verified.
- The display rounding and format are not specified.
- The example assumes a start state the data does not define (see §4, U-01).

| carried / item | displayed? |
| --- | --- |
| thimble 10 g | "0,01 kg"? |
| 20000 g | "20 kg" / "20,0 kg" / "20,00 kg"? |
| 2450 g | "2,45 kg" (given) |
| reinforced pouch 400 g | "0,4 kg" or "0,40 kg"? |

**Question:** Please add a Chromium obligation that covers card display, the hero total and persistence
after reload, including the `reinforced` flag. Please also give the formatting rule.

### CH-WEIGHT-18 · Low · "Crafting kit" wording

- FIM buy: *"adds kit to the pack"*; FIM craft: *"kit used"*.
- data: `craftingKit.contents: [leather, leather, thread]`; model: *"в рюкзаке 2 кожи и нить"* (2 leather and a thread in the pack); `Kind` has no `kit`.

**Question:** Please reword to "adds 2 leather + 1 thread". Is `craft` allowed with leather and thread
from loot (not from a bought kit)?

---

## 3. Boundaries

Granularity: `gramStep` = 10 g for weight (no numeric weight API). Money, stock and counts are integers,
so ±1 is used for them. T-WEIGHT-3 gives only the "at" and "above" rows. The "below" rows and several
operations are missing. Every outcome is a **question**.

### CH-WEIGHT-B1 · Low · Missing "below" rows for existing T-WEIGHT-3 operations

| operation | below (accepted?) | at (given) | above (given) |
| --- | --- | --- | --- |
| buy crafting kit (850) | 19140 → 19990 | 19150 → 20000 ✓ | 19160 ✗ |
| take pick merchant / mine (3000) | 16990 → 19990 | 17000 ✓ | 17010 ✗ |
| mine copper normal (1200) | 18790 → 19990 | 18800 ✓ | 18810 ✗ |
| mine copper precise (2400) | 17590 → 19990 | 17600 ✓ | 17610 ✗ |
| mine iron precise (3000) | 16990 → 19990 | 17000 ✓ | 17010 ✗ |
| move mug (250) | 19740 → 19990 | 19750 ✓ | 19760 ✗ |
| move pouch + 2 thread (400) | 19590 → 19990 | 19600 ✓ | 19610 ✗ |
| move thimble (10) | 19980 → 19990 | 19990 ✓ | 20000 ✗ |

### CH-WEIGHT-B2 · Medium · Missing operations at the limit

| operation | below | at | above | proposed |
| --- | --- | --- | --- | --- |
| mine iron **normally** (1500) | 18490 → 19990 | 18500 → 20000 | 18510 → 20010 | ✓ / ✓ / ✗ |
| move **reinforced** pouch, empty (300 + 100) | 19590 | 19600 → 20000 | 19610 | ✓ / ✓ / ✗ |
| move reinforced pouch + 2 thread (500) | 19490 | 19500 → 20000 | 19510 | ✓ / ✓ / ✗ |
| move nested pouch A⊃B⊃mug (850), CH-01 | 19140 | 19150 → 20000 | 19160 | ✓ / ✓ / ✗ ? |
| move item from pocket of chest pouch into pocket of pack pouch (mug) | 19740 | 19750 | 19760 | ✓ / ✓ / ✗ |
| take item from NPC / `guard:<d>` into pack (mug) | 19740 | 19750 | 19760 | ✓ / ✓ / ✗ ? |
| `craft` at limit (−550) | 19990 → 19440 | 20000 → 19450 | 20010 → 19460 (over-limit) | ✓ / ✓ / ✓ ? |
| `reinforce` pouch in pack, clasp in pack (0) | 19990 | 20000 → 20000 | 20010 → 20010 | ✓ / ✓ / ✓ ? |
| `reinforce` pouch in pack, clasp in **chest** (+100) | 19890 → 19990 | 19900 → 20000 | 19910 → 20010 | refused (clasp not in pack) for all ? |
| `equip` swap at limit (pack ↔ equipped, 0) | 19990 | 20000 | 20010 | ✓ / ✓ / ✓ |

### CH-WEIGHT-B3 · Medium · Money (integer)

| operation | below | at | above | proposed |
| --- | --- | --- | --- | --- |
| `buy` (price 6), weight fits | money 5 ✗ | money 6 ✓ → 0 | money 7 ✓ → 1 | — |
| `takePick("merchant")` (price 4) | 3 ✗ | 4 ✓ → 0 | 5 ✓ → 1 | — |
| `buy`, money 6, carried 19160 | — | — | — | ✗, money still 6 |
| `takePick("mine")`, money 0 | — | — | — | ✓ (loan is free)? |

### CH-WEIGHT-B4 · Medium · Vein stock and yield (integer)

`veinStockCostPerStrike: 1`, but `preciseYield: 2`. Stock units and ore pieces are different quantities.

| operation | stock before | expected? |
| --- | --- | --- |
| normal | 0 | 0, unchanged |
| normal | 1 | 1 piece, stock 0 |
| precise | 1 | 2 pieces, stock 0? (or refused / 1 piece?) |
| precise | 2 | 2 pieces, stock 1 |
| precise, carried 17610 (copper) | 5 | 0, stock 5 (OBL-6) |

**Question:** Can a precise strike on a stock of 1 yield 2? Does `precise` have any cost or precondition
besides weight (for example `mine.smithing`, a skill level, or the region)?

### CH-WEIGHT-B5 · Medium · Loan retry after a weight refusal

| step | carried | `loanTaken` | expected? |
| --- | --- | --- | --- |
| `takePick("mine")` | 17010 | false | `false`, `loanTaken` still false |
| drop thimble to chest | 17000 | false | `""` |
| `takePick("mine")` | 17000 | false | `true`, 20000, `loanTaken=true` |
| `takePick("mine")` again (after dropping the pick to chest) | 17000 | true | `false` (once per game) |

**Question:** Please confirm that a weight refusal does not use up the one loan per game.

---

## 4. States the examples assume but the game may not reach

### U-01 · Medium · WEIGHT-02 start state

The example has carried 2,2 kg and a mug in the chest. `data` defines `newGameEquipped` only. It does not
define the new-game chest, pack or money. OBL-WEIGHT-2 ("exactly 2200 g") also implicitly requires an
empty new-game pack.

**Question:** Is there a mug in the chest of a new game (or after the first restock)? Please add
`newGameChest` and `newGamePack: []` to `data`.

### U-02 · Low · Thimble and jade availability

The 10 g step at the limit (19990 → 20000) needs a thimble (10 g) or at least 3 jade (80 g), because
every other weight is a multiple of 50 g. Example: 19990 = 19750 (50-multiples) + 3 × 80.

**Question:** Can a thimble or jade be obtained through business operations? If neither can, then a
carried weight that is not a multiple of 50 is reachable only through setup. Is a test of the 10 g step
still valid evidence for OBL-3?

### U-03 · Medium · Over-limit "old save"

The game cannot reach carried > limit by business operations (OBL-10). `GameState.version` is the
literal `1` only, and no load or migration API is in the contract. So over-limit states exist only
through setup.

**Question:** Is a setup-built over-limit state acceptable evidence for OBL-9 and Q-WEIGHT-2? Which real
saves can be over the limit: pre-WEIGHT saves, or saves after a change to `itemGrams`?

### CH-WEIGHT-17 · Medium · "Reachable" in OBL-WEIGHT-10

*"From any reachable state at or under the limit…"*. Tests start from setup-built states, and some of
those may be unreachable in play: dangling pockets (CH-02), `stored` items (CH-03), pouch cycles
(CH-11), two loan picks.

**Question:** Does "reachable" mean (a) reachable from `gameState()` by business operations, or (b) any
setup-built state that satisfies the structural invariants? If (b), please list those invariants (valid
owners, no dangling or cyclic pockets, and so on).

### U-04 · Low · Preconditions the T-WEIGHT-3 mining and loan rows rely on

"take pick as mine loan" and "mine … " rows need `region: "mine"`, a worn pick, `loanTaken=false` and
stock ≥ 1. None of these is listed as a precondition in spec.yaml; region does not appear in model.md.

**Question:** Please add `region` to the preconditions of `takePick("mine")` and `extractOre`, or state that it does not matter.

---

## 5. Feature Interaction Matrix

### F-01 · High · `craft` × Weight = UNKNOWN

Calculated from `data` (materials from the pack): −(2 × 400 + 50) + 300 = **−550 g**. The calculation
depends on two unstated points:

| start | operation | Δ carried | expected? |
| --- | --- | --- | --- |
| 2 leather + thread in pack, carried 20000 | `craft()` | −550 → 19450 | accepted |
| 2 leather + thread in **chest**, carried 20000 | `craft()` | +300 → 20300 if allowed | `null`, unchanged? |
| materials in `pocket-P`, P in pack | `craft()` | −550 | allowed or refused? |
| any | `craft(roll)` | ? | can `roll` produce anything other than a pouch, a different weight, or return materials? |

**Proposed cell:** `decrease; materials only from the pack; product is always one pouch`.

### F-02 · High · `smith` × Weight = UNKNOWN

| recipe | consumes | produces | Δ |
| --- | --- | --- | --- |
| clasp | 2 × copper = 2400 | 100 | **−2300** |
| blade | 2 × iron + 1 × copper = 4200 | 1400 | **−2800** |

Open points: ore taken from outside the pack (chest, locker, `stored`), which would give +100 / +1400 with
no check. Whether a failed `roll` uses up the ore. Whether `region` or `mine.smithing` matter.

**Proposed cell:** `decrease; ore only from the pack`.

### F-03 · High · `reinforce` × Weight = UNKNOWN

| pouch location | clasp location | Δ carried | allowed per data? |
| --- | --- | --- | --- |
| pack / worn | pack | 0 | yes |
| pack / worn | pocket of carried pouch | 0 | ? |
| pack / worn | chest | **+100 unchecked** | ? (recipe says "consumes clasp", the pack is not stated for reinforce) |
| chest | pack | −100 | no ("requires … in the pack or worn") |
| pocket of carried pouch | pack | 0 | ? |
| already reinforced | pack | — | refused, unchanged? |

**Proposed cell:** `no-impact; pouch and clasp must both be carried (clasp in the pack)`.

### F-04 · High · `advanceDay` × Weight = UNKNOWN

See CH-WEIGHT-08. **Proposed cell:** `decrease or no-impact; never adds items to carried locations`.

### F-05 · High · `equip` × Weight = no-impact, justification incomplete

The cell's justification "pack and equipped are both carried" holds only if the item's source is
carried. See CH-WEIGHT-05.

### F-06 · Medium · `sell` × Weight/Loan, justification incomplete

- "the sold item leaves the pack": can items be sold from the chest, cache or vault (Δ 0)? From `equipped`? From a pocket?
- A pouch with contents: is Δ −300 or −(300 + contents)? See CH-WEIGHT-02.
- Selling the **loaned** pick: the Loan cell says "unrelated". Is selling a loaned pick allowed (free money)?

### F-07 · Medium · `unlockVault` × Weight, justification incomplete

- Must the key be carried? What happens with a key in the chest: refused, or Δ 0?
- With several keys, which one is used?
- "vault loot appears in the vault": please confirm it never goes to the pack.

### F-08 · Medium · `transfer (into carried)` × Money = no-impact, unjustified for some sources

Not justified when the source is `sold` (buy-back for free) or an NPC (trade?). See CH-WEIGHT-07.

### F-09 · Medium · Missing or merged rows

| missing row | Weight | Money | Inventory | OreStock | Loan |
| --- | --- | --- | --- | --- | --- |
| transfer (carried → carried) | no-impact, never refused (OBL-8) | no-impact | impact | no-impact | no-impact |
| transfer (non-carried → non-carried) | no-impact | no-impact | impact | no-impact | no-impact |
| takePick **merchant** (split) | +3000 checked | −4 | pick → pack | no-impact | **no-impact** |
| takePick **mine** (split) | +3000 checked | **no-impact** | pick → equipped (+ displaced item?) | no-impact | impact |

The merged `takePick` row lists "costs 4" and "loan once" together. Neither cell is true for both sources.

### F-10 · Medium · Missing tracked dimensions

`interactions.tracked` = [Weight, Money, Inventory, OreStock, Loan]. Missing:
- **Counters/Layout** (`next`, `z`, `x/y`, item order): asserted by OBL-7 and WEIGHT-01 failure, absent from the matrix.
- **Reinforced flag**: changed only by `reinforce`.
- **Over-limit applicability** column: is the operation allowed when carried > limit? See CH-WEIGHT-09.

**Question for the whole matrix:** per model.md, the spec cannot be approved while any cell is UNKNOWN
and has no recorded gap. F-01 … F-04 must be answered, or turned into gaps, before approval.

---

## 6. Open questions already in the spec

| id | challenger note |
| --- | --- |
| Q-WEIGHT-1 | The proposed answer "no" is consistent with data for craft (−550), smith (−2300 / −2800) and reinforce (0), but only if materials must be carried (F-01…F-03). advanceDay is not covered by data at all (F-04). |
| Q-WEIGHT-2 | The proposed answer "yes" covers moves only. Extend it to equip, craft, smith, reinforce, sell and unlockVault (CH-WEIGHT-09). |
