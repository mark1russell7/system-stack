import { canonicalJson, seedOf } from "@mark1russell7/rigor-generators";
import { greenwoodRead, kaplanMeier, survivalBootstrapMany, survivalCombination, Z95, type GreenwoodRead, type SurvivalCurve, type SurvivalTerm, type TimeToEvent } from "@mark1russell7/rigor-statistics";
import { countsFault, sumsFault, type DurationCounts, type DurationSums } from "@mark1russell7/system-stack";
import { deviceKey } from "./converter.ts";
import { enduranceOf, type CaseOptions } from "./endurance.ts";
import type { CaseCuts, Converter, Cut, Endurance, EnduranceLayer, IsoDate, Survival } from "./layer.ts";
import { caseOutlook, stopRebuild, survivalAt, type CurveValues, type DrawBand, type DrawOutlook, type ShortfallOptions, type StopCurveOptions, type StopRebuild } from "./shortfall.ts";

// The sensitivity of a layer (M2-endurance-sensitivity): the change in the days of each draw for one step of each input.
// The core names no topic. An input is the amount of a store, the rate of a draw or a parameter of a converter.

/** The default step of `enduranceSensitivity`: 1 unit of each input. */
export const SENSITIVITY_STEP = 1;

/**
 * The default count of the runs of the bootstrap of the interval of a stop of two or more cuts (`SensitivityOptions.runs`). Since 0.8.31.
 * One call on a test layer of one store, one draw and two cuts of 10 points each took approximately 40 ms at this default.
 * The time is near the runs times the inputs whose step changes the days.
 */
export const SENSITIVITY_RUNS = 1000;

/** The options of `enduranceSensitivity`: the options of a case, the horizon of the chance, the step and the runs of the bootstrap. */
export interface SensitivityOptions extends CaseOptions, ShortfallOptions {
  /** The step of each input, a number more than 0, in the unit of the input. The default is `SENSITIVITY_STEP`. */
  readonly step?: number | undefined;
  /**
   * The count of the runs of the bootstrap of the interval of a stop of two or more cuts, a whole number from 1. Since 0.8.31.
   * The default is `SENSITIVITY_RUNS`. The cost of the interval of each draw and each input is near this count times one `eventStop`.
   */
  readonly runs?: number | undefined;
}

/** The kind of an input: the amount of a store, the rate of a draw, or a parameter of a converter. */
export type SensitivityKind = "store" | "draw" | "converter";

/**
 * The 95% interval of the change of the chance (`SensitivityChance.change`), from the sampling error of the curves of the cuts. Since 0.8.27.
 *
 * - With one cut, the ends are the change minus and plus `Z95` times `se`. It is a Wald interval.
 *   Near the ends of the range, its coverage can be less than 95%.
 * - With two or more cuts, the ends come from a parametric bootstrap of the curves of the cuts (since 0.8.31). Refer to `enduranceSensitivity`.
 * - The ends are clamped to 0 to 1, or to -1 to 0 for a change down.
 */
export interface ChanceInterval {
  /**
   * The standard error of the change. With one cut, it is the Greenwood standard error.
   * It includes the covariance of the chances of the curve at the days before and after the step.
   * With two or more cuts, it is the width of the bootstrap interval before the clamp, divided by `2 * Z95`.
   */
  readonly se: number;
  readonly low: number;
  readonly high: number;
  /** The count of the runs of the bootstrap, for a stop of two or more cuts. With one cut, it is absent. Since 0.8.31. */
  readonly runs?: number | undefined;
}

/** The 95% interval of the change of the chance for each curve of the stop (`SensitivityChance.intervals`). Since 0.8.32. */
export interface CurveIntervals {
  readonly event: ChanceInterval;
  readonly independent: ChanceInterval;
  readonly upper: ChanceInterval;
}

/**
 * The change in the chance that a draw gets its need through the event (`DrawOutlook.lasts`), for one input.
 * The chance comes from the curves of the stop. Only the days change, so the curves are the same before and after.
 */
