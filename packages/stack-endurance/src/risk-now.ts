import { weakestBound, type CutBound } from "@mark1russell7/system-stack";
import type { Endurance, EnduranceLayer, Prior } from "./layer.ts";
import { yearShortfall, type Shortfall, type ShortfallDays, type YearShortfallOptions } from "./shortfall.ts";

/**
 * A live chance of a case at the place in the window of `riskNow`, from a live source (for example an open alert).
 * It is the chance that one or more events of the case reach the place in the window, as a band from `low` to `high`.
 * Since 0.8.40.
 */
export interface LiveChance {
  readonly case: string;
  /** The low end of the chance, from 0 to 1. */
  readonly low: number;
  /** The high end of the chance, from `low` to 1. */
  readonly high: number;
  /** The live source of the chance, for example the id of an incident. */
  readonly source: string;
  /**
   * The area of the live source in square kilometres, more than 0. The band is the chance of an event in this area.
   * With a footprint of the case (`RiskNowOptions.footprints`), `riskNow` scales the band to the place. Since 0.8.41.
   */
  readonly areaKm2?: number | undefined;
}

/** A live chance of `RiskCase.live`, with the share of its area that one event of the case reaches. Since 0.8.41. */
export interface ScaledChance extends LiveChance {
  /**
   * The share of the area of the live source that one event reaches: `min(1, footprint / areaKm2)`.
   * It is `undefined` when the case has no footprint or the live chance has no area. That is no read of the share.
   */
  readonly share: number | undefined;
}

/** The options of `riskNow`: the options of `yearShortfall` with no start dates, the window and the live chances. Since 0.8.40. */
export interface RiskNowOptions extends Omit<YearShortfallOptions, "starts"> {
  /** The length of the window in days from `at`, more than 0. The events that start in the window count. */
  readonly days: number;
  /** The live chances of the cases. A case can have more than one. */
  readonly live?: readonly LiveChance[] | undefined;
  /**
   * The footprint of one event of each case at the place, in square kilometres, by the code of the case. Since 0.8.41.
   * Example: the reach of a prior times the area of the region of the prior (`hazardFootprints` of stack-hazards).
   */
  readonly footprints?: Readonly<Record<string, number>> | undefined;
}

/** A value with the two ends of its range. */
export interface Ranged {
  readonly value: number;
  readonly low: number;
  readonly high: number;
}

/** The risk of one case in the window of `riskNow`. Since 0.8.40. */
export interface RiskCase {
  readonly case: string;
  readonly title: string;
  /** The parts that the case cuts, in the order of its cuts. */
  readonly parts: readonly string[];
  /** `live` when a live chance is above the chance of the prior at its high end, otherwise `prior`. */
  readonly basis: "prior" | "live";
  /**
   * The expected count of the events of the case at the place in the window.
   * The prior gives `perYear * reach * days / 365`, with the range from the interval of the prior.
   * A live chance raises each end to the live chance at that end, because an event that comes gives one or more events.
   */
  readonly events: Ranged;
  /** The chance of one or more events in the window: `1 - exp(-events)` for the prior, at least the live chance. */
  readonly chance: Ranged;
  /** The live chances of the case, in the order of the input, each with its share. */
  readonly live: readonly ScaledChance[];
  /** The prior of the case at the place, or `undefined` for a case with only live chances. */
  readonly prior: Prior | undefined;
  /** The endurance of one event that starts at `at`. */
  readonly endurance: Endurance;
  /** The shortfall of one event that starts at `at`. */
  readonly shortfall: Shortfall;
  /** The expected user-days of the window: `events` times the shortfall of one event, with the range from the ends of `events`. */
  readonly expected: ShortfallDays & { readonly low: ShortfallDays; readonly high: ShortfallDays };
}

