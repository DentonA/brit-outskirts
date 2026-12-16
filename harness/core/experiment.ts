// Phase 3 metric calculator (WEIGHT prereg "Метрики"). Pure: no I/O, no project knowledge.
// Input: per-suite evaluation reports (holdout tools/evaluate-suite.ts) for A, L1 and each replicate's B_i / C_i,
// plus each generation run's validity (harness:isolated evidence) and its extra cost.
// It computes what the prereg fixes and nothing else; Go / Revise / Stop stays the owner's decision.
//
// Operationalization (recorded in the prereg before the first B/C run):
// - detected(S, sample) = defects of that sample with outcome DETECTED in suite S, excluded defects left out;
//   INVALID / NOT_DETECTED are not detections. Unions are set unions of detected ids.
// - a suite run is VALID iff its generation run is valid, its clean run is valid, and no valid control
//   (refactor / alternative) is INVALID (otherwise false positives cannot be ruled out).
// - FALSE_POSITIVE on a valid control is a candidate; the prereg counts CONFIRMED false positives, so any
//   candidate leaves the criterion PENDING_TRIAGE until the owner confirms or rejects it.
// - Samples are never summed. Primary sample: "hidden". Secondary: additional over A ∪ L1, per sample.

export type Outcome = "DETECTED" | "NOT_DETECTED" | "VALID" | "FALSE_POSITIVE" | "INVALID";
export interface VariantResult { id: string; kind: "defect" | "refactor" | "alternative"; sample?: string; excluded?: string; outcome: Outcome | string }
export interface SuiteReport { suite: string; clean: { valid: boolean }; results: VariantResult[] }
export interface GroupRun { report: SuiteReport | null; generationValid: boolean }
export interface Replicate { id: number; order: "BC" | "CB"; B: GroupRun; C: GroupRun; extraCostEur: number | "UNKNOWN" }
export interface ExperimentInput { A: SuiteReport; L1: SuiteReport; replicates: Replicate[]; primarySample: string; secondarySamples: string[] }

export const PREREG_THRESHOLDS = { minAdditional: 2, minReplicates: 2, replicates: 3, maxFalsePositives: 0, costCapEur: 0 } as const;

export function detected(r: SuiteReport | null, sample: string): Set<string> {
  if (!r) return new Set();
  return new Set(r.results.filter((v) => v.kind === "defect" && v.sample === sample && !v.excluded && v.outcome === "DETECTED").map((v) => v.id));
}
const union = (...s: Set<string>[]) => new Set(s.flatMap((x) => [...x]));
const minus = (a: Set<string>, b: Set<string>) => [...a].filter((x) => !b.has(x)).sort();

export interface SuiteStatus { valid: boolean; reasons: string[]; falsePositives: string[]; invalidDefects: string[] }
export function suiteStatus(run: GroupRun): SuiteStatus {
  const reasons: string[] = [];
  if (!run.generationValid) reasons.push("generation run INVALID");
  if (!run.report) { reasons.push("no evaluation report"); return { valid: false, reasons, falsePositives: [], invalidDefects: [] }; }
  if (!run.report.clean.valid) reasons.push("clean run INVALID");
  const controls = run.report.results.filter((v) => v.kind !== "defect");
  const invalidControls = controls.filter((v) => v.outcome === "INVALID").map((v) => v.id);
  if (invalidControls.length) reasons.push(`valid control(s) INVALID: ${invalidControls.join(", ")}`);
  return { valid: reasons.length === 0, reasons,
    falsePositives: controls.filter((v) => v.outcome === "FALSE_POSITIVE").map((v) => v.id).sort(),
    invalidDefects: run.report.results.filter((v) => v.kind === "defect" && v.outcome === "INVALID").map((v) => v.id).sort() };
}

export interface GroupResult {
  status: SuiteStatus;
  /** per sample: detected ids, additional over A, additional over A ∪ L1 */
  samples: Record<string, { detected: string[]; additionalOverA: string[]; additionalOverAL1: string[] }>;
  costPerAdditional: number | "UNDEFINED" | "UNKNOWN";
}

function group(input: ExperimentInput, run: GroupRun, cost: number | "UNKNOWN"): GroupResult {
  const samples: GroupResult["samples"] = {};
  for (const s of [input.primarySample, ...input.secondarySamples.filter((x) => x !== input.primarySample)]) {
    const a = detected(input.A, s), l1 = detected(input.L1, s), x = detected(run.report, s);
    samples[s] = { detected: [...x].sort(), additionalOverA: minus(union(a, x), a), additionalOverAL1: minus(union(a, l1, x), union(a, l1)) };
  }
  const add = samples[input.primarySample]!.additionalOverA.length;
  return { status: suiteStatus(run), samples, costPerAdditional: cost === "UNKNOWN" ? "UNKNOWN" : add === 0 ? "UNDEFINED" : cost / add };
}

