// ISO-02-ALT layer D: the process sampler (harness/cli/proc-sampler.ts) on a scripted docker, no container.
// Owner, 2026-12-17: a failing docker exec after a successful sample does not prove that the container is gone.
// Only an exit confirmed by docker inspect ends the observation as complete; a timeout, a Docker error, invalid ps
// output and an early stop are distinct outcomes, and none of them may pass layer D.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { pathToFileURL } from "node:url";
import test, { after } from "node:test";
import { containerState, END_COMPLETE, runSampler, SAMPLER_SECRET_ENV, validPs, type DockerReply } from "../cli/proc-sampler.ts";
import { startObservation } from "../cli/isolated.ts";
import { parseSamples } from "../core/observe.ts";
import { REDACTED, REDACTED_NAME, redactTree } from "../core/redact.ts";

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

// ── Codex review of 2db8f1c, H5: nothing written to disk holds the token, even if the observer dies mid-run ──
const root = mkdtempSync(join(tmpdir(), "sampler-"));
after(() => rmSync(root, { recursive: true, force: true }));
const SECRET = "synthetic-secret-" + "s".repeat(24);

test("SMP-05 · H5: the sampler redacts every sample before it is written; the file never holds the token, even after a crash", () => {
  const leak = `PID   PPID  USER     COMMAND\n    1     0 agent    claude -p x\n   30     1 agent    sh -c echo ${SECRET}\n`;
  // Counterexample of the review: the token in a process argument, the observing process stops after one sample.
  const file = join(root, "processes.txt"); writeFileSync(file, "");
  let t = Date.parse("2026-12-17T10:00:00Z"), n = 0;
  assert.throws(() => runSampler({
    exec: () => { if (++n > 1) throw new Error("observer died"); return ok(leak); },
    inspect: () => gone, now: () => t, sleep: (ms) => { t += ms; }, write: (s) => appendFileSync(file, s), secret: SECRET,
  }, { intervalMs: 1000, appearMs: 5000, maxMs: 60_000 }), /observer died/);
  const onDisk = readFileSync(file, "utf8");
  assert.ok(!onDisk.includes(SECRET), "no token on disk after the crash");
  assert.ok(onDisk.includes(`sh -c echo ${REDACTED}`), "the sample is kept, redacted");
  // A full run: every write (samples and END) is redacted, the log stays parseable and complete.
  let out = ""; t = Date.parse("2026-12-17T10:00:00Z"); n = 0;
  const r = runSampler({ exec: () => (++n <= 2 ? ok(leak) : fail()), inspect: () => gone, now: () => t, sleep: (ms) => { t += ms; }, write: (s) => { out += s; }, secret: SECRET },
    { intervalMs: 1000, appearMs: 5000, maxMs: 60_000 });
  assert.equal(r.reason, END_COMPLETE); assert.ok(!out.includes(SECRET)); assert.equal(out.split(REDACTED).length - 1, 2);
  assert.equal(parseSamples(out).complete, true, parseSamples(out).problems.join("; "));
  // Without a secret nothing is changed (token-free observe-check, synthetic runs).
  assert.ok(sim([ok(leak), fail()]).out.includes(SECRET));
});

test("SMP-06 · H5: redactTree redacts file and folder names too; no returned path holds the token", () => {
  const d = join(root, "tree"); mkdirSync(join(d, `dir-${SECRET}`), { recursive: true });
  writeFileSync(join(d, `dir-${SECRET}`, `f-${SECRET}.txt`), `x ${SECRET} y`);
  writeFileSync(join(d, `empty-${SECRET}.txt`), "");
  writeFileSync(join(d, "plain.txt"), SECRET + SECRET);
  const changed = redactTree(d, SECRET);
  assert.ok(!JSON.stringify(changed).includes(SECRET), JSON.stringify(changed));
  assert.deepEqual(changed, [
    { path: `dir-${REDACTED_NAME}`, count: 1, renamed: true },
    { path: `dir-${REDACTED_NAME}/f-${REDACTED_NAME}.txt`, count: 2, renamed: true },
    { path: `empty-${REDACTED_NAME}.txt`, count: 1, renamed: true },
    { path: "plain.txt", count: 2 },
  ]);
  const names = readdirSync(d, { recursive: true }).map(String);
  assert.ok(names.every((x) => !x.includes(SECRET)), names.join(", "));
  assert.deepEqual(redactTree(d, SECRET), [], "idempotent");
});

