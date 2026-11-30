import { greenwoodRead, kaplanMeier, survivalCombination, Z95, type GreenwoodRead, type SurvivalCurve, type SurvivalTerm, type TimeToEvent } from "@mark1russell7/rigor-statistics";
import { countsFault, sumsFault, type DurationCounts, type DurationSums } from "@mark1russell7/system-stack";
import { deviceKey } from "./converter.ts";
import { enduranceOf, type CaseOptions } from "./endurance.ts";
import type { CaseCuts, Converter, Endurance, EnduranceLayer, IsoDate, Survival } from "./layer.ts";
import { caseOutlook, stopCuts, type CurveValues, type DrawBand, type DrawOutlook, type ShortfallOptions, type StopCurveOptions } from "./shortfall.ts";

// The sensitivity of a layer (M2-endurance-sensitivity): the change in the days of each draw for one step of each input.
// The core names no topic. An input is the amount of a store, the rate of a draw or a parameter of a converter.

/** The default step of `enduranceSensitivity`: 1 unit of each input. */
export const SENSITIVITY_STEP = 1;

/** The options of `enduranceSensitivity`: the options of a case, the horizon of the chance, and the step. */
export interface SensitivityOptions extends CaseOptions, ShortfallOptions {
  /** The step of each input, a number more than 0, in the unit of the input. The default is `SENSITIVITY_STEP`. */
  readonly step?: number | undefined;
}

/** The kind of an input: the amount of a store, the rate of a draw, or a parameter of a converter. */
export type SensitivityKind = "store" | "draw" | "converter";

/**
 * The 95% interval of the change of the chance (`SensitivityChance.change`), from the sampling error of the curve of one cut. Since 0.8.27.
 * The ends are the change minus and plus `Z95` times `se`, clamped to 0 to 1, or to -1 to 0 for a change down.
 * It is a Wald interval. Near the ends of the range, its coverage can be less than 95%.
 */
export interface ChanceInterval {
  /** The Greenwood standard error of the change. It includes the covariance of the chances of the curve at the days before and after the step. */
  readonly se: number;
  readonly low: number;
  readonly high: number;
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
   * The 95% interval of `change`, when the stop of the draw uses one cut. Since 0.8.27.
   * That cut must have sums (`Cut.sums`) or counts (`Cut.counts`) with no fault.
   * With one cut, the three curves of the stop are the curve of the cut, so the three changes are equal.
   * Without sums and counts, the interval is also absent. Since 0.8.30, the sums give the interval with no counts.
   *
   * With two or more cuts, the interval is absent. The event curve and the upper curve are not smooth functions of the curves
   * of the cuts (a maximum, and a sum with a limit). The independent curve is a polynomial with a term for each state of the cuts.
   */
  readonly interval?: ChanceInterval | undefined;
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
 * This function gives the curve of the one cut of the stop of a draw, when that cut has sums or counts with no fault.
 * The sums come first, because they are the short form. A cut with sums that have a fault uses its counts.
 */
function readCurveOf(layer: EnduranceLayer, caseCuts: CaseCuts, need: string, options: StopCurveOptions): ReadCurve | undefined {
  const draw = layer.draws.find((item) => item.need === need);
  const used = draw === undefined ? undefined : stopCuts(caseCuts, draw, options);
  if (used === undefined || used.length !== 1) return undefined;
  const cut = caseCuts.cuts[used[0] ?? -1];
  if (cut?.duration === undefined) return undefined;
  if (cut.sums !== undefined && sumsFault(cut.duration, cut.sums) === undefined) return { curve: cut.duration, read: sumsRead(cut.duration, cut.sums) };
  if (cut.counts !== undefined && countsFault(cut.duration, cut.counts) === undefined) return { curve: cut.duration, read: countsRead(cut.counts) };
  return undefined;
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
  const [floor, ceiling]: [number, number] = (after >= horizon ? Infinity : after) >= (before >= horizon ? Infinity : before) ? [0, 1] : [-1, 0];
  const clamp = (value: number): number => Math.min(ceiling, Math.max(floor, value));
  return { se, low: clamp(change - Z95 * se), high: clamp(change + Z95 * se) };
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
 * - The change has a 95% interval (`SensitivityChance.interval`) when the stop of the draw uses one cut (`stopCuts`) with sums or counts.
 *   A stop of two or more cuts has no interval. A cut with no sums and no counts, or with only reads that have a fault, also has no interval.
 *
 * The cost is one `enduranceOf` and one `caseOutlook` for each input, and one `stopCuts` for each draw of the base. The function is pure.
 *
 * @param layer - The endurance layer
 * @param caseCuts - The case
 * @param options - The date, the stack or the parts that are also down, the horizon and the step
 * @returns The endurance before the steps, and the inputs in the order of the rank
 * @throws RangeError for a step that is not a finite number more than 0, and for the errors of `enduranceOf` and `caseOutlook`
 */
export function enduranceSensitivity(layer: EnduranceLayer, caseCuts: CaseCuts, options: SensitivityOptions): Sensitivity {
  const { step: given, ...caseOptions } = options;
  const step = given ?? SENSITIVITY_STEP;
  if (!(step > 0) || !Number.isFinite(step)) throw new RangeError(`The step ${String(given)} is not a finite number more than 0.`);
  const base = enduranceOf(layer, caseCuts, caseOptions);
  const outlookOf = (changed: EnduranceLayer): Map<string, DrawOutlook> => new Map(caseOutlook(changed, caseCuts, { ...caseOptions, share: "take" }).draws.map((draw) => [draw.need, draw] as const));
  const baseOutlook = outlookOf(layer);
  // The stop of each draw uses the same cuts before and after the step, so the curve with its reads comes from the base.
  const counted = new Map([...baseOutlook.keys()].flatMap((need) => {
    const read = readCurveOf(layer, caseCuts, need, caseOptions);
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
      const interval = read === undefined || from === undefined || to === undefined || moved === undefined ? undefined : changeInterval(read, from.days, to.days, horizon, moved.event);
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
                ...(interval === undefined ? {} : { interval }),
              },
            };
      return { need, level, before: held.days, after: days, change, perUnit: change / Math.abs(variant.delta), ...chance };
    });
    return { ...variant, needs, levels: Object.fromEntries(sums) };
  });
  inputs.sort(rankOrder(layer.levels));
  return { case: caseCuts.case, at: options.at, step, base, inputs };
}
