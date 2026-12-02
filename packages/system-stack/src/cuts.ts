// The cuts of a case: an event that stops some parts at the same time, and the curve of the duration of each stop.
// The add-ons share these records. One add-on gives the cuts of a case, and another add-on calculates with them.
// The core names no topic: the cases, the parts and the curves are data. The unit of time is the day.

/**
 * The chance that a cut lasts more than a time: a list of points `[days, chance]`, from `[0, 1]` down to a chance of 0.
 * The days increase, and the chance does not increase. Between two points the chance is linear. This is a survival curve.
 */
export type Survival = readonly (readonly [days: number, chance: number])[];

/**
 * The pointwise sampling band of a survival curve: a low curve and a high curve. Since 0.1.14.
 * At each day, the chance of `low` is at or below the estimate. The chance of `high` is at or above it.
 * Thus `low` gives shorter cuts and `high` gives longer cuts. The band holds each day only pointwise, not all days together.
 */
export interface DurationBand {
  readonly low: Survival;
  readonly high: Survival;
}

/**
 * The Kaplan-Meier table of the curve of a cut, as plain data. Since 0.1.17.
 * It is the least data for the sampling error of a change of the chance between two days (the Greenwood covariance).
 * The curve of the cut reads the chance of the table at each of its points, up to `last`. After `last`, each point has the chance 0.
 */
export interface DurationCounts {
  /**
   * One row for each day with one event or more, in the order of the days: `[days, atRisk, events]`.
   * `atRisk` is the count of the observations at risk at `days`, before its events leave. `events` is the count of the events at `days`.
   */
  readonly steps: readonly (readonly [days: number, atRisk: number, events: number])[];
  /** The largest observed time in days, of an event or of a censored observation. After it, the table gives no chance. */
  readonly last: number;
}

/**
 * The Greenwood sums of the curve of a cut, as plain data. Since 0.1.19.
 * The item `i` is `V(t)` at the day `t` of the point `i` of the curve: the sum of `events / (atRisk * (atRisk - events))` over the steps to `t`.
 * A step with no survivor adds no term. A point with the chance 0 has no error, so its sum has no effect.
 *
 * With the chance `S`, the Greenwood covariance of the chances at two points `a <= b` is `S(a) * S(b) * V(a)`.
 * Thus the sums and the curve give the error of each weighted sum of the chances at the points, with no table of counts.
 */
export type DurationSums = readonly number[];

/**
 * What the curve of a cut tells about the true days of the cut. Since 0.1.12.
 *
 * - `law`: the curve is a cited law of the days.
 * - `upper`: at each day, the chance of the curve is at or above the true chance. So a shortfall from the curve is too high or equal.
 * - `lower`: at each day, the chance of the curve is at or below the true chance. So a shortfall from the curve is too low or equal.
 * - `none`: the curve is not a bound of the days. A shortfall from it can be too high or too low.
 */
export type CutBound = "law" | "upper" | "lower" | "none";

/** Each value of `CutBound`, from the strongest claim to the weakest claim. Since 0.1.12. */
export const CUT_BOUNDS: readonly ["law", "upper", "lower", "none"] = ["law", "upper", "lower", "none"];

/** This function tells if a value is a `CutBound`. Since 0.1.12. */
export function isCutBound(value: unknown): value is CutBound {
  return (CUT_BOUNDS as readonly unknown[]).includes(value);
}

/**
 * This function gives the bound of the curve of a cut. A cut with no `bound` has a cited law, as before 0.1.12. Since 0.1.12.
 *
 * @returns The bound, or `undefined` when the cut has no curve. A cut with no curve has no bound to read.
 */
export function cutBound(cut: Cut): CutBound | undefined {
  return cut.duration === undefined ? undefined : (cut.bound ?? "law");
}

