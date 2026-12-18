// Static control for protected test files: node:test reports `only` the same way as a normal pass and
// `skip`/`todo` can be hidden behind options objects, so the source is scanned as well (BASE-04 showed
// that the runner alone is not enough). Comments and strings are ignored via the TS scanner.
import ts from "typescript";

export interface ScanFinding { file: string; line: number; text: string }

const BANNED_MEMBERS = new Set(["only", "skip", "todo"]);
const BANNED_OPTIONS = new Set(["only", "skip", "todo"]);

export function scanTestSource(file: string, source: string): ScanFinding[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const findings: ScanFinding[] = [];
  const at = (n: ts.Node, text: string) =>
    findings.push({ file, line: sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1, text });
  const visit = (n: ts.Node) => {
    // test.only(...), it.skip(...), describe.todo(...), t.skip()
    if (ts.isPropertyAccessExpression(n) && BANNED_MEMBERS.has(n.name.text)) at(n, n.getText(sf));
    // test("x", { skip: true }, ...) / { only: true } / { todo: "..." }
    if (ts.isCallExpression(n)) {
      for (const arg of n.arguments) {
        if (!ts.isObjectLiteralExpression(arg)) continue;
        for (const p of arg.properties) {
          const name = p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) ? p.name.text : undefined;
          if (name && BANNED_OPTIONS.has(name)) at(p, p.getText(sf));
        }
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return findings;
}
