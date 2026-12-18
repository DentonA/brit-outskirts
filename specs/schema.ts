// Feature specification schema. Narrow on purpose (R4): rules, obligations, a functional model as
// tables, boundary example tables and an interaction matrix. No general given/when/then DSL.
import { z } from "zod";

const id = (prefix: string) => z.string().regex(new RegExp("^" + prefix));
const ruleId = z.string().regex(/^[A-Z]+-\d+$/);
const obligationId = z.string().regex(/^OBL-[A-Z]+-\d+$/);

export const rule = z.strictObject({
  id: ruleId,
  level: z.enum(["Node", "Chromium"]),
  statement: z.string().min(10),
  failure: z.string().min(10),             // observable failure case (R4: every rule has one)
  obligations: z.array(obligationId),      // may be empty only for Chromium rules covered by browser tests
});

export const obligation = z.strictObject({
  id: obligationId,
  rule: ruleId,
  kind: z.enum(["boundary", "frame", "composition", "path", "invariant", "transition", "compatibility"]),
  statement: z.string().min(10),
});

const cell = z.union([z.string(), z.number(), z.boolean(), z.null()]);
export const table = z.strictObject({
  id: id("T-"),
  title: z.string(),
  columns: z.array(z.string()).min(2),
  rows: z.array(z.array(cell)).min(1),
  obligations: z.array(obligationId).default([]),
});

export const interaction = z.strictObject({
  operation: z.string(),
  // impact on each tracked state/invariant: impact | no-impact | UNKNOWN, with a rationale
  cells: z.record(z.string(), z.strictObject({ effect: z.enum(["impact", "no-impact", "UNKNOWN"]), why: z.string().min(3) })),
});

export const question = z.strictObject({
  id: id("Q-"), text: z.string(), answer: z.string().optional(), answeredBy: z.string().optional(),
});

export const spec = z.strictObject({
  feature: z.string().regex(/^[A-Z][A-Z0-9]*$/),
  title: z.string(),
  version: z.int().positive(),
  status: z.enum(["draft", "challenged", "approved"]),
  provenance: z.enum(["retrospective", "prospective"]),
  contract: z.string().regex(/^[a-z][a-z0-9-]*$/),          // contracts/<contract>.d.ts and src/api/<contract>.ts
  data: z.record(z.string(), z.unknown()),                 // business data the oracle must use (never production constants)
  rules: z.array(rule).min(1),
  obligations: z.array(obligation),
  tables: z.array(table),                                  // decision / state / example tables (L1 examples are tables with obligations)
  interactions: z.strictObject({ tracked: z.array(z.string()).min(1), operations: z.array(interaction) }),
  gaps: z.array(z.strictObject({ id: id("GAP-"), text: z.string() })).default([]),
  openQuestions: z.array(question).default([]),
});
export type Spec = z.infer<typeof spec>;
