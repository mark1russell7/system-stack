import { NUMBER_RING, pathSetReliability } from "@mark1russell7/collections/graph";
import { pathSets, type CaseCuts, type PathOptions, type Stack } from "@mark1russell7/system-stack";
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
 */
export type WorksChance = { readonly kind: "exact"; readonly value: number; readonly low: number; readonly high: number; readonly importance: readonly PartImportance[]; readonly assumed: readonly string[] } | { readonly kind: "budget" };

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
 *
 * The function is pure.
 *
 * @throws RangeError when a chance of a part of the paths is not from 0 to 1, or an option is not valid. With
 * `within`, also when the wait or the delay of a part of the paths is not valid.
 */
export function worksChance(layer: RiskLayer, stack: Stack, part: string, options: ChanceOptions = {}): WorksChance {
  const { within } = options;
  if (within !== undefined && !(within >= 0)) throw new RangeError(`The limit of time ${String(within)} is not a time of 0 or more.`);
  const paths = pathSets(stack, part, options);
  if (paths.kind === "budget") return paths;
  if (paths.sets.length === 0) return { kind: "exact", value: 0, low: 0, high: 0, importance: [], assumed: [] };
  // The part itself is first: it is a part of each path. Then each part of the paths, in the sequence of the stack.
  const used = new Set(paths.sets.flat());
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
  const sets = paths.sets.map((set) => [part, ...set].map((id) => index.get(id) ?? 0));
  const limits = options.maxSteps === undefined ? {} : { maxSteps: options.maxSteps };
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
  const importance = ids.map((id) => ({ part: id, importance: result.importance[index.get(id) ?? 0] ?? 0 })).sort((a, b) => b.importance - a.importance);
  return { kind: "exact", value: result.value, low: low.value, high: high.value, importance, assumed: ids.filter((id) => id !== part && !records.has(id)) };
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
 * - The chance is thus the chance when each cut of the case occurs. It does not use the duration of a cut.
 *
 * The function is pure.
 *
 * @throws RangeError as `worksChance`
 */
export function caseChances(layer: RiskLayer, stack: Stack, part: string, cases: readonly CaseCuts[], options: ChanceOptions = {}): CaseChance[] {
  const ids = new Set(stack.parts.map((entry) => entry.id));
  return cases.map((item) => {
    const cut = [...new Set(item.cuts.map((entry) => entry.part).filter((id) => ids.has(id)))];
    const down = [...(options.down ?? []), ...cut];
    return { case: item.case, title: item.title, cut, chance: worksChance(layer, stack, part, { ...options, down }) };
  });
}

/**
 * This function gives the worst case of the results of `caseChances`: the case with the smallest low end of its chance.
 * A result with no value (`budget`) comes first, because its chance is not known. Of two cases with one low end, the first stays.
 * An empty list gives `undefined`. The function is pure.
 */
export function worstCase(results: readonly CaseChance[]): CaseChance | undefined {
  const low = (result: CaseChance): number => (result.chance.kind === "budget" ? -1 : result.chance.low);
  let worst: CaseChance | undefined;
  for (const result of results) if (worst === undefined || low(result) < low(worst)) worst = result;
  return worst;
}