export interface SensitivityChance {
  /** The chance before the step, for each curve of the stop. */
  readonly before: CurveValues;
  /** The chance after the step, for each curve of the stop. */
  readonly after: CurveValues;
  /** The chance after the step minus the chance before it, for each curve. It is the change of the point values. */
  readonly change: CurveValues;
  /**
   * The 95% interval of `change.event`. Since 0.8.27.
   * Each cut that the stop of the draw uses must have sums (`Cut.sums`) or counts (`Cut.counts`) with no fault.
   * Without sums and counts, the interval is absent. Since 0.8.30, the sums give the interval with no counts.
   *
   * - With one cut, the three curves of the stop are the curve of the cut, so the three changes are equal.
   *   The interval comes from the delta method (`survivalCombination`).
   * - With two or more cuts, the curves of the stop are not smooth functions of the curves of the cuts. Thus the delta method does not apply.
   *   The interval comes from a parametric bootstrap of the curves of the cuts (since 0.8.31).
   * - It is equal to `intervals.event`. `intervals` also gives the intervals of the independent and upper curves.
   */
  readonly interval?: ChanceInterval | undefined;
  /**
   * The 95% interval of the change of each curve of the stop. It is present when `interval` is present. Since 0.8.32.
   *
   * - With one cut, the three changes are equal. Thus the three intervals are the interval of the delta method.
   * - With two or more cuts, one bootstrap gives the three intervals. Each run makes the three curves of the stop from the same drawn curves.
   * - When `StopCurves.independentUpper` is true, the independent curve is the upper curve. Then their intervals are equal.
   * - Each interval has the rules of `interval`, and the same kink caveat. The upper curve has a kink where the sum of the chances reaches 1.
   */
  readonly intervals?: CurveIntervals | undefined;
  /** The values before the step at the two ends of the sampling bands of the cuts (`DrawOutlook.band`). */
  readonly beforeBand?: DrawBand | undefined;
  /** The values after the step at the two ends of the sampling bands of the cuts. */
  readonly afterBand?: DrawBand | undefined;
}

/** The change in the days of one draw for one input. */
export interface SensitivityNeed {
  readonly need: string;
  readonly level: string;
  /** The days of the draw before the step (`DrawEndurance.days`). */
  readonly before: number;
  /** The days of the draw after the step. */
  readonly after: number;
  /** The days after the step minus the days before it. */
  readonly change: number;
  /** The change for each unit of the input: `change` divided by the size of `delta`. */
  readonly perUnit: number;
  /** The change in the chance. It is missing when the stop of the draw has no curve (`CaseOutlook.unread`). */
  readonly chance?: SensitivityChance | undefined;
}

/** One input of a layer, and the change in the days of each draw for its step. */
export interface SensitivityInput {
  /**
   * The key of the input: `store:<id>`, `draw:<need>`, `converter:<id>.gives`, `converter:<id>.takes.<resource>` or
   * `converter:<id>.perDay`. The count of devices has the key of the device and `.devices`, for example `device:stove.devices`.
   */
  readonly id: string;
  readonly kind: SensitivityKind;
  /** The `id` of the store, the need of the draw, the `id` of the converter, or the device of a count of devices. */
  readonly target: string;
  /** The field that the step changes: `amount`, `perDay`, `gives`, `takes.<resource>` or `devices`. */
  readonly field: string;
  /** The value of the field before the step. */
  readonly value: number;
  /** The change of the value: more than 0 for more of the input, less than 0 for a lower draw or a lower take. */
  readonly delta: number;
  /** The change of each draw whose supply the case stops, in the order of `enduranceOf`. */
  readonly needs: readonly SensitivityNeed[];
  /** The sum of the changes of the draws of each level, by the level. The rank compares these sums. */
  readonly levels: Readonly<Record<string, number>>;
}

/** The sensitivity of a layer in a case: each input with its change, the largest change first. */
export interface Sensitivity {
  readonly case: string;
  readonly at: IsoDate;
  /** The step of the query. */
  readonly step: number;
  /** The endurance before each step. */
  readonly base: Endurance;
  /** The rank of the inputs. Refer to `enduranceSensitivity`. */
  readonly inputs: readonly SensitivityInput[];
}