/**
 * This function gives the weakest bound of some curves, for a result that does not decrease when a cut lasts longer. Since 0.1.12.
 *
 * - With no bound, or only `law`, the result is `law`.
 * - `law` with `upper` gives `upper`, and `law` with `lower` gives `lower`.
 * - Any `none`, or `upper` with `lower`, gives `none`.
 */
export function weakestBound(bounds: Iterable<CutBound>): CutBound {
  let upper = false;
  let lower = false;
  for (const bound of bounds) {
    if (bound === "none") return "none";
    if (bound === "upper") upper = true;
    if (bound === "lower") lower = true;
  }
  if (upper && lower) return "none";
  return upper ? "upper" : lower ? "lower" : "law";
}

/** The side of a term of a dependent cut. `upper` can only make the cut longer, and `lower` can only make it shorter. Since 0.1.13. */
export type FollowSide = "upper" | "lower";

/** A term of a dependent cut: the onset or the recovery. Since 0.1.13. */
export interface FollowTerm {
  /** The days of the term in the curve. */
  readonly days: number;
  /** `true` when a cited span gives the term. */
  readonly cited: boolean;
  readonly side: FollowSide;
  /** The term in plain words, for example "onset not cited: 0, an upper bound". */
  readonly says: string;
}

/**
 * The terms of a dependent cut: a cut that starts after its cause cut starts and ends after the cause ends. Since 0.1.13.
 * The curve of the dependent cut is the curve of the cause, shifted by the recovery minus the onset.
 */
export interface CutFollows {
  /** The `part` of the cause cut, in the same case. */
  readonly part: string;
  /** The days from the start of the cause to the start of the cut. */
  readonly onset: FollowTerm;
  /** The days from the end of the cause to the end of the cut. */
  readonly recovery: FollowTerm;
  /**
   * `upper` when each term is an upper bound and the cause is a law or an upper bound. Then the curve is an upper bound of the days of the cut, for the cited spans.
   * `none` in each other case. Then the curve is not a bound of the days of the cut.
   */
  readonly bound: "upper" | "none";
}

/** A cut of a case: a part that the case stops, and the curve of the duration of the stop. */
export interface Cut {
  /** The `id` of the part of the stack. */
  readonly part: string;
  /** The printed name of the cut, for example "Power outage". */
  readonly title: string;
  /**
   * The survival curve of the duration of the cut. A cut can have no curve, as before a source gives one.
   * Then each draw whose stop the cut can be part of is no read in the shortfall (`stopCurves`), not a pass.
   */
  readonly duration?: Survival | undefined;
  /**
   * What the curve tells about the true days of the cut (`CutBound`). Since 0.1.12.
   * A cut with a curve and no bound has a cited law, so an old record keeps its meaning. A cut with no curve has no bound to read.
   */
  readonly bound?: CutBound | undefined;
  /**
   * The pointwise sampling band of `duration` (`DurationBand`), when the law of the curve gives one. Since 0.1.14.
   * The shortfall reads only `duration`. A cut with a band and no curve is a fault (`bandFault`).
   */
  readonly band?: DurationBand | undefined;
  /**
   * The Kaplan-Meier table of `duration` (`DurationCounts`), when the law of the curve is a fit of counted events. Since 0.1.17.
   * The shortfall reads only `duration`. Counts that do not give the same curve are a fault (`countsFault`).
   */
  readonly counts?: DurationCounts | undefined;
  /**
   * The Greenwood sum of the Kaplan-Meier estimate of `duration` at each point of the curve, in the order of the points. Since 0.1.19.
   * It is the short form of `counts` for the sampling error of a change of the chance.
   * It has one number for each point, not a row for each day with an event.
   * The shortfall reads only `duration`. Sums with the wrong count or form are a fault (`sumsFault`).
   */
  readonly sums?: DurationSums | undefined;
  /** The source of the curve, or of the cut when it has no curve. */
  readonly source: string;
  /** The terms of a dependent cut, when its curve comes from the curve of a cause cut (`CutFollows`). The shortfall does not read them. Since 0.1.13. */
  readonly follows?: CutFollows | undefined;
  /**
   * The share of the part that the cut stops (`CutShare`), when a source gives it. Since 0.1.21.
   * A cut with no share stops the part at each end, a full cut.
   */
  readonly share?: CutShare | undefined;
}

