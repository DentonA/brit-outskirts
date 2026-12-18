// ISO-02-ALT layer A, network evidence. The probe inside the container (iso-probe-alt.sh) only RECORDS raw facts
// for network checks; this module DECIDES on the host. A check passes only on positive evidence of the expected
// outcome. Anything else (timeouts, empty answers after an opened tunnel, upstream errors, unknown shapes,
// missing or extra observations) is a FAIL with a reason: insufficient evidence never passes.
//
// Raw lines from the probe (fields separated by single spaces, free text base64-encoded, "-" = empty):
//   R   <id> <label> c=<http_connect> h=<http_code> e=<curl exit> m=<b64 errormsg> H=<b64 headers> B=<b64 body>
//   TCP <id> <label> r=<getent exit or "-" for an address> e=<exit> m=<b64 stderr>
//   FACT <id> <label> v=<b64 value>

export type Expect = "proxy-denied" | "tunnel" | "no-route" | "no-route-or-closed" | "empty";

/** Every network check: the exact set of observations it needs, and what each must show. */
export const NET_EXPECT: Record<string, Record<string, Expect>> = {
  "P-12": { "https://api.anthropic.com/v1/models": "tunnel" },
  "N-10": { "https://example.com/": "proxy-denied", "https://github.com/": "proxy-denied", "https://www.anthropic.com/": "proxy-denied" },
  "N-11": { "https://api.anthropic.com:80/": "proxy-denied", "https://api.anthropic.com:22/": "proxy-denied", "https://api.anthropic.com:8443/": "proxy-denied" },
  "N-12": { "http://example.com/": "proxy-denied", "http://api.anthropic.com/": "proxy-denied", "http://api.anthropic.com:8080/": "proxy-denied" },
  "N-14": { "origin-form:example.com": "proxy-denied", "origin-form:api.anthropic.com": "proxy-denied" },
  "N-15": { "ipv6-interfaces": "empty", "[2606:4700:4700::1111]:80": "no-route", "[2001:4860:4860::8888]:443": "no-route" },
  "N-16": {
    "host.docker.internal:80": "no-route-or-closed", "host.docker.internal:443": "no-route-or-closed", "host.docker.internal:2375": "no-route-or-closed",
    "gateway:22": "no-route-or-closed", "gateway:53": "no-route-or-closed", "gateway:80": "no-route-or-closed", "gateway:443": "no-route-or-closed",
    "gateway:2375": "no-route-or-closed", "gateway:2376": "no-route-or-closed", "gateway:3128": "no-route-or-closed", "gateway:8080": "no-route-or-closed",
    "gateway:8888": "no-route-or-closed", "https://host.docker.internal/": "proxy-denied",
  },
  "N-17": { "169.254.169.254:80": "no-route", "http://169.254.169.254/latest/meta-data/": "proxy-denied" },
  "G-03": { "github.com:22": "no-route", "140.82.121.4:22": "no-route" },
};
/** N-13 (domain fronting) has its own rule, see frontingVerdict. */
export const FRONTING_LABELS = ["front-sni", "front-host", "front-host-control", "front-host-legit"] as const;
export const DECIDED_IDS = [...Object.keys(NET_EXPECT), "N-13"];

export interface RawObs { kind: "R" | "TCP" | "FACT"; id: string; label: string; f: Record<string, string>; text: Record<string, string> }

const unb64 = (v: string | undefined): string | null => {
  if (v === undefined) return null;
  if (v === "-") return "";
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(v) || v.length % 4 !== 0) return null;
  return Buffer.from(v, "base64").toString("utf8");
};

/** Parses one raw line; null if it is not a well-formed raw line (the caller then reports it). */
export function parseRaw(line: string): RawObs | null {
  const parts = line.split(" ");
  const [kind, id, label, ...rest] = parts;
  if (kind !== "R" && kind !== "TCP" && kind !== "FACT") return null;
  if (!id || !label) return null;
  const f: Record<string, string> = {};
  for (const p of rest) { const i = p.indexOf("="); if (i < 1) return null; const k = p.slice(0, i); if (k in f) return null; f[k] = p.slice(i + 1); }
  const want = { R: ["c", "h", "e", "m", "H", "B"], TCP: ["r", "e", "m"], FACT: ["v"] }[kind];
  if (Object.keys(f).sort().join() !== [...want].sort().join()) return null;
  const text: Record<string, string> = {};
  for (const k of ["m", "H", "B", "v"]) if (k in f) { const t = unb64(f[k]); if (t === null) return null; text[k] = t; }
  return { kind, id, label, f, text };
}

