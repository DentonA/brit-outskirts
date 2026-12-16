// npm run harness:import -- <package-dir> [--model <name/version>] [--isolation cooperative|container] [--replace]
// Imports a verifier's output from a Verification Context Package into tests/independent/<FEATURE>/ and
// freezes it: provenance.json records the package digest, the audit summary and the digest of the
// imported files. Later changes are detected by harness:verify (FROZEN_BUNDLE_CHANGED).
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { bundleDigest, sha256 } from "../core/digest.ts";
import { manifestSchema } from "../core/manifest-eval.ts";
import type { ContextManifest } from "../profiles/typescript-node/context.ts";

export interface ImportProblem { file?: string; detail: string }

const ALLOWED_FILE = /^(oracle\.ts|[a-z0-9-]+\.test\.ts|manifest\.json|notes\.md)$/;

/** Import rules for verifier output; exported for the self-test. */
export function checkImports(file: string, source: string, lc: string): ImportProblem[] {
  const problems: ImportProblem[] = [];
  const allowed = new Set(["node:test", "node:assert", "node:assert/strict", "fast-check", `#${lc}`, "#sdk"]);
  for (const ref of ts.preProcessFile(source, true, true).importedFiles) {
    const spec = ref.fileName;
    if (spec.startsWith("./") && !spec.slice(2).includes("/")) continue;
    if (!allowed.has(spec)) problems.push({ file, detail: `import "${spec}" is not allowed` });
    else if (file === "oracle.ts" && (spec === `#${lc}` || spec === "#sdk")) problems.push({ file, detail: `oracle must not import "${spec}" (it may not call the system under test)` });
  }
  if (/\brequire\s*\(|\bimport\s*\(/.test(source)) problems.push({ file, detail: "dynamic import/require is not allowed" });
  return problems;
}

/** Fields of isolated-run.audit.json that provenance keeps (written by harness:isolated after an agent run). */
export interface RunEvidence {
  ok?: boolean; complete?: boolean; modelOk?: boolean; violations?: unknown[]; model?: string; effort?: string; maxMinutes?: number;
  imageId?: string; promptSha256?: string; logSha256?: string; packageDigest?: string | null; sourceAccess?: boolean | null;
}

/**
 * Package and run provenance; exported for the self-test. sourceAccess (group B vs C) and packageDigest are
 * always recorded. Run evidence, when present, must belong to this very package, otherwise the import stops.
 */
export function packageProvenance(cm: ContextManifest, run?: { evidence: RunEvidence; sha256: string }) {
  const pkg = { packageDigest: cm.packageDigest, sourceCommit: cm.sourceCommit, inputs: cm.files.length,
    sourceAccess: typeof cm.sourceAccess === "boolean" ? cm.sourceAccess : "UNKNOWN" };
  if (!run) return { package: pkg, run: null };
  const e = run.evidence;
  if (e.packageDigest !== cm.packageDigest) throw new Error(`run evidence is for package ${e.packageDigest ?? "(none)"}, not ${cm.packageDigest}`);
  if (e.sourceAccess !== cm.sourceAccess) throw new Error(`run evidence sourceAccess ${String(e.sourceAccess)} ≠ package ${String(cm.sourceAccess)}`);
  return { package: pkg, run: { recordSha256: run.sha256, ok: e.ok, complete: e.complete, modelOk: e.modelOk,
    violations: e.violations?.length ?? null, model: e.model, effort: e.effort, maxMinutes: e.maxMinutes, imageId: e.imageId,
    promptSha256: e.promptSha256, logSha256: e.logSha256, packageDigest: e.packageDigest, sourceAccess: e.sourceAccess } };
}

export function checkOutput(dir: string, feature: string, frozen = false): { problems: ImportProblem[]; files: string[] } {
  const lc = feature.toLowerCase();
  const problems: ImportProblem[] = [];
  const files: string[] = [];
  for (const name of readdirSync(dir)) {
    const st = lstatSync(join(dir, name));
    if (!st.isFile()) { problems.push({ file: name, detail: "only regular files are allowed (no folders or links)" }); continue; }
    if (frozen && name === "provenance.json") continue;
    if (!ALLOWED_FILE.test(name)) { problems.push({ file: name, detail: "unexpected file name" }); continue; }
    files.push(name);
    if (name.endsWith(".ts")) problems.push(...checkImports(name, readFileSync(join(dir, name), "utf8"), lc));
  }
  if (!files.includes("manifest.json")) problems.push({ detail: "manifest.json missing" });
  else {
    const parsed = manifestSchema.safeParse(JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")));
    if (!parsed.success) problems.push({ file: "manifest.json", detail: parsed.error.message });
    else {
      const m = parsed.data;
      if (m.feature !== feature) problems.push({ file: "manifest.json", detail: `feature ${m.feature} ≠ ${feature}` });
      if (m.level !== "L2") problems.push({ file: "manifest.json", detail: "level must be L2" });
      const expectedGlob = `tests/independent/${feature}/*.test.ts`;
      if (m.files.length !== 1 || m.files[0] !== expectedGlob) problems.push({ file: "manifest.json", detail: `files must be ["${expectedGlob}"]` });
      for (const c of m.cases) if (!c.id.startsWith(c.rule + " · ")) problems.push({ file: "manifest.json", detail: `case "${c.id}" must start with "${c.rule} · "` });
    }
  }
  if (!files.some((f) => f.endsWith(".test.ts"))) problems.push({ detail: "no test files" });
  return { problems, files };
}

function main() {
  const args = process.argv.slice(2);
  const opt = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const pkg = args.find((a, i) => !a.startsWith("--") && !["--model", "--isolation"].includes(args[i - 1] ?? ""));
  if (!pkg) { console.error("usage: harness:import -- <package-dir> [--model m] [--isolation cooperative|container] [--replace]"); process.exit(2); }

  const cm = JSON.parse(readFileSync(join(pkg, "context-manifest.json"), "utf8")) as ContextManifest;
  if (cm.role !== "verifier") throw new Error(`package role is ${cm.role}, expected verifier`);
  const tampered = cm.files.filter((f) => !existsSync(join(pkg, "input", f.path)) || sha256(readFileSync(join(pkg, "input", f.path))) !== f.sha256);
  if (tampered.length) throw new Error("package inputs changed after build: " + tampered.map((f) => f.path).join(", "));

  const out = join(pkg, "out");
  const { problems, files } = checkOutput(out, cm.feature);
  if (problems.length) {
    console.error(`Import refused (${problems.length}):`);
    for (const p of problems) console.error(`  - ${p.file ?? ""} ${p.detail}`);
    process.exit(1);
  }

  // Before anything is copied: run evidence, if any, must belong to this package.
  const runPath = join(pkg, "isolated-run.audit.json");
  const runBytes = existsSync(runPath) ? readFileSync(runPath) : undefined;
  const prov = packageProvenance(cm, runBytes ? { evidence: JSON.parse(runBytes.toString("utf8")) as RunEvidence, sha256: sha256(runBytes) } : undefined);

  const dest = `tests/independent/${cm.feature}`;
  if (existsSync(dest) && !args.includes("--replace")) throw new Error(`${dest} exists; use --replace (a re-freeze needs owner approval)`);
  mkdirSync(dest, { recursive: true });
  for (const f of files) copyFileSync(join(out, f), join(dest, f));

  const frozenFiles = files.map((f) => `${dest}/${f}`).sort();
  const frozen = bundleDigest(frozenFiles.map((path) => ({ path, content: readFileSync(path) })));
  const auditPath = join(pkg, ".harness-audit.jsonl");
  const audit = existsSync(auditPath)
    ? readFileSync(auditPath, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l) as { decision?: string; tool?: string })
    : [];
  const provenance = {
    schema: 1,
    feature: cm.feature,
    role: cm.role,
    importedAt: new Date().toISOString(),
    package: prov.package,
    run: prov.run,
    model: prov.run?.model ?? opt("--model") ?? "UNKNOWN",
    isolation: opt("--isolation") ?? "cooperative",
    audit: { events: audit.length, denied: audit.filter((e) => e.decision === "deny").length, logDigest: existsSync(auditPath) ? sha256(readFileSync(auditPath)) : null },
    frozen: { files: frozenFiles, digest: frozen.digest },
    approval: "pending — see docs/harness/approval.md",
  };
  writeFileSync(`${dest}/provenance.json`, JSON.stringify(provenance, null, 2) + "\n");
  console.log(`Imported ${files.length} files into ${dest}; frozen digest ${frozen.digest.slice(0, 12)}…`);
}

if (process.argv[1]?.replaceAll("\\", "/").endsWith("harness/cli/import.ts")) main();
