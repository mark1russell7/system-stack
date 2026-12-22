import type { Need, Stack } from "@mark1russell7/system-stack";

// The records of the risk add-on. They are one layer of a stack, with the key `risk/1` in `Stack.layers`.
// A goal tells how many failures a part must survive. The answers are queries over the stack: the layer keeps no list of risks.

/** The name of the format of a risk layer. It is the key of the layer in `Stack.layers`. */
export const RISK_SCHEMA = "risk/1";

/** The goal of one part of the stack, for example of a function of the system. */
export interface Goal {
  /** The `id` of the part with the goal. */
  readonly part: string;
  /**
   * The count of failures of other parts that the part survives. It is a whole number from 0.
   * With 1, no failure of one part stops the part: it has no single point of failure.
   */
  readonly survives: number;
  /** The smallest chance that the part works, from 0 to 1. The gate then needs the chance of each part of its paths. */
  readonly chance?: number | undefined;
  /**
   * The limit of time of the chance, in seconds from the event. With it, a part works only when it also ends its work
   * within the limit. A goal with a limit of time needs a chance.
   */
  readonly within?: number | undefined;
  /**
   * The smallest chance that the part works in each hazard case of the gate, from 0 to 1. A case cuts some parts at
   * the same time, so their failures are not independent. The gate sets each cut part down. It examines the low end of
   * the chance in each case: thus it holds the worst case, not only the mean. The gate then needs the cases.
   */
  readonly hazard?: number | undefined;
}

/** A point of the distribution of a time: the chance that the time is `within` seconds or less. */
export interface DelayPoint {
  /** The time in seconds, from 0. */
  readonly within: number;
  /** The chance that the time is `within` seconds or less, from 0 to 1. */
  readonly chance: number;
}

/** The chance that one part works. */
export interface Chance {
  /** The `id` of the part. */
  readonly part: string;
  /** The chance that the part works at a moment, from 0 to 1, when each of its needs holds. */
  readonly works: number;
  /** The low end of the interval of the chance, from 0 to `works`. The default is `works`. */
  readonly low?: number | undefined;
  /** The high end of the interval of the chance, from `works` to 1. The default is `works`. */
  readonly high?: number | undefined;
  /** The source of the number, for example the service agreement of a provider or a measured period. */
  readonly source?: string | undefined;
  /**
   * The license of the source, as the license id of the source gate of `@mark1russell7/guidebook`, for example
   * `public-domain` or `cc-by-4.0`. A gate can thus examine each cited chance.
   */
  readonly license?: string | undefined;
  /** The wait of the part before it starts, in seconds, for example the wait of the rank of a copy. The default is 0. */
  readonly wait?: number | undefined;
  /**
   * The distribution of the time from the end of the wait to the end of the work of the part, when the part works. The
   * times of the points increase, and their chances do not decrease. No points tell a time of 0.
   */
  readonly delay?: readonly DelayPoint[] | undefined;
}

/**
 * The chance of each part of one kind that has no chance record of its own, for example of each secret or each DNS zone.
 * A record of a part comes before the record of its kind. Thus a kind record gives a default, and a part record gives an exception.
 */
export interface KindChance {
  /** The `kind` of the parts. */
  readonly kind: string;
  /** The chance that a part of the kind works at a moment, from 0 to 1, when each of its needs holds. */
  readonly works: number;
  /** The low end of the interval of the chance of each part of the kind, from 0 to `works`. The default is `works`. */
  readonly low?: number | undefined;
  /** The high end of the interval of the chance of each part of the kind, from `works` to 1. The default is `works`. */
  readonly high?: number | undefined;
  /** The source of the number. A default for many parts needs its reason, so the source is necessary. */
  readonly source: string;
  /**
   * The license of the source, as the license id of the source gate of `@mark1russell7/guidebook`, for example
   * `public-domain` or `cc-by-4.0`. A gate can thus examine each cited chance.
   */
  readonly license?: string | undefined;
  /** The wait of each part of the kind before it starts, in seconds. The default is 0. */
  readonly wait?: number | undefined;
  /** The distribution of the time of each part of the kind, as in `Chance`. */
  readonly delay?: readonly DelayPoint[] | undefined;
}

/** An accepted risk: one set of parts whose failure stops a part, which the owner accepts for a reason. */
export interface Accepted {
  /** The `id` of the part with the goal. */
  readonly part: string;
  /** The parts of the set, in any sequence. Their failure together stops the part. */
  readonly stop: readonly string[];
  /** The reason of the owner. */
  readonly reason: string;
  /** The last date of the acceptance, as `YYYY-MM-DD`. After that date the gate fails for the set. An acceptance without it has no end. */
  readonly until?: string | undefined;
}

/**
 * One path of a message to a function of the system, for example "a push message to the phone" or "a text message by a second carrier".
 *
 * The health of the path is not in the record. It comes from the needs of the path, the chance of each part and the parts that are
 * down at this time. Thus two paths with one shared part fail together. `deliveryOrder` gives the order of the paths.
 */
