// ISO-02-ALT layer D: the process sampler (harness/cli/proc-sampler.ts) on a scripted docker, no container.
// Owner, 2026-12-17: a failing docker exec after a successful sample does not prove that the container is gone.
// Only an exit confirmed by docker inspect ends the observation as complete; a timeout, a Docker error, invalid ps
// output and an early stop are distinct outcomes, and none of them may pass layer D.
import assert from "node:assert/strict";
import test from "node:test";
import { containerState, END_COMPLETE, runSampler, validPs, type DockerReply } from "../cli/proc-sampler.ts";
import { parseSamples } from "../core/observe.ts";

const PS = "PID   PPID  USER     COMMAND\n    1     0 agent    claude -p x\n   20     1 agent    bash -c ls\n";
const ok = (stdout = PS): DockerReply => ({ status: 0, stdout, stderr: "", timedOut: false });
const fail = (stderr = "Error response from daemon: No such container: harness-run-x"): DockerReply => ({ status: 1, stdout: "", stderr, timedOut: false });
const timeout: DockerReply = { status: null, stdout: "", stderr: "", timedOut: true };
const state = (s: string) => ok(s + "\n");
const gone = fail("Error: No such object: harness-run-x");

/** Runs the sampler on scripted exec / inspect replies (the last reply repeats); a virtual clock, 1 s per sleep. */
function sim(execs: DockerReply[], inspects: DockerReply[] = [gone], limits = { intervalMs: 1000, appearMs: 5000, maxMs: 60_000 }) {
  let t = Date.parse("2026-12-17T10:00:00Z"), e = 0, i = 0, out = "", inspected = 0;
  const r = runSampler({
    exec: () => execs[Math.min(e++, execs.length - 1)]!,
    inspect: () => { inspected++; return inspects[Math.min(i++, inspects.length - 1)]!; },
    now: () => t, sleep: (ms) => { t += ms; }, write: (s) => { out += s; },
  }, limits);
  return { ...r, out, parsed: parseSamples(out), inspected };
}

test("SMP-00 · confirmed exit: samples, then exec fails and inspect says the container is gone or ended → complete", () => {
  for (const confirm of [gone, fail("Error response from daemon: No such container: harness-run-x"), state("exited"), state("dead"), state("removing")]) {
    const r = sim([ok(), ok(), fail()], [confirm]);
    assert.equal(r.reason, END_COMPLETE);
    assert.equal(r.samples, 2);
    assert.equal(r.parsed.complete, true, r.parsed.problems.join("; "));
    assert.equal(r.out.trim().split("\n").filter((l) => l.startsWith("END ")).length, 1);
  }
});

test("SMP-01 · a failing exec after a sample is NOT a confirmed exit when inspect does not confirm it", () => {
  for (const [name, inspect, reason] of [
    ["container still running", state("running"), "docker error"],
    ["container paused", state("paused"), "docker error"],
    ["inspect: daemon unreachable", fail("error during connect: open //./pipe/dockerDesktopLinuxEngine: The system cannot find the file specified."), "docker error"],
    ["inspect: permission denied", fail("permission denied while trying to connect to the Docker daemon socket"), "docker error"],
    ["inspect timeout", timeout, "docker inspect timeout"],
  ] as const) {
    const r = sim([ok(), fail("Error response from daemon: container is not running")], [inspect]);
    assert.equal(r.reason, reason, name);
    assert.equal(r.parsed.complete, false, name);
  }
});

test("SMP-02 · docker exec timeout, invalid ps output and the time limit are distinct and incomplete", () => {
  const cases: [string, DockerReply[], string][] = [
    ["exec timeout after a sample", [ok(), timeout], "docker exec timeout"],
    ["exec timeout before any sample", [timeout], "docker exec timeout"],
    ["empty ps output", [ok(), ok("")], "invalid ps output"],
    ["header only", [ok("PID   PPID  USER     COMMAND\n")], "invalid ps output"],
    ["daemon text with exit 0", [ok("Error response from daemon: something\n")], "invalid ps output"],
    ["rows without header", [ok("    1     0 agent    claude\n")], "invalid ps output"],
    ["garbage row", [ok("PID   PPID  USER     COMMAND\nnot a row\n")], "invalid ps output"],
  ];
  for (const [name, execs, reason] of cases) {
    const r = sim(execs);
    assert.equal(r.reason, reason, name);
    assert.equal(r.parsed.complete, false, name);
  }
  const limit = sim([ok()], [gone], { intervalMs: 1000, appearMs: 5000, maxMs: 3000 });
  assert.equal(limit.reason, "time limit"); assert.equal(limit.samples, 3); assert.equal(limit.parsed.complete, false);
});

test("SMP-03 · before the first sample: a starting container is waited for, never-seen and Docker errors are incomplete", () => {
  const late = sim([fail(), fail(), ok(), fail()], [gone, state("created"), gone]);
  assert.equal(late.reason, END_COMPLETE, "a container that appears late is sampled");
  assert.equal(late.samples, 1); assert.equal(late.parsed.complete, true, late.parsed.problems.join("; "));
  const never = sim([fail()], [gone]);
  assert.equal(never.reason, "container never appeared"); assert.equal(never.samples, 0); assert.equal(never.parsed.complete, false);
  const stuck = sim([fail("container not running")], [state("created")]);
  assert.equal(stuck.reason, "docker error", "a container that is there but cannot be sampled is not 'never appeared'");
  assert.equal(sim([fail()], [fail("Cannot connect to the Docker daemon")]).reason, "docker error", "daemon error stops at once");
  assert.equal(sim([fail()], [fail("Cannot connect to the Docker daemon")]).inspected, 1);
});

test("SMP-04 · helpers: validPs and containerState", () => {
  assert.equal(validPs(PS), true);
  assert.equal(validPs(PS.replaceAll("\n", "\r\n")), true);
  for (const bad of ["", "PID PPID USER COMMAND", "x\n    1     0 agent    claude\n", PS + "trailing junk\n"]) assert.equal(validPs(bad), false, JSON.stringify(bad));
  assert.equal(containerState(gone), "ended");
  assert.equal(containerState(state("exited")), "ended");
  assert.equal(containerState(state("running")), "present");
  assert.equal(containerState(state("created")), "present");
  assert.equal(containerState(timeout), "timeout");
  assert.equal(containerState(fail("Cannot connect to the Docker daemon")), "error");
  assert.equal(containerState({ status: 1, stdout: "", stderr: "", timedOut: false }), "error", "a silent failure is not a confirmation");
});