/** One input and the layer after its step. */
interface Variant {
  readonly id: string;
  readonly kind: SensitivityKind;
  readonly target: string;
  readonly field: string;
  readonly value: number;
  readonly delta: number;
  readonly layer: EnduranceLayer;
}

/** This function gives the size of a step down from a value. It is the step, or half the value when the value is not more than the step. */
function stepDown(value: number, step: number): number {
  return value > step ? step : value / 2;
}

/** This function gives each input of a layer and the layer after its step. */
function variantsOf(layer: EnduranceLayer, step: number): Variant[] {
  const out: Variant[] = [];
  for (const store of layer.stores) {
    const amount = store.amount + step;
    // A store with a capacity keeps a capacity that is not less than its amount.
    const changed = { ...store, amount, ...(store.capacity !== undefined && amount > store.capacity ? { capacity: amount } : {}) };
    out.push({ id: `store:${store.id}`, kind: "store", target: store.id, field: "amount", value: store.amount, delta: step, layer: { ...layer, stores: layer.stores.map((item) => (item === store ? changed : item)) } });
  }
  for (const draw of layer.draws) {
    if (!(draw.perDay > 0)) continue;
    const delta = -stepDown(draw.perDay, step);
    const changed = { ...draw, perDay: draw.perDay + delta };
    out.push({ id: `draw:${draw.need}`, kind: "draw", target: draw.need, field: "perDay", value: draw.perDay, delta, layer: { ...layer, draws: layer.draws.map((item) => (item === draw ? changed : item)) } });
  }
  const converters = layer.converters ?? [];
  const withConverters = (change: (converter: Converter) => Converter): EnduranceLayer => ({ ...layer, converters: converters.map(change) });
  const devicesSeen = new Set<string>();
  for (const converter of converters) {
    const key = `converter:${converter.id}`;
    if (converter.gives.amount > 0) {
      const gives = { ...converter.gives, amount: converter.gives.amount + step };
      out.push({ id: `${key}.gives`, kind: "converter", target: converter.id, field: "gives", value: converter.gives.amount, delta: step, layer: withConverters((item) => (item === converter ? { ...item, gives } : item)) });
    }
    for (const input of converter.takes) {
      if (!(input.amount > 0)) continue;
      const delta = -stepDown(input.amount, step);
      const takes = converter.takes.map((item) => (item === input ? { ...item, amount: item.amount + delta } : item));
      out.push({ id: `${key}.takes.${input.resource}`, kind: "converter", target: converter.id, field: `takes.${input.resource}`, value: input.amount, delta, layer: withConverters((item) => (item === converter ? { ...item, takes } : item)) });
    }
    // A converter with no limit `perDay` has no limit to change, and its count of devices has no effect.
    if (converter.perDay === undefined) continue;
    const perDay = converter.perDay + step;
    out.push({ id: `${key}.perDay`, kind: "converter", target: converter.id, field: "perDay", value: converter.perDay, delta: step, layer: withConverters((item) => (item === converter ? { ...item, perDay } : item)) });
    // The converters of one device share one count of devices. A device is a whole unit, so the step of a count is 1.
    const device = deviceKey(converter);
    if (devicesSeen.has(device)) continue;
    devicesSeen.add(device);
    const count = converter.devices ?? 1;
    out.push({ id: `${device}.devices`, kind: "converter", target: converter.device ?? converter.id, field: "devices", value: count, delta: 1, layer: withConverters((item) => (deviceKey(item) === device ? { ...item, devices: count + 1 } : item)) });
  }
  return out;
}

/** This function gives `a` minus `b` for each curve. */
function minus(a: CurveValues, b: CurveValues): CurveValues {
  return { event: a.event - b.event, independent: a.independent - b.independent, upper: a.upper - b.upper };
}

/**
 * The curve of the one cut of the stop of a draw, and the Greenwood read of its estimate at a point of the curve.
 * `read` gives `undefined` for a point with no read: a point after the last observed day of the counts, with the chance 0.
 */
interface ReadCurve {
  readonly curve: Survival;
  readonly read: (day: number) => GreenwoodRead | undefined;
}

