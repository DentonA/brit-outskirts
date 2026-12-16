# WEIGHT: potential defects (implementation diverges from owner-accepted requirements)

**Status:** recorded, not fixed. The game is not changed silently. Fixing goes through the implementer role after spec approval.

**Source of requirements:** the owner's decisions on the [challenge](../slices/WEIGHT-challenge.md) (2026-12-16).

**How they were checked:** an executable check through the public facade (`#weight`, `#sdk` setup) in the evaluation worktree. The check script is not committed. Expected and actual results are below.

## PD-WEIGHT-1 · `transfer(x, "equipped")` bypasses the equip rules

| | |
| --- | --- |
| Requirement | Equipping happens only from the pack, and the replaced item goes back to the pack. A direct `transfer` must not bypass the equip rules (owner decision). |
| Expected | `transfer(mug in chest, "equipped")` is refused and the state stays unchanged. The same holds for a second vest while one is already worn. |
| Actual | `""` (accepted). The mug ends up worn (`equipped: knife, tunic, pants, boots, mug`). Two vests are worn at once. |
| Effect on weight | None: the move into `equipped` is still checked against the full weight of the item. The defect bypasses slot and kind rules, not the weight limit. |
| Reachability | Reachable through the API (facade). Not reachable through the UI: the UI has no drop surface with `data-owner="equipped"`, and it puts things on only through `equip`. This was checked by reading `src/ui.ts`; no browser test covers it. |
| Obligation | OBL-WEIGHT-13 (spec v2) |
| Classification | Potential defect at the API level, implementation side. The owner decides whether to fix it before Phase 3 (see the questions in the spec). |

## PD-WEIGHT-2 · sold and used items can be taken back

| | |
| --- | --- |
| Requirement | Sold and used items cannot be obtained again (owner decision). |
| Expected | `transfer(sold brooch, "pack")` and `transfer(used key, "pack")` are refused and the state stays unchanged. |
| Actual | `""` (accepted). The item is back in the pack and the money from the sale is kept. |
| Effect on weight | The move is weight-checked (non-carried → carried), so the limit is not bypassed. The defect is a free re-acquisition (TRADE). |
| Reachability | Reachable through the API. Not reachable through the UI: `inspectable()` shows only pack, equipped and the open panel, and there is no panel for sold or used items (read from `src/ui.ts`). |
| Obligation | OBL-WEIGHT-14 (spec v2) |
| Classification | Potential defect at the API level (WEIGHT × TRADE). |

## Not defects (rejected counterexamples, checked)

| Challenger counterexample | Result |
| --- | --- |
| CH-01: pouch inside a pocket | `transfer(pouch, pocket-A)` is refused with "Сюда помещаются только мелкие вещи." State unchanged. Nesting is not reachable. |
| CH-02: selling a non-empty pouch | `sell` returns `false`. A dangling pocket cannot be created through `sell`. |
| CH-05: `equip` from the chest | `equip` returns `false`. No weight is gained without a check. |
| CH-06: combat loot and defeat | Loot is created at `guard:<n>` (non-carried) and taken only through `transfer`, which is weight-checked. `recoverAtGate` does not move items. Checked by reading the code; there is no automated check (GAP-WEIGHT-1). |
