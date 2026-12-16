// Synthetic self-test of the Phase 3 calculator (Revision 4, Phase 3 step 5): known sets, overlap, INVALID
// outcomes, zero denominator, candidate false positives, unknown cost, missing replicates, samples kept apart,
// and malformed input (EXP-09..13: counterexamples that once produced a false MET).
// Ids are synthetic (X = primary sample, Y = secondary sample, R = valid controls); they mean nothing.
import assert from "node:assert/strict";
import test from "node:test";
import { computeExperiment, detected, inputNotes, validateInput, type Corpus, type ExperimentInput, type GroupRun, type Replicate, type SuiteReport, type VariantResult } from "../core/experiment.ts";

const PRIMARY = "hidden", HARD = "hard", TARGET = "t0";
const X = (n: number) => `X${n}`, Y = (n: number) => `Y${n}`;
const ALL_X = [1, 2, 3, 4, 5, 6, 7, 8].map(X), ALL_Y = [1, 2, 3].map(Y);
const CORPUS: Corpus = { target: TARGET, variants: [
  ...ALL_X.map((id) => ({ id, kind: "defect" as const, sample: PRIMARY })),
  ...ALL_Y.map((id) => ({ id, kind: "defect" as const, sample: HARD })),
  { id: "R1", kind: "refactor" }, { id: "R2", kind: "alternative" },
] };

/** A suite report over the synthetic corpus: listed ids DETECTED, the rest NOT_DETECTED; overrides per id. */
function report(name: string, det: string[], over: Record<string, string> = {}, cleanValid = true): SuiteReport {
  const results: VariantResult[] = CORPUS.variants.map((v) => ({ ...v,
    outcome: over[v.id] ?? (v.kind === "defect" ? (det.includes(v.id) ? "DETECTED" : "NOT_DETECTED") : "VALID") }));
  return { suite: name, worktreeHead: TARGET, suiteDigest: `digest-${name}`, restoreClean: true, clean: { valid: cleanValid }, results };
}
const run = (r: SuiteReport | null, generationValid = true): GroupRun => ({ runId: "", report: r, generationValid });
/** A replicate as the real pipeline names it: reports B<id> / C<id>, distinct generation runs, prereg order. */
const rep = (id: number, B: GroupRun, C: GroupRun, extraCostEur: number | "UNKNOWN" = 0): Replicate => {
  const own = (g: "B" | "C", r: GroupRun): GroupRun => ({ ...r, runId: r.runId || `gen-${g}${id}`,
    report: r.report && { ...r.report, suite: `${g}${id}`, suiteDigest: `digest-${g}${id}` } });
  return { id, order: id === 2 ? "CB" : "BC", B: own("B", B), C: own("C", C), extraCostEur };
};
const A = report("A", [X(1), X(2)]);
const L1 = report("L1", [X(1), X(3), Y(1)]);
const input = (replicates: Replicate[], a = A, l1 = L1): ExperimentInput => ({ corpus: CORPUS, A: a, L1: l1, replicates, primarySample: PRIMARY, secondarySamples: [PRIMARY, HARD] });
const good = (id: number) => rep(id, run(report("B", [X(3)])), run(report("C", [X(2), X(4), X(5)])));

test("EXP-00 · the well-formed synthetic input has no input errors and meets the criterion", () => {
  const r = computeExperiment(input([good(1), good(2), good(3)]));
  assert.deepEqual(r.inputErrors, []);
  assert.equal(r.h1.criterion, "MET", r.h1.reasons.join("; "));
  assert.equal(r.secondary.verified, true);
});

