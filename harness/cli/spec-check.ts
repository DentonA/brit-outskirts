// npm run spec:check [-- <FEATURE> ...]  — Specification Validation (structure and consistency, not meaning).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { spec as specSchema, type Spec } from "../../specs/schema.ts";

export function prdRows(markdown: string): Map<string, string> {
  const rows = new Map<string, string>();
  for (const line of markdown.split(/\r?\n/).filter((l) => l.startsWith("| ")).slice(2)) {
    const [, id, layer] = line.split("|").map((c) => c.trim());
    if (id) rows.set(id, layer ?? "");
  }
  return rows;
}

export function checkSpec(s: Spec, prd: Map<string, string>, contractExists: (name: string) => boolean): string[] {
  const errors: string[] = [];
  const dup = (ids: string[], what: string) => {
    const seen = new Set<string>();
    for (const id of ids) { if (seen.has(id)) errors.push(`duplicate ${what} ${id}`); seen.add(id); }
  };
  dup(s.rules.map((r) => r.id), "rule");
  dup(s.obligations.map((o) => o.id), "obligation");
  dup(s.tables.map((t) => t.id), "table");
  dup(s.openQuestions.map((q) => q.id), "question");

  const rules = new Set(s.rules.map((r) => r.id));
  const obligations = new Map(s.obligations.map((o) => [o.id, o]));
  for (const r of s.rules) {
    if (!r.id.startsWith(s.feature + "-")) errors.push(`rule ${r.id} does not belong to feature ${s.feature}`);
    if (r.level === "Node" && !r.obligations.length) errors.push(`Node rule ${r.id} has no obligations`);
    for (const o of r.obligations) {
      if (!obligations.has(o)) errors.push(`rule ${r.id} references unknown obligation ${o}`);
      else if (obligations.get(o)!.rule !== r.id) errors.push(`obligation ${o} belongs to ${obligations.get(o)!.rule}, not ${r.id}`);
    }
    const layer = prd.get(r.id);
    if (layer === undefined) errors.push(`rule ${r.id} has no row in docs/prd.md`);
    else if (layer !== r.level) errors.push(`rule ${r.id} is ${r.level} in the spec but ${layer} in docs/prd.md`);
  }
  for (const o of s.obligations) {
    if (!rules.has(o.rule)) errors.push(`obligation ${o.id} references unknown rule ${o.rule}`);
    if (!s.rules.some((r) => r.obligations.includes(o.id))) errors.push(`obligation ${o.id} is not listed by its rule`);
  }
  for (const t of s.tables) {
    for (const o of t.obligations) if (!obligations.has(o)) errors.push(`table ${t.id} references unknown obligation ${o}`);
    t.rows.forEach((row, i) => { if (row.length !== t.columns.length) errors.push(`table ${t.id} row ${i + 1} has ${row.length} cells, expected ${t.columns.length}`); });
  }
  for (const op of s.interactions.operations) {
    for (const k of Object.keys(op.cells)) if (!s.interactions.tracked.includes(k)) errors.push(`interaction ${op.operation} uses untracked column ${k}`);
    for (const k of s.interactions.tracked) if (!op.cells[k]) errors.push(`interaction ${op.operation} has no cell for ${k}`);
  }
  if (!contractExists(s.contract)) errors.push(`contract contracts/${s.contract}.d.ts does not exist`);
  if (s.status === "approved") {
    const open = s.openQuestions.filter((q) => !q.answer);
    if (open.length) errors.push(`approved spec has open questions: ${open.map((q) => q.id).join(", ")}`);
    const unknown = s.interactions.operations.flatMap((op) => Object.entries(op.cells).filter(([, c]) => c.effect === "UNKNOWN").map(([k]) => op.operation + "×" + k));
    const gapText = s.gaps.map((g) => g.text).join("\n");
    for (const u of unknown) if (!gapText.includes(u)) errors.push(`approved spec leaves ${u} UNKNOWN without a recorded gap`);
  }
  return errors;
}

export function loadSpec(feature: string): Spec {
  return specSchema.parse(parse(readFileSync(join("specs", feature, "spec.yaml"), "utf8")));
}

if (process.argv[1]?.replaceAll("\\", "/").endsWith("harness/cli/spec-check.ts")) {
  const requested = process.argv.slice(2);
  const features = requested.length ? requested
    : existsSync("specs") ? readdirSync("specs", { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) : [];
  const prd = prdRows(readFileSync("docs/prd.md", "utf8"));
  let failed = false;
  for (const f of features) {
    let errors: string[];
    try { errors = checkSpec(loadSpec(f), prd, (c) => existsSync(join("contracts", c + ".d.ts"))); }
    catch (e) { errors = [(e as Error).message]; }
    console.log(`${f}: ${errors.length ? "FAIL" : "ok"}`);
    for (const e of errors) console.log("  - " + e);
    failed ||= errors.length > 0;
  }
  if (!features.length) console.log("No specs found.");
  process.exit(failed ? 1 : 0);
}