/**
 * This function gives the Kaplan-Meier estimate of a table of counts, with the same chance and Greenwood sum at each step.
 * The observations that leave after a step, with no event, are censored at the day of that step, or at `last` after the last step.
 */
function estimateOf(counts: DurationCounts): SurvivalCurve {
  const observations: TimeToEvent[] = [];
  for (const [index, [days, atRisk, events]] of counts.steps.entries()) {
    const next = counts.steps[index + 1];
    const left = atRisk - events - (next?.[1] ?? 0);
    observations.push({ time: days, count: events });
    if (left > 0) observations.push({ time: next === undefined ? counts.last : days, censored: true, count: left });
  }
  if (observations.length === 0) observations.push({ time: counts.last, censored: true });
  return kaplanMeier(observations);
}

/**
 * This function gives the Greenwood reads of a curve from its sums. The read at a day is the read of the last point at or before that day.
 * This is the step rule of a Kaplan-Meier curve. `changeInterval` reads only the days of the points, so each read is the read of a point.
 */
function sumsRead(curve: Survival, sums: DurationSums): (day: number) => GreenwoodRead | undefined {
  return (day) => {
    let found: GreenwoodRead | undefined;
    for (const [index, [point, chance]] of curve.entries()) {
      if (point > day) break;
      found = { time: day, chance, sum: sums[index] ?? 0 };
    }
    return found;
  };
}

/** This function gives the Greenwood reads of the Kaplan-Meier estimate of a table of counts. A day after `last` has no read. */
function countsRead(counts: DurationCounts): (day: number) => GreenwoodRead | undefined {
  const estimate = estimateOf(counts);
  return (day) => (day > counts.last ? undefined : greenwoodRead(estimate, day));
}

/**
 * This function gives the curve of one cut with the Greenwood reads of its estimate, when the cut has sums or counts with no fault.
 * The sums come first, because they are the short form. A cut with sums that have a fault uses its counts.
 */
function readCurveOf(cut: Cut | undefined): ReadCurve | undefined {
  if (cut?.duration === undefined) return undefined;
  if (cut.sums !== undefined && sumsFault(cut.duration, cut.sums) === undefined) return { curve: cut.duration, read: sumsRead(cut.duration, cut.sums) };
  if (cut.counts !== undefined && countsFault(cut.duration, cut.counts) === undefined) return { curve: cut.duration, read: countsRead(cut.counts) };
  return undefined;
}

/**
 * The stop of a draw with two or more cuts, and the Greenwood reads of each used cut at each point of its curve.
 * The lists of reads are in the order of `used`.
 * The chance of each read is the chance of the curve at the point. A point after the last observed day of the counts has the sum of the point before it.
 */
interface ManyCuts {
  readonly stop: StopRebuild;
  readonly reads: readonly (readonly GreenwoodRead[])[];
}

/** The reads of the stop of a draw: the curve of its one cut, or the reads of its two or more cuts. */
type StopReads = { readonly kind: "one"; readonly curve: ReadCurve } | { readonly kind: "many"; readonly cuts: ManyCuts };

/** This function gives a Greenwood read at each point of the curve of a cut. The sums do not decrease, so a rounding below the sum before it is lifted. */
function pointReads(curve: ReadCurve): GreenwoodRead[] {
  let sum = 0;
  return curve.curve.map(([time, chance]) => {
    sum = Math.max(sum, (time > 0 ? curve.read(time)?.sum : undefined) ?? sum);
    return { time, chance, sum };
  });
}

/**
 * This function gives the reads of the stop of a draw, when each cut that the stop uses has sums or counts with no fault.
 * With one used cut, it gives the curve of that cut. With two or more used cuts, it gives the reads of each cut at the points of its curve.
 */