test("EXP-01 · detected sets, unions and additional over A and over A ∪ L1, per sample", () => {
  const r = computeExperiment(input([good(1), good(2), good(3)]));
  assert.deepEqual(r.baseline.samples[PRIMARY], { A: [X(1), X(2)], L1: [X(1), X(3)], AL1: [X(1), X(2), X(3)] });
  const c = r.replicates[0]!.C.samples[PRIMARY]!;
  assert.deepEqual(c.detected, [X(2), X(4), X(5)]);
  assert.deepEqual(c.additionalOverA, [X(4), X(5)], "X2 overlaps with A and is not additional");
  assert.deepEqual(c.additionalOverAL1, [X(4), X(5)]);
  const b = r.replicates[0]!.B.samples[PRIMARY]!;
  assert.deepEqual(b.additionalOverA, [X(3)]);
  assert.deepEqual(b.additionalOverAL1, [], "X3 is already detected by L1");
  assert.deepEqual(r.replicates[0]!.D[PRIMARY], [X(1), X(2), X(3), X(4), X(5)], "D = A ∪ B ∪ C");
});

test("EXP-01 · samples are never summed: hard detections do not count for the primary criterion", () => {
  const hardOnly = (id: number) => rep(id, run(report("B", [])), run(report("C", [Y(2), Y(3)])));
  const r = computeExperiment(input([hardOnly(1), hardOnly(2), hardOnly(3)]));
  assert.deepEqual(r.replicates[0]!.C.samples[HARD]!.additionalOverAL1, [Y(2), Y(3)]);
  assert.deepEqual(r.replicates[0]!.C.samples[PRIMARY]!.additionalOverA, []);
  assert.equal(r.h1.criterion, "NOT_MET");
});

test("EXP-02 · H1 pilot criterion MET: >= 2 additional primary defects in >= 2 of 3 replicates, valid, 0 FP, cost 0", () => {
  const weak = rep(2, run(report("B", [])), run(report("C", [X(4)])));
  const r = computeExperiment(input([good(1), weak, good(3)]));
  assert.equal(r.h1.replicatesMeetingAdditional, 2);
  assert.equal(r.h1.criterion, "MET", r.h1.reasons.join("; "));
});

test("EXP-02 · H1 NOT_MET when only 1 of 3 replicates reaches 2 additional defects", () => {
  const weak = (id: number) => rep(id, run(report("B", [])), run(report("C", [X(4)])));
  const r = computeExperiment(input([good(1), weak(2), weak(3)]));
  assert.equal(r.h1.criterion, "NOT_MET");
  assert.match(r.h1.reasons.join(" "), /in 1 of 3 replicates/);
});

test("EXP-03 · INVALID is neither a detection nor a zero: it is listed, and an INVALID run fails the criterion", () => {
  const withInvalidDefect = rep(1, run(report("B", [])), run(report("C", [X(4), X(5)], { [X(6)]: "INVALID" })));
  const r = computeExperiment(input([withInvalidDefect, good(2), good(3)]));
  assert.deepEqual(r.replicates[0]!.C.samples[PRIMARY]!.detected, [X(4), X(5)]);
  assert.deepEqual(r.replicates[0]!.C.status.invalidDefects, [X(6)]);
  for (const [why, C] of [
    ["generation", run(report("C", [X(4), X(5)]), false)],
    ["clean", run(report("C", [X(4), X(5)], {}, false))],
    ["control", run(report("C", [X(4), X(5)], { R1: "INVALID" }))],
    ["not restored", run({ ...report("C", [X(4), X(5)]), restoreClean: false })],
    ["no report", run(null)],
  ] as [string, GroupRun][]) {
    const res = computeExperiment(input([rep(1, run(report("B", [])), C), good(2), good(3)]));
    assert.deepEqual(res.inputErrors, [], why);
    assert.equal(res.replicates[0]!.C.status.valid, false, why);
    assert.equal(res.h1.criterion, "NOT_MET", why);
    assert.match(res.h1.reasons.join(" "), /not all mandatory runs valid/, why);
    assert.equal(res.replicates[0]!.h2Difference, null, `${why}: no paired H2 value`);
  }
});

