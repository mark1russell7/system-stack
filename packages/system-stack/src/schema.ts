import { z } from "zod";
import { FAULT_LEVELS } from "./check.ts";
import { KNOWN_SCHEMA, type KnownFault, type KnownList } from "./known.ts";
import { REACH_SCHEMA, type ReachRule, type ReachRules } from "./reach.ts";
import { STACK_SCHEMA, type Need, type Part, type Stack } from "./stack.ts";

// The zod schema of a stack document, and the read of its JSON. This module is the entry `/schema` of the package.
// The root entry has no zod, so a page that only evaluates queries gets no schema library.

const id = z.string().min(1);

/** The schema of a need: the `id` of a part, a list with `all`, or a list with `any` and a count. */
export const needSchema: z.ZodType<Need> = z.lazy(() =>
  z.union([id, z.strictObject({ all: z.array(needSchema).readonly() }), z.strictObject({ any: z.array(needSchema).readonly(), count: z.number().optional() })]),
);

/** The schema of a part. It refuses a field that the format does not have. */
export const partSchema: z.ZodType<Part> = z.strictObject({
  id,
  kind: z.string().min(1),
  name: z.string().optional(),
  needs: z.array(needSchema).readonly().optional(),
  owner: id.optional(),
});

/**
 * The schema of a stack document. It examines the form of the record: the fields and their types.
 * It refuses a field that the format does not have. `checkStack` examines the meaning of a stack with a correct form.
 */
export const stackSchema: z.ZodType<Stack> = z.strictObject({
  schema: z.literal(STACK_SCHEMA),
  parts: z.array(partSchema).readonly(),
  layers: z.record(z.string(), z.unknown()).readonly().optional(),
});

/** The result of the read of a stack document: the stack, or the faults of its form. */
export type StackParse = RecordParse<"stack", Stack>;

/**
 * This function gives the faults of the form of a record as texts. Each text names the place of the fault, for example `parts.0.id`.
 * An add-on uses it for the read of its layer, so each fault of form has one wording.
 */
export function formErrors(name: string, issues: readonly { readonly path: readonly PropertyKey[]; readonly message: string }[]): string[] {
  return issues.map((issue) => {
    const place = issue.path.length === 0 ? "the record" : `"${issue.path.map(String).join(".")}"`;
    return `The record "${name}" has a fault at ${place}: ${issue.message}`;
  });
}

/** The result of the read of a record: the value in the field `Field`, or the faults of its form. */
export type RecordParse<Field extends string, Value> = ({ readonly ok: true } & { readonly [Name in Field]: Value }) | { readonly ok: false; readonly errors: readonly string[] };

/**
 * This function makes the reader of a record from its schema. A layer of a stack, a list of reads and a plan are such records.
 *
 * - `name` is the name of the record in the text of each fault, for example `spend/1`.
 * - `field` is the field of the result with the value, for example `layer`.
 *
 * The reader does not throw for a wrong value: it gives each fault with its place, for example `services.0.part`.
 */
export function recordReader<Field extends string, Value>(name: string, field: Field, schema: z.ZodType<Value>): (value: unknown) => RecordParse<Field, Value> {
  return (value) => {
    const read = schema.safeParse(value);
    if (!read.success) return { ok: false, errors: formErrors(name, read.error.issues) };
    return { ok: true, [field]: read.data } as RecordParse<Field, Value>;
  };
}

/** This function reads the JSON of a stack document. It gives the stack, or the faults of its form. */
export const parseStack: (value: unknown) => StackParse = recordReader(STACK_SCHEMA, "stack", stackSchema);

/** The schema of a known fault. It refuses a field that the format does not have. */
export const knownFaultSchema: z.ZodType<KnownFault> = z.strictObject({
  code: z.string().min(1),
  at: id,
  other: id.optional(),
  reason: z.string().min(1),
  until: z.string(),
});

/** The schema of a list of known faults. `holdKnown` examines the dates and the matches. */
export const knownListSchema: z.ZodType<KnownList> = z.strictObject({
  schema: z.literal(KNOWN_SCHEMA),
  known: z.array(knownFaultSchema).readonly(),
});

/** The result of the read of a list of known faults: the list, or the faults of its form. */
export type KnownParse = RecordParse<"list", KnownList>;

/** This function reads the JSON of a list of known faults. It gives the list, or the faults of its form. */
export const parseKnown: (value: unknown) => KnownParse = recordReader(KNOWN_SCHEMA, "list", knownListSchema);

/** The schema of a reach rule. A layer is one kind, or a list of one or more kinds. */
export const reachRuleSchema: z.ZodType<ReachRule> = z.strictObject({
  kind: id,
  reaches: z.array(z.union([id, z.array(id).min(1).readonly()])).readonly(),
  level: z.enum(FAULT_LEVELS).optional(),
  reason: z.string().min(1).optional(),
});

/** The schema of a list of reach rules. */
export const reachRulesSchema: z.ZodType<ReachRules> = z.strictObject({
  schema: z.literal(REACH_SCHEMA),
  rules: z.array(reachRuleSchema).readonly(),
});

/** The result of the read of a list of reach rules: the list, or the faults of its form. */
export type ReachParse = RecordParse<"rules", ReachRules>;

/** This function reads a list of reach rules from a value of JSON. */
export const parseReach: (value: unknown) => ReachParse = recordReader(REACH_SCHEMA, "rules", reachRulesSchema);
