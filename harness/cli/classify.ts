// npm run harness:classify -- [--base origin/main] [--head <ref>] [--json] [--strict]
// Reports the class of every changed path. Non-blocking by default (Phase 1);
// --strict exits 1 when owner approval is required or a change is rejected.
import { loadConfig, parseConfig } from "../core/config.ts";
import { summarize } from "../core/paths.ts";
import { changesSince, revisionFiles, workingFiles } from "../profiles/git/changes.ts";
import { computeClosure } from "../profiles/typescript-node/closure.ts";

const args = process.argv.slice(2);
const opt = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const base = opt("--base") ?? "origin/main";
const head = opt("--head");

const revision = head ? revisionFiles(head) : undefined;
const cfg = revision ? parseConfig(revision.read("harness.yaml")) : loadConfig();
const closure = computeClosure(cfg, revision?.files ?? workingFiles(), ".", revision?.read);
const summary = summarize(changesSince(base, revision?.sha), cfg, closure.closure);

if (args.includes("--json")) {
  console.log(JSON.stringify({ base, head: head ?? "WORKTREE", ...summary, closure: {
    size: closure.closure.size, boundaryViolations: closure.boundaryViolations, unresolved: closure.unresolved,
  } }, null, 2));
} else {
  console.log(`Changes since ${base}: ${summary.changes.length}`);
  for (const c of summary.changes) {
    console.log(`  ${c.class.padEnd(15)} ${c.status} ${c.oldPath ? c.oldPath + " → " : ""}${c.path}`);
  }
  console.log("Counts:", JSON.stringify(summary.counts));
  console.log("Owner approval required:", summary.requiresOwnerApproval, "| rejected:", summary.rejected);
  if (closure.boundaryViolations.length) console.log("SUT boundary violations:\n  " + closure.boundaryViolations.join("\n  "));
  if (closure.unresolved.length) console.log("Unresolved (review manually):\n  " + closure.unresolved.join("\n  "));
}
if (args.includes("--strict") && (summary.requiresOwnerApproval || summary.rejected || closure.boundaryViolations.length || closure.unresolved.length)) process.exit(1);