test("EXP-04 · a candidate false positive of C leaves the criterion PENDING_TRIAGE (prereg counts confirmed FP)", () => {
  const fp = rep(1, run(report("B", [])), run(report("C", [X(4), X(5)], { R2: "FALSE_POSITIVE" })));
  const r = computeExperiment(input([fp, good(2), good(3)]));
  assert.deepEqual(r.replicates[0]!.C.status.falsePositives, ["R2"]);
  assert.equal(r.h1.criterion, "PENDING_TRIAGE");
});

test("EXP-05 · zero denominator and unknown cost", () => {
  const zero = rep(1, run(report("B", [X(1)])), run(report("C", [X(2)])), 0);
  const r = computeExperiment(input([zero, good(2), good(3)]));
  assert.equal(r.replicates[0]!.C.costPerAdditional, "UNDEFINED", "0 additional defects: cost per defect undefined, not 0 or infinity");
  assert.equal(r.replicates[1]!.C.costPerAdditional, 0);
  const unknown = computeExperiment(input([good(1), good(2), rep(3, good(3).B, good(3).C, "UNKNOWN")]));
  assert.equal(unknown.replicates[2]!.C.costPerAdditional, "UNKNOWN");
  assert.equal(unknown.h1.criterion, "UNVERIFIED");
  const over = computeExperiment(input([good(1), good(2), rep(3, good(3).B, good(3).C, 5)]));
  assert.equal(over.h1.criterion, "NOT_MET");
  assert.equal(over.replicates[2]!.C.costPerAdditional, 2.5);
});

test("EXP-06 · fewer than 3 replicates or an INVALID A baseline cannot meet the criterion", () => {
  assert.equal(computeExperiment(input([good(1), good(2)])).h1.criterion, "UNVERIFIED");
  assert.equal(computeExperiment(input([good(1), good(2), good(3)], report("A", [X(1), X(2)], {}, false))).h1.criterion, "UNVERIFIED");
  assert.equal(computeExperiment(input([good(1), good(2), good(3)], { ...report("A", [X(1), X(2)]), restoreClean: false })).h1.criterion, "UNVERIFIED");
});

test("EXP-07 · excluded defects are ignored; detected() ignores controls and other samples", () => {
  const r = report("S", [X(1), X(2), Y(1)]);
  r.results.find((v) => v.id === X(2))!.excluded = "documented exclusion";
  r.results.find((v) => v.id === "R1")!.outcome = "DETECTED";
  assert.deepEqual([...detected(r, PRIMARY)], [X(1)]);
  assert.deepEqual([...detected(r, HARD)], [Y(1)]);
  assert.deepEqual([...detected(null, PRIMARY)], []);
});

test("EXP-08 · H2 is directional only: C better than B in >= 2 of 3 paired replicates", () => {
  const r = computeExperiment(input([good(1), good(2), rep(3, run(report("B", [X(4), X(5), X(6)])), run(report("C", [X(4)])))]));
  assert.deepEqual(r.replicates.map((x) => x.h2Difference), [1, 1, -2]);
  assert.equal(r.h2.direction, "C_BETTER");
  const notBetter = computeExperiment(input([rep(1, run(report("B", [X(4)])), run(report("C", [X(4)]))), good(2), rep(3, run(report("B", [X(4), X(5), X(6)])), run(report("C", [X(4)])))]));
  assert.equal(notBetter.h2.direction, "NOT_C_BETTER");
  assert.equal(computeExperiment(input([good(1), good(2)])).h2.direction, "UNVERIFIED");
});

test("EXP-09 · identical suites from separate generations are legitimate: the shared digest is only noted", () => {
  const same = (id: number): Replicate => {
    const r = good(id);
    for (const g of [r.B, r.C]) g.report!.suiteDigest = `digest-same-${g === r.B ? "B" : "C"}`;
    return r;
  };
  const inp = input([same(1), same(2), same(3)]);
  const res = computeExperiment(inp);
  assert.deepEqual(res.inputErrors, []);
  assert.equal(res.h1.criterion, "MET", res.h1.reasons.join("; "));
  assert.deepEqual(res.inputNotes, ["B2: same suite digest as B1", "C2: same suite digest as C1", "B3: same suite digest as B1", "C3: same suite digest as C1"]);
  assert.deepEqual(inputNotes(inp), res.inputNotes);
  // the generation run id stays mandatory and unique
  const dupRun = same(3); dupRun.C.runId = "gen-C1";
  assert.match(validateInput(input([same(1), same(2), dupRun])).join("; "), /C3: same generation run as C1/);
  const noRun = same(3); noRun.B.runId = "";
  assert.match(validateInput(input([same(1), same(2), noRun])).join("; "), /B3: no generation run id/);
});