export type Criterion = "MET" | "NOT_MET" | "PENDING_TRIAGE" | "UNVERIFIED";
export interface ExperimentResult {
  baseline: Record<string, { A: string[]; L1: string[]; AL1: string[] }>;
  replicates: { id: number; order: string; B: GroupResult; C: GroupResult; D: Record<string, string[]>; h2Difference: number | null; extraCostEur: number | "UNKNOWN" }[];
  h1: { criterion: Criterion; reasons: string[]; replicatesMeetingAdditional: number };
  h2: { direction: "C_BETTER" | "NOT_C_BETTER" | "UNVERIFIED"; replicatesCBetter: number };
}

/** The prereg's pilot criterion for H1 on A + C, and the directional H2 (C vs B), from frozen per-run data. */
export function computeExperiment(input: ExperimentInput): ExperimentResult {
  const T = PREREG_THRESHOLDS;
  const baseline: ExperimentResult["baseline"] = {};
  for (const s of [input.primarySample, ...input.secondarySamples.filter((x) => x !== input.primarySample)]) {
    const a = detected(input.A, s), l1 = detected(input.L1, s);
    baseline[s] = { A: [...a].sort(), L1: [...l1].sort(), AL1: [...union(a, l1)].sort() };
  }
  const replicates = input.replicates.map((r) => {
    const B = group(input, r.B, r.extraCostEur), C = group(input, r.C, r.extraCostEur);
    const D: Record<string, string[]> = {};
    for (const s of Object.keys(baseline)) D[s] = [...union(detected(input.A, s), detected(r.B.report, s), detected(r.C.report, s))].sort();
    const p = input.primarySample;
    const h2Difference = B.status.valid && C.status.valid ? C.samples[p]!.additionalOverA.length - B.samples[p]!.additionalOverA.length : null;
    return { id: r.id, order: r.order, B, C, D, h2Difference, extraCostEur: r.extraCostEur };
  });

  const reasons: string[] = [];
  let criterion: Criterion = "MET";
  const worse = (c: Criterion) => { const rank = { MET: 0, PENDING_TRIAGE: 1, UNVERIFIED: 2, NOT_MET: 3 }; if (rank[c] > rank[criterion]) criterion = c; };
  if (input.A.clean.valid !== true) { reasons.push("A clean run INVALID"); worse("UNVERIFIED"); }
  if (replicates.length !== T.replicates) { reasons.push(`${replicates.length} replicates, prereg requires ${T.replicates}`); worse("UNVERIFIED"); }
  const invalid = replicates.filter((r) => !r.B.status.valid || !r.C.status.valid);
  if (invalid.length) { reasons.push(`not all mandatory runs valid: replicate(s) ${invalid.map((r) => r.id).join(", ")}`); worse("NOT_MET"); }
  const fp = replicates.flatMap((r) => r.C.status.falsePositives.map((id) => `C${r.id}:${id}`));
  if (fp.length > T.maxFalsePositives) { reasons.push(`candidate false positives of C on valid controls (triage needed): ${fp.join(", ")}`); worse("PENDING_TRIAGE"); }
  const meeting = replicates.filter((r) => r.C.status.valid && r.C.samples[input.primarySample]!.additionalOverA.length >= T.minAdditional).length;
  if (meeting < T.minReplicates) { reasons.push(`A+C has >= ${T.minAdditional} additional ${input.primarySample} defects in ${meeting} of ${replicates.length} replicates (needs ${T.minReplicates})`); worse("NOT_MET"); }
  const costs = replicates.map((r) => r.extraCostEur);
  if (costs.some((c) => c === "UNKNOWN")) { reasons.push("extra cost UNKNOWN for some replicate"); worse("UNVERIFIED"); }
  else if (costs.some((c) => (c as number) > T.costCapEur)) { reasons.push(`extra cost above the cap (€${T.costCapEur})`); worse("NOT_MET"); }

  const paired = replicates.filter((r) => r.h2Difference !== null);
  const cBetter = paired.filter((r) => (r.h2Difference as number) > 0).length;
  const h2 = { direction: (paired.length < T.replicates ? "UNVERIFIED" : cBetter >= T.minReplicates ? "C_BETTER" : "NOT_C_BETTER") as ExperimentResult["h2"]["direction"], replicatesCBetter: cBetter };
  return { baseline, replicates, h1: { criterion, reasons, replicatesMeetingAdditional: meeting }, h2 };
}
