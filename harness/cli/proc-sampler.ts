// node --import tsx harness/cli/proc-sampler.ts <container-name> <out-file> [--max-seconds N] [--appear-seconds 60] [--secret-env]
//
// ISO-02-ALT layer D: process samples of a running agent container, taken from the host once a second with
// `docker exec <name> ps -o pid,ppid,user,args` (busybox ps in the pinned image). The container configuration is
// not changed. Output (appended to <out-file>, which lies outside the container's mounts):
//   SAMPLE <iso time>      followed by the validated ps output of that sample
//   END <iso time> <reason>  last line, exactly once
// Reasons (only the first one is a complete observation, see parseSamples / finishObservation):
//   container exited            docker exec failed AND docker inspect confirms the container is gone or has ended
//   container never appeared    not seen within --appear-seconds
//   time limit                  --max-seconds reached while the container was still there
//   docker exec timeout         docker exec did not answer within 10 s
//   docker inspect timeout      the confirming docker inspect did not answer within 10 s
//   docker error                docker exec failed and inspect shows the container still there, or inspect itself failed
//   invalid ps output           docker exec succeeded but its output is not a ps table
// A failing docker exec alone never counts as the end of the container. agent() in isolated.ts starts this as a
// separate process before the container and waits for END afterwards; no END line = observation stopped early.
// Detective control: a process that lives shorter than the sampling interval can be missed.
// R-TOKEN: with --secret-env the real token is read from the environment variable SAMPLER_SECRET_ENV (never from the
// command line), removed from this process's environment before any docker call, and every text is redacted before
// it is appended, so <out-file> never holds the token, whenever this or the parent process stops. Not stdin: the
// parent blocks its event loop in spawnSync("docker", ["run", ...]) right after the start, so a stdin write would
// reach the sampler only after the run (SMP-07).
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { redactText } from "../core/redact.ts";

export interface DockerReply { status: number | null; stdout: string; stderr: string; timedOut: boolean }
export interface SamplerDeps {
  exec: () => DockerReply;     // docker exec <name> ps -o pid,ppid,user,args
  inspect: () => DockerReply;  // docker inspect <name> --format {{.State.Status}}
  now: () => number;
  sleep: (ms: number) => void;
  write: (text: string) => void;
  /** The real token: every text is redacted before write sees it. */
  secret?: string | null;
}
export interface SamplerLimits { intervalMs: number; appearMs: number; maxMs: number }

export const END_COMPLETE = "container exited";
/** Set only in the sampler's own environment by startObservation; never a model credential variable. */
export const SAMPLER_SECRET_ENV = "HARNESS_SAMPLER_SECRET";
const PS_HEADER = /^\s*PID\s+PPID\s+USER\s+(COMMAND|ARGS)\s*$/;
const PS_ROW = /^\s*\d+\s+\d+\s+\S+\s+\S.*$/;

/** A ps table: the header, then at least one process row, nothing else. */
export function validPs(out: string): boolean {
  const lines = out.split(/\r?\n/).filter((l) => l.trim() !== "");
  return lines.length >= 2 && PS_HEADER.test(lines[0]!) && lines.slice(1).every((l) => PS_ROW.test(l));
}

/** What docker inspect says about the container: gone/ended (confirmed), still there, or no answer. */
export function containerState(r: DockerReply): "ended" | "present" | "timeout" | "error" {
  if (r.timedOut) return "timeout";
  if (r.status === 0) return ["exited", "dead", "removing"].includes(r.stdout.trim()) ? "ended" : "present";
  return /No such (object|container)/i.test(r.stderr) ? "ended" : "error";
}

/**
 * Sampling loop. Always ends with exactly one END line. Returns the reason and the number of samples written.
 * Before the container is first seen, a failing exec is retried until appearMs (the container may still be
 * starting), but a Docker error or timeout stops at once.
 */
export function runSampler(d: SamplerDeps, l: SamplerLimits): { reason: string; samples: number } {
  const start = d.now();
  let seen = false, samples = 0;
  const put = (text: string) => d.write(d.secret ? redactText(text, d.secret).text : text);
  const end = (reason: string) => { put(`END ${new Date(d.now()).toISOString()} ${reason}\n`); return { reason, samples }; };
  for (;;) {
    const t = d.now();
    if (t - start >= l.maxMs) return end("time limit");
    const r = d.exec();
    if (r.timedOut) return end("docker exec timeout");
    if (r.status === 0) {
      if (!validPs(r.stdout)) return end("invalid ps output");
      seen = true; samples++;
      put(`SAMPLE ${new Date(t).toISOString()}\n${r.stdout.endsWith("\n") ? r.stdout : r.stdout + "\n"}`);
    } else {
      const s = containerState(d.inspect());
      if (s === "timeout") return end("docker inspect timeout");
      if (s === "error") return end("docker error");
      if (seen) return end(s === "ended" ? END_COMPLETE : "docker error"); // exec failed while the container is still there
      if (s === "present" && d.now() - start >= l.appearMs) return end("docker error");
      if (s === "ended" && d.now() - start >= l.appearMs) return end("container never appeared");
    }
    d.sleep(l.intervalMs);
  }
}

if (process.argv[1]?.replaceAll("\\", "/").endsWith("harness/cli/proc-sampler.ts")) {
  const [name, out, ...rest] = process.argv.slice(2);
  const opt = (n: string, dflt: number) => (rest.includes(n) ? Number(rest[rest.indexOf(n) + 1]) : dflt);
  if (!name || !out || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(name)) { console.error("usage: proc-sampler.ts <container-name> <out-file> [--max-seconds N] [--appear-seconds N]"); process.exit(2); }
  const secret = rest.includes("--secret-env") ? (process.env[SAMPLER_SECRET_ENV] ?? "") : null;
  delete process.env[SAMPLER_SECRET_ENV];
  if (secret !== null && secret.length < 20) { console.error("--secret-env: no usable secret in the environment"); process.exit(2); }
  const docker = (args: string[]): DockerReply => {
    const p = spawnSync("docker", args, { encoding: "utf8", timeout: 10_000, maxBuffer: 16 << 20, env: process.env });
    return { status: p.status, stdout: String(p.stdout ?? ""), stderr: String(p.stderr ?? ""), timedOut: (p.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT" };
  };
  const wait = new Int32Array(new SharedArrayBuffer(4));
  const r = runSampler({
    exec: () => docker(["exec", name, "ps", "-o", "pid,ppid,user,args"]),
    inspect: () => docker(["inspect", name, "--format", "{{.State.Status}}"]),
    now: () => Date.now(),
    sleep: (ms) => { Atomics.wait(wait, 0, 0, ms); },
    write: (s) => appendFileSync(out, s),
    secret,
  }, { intervalMs: 1000, appearMs: opt("--appear-seconds", 60) * 1000, maxMs: opt("--max-seconds", 1800) * 1000 });
  process.exit(r.reason === END_COMPLETE ? 0 : 1);
}
