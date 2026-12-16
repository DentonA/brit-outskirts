// npm run harness:verify -- <FEATURE> [--events <jsonl>]
// Runs the protected (L1) and independent (L2) suites of a feature with the event reporter, evaluates
// every manifest, scans the sources for only/skip/todo, checks the frozen L2 bundle against its
// provenance and writes an E1 evidence record to test-results/evidence-<FEATURE>.json.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { relative } from "node:path";
import { sha256 } from "../core/digest.ts";
import { matchesAny } from "../core/config.ts";
import { randomUUID } from "node:crypto";
import { evaluateManifest, evaluateRun, parseRunLog, type Finding, type RunContext } from "../core/manifest-eval.ts";
import type { EvidenceRecord } from "../core/evidence.ts";
import { headState, workingFiles } from "../profiles/git/changes.ts";
import { scanTestSource } from "../profiles/typescript-node/static-scan.ts";
import { digestOf, featureDigests, featureFiles } from "../profiles/typescript-node/target.ts";

type AnyFinding = Pick<Finding, "case" | "detail"> & { code: string };

const args = process.argv.slice(2);
const feature = args.find((a) => !a.startsWith("--"));
if (!feature) { console.error("usage: harness:verify -- <FEATURE>"); process.exit(2); }

const files = workingFiles();
const ff = featureFiles(feature, files);
const findings: AnyFinding[] = [];
if (!ff.manifests.length) findings.push({ code: "NO_MANIFEST", detail: `no manifest for ${feature}` });

// Frozen L2 bundle: the imported tests must still be what the verifier produced (R3-09).
const provenancePath = `tests/independent/${feature}/provenance.json`;
if (existsSync(provenancePath)) {
  const prov = JSON.parse(readFileSync(provenancePath, "utf8")) as { frozen: { files: string[]; digest: string } };
  const missing = prov.frozen.files.filter((f) => !files.includes(f));
  const now = missing.length ? "missing files" : digestOf(prov.frozen.files);
  if (now !== prov.frozen.digest) findings.push({ code: "FROZEN_BUNDLE_CHANGED", detail: `L2 bundle differs from provenance (${missing.length ? missing.join(", ") : "content"}); semantic changes need owner approval and a new freeze` });
} else if (ff.manifests.some((m) => m.manifest.level === "L2")) {
  findings.push({ code: "NO_PROVENANCE", detail: `${provenancePath} missing` });
}

for (const f of ff.testFiles) for (const s of scanTestSource(f, readFileSync(f, "utf8"))) {
  findings.push({ code: "STATIC_ONLY_SKIP_TODO", case: `${s.file}:${s.line}`, detail: s.text });
}

const before = featureDigests(ff);
// Results are only accepted from the run started here: a fresh id goes into the reporter's start
// marker, and exit code and signal of the runner are checked (stale, interrupted or failed runs).
const runId = randomUUID();
const eventsPath = `test-results/events-${feature}.jsonl`;
let ctx: RunContext = { expectedRunId: runId, exitCode: null, signal: null };
if (ff.testFiles.length) {
  mkdirSync("test-results", { recursive: true });
  const run = spawnSync(process.execPath, [
    "--import", "tsx", "--test",
    "--test-reporter=spec", "--test-reporter-destination=stdout",
    "--test-reporter=./harness/profiles/typescript-node/event-reporter.ts", `--test-reporter-destination=${eventsPath}`,
    ...ff.testFiles,
  ], { stdio: "inherit", env: { ...process.env, HARNESS_RUN_ID: runId } });
  if (run.error) findings.push({ code: "RUNNER_ERROR", detail: String(run.error) });
  ctx = { expectedRunId: runId, exitCode: run.status, signal: run.signal };
}
const after = featureDigests(ff);
if (JSON.stringify(before) !== JSON.stringify(after)) findings.push({ code: "CHANGED_DURING_RUN", detail: "inputs changed while the suite ran" });

const jsonl = existsSync(eventsPath) ? readFileSync(eventsPath, "utf8") : null;
const log = parseRunLog(jsonl);
if (ff.testFiles.length) findings.push(...evaluateRun(ctx, log));
const rel = (file: string | null) => (file ? relative(process.cwd(), file).replaceAll("\\", "/") : null);
for (const { path, manifest } of ff.manifests) {
  for (const f of evaluateManifest(manifest, log, (file) => { const r = rel(file); return r !== null && matchesAny(r, manifest.files); })) {
    findings.push({ ...f, detail: `[${path}] ${f.detail}` });
  }
}

const counts: Record<string, number> = {};
for (const t of log.tests) counts[t.status] = (counts[t.status] ?? 0) + 1;
const { headSha, dirty } = headState();
const record: EvidenceRecord = {
  schema: 1, feature, level: "E1",
  limitations: [
    "produced on the owner's machine by code from the working tree (cooperative, not tamper-resistant)",
    "headSha is informational; the binding is the content digests",
    "runner-reported results; a test process could falsify its own events (out of scope, threat model)",
  ],
  producedAt: new Date().toISOString(),
  target: { headSha, dirty, ...after },
  run: { runId, exitCode: ctx.exitCode, signal: ctx.signal, eventsDigest: jsonl ? sha256(jsonl) : "none", counts },
  verdict: findings.length ? "FAIL" : "PASS",
  findings,
};
mkdirSync("test-results", { recursive: true });
writeFileSync(`test-results/evidence-${feature}.json`, JSON.stringify(record, null, 2) + "\n");

console.log(`\n${feature}: ${record.verdict}  (${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(", ") || "no results"})`);
for (const f of findings) console.log(`  - ${f.code}${f.case ? ` ${f.case}` : ""}: ${f.detail}`);
process.exit(findings.length ? 1 : 0);
