import type { Stack } from "@mark1russell7/system-stack";
import { formErrors, stackSchema } from "@mark1russell7/system-stack/schema";
import { z } from "zod";
import type { HostUse } from "./health/gate.ts";
import { HEALTH_SCHEMA, type HealthLayer, type HostHealth, type KernelLogRead } from "./health/layer.ts";
import { FEED_SCHEMA, type FeedLayer, type FeedRead } from "./layer.ts";

// The zod schemas of a feed layer and of its reads, and the read of their JSON. This module is the entry `/schema` of the package.
// The root entry has no zod, so a page that only runs the gate gets no schema library.

const id = z.string().min(1);

const feed = z.strictObject({
  id,
  name: z.string().optional(),
  kinds: z.array(id).min(1).readonly(),
  scope: id.optional(),
  days: z.number(),
  complete: z.boolean().optional(),
});

const key = z.strictObject({
  feed: id,
  key: id,
  part: id,
});

const ignore = z.strictObject({
  feed: id,
  key: id,
  reason: z.string().min(1),
  until: z.string().optional(),
});

/**
 * The schema of a feed layer. It examines the form of the record: the fields, their types and the finite numbers.
 * It refuses a field that the format does not have. `checkFeeds` examines the meaning of a layer with a correct form.
 */
export const feedSchema: z.ZodType<FeedLayer> = z.strictObject({
  schema: z.literal(FEED_SCHEMA),
  feeds: z.array(feed).readonly(),
  keys: z.array(key).readonly().optional(),
  ignores: z.array(ignore).readonly().optional(),
});

/** The schema of a list of reads, for example the JSON file that a program of the feeds writes. A read has only names. */
export const feedReadsSchema: z.ZodType<readonly FeedRead[]> = z
  .array(
    z.strictObject({
      feed: id,
      date: z.string(),
      keys: z.array(id).readonly(),
    }),
  )
  .readonly();

/** The result of the read of a feed layer: the layer, or the faults of its form. */
export type FeedParse = { readonly ok: true; readonly layer: FeedLayer } | { readonly ok: false; readonly errors: readonly string[] };

/** The result of the read of a list of reads: the reads, or the faults of their form. */
export type FeedReadsParse = { readonly ok: true; readonly reads: readonly FeedRead[] } | { readonly ok: false; readonly errors: readonly string[] };

/**
 * This function reads the JSON of a feed layer. It gives the layer, or the faults of its form.
 * Each fault names its place in the record, for example `feeds.0.kinds`.
 */
export function parseFeeds(value: unknown): FeedParse {
  const read = feedSchema.safeParse(value);
  if (read.success) return { ok: true, layer: read.data };
  return { ok: false, errors: formErrors(FEED_SCHEMA, read.error.issues) };
}

/**
 * This function reads the JSON of a list of reads. It gives the reads, or the faults of their form.
 * Each fault names its place in the list, for example `0.keys.2`.
 */
export function parseFeedReads(value: unknown): FeedReadsParse {
  const read = feedReadsSchema.safeParse(value);
  if (read.success) return { ok: true, reads: read.data };
  return { ok: false, errors: formErrors("feed reads", read.error.issues) };
}

const count = z.number().int().min(0);

/** The schema of a read of a kernel log. */
export const kernelLogSchema: z.ZodType<KernelLogRead> = z.strictObject({
  at: z.string(),
  hours: z.number(),
  lines: count,
  segfaults: count,
  machineChecks: count,
  edac: count,
});

/** The schema of the health record of one host. */
export const hostHealthSchema: z.ZodType<HostHealth> = z.strictObject({
  host: id,
  memoryTest: z.strictObject({ date: z.string(), result: z.enum(["pass", "fail"]), tool: id.optional() }).optional(),
  kernelLog: kernelLogSchema.optional(),
});

/** The schema of a health layer. It refuses a field that the format does not have. */
export const healthSchema: z.ZodType<HealthLayer> = z.strictObject({
  schema: z.literal(HEALTH_SCHEMA),
  hosts: z.array(hostHealthSchema).readonly(),
});

