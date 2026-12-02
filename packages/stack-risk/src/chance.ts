import { NUMBER_RING, pathSetReliability } from "@mark1russell7/collections/graph";
import { pathSets, shareFault, type CaseCuts, type PathOptions, type Stack } from "@mark1russell7/system-stack";
import { delayFault, inTimeChance, intervalValid, partChances, type Chance, type RiskLayer } from "./layer.ts";

// The chance that a part works, from the chance of each part of its paths. Each part works or fails alone.

/** The options of `worksChance`. */
export interface ChanceOptions extends PathOptions {
  /** The largest count of steps of the calculation. The default is 1000000. */
  readonly maxSteps?: number | undefined;
  /**
   * The limit of time in seconds from the event, from 0. With it, a part works only when it also ends its work within
   * the limit. `inTimeChance` gives that chance from the wait and the delay of its record. `Infinity` uses the last
   * point of each delay. Without it, the time has no effect.
   */
  readonly within?: number | undefined;
  /**
   * When true, a calculation that passes `maxSteps` gives the result `budget` with the bounds `low` and `high` and the list
   * `assumed`. The default is false: the result `budget` has no bounds. A search of the paths that passes `maxSets` has no bounds.
   */
  readonly interval?: boolean | undefined;
  /**
   * The store of the results of the calls with one layer and one stack, from `chanceMemo`. Since 0.2.22. Two calls with the
   * same path sets and the same limits then calculate one time. Without it, each call calculates.
   */
  readonly memo?: ChanceMemo | undefined;
}

/**
 * The store of the results of `worksChance` for one layer and one stack. Make it with `chanceMemo`, and give it in the
 * option `memo`. Since 0.2.22.
 *
 * The key of a result is the part, its path sets after the parts of `down`, `within`, `maxSteps` and `interval`. Many
 * hazard cases cut parts that are not in the paths of a goal, so their path sets are the same. Each result is the
 * result of the call with no memo, to the last digit.
 */
export interface ChanceMemo {
  /** The layer of the results. A call with a different layer throws a `RangeError`. */
  readonly layer: RiskLayer;
  /** The stack of the results. A call with a different stack throws a `RangeError`. */
  readonly stack: Stack;
  /** The results by their keys. */
  readonly results: Map<string, WorksChance>;
}

/** This function makes an empty store of the results of `worksChance` for the layer and the stack. */
export function chanceMemo(layer: RiskLayer, stack: Stack): ChanceMemo {
  return { layer, stack, results: new Map() };
}

/** The importance of one part for the chance that a different part works. */
export interface PartImportance {
  /** The `id` of the part. */
  readonly part: string;
  /** The Birnbaum importance: the chance when the part works, minus the chance when the part fails. */
  readonly importance: number;
}

/**
 * The result of `worksChance`.
 *
 * - `exact`: `value` is the chance that the part works. `importance` has the part and each part of its paths, from the
 *   largest importance. Parts with one importance are in the sequence of the stack, after the part itself.
 *
 *   `assumed` has the parts of the paths with no chance record of the part or of its kind, in the sequence of the
 *   stack. The part itself is not in `assumed`. `value` uses the chance 1 for each part in `assumed`.
 *
 *   `low` and `high` are the ends of the interval of the value. `low` uses the low end of each record, and the chance
 *   0 for each part in `assumed`, because its chance is not known. `high` uses the high end of each record, and the
 *   chance 1 for each part in `assumed`. Thus one part with no record gives `low` 0 when each path has it.
 *
 *   A part that cannot work has the value 0, the interval from 0 to 0 and two empty lists.
 * - `budget`: the search of the paths or the calculation passed its limit, so the result has no value.
 *
 *   Since 0.2.20, with the option `interval`, a calculation that passed its limit also gives `low`, `high` and `assumed`.
 *   The chance is from `low` to `high`, both included, as in the result `exact`. The interval also holds the error of the
 *   stop. Each open state of the expansion counts its best path for `low`, and the noisy-or of its paths for `high`.
 *   More steps give an interval that is not wider. A search of the paths that passed its limit gives no bounds.
 */
