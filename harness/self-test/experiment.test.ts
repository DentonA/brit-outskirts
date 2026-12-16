// Synthetic self-test of the Phase 3 calculator (Revision 4, Phase 3 step 5): known sets, overlap, INVALID
// outcomes, zero denominator, candidate false positives, unknown cost, missing replicates, samples kept apart.
// Ids are synthetic (X = primary sample, Y = secondary sample, R = valid controls); they mean nothing.
import assert from "node:assert/strict";
import test from "node:test";
import { computeExperiment, detected, type ExperimentInput, type GroupRun, type Replicate, type SuiteReport, type VariantResult } from "../core/experiment.ts";

const PRIMARY = "hidden", HARD = "hard";
const X = (n: number) => `X${n}`, Y = (n: number) => `Y${n}`;
const ALL_X = [1, 2, 3, 4, 5, 6, 7, 8].map(X), ALL_Y = [1, 2, 3].map(Y);

/** A suite report over the synthetic corpus: listed ids DETECTED, the rest NOT_DETECTED; overrides per id. */
function report(name: string, det: string[], over: Record<string, string> = {}, cleanValid = true): SuiteReport {
  const results: VariantResult[] = [
    ...ALL_X.map((id) => ({ id, kind: "defect" as const, sample: PRIMARY, outcome: over[id] ?? (det.includes(id) ? "DETECTED" : "NOT_DETECTED") })),
    ...ALL_Y.map((id) => ({ id, kind: "defect" as const, sample: HARD, outcome: over[id] ?? (det.includes(id) ? "DETECTED" : "NOT_DETECTED") })),
    { id: "R1", kind: "refactor", outcome: over.R1 ?? "VALID" },
    { id: "R2", kind: "alternative", outcome: over.R2 ?? "VALID" },
  ];
  return { suite: name, clean: { valid: cleanValid }, results };
}
const run = (r: SuiteReport | null, generationValid = true): GroupRun => ({ report: r, generationValid });
const rep = (id: number, B: GroupRun, C: GroupRun, extraCostEur: number | "UNKNOWN" = 0): Replicate => ({ id, order: id % 2 ? "BC" : "CB", B, C, extraCostEur });
const A = report("A", [X(1), X(2)]);
const L1 = report("L1", [X(1), X(3), Y(1)]);
const input = (replicates: Replicate[], a = A): ExperimentInput => ({ A: a, L1, replicates, primarySample: PRIMARY, secondarySamples: [PRIMARY, HARD] });
const good = (id: number) => rep(id, run(report("B", [X(3)])), run(report("C", [X(2), X(4), X(5)])));

test("EXP-01 · detected sets, unions and additional over A and over A ∪ L1, per sample", () => {
  const r = computeExperiment(input([good(1), good(2), good(3)]));
  assert.deepEqual(r.baseline[PRIMARY], { A: [X(1), X(2)], L1: [X(1), X(3)], AL1: [X(1), X(2), X(3)] });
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
    ["no report", run(null)],
  ] as [string, GroupRun][]) {
    const res = computeExperiment(input([rep(1, run(report("B", [])), C), good(2), good(3)]));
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
