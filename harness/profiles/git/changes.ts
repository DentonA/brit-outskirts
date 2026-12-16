// Git adapter: change list with modes, renames and symlinks, from `git diff --raw -z`.
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync } from "node:fs";
import { join } from "node:path";
import type { Change, ChangeStatus } from "../../core/paths.ts";

const git = (args: string[], cwd = ".") => execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 64 << 20 });

/** Parse `git diff --raw -z -M` output. Exported for self-tests. */
export function parseRaw(raw: string): Change[] {
  const parts = raw.split("\0");
  const changes: Change[] = [];
  for (let i = 0; i < parts.length; i++) {
    const head = parts[i];
    if (!head?.startsWith(":")) continue;
    const [oldMode, newMode, , , statusField] = head.slice(1).split(" ");
    const status = statusField![0] as ChangeStatus;
    if (status === "R" || status === "C") {
      changes.push({ status, oldPath: parts[++i]!, path: parts[++i]!, oldMode, newMode });
    } else {
      changes.push({ status, path: parts[++i]!, oldMode, newMode });
    }
  }
  return changes;
}

/** Changes between the merge base of `base` and the working tree or `head`. */
export function changesSince(base: string, head?: string, cwd = "."): Change[] {
  const mergeBase = git(["merge-base", base, head ?? "HEAD"], cwd).trim();
  const range = head ? [mergeBase, head] : [mergeBase];
  const changes = parseRaw(git(["diff", "--raw", "-z", "-M", "--no-abbrev", ...range], cwd));
  if (!head) {
    for (const path of git(["ls-files", "-z", "--others", "--exclude-standard"], cwd).split("\0").filter(Boolean)) {
      changes.push({ status: "A", path, newMode: lstatSync(join(cwd, path)).isSymbolicLink() ? "120000" : "100644" });
    }
  }
  return changes;
}

export function revisionFiles(ref: string) {
  const sha = git(["rev-parse", "--verify", "--end-of-options", ref + "^{commit}"]).trim();
  const files = git(["ls-tree", "-r", "--name-only", "-z", sha]).split("\0").filter(Boolean);
  return { sha, files, read: (path: string) => git(["show", sha + ":" + path]) };
}

export function trackedFiles(cwd = "."): string[] {
  return git(["ls-files", "-z"], cwd).split("\0").filter(Boolean);
}

/** Files of the working tree as it is now: tracked and new (not ignored), without deleted ones. */
export function workingFiles(cwd = "."): string[] {
  const all = git(["ls-files", "-z", "--cached", "--others", "--exclude-standard"], cwd).split("\0").filter(Boolean);
  return [...new Set(all)].filter((f) => existsSync(join(cwd, f)));
}

export function headState(cwd = "."): { headSha: string | null; dirty: boolean } {
  try {
    const headSha = git(["rev-parse", "HEAD"], cwd).trim();
    const dirty = git(["status", "--porcelain"], cwd).trim().length > 0;
    return { headSha, dirty };
  } catch {
    return { headSha: null, dirty: true };
  }
}
