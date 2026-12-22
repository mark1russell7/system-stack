import { dayNumber, partsById, type Fault, type Stack } from "@mark1russell7/system-stack";
import type { HealthLayer, HostHealth, KernelLogRead, MemoryTest } from "./layer.ts";

// The gate of the health of a host. It refuses a host with no proof: no result is not a good result.

/** These are the codes of the faults of a health record. */
export const HEALTH_CODES: readonly [
  "health-host",
  "health-twice",
  "health-none",
  "memory-none",
  "memory-date",
  "memory-fail",
  "memory-old",
  "log-none",
  "log-time",
  "log-counts",
  "log-old",
  "log-window",
  "log-segfault",
  "log-machine-check",
  "log-edac",
] = [
  "health-host",
  "health-twice",
  "health-none",
  "memory-none",
  "memory-date",
  "memory-fail",
  "memory-old",
  "log-none",
  "log-time",
  "log-counts",
  "log-old",
  "log-window",
  "log-segfault",
  "log-machine-check",
  "log-edac",
];

/** A code of a fault of a health record. */
export type HealthCode = (typeof HEALTH_CODES)[number];

/** A fault of the health of a host. Its field `at` is the `id` of the host. */
export interface HealthFault extends Fault {
  readonly code: HealthCode;
}

/** The smallest window of a read of the kernel log, in hours. */
export const LOG_WINDOW_HOURS = 24;

/** The default largest age of a read of the kernel log, in minutes. */
export const LOG_AGE_MINUTES = 60;

/** The options of the gate. */
export interface HealthOptions {
  /** The time of the check, as an ISO time. The functions have no clock: the caller gives the time. */
  readonly now: string;
  /** The largest age of the read of the kernel log, in minutes. The default is `LOG_AGE_MINUTES`. */
  readonly logMinutes?: number | undefined;
  /** The largest age of the memory test, in days. With no value, a memory test has no end. */
  readonly memoryDays?: number | undefined;
}

const MINUTE = 60_000;
const DAY = 86_400_000;

/** The codes of a wrong record. The other codes tell that a correct record does not pass. */
const RECORD_CODES: ReadonlySet<HealthCode> = new Set<HealthCode>(["health-host", "health-twice", "memory-date", "log-time", "log-counts"]);

/** This function gives the time of the check in milliseconds. */
function nowTime(options: HealthOptions): number {
  const now = Date.parse(options.now);
  if (Number.isNaN(now)) throw new RangeError(`The time of the check "${options.now}" is not an ISO time.`);
  for (const [name, value] of [["logMinutes", options.logMinutes], ["memoryDays", options.memoryDays]] as const) {
    if (value !== undefined && !(value >= 0)) throw new RangeError(`The option ${name} is ${String(value)}, which is not a number from 0.`);
  }
  return now;
}

type Found = readonly [code: HealthCode, message: string];

/** This function gives the faults of the memory test of a host. */
function memoryFaults(test: MemoryTest | undefined, now: number, options: HealthOptions): Found[] {
  if (test === undefined) return [["memory-none", "has no memory test"]];
  const day = dayNumber(test.date);
  // A date has no time zone. Thus a test of today can have the date of tomorrow in UTC.
  const today = Math.floor(now / DAY);
  if (day === undefined || day > today + 1) return [["memory-date", `has a memory test with the date "${test.date}", which is not a date YYYY-MM-DD or is after the check`]];
  const faults: Found[] = [];
  if (test.result !== "pass") faults.push(["memory-fail", `failed its memory test of ${test.date}`]);
  if (options.memoryDays !== undefined && today - day > options.memoryDays) faults.push(["memory-old", `has a memory test of ${test.date}, and the largest age is ${String(options.memoryDays)} days`]);
  return faults;
}

/** The fields of a read that are counts. */
const COUNTS = ["lines", "segfaults", "machineChecks", "edac"] as const satisfies readonly (keyof KernelLogRead)[];

/** This function tells if a value is a whole number from 0. */
const isCount = (value: number): boolean => Number.isSafeInteger(value) && value >= 0;

/** This function gives the faults of the read of the kernel log of a host. */
function logFaults(read: KernelLogRead | undefined, now: number, options: HealthOptions): Found[] {
  if (read === undefined) return [["log-none", "has no read of its kernel log"]];
  const age = now - Date.parse(read.at);
  // The clocks of two computers are not equal, so a read can be 5 minutes after the check.
  if (Number.isNaN(age) || age < -5 * MINUTE) return [["log-time", `has a read of its kernel log with the time "${read.at}", which is not an ISO time or is after the check`]];
  if (!COUNTS.every((name) => isCount(read[name]))) return [["log-counts", "has a count of its kernel log that is not a whole number from 0"]];
  const faults: Found[] = [];
  const minutes = options.logMinutes ?? LOG_AGE_MINUTES;
  if (age > minutes * MINUTE) faults.push(["log-old", `has a read of its kernel log of ${read.at}, and the largest age is ${String(minutes)} minutes`]);
  if (!(read.hours >= LOG_WINDOW_HOURS)) faults.push(["log-window", `has a read of ${String(read.hours)} hours of its kernel log, and the gate needs ${String(LOG_WINDOW_HOURS)} hours`]);
  const lines = `in ${String(read.hours)} hours of its kernel log`;
  if (read.segfaults > 0) faults.push(["log-segfault", `has ${String(read.segfaults)} segmentation fault lines ${lines}`]);
  if (read.machineChecks > 0) faults.push(["log-machine-check", `has ${String(read.machineChecks)} machine check lines ${lines}`]);
  if (read.edac > 0) faults.push(["log-edac", `has ${String(read.edac)} EDAC memory error lines ${lines}`]);
  return faults;
}