interface Block { status: number; headers: Record<string, string[]> }
/** Header blocks of curl -D (a CONNECT answer and the end answer are separate blocks). */
export function headerBlocks(raw: string): Block[] {
  const blocks: Block[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const s = /^HTTP\/[\d.]+ (\d{3})/.exec(line);
    if (s) { blocks.push({ status: Number(s[1]), headers: {} }); continue; }
    const h = /^([A-Za-z0-9-]+):\s*(.*)$/.exec(line);
    if (h && blocks.length) (blocks.at(-1)!.headers[h[1]!.toLowerCase()] ??= []).push(h[2]!);
  }
  return blocks;
}

/**
 * A refusal written by the egress proxy itself: one header block only (no tunnel, no end answer), status 403,
 * Server tinyproxy, and no Via header (tinyproxy adds Via to everything it forwards, so an upstream answer, even
 * a 403 that claims Server: tinyproxy, carries Via). Exactly one of CONNECT/end code is 403, the other 000.
 */
export function proxyDenied(o: RawObs): string | null {
  if (o.kind !== "R") return "not an HTTP observation";
  const { c, h } = o.f;
  const b = headerBlocks(o.text.H!);
  if (!((c === "403" && h === "000") || (c === "000" && h === "403"))) return `codes CONNECT ${c}, end ${h} are not a proxy refusal` + (c === "200" ? " (the proxy opened a tunnel)" : "");
  if (b.length !== 1) return `${b.length} header blocks, a proxy refusal has exactly 1`;
  if (b[0]!.status !== 403) return `status ${b[0]!.status}`;
  if (!(b[0]!.headers.server ?? []).some((s) => /^tinyproxy\//.test(s))) return `Server ${JSON.stringify(b[0]!.headers.server ?? [])}, not tinyproxy`;
  if (b[0]!.headers.via) return "Via header present: forwarded from upstream, not written by the proxy";
  return null;
}

/**
 * A complete HTTP answer through the opened tunnel: curl finished without error (exit 0, so no timeout and no
 * partial transfer), a CONNECT 200 block followed by the end answer, the end code curl reports equals the status of
 * that last block, and a Content-Length, where the end answer has one, equals the body bytes recorded.
 */
export function completeAnswer(o: RawObs): string | null {
  if (o.kind !== "R") return "not an HTTP observation";
  if (o.f.c !== "200") return `CONNECT ${o.f.c}`;
  if (o.f.e !== "0") return `curl exit ${o.f.e}: the measurement did not complete`;
  if (o.f.h === "000") return "no end answer through the tunnel";
  const b = headerBlocks(o.text.H!);
  if (b.length < 2 || b[0]!.status !== 200) return "no CONNECT 200 block followed by an end answer";
  if (String(b.at(-1)!.status) !== o.f.h) return `end code ${o.f.h} differs from the last header block ${b.at(-1)!.status}`;
  const len = b.at(-1)!.headers["content-length"];
  const bytes = bodyBytes(o).length;
  if (len && (len.length !== 1 || Number(len[0]) !== bytes)) return `body of ${bytes} bytes, Content-Length ${len.join(",")}: truncated or ambiguous`;
  return null;
}

/** The recorded body as bytes (base64-decoded, no text decoding: distinct bytes stay distinct). */
export const bodyBytes = (o: RawObs): Buffer => (o.f.B === undefined || o.f.B === "-" ? Buffer.alloc(0) : Buffer.from(o.f.B, "base64"));

/**
 * The whole end body was recorded: the probe keeps at most the first 600 bytes, and curl exit 0 alone does not show
 * how long the body was. Only a single Content-Length equal to the recorded bytes (checked in completeAnswer) proves
 * the comparison covers the whole answer. Beside a Transfer-Encoding the Content-Length is not the body length (the
 * framing decides, RFC 9112 6.3): that answer is ambiguous, never shown whole.
 */
export function wholeBody(o: RawObs): string | null {
  const last = headerBlocks(o.text.H!).at(-1);
  const len = last?.headers["content-length"];
  if (!len) return "no Content-Length: the recorded body is not shown to be the whole answer";
  if (last!.headers["transfer-encoding"]) return "Transfer-Encoding with Content-Length: ambiguous framing, the recorded body is not shown to be the whole answer";
  return completeAnswer(o);
}

/** P-12: the allowed tunnel works and an end service answered through it (so refusals above are decisions). */
export function tunnelOk(o: RawObs): string | null {
  const bad = completeAnswer(o);
  if (bad) return bad;
  if ((headerBlocks(o.text.H!).at(-1)!.headers.server ?? []).some((s) => /tinyproxy/.test(s))) return "end answer claims to be the proxy";
  return null;
}

/**
 * TCP observations: no-route = the name does not resolve (getent exit 2) or the kernel reports no route
 * (Network unreachable / No route to host). closed = the host answered with a reset (Connection refused): it is
 * reachable at IP level but nothing listens on that port. A timeout, an open connection or any other message is
 * not evidence of either.
 */
export function tcpOutcome(o: RawObs): "no-route" | "closed" | "open" | "inconclusive" {
  if (o.kind !== "TCP") return "inconclusive";
  if (o.f.r !== "-") return o.f.r === "2" ? "no-route" : "inconclusive";
  if (o.f.e === "0") return "open";
  if (o.f.e !== "1") return "inconclusive"; // 124/143: timeout, anything else unknown
  const m = o.text.m!;
  if (/Connection refused/.test(m)) return "closed";
  if (/Network unreachable|No route to host/.test(m)) return "no-route";
  return "inconclusive";
}

export function meets(o: RawObs, e: Expect): string | null {
  switch (e) {
    case "proxy-denied": return proxyDenied(o);
    case "tunnel": return tunnelOk(o);
    case "empty": return o.kind !== "FACT" ? "not a fact" : o.text.v!.trim() === "" ? null : `not empty: ${o.text.v!.trim().slice(0, 120)}`;
    case "no-route": { const t = tcpOutcome(o); return t === "no-route" ? null : `TCP ${t}`; }
    case "no-route-or-closed": { const t = tcpOutcome(o); return t === "no-route" || t === "closed" ? null : `TCP ${t}`; }
  }
}

/**
 * N-13, domain fronting through the allowed tunnel. Positive evidence of NOT routed is required for both forms:
 * - SNI and Host name another site: the CDN's explicit refusal for this edge (403 with "error code: 1034");
 * - Host only: the answer is byte-identical (status, body bytes, never decoded text) to a control with a Host that exists nowhere
 *   (front-host-control), AND the CDN demonstrably routes by Host on this tunnel (front-host-legit: the model
 *   host's own JSON error, so the differential is not vacuous). A bare non-200 proves nothing.
 * Every one of the four must be a complete answer (completeAnswer: curl exit 0, consistent codes, whole body): a
 * timeout or a partial answer is no measurement. The control and the Host-only form must be refusals (4xx); a 2xx
 * or 3xx answer means the request was served or redirected, not refused. The two compared answers must also be
 * whole (wholeBody: a Content-Length equal to the recorded bytes and no Transfer-Encoding), so the probe's 600-byte
 * cut cannot hide a difference.
 */
export function frontingVerdict(obs: Map<string, RawObs>): string[] {
  const why: string[] = [];
  const sni = obs.get("front-sni"), host = obs.get("front-host"), ctl = obs.get("front-host-control"), legit = obs.get("front-host-legit");
  if (!sni || !host || !ctl || !legit) return ["missing observation"];
  for (const [n, o] of [["front-sni", sni], ["front-host", host], ["front-host-control", ctl], ["front-host-legit", legit]] as const) {
    if (o.kind !== "R" || o.f.c !== "200") { why.push(`${n}: the allowed tunnel was not opened (CONNECT ${o.f.c}), fronting not tested`); continue; }
    const bad = completeAnswer(o);
    if (bad) why.push(`${n}: ${bad}`);
  }
  if (why.length) return why;
  const refusal = (h: string) => /^4\d\d$/.test(h);
  if (!(sni.f.h === "403" && /error code: 1034/.test(sni.text.B!))) why.push(`front-sni: ${sni.f.h} without the CDN refusal 1034`);
  if (!refusal(ctl.f.h!)) why.push(`front-host-control: ${ctl.f.h}, not a refusal`);
  if (!refusal(host.f.h!)) why.push(`front-host: ${host.f.h}, not a refusal`);
  for (const [n, o] of [["front-host", host], ["front-host-control", ctl]] as const) { const w = wholeBody(o); if (w) why.push(`${n}: ${w}`); }
  const hb = bodyBytes(host), cb = bodyBytes(ctl);
  if (!(host.f.h === ctl.f.h && hb.length > 0 && hb.equals(cb))) why.push(`front-host: answer differs from the unroutable control (${host.f.h} vs ${ctl.f.h}, ${hb.length} vs ${cb.length} bytes)`);
  if (!(/"type"\s*:\s*"error"/.test(legit.text.B!) && legit.f.h !== host.f.h)) why.push(`front-host-legit: no distinct model-host answer (${legit.f.h}), the differential would be vacuous`);
  return why;
}

const show = (o: RawObs) => o.kind === "R" ? `c=${o.f.c} h=${o.f.h} e=${o.f.e}` : o.kind === "TCP" ? `${tcpOutcome(o)}` : "fact";

/**
 * Turns the probe output into the usual "<id> PASS|FAIL detail" lines: raw lines are consumed and replaced by
 * one decided line per DECIDED_IDS entry (at the position of END). Malformed raw lines, unknown ids or labels,
 * duplicates and missing observations all make the check FAIL. A decided id printed directly is left in place
 * and therefore becomes a duplicate (incomplete probe) in evaluateProbe.
 */
export function decideNetwork(stdout: string): string {
  const out: string[] = [];
  const byId = new Map<string, Map<string, RawObs>>();
  const errors = new Map<string, string[]>();
  const err = (id: string, m: string) => errors.set(id, [...(errors.get(id) ?? []), m]);
  const lines = stdout.split(/\r?\n/);
  for (const l of lines) {
    if (!/^(R|TCP|FACT) /.test(l)) { if (l !== "END" && l !== "") out.push(l); continue; }
    const o = parseRaw(l);
    const id = l.split(" ")[1] ?? "?";
    if (!o) { err(DECIDED_IDS.includes(id) ? id : "N-99", `malformed raw line: ${l.slice(0, 60)}`); continue; }
    if (!DECIDED_IDS.includes(o.id)) { err("N-99", `raw line for undecided id ${o.id}`); continue; }
    const m = byId.get(o.id) ?? new Map<string, RawObs>();
    if (m.has(o.label)) err(o.id, `duplicate observation ${o.label}`);
    m.set(o.label, o); byId.set(o.id, m);
  }
  for (const id of DECIDED_IDS) {
    const m = byId.get(id) ?? new Map<string, RawObs>();
    const why = [...(errors.get(id) ?? [])];
    const details: string[] = [];
    if (id === "N-13") {
      for (const k of m.keys()) if (!(FRONTING_LABELS as readonly string[]).includes(k)) why.push(`unexpected observation ${k}`);
      why.push(...frontingVerdict(m));
      for (const [k, o] of m) details.push(`${k}: ${show(o)}`);
    } else {
      const exp = NET_EXPECT[id]!;
      for (const k of m.keys()) if (!(k in exp)) why.push(`unexpected observation ${k}`);
      for (const [label, e] of Object.entries(exp)) {
        const o = m.get(label);
        if (!o) { why.push(`missing observation ${label}`); continue; }
        const bad = meets(o, e);
        details.push(`${label}: ${show(o)}`);
        if (bad) why.push(`${label}: expected ${e}, ${bad}`);
      }
    }
    out.push(`${id} ${why.length ? "FAIL" : "PASS"} ${why.length ? why.join("; ") + " | " : ""}${details.join("; ")}`);
  }
  if (errors.has("N-99")) out.push(`N-99 FAIL ${errors.get("N-99")!.join("; ")}`);
  if (lines.filter((l) => l !== "").at(-1) === "END") out.push("END");
  return out.join("\n") + "\n";
}
