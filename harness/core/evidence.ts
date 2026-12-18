// Evidence Record (core, prototype for Phase 2). Local records are E1: a runner produced them on the
// owner's machine. They are bound to content digests so a stale record is detectable (EVID-01), but
// nothing here makes them tamper-resistant; E2+ needs the trusted evaluator of Phase 4.
import { z } from "zod";

export const evidenceRecord = z.strictObject({
  schema: z.literal(1),
  feature: z.string(),
  level: z.literal("E1"),
  limitations: z.array(z.string()).min(1),
  producedAt: z.string(),
  target: z.strictObject({
    headSha: z.string().nullable(),        // informational; a dirty tree makes it meaningless
    dirty: z.boolean(),
    specDigest: z.string(),
    contractDigest: z.string(),
    testBundleDigest: z.string(),
    sutDigest: z.string(),
  }),
  run: z.strictObject({
    runId: z.string(), exitCode: z.number().nullable(), signal: z.string().nullable(),
    eventsDigest: z.string(), counts: z.record(z.string(), z.number()),
  }),
  verdict: z.enum(["PASS", "FAIL"]),
  findings: z.array(z.strictObject({ code: z.string(), case: z.string().optional(), detail: z.string() })),
});
export type EvidenceRecord = z.infer<typeof evidenceRecord>;

export type EvidenceProblem = "MISSING" | "MALFORMED" | "STALE" | "NOT_PASS" | "RUNNER_EXIT";

/** Accepts a record only if it parses, passed, and every digest still matches the current content. */
export function checkEvidence(raw: unknown, current: EvidenceRecord["target"] & { feature?: string }): { ok: boolean; problems: { code: EvidenceProblem; detail: string }[] } {
  if (raw === undefined || raw === null) return { ok: false, problems: [{ code: "MISSING", detail: "no evidence record" }] };
  const parsed = evidenceRecord.safeParse(raw);
  if (!parsed.success) return { ok: false, problems: [{ code: "MALFORMED", detail: parsed.error.issues.map((i) => i.path.join(".") + ": " + i.message).join("; ") }] };
  const problems: { code: EvidenceProblem; detail: string }[] = [];
  for (const key of ["specDigest", "contractDigest", "testBundleDigest", "sutDigest"] as const) {
    if (parsed.data.target[key] !== current[key]) problems.push({ code: "STALE", detail: `${key} changed since the run` });
  }
  if (parsed.data.verdict !== "PASS") problems.push({ code: "NOT_PASS", detail: `verdict ${parsed.data.verdict}` });
  const { feature, run, verdict, findings } = parsed.data;
  if (current.feature !== undefined && feature !== current.feature) problems.push({ code: "STALE", detail: "wrong feature" });
  if (verdict === "PASS" && (findings.length || !run.runId || !run.eventsDigest || run.eventsDigest === "none"
    || !Number.isSafeInteger(run.counts.pass) || !(run.counts.pass > 0)
    || Object.entries(run.counts).some(([status, count]) => status !== "pass" && count !== 0))) {
    problems.push({ code: "MALFORMED", detail: "inconsistent PASS record" });
  }
  // A PASS verdict next to a failed or killed runner is contradictory: never accept it.
  if (parsed.data.run.exitCode !== 0 || parsed.data.run.signal) problems.push({ code: "RUNNER_EXIT", detail: `exit ${parsed.data.run.exitCode}, signal ${parsed.data.run.signal}` });
  return { ok: problems.length === 0, problems };
}