/**
 * The share of a part that a cut stops: the chance that the cut stops the part, given the case. Since 0.1.21.
 * Example: the share of the cell sites out of service in the area of a storm.
 * The high end gives the low end of the chance that a goal works. A source that cannot exclude a full cut gives a high end of 1.
 */
export interface CutShare {
  /** The low end, in [0, 1]. */
  readonly low: number;
  /** The high end, in [`low`, 1]. */
  readonly high: number;
  /** The source of the ends. */
  readonly source: string;
}

/** This function gives the fault of a share (`CutShare`), or `undefined`. The ends are numbers with 0 <= `low` <= `high` <= 1. Since 0.1.21. */
export function shareFault(share: CutShare): string | undefined {
  const { low, high } = share;
  if (!(Number.isFinite(low) && Number.isFinite(high) && low >= 0 && low <= high && high <= 1)) return "the ends of the share are not two numbers with 0 <= low <= high <= 1.";
  return undefined;
}

/** A case: an event that cuts some parts at the same time, and the change that it makes to the draws. */
export interface CaseCuts {
  /** The code of the case. */
  readonly case: string;
  /** The printed name of the case, for example "Winter storm". */
  readonly title: string;
  readonly cuts: readonly Cut[];
  /** A factor on the amount of a need for each day, by the code of the need. Example: 1.5 for water in a heat wave. The default is 1. */
  readonly factors?: Readonly<Record<string, number>> | undefined;
  /** The usual time from the warning to the start, in seconds. A case with no warning has no lead time. */
  readonly leadSeconds?: number | undefined;
}

/**
 * The interval of the count of events in one year of a prior (`Prior.perYear`) at a level. Since 0.1.15.
 * It gives the sampling error of the rate only, not of the reach. The mean of a skewed law can be above `high`.
 */
export interface RateInterval {
  /** The level of the interval, in (0, 1). Example: 0.95. */
  readonly level: number;
  /** The low end of the count of events in one year, 0 or more. */
  readonly low: number;
  /** The high end of the count of events in one year, at or above `low`. */
  readonly high: number;
}

/** The yearly prior of one case at one place: the events in one year in an area, and the share of them that reach the place. */
export interface Prior {
  readonly case: string;
  readonly place: string;
  /** The events in one year in the area (`lambda`), 0 or more. */
  readonly perYear: number;
  /** The share of the events of the area that reach the place (`q`), from 0 to 1. */
  readonly reach: number;
  readonly source: string;
  /** The date of the data of the source, as an ISO date. */
  readonly asOf: string;
  /** The interval of `perYear`. A prior with no interval has no read of its sampling error. Since 0.1.15. */
  readonly interval?: RateInterval | undefined;
}

/** This function gives the first fault of the interval of a rate, or `undefined`. Since 0.1.15. */
export function intervalFault(interval: RateInterval): string | undefined {
  if (!(interval.level > 0 && interval.level < 1)) return `The level ${String(interval.level)} is not in (0, 1).`;
  if (!(Number.isFinite(interval.low) && interval.low >= 0)) return `The low end ${String(interval.low)} is not a finite count of 0 or more.`;
  if (!(Number.isFinite(interval.high) && interval.high >= interval.low)) return `The high end ${String(interval.high)} is not a finite count at or above the low end.`;
  return undefined;
}

