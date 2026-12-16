# Owner approval: manual procedure (Phase 1–3)

Until Phase 4 builds the trusted gate, approval is **procedural**. It is recorded and checked by a script, but nothing technically enforces it. Local hooks and roles are cooperative.

## What needs approval

Run `npm run harness:classify -- --base origin/main`. Approval is needed when the output contains any of the following:
- a `tcb` change: specs, contracts, protected, independent or retained tests, SDK, reporters, configs, lockfiles, workflows, `harness/**`, `AGENTS.md`, `CLAUDE.md`, or a file in the transitive closure of a trusted entry point;
- `REQUIRES_REVIEW`: an unclassified path, a symlink, or an unresolved dynamic read or import;
- `forbidden`: this cannot be approved and must be removed from the change.

## How to approve

1. Review the diff of every `tcb` and `REQUIRES_REVIEW` path at a specific head SHA.
2. Add an approval line to the PR description or the merge commit:

   ```
   Harness-Approved-By: DentonA
   Harness-Approved-Head: <full head sha>
   Harness-Approved-Paths: <comma-separated tcb paths or "all tcb in diff">
   ```
3. Any new push after approval invalidates it, and the head SHA no longer matches. Re-review and update the line.
4. Semantic changes to a frozen oracle or test (expected values, tolerances, removed assertions, generators, fixtures that change meaning) additionally need:
   - a reference to the approved spec row;
   - a new digest in the feature's `provenance.json`.

## What this does not prove

The approval line is text that anyone with write access can type. Its value is traceability, not authentication. Phase 4 replaces it with a native review on the head SHA, checked by trusted code (see threat-model.md, T1/T6).
