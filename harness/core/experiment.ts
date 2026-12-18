// Phase 3 metric calculator (WEIGHT prereg "Метрики"). Pure: no I/O, no project knowledge.
// Input: the frozen corpus (variant list + evaluation target), per-suite evaluation reports (holdout
// tools/evaluate-suite.ts) for A, L1 and each replicate's B_i / C_i, each generation run's identity and validity
// (harness:isolated evidence) and each replicate's extra cost.
// It computes what the prereg fixes and nothing else; Go / Revise / Stop stays the owner's decision.
//
// Operationalization (recorded in the prereg before the first B/C run):
// - Input is checked first (validateInput). Any input error leaves every criterion UNVERIFIED: the corpus must be
//   complete and identical in every report (same ids exactly once, same kind / sample / exclusion, same target),
//   outcomes must fit the variant kind, replicate ids unique and within 1..3, the order per replicate as the prereg
//   fixes it (B→C, C→B, B→C), and every generation run id and report name distinct. Identical suites from separate
//   generations are a legitimate outcome: a shared suite digest is only noted (inputNotes), never an error.
// - detected(S, sample) = defects of that sample with outcome DETECTED in suite S, excluded defects left out.
// - A defect counts as additional over a baseline only if every baseline suite has a determinate NOT_DETECTED for it.
//   If a baseline is INVALID on it, the detection is listed as undetermined and not counted.
// - The baseline A is valid iff its clean run is valid, the worktree was restored, and no variant is INVALID.
// - A B/C suite run is VALID iff its generation run is valid, its clean run is valid, the worktree was restored, and
//   no valid control (refactor / alternative) is INVALID (otherwise false positives cannot be ruled out).
//   INVALID on a defect is neither a detection nor a zero: it is listed and only lowers that suite's count.
// - FALSE_POSITIVE on a valid control is a candidate; the prereg counts CONFIRMED false positives, so any
//   candidate leaves the criterion PENDING_TRIAGE until the owner confirms or rejects it.
// - H2 pairs B_i and C_i on the defects that are determinate in A, B_i and C_i alike.
// - Samples are never summed. Primary sample: "hidden". Secondary: additional over A ∪ L1, per sample.

export type Outcome = "DETECTED" | "NOT_DETECTED" | "VALID" | "FALSE_POSITIVE" | "INVALID";
export type Kind = "defect" | "refactor" | "alternative";
export interface CorpusVariant { id: string; kind: Kind; sample?: string; excluded?: string }
/** The frozen corpus every report must cover exactly, and the commit every suite was evaluated on. */
export interface Corpus { target: string; variants: CorpusVariant[] }
export interface VariantResult { id: string; kind: Kind | string; sample?: string; excluded?: string; outcome: Outcome | string }
export interface SuiteReport { suite: string; worktreeHead: string; suiteDigest: string; restoreClean: boolean; clean: { valid: boolean }; results: VariantResult[] }
export interface GroupRun { runId: string; report: SuiteReport | null; generationValid: boolean }
export interface Replicate { id: number; order: "BC" | "CB"; B: GroupRun; C: GroupRun; extraCostEur: number | "UNKNOWN" }
export interface ExperimentInput { corpus: Corpus; A: SuiteReport; L1: SuiteReport; replicates: Replicate[]; primarySample: string; secondarySamples: string[] }

export const PREREG_THRESHOLDS = { minAdditional: 2, minReplicates: 2, replicates: 3, maxFalsePositives: 0, costCapEur: 0 } as const;
/** Group order per replicate, as fixed in the prereg (replicate 1, 2, 3). */
export const PREREG_ORDER: readonly ("BC" | "CB")[] = ["BC", "CB", "BC"];

const OUTCOMES: Record<Kind, string[]> = {
  defect: ["DETECTED", "NOT_DETECTED", "INVALID"],
  refactor: ["VALID", "FALSE_POSITIVE", "INVALID"],
  alternative: ["VALID", "FALSE_POSITIVE", "INVALID"],
};

/** Everything that makes the input unusable for the prereg calculation; empty if the input is well-formed. */
export function validateInput(input: ExperimentInput): string[] { return checkInput(input).errors; }
/** Informational findings that do not invalidate the input (e.g. two generations produced the same suite). */
export function inputNotes(input: ExperimentInput): string[] { return checkInput(input).notes; }