export interface DeliveryPath {
  /** The `id` of the path. Each path of a layer has a different `id`. */
  readonly id: string;
  /** The `id` of the part that the path serves: the function that works when the message arrives. */
  readonly for: string;
  /** The needs of the path, from the sender to the reader. The path works when each one holds. */
  readonly needs: readonly Need[];
  /** The cost of one message on the path, from 0. Each path of a layer uses one currency. */
  readonly cost?: number | undefined;
  /** The largest message that the path can take, in bytes, from 0. Without it, the path has no limit. */
  readonly capacity?: number | undefined;
  /** The distribution of the time from the send to the confirmation, when the path works. No points tell a time of 0. */
  readonly delay?: readonly DelayPoint[] | undefined;
  /** The time in seconds to wait for a confirmation before the next path starts, from 0. The default is the time of the last delay point. */
  readonly timeout?: number | undefined;
  /** The source of the numbers, for example a price list or a measured period. */
  readonly source?: string | undefined;
}

/** A risk layer: the goals of the parts of a stack, the chance of each part, the accepted risks and the paths of messages. */
export interface RiskLayer {
  readonly schema: typeof RISK_SCHEMA;
  readonly goals: readonly Goal[];
  readonly chances?: readonly Chance[] | undefined;
  /** The chance of each kind of parts. A part with no chance record gets the record of its kind. */
  readonly kinds?: readonly KindChance[] | undefined;
  readonly accepted?: readonly Accepted[] | undefined;
  /** The paths of the messages of the system. Since 0.2.25. */
  readonly paths?: readonly DeliveryPath[] | undefined;
}

/** This function gives the first goal of each part of a layer, in the sequence of the records. */
export function firstGoals(layer: RiskLayer): readonly Goal[] {
  const seen = new Set<string>();
  return layer.goals.filter((goal) => {
    if (seen.has(goal.part)) return false;
    seen.add(goal.part);
    return true;
  });
}

/** This function gives the chance record of each part of a layer, by the `id` of the part. The first record of a part is used. */
export function chancesByPart(layer: RiskLayer): Map<string, Chance> {
  const chances = new Map<string, Chance>();
  for (const chance of layer.chances ?? []) if (!chances.has(chance.part)) chances.set(chance.part, chance);
  return chances;
}

/**
 * This function gives the chance record of each part of a stack that has one. It is the record of the part, or else
 * the record of its kind, with the `id` of the part. The first record of a part or of a kind is used. A part with neither
 * record is not in the map. The function is pure.
 */
export function partChances(layer: RiskLayer, stack: Stack): Map<string, Chance> {
  const chances = chancesByPart(layer);
  const kinds = new Map<string, KindChance>();
  for (const record of layer.kinds ?? []) if (!kinds.has(record.kind)) kinds.set(record.kind, record);
  if (kinds.size === 0) return chances;
  for (const part of stack.parts) {
    const record = kinds.get(part.kind);
    if (record === undefined || chances.has(part.id)) continue;
    const { works, low, high, source, license, wait, delay } = record;
    chances.set(part.id, { part: part.id, works, low, high, source, license, wait, delay });
  }
  return chances;
}

/** This function tells if the interval of a chance record is valid: `low` and `high` are chances, with `low <= works <= high`. */
export function intervalValid(record: { readonly works: number; readonly low?: number | undefined; readonly high?: number | undefined }): boolean {
  const { works, low = works, high = works } = record;
  return isChance(works) && isChance(low) && isChance(high) && low <= works && works <= high;
}

/** This function tells if a value is a chance: a number from 0 to 1. */
export function isChance(value: number): boolean {
  return value >= 0 && value <= 1;
}

/**
 * This function gives the chance that a part ends its work within `within` seconds of the event, when the part works.
 *
 * - The part waits for its `wait`, then it ends after its delay.
 * - Between two points of the delay, the chance is the chance of the lower point. Thus the chance is a lower bound.
 * - With no record or no points, the delay is 0. With `Infinity`, the chance is the chance of the last point.
 * - Without a limit of time, the chance is 1: the time has no effect.
 */
export function inTimeChance(chance: Chance | undefined, within: number | undefined): number {
  if (within === undefined) return 1;
  const left = within - (chance?.wait ?? 0);
  if (left < 0) return 0;
  const points = chance?.delay ?? [];
  if (points.length === 0) return 1;
  let found = 0;
  for (const point of points) if (point.within <= left) found = point.chance;
  return found;
}

/** This function gives the first fault of the wait and of the delay points of a chance record, or `undefined`. */
export function delayFault(chance: Chance): string | undefined {
  const { part, wait } = chance;
  if (wait !== undefined && !(wait >= 0 && Number.isFinite(wait))) return `The wait ${String(wait)} of "${part}" is not a time of 0 or more.`;
  let last = -1;
  let lastChance = 0;
  for (const [index, point] of (chance.delay ?? []).entries()) {
    const what = `The delay point ${String(index)} of "${part}"`;
    if (!(point.within >= 0 && Number.isFinite(point.within))) return `${what} has the time ${String(point.within)}, which is not a time of 0 or more.`;
    if (point.within <= last) return `${what} is not after the point before it.`;
    if (!isChance(point.chance)) return `${what} has the chance ${String(point.chance)}, which is not from 0 to 1.`;
    if (point.chance < lastChance) return `${what} has a chance less than the chance of the point before it.`;
    last = point.within;
    lastChance = point.chance;
  }
  return undefined;
}

/** This function gives the first fault of the numbers of a path, or `undefined`. */
export function pathFault(path: DeliveryPath): string | undefined {
  for (const name of ["cost", "capacity", "timeout"] as const) {
    const value = path[name];
    if (value !== undefined && !(value >= 0 && Number.isFinite(value))) return `The ${name} ${String(value)} of the path "${path.id}" is not a number of 0 or more.`;
  }
  return delayFault({ part: path.id, works: 1, delay: path.delay });
}