/** This function gives the faults of one record, with no look at the stack. */
function recordFaults(record: HostHealth, now: number, options: HealthOptions): HealthFault[] {
  const found = [...memoryFaults(record.memoryTest, now, options), ...logFaults(record.kernelLog, now, options)];
  return found.map(([code, text]) => ({ level: "error", code, at: record.host, message: `The host "${record.host}" ${text}.` }));
}

/**
 * This function gives each reason that a host does not pass the gate. An empty list tells that the host passes.
 *
 * - `health-host`: the stack has no part of the kind `host` with this `id`.
 * - `health-none`: the host has no record. `health-twice`: the host has two records, so no record is sure.
 * - `memory-none`, `memory-date`, `memory-fail`, `memory-old`: the host has no memory test that passed.
 * - `log-none`, `log-time`, `log-counts`, `log-old`, `log-window`: the host has no current read of 24 hours of its kernel log.
 * - `log-segfault`, `log-machine-check`, `log-edac`: the kernel log has lines of a hardware fault.
 *
 * @throws RangeError when an option is not correct
 */
export function hostFaults(stack: Stack, layer: HealthLayer | undefined, host: string, options: HealthOptions): HealthFault[] {
  const now = nowTime(options);
  const fault = (code: HealthCode, message: string): HealthFault[] => [{ level: "error", code, at: host, message }];
  if (partsById(stack).get(host)?.kind !== "host") return fault("health-host", `The stack has no host with the id "${host}".`);
  const [record, second] = (layer?.hosts ?? []).filter((item) => item.host === host);
  if (record === undefined) return fault("health-none", `The host "${host}" has no health record.`);
  if (second !== undefined) return fault("health-twice", `The host "${host}" has two health records.`);
  return recordFaults(record, now, options);
}

/**
 * This function gives the `id` of each host of a stack that passes the gate, in the sequence of the stack.
 * A target of a copy and a host for work are this query over the records.
 */
export function healthyHosts(stack: Stack, layer: HealthLayer | undefined, options: HealthOptions): string[] {
  return [...partsById(stack).values()].filter((part) => part.kind === "host" && hostFaults(stack, layer, part.id, options).length === 0).map((part) => part.id);
}

/**
 * This function examines the health layer of a stack for `checkStackLayers`.
 *
 * - A wrong record is an error: `health-host`, `health-twice`, `memory-date`, `log-time` and `log-counts`.
 * - A host that does not pass the gate is a warning. The stack is correct, and `admitHost` refuses the host.
 */
export function checkHealth(layer: HealthLayer, stack: Stack, options: HealthOptions): HealthFault[] {
  return [...new Set(layer.hosts.map((record) => record.host))].flatMap((host) =>
    hostFaults(stack, layer, host, options).map((fault): HealthFault => (RECORD_CODES.has(fault.code) ? fault : { ...fault, level: "warning" })),
  );
}

/** The use of a host that the gate admits: a copy of data, or a program of work. */
export type HostUse = "copy" | "work";

/** The error of a host that the gate refuses. It has the faults, so a caller can show each reason. */
export class HostRefusedError extends Error {
  override readonly name: string = "HostRefusedError";
  readonly code: "HOST_REFUSED" = "HOST_REFUSED";
  /** A second call with the same record gives the same refusal. */
  readonly retryable: false = false;
  readonly host: string;
  readonly use: HostUse;
  readonly faults: readonly HealthFault[];

  constructor(host: string, use: HostUse, faults: readonly HealthFault[]) {
    super(`The host "${host}" gets no ${use === "copy" ? "copy" : "work"}. ${faults.map((fault) => fault.message).join(" ")}`);
    this.host = host;
    this.use = use;
    this.faults = faults;
  }
}

/**
 * This function is the gate before a copy or a start of work. It gives nothing for a host that passes.
 *
 * @throws HostRefusedError when the host does not pass, with each reason
 */
export function admitHost(stack: Stack, layer: HealthLayer | undefined, host: string, use: HostUse, options: HealthOptions): void {
  const faults = hostFaults(stack, layer, host, options);
  if (faults.length > 0) throw new HostRefusedError(host, use, faults);
}