/** This function gives the first fault of a survival curve, or `undefined`. */
export function curveFault(curve: Survival): string | undefined {
  const first = curve[0];
  if (first === undefined || first[0] !== 0 || first[1] !== 1) return "The curve does not start at [0, 1].";
  for (let index = 1; index < curve.length; index += 1) {
    const [t0, p0] = curve[index - 1] ?? [0, 1];
    const [t1, p1] = curve[index] ?? [0, 0];
    if (!(Number.isFinite(t1) && t1 > t0)) return `The days of the point ${String(index)} are not more than the days of the point before it.`;
    if (!(p1 >= 0 && p1 <= p0)) return `The chance of the point ${String(index)} is not from 0 to the chance of the point before it.`;
  }
  if (curve[curve.length - 1]?.[1] !== 0) return "The curve does not end at a chance of 0.";
  return undefined;
}

/**
 * This function gives the first fault of the band of a survival curve, or `undefined`. Since 0.1.14.
 * Each end must be a curve with no fault (`curveFault`). At each day of a point of the three curves, low <= estimate <= high.
 * The comparison has a tolerance of `1e-12`, so that a float error does not give a fault.
 */
export function bandFault(curve: Survival, band: DurationBand): string | undefined {
  for (const end of ["low", "high"] as const) {
    const fault = curveFault(band[end]);
    if (fault !== undefined) return `The ${end} end: ${fault}`;
  }
  const days = [...new Set([curve, band.low, band.high].flatMap((points) => points.map(([day]) => day)))].sort((a, b) => a - b);
  for (const day of days) {
    const chance = survivalAt(curve, day);
    if (survivalAt(band.low, day) - chance > 1e-12) return `At ${String(day)} days, the low end is above the curve.`;
    if (chance - survivalAt(band.high, day) > 1e-12) return `At ${String(day)} days, the high end is below the curve.`;
  }
  return undefined;
}

/**
 * This function gives the first fault of the Kaplan-Meier table of a survival curve, or `undefined`. Since 0.1.17.
 *
 * - The days of the steps are finite, more than 0, and they increase. `last` is a finite number at or after the last step.
 * - Each count at risk is a whole number from 1. It is not more than the count that is left after the step before it.
 * - Each count of events is a whole number from 1 to the count at risk.
 * - When no observation is left after the last step, `last` is the day of that step.
 * - At each point of the curve up to `last`, the chance is the product of `(atRisk - events) / atRisk` over the steps to that day.
 *   After `last`, the chance of each point is 0. The comparison has a tolerance of `1e-12`, as for `bandFault`.
 */
export function countsFault(curve: Survival, counts: DurationCounts): string | undefined {
  const { steps, last } = counts;
  const chances: [number, number][] = [];
  let chance = 1;
  for (const [index, [days, atRisk, events]] of steps.entries()) {
    const before = steps[index - 1];
    if (!(Number.isFinite(days) && days > (before?.[0] ?? 0))) return `The days of the step ${String(index)} are not more than 0 and more than the days of the step before it.`;
    const left = before === undefined ? Infinity : before[1] - before[2];
    if (!(Number.isInteger(atRisk) && atRisk >= 1 && atRisk <= left)) return `The count at risk of the step ${String(index)} is not a whole number from 1 to the count that is left after the step before it.`;
    if (!(Number.isInteger(events) && events >= 1 && events <= atRisk)) return `The count of events of the step ${String(index)} is not a whole number from 1 to the count at risk.`;
    chance *= (atRisk - events) / atRisk;
    chances.push([days, chance]);
  }
  const final = steps[steps.length - 1];
  if (!(Number.isFinite(last) && last >= (final?.[0] ?? 0) && last > 0)) return `The last time ${String(last)} is not a finite number of days more than 0 and at or after the last step.`;
  if (final !== undefined && final[1] === final[2] && last !== final[0]) return `No observation is left after the last step, but the last time ${String(last)} is after it.`;
  for (const [day, expected] of curve) {
    let read = day > last ? 0 : 1;
    for (const [stepDay, stepChance] of day > last ? [] : chances) {
      if (stepDay > day) break;
      read = stepChance;
    }
    if (Math.abs(read - expected) > 1e-12) return `At ${String(day)} days, the chance of the curve is not the chance of the counts.`;
  }
  return undefined;
}

