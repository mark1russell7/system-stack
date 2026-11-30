import { deviceKey } from "./converter.ts";
import { enduranceOf, type CaseOptions } from "./endurance.ts";
import type { CaseCuts, Converter, Endurance, EnduranceLayer, IsoDate } from "./layer.ts";
import { caseOutlook, type CurveValues, type DrawBand, type DrawOutlook, type ShortfallOptions } from "./shortfall.ts";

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
 * The change in the chance that a draw gets its need through the event (`DrawOutlook.lasts`), for one input.
 * The chance comes from the curves of the stop. Only the days change, so the curves are the same before and after.
 */
export interface SensitivityChance {
  /** The chance before the step, for each curve of the stop. */
  readonly before: CurveValues;
  /** The chance after the step, for each curve of the stop. */
  readonly after: CurveValues;
  /** The chance after the step minus the chance before it, for each curve. It is the change of the point values, not an interval. */
  readonly change: CurveValues;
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
 *   chance is the change of the point values. It has no interval.
 *
 * The cost is one `enduranceOf` and one `caseOutlook` for each input. The function is pure.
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
      const chance =
        from === undefined || to === undefined
          ? {}
          : { chance: { before: from.lasts, after: to.lasts, change: minus(to.lasts, from.lasts), ...(from.band === undefined ? {} : { beforeBand: from.band }), ...(to.band === undefined ? {} : { afterBand: to.band }) } };
      return { need, level, before: held.days, after: days, change, perUnit: change / Math.abs(variant.delta), ...chance };
    });
    return { ...variant, needs, levels: Object.fromEntries(sums) };
  });
  inputs.sort(rankOrder(layer.levels));
  return { case: caseCuts.case, at: options.at, step, base, inputs };
}