function checkInput(input: ExperimentInput): { errors: string[]; notes: string[] } {
  const errors: string[] = [], notes: string[] = [];
  const { corpus } = input;
  const byId = new Map<string, CorpusVariant>();
  for (const v of corpus.variants) {
    if (byId.has(v.id)) errors.push(`corpus: duplicate id ${v.id}`);
    if (!(v.kind in OUTCOMES)) errors.push(`corpus: ${v.id} has unknown kind ${v.kind}`);
    byId.set(v.id, v);
  }
  if (!corpus.target) errors.push("corpus: no evaluation target");
  const counted = (s: string) => corpus.variants.filter((v) => v.kind === "defect" && v.sample === s && !v.excluded).length;
  for (const s of new Set([input.primarySample, ...input.secondarySamples])) if (!counted(s)) errors.push(`corpus: sample ${s} has no counted defects`);
  if (!corpus.variants.some((v) => v.kind !== "defect" && !v.excluded)) errors.push("corpus: no valid controls");

  const checkReport = (name: string, r: SuiteReport) => {
    if (r.worktreeHead !== corpus.target) errors.push(`${name}: evaluated on ${r.worktreeHead || "unknown target"}, corpus target is ${corpus.target}`);
    if (!r.suiteDigest) errors.push(`${name}: no suite digest`);
    const seen = new Map<string, number>();
    for (const v of r.results) {
      seen.set(v.id, (seen.get(v.id) ?? 0) + 1);
      const c = byId.get(v.id);
      if (!c) { errors.push(`${name}: ${v.id} is not in the corpus`); continue; }
      if (v.kind !== c.kind || (v.sample ?? "") !== (c.sample ?? "") || (v.excluded ?? "") !== (c.excluded ?? ""))
        errors.push(`${name}: ${v.id} differs from the corpus (kind / sample / exclusion)`);
      if (!(OUTCOMES[c.kind] ?? []).includes(v.outcome)) errors.push(`${name}: ${v.id} has outcome ${v.outcome}, not allowed for ${c.kind}`);
    }
    for (const [id, n] of seen) if (n > 1) errors.push(`${name}: ${id} reported ${n} times`);
    const missing = [...byId.keys()].filter((id) => !seen.has(id));
    if (missing.length) errors.push(`${name}: corpus variant(s) missing: ${missing.join(", ")}`);
  };

  const names = new Map<string, string>(), digests = new Map<string, string>(), runIds = new Map<string, string>();
  const unique = (m: Map<string, string>, what: string, key: string, owner: string, sink = errors) => {
    if (!key) return;
    const prev = m.get(key);
    if (prev) sink.push(`${owner}: same ${what} as ${prev}`); else m.set(key, owner);
  };
  const expectName = (owner: string, r: SuiteReport) => {
    if (r.suite !== owner) errors.push(`${owner}: report is named ${r.suite}`);
    unique(names, "report name", r.suite, owner);
    unique(digests, "suite digest", r.suiteDigest, owner, notes);
    checkReport(owner, r);
  };
  expectName("A", input.A);
  expectName("L1", input.L1);

  const repIds = new Map<number, number>();
  for (const r of input.replicates) repIds.set(r.id, (repIds.get(r.id) ?? 0) + 1);
  for (const [id, n] of repIds) if (n > 1) errors.push(`replicate id ${id} used ${n} times`);
  for (const r of input.replicates) {
    if (!Number.isInteger(r.id) || r.id < 1 || r.id > PREREG_ORDER.length) { errors.push(`replicate id ${r.id} outside 1..${PREREG_ORDER.length}`); continue; }
    if (r.order !== PREREG_ORDER[r.id - 1]) errors.push(`replicate ${r.id}: order ${r.order}, prereg fixes ${PREREG_ORDER[r.id - 1]}`);
    for (const g of ["B", "C"] as const) {
      const run = r[g], owner = `${g}${r.id}`;
      if (!run.runId) errors.push(`${owner}: no generation run id`);
      unique(runIds, "generation run", run.runId, owner);
      if (run.report) expectName(owner, run.report);
    }
  }
  return { errors: [...new Set(errors)], notes };
}

export function detected(r: SuiteReport | null, sample: string): Set<string> {
  if (!r) return new Set();
  return new Set(r.results.filter((v) => v.kind === "defect" && v.sample === sample && !v.excluded && v.outcome === "DETECTED").map((v) => v.id));
}
const outcomeOf = (r: SuiteReport | null, id: string) => r?.results.find((v) => v.id === id)?.outcome;
const union = (...s: Set<string>[]) => new Set(s.flatMap((x) => [...x]));

