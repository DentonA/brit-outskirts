// npm run harness:context -- <FEATURE> [--role verifier|challenger] [--with-source] [--out <dir>]
// --with-source adds production src/** (WEIGHT group B only, see docs/harness/experiments/WEIGHT-prereg.md).
// Builds a Verification Context Package outside the repository and prints its manifest digest.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadConfig } from "../core/config.ts";
import { trackedFiles } from "../profiles/git/changes.ts";
import { buildPackage } from "../profiles/typescript-node/context.ts";

const [feature, ...rest] = process.argv.slice(2);
if (!feature || !/^[A-Z][A-Z0-9]*$/.test(feature)) throw new Error("Usage: harness:context -- <FEATURE> [--role verifier|challenger] [--out dir]");
const opt = (n: string) => { const i = rest.indexOf(n); return i >= 0 ? rest[i + 1] : undefined; };
const role = (opt("--role") ?? "verifier") as "verifier" | "challenger";
if (role !== "verifier" && role !== "challenger") throw new Error("role must be verifier or challenger");
const withSource = rest.includes("--with-source");

const commit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const out = resolve(opt("--out") ?? `../.harness-ctx/${feature}-${role}${withSource ? "-src" : ""}-${commit.slice(0, 8)}`);
if (existsSync(out)) throw new Error(out + " exists; packages are immutable, choose another --out");
if (!resolve(out).startsWith(resolve("..")) || resolve(out).startsWith(resolve("."))) throw new Error("package must be outside the repository");

const lock = JSON.parse(readFileSync("package-lock.json", "utf8")) as { packages: Record<string, { version?: string }> };
const v = (name: string) => lock.packages["node_modules/" + name]?.version ?? "*";
const manifest = buildPackage({
  cfg: loadConfig(), feature, role, repoRoot: ".", tracked: trackedFiles(), sourceCommit: commit, out,
  toolVersions: { typescript: v("typescript"), "@types/node": v("@types/node"), "fast-check": v("fast-check") },
  guardSource: readFileSync(".claude/hooks/guard.mjs", "utf8"), withSource,
});
console.log(JSON.stringify({ out, packageDigest: manifest.packageDigest, files: manifest.files.map((f) => f.path) }, null, 2));
