// Change classification. Pure: no git, no filesystem. Technology-neutral (core).
import { matchesAny, type HarnessConfig } from "./config.ts";

export type PathClass = "tcb" | "implementation" | "docs" | "forbidden" | "REQUIRES_REVIEW";
export type ChangeStatus = "A" | "M" | "D" | "R" | "C" | "T";

export interface Change {
  status: ChangeStatus;
  path: string;
  oldPath?: string;   // for renames and copies
  newMode?: string;   // git file mode, e.g. 100644, 100755, 120000 (symlink)
  oldMode?: string;
}

export interface Classified extends Change {
  class: PathClass;
  reasons: string[];
}

const SYMLINK = "120000";
const rank: Record<PathClass, number> = { forbidden: 4, tcb: 3, REQUIRES_REVIEW: 2, implementation: 1, docs: 0 };

/** Class of a single path. Precedence: forbidden > tcb (explicit or closure) > implementation > docs > REQUIRES_REVIEW. */
export function classifyPath(path: string, cfg: HarnessConfig, closure: ReadonlySet<string> = new Set()): { class: PathClass; reason: string } {
  const p = normalize(path);
  if (matchesAny(p, cfg.paths.forbidden)) return { class: "forbidden", reason: "forbidden path" };
  if (matchesAny(p, cfg.paths.tcb)) return { class: "tcb", reason: "explicit TCB" };
  if (closure.has(p)) return { class: "tcb", reason: "transitive dependency of a trusted entry point" };
  if (matchesAny(p, cfg.paths.implementation)) return { class: "implementation", reason: "implementation" };
  if (matchesAny(p, cfg.paths.docs)) return { class: "docs", reason: "docs" };
  return { class: "REQUIRES_REVIEW", reason: "unclassified path" };
}

export function classifyChange(change: Change, cfg: HarnessConfig, closure?: ReadonlySet<string>): Classified {
  const reasons: string[] = [];
  const targets = [change.path, ...(change.oldPath ? [change.oldPath] : [])];
  let cls: PathClass = "docs";
  let first = true;
  for (const t of targets) {
    const r = classifyPath(t, cfg, closure);
    reasons.push((t === change.path ? "" : "old path ") + t + ": " + r.reason);
    if (first || rank[r.class] > rank[cls]) cls = r.class;
    first = false;
  }
  if (change.newMode === SYMLINK || change.oldMode === SYMLINK) {
    reasons.push("symlink");
    if (cls === "tcb") { cls = "forbidden"; reasons.push("symlinks are not allowed in the TCB"); }
    else if (rank[cls] < rank.REQUIRES_REVIEW) cls = "REQUIRES_REVIEW";
  }
  if (change.status === "D" && cls === "tcb") reasons.push("deletion from TCB is a TCB change");
  if (change.status === "R" && cls === "tcb") reasons.push("rename touching TCB is a TCB change");
  return { ...change, class: cls, reasons };
}

export interface Summary {
  changes: Classified[];
  counts: Record<PathClass, number>;
  /** True when the change set needs explicit owner approval bound to the head SHA. */
  requiresOwnerApproval: boolean;
  /** True when no approval can make the change acceptable (forbidden paths, symlinks in TCB). */
  rejected: boolean;
}

export function summarize(changes: Change[], cfg: HarnessConfig, closure?: ReadonlySet<string>): Summary {
  const classified = changes.map((c) => classifyChange(c, cfg, closure));
  const counts = { tcb: 0, implementation: 0, docs: 0, forbidden: 0, REQUIRES_REVIEW: 0 } satisfies Record<PathClass, number>;
  for (const c of classified) counts[c.class]++;
  return {
    changes: classified,
    counts,
    requiresOwnerApproval: counts.tcb + counts.REQUIRES_REVIEW + counts.forbidden > 0,
    rejected: counts.forbidden > 0,
  };
}

const normalize = (p: string) => p.replaceAll("\\", "/").replace(/^\.\//, "");