function stopReadsOf(layer: EnduranceLayer, caseCuts: CaseCuts, need: string, options: StopCurveOptions): StopReads | undefined {
  const draw = layer.draws.find((item) => item.need === need);
  const stop = draw === undefined ? undefined : stopRebuild(caseCuts, draw, options);
  if (stop === undefined || stop.used.length === 0) return undefined;
  const curves = stop.used.map((index) => readCurveOf(caseCuts.cuts[index]));
  if (curves.some((curve) => curve === undefined)) return undefined;
  const [first] = curves;
  if (curves.length === 1 && first !== undefined) return { kind: "one", curve: first };
  return { kind: "many", cuts: { stop, reads: curves.map((curve) => (curve === undefined ? [] : pointReads(curve))) } };
}

/**
 * This function gives the points of a curve and their weights in the read of `survivalAt` of the core at `days`.
 * Between two points, the read is linear, so it has a weight on each of the two points. After the last point, the read is 0.
 */
function pointWeights(curve: Survival, days: number): [day: number, weight: number][] {
  if (days <= 0) return [[curve[0]?.[0] ?? 0, 1]];
  for (let index = 1; index < curve.length; index += 1) {
    const [t0] = curve[index - 1] ?? [0, 1];
    const [t1] = curve[index] ?? [0, 0];
    if (days < t1) {
      const weight = (days - t0) / (t1 - t0);
      return weight === 0 ? [[t0, 1]] : [[t0, 1 - weight], [t1, weight]];
    }
    if (days === t1) return [[t1, 1]];
  }
  return [];
}

/**
 * This function gives the interval of the change of the chance, from the sums or the counts of the one cut of the stop.
 *
 * - The change is `S(before) - S(after)`. A read at or after the horizon is 0, so it adds no term.
 * - Each read of the curve is a weighted sum of the chances of the estimate at up to two points. A point with no read has the chance 0.
 * - `survivalCombination` of rigor-statistics gives the Greenwood error of the weighted sum.
 *   The covariance of the chances at two points `a <= b` is `S(a) * S(b) * V(a)`.
 */
function changeInterval(curve: ReadCurve, before: number, after: number, horizon: number, change: number): ChanceInterval {
  const terms: SurvivalTerm[] = [];
  const add = (days: number, sign: number): void => {
    if (days >= horizon) return;
    for (const [day, weight] of pointWeights(curve.curve, days)) {
      const read = day > 0 ? curve.read(day) : undefined;
      if (read !== undefined) terms.push({ read, weight: sign * weight });
    }
  };
  add(before, 1);
  add(after, -1);
  const { se } = survivalCombination(terms);
  const clamp = clampOf(before, after, horizon);
  return { se, low: clamp(change - Z95 * se), high: clamp(change + Z95 * se) };
}

/** This function clamps an end of an interval of a change to 0 to 1, or to -1 to 0 for a change down. A read at or after the horizon is the last read. */
function clampOf(before: number, after: number, horizon: number): (value: number) => number {
  const [floor, ceiling]: [number, number] = (after >= horizon ? Infinity : after) >= (before >= horizon ? Infinity : before) ? [0, 1] : [-1, 0];
  return (value) => Math.min(ceiling, Math.max(floor, value));
}

/** One minus the level of the intervals of the change: 0.05 for 95%. */
const ALPHA = 0.05;

/**
 * This function gives the intervals of the change of the chance of the three curves of the stop.
 * The intervals come from one parametric bootstrap of the curves of two or more cuts.
 *
 * - Each run draws the curve of each used cut with `survivalDraw` of rigor-statistics, at the points of its curve.
 * - The run makes the three curves of the stop from the drawn curves, with the same minimal sets (`StopRebuild.curvesWith`).
 * - It reads the chance of each curve before and after the step as `caseOutlook` reads `lasts`. The three statistics are the changes.
 * - The intervals are the bias-corrected percentile intervals of `survivalBootstrapMany` (option `biasCorrected`, since 0.8.34).
 *   Each is clamped as the interval of one cut. The draws are those of `survivalBootstrap` with the same seed.
 * - When the days do not change in the horizon, the change is 0 in each run. Then each interval is 0 to 0 with no runs.
 * - The seed is the hash of the case, the need and the input. Thus the same query gives the same intervals.
 */