/** Detections of `x` that are additional over every baseline, and those a baseline INVALID leaves undetermined. */
function overBaselines(x: Set<string>, baselines: SuiteReport[]): { additional: string[]; undetermined: string[] } {
  const additional: string[] = [], undetermined: string[] = [];
  for (const id of [...x].sort()) {
    const o = baselines.map((b) => outcomeOf(b, id));
    if (o.includes("DETECTED")) continue;
    if (o.every((v) => v === "NOT_DETECTED")) additional.push(id); else undetermined.push(id);
  }
  return { additional, undetermined };
}

export interface SuiteStatus { valid: boolean; reasons: string[]; falsePositives: string[]; invalidDefects: string[] }
export function suiteStatus(run: GroupRun): SuiteStatus {
  const reasons: string[] = [];
  if (!run.generationValid) reasons.push("generation run INVALID");
  if (!run.report) { reasons.push("no evaluation report"); return { valid: false, reasons, falsePositives: [], invalidDefects: [] }; }
  return reportStatus(run.report, reasons);
}
function reportStatus(r: SuiteReport, reasons: string[] = []): SuiteStatus {
  if (r.clean?.valid !== true) reasons.push("clean run INVALID");
  if (r.restoreClean !== true) reasons.push("worktree not restored");
  const controls = r.results.filter((v) => v.kind !== "defect");
  if (!controls.length) reasons.push("no valid controls evaluated");
  const invalidControls = controls.filter((v) => v.outcome === "INVALID").map((v) => v.id);
  if (invalidControls.length) reasons.push(`valid control(s) INVALID: ${invalidControls.join(", ")}`);
  return { valid: reasons.length === 0, reasons,
    falsePositives: controls.filter((v) => v.outcome === "FALSE_POSITIVE").map((v) => v.id).sort(),
    invalidDefects: r.results.filter((v) => v.kind === "defect" && v.outcome === "INVALID").map((v) => v.id).sort() };
}
/** Baseline validity: a valid suite run with no INVALID variant at all. */
export function baselineStatus(r: SuiteReport): SuiteStatus {
  const s = reportStatus(r);
  if (s.invalidDefects.length) { s.reasons.push(`defect(s) INVALID: ${s.invalidDefects.join(", ")}`); s.valid = false; }
  return s;
}

export interface GroupResult {
  status: SuiteStatus;
  /** per sample: detected ids, additional over A / over A ∪ L1, and detections a baseline INVALID leaves undetermined */
  samples: Record<string, { detected: string[]; additionalOverA: string[]; undeterminedOverA: string[]; additionalOverAL1: string[]; undeterminedOverAL1: string[] }>;
  costPerAdditional: number | "UNDEFINED" | "UNKNOWN";
}

const samplesOf = (input: ExperimentInput) => [input.primarySample, ...input.secondarySamples.filter((x) => x !== input.primarySample)];

function group(input: ExperimentInput, run: GroupRun, cost: number | "UNKNOWN"): GroupResult {
  const samples: GroupResult["samples"] = {};
  for (const s of samplesOf(input)) {
    const x = detected(run.report, s);
    const a = overBaselines(x, [input.A]), al1 = overBaselines(x, [input.A, input.L1]);
    samples[s] = { detected: [...x].sort(), additionalOverA: a.additional, undeterminedOverA: a.undetermined, additionalOverAL1: al1.additional, undeterminedOverAL1: al1.undetermined };
  }
  const add = samples[input.primarySample]!.additionalOverA.length;
  return { status: suiteStatus(run), samples, costPerAdditional: cost === "UNKNOWN" ? "UNKNOWN" : add === 0 ? "UNDEFINED" : cost / add };
}

export type Criterion = "MET" | "NOT_MET" | "PENDING_TRIAGE" | "UNVERIFIED";
export interface ExperimentResult {
  inputErrors: string[];
  inputNotes: string[];
  baseline: { A: SuiteStatus; L1: SuiteStatus; samples: Record<string, { A: string[]; L1: string[]; AL1: string[] }> };
  replicates: { id: number; order: string; B: GroupResult; C: GroupResult; D: Record<string, string[]>; h2Difference: number | null; extraCostEur: number | "UNKNOWN" }[];
  h1: { criterion: Criterion; reasons: string[]; replicatesMeetingAdditional: number };
  h2: { direction: "C_BETTER" | "NOT_C_BETTER" | "UNVERIFIED"; replicatesCBetter: number };
  secondary: { verified: boolean; reasons: string[] };
}

