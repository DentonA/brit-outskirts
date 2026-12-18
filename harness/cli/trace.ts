// npm run harness:trace -- <FEATURE>
// Only the matching E1 run contributes managed results. Developer tests are informational.
// Writes test-results/trace-<F>.md.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { sha256 } from "../core/digest.ts";
import { checkEvidence, evidenceRecord } from "../core/evidence.ts";
import { evaluateRun, parseRunLog } from "../core/manifest-eval.ts";
import { buildTrace, type Status } from "../core/trace.ts";
import { loadSpec } from "./spec-check.ts";
import { workingFiles } from "../profiles/git/changes.ts";
import { featureDigests, featureFiles, manifestFindings } from "../profiles/typescript-node/target.ts";

const feature = process.argv[2];
if (!feature) { console.error("usage: harness:trace -- <FEATURE>"); process.exit(2); }
const spec = loadSpec(feature);
const ff = featureFiles(feature, workingFiles());

const results = new Map<string, Status[]>();
const logs: string[] = [];
const managed = new Set(ff.manifests.flatMap(m => m.manifest.cases.map(c => c.id)));
const events = `events-${feature}.jsonl`;
const evidence = `test-results/evidence-${feature}.json`;
if (existsSync(evidence) && existsSync("test-results/" + events)) {
  const raw = JSON.parse(readFileSync(evidence, "utf8"));
  const jsonl = readFileSync("test-results/" + events, "utf8");
  const current = { ...featureDigests(ff), feature, headSha: null, dirty: true };
  const checked = checkEvidence(raw, current);
  if (checked.ok) {
    const { run } = evidenceRecord.parse(raw);
    const log = parseRunLog(jsonl);
    if (run.eventsDigest === sha256(jsonl) && run.counts.pass === log.tests.length
      && log.tests.every(t => t.status === "pass" && managed.has(t.name))
      && !evaluateRun({ ...run, expectedRunId: run.runId }, log).length
      && !manifestFindings(ff, log).length) {
      logs.push(events);
      for (const t of log.tests) results.set(t.name, [t.status]);
    }
  }
}
if (!logs.length) console.error("No valid current E1 run. Run harness:verify first.");
if (existsSync("test-results/events-node.jsonl")) {
  logs.push("events-node.jsonl (L3 only)");
  for (const t of parseRunLog(readFileSync("test-results/events-node.jsonl", "utf8")).tests) {
    if (!managed.has(t.name)) results.set(t.name, [...(results.get(t.name) ?? []), t.status]);
  }
}

const trace = buildTrace({
  rules: spec.rules,
  obligations: spec.obligations,
  cases: ff.manifests.flatMap(({ manifest }) => manifest.cases.map((c) => ({ ...c, level: manifest.level }))),
  results,
});

const lines = [`# Trace ${feature} (${new Date().toISOString().slice(0, 10)})`, "",
  `Logs: ${logs.join(", ") || "none"}. Spec status: ${spec.status}. Coverage of obligations, not completeness: see interactions and gaps in specs/${feature}/spec.yaml.`, "",
  "| Rule | Obligation | Level | Case | Status |", "| --- | --- | --- | --- | --- |"];
for (const r of trace.rows) {
  if (!r.cases.length) lines.push(`| ${r.rule} | ${r.obligation ?? "—"} | — | **no case** | open |`);
  for (const c of r.cases) lines.push(`| ${r.rule} | ${r.obligation ?? "(none)"} | ${c.level} | ${c.id.replaceAll("|", "\\|")} | ${c.status} |`);
}
lines.push("", "## Developer tests (L3, by rule prefix; never close an obligation)", "");
for (const [rule, tests] of trace.developer) {
  lines.push(`- ${rule}: ${tests.length ? tests.map((t) => `${t.name} (${t.status})`).join("; ") : "none"}`);
}
for (const g of spec.gaps) lines.push(`- gap ${g.id}: ${g.text}`);
const closed = trace.rows.filter((r) => r.obligation && r.closed).length;
const total = spec.rules.reduce((n, r) => n + r.obligations.length, 0);
lines.push("", `Obligations closed: ${closed}/${total}${trace.open.length ? ` — open: ${trace.open.join(", ")}` : ""}`);

mkdirSync("test-results", { recursive: true });
writeFileSync(`test-results/trace-${feature}.md`, lines.join("\n") + "\n");
console.log(lines.join("\n"));
process.exit(trace.open.length ? 1 : 0);
