// npm run harness:worktree -- <implementer|jit-tester|reviewer> <name> [--base origin/main] [--credential-helper <helper>]
// Creates ../brit-<role>-<name> on branch <role>/<name>, writes .harness-role and .harness-guard.json.
// The guard and per-worktree credentials are COOPERATIVE controls (same OS user as the owner).
// Verifier and challenger never get a worktree: use `npm run harness:context`.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { loadConfig } from "../core/config.ts";

const [role, name, ...rest] = process.argv.slice(2);
const opt = (n: string) => { const i = rest.indexOf(n); return i >= 0 ? rest[i + 1] : undefined; };
if (!role || !name || !/^[a-z0-9-]+$/i.test(name)) throw new Error("Usage: harness:worktree -- <role> <name> [--base ref] [--credential-helper helper]");
if (role === "verifier" || role === "challenger") throw new Error(role + " works in a Verification Context Package: npm run harness:context -- <FEATURE> --role " + role);

const cfg = loadConfig();
const rights = cfg.roles[role];
if (!rights) throw new Error("Unknown role " + role + "; known: " + Object.keys(cfg.roles).join(", "));

const git = (args: string[], cwd = ".") => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const dir = resolve("..", `brit-${role}-${name}`);
git(["worktree", "add", "--no-track", "-b", `${role}/${name}`, dir, opt("--base") ?? "origin/main"]);

// Everything the role may not write is protected for the guard.
const writable = new Set(rights.write);
const classes = ["tcb", "implementation", "docs", "forbidden"] as const;
const protectedWrite = classes.filter((c) => !writable.has(c)).flatMap((c) => cfg.paths[c]);
if (writable.size === 0) protectedWrite.push("**");
writeFileSync(join(dir, ".harness-role"), role + "\n");
writeFileSync(join(dir, ".harness-guard.json"), JSON.stringify({ role, protectedWrite }, null, 2) + "\n");

const helper = opt("--credential-helper");
if (helper) {
  git(["config", "extensions.worktreeConfig", "true"], dir);
  git(["config", "--worktree", "credential.helper", ""], dir);
  git(["config", "--worktree", "--add", "credential.helper", helper], dir);
}
console.log(`Worktree ${dir} on ${role}/${name}. Guard protects ${protectedWrite.length} patterns.` +
  (helper ? " Scoped credential helper set." : " No scoped credential: pushes use your own git credentials."));