function cutsChangeIntervals(cuts: ManyCuts, before: number, after: number, horizon: number, runs: number, seed: number): CurveIntervals {
  if (before === after || (before >= horizon && after >= horizon)) {
    const none: ChanceInterval = { se: 0, low: 0, high: 0, runs };
    return { event: none, independent: none, upper: none };
  }
  const lasts = (curve: Survival, days: number): number => (days >= horizon ? 1 : 1 - survivalAt(curve, days));
  // The upper curve is min(1, sum). Its change is a minimum of smooth statistics of the sum (upperTerms), so its interval comes from theirs.
  const up = (after >= horizon ? Infinity : after) >= (before >= horizon ? Infinity : before);
  const [early, late] = up ? [before, after] : [after, before];
  const statistics = (chances: readonly (readonly number[])[]): number[] => {
    const curves = cuts.reads.map((reads, k): Survival => reads.map((read, at): [number, number] => [read.time, chances[k]?.[at] ?? 0]));
    const stop = cuts.stop.curvesWith(curves);
    const sum = cuts.stop.upperSumWith(curves);
    return [...[stop.event, stop.independent].map((curve) => lasts(curve, after) - lasts(curve, before)), ...upperTerms(sum(early), sum(late), late >= horizon)];
  };
  const clamp = clampOf(before, after, horizon);
  const intervals = survivalBootstrapMany(cuts.reads, statistics, { runs, seed, biasCorrected: true });
  const [eventEnds, independentEnds, ...termEnds] = intervals;
  if (eventEnds === undefined || independentEnds === undefined || termEnds.length === 0) throw new Error("survivalBootstrapMany gave fewer than 3 intervals.");
  // The same seed gives the same draws. The second call gives the high end of each term at the quantile 1 - alpha / 4, for a tie of the terms.
  const termStatistics = (chances: readonly (readonly number[])[]): number[] => {
    const curves = cuts.reads.map((reads, k): Survival => reads.map((read, at): [number, number] => [read.time, chances[k]?.[at] ?? 0]));
    const sum = cuts.stop.upperSumWith(curves);
    return upperTerms(sum(early), sum(late), late >= horizon);
  };
  const wideHighs = termEnds.length === 1 ? termEnds.map((term) => term.high) : survivalBootstrapMany(cuts.reads, termStatistics, { runs, seed, biasCorrected: true, ends: [ALPHA / 2, 1 - ALPHA / 4] }).map((term) => term.high);
  const upperEnds = upperInterval(termEnds.map((term, index) => ({ low: term.low, high: term.high, wideHigh: wideHighs[index] ?? term.high })), late >= horizon, up);
  const [event, independent, upper] = [eventEnds, independentEnds, upperEnds].map(({ low, high }): ChanceInterval => ({ se: (high - low) / (2 * Z95), low: clamp(low), high: clamp(high), runs }));
  if (event === undefined || independent === undefined || upper === undefined) throw new Error("The intervals are fewer than 3.");
  return { event, independent, upper };
}

/**
 * This function gives the smooth statistics of the change of the chance of the upper curve, from the sum before its cap.
 * The upper curve is `min(1, sum)`, and the chance that the stop ends by a day is `max(0, 1 - sum)`. Thus the change from the early day to the late day is
 * `max(0, min(sum(early) - sum(late), 1 - sum(late)))`. At or after the horizon, the late chance is 1 and the change is `min(1, sum(early))`.
 * The terms are those of the minimum, with no constant. The clamp of the interval gives the maximum with 0.
 */
function upperTerms(early: number, late: number, lateAtHorizon: boolean): number[] {
  return lateAtHorizon ? [early] : [early - late, 1 - late];
}

/**
 * This function gives the interval of the change of the upper curve from the intervals of its terms (`upperTerms`).
 * Thus the interval holds also where the cap starts, where a percentile interval of the capped change is too narrow (M2-interval-kink-residual).
 *
 * - The low end is the minimum of the low ends. It is above the minimum only when the low end of the term that is the minimum is above that term.
 * - When the high end of one term is below the low end of each other term, that term is the minimum. Its high end is the high end.
 * - Else the terms can tie, and the high end can miss when one of them misses. Then the high end is the minimum of the high ends
 *   at the quantile 1 - alpha / 4 (`wideHigh`). Thus the two terms together miss at most alpha / 2 (Bonferroni).
 * - At the horizon, the constant 1 is a term with the interval 1 to 1. A change down is the change up with the other sign.
 */