/** The prereg's pilot criterion for H1 on A + C, and the directional H2 (C vs B), from frozen per-run data. */
export function computeExperiment(input: ExperimentInput): ExperimentResult {
  const T = PREREG_THRESHOLDS;
  const inputErrors = validateInput(input);
  const p = input.primarySample;
  const baseline: ExperimentResult["baseline"] = { A: baselineStatus(input.A), L1: baselineStatus(input.L1), samples: {} };
  for (const s of samplesOf(input)) {
    const a = detected(input.A, s), l1 = detected(input.L1, s);
    baseline.samples[s] = { A: [...a].sort(), L1: [...l1].sort(), AL1: [...union(a, l1)].sort() };
  }
  const replicates = input.replicates.map((r) => {
    const B = group(input, r.B, r.extraCostEur), C = group(input, r.C, r.extraCostEur);
    const D: Record<string, string[]> = {};
    for (const s of samplesOf(input)) D[s] = [...union(detected(input.A, s), detected(r.B.report, s), detected(r.C.report, s))].sort();
    const paired = (g: GroupResult) => g.samples[p]!.additionalOverA.filter((id) => outcomeOf(r.B.report, id) !== "INVALID" && outcomeOf(r.C.report, id) !== "INVALID").length;
    const h2Difference = B.status.valid && C.status.valid ? paired(C) - paired(B) : null;
    return { id: r.id, order: r.order, B, C, D, h2Difference, extraCostEur: r.extraCostEur };
  });

  const reasons: string[] = [];
  let criterion: Criterion = "MET";
  const worse = (c: Criterion) => { const rank = { MET: 0, PENDING_TRIAGE: 1, UNVERIFIED: 2, NOT_MET: 3 }; if (rank[c] > rank[criterion]) criterion = c; };
  if (inputErrors.length) { reasons.push(`input invalid: ${inputErrors.join("; ")}`); worse("UNVERIFIED"); }
  if (!baseline.A.valid) { reasons.push(`baseline A INVALID: ${baseline.A.reasons.join("; ")}`); worse("UNVERIFIED"); }
  if (replicates.length !== T.replicates) { reasons.push(`${replicates.length} replicates, prereg requires ${T.replicates}`); worse("UNVERIFIED"); }
  const invalid = replicates.filter((r) => !r.B.status.valid || !r.C.status.valid);
  if (invalid.length) { reasons.push(`not all mandatory runs valid: replicate(s) ${invalid.map((r) => r.id).join(", ")}`); worse("NOT_MET"); }
  const fp = replicates.flatMap((r) => r.C.status.falsePositives.map((id) => `C${r.id}:${id}`));
  if (fp.length > T.maxFalsePositives) { reasons.push(`candidate false positives of C on valid controls (triage needed): ${fp.join(", ")}`); worse("PENDING_TRIAGE"); }
  const meeting = replicates.filter((r) => r.C.status.valid && r.C.samples[p]!.additionalOverA.length >= T.minAdditional).length;
  if (meeting < T.minReplicates) { reasons.push(`A+C has >= ${T.minAdditional} additional ${p} defects in ${meeting} of ${replicates.length} replicates (needs ${T.minReplicates})`); worse("NOT_MET"); }
  const costs = replicates.map((r) => r.extraCostEur);
  if (costs.some((c) => c === "UNKNOWN")) { reasons.push("extra cost UNKNOWN for some replicate"); worse("UNVERIFIED"); }
  else if (costs.some((c) => (c as number) > T.costCapEur)) { reasons.push(`extra cost above the cap (€${T.costCapEur})`); worse("NOT_MET"); }

  // A malformed input or an unusable baseline admits no verdict at all, not even NOT_MET.
  if (inputErrors.length || !baseline.A.valid) criterion = "UNVERIFIED";

  const pairedReps = replicates.filter((r) => r.h2Difference !== null);
  const cBetter = pairedReps.filter((r) => (r.h2Difference as number) > 0).length;
  const h2Unverified = inputErrors.length > 0 || !baseline.A.valid || pairedReps.length < T.replicates;
  const h2 = { direction: (h2Unverified ? "UNVERIFIED" : cBetter >= T.minReplicates ? "C_BETTER" : "NOT_C_BETTER") as ExperimentResult["h2"]["direction"], replicatesCBetter: cBetter };
  const secReasons = [...(inputErrors.length ? ["input invalid"] : []), ...(baseline.A.valid ? [] : ["baseline A INVALID"]), ...(baseline.L1.valid ? [] : [`baseline L1 INVALID: ${baseline.L1.reasons.join("; ")}`])];
  return { inputErrors, inputNotes: inputNotes(input), baseline, replicates, h1: { criterion, reasons, replicatesMeetingAdditional: meeting }, h2, secondary: { verified: secReasons.length === 0, reasons: secReasons } };
}