// ---- Regression: counterexamples that produced a false MET in the first version (owner review 2026-12-16) ----

test("EXP-09 · one replicate duplicated three times is not three replicates", () => {
  const g = good(1);
  const sameId = computeExperiment(input([g, g, g]));
  assert.equal(sameId.h1.criterion, "UNVERIFIED");
  assert.match(sameId.inputErrors.join("; "), /replicate id 1 used 3 times/);
  assert.match(sameId.h1.reasons.join(" "), /input invalid: .*replicate id 1 used 3 times/);
  // the same runs relabelled as replicates 2 and 3, with the prereg order
  const relabelled = computeExperiment(input([g, { ...g, id: 2, order: "CB" }, { ...g, id: 3 }]));
  assert.equal(relabelled.h1.criterion, "UNVERIFIED");
  const e = relabelled.inputErrors.join("; ");
  assert.match(e, /C2: same generation run as C1/);
  assert.doesNotMatch(e, /suite digest/, "a shared suite digest is never an error by itself");
  assert.match(e, /B2: report is named B1/);
  assert.equal(relabelled.h2.direction, "UNVERIFIED");
});

test("EXP-09 · replicate order must follow the prereg (B→C, C→B, B→C) and ids stay within 1..3", () => {
  const wrongOrder = computeExperiment(input([good(1), { ...good(2), order: "BC" }, good(3)]));
  assert.equal(wrongOrder.h1.criterion, "UNVERIFIED");
  assert.match(wrongOrder.inputErrors.join("; "), /replicate 2: order BC, prereg fixes CB/);
  const outOfRange = computeExperiment(input([good(1), good(2), good(4)]));
  assert.equal(outOfRange.h1.criterion, "UNVERIFIED");
  assert.match(outOfRange.inputErrors.join("; "), /replicate id 4 outside 1\.\.3/);
});

test("EXP-10 · B/C reports without the valid controls are incomplete, not valid", () => {
  const noControls = (id: number) => {
    const r = rep(id, run(report("B", [X(3)])), run(report("C", [X(2), X(4), X(5)])));
    for (const g of [r.B, r.C]) g.report!.results = g.report!.results.filter((v) => v.kind === "defect");
    return r;
  };
  const res = computeExperiment(input([noControls(1), noControls(2), noControls(3)]));
  assert.equal(res.h1.criterion, "UNVERIFIED");
  assert.match(res.inputErrors.join("; "), /C1: corpus variant\(s\) missing: R1, R2/);
  assert.equal(res.replicates[0]!.C.status.valid, false);
  assert.match(res.replicates[0]!.C.status.reasons.join(" "), /no valid controls evaluated/);
  // a single missing defect is just as incomplete
  const oneMissing = good(3);
  oneMissing.C.report!.results = oneMissing.C.report!.results.filter((v) => v.id !== X(8));
  assert.match(computeExperiment(input([good(1), good(2), oneMissing])).inputErrors.join("; "), /C3: corpus variant\(s\) missing: X8/);
});

test("EXP-11 · an INVALID control in A makes the baseline INVALID", () => {
  const res = computeExperiment(input([good(1), good(2), good(3)], report("A", [X(1), X(2)], { R1: "INVALID" })));
  assert.equal(res.baseline.A.valid, false);
  assert.equal(res.h1.criterion, "UNVERIFIED");
  assert.match(res.h1.reasons.join(" "), /baseline A INVALID: valid control\(s\) INVALID: R1/);
  assert.equal(res.h2.direction, "UNVERIFIED");
});

