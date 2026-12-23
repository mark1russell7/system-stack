import { formErrors, needSchema } from "@mark1russell7/system-stack/schema";
import { z } from "zod";
import { LAB_READ_SCHEMA, type LabRead } from "./lab.ts";
import { RISK_SCHEMA, type RiskLayer } from "./layer.ts";
import { CHANCE_METHODS, CHANCE_UNITS, CHANCES_READ_SCHEMA, type ChancesRead } from "./measured.ts";

// The zod schema of a risk layer, and the read of its JSON. This module is the entry `/schema` of the package.
// The root entry has no zod, so a page that only runs the queries gets no schema library.

const id = z.string().min(1);

const goal = z.strictObject({
  part: id,
  survives: z.number(),
  chance: z.number().optional(),
  within: z.number().optional(),
  hazard: z.number().optional(),
});

const point = z.strictObject({
  within: z.number(),
  chance: z.number(),
});

const chance = z.strictObject({
  part: id,
  works: z.number(),
  low: z.number().optional(),
  high: z.number().optional(),
  source: z.string().optional(),
  license: z.string().min(1).optional(),
  wait: z.number().optional(),
  delay: z.array(point).readonly().optional(),
});

const kind = z.strictObject({
  kind: id,
  works: z.number(),
  low: z.number().optional(),
  high: z.number().optional(),
  source: z.string().min(1),
  license: z.string().min(1).optional(),
  wait: z.number().optional(),
  delay: z.array(point).readonly().optional(),
});

const accepted = z.strictObject({
  part: id,
  stop: z.array(id).readonly(),
  reason: z.string().min(1),
  until: z.string().optional(),
});

const path = z.strictObject({
  id,
  for: id,
  needs: z.array(needSchema).readonly(),
  cost: z.number().optional(),
  capacity: z.number().optional(),
  delay: z.array(point).readonly().optional(),
  timeout: z.number().optional(),
  source: z.string().optional(),
});

/**
 * The schema of a risk layer. It examines the form of the record: the fields, their types and the finite numbers.
 * It refuses a field that the format does not have. `checkRisk` examines the meaning of a layer with a correct form.
 */
export const riskSchema: z.ZodType<RiskLayer> = z.strictObject({
  schema: z.literal(RISK_SCHEMA),
  goals: z.array(goal).readonly(),
  chances: z.array(chance).readonly().optional(),
  kinds: z.array(kind).readonly().optional(),
  accepted: z.array(accepted).readonly().optional(),
  paths: z.array(path).readonly().optional(),
});

/** The result of the read of a risk layer: the layer, or the faults of its form. */
export type RiskParse = { readonly ok: true; readonly layer: RiskLayer } | { readonly ok: false; readonly errors: readonly string[] };

/**
 * This function reads the JSON of a risk layer. It gives the layer, or the faults of its form.
 * Each fault names its place in the record, for example `goals.0.part`.
 */
export function parseRisk(value: unknown): RiskParse {
  const read = riskSchema.safeParse(value);
  if (read.success) return { ok: true, layer: read.data };
  return { ok: false, errors: formErrors(RISK_SCHEMA, read.error.issues) };
}

const measured = z.strictObject({
  part: id,
  works: z.number().min(0).max(1),
  mean: z.number().min(0).max(1),
  successes: z.number().int().min(0),
  trials: z.number().int().min(1),
  unit: z.enum(CHANCE_UNITS),
  from: z.iso.datetime({ offset: true }),
  to: z.iso.datetime({ offset: true }),
  method: z.enum(CHANCE_METHODS),
  source: z.string().min(1),
});

/**
 * The schema of a read of measured chances (`chances-read/1`). It examines the form of each chance and `successes` of 0
 * to `trials`. It also examines a window with `from` before `to`, and one chance or none for each part. `measuredFaults` examines the
 * interval of each chance and the age of the read.
 */
export const chancesReadSchema: z.ZodType<ChancesRead> = z
  .strictObject({
    schema: z.literal(CHANCES_READ_SCHEMA),
    date: z.iso.date(),
    reader: z.string().min(1),
    chances: z.array(measured).readonly(),
  })
  .superRefine((read, context) => {
    const seen = new Set<string>();
    read.chances.forEach((chance, index) => {
      if (chance.successes > chance.trials) context.addIssue({ code: "custom", path: ["chances", index, "successes"], message: `The part ${chance.part} has more successes than trials.` });
      if (!(Date.parse(chance.from) < Date.parse(chance.to))) context.addIssue({ code: "custom", path: ["chances", index, "to"], message: `The window of the part ${chance.part} does not end after its start.` });
      if (seen.has(chance.part)) context.addIssue({ code: "custom", path: ["chances", index, "part"], message: `The part ${chance.part} has two chances.` });
      seen.add(chance.part);
    });
  });

/** The result of the read of measured chances: the read, or the faults of its form. */
export type ChancesReadParse = { readonly ok: true; readonly read: ChancesRead } | { readonly ok: false; readonly errors: readonly string[] };

/** This function reads the JSON of a read of measured chances. It gives the read, or the faults of its form. */
export function parseChancesRead(value: unknown): ChancesReadParse {
  const read = chancesReadSchema.safeParse(value);
  if (read.success) return { ok: true, read: read.data };
  return { ok: false, errors: formErrors(CHANCES_READ_SCHEMA, read.error.issues) };
}

const labRun = z.strictObject({
  part: id,
  cut: id,
  times: z.array(z.number().min(0).nullable()).min(1).readonly(),
  source: z.string().min(1),
});

/**
 * The schema of a read of lab runs (`lab-read/1`). It examines the form of each record, one time or more in each record,
 * and one record or none for each goal and cut. `labFaults` holds the read against the records.
 */
export const labReadSchema: z.ZodType<LabRead> = z
  .strictObject({
    schema: z.literal(LAB_READ_SCHEMA),
    date: z.iso.date(),
    reader: z.string().min(1),
    runs: z.array(labRun).readonly(),
  })
  .superRefine((read, context) => {
    const seen = new Set<string>();
    read.runs.forEach((run, index) => {
      const key = JSON.stringify([run.part, run.cut]);
      if (seen.has(key)) context.addIssue({ code: "custom", path: ["runs", index], message: `The cut of ${run.cut} for ${run.part} has two records.` });
      seen.add(key);
    });
  });

/** The result of the read of lab runs: the read, or the faults of its form. */
export type LabReadParse = { readonly ok: true; readonly read: LabRead } | { readonly ok: false; readonly errors: readonly string[] };

/** This function reads the JSON of a read of lab runs. It gives the read, or the faults of its form. */
export function parseLabRead(value: unknown): LabReadParse {
  const read = labReadSchema.safeParse(value);
  if (read.success) return { ok: true, read: read.data };
  return { ok: false, errors: formErrors(LAB_READ_SCHEMA, read.error.issues) };
}
