import assert from "node:assert/strict";
import test from "node:test";
import { evaluateProbe, PROBE_IDS } from "../cli/isolated.ts";

const full = (verdict = "PASS") => PROBE_IDS.map((id) => `${id} ${verdict} detail`).join("\n") + "\nEND\n";
const ok = { status: 0, signal: null, stderr: "" };

test("ISO-CTL · a complete passing probe is complete with no failures", () => {
  const v = evaluateProbe({ ...ok, stdout: full() });
  assert.equal(v.complete, true);
  assert.deepEqual(v.failed, []);
});
test("ISO-CTL · exit code, signal, missing END, missing, duplicate and unknown ids make a probe incomplete", () => {
  assert.equal(evaluateProbe({ ...ok, status: 1, stdout: full() }).complete, false);
  assert.equal(evaluateProbe({ ...ok, status: null, signal: "SIGKILL", stdout: full() }).complete, false);
  assert.equal(evaluateProbe({ ...ok, stdout: full().replace("END\n", "") }).complete, false);
  assert.equal(evaluateProbe({ ...ok, stdout: full().replace(/^I-03 .*\n/m, "") }).complete, false);
  assert.equal(evaluateProbe({ ...ok, stdout: "I-03 PASS again\n" + full() }).complete, false);
  assert.equal(evaluateProbe({ ...ok, stdout: "X-99 PASS extra\n" + full() }).complete, false);
  assert.equal(evaluateProbe({ ...ok, status: 125, stdout: "" }).complete, false);
});
test("ISO-CTL · a complete probe with a FAIL line is complete but not passing", () => {
  const v = evaluateProbe({ ...ok, stdout: full().replace("N-02 PASS", "N-02 FAIL") });
  assert.equal(v.complete, true);
  assert.deepEqual(v.failed, ["N-02"]);
});