/** The risk at one place in the window: the risk of each case and the sums. Since 0.8.40. */
export interface RiskNow {
  readonly place: string;
  readonly at: string;
  readonly days: number;
  /** The risk of each case with a prior at the place or a live chance, the largest expected user-days first. */
  readonly cases: readonly RiskCase[];
  /**
   * The expected user-days of the window, summed over the cases. `low` and `high` put each case at each end of its range.
   * Each end holds only for each case alone, so the two values are a range, not a joint interval.
   */
  readonly expected: ShortfallDays & { readonly low: ShortfallDays; readonly high: ShortfallDays };
  /** The cases of the layer with no prior at the place and no live chance. They are no read, not a risk of 0. */
  readonly unread: readonly string[];
  /** The live chances whose case is not in the layer. They are no read. */
  readonly unknown: readonly LiveChance[];
  /** The weakest bound of the shortfalls of the cases with expected events more than 0. */
  readonly bound: CutBound;
}

/** The source of the prior of a case with only live chances. Its rate is 0, so the case counts only by its live chance. */
const NO_PRIOR = "riskNow: no prior at the place";

/**
 * This function gives the risk at one place in a window of `days` from `at`. For each hazard case, it gives the chance
 * of an event in the window and the parts that the case cuts. It also gives the endurance and the shortfall of one
 * event, and the expected user-days.
 *
 * - The chance of a case comes from its prior at the place (`perYear * reach`), for the days of the window.
 * - A live chance of a case (for example from an open alert that covers the place) raises its chance. The chance is the
 *   largest of the prior and its live chances at each end. The reports of one event are not independent, so two live
 *   chances of one case do not add.
 * - The band of a live chance is the chance of an event in the area of its source. One event reaches only a part of
 *   that area. Thus the band at the place is the band times the share `min(1, footprint / areaKm2)`.
 * - A live chance with no share (no footprint of the case or no area) raises only the high end. The share can be 0,
 *   so the low end and the point value stay those of the prior.
 * - The point value of a live chance with a share is the middle of its scaled band.
 * - The endurance and the shortfall are those of one event that starts at `at` (`yearShortfall` with one start date).
 * - A case with no prior and no live chance is in `unread`.
 * - A live chance of a case that is not in the layer is in `unknown`.
 *
 * @param layer - The endurance layer, with its cases and priors
 * @param place - The place of the priors
 * @param options - The date, the window, the live chances, the stack or the parts that are also down, the horizon and the share
 * @throws RangeError for a bad window or live chance, or for the faults of `yearShortfall`
 */