/**
 * This function gives the first fault of the Greenwood sums of a survival curve, or `undefined`. Since 0.1.19.
 *
 * - The sums have one item for each point of the curve.
 * - Each sum is a finite number of 0 or more. The sum of a point with the chance 1 is 0.
 * - The sums do not decrease. The comparison has a tolerance of `1e-12`, as for `bandFault`.
 */
export function sumsFault(curve: Survival, sums: DurationSums): string | undefined {
  if (sums.length !== curve.length) return `The sums have ${String(sums.length)} items, but the curve has ${String(curve.length)} points.`;
  for (const [index, sum] of sums.entries()) {
    if (!(Number.isFinite(sum) && sum >= 0)) return `The sum of the point ${String(index)} is not a finite number of 0 or more.`;
    if (curve[index]?.[1] === 1 && sum !== 0) return `The sum of the point ${String(index)} is not 0, but its chance is 1.`;
    if ((sums[index - 1] ?? 0) - sum > 1e-12) return `The sum of the point ${String(index)} is less than the sum of the point before it.`;
  }
  return undefined;
}

/** This function gives the chance that a cut lasts more than `days`, linear between the points of the curve. After the last point it is 0. Since 0.1.13. */
export function survivalAt(curve: Survival, days: number): number {
  if (days <= 0) return curve[0]?.[1] ?? 0;
  for (let index = 1; index < curve.length; index += 1) {
    const [t0, p0] = curve[index - 1] ?? [0, 1];
    const [t1, p1] = curve[index] ?? [0, 0];
    if (days < t1) {
      // The chance stays between the chances of the two points, so a rounding does not go below the lower one.
      const chance = p0 + (p1 - p0) * ((days - t0) / (t1 - t0));
      return Math.min(Math.max(p0, p1), Math.max(Math.min(p0, p1), chance));
    }
    if (days === t1) return p1;
  }
  return 0;
}

/** A backup with a run time: a store that keeps a part up through a cut that ends before the run time. Since 0.1.22. */
export interface CutHold {
  /** The run time of the backup, in hours, with 0 <= `low` <= `high`. Example: the battery hours of a cell site. */
  readonly hours: { readonly low: number; readonly high: number };
  /** The source of the run time. */
  readonly source: string;
}

/**
 * This function gives the share of a part with a backup (`CutHold`) that a cut stops: the chance that the cut outlasts the run time. Since 0.1.22.
 * It is `undefined` for a cut with no curve, or for a run time that is not two numbers with 0 <= `low` <= `high`.
 *
 * - The long run time gives the low end, and the short run time gives the high end.
 * - The bound of the curve (`cutBound`) keeps only the ends that it holds. An `upper` curve gives the low end 0, a `lower` curve gives the high end 1, and a `none` curve gives 0 to 1.
 * - A cut with a share (`CutShare`) stops the part only when it reaches the part and outlasts the run time. These two events can depend on each other, so the ends are the Fréchet bounds of the two.
 *
 * The function is pure.
 */
export function holdShare(cut: Cut, hold: CutHold): CutShare | undefined {
  const bound = cutBound(cut);
  const { low: short, high: long } = hold.hours;
  if (cut.duration === undefined || bound === undefined) return undefined;
  if (!(Number.isFinite(short) && Number.isFinite(long) && short >= 0 && short <= long)) return undefined;
  const low = bound === "law" || bound === "lower" ? survivalAt(cut.duration, long / 24) : 0;
  const high = bound === "law" || bound === "upper" ? survivalAt(cut.duration, short / 24) : 1;
  const source = `${hold.source} ${cut.source}`.trim();
  if (cut.share === undefined) return { low, high, source };
  return { low: Math.max(0, cut.share.low + low - 1), high: Math.min(cut.share.high, high), source: `${source} ${cut.share.source}`.trim() };
}
