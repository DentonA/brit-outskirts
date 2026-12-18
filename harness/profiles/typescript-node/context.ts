// Verification Context Package builder (TypeScript/Node profile).
// Copies an allowlist of approved inputs into a directory outside the repository, with a manifest of
// sha256 digests. Isolation is COOPERATIVE unless the package is mounted alone into a container
// (ISO-01/02): a package is a context, not a sandbox.
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { matchesAny, type HarnessConfig } from "../../core/config.ts";

export interface ContextManifest {
  schema: 1;
  feature: string;
  role: "verifier" | "challenger";
  sourceCommit: string;
  sourceAccess: boolean;   // true only for an explicitly requested package with production source (WEIGHT group B)
  files: { path: string; sha256: string }[];
  packageDigest: string;   // digest over sorted (path, sha256) of copied inputs only
}

export const sha256 = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");

export function selectInputs(cfg: HarnessConfig, feature: string, role: ContextManifest["role"], tracked: readonly string[], withSource = false): string[] {
  const include = cfg.contextPackage.include.map((g) => g.replaceAll("{feature}", feature)
    .replaceAll("{feature_lc}", feature.toLowerCase()).replaceAll("{role}", role));
  const approved = tracked.filter((f) => matchesAny(f, include) && !matchesAny(f, cfg.contextPackage.deny));
  // Group B of the WEIGHT experiment (prereg): the same package plus production source, on explicit request only.
  const source = withSource ? tracked.filter((f) => f.startsWith("src/")) : [];
  const selected = [...new Set([...approved, ...source])].sort();
  // Defence in depth: never ship developer tests or git metadata, and production source only when requested.
  const leaked = selected.filter((f) => (!withSource && f.startsWith("src/")) || /^tests\/[^/]+\.test\.ts$/.test(f) || f.startsWith(".git/") || f.includes("/.git/"));
  if (leaked.length) throw new Error("Context package would leak: " + leaked.join(", "));
  return selected;
}

export function manifestFor(feature: string, role: ContextManifest["role"], sourceCommit: string, files: { path: string; sha256: string }[], sourceAccess = false): ContextManifest {
  const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path));
  return { schema: 1, feature, role, sourceCommit, sourceAccess, files: sorted,
    packageDigest: sha256(sorted.map((f) => f.path + "\0" + f.sha256).join("\n")) };
}

export interface BuildOptions {
  cfg: HarnessConfig; feature: string; role: ContextManifest["role"];
  repoRoot: string; tracked: readonly string[]; sourceCommit: string; out: string;
  toolVersions: Record<string, string>; guardSource: string; withSource?: boolean;
}

export function buildPackage(o: BuildOptions): ContextManifest {
  const inputs = selectInputs(o.cfg, o.feature, o.role, o.tracked, o.withSource ?? false);
  const files = inputs.map((path) => {
    const target = join(o.out, "input", path);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(join(o.repoRoot, path), target);
    return { path, sha256: sha256(readFileSync(target)) };
  });
  const manifest = manifestFor(o.feature, o.role, o.sourceCommit, files, o.withSource ?? false);
  const lc = o.feature.toLowerCase();
  const write = (rel: string, body: string) => { mkdirSync(dirname(join(o.out, rel)), { recursive: true }); writeFileSync(join(o.out, rel), body); };

  write("context-manifest.json", JSON.stringify(manifest, null, 2) + "\n");
  write("package.json", JSON.stringify({
    name: `verification-context-${lc}`, private: true, type: "module",
    imports: { [`#${lc}`]: `./input/contracts/${lc}.d.ts`, "#sdk": "./input/contracts/sdk.d.ts" },
    scripts: { typecheck: "tsc --noEmit" },
    devDependencies: o.toolVersions,
  }, null, 2) + "\n");
  write("tsconfig.json", JSON.stringify({
    compilerOptions: { target: "ES2022", module: "ESNext", moduleResolution: "Bundler", strict: true, noEmit: true,
      allowImportingTsExtensions: true, verbatimModuleSyntax: true, types: ["node"], skipLibCheck: true },
    include: ["out/**/*.ts", "input/**/*.d.ts"],
  }, null, 2) + "\n");
  write(".harness-role", o.role + "\n");
  write(".harness-guard.json", JSON.stringify({ role: o.role, confineTo: ".", protectedWrite: ["input/**", "context-manifest.json", ".harness-*", ".claude/**", "CLAUDE.md", "AGENTS.md"] }, null, 2) + "\n");
  write(".claude/hooks/guard.mjs", o.guardSource);
  write(".claude/settings.json", JSON.stringify({ hooks: { PreToolUse: [{ matcher: "Read|Edit|Write|MultiEdit|NotebookEdit|Glob|Grep|Bash|PowerShell",
    hooks: [{ type: "command", command: 'node "$CLAUDE_PROJECT_DIR/.claude/hooks/guard.mjs"' }] }] } }, null, 2) + "\n");
  const brief = `You are the ${o.role} for feature ${o.feature}. Read input/harness/roles/${o.role}.md first.\n` +
    `Everything you may use is under input/. Write your results under out/. Do not access anything outside this directory.\n`;
  write("CLAUDE.md", brief);
  write("AGENTS.md", brief);
  mkdirSync(join(o.out, "out"), { recursive: true });
  return manifest;
}
