// Git adapter: change list with modes, renames and symlinks, from `git diff --raw -z`.
import { execFileSync } from "node:child_process";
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
  return parseRaw(git(["diff", "--raw", "-z", "-M", "--no-abbrev", ...range], cwd));
}

export function trackedFiles(cwd = "."): string[] {
  return git(["ls-files", "-z"], cwd).split("\0").filter(Boolean);
}
