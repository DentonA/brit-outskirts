// Claude Code PreToolUse guard for harness roles. COOPERATIVE control: it only stops an agent
// that uses Claude Code's own tools; it does not stop shell tricks, other agents or humans.
// Dependency-free on purpose: it also runs inside a Verification Context Package.
// Config: .harness-guard.json in the project dir (written by `npm run harness:worktree` or the
// context-package builder). Without it the guard allows everything and logs nothing.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";

const root = process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
const cfgFile = join(root, ".harness-guard.json");
if (!existsSync(cfgFile)) process.exit(0);

// Fail closed: a guard that crashes does not block the tool call, so unreadable config or input is a deny.
const denyNow = (reason) => {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: `harness guard: ${reason}` } }));
  process.exit(0);
};
/** @type {{ role: string, protectedWrite: string[], confineTo?: string, denyRead?: string[] }} */
let cfg, input;
try { cfg = JSON.parse(readFileSync(cfgFile, "utf8")); } catch { denyNow("unreadable .harness-guard.json"); }
try { input = JSON.parse(readFileSync(0, "utf8") || "{}"); } catch { denyNow("unreadable tool input"); }
const tool = input.tool_name ?? "";
const args = input.tool_input ?? {};

const toRegExp = (glob) => new RegExp("^" + glob.replace(/[.+^$()|[\]\\]/g, "\\$&")
  .replace(/\*\*\/?/g, "\u0000").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]").replace(/\u0000/g, ".*") + "$");
const matches = (rel, globs = []) => globs.some((g) => toRegExp(g).test(rel));
const rel = (p) => relative(root, resolve(root, p)).replaceAll("\\", "/");
const outside = (p) => { const r = rel(p); return r.startsWith("..") || isAbsolute(r); };

function decide() {
  const paths = [args.file_path, args.notebook_path, args.path].filter(Boolean);
  const writing = ["Edit", "Write", "MultiEdit", "NotebookEdit"].includes(tool);
  const reading = ["Read", "Glob", "Grep"].includes(tool);
  const confined = Boolean(cfg.confineTo);

  for (const p of paths) {
    if (confined && outside(p)) return `role ${cfg.role}: ${p} is outside the verification context package`;
    if (writing && matches(rel(p), cfg.protectedWrite)) return `role ${cfg.role}: ${rel(p)} is protected (TCB). Raise a dispute instead (harness/templates/dispute.md).`;
    if ((reading || writing) && matches(rel(p), cfg.denyRead)) return `role ${cfg.role}: ${rel(p)} is not readable in this role`;
  }
  if (tool === "Bash" || tool === "PowerShell") {
    const cmd = String(args.command ?? "");
    if (confined) {
      if (/\bgit\b/.test(cmd)) return `role ${cfg.role}: git is not available in the verification context`;
      if (/(^|[\s"'=])(\.\.[\\/]|[A-Za-z]:[\\/]|\/[a-z]\/|~[\\/])/.test(cmd)) return `role ${cfg.role}: paths outside the package are not allowed`;
      if (/\b(curl|wget|Invoke-WebRequest|gh)\b/.test(cmd)) return `role ${cfg.role}: network tools are not allowed`;
    }
    // Heuristic: a write-like command that names a protected path.
    const writeVerb = /(>|\bsed\s+-i|\btee\b|\bmv\b|\bcp\b|\bgit\s+(checkout|restore|apply|mv)|Set-Content|Out-File|Remove-Item|\bunlink\b|\btruncate\b)/;
    if (writeVerb.test(cmd)) {
      const named = (cmd.match(/[\w./\\-]+/g) ?? []).map((t) => t.replaceAll("\\", "/")).filter((t) => t.includes("/"));
      const hit = named.find((t) => matches(rel(t), cfg.protectedWrite));
      if (hit) return `role ${cfg.role}: shell command writes protected path ${hit}`;
    }
  }
  return null;
}

const reason = decide();
try {
  appendFileSync(join(root, ".harness-audit.jsonl"), JSON.stringify({
    ts: new Date().toISOString(), role: cfg.role, tool,
    target: args.file_path ?? args.notebook_path ?? args.path ?? args.pattern ?? String(args.command ?? "").slice(0, 300),
    decision: reason ? "deny" : "allow", reason,
  }) + "\n");
} catch { /* audit is best effort */ }

if (reason) {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: {
    hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason,
  } }));
}
process.exit(0);
