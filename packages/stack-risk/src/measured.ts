import { wilson, Z95 } from "@mark1russell7/rigor-statistics";
import type { Fault } from "@mark1russell7/system-stack";
import type { Chance } from "./layer.ts";

// The measured chances of the parts of a stack: the format `chances-read/1`, its faults, and its join into the chance
// records of a risk layer. A program that keeps records of trials (checks, calls, fetches, tests) makes the read. The
// entry `/schema` reads its JSON. Each function is pure.

/** The schema of a read of measured chances. */
export const CHANCES_READ_SCHEMA = "chances-read/1";

/** The default largest age of a read with one or more chances, in days. An older read gives the fault `chance-read-old`. */
export const CHANCE_READ_DAYS = 14;

/** The largest difference between a value of a record and the value that `measuredFaults` calculates again. */
export const CHANCE_TOLERANCE = 1e-9;

/** The units of a trial: an hour of a check, a call of a channel, a fetch of a source or a scheduled test. */
export const CHANCE_UNITS = ["hour", "call", "fetch", "test"] as const;

/**
 * The methods of a measure.
 *
 * - `status-page`: the history of the status page of a provider.
 * - `fetch-gaps`: each fetch of a source. A fetch with no gap is a success.
 * - `channel-calls`: each call of a channel, with its receipt.
 * - `check-flips`: each hour of a health check of a copy.
 * - `outage-list`: each fetch of a public list of outages. A fetch that does not list the part out of service is a success.
 * - `weekly-test`: each scheduled test. A test that the owner logs as a pass is a success.
 */
export const CHANCE_METHODS = ["status-page", "fetch-gaps", "channel-calls", "check-flips", "outage-list", "weekly-test"] as const;

/** A unit of a trial. */
export type ChanceUnit = (typeof CHANCE_UNITS)[number];

/** A method of a measure. */
export type ChanceMethod = (typeof CHANCE_METHODS)[number];

/** The measured chance of one part. */
export interface MeasuredChance {
  /** The `id` of the part in the stack. */
  readonly part: string;
  /** The low end of the 95% Wilson interval of `successes` in `trials`. */
  readonly works: number;
  /** The point value: `successes / trials`. */
  readonly mean: number;
  readonly successes: number;
  readonly trials: number;
  readonly unit: ChanceUnit;
  /** The start of the window, as an ISO time. */
  readonly from: string;
  /** The end of the window, as an ISO time. */
  readonly to: string;
  readonly method: ChanceMethod;
  /** The source in plain words or a public URL. It holds no private value. */
  readonly source: string;
}

/** A read of measured chances. Each part has one chance or none. */
export interface ChancesRead {
  readonly schema: typeof CHANCES_READ_SCHEMA;
  /** The local date of the read, as `YYYY-MM-DD`. */
  readonly date: string;
  /** The program or the command that made the read. */
  readonly reader: string;
  readonly chances: readonly MeasuredChance[];
}

/** The options of `measuredFaults`. */
export interface MeasuredFaultOptions {
  /** The largest age of a read with one or more chances, in days. The default is `CHANCE_READ_DAYS`. */
  readonly maxDays?: number | undefined;
  /** The place of the read in the faults. The default is `chances-read`. */
  readonly at?: string | undefined;
}

/** This function gives the count of days from the date `from` to the date `to`, both as `YYYY-MM-DD`. */
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/**
 * This function gives the faults of a read against the date of today, as `YYYY-MM-DD`.
 *
 * - `chance-interval`: `works` is not the low end of the 95% Wilson interval, or `mean` is not `successes / trials`.
 * - `chance-read-old`: the read has one or more chances, and it is older than `maxDays` days.
 * - `chance-read-date`: the date of the read is after today.
 *
 * A read with no chances has no age fault, because it gives no value.
 * The form of the read is the work of `parseChancesRead` of the entry `/schema`.
 */
export function measuredFaults(read: ChancesRead, today: string, options: MeasuredFaultOptions = {}): Fault[] {
  const maxDays = options.maxDays ?? CHANCE_READ_DAYS;
  const at = options.at ?? "chances-read";
  const faults: Fault[] = [];
  for (const chance of read.chances) {
    const low = wilson(chance.successes, chance.trials, Z95).low;
    const mean = chance.successes / chance.trials;
    if (Math.abs(low - chance.works) > CHANCE_TOLERANCE || Math.abs(mean - chance.mean) > CHANCE_TOLERANCE) {
      faults.push({
        level: "error",
        code: "chance-interval",
        at: chance.part,
        message: `The chance of ${chance.part} gives works ${chance.works} and mean ${chance.mean}. ${chance.successes} of ${chance.trials} give the low end ${low} and the mean ${mean}.`,
      });
    }
  }
  const age = daysBetween(read.date, today);
  if (age < 0) faults.push({ level: "error", code: "chance-read-date", at, message: `The read of the measured chances has the date ${read.date}, after today ${today}.` });
  if (read.chances.length > 0 && age > maxDays) {
    faults.push({ level: "error", code: "chance-read-old", at, message: `The read of the measured chances is ${age} days old, more than ${maxDays}. Read the chances again.` });
  }
  return faults;
}

/**
 * This function gives the chance record of a measure. `works` and `low` are the low end of the 95% Wilson interval, and
 * `high` is its high end. The source tells the method, the counts and the window.
 */
export function measuredChance(chance: MeasuredChance): Chance {
  const high = Math.max(chance.works, wilson(chance.successes, chance.trials, Z95).high);
  const source = `Measured (${chance.method}): ${chance.successes} of ${chance.trials} ${chance.unit}s worked from ${chance.from} to ${chance.to}. The chance is the low end of the 95% Wilson interval. ${chance.source}`;
  return { part: chance.part, works: chance.works, low: chance.works, high, source };
}

/**
 * This function joins a read into the chance records of a risk layer. The lower chance of a part wins:
 *
 * - A part with no chance record gets its measured chance, after the records.
 * - A measured chance below the chance of its record takes its place, and its source names the old chance and source.
 *   The other fields of the record stay. The interval becomes the 95% Wilson interval of the measure.
 * - A record with a chance at or below the measured chance stays.
 *
 * The order of the records stays.
 */
export function withMeasured(chances: readonly Chance[], read: ChancesRead): Chance[] {
  const measured = new Map(read.chances.map((chance) => [chance.part, chance]));
  const joined = chances.map((record): Chance => {
    const chance = measured.get(record.part);
    if (chance === undefined) return record;
    measured.delete(record.part);
    if (chance.works >= record.works) return record;
    const next = measuredChance(chance);
    return { ...record, ...next, source: `${next.source ?? ""} It is below the chance ${record.works} of the record: ${record.source ?? "no source"}` };
  });
  for (const chance of measured.values()) joined.push(measuredChance(chance));
  return joined;
}
