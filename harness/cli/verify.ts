// npm run harness:verify -- <FEATURE> [--events <jsonl>]
// Runs the protected (L1) and independent (L2) suites of a feature with the event reporter, evaluates
// every manifest, scans the sources for only/skip/todo, checks the frozen L2 bundle against its
// provenance and writes an E1 evidence record to test-results/evidence-<FEATURE>.json.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { checkOutput } from "./import.ts";
import { sha256 } from "../core/digest.ts";
import { randomUUID } from "node:crypto";
import { evaluateRun, parseRunLog, type Finding, type RunContext } from "../core/manifest-eval.ts";
import { checkEvidence, type EvidenceRecord } from "../core/evidence.ts";
import { headState, workingFiles } from "../profiles/git/changes.ts";
import { scanTestSource } from "../profiles/typescript-node/static-scan.ts";
import { digestOf, featureDigests, featureFiles, manifestFindings } from "../profiles/typescript-node/target.ts";

type AnyFinding = Pick<Finding, "case" | "detail"> & { code: string };

const args = process.argv.slice(2);
const feature = args.find((a) => !a.startsWith("--"));
if (!feature) { console.error("usage: harness:verify -- <FEATURE>"); process.exit(2); }

const files = workingFiles();
const ff = featureFiles(feature, files);
const findings: AnyFinding[] = [];
const l1 = ff.manifests.find(m => m.path.startsWith("tests/protected/"))?.manifest;
if (l1 && (l1.feature !== feature || l1.level !== "L1" || l1.files.length !== 1 || l1.files[0] !== `tests/protected/${feature}.test.ts`)) {
  findings.push({ code: "INVALID_MANIFEST", detail: "wrong L1 feature, level or file scope" });
}
if (!ff.manifests.length) findings.push({ code: "NO_MANIFEST", detail: `no manifest for ${feature}` });

// Frozen L2 bundle: the imported tests must still be what the verifier produced (R3-09).
const provenancePath = `tests/independent/${feature}/provenance.json`;
const independent = `tests/independent/${feature}`;
if (existsSync(independent)) {
  const bundle = checkOutput(independent, feature, true);
  for (const p of bundle.problems) findings.push({ code: "INVALID_MANIFEST", detail: p.detail });
  if (!existsSync(provenancePath)) findings.push({ code: "NO_PROVENANCE", detail: provenancePath });
}
if (existsSync(provenancePath)) {
  const prov = JSON.parse(readFileSync(provenancePath, "utf8")) as { feature: string; role: string; frozen: { files: string[]; digest: string } };
  const actual = files.filter(f => f.startsWith(independent + "/") && f !== provenancePath).sort();
  if (prov.feature !== feature || prov.role !== "verifier" || JSON.stringify(actual) !== JSON.stringify(prov.frozen.files)
    || digestOf(actual) !== prov.frozen.digest) {
    findings.push({ code: "FROZEN_BUNDLE_CHANGED", detail: "L2 identity, files or content differ from provenance" });
  }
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
const runnable = !findings.length && ff.testFiles.length > 0;
if (runnable) {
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
const after = featureDigests(featureFiles(feature, workingFiles()));
if (JSON.stringify(before) !== JSON.stringify(after)) findings.push({ code: "CHANGED_DURING_RUN", detail: "inputs changed while the suite ran" });

const jsonl = runnable && existsSync(eventsPath) ? readFileSync(eventsPath, "utf8") : null;
const log = parseRunLog(jsonl);
if (runnable) findings.push(...evaluateRun(ctx, log));
findings.push(...manifestFindings(ff, log));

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
// Apply the consumer's consistency checks before publishing a PASS.
if (record.verdict === "PASS") {
  const checked = checkEvidence(record, { ...record.target, feature });
  if (!checked.ok) {
    record.verdict = "FAIL";
    findings.push(...checked.problems);
  }
}
mkdirSync("test-results", { recursive: true });
writeFileSync(`test-results/evidence-${feature}.json`, JSON.stringify(record, null, 2) + "\n");

console.log(`\n${feature}: ${record.verdict}  (${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(", ") || "no results"})`);
for (const f of findings) console.log(`  - ${f.code}${f.case ? ` ${f.case}` : ""}: ${f.detail}`);
process.exit(findings.length ? 1 : 0);
