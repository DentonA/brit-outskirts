// Harness configuration: schema and loader. Technology-neutral (core).
import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { z } from "zod";

const globs = z.array(z.string().min(1));
const role = z.strictObject({ write: z.array(z.string()), read: z.array(z.string()) });

export const harnessConfig = z.strictObject({
  version: z.literal(1),
  identities: z.strictObject({ owner: z.string().min(1), agents: z.array(z.string()) }),
  paths: z.strictObject({ tcb: globs, implementation: globs, docs: globs, forbidden: globs }),
  tcbEntrypoints: globs,
  sutBoundary: globs,
  roles: z.record(z.string(), role),
  contextPackage: z.strictObject({ include: globs, deny: globs }),
});
export type HarnessConfig = z.infer<typeof harnessConfig>;

export function loadConfig(file = "harness.yaml"): HarnessConfig {
  return parseConfig(readFileSync(file, "utf8"));
}

export function parseConfig(source: string): HarnessConfig {
  return harnessConfig.parse(parse(source));
}

/** Minimal glob: `**` spans directories, `*` and `?` stay within one segment, `{a,b}` alternates. */
export function globToRegExp(glob: string): RegExp {
  let out = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]!;
    if (c === "*" && glob[i + 1] === "*") {
      const slash = glob[i + 2] === "/";
      out += slash ? "(?:.*/)?" : ".*";
      i += slash ? 2 : 1;
    } else if (c === "*") out += "[^/]*";
    else if (c === "?") out += "[^/]";
    else if (c === "{") {
      const end = glob.indexOf("}", i);
      if (end < 0) throw new Error("Unclosed brace in glob " + glob);
      out += "(?:" + glob.slice(i + 1, end).split(",").map(escape).join("|") + ")";
      i = end;
    } else out += escape(c);
  }
  return new RegExp("^" + out + "$");
}
const escape = (s: string) => s.replace(/[.+^$()|[\]\\]/g, "\\$&");

export function matchesAny(path: string, patterns: readonly string[]) {
  return patterns.some((p) => globToRegExp(p).test(path));
}
