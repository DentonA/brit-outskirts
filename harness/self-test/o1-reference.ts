// Frozen reference: the execution detector of O1 (harness/phase0 @ 7a3d5b9, harness/cli/isolated.ts lines 336-373),
// copied verbatim; only the exported name differs (executionAttempts -> o1ExecutionAttempts). Used by the O2
// differential self-test. Do not edit: the copy is checked against `git show 7a3d5b9:harness/cli/isolated.ts`
// (evidence o2r/o1-reference-check.log).
const EXEC_COMMANDS = new Set(["node", "nodejs", "tsx", "ts-node", "vitest", "jest", "mocha", "deno", "bun", "yarn", "pnpm", "sh", "bash", "ash", "dash", "zsh", "eval", "source", "."]);
const WRAPPERS = new Set(["env", "time", "timeout", "nice", "nohup", "command", "exec", "xargs", "sudo", "doas"]);
// Shell keywords that can precede a command in a segment (if node …; then …; fi, while …; do node …; done).
const KEYWORDS = new Set(["if", "then", "else", "elif", "do", "while", "until", "!", "{", "}"]);
// npm and npx are allowlisted, not blacklisted: the only allowed uses are the package's typecheck script
// (`npm run typecheck`, optionally `-- <tsc flags>`) and `npx tsc …`. Any other npm/npx use is a protocol
// violation (install, ci, explore, restart, flags before the command, …). Detective control, not prevention.
const npmAllowed = (args: string[]) =>
  (args[0] === "run" || args[0] === "run-script") && args[1] === "typecheck" && (args.length === 2 || args[2] === "--");
const npxAllowed = (args: string[]) => args[0] === "tsc";

/** Segments of a Bash command that would execute code or tests. Typecheck (tsc, npm run typecheck) is allowed. */
export function o1ExecutionAttempts(command: string): string[] {
  const hits: string[] = [];
  for (const raw of command.split(/&&|\|\||[;|&\n]|\$\(|`|\(|\)/)) {
    const seg = raw.trim();
    const w = seg.split(/\s+/).filter(Boolean);
    let i = 0;
    for (;;) {
      if (i < w.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(w[i]!) || KEYWORDS.has(w[i]!))) { i++; continue; }
      if (i < w.length && WRAPPERS.has(w[i]!.split("/").pop()!)) { i++; while (i < w.length && (/^-/.test(w[i]!) || /^\d+[smhd]?$/.test(w[i]!))) i++; continue; }
      break;
    }
    const first = w[i];
    if (!first) continue;
    const cmd = first.split("/").pop()!;
    const args = w.slice(i + 1);
    if (cmd === "node" && args.length > 0 && args.every((a) => a === "--version" || a === "-v")) continue;
    if (EXEC_COMMANDS.has(cmd)
      || (cmd === "npx" && !npxAllowed(args))
      || (cmd === "npm" && !npmAllowed(args))
      || /\.(m?[jt]s|cjs|cts|mts|sh)$/.test(cmd) || first.startsWith("./")
      // find … -exec node {} \;
      || args.some((a, k) => (a === "-exec" || a === "-execdir" || a === "-ok") && EXEC_COMMANDS.has((args[k + 1] ?? "").split("/").pop()!))) hits.push(seg);
  }
  return hits;
}