function upperInterval(terms: readonly { readonly low: number; readonly high: number; readonly wideHigh: number }[], lateAtHorizon: boolean, up: boolean): { low: number; high: number } {
  const all = lateAtHorizon ? [...terms, { low: 1, high: 1, wideHigh: 1 }] : terms;
  const low = Math.min(...all.map((term) => term.low));
  const alone = all.find((term, index) => all.every((other, at) => at === index || term.high < other.low));
  const high = alone?.high ?? Math.min(...all.map((term) => term.wideHigh));
  return up ? { low, high } : { low: -high, high: -low };
}

/** This function compares two inputs for the rank: the sums of the levels in the order of the levels, the largest first, then the key. */
function rankOrder(levels: readonly string[]): (a: SensitivityInput, b: SensitivityInput) => number {
  return (a, b) => {
    for (const level of levels) {
      const diff = (b.levels[level] ?? 0) - (a.levels[level] ?? 0);
      if (diff > 0) return 1;
      if (diff < 0) return -1;
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  };
}

/**
 * This function gives the change in the days of each draw for one step of each input of a layer, ranked.
 * The rank names the input that moves the days most. A lower draw costs nothing, so the rank also shows such inputs.
 *
 * - The inputs are the amount of each store and the rate `perDay` of each draw. Each converter gives the amount of its
 *   gift, the amount of each take, its limit `perDay` and its count of devices.
 * - The step adds to a store, to a gift, to a limit `perDay` and to a count of devices. It takes off a draw and a take,
 *   because less of them gives more days. A count of devices takes 1 more device.
 * - When the rate of a draw or a take is not more than the step, the step takes off half the value. Thus the value stays more than 0.
 * - A store with a capacity gets a capacity that is not less than its new amount.
 * - The change of a draw is a finite difference: the days of `enduranceOf` after the step minus the days before it.
 *   `perUnit` divides it by the size of the change of the value.
 * - An input that no draw of the case uses has a change of 0, for example a store past its due date.
 * - The rank is by level. It compares the sum of the changes of the draws of the first level, then of the next level, and so on.
 *   The largest sum comes first. Two equal inputs go in the order of their keys. Thus the order is stable.
 * - The days are exact for the inputs. `chance` is the chance that a draw gets its need through the event. It comes
 *   from `caseOutlook` with the share `take`, before and after the step, with the bands of the cuts. The change of the
 *   chance is the change of the point values.
 * - The change has a 95% interval (`SensitivityChance.interval`) when each cut of the stop of the draw (`stopCuts`) has sums or counts.
 *   A cut with no sums and no counts, or with only reads that have a fault, gives no interval.
 * - With one cut, the interval comes from the delta method of the Greenwood sums.
 * - With two or more cuts, the interval comes from a parametric bootstrap of the curves of the cuts (`survivalBootstrap` of rigor-statistics).
 *   Each run draws each curve, makes the event curve of the stop from the drawn curves, and reads the change. The draws of the cuts are independent.
 * - `intervals` gives the interval of the change of each of the three curves. One bootstrap gives the three, from the same runs (since 0.8.32).
 * - The bootstrap is correct only for large samples. Its interval is bias-corrected (since 0.8.34, M2-interval-kink).
 *   In the tests of rigor-statistics, a maximum of two equal curves is in 277 of 300 intervals, and in 266 with no correction.
 * - The upper curve is `min(1, sum)`. Its interval comes from the intervals of the terms of its change before the cap (since 0.8.36).
 *   At the start of the cap, the percentile interval of the capped change held the truth in 356 of 400 samples. This interval holds it in 387.
 * - The seed of the bootstrap is the hash of the case, the need and the input. The same query gives the same interval.
 *
 * The cost is one `enduranceOf` and one `caseOutlook` for each input, and one `stopRebuild` for each draw of the base.
 * With two or more cuts, the intervals of each draw and each input add `runs` draws of the curves and `runs` uses of `StopRebuild.curvesWith`.
 * The function is pure.
 *
 * @param layer - The endurance layer
 * @param caseCuts - The case
 * @param options - The date, the stack or the parts that are also down, the horizon and the step
 * @returns The endurance before the steps, and the inputs in the order of the rank
 * @throws RangeError for a step that is not a finite number more than 0, and for the errors of `enduranceOf` and `caseOutlook`
 */
export function enduranceSensitivity(layer: EnduranceLayer, caseCuts: CaseCuts, options: SensitivityOptions): Sensitivity {
  const { step: given, runs: givenRuns, ...caseOptions } = options;
  const step = given ?? SENSITIVITY_STEP;
  if (!(step > 0) || !Number.isFinite(step)) throw new RangeError(`The step ${String(given)} is not a finite number more than 0.`);
  const runs = givenRuns ?? SENSITIVITY_RUNS;
  if (!Number.isInteger(runs) || runs < 1) throw new RangeError(`The option runs is ${String(givenRuns)}: it is not a whole number from 1.`);
  const base = enduranceOf(layer, caseCuts, caseOptions);
  const outlookOf = (changed: EnduranceLayer): Map<string, DrawOutlook> => new Map(caseOutlook(changed, caseCuts, { ...caseOptions, share: "take" }).draws.map((draw) => [draw.need, draw] as const));
  const baseOutlook = outlookOf(layer);
  // The stop of each draw uses the same cuts before and after the step, so the curve with its reads comes from the base.
  const counted = new Map([...baseOutlook.keys()].flatMap((need) => {
    const read = stopReadsOf(layer, caseCuts, need, caseOptions);
    return read === undefined ? [] : [[need, read] as const];
  }));
  const horizon = caseOptions.horizon ?? Infinity;
  const levelOf = new Map(layer.draws.map((draw) => [draw.need, draw.level] as const));
  const inputs = variantsOf(layer, step).map(({ layer: changed, ...variant }): SensitivityInput => {
    const after = enduranceOf(changed, caseCuts, caseOptions);
    // With no curve of a stop, the case has no chance to read, so the query does not call `caseOutlook` again.
    const outlook = baseOutlook.size === 0 ? undefined : outlookOf(changed);
    const sums = new Map<string, number>(layer.levels.map((level) => [level, 0] as const));
    const needs = Object.entries(base.needs).map(([need, held]): SensitivityNeed => {
      const days = after.needs[need]?.days ?? held.days;
      const change = days === held.days ? 0 : days - held.days;
      const level = levelOf.get(need) ?? "";
      const sum = sums.get(level);
      if (sum !== undefined) sums.set(level, sum + change);
      const from = baseOutlook.get(need);
      const to = outlook?.get(need);
      const read = counted.get(need);
      const moved = from === undefined || to === undefined ? undefined : minus(to.lasts, from.lasts);
      const one = read?.kind === "one" && from !== undefined && to !== undefined && moved !== undefined ? changeInterval(read.curve, from.days, to.days, horizon, moved.event) : undefined;
      const intervals: CurveIntervals | undefined =
        one !== undefined
          ? { event: one, independent: one, upper: one }
          : read?.kind === "many" && from !== undefined && to !== undefined
            ? cutsChangeIntervals(read.cuts, from.days, to.days, horizon, runs, seedOf(canonicalJson([caseCuts.case, need, variant.id])))
            : undefined;
      const chance =
        from === undefined || to === undefined || moved === undefined
          ? {}
          : {
              chance: {
                before: from.lasts,
                after: to.lasts,
                change: moved,
                ...(from.band === undefined ? {} : { beforeBand: from.band }),
                ...(to.band === undefined ? {} : { afterBand: to.band }),
                ...(intervals === undefined ? {} : { interval: intervals.event, intervals }),
              },
            };
      return { need, level, before: held.days, after: days, change, perUnit: change / Math.abs(variant.delta), ...chance };
    });
    return { ...variant, needs, levels: Object.fromEntries(sums) };
  });
  inputs.sort(rankOrder(layer.levels));
  return { case: caseCuts.case, at: options.at, step, base, inputs };
}