test("EXP-12 · a defect INVALID in a baseline is undetermined, never an additional detection", () => {
  const a = report("A", [X(1), X(2)], { [X(4)]: "INVALID" });
  const res = computeExperiment(input([good(1), good(2), good(3)], a));
  const c = res.replicates[0]!.C.samples[PRIMARY]!;
  assert.deepEqual(c.additionalOverA, [X(5)]);
  assert.deepEqual(c.undeterminedOverA, [X(4)]);
  assert.equal(res.h1.criterion, "UNVERIFIED", "a baseline with an INVALID variant is not a valid baseline");
  assert.match(res.h1.reasons.join(" "), /baseline A INVALID: defect\(s\) INVALID: X4/);
  // L1 INVALID: the secondary metric over A ∪ L1 leaves it undetermined and is not verified
  const l1 = report("L1", [X(1), X(3), Y(1)], { [Y(2)]: "INVALID" });
  const sec = computeExperiment(input([rep(1, run(report("B", [])), run(report("C", [X(4), X(5), Y(2), Y(3)]))), good(2), good(3)], A, l1));
  assert.deepEqual(sec.replicates[0]!.C.samples[HARD]!.additionalOverAL1, [Y(3)]);
  assert.deepEqual(sec.replicates[0]!.C.samples[HARD]!.undeterminedOverAL1, [Y(2)]);
  assert.equal(sec.secondary.verified, false);
  assert.equal(sec.h1.criterion, "MET", "L1 is not part of the primary criterion");
  // B vs C: a defect INVALID in B is not compared
  const pair = computeExperiment(input([rep(1, run(report("B", [], { [X(4)]: "INVALID" })), run(report("C", [X(4), X(5)]))), good(2), good(3)]));
  assert.equal(pair.replicates[0]!.h2Difference, 1, "only X5 is determinate in both B1 and C1");
});

test("EXP-13 · detected ids outside the corpus, or reported against a different corpus, are rejected", () => {
  const foreign = (id: number) => {
    const r = rep(id, run(report("B", [])), run(report("C", [])));
    r.C.report!.results.push({ id: "X98", kind: "defect", sample: PRIMARY, outcome: "DETECTED" }, { id: "X99", kind: "defect", sample: PRIMARY, outcome: "DETECTED" });
    return r;
  };
  const res = computeExperiment(input([foreign(1), foreign(2), foreign(3)]));
  assert.equal(res.h1.criterion, "UNVERIFIED");
  assert.match(res.inputErrors.join("; "), /C1: X98 is not in the corpus/);
  assert.deepEqual(res.replicates[0]!.C.samples[PRIMARY]!.additionalOverA, [], "a foreign id has no determinate baseline");
  const check = (mutate: (r: SuiteReport) => void, pattern: RegExp) => {
    const g = good(3); mutate(g.C.report!);
    const errors = validateInput(input([good(1), good(2), g]));
    assert.match(errors.join("; "), pattern);
  };
  check((r) => { r.worktreeHead = "other"; }, /C3: evaluated on other, corpus target is t0/);
  check((r) => { r.results.push({ ...r.results.find((v) => v.id === X(4))! }); }, /C3: X4 reported 2 times/);
  check((r) => { r.results.find((v) => v.id === X(4))!.sample = HARD; }, /C3: X4 differs from the corpus/);
  check((r) => { r.results.find((v) => v.id === "R1")!.outcome = "DETECTED"; }, /C3: R1 has outcome DETECTED, not allowed for refactor/);
  check((r) => { r.results.find((v) => v.id === X(6))!.excluded = "late exclusion"; }, /C3: X6 differs from the corpus/);
  const dupCorpus: Corpus = { ...CORPUS, variants: [...CORPUS.variants, CORPUS.variants[0]!] };
  assert.match(validateInput({ ...input([good(1), good(2), good(3)]), corpus: dupCorpus }).join("; "), /corpus: duplicate id X1/);
});