test("SMP-07 · live sampler process: the secret reaches it while the parent's event loop is blocked", () => {
  // Found by the live observe-check after the H5 fix: agent() and observe-check start the sampler, then block the
  // event loop in spawnSync("docker", ["run", ...]). A secret written to the sampler's stdin is only flushed when the
  // loop runs again, so the sampler waited for it the whole run: no sample, no END line. Real process, no stub;
  // docker absent or present, a container that never exists ends the sampler on its own within a few seconds.
  const pkg = join(root, "smp07");
  mkdirSync(pkg);
  const secret = "SYNTHETIC-SMP07-SECRET-" + "0123456789abcdef";
  const o = startObservation(pkg, `harness-smp07-none-${process.pid}`, 30, secret, 2);
  try {
    const deadline = Date.now() + 25_000;
    const blocked = new Int32Array(new SharedArrayBuffer(4));
    while (!/^END /m.test(readFileSync(o.samplesFile, "utf8")) && Date.now() < deadline) Atomics.wait(blocked, 0, 0, 250);
    const text = readFileSync(o.samplesFile, "utf8");
    assert.match(text, /^END \S+ (container never appeared|docker error)\n$/, `the sampler ran and ended on its own: ${JSON.stringify(text)}`);
    assert.ok(!o.child.spawnargs.some((a) => a.includes(secret)), "the secret is never on the command line");
  } finally { o.child.kill(); }
});

test("SMP-08 · sampler CLI: the secret is read from its variable, used for redaction, and removed before docker runs", () => {
  // The CLI branch of proc-sampler.ts against a fake docker on PATH (no container). Every docker exec answers a ps
  // table that prints the secret, so the sampler ends at its time limit and never calls docker inspect (node.exe
  // renamed to docker.exe would read "inspect" as its own subcommand). The fake prints a marker if the secret
  // variable reached it.
  const dir = join(root, "smp08"), bin = join(dir, "bin");
  mkdirSync(bin, { recursive: true });
  const fake = join(dir, "fake-docker.mjs");
  writeFileSync(fake, [
    'if (process.platform !== "win32" || /docker\\.exe$/i.test(process.execPath)) {',
    `  const leak = process.env.${SAMPLER_SECRET_ENV} ? "\\n    9     1 agent    ENV-LEAK" : "";`,
    '  process.stdout.write("PID   PPID  USER     COMMAND\\n    1     0 agent    claude -p x\\n    7     1 agent    curl -H t:" + process.env.FAKE_SECRET + leak + "\\n");',
    '  process.exit(0);',
    "}",
  ].join("\n"));
  if (process.platform === "win32") copyFileSync(process.execPath, join(bin, "docker.exe"));
  else { writeFileSync(join(bin, "docker"), `#!/bin/sh\nexec "${process.execPath}" "${fake}" "$@"\n`); chmodSync(join(bin, "docker"), 0o755); }
  const secret = "SYNTHETIC-SMP08-SECRET-" + "0123456789abcdef";
  const pathKey = Object.keys(process.env).find((k) => /^path$/i.test(k)) ?? "PATH";
  const sampler = (out: string, value: string) => spawnSync(process.execPath, ["--import", "tsx", "harness/cli/proc-sampler.ts", "harness-smp08", out,
    "--max-seconds", "3", "--appear-seconds", "3", "--secret-env"], { encoding: "utf8", timeout: 60_000,
    env: { ...process.env, [pathKey]: bin + delimiter + process.env[pathKey], FAKE_SECRET: secret, [SAMPLER_SECRET_ENV]: value,
      ...(process.platform === "win32" ? { NODE_OPTIONS: `--import ${pathToFileURL(fake).href}` } : {}) } });

  const out = join(dir, "processes.txt");
  const r = sampler(out, secret);
  const text = existsSync(out) ? readFileSync(out, "utf8") : "";
  assert.equal(r.status, 1, r.stderr);
  assert.match(text, /\nEND \S+ time limit\n$/, text);
  const samples = parseSamples(text).samples;
  assert.ok(samples >= 2, text);
  assert.ok(!text.includes(secret), "redacted with the secret from the variable");
  assert.equal(text.split(REDACTED).length - 1, samples, "every sample redacted");
  assert.ok(!text.includes("ENV-LEAK"), "docker never inherits the secret variable");

  // --secret-env without a usable secret: refused before any write.
  const none = join(dir, "none.txt");
  const n = sampler(none, "");
  assert.equal(n.status, 2, n.stderr);
  assert.ok(!existsSync(none), "nothing written");
});