/** The result of the read of a health layer: the layer, or the faults of its form. */
export type HealthParse = { readonly ok: true; readonly layer: HealthLayer } | { readonly ok: false; readonly errors: readonly string[] };

/** This function reads the JSON of a health layer. It gives the layer, or the faults of its form. */
export function parseHealth(value: unknown): HealthParse {
  const read = healthSchema.safeParse(value);
  if (read.success) return { ok: true, layer: read.data };
  return { ok: false, errors: formErrors(HEALTH_SCHEMA, read.error.issues) };
}

/** The input of the procedure `stack.host.probe`. */
export interface HostProbeInput {
  /** The `id` of the part of the host. */
  readonly host: string;
  /** The SSH destination of the host, for example `root@host-a`. With no value, the probe reads the computer that it runs on. */
  readonly ssh?: string | undefined;
  /** The time limit of the read, in milliseconds. The default is 60000. */
  readonly timeout?: number | undefined;
}

/** The schema of the input of `stack.host.probe`. An SSH destination that starts with `-` is refused, because `ssh` reads it as an option. */
export const hostProbeInputSchema: z.ZodType<HostProbeInput> = z.strictObject({
  host: id.describe("The id of the part of the host"),
  ssh: z
    .string()
    .regex(/^[A-Za-z0-9_][A-Za-z0-9_.@:-]*$/)
    .optional()
    .describe("The SSH destination of the host. With no value, the probe reads the computer that it runs on"),
  timeout: z.number().int().positive().optional().describe("The time limit of the read, in milliseconds (default: 60000)"),
});

/** The fields of the limits of the gate that a call can give. */
export interface HostLimitsInput {
  /** The largest age of the read of the kernel log, in minutes. */
  readonly logMinutes?: number | undefined;
  /** The largest age of the memory test, in days. */
  readonly memoryDays?: number | undefined;
}

const limits = {
  logMinutes: z.number().min(0).optional().describe("The largest age of the read of the kernel log, in minutes (default: 60)"),
  memoryDays: z.number().min(0).optional().describe("The largest age of the memory test, in days (default: no limit)"),
};

/** The input of the procedure `stack.host.admit`. */
export interface HostAdmitInput extends HostLimitsInput {
  /** The stack, with its layer `health/1`. */
  readonly stack: Stack;
  readonly host: string;
  readonly use: HostUse;
  /** A new read of the kernel log, for example from `stack.host.probe`. It takes the place of the read of the layer. */
  readonly kernelLog?: KernelLogRead | undefined;
}

/** The schema of the input of `stack.host.admit`. */
export const hostAdmitInputSchema: z.ZodType<HostAdmitInput> = z.strictObject({
  stack: stackSchema.describe("The stack, with its layer health/1"),
  host: id.describe("The id of the part of the host"),
  use: z.enum(["copy", "work"]).describe("The use of the host: a copy of data, or a program of work"),
  kernelLog: kernelLogSchema.optional().describe("A new read of the kernel log, in place of the read of the layer"),
  ...limits,
});

/** The output of the procedure `stack.host.admit`: the host that passed, with its record. */
export interface HostAdmitOutput {
  readonly host: string;
  readonly use: HostUse;
  readonly record: HostHealth;
}

/** The schema of the output of `stack.host.admit`. */
export const hostAdmitOutputSchema: z.ZodType<HostAdmitOutput> = z.strictObject({ host: id, use: z.enum(["copy", "work"]), record: hostHealthSchema });

/** The input of the procedure `stack.host.healthy`. */
export interface HostHealthyInput extends HostLimitsInput {
  readonly stack: Stack;
}

/** The schema of the input of `stack.host.healthy`. */
export const hostHealthyInputSchema: z.ZodType<HostHealthyInput> = z.strictObject({ stack: stackSchema.describe("The stack, with its layer health/1"), ...limits });

/** The output of the procedure `stack.host.healthy`. */
export interface HostHealthyOutput {
  /** The `id` of each host that passes the gate. */
  readonly hosts: readonly string[];
}

/** The schema of the output of `stack.host.healthy`. */
export const hostHealthyOutputSchema: z.ZodType<HostHealthyOutput> = z.strictObject({ hosts: z.array(id).readonly() });