export type WorksChance =
  | { readonly kind: "exact"; readonly value: number; readonly low: number; readonly high: number; readonly importance: readonly PartImportance[]; readonly assumed: readonly string[] }
  | { readonly kind: "budget"; readonly low?: number | undefined; readonly high?: number | undefined; readonly assumed?: readonly string[] | undefined };

/** This function tells if a result `budget` has the bounds of the option `interval`. */
export function hasBounds(result: WorksChance): result is { readonly kind: "budget"; readonly low: number; readonly high: number; readonly assumed: readonly string[] } {
  return result.kind === "budget" && result.low !== undefined && result.high !== undefined && result.assumed !== undefined;
}

/** This function compares two texts by their code units. The language of the computer does not change the result. */
function compareTexts(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * This function gives the chance that a part of a stack works.
 *
 * - The part works when each part of one of its path sets works, and the part itself works.
 * - Each part works or fails alone, with the chance of its record in the layer, or else of the record of its kind.
 *   A part with neither record has the chance 1.
 * - A shared cause of failure is thus a part of the stack: a provider, an account or a power feed. Do not put it in a number.
 * - The value is exact: `pathSetReliability` of `@mark1russell7/collections/graph` counts a shared part one time.
 * - A part that does not work with the parts of `down` has the chance 0.
 * - With `within`, the chance of each part is the chance that it works and ends in time. The time of each part is
 *   independent of the others when its needs work. A path ends when its last part ends: the delays do not add. Thus
 *   give the wait and the delay of each part as its time from the event, for example the time of a copy to send.
 * - The sequence of the parts of the stack does not change the value or an importance, to the last digit.
 * - With the option `memo`, a call with the path sets and the limits of an earlier call gives the earlier result.
 *
 * The function is pure. A memo keeps only results, so the result does not change with it.
 *
 * @throws RangeError when a chance of a part of the paths is not from 0 to 1, or an option is not valid. With
 * `within`, also when the wait or the delay of a part of the paths is not valid. Also when `memo` is for a different
 * layer or stack.
 */
export function worksChance(layer: RiskLayer, stack: Stack, part: string, options: ChanceOptions = {}): WorksChance {
  const { within, memo } = options;
  if (within !== undefined && !(within >= 0)) throw new RangeError(`The limit of time ${String(within)} is not a time of 0 or more.`);
  if (memo !== undefined && (memo.layer !== layer || memo.stack !== stack)) throw new RangeError("The memo of worksChance is for a different layer or stack.");
  const paths = pathSets(stack, part, options);
  if (paths.kind === "budget") return paths;
  if (paths.sets.length === 0) return { kind: "exact", value: 0, low: 0, high: 0, importance: [], assumed: [] };
  if (memo === undefined) return setsChance(layer, stack, part, paths.sets, options);
  // String(within) keeps Infinity apart from no limit.
  const key = JSON.stringify([part, String(within), options.maxSteps ?? null, options.interval === true, paths.sets]);
  const known = memo.results.get(key);
  if (known !== undefined) return known;
  const result = setsChance(layer, stack, part, paths.sets, options);
  memo.results.set(key, result);
  return result;
}

/** This function gives the result of `worksChance` from the path sets of the part. The list of the sets is not empty. */
function setsChance(layer: RiskLayer, stack: Stack, part: string, pathList: readonly (readonly string[])[], options: ChanceOptions): WorksChance {
  const { within } = options;
  // The part itself is first: it is a part of each path. Then each part of the paths, in the sequence of the stack.
  const used = new Set(pathList.flat());
  const ids = [part, ...stack.parts.map((entry) => entry.id).filter((id, at, all) => id !== part && used.has(id) && all.indexOf(id) === at)];
  // The calculation gets the parts in one fixed order, the order of the texts of the ids.
  // Thus the sequence of the records of the stack does not change the last digits of the value.
  // The order of the path sets and of the parts of a set has no effect on the result of `pathSetReliability`.
  const fixed = [...ids].sort(compareTexts);
  const index = new Map(fixed.map((id, at) => [id, at]));
  const records = partChances(layer, stack);
  // Each record of the paths is examined first: a product of chances can hide a bad chance from `pathSetReliability`.
  const inTime = fixed.map((id) => {
    const record = records.get(id);
    if (record === undefined) return 1;
    if (!intervalValid(record)) {
      const rule = record.low === undefined && record.high === undefined ? "" : ", with low <= works <= high";
      throw new RangeError(`The chance ${String(record.works)} of "${id}" is not from 0 to 1${rule}.`);
    }
    if (within === undefined) return 1;
    const fault = delayFault(record);
    if (fault !== undefined) throw new RangeError(fault);
    return inTimeChance(record, within);
  });
  const sets = pathList.map((set) => [part, ...set].map((id) => index.get(id) ?? 0));
  const limits = { ...(options.maxSteps === undefined ? {} : { maxSteps: options.maxSteps }), interval: options.interval === true };
  // `end` gives the chance of a record, and `unknown` the chance of a part of the paths with no record.
  // The part itself with no record has the chance 1 at each end, as in `value`.
  const reliability = (end: (record: Chance) => number, unknown: number) =>
    pathSetReliability(sets, fixed.map((id, at) => {
      const record = records.get(id);
      if (record === undefined) return id === part ? 1 : unknown;
      return end(record) * (inTime[at] ?? 1);
    }), NUMBER_RING, limits);
  const result = reliability((record) => record.works, 1);
  if (result.kind === "budget") return { kind: "budget" };
  const low = reliability((record) => record.low ?? record.works, 0);
  const high = reliability((record) => record.high ?? record.works, 1);
  if (low.kind === "budget" || high.kind === "budget") return { kind: "budget" };
  const assumed = ids.filter((id) => id !== part && !records.has(id));
  // The three calculations have the same paths, so one of them is an interval when each is: the expansion does not use the chances.
  if (result.kind === "interval" || low.kind === "interval" || high.kind === "interval") {
    return { kind: "budget", low: low.kind === "interval" ? low.low : low.value, high: high.kind === "interval" ? high.high : high.value, assumed };
  }
  const importance = ids.map((id) => ({ part: id, importance: result.importance[index.get(id) ?? 0] ?? 0 })).sort((a, b) => b.importance - a.importance);
  return { kind: "exact", value: result.value, low: low.value, high: high.value, importance, assumed };
}

/** The chance that a part works in one hazard case, from `caseChances`. */
export interface CaseChance {
  /** The code of the case. */
  readonly case: string;
  /** The printed name of the case. */
  readonly title: string;
  /** The parts of the stack that the case cuts, in the sequence of the cuts, each one time. A cut of a part that is not in the stack has no effect. */
  readonly cut: readonly string[];
  /** The chance that the part works when each part of `cut` is down. */
  readonly chance: WorksChance;
}

/**
 * This function gives the chance that a part works in each hazard case, in the sequence of the cases.
 *
 * - A case cuts some parts at the same time, so their failures are not independent. `worksChance` takes each failure as
 *   independent, so the chance with no case can hide a common cause.
 * - In each case, each cut part is down, with the parts of the option `down`. Each other part keeps its chance.
 * - The chance does not use the duration of a cut.
 * - Since 0.2.19, a cut with a `share` stops its part only in that share of the case. One common cause gives the shares, so
 *   the cuts are comonotone: a draw `u` in [0, 1) cuts each part whose share is above `u`. The chance is the mixture of the
 *   chances of these nested sets of down parts. The high ends of the shares give `value` and `low`, and the low ends give `high`.
 *   Thus a share with the high end 1 keeps the full cut as the low end. `importance` and `assumed` are those of the full cut.
 * - A part with two cuts in one case takes the cut with the largest share. A cut with no share has the share 1.
 * - Since 0.2.20, with the option `interval`, a set of down parts with the bounds of `budget` adds its bounds to the mixture.
 *   The result is then `budget` with the mixed bounds. A set with no bounds gives `budget` with no bounds.
 *
 * The function is pure.
 *
 * @throws RangeError as `worksChance`, or when a share has a fault (`shareFault`).
 */
export function caseChances(layer: RiskLayer, stack: Stack, part: string, cases: readonly CaseCuts[], options: ChanceOptions = {}): CaseChance[] {
  const ids = new Set(stack.parts.map((entry) => entry.id));
  // The cases share one memo: a case that cuts no part of the paths has the path sets of the other cases.
  const shared = { ...options, memo: options.memo ?? chanceMemo(layer, stack) };
  return cases.map((item) => {
    const cut = [...new Set(item.cuts.map((entry) => entry.part).filter((id) => ids.has(id)))];
    const shares = new Map<string, { low: number; high: number }>();
    for (const entry of item.cuts) {
      if (!ids.has(entry.part)) continue;
      const fault = entry.share === undefined ? undefined : shareFault(entry.share);
      if (fault !== undefined) throw new RangeError(`caseChances: in the case "${item.case}", ${fault}`);
      const share = entry.share ?? { low: 1, high: 1 };
      const old = shares.get(entry.part);
      shares.set(entry.part, { low: Math.max(old?.low ?? 0, share.low), high: Math.max(old?.high ?? 0, share.high) });
    }
    const chanceWith = (parts: readonly string[]): WorksChance => worksChance(layer, stack, part, { ...shared, down: [...(options.down ?? []), ...parts] });
    const full = chanceWith(cut);
    if ((full.kind === "budget" && !hasBounds(full)) || cut.every((id) => (shares.get(id)?.low ?? 1) === 1)) return { case: item.case, title: item.title, cut, chance: full };
    const memo = new Map<string, WorksChance>([[cut.join("\n"), full]]);
    const chanceOf = (parts: readonly string[]): WorksChance => {
      const key = parts.join("\n");
      const known = memo.get(key);
      if (known !== undefined) return known;
      const result = chanceWith(parts);
      memo.set(key, result);
      return result;
    };
    const atHigh = shareMixture(cut, (id) => shares.get(id)?.high ?? 1, chanceOf);
    const atLow = shareMixture(cut, (id) => shares.get(id)?.low ?? 1, chanceOf);
    if (atHigh === undefined || atLow === undefined) return { case: item.case, title: item.title, cut, chance: { kind: "budget" } };
    const chance: WorksChance =
      full.kind === "exact" && atHigh.exact && atLow.exact
        ? { ...full, value: atHigh.value, low: atHigh.low, high: atLow.high }
        : { kind: "budget", low: atHigh.low, high: atLow.high, assumed: full.assumed ?? [] };
    return { case: item.case, title: item.title, cut, chance };
  });
}

/**
 * This function gives the mixture of the chances of the nested sets of down parts, for one share of each cut part.
 * A draw `u` in [0, 1) cuts each part whose share is above `u`. It gives `undefined` when a set passes the limit with no bounds.
 * A set with the bounds of `budget` adds its bounds, and `exact` is then false: `value` has no meaning.
 */
function shareMixture(cut: readonly string[], share: (id: string) => number, chanceOf: (parts: readonly string[]) => WorksChance): { value: number; low: number; high: number; exact: boolean } | undefined {
  const levels = [...new Set([0, ...cut.map(share)])].sort((a, b) => a - b);
  let value = 0;
  let low = 0;
  let high = 0;
  let exact = true;
  for (let at = 0; at < levels.length; at += 1) {
    const from = levels[at] ?? 0;
    const to = levels[at + 1] ?? 1;
    const weight = to - from;
    if (weight <= 0) continue;
    const result = chanceOf(cut.filter((id) => share(id) > from));
    if (result.kind === "budget") {
      if (!hasBounds(result)) return undefined;
      exact = false;
      low += weight * result.low;
      high += weight * result.high;
      continue;
    }
    value += weight * result.value;
    low += weight * result.low;
    high += weight * result.high;
  }
  return { value, low, high, exact };
}

/**
 * This function gives the worst case of the results of `caseChances`: the case with the smallest low end of its chance.
 * A result with no value (`budget`) comes first, because its chance is not known. Since 0.2.20, a result `budget` with bounds counts its low end. Of two cases with one low end, the first stays.
 * An empty list gives `undefined`. The function is pure.
 */
export function worstCase(results: readonly CaseChance[]): CaseChance | undefined {
  const low = (result: CaseChance): number => (result.chance.kind === "exact" ? result.chance.low : hasBounds(result.chance) ? result.chance.low : -1);
  let worst: CaseChance | undefined;
  for (const result of results) if (worst === undefined || low(result) < low(worst)) worst = result;
  return worst;
}
