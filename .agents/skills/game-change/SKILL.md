---
name: game-change
description: Use for a Brit Outskirts gameplay change or regression involving inventory, economy, exploration, or persistence.
---

1. Read AGENTS.md and docs/prd.md. Identify the rule, the state before the action, the action, the expected state and the failure case.
2. For inventory, compare IDs, owners and money before and after a rejected action. For floors, fix the seed and verify both directions. For persistence, reload the built file with Playwright and check the visible result.
3. Reproduce the failure in the lowest applicable layer. Use Node for game rules and Chromium for the delivered HTML. Derive expected values from the rule independently of the function under test.
4. Change the narrowest module. Run the focused case, then the commands in docs/harness.md. Check the generated bundle and git diff.
5. Push the verified step to the working branch. Report the rule, commit, evidence and any unverified behavior.