export function riskNow(layer: EnduranceLayer, place: string, options: RiskNowOptions): RiskNow {
  const days = options.days;
  if (!(Number.isFinite(days) && days > 0)) throw new RangeError(`The window ${String(days)} is not a finite number of days more than 0.`);
  const live = options.live ?? [];
  for (const item of live) {
    if (!(item.low >= 0 && item.low <= item.high && item.high <= 1)) {
      throw new RangeError(`The live chance of the case ${item.case} from ${item.source} is ${String(item.low)} to ${String(item.high)}: it is not a band in [0, 1].`);
    }
    if (item.areaKm2 !== undefined && !(Number.isFinite(item.areaKm2) && item.areaKm2 > 0)) {
      throw new RangeError(`The area of the live chance of the case ${item.case} from ${item.source} is ${String(item.areaKm2)}: it is not a finite number more than 0.`);
    }
  }
  const footprints = options.footprints ?? {};
  for (const [id, area] of Object.entries(footprints)) {
    if (!(Number.isFinite(area) && area >= 0)) throw new RangeError(`The footprint of the case ${id} is ${String(area)}: it is not a finite number of 0 or more.`);
  }
  const cases = layer.cases ?? [];
  const caseIds = new Set(cases.map((item) => item.case));
  const priorOf = (id: string): Prior | undefined => (layer.priors ?? []).find((item) => item.case === id && item.place === place);
  // A case with only live chances gets a prior of rate 0, so yearShortfall gives its endurance and its shortfall.
  const liveOnly = cases.filter((item) => priorOf(item.case) === undefined && live.some((chance) => chance.case === item.case));
  const zero = liveOnly.map((item): Prior => ({ case: item.case, place, perYear: 0, reach: 1, source: NO_PRIOR, asOf: options.at }));
  const { live: _live, days: _days, footprints: _footprints, ...rest } = options;
  const year = yearShortfall({ ...layer, priors: [...(layer.priors ?? []), ...zero] }, place, { ...rest, starts: 1 });
  const share = days / 365;
  const out: RiskCase[] = [];
  for (const yearCase of year.cases) {
    const caseCuts = cases.find((item) => item.case === yearCase.case);
    if (caseCuts === undefined) continue;
    const prior = priorOf(yearCase.case);
    const footprint = footprints[yearCase.case];
    const chances = live.filter((item) => item.case === yearCase.case).map((item): ScaledChance => ({ ...item, share: shareOf(footprint, item.areaKm2) }));
    const base = { value: yearCase.rate * share, low: (yearCase.rateInterval?.[0] ?? yearCase.rate) * share, high: (yearCase.rateInterval?.[1] ?? yearCase.rate) * share };
    // A chance with no share raises only the high end: its share can be 0, and it can be 1.
    const read = chances.filter((item) => item.share !== undefined);
    const liveLow = Math.max(0, ...read.map((item) => item.low * (item.share ?? 0)));
    const liveHigh = Math.max(0, ...chances.map((item) => item.high * (item.share ?? 1)));
    const liveValue = Math.max(0, ...read.map((item) => ((item.low + item.high) / 2) * (item.share ?? 0)));
    const events = { value: Math.max(base.value, liveValue), low: Math.max(base.low, liveLow), high: Math.max(base.high, liveHigh) };
    const poisson = (count: number): number => 1 - Math.exp(-count);
    const chance = { value: Math.max(poisson(base.value), liveValue), low: Math.max(poisson(base.low), liveLow), high: Math.max(poisson(base.high), liveHigh) };
    const basis = chances.length > 0 && liveHigh > poisson(base.high) ? "live" : "prior";
    out.push({
      case: yearCase.case,
      title: caseCuts.title,
      parts: [...new Set(caseCuts.cuts.map((cut) => cut.part))],
      basis,
      events,
      chance,
      live: chances,
      prior,
      endurance: yearCase.endurance,
      shortfall: yearCase.shortfall,
      expected: { ...times(yearCase.shortfall, events.value), low: times(yearCase.shortfall, events.low), high: times(yearCase.shortfall, events.high) },
    });
  }
  out.sort((a, b) => compareDays(layer, b.expected, a.expected));
  const expected = { ...sum(layer, out.map((item) => item.expected)), low: sum(layer, out.map((item) => item.expected.low)), high: sum(layer, out.map((item) => item.expected.high)) };
  const read = new Set(out.map((item) => item.case));
  const bound = weakestBound(out.filter((item) => item.events.value > 0).map((item) => item.shortfall.bound));
  return {
    place,
    at: options.at,
    days,
    cases: out,
    expected,
    unread: cases.map((item) => item.case).filter((id) => !read.has(id)),
    unknown: live.filter((item) => !caseIds.has(item.case)),
    bound,
  };
}

/** This function gives the share of an area that one event reaches, `min(1, footprint / area)`, or `undefined` with no read. */
function shareOf(footprint: number | undefined, area: number | undefined): number | undefined {
  if (footprint === undefined || area === undefined) return undefined;
  return Math.min(1, footprint / area);
}

/** This function gives the user-days of a shortfall times a count of events. */
function times(shortfall: ShortfallDays, count: number): ShortfallDays {
  const scale = (record: Readonly<Record<string, number>>): Record<string, number> => Object.fromEntries(Object.entries(record).map(([level, value]) => [level, value * count]));
  return { levels: scale(shortfall.levels), independent: scale(shortfall.independent), upper: scale(shortfall.upper) };
}

/** This function gives the sum of the user-days of a list, with each level of the layer. */
function sum(layer: EnduranceLayer, list: readonly ShortfallDays[]): ShortfallDays {
  const zero = (): Record<string, number> => Object.fromEntries(layer.levels.map((level) => [level, 0]));
  const out = { levels: zero(), independent: zero(), upper: zero() };
  for (const days of list) {
    for (const key of ["levels", "independent", "upper"] as const) {
      for (const [level, value] of Object.entries(days[key])) out[key][level] = (out[key][level] ?? 0) + value;
    }
  }
  return out;
}

/** This function compares the upper user-days of two values level by level, in the order of the levels of the layer. */
function compareDays(layer: EnduranceLayer, a: ShortfallDays, b: ShortfallDays): number {
  for (const level of layer.levels) {
    const difference = (a.upper[level] ?? 0) - (b.upper[level] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}
