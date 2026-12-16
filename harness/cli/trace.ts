// npm run harness:trace -- <FEATURE>
// Reads the spec, the L1/L2 manifests and every event log in test-results/ (events-*.jsonl, including
// L3 from `npm test`) and prints rule → obligation → tests → status. Writes test-results/trace-<F>.md.
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { parseRunLog } from "../core/manifest-eval.ts";
import { buildTrace, type Status } from "../core/trace.ts";
import { loadSpec } from "./spec-check.ts";
import { workingFiles } from "../profiles/git/changes.ts";
import { featureFiles } from "../profiles/typescript-node/target.ts";

const feature = process.argv[2];
if (!feature) { console.error("usage: harness:trace -- <FEATURE>"); process.exit(2); }
const spec = loadSpec(feature);
const ff = featureFiles(feature, workingFiles());

const results = new Map<string, Status[]>();
const logs = existsSync("test-results") ? readdirSync("test-results").filter((f) => /^events-.*\.jsonl$/.test(f)) : [];
// The feature run and the generic independent run overlap; take each test name from one log only.
const preferred = logs.sort((a, b) => (a === `events-${feature}.jsonl` ? -1 : b === `events-${feature}.jsonl` ? 1 : a.localeCompare(b)));
for (const log of preferred) {
  for (const t of parseRunLog(readFileSync(`test-results/${log}`, "utf8")).tests) {
    if (results.has(t.name) && log !== preferred[0]) continue;
    results.set(t.name, [...(results.get(t.name) ?? []), t.status]);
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
