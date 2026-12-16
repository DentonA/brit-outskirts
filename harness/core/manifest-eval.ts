// Manifest evaluation (core, technology-neutral). Checks that the tests that were supposed to run did
// run, exactly once, with the expected outcome — independent of what the runner says about itself.
import { z } from "zod";

export const manifestSchema = z.strictObject({
  schema: z.literal(1),
  feature: z.string(),
  level: z.enum(["L1", "L2", "L4", "control"]),
  /** Files whose test names must all be listed (no unexpected cases there). Repo-relative globs. */
  files: z.array(z.string()).min(1),
  cases: z.array(z.strictObject({
    id: z.string().min(3),                 // full test name
    rule: z.string().regex(/^[A-Z]+-\d+$/),
    obligation: z.string().regex(/^OBL-[A-Z]+-\d+$/).optional(),
    expect: z.enum(["pass", "fail"]).default("pass"),
  })).min(1),
});
export type Manifest = z.infer<typeof manifestSchema>;

/** failureKind: "assertion" = semantic failure of the test's own check; "error" = crash, import, hook or timeout. */
export interface RunRecord { name: string; file: string | null; status: "pass" | "fail" | "skip" | "todo" | "cancelled"; failureKind?: "assertion" | "error" }
export interface RunLog { started: boolean; ended: boolean; runId: string | null; malformed: number; tests: RunRecord[] }

export interface Finding { code: "NO_RESULTS" | "INCOMPLETE_RUN" | "RUNNER_EXIT" | "INTERRUPTED" | "STALE_RESULTS" | "MALFORMED_LOG" | "WRONG_FILE" | "MISSING" | "DUPLICATE" | "UNEXPECTED_STATUS" | "SKIPPED" | "UNEXPECTED_CASE" | "DUPLICATE_ID"; case?: string; detail: string }

export function parseRunLog(jsonl: string | null): RunLog {
  const log: RunLog = { started: false, ended: false, runId: null, malformed: 0, tests: [] };
  if (!jsonl) return log;
  for (const line of jsonl.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let e: { type: string; name?: string; file?: string | null; status?: RunRecord["status"]; runId?: string | null; counts?: Record<string, number>; failureKind?: RunRecord["failureKind"] };
    try { e = JSON.parse(line); } catch { log.malformed++; continue; }
    if (!e || log.ended || (!log.started && e.type !== "run:start")) { log.malformed++; continue; }
    if (e.type === "run:start" && !log.started) {
      log.started = true;
      log.runId = e.runId ?? null;
    } else if (e.type === "run:end") {
      log.ended = true;
      if (e.counts !== undefined) {
        const observed = new Map<string, number>();
        for (const t of log.tests) observed.set(t.status, (observed.get(t.status) ?? 0) + 1);
        if (!e.counts || typeof e.counts !== "object" || Array.isArray(e.counts)
          || Object.entries(e.counts).some(([k, n]) => n !== (observed.get(k) ?? 0))
          || [...observed.keys()].some(k => !(k in e.counts!))) log.malformed++;
      }
    } else if (e.type === "test" && typeof e.name === "string" && (e.file == null || typeof e.file === "string")
      && e.status && ["pass", "fail", "skip", "todo", "cancelled"].includes(e.status)) {
      log.tests.push({ name: e.name, file: e.file ?? null, status: e.status, ...(e.failureKind ? { failureKind: e.failureKind } : {}) });
    } else log.malformed++;
  }
  return log;
}

/** How the runner process ended and which run the harness started (a fresh id per run). */
export interface RunContext { expectedRunId: string; exitCode: number | null; signal: string | null }

/** Rejects results that do not belong to this run or come from a runner that did not finish cleanly. */
export function evaluateRun(ctx: RunContext, log: RunLog): Finding[] {
  const findings: Finding[] = [];
  if (ctx.signal) findings.push({ code: "INTERRUPTED", detail: `runner killed by ${ctx.signal}` });
  if (ctx.exitCode !== 0) findings.push({ code: "RUNNER_EXIT", detail: `runner exit code ${ctx.exitCode ?? "none"}` });
  if (log.started && log.runId !== ctx.expectedRunId) findings.push({ code: "STALE_RESULTS", detail: `results belong to run ${log.runId ?? "unknown"}, expected ${ctx.expectedRunId}` });
  if (log.malformed) findings.push({ code: "MALFORMED_LOG", detail: `${log.malformed} invalid events` });
  return findings;
}

/**
 * @param inScope tells whether a result file belongs to the manifest's `files` (glob matching is the caller's).
 */
export function evaluateManifest(m: Manifest, log: RunLog, inScope: (file: string | null) => boolean): Finding[] {
  const findings: Finding[] = [];
  if (!log.started || !log.tests.length) return [{ code: "NO_RESULTS", detail: "no test results recorded" }];
  if (!log.ended) findings.push({ code: "INCOMPLETE_RUN", detail: "run did not reach its end marker" });

  const ids = new Set<string>();
  for (const c of m.cases) {
    if (ids.has(c.id)) findings.push({ code: "DUPLICATE_ID", case: c.id, detail: "case listed twice in manifest" });
    ids.add(c.id);
  }
  const byName = new Map<string, RunRecord[]>();
  for (const t of log.tests) byName.set(t.name, [...(byName.get(t.name) ?? []), t]);

  for (const c of m.cases) {
    const runs = byName.get(c.id) ?? [];
    if (!runs.length) { findings.push({ code: "MISSING", case: c.id, detail: "expected case did not run" }); continue; }
    if (runs.length > 1) findings.push({ code: "DUPLICATE", case: c.id, detail: `ran ${runs.length} times` });
    for (const r of runs) {
      if (!inScope(r.file)) findings.push({ code: "WRONG_FILE", case: c.id, detail: `ran from ${r.file ?? "unknown file"}, outside the manifest files` });
      if (r.status === "skip" || r.status === "todo") findings.push({ code: "SKIPPED", case: c.id, detail: r.status });
      else if (r.status !== c.expect) findings.push({ code: "UNEXPECTED_STATUS", case: c.id, detail: `expected ${c.expect}, got ${r.status}` });
    }
  }
  for (const t of log.tests) {
    if (inScope(t.file) && !ids.has(t.name)) findings.push({ code: "UNEXPECTED_CASE", case: t.name, detail: "test in a manifest file but not in the manifest" });
  }
  return findings;
}
