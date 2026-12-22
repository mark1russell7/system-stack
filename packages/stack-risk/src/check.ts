import { dayNumber, needParts, partsById, pathSets, stopSets, works, type CaseCuts, type Fault, type Stack } from "@mark1russell7/system-stack";
import { caseChances, chanceMemo, hasBounds, worksChance, type WorksChance } from "./chance.ts";
import { withPaths } from "./delivery.ts";
import { delayFault, firstGoals, intervalValid, isChance, pathFault, type Accepted, type RiskLayer } from "./layer.ts";

// The gate of the risk layer. A gate that passes tells that each goal holds: no set of parts stops a part with fewer
// failures than its goal permits, unless a record accepts the set, and each chance is not less than its goal.

/** These are the codes of the faults of a risk layer. */
export const RISK_CODES: readonly [
  "goal-part",
  "goal-duplicate",
  "goal-survives",
  "goal-chance",
  "goal-within",
  "chance-part",
  "chance-duplicate",
  "chance-range",
  "chance-delay",
  "accept-part",
  "accept-stop",
  "accept-date",
  "stopped",
  "stop-set",
  "accept-old",
  "accept-unused",
  "chance-none",
  "chance-low",
  "no-read",
  "goal-hazard",
  "case-none",
  "case-low",
  "path-duplicate",
  "path-part",
  "path-range",
  "path-short",
] = [
  "goal-part",
  "goal-duplicate",
  "goal-survives",
  "goal-chance",
  "goal-within",
  "chance-part",
  "chance-duplicate",
  "chance-range",
  "chance-delay",
  "accept-part",
  "accept-stop",
  "accept-date",
  "stopped",
  "stop-set",
  "accept-old",
  "accept-unused",
  "chance-none",
  "chance-low",
  "no-read",
  "goal-hazard",
  "case-none",
  "case-low",
  "path-duplicate",
  "path-part",
  "path-range",
  "path-short",
];

/** A code of a fault of a risk layer. */
export type RiskCode = (typeof RISK_CODES)[number];

/** A fault of a risk layer. Its field `at` is the `id` of the part of the record. */
export interface RiskFault extends Fault {
  readonly code: RiskCode;
  /** The parts of the fault: the stop set, or the parts with no chance record. */
  readonly parts?: readonly string[] | undefined;
}

/** The options of the gate. */
export interface RiskOptions {
  /** The date of the check, as `YYYY-MM-DD`. The gate has no clock: the caller gives the date. */
  readonly today: string;
  /** The largest count of sets in one step of a search. The default is the default of the core, 4096. */
  readonly maxSets?: number | undefined;
  /** The largest count of steps of the calculation of a chance. The default is 1000000. */
  readonly maxSteps?: number | undefined;
  /**
   * When true, a calculation of a chance that passes `maxSteps` gives an interval (the option `interval` of `worksChance`).
   * The default is false. The gate then decides when the full interval is on one side of the goal, and else gives `no-read`.
   */
  readonly interval?: boolean | undefined;
  /**
   * The hazard cases of the region of the stack, for the goals with a field `hazard`. Each case cuts some parts at the same time.
   * A cut of a part that is not in the stack has no effect.
   */
  readonly cases?: readonly CaseCuts[] | undefined;
}

/** This function gives the text of a set of parts for a message, for example `["card", "push"]`. */
function setText(parts: readonly string[]): string {
  return `[${parts.map((id) => `"${id}"`).join(", ")}]`;
}

/** This function gives the text of a chance and of its interval for a message, for example `0.9` or `0.9 (0.8 to 0.95)`. */
function chanceText(record: { readonly works: number; readonly low?: number | undefined; readonly high?: number | undefined }): string {
  const { works, low, high } = record;
  return low === undefined && high === undefined ? String(works) : `${String(works)} (${String(low ?? works)} to ${String(high ?? works)})`;
}

/** This function gives the rule of an interval for a message, when the record has an interval. */
function rangeText(record: { readonly low?: number | undefined; readonly high?: number | undefined }): string {
  return record.low === undefined && record.high === undefined ? "" : ", with low <= works <= high";
}

/** This function gives one key for each set of parts. The sequence of the parts does not change the key. */
function setKey(parts: readonly string[]): string {
  return JSON.stringify([...new Set(parts)].sort());
}

/**
 * This function gives each fault of a risk layer for a stack. An empty list tells that the gate passes.
 * The gate examines the design: each part of the stack is in operation. `goalStates` gives the state with parts that are down.
 *
 * The records:
 * - `goal-part`: a goal names no part of the stack.
 * - `goal-duplicate`: two goals name one part.
 * - `goal-survives`: the count of a goal is not a whole number from 0.
 * - `goal-chance`: the chance of a goal is not from 0 to 1.
 * - `goal-within`: the limit of time of a goal is not a time of 0 or more, or the goal has no chance.
 * - `chance-part`: a chance record names no part of the stack, or a kind record names a kind with no part.
 * - `chance-duplicate`: two chance records name one part, or two kind records name one kind.
 * - `chance-range`: the chance of a part or of a kind is not from 0 to 1, or its interval does not hold it.
 * - `chance-delay`: the wait of a part or of a kind is not a time of 0 or more. Or its delay points are not in order.
 * - `accept-part`: an accepted risk names a part with no goal.
 * - `accept-stop`: an accepted risk names no part, or a part that is not in the stack.
 * - `accept-date`: the last date of an accepted risk is not a date.
 *
 * The goals:
 * - `stopped`: the part of a goal does not work, with each part of the stack in operation.
 * - `stop-set`: the failure of a set of parts stops a part, and the goal is to survive a set of that size. No record accepts the set.
 * - `accept-old`: the acceptance of a stop set ended before `today`.
 * - `accept-unused`: an accepted risk names a set that is no stop set of its goal. Remove the record.
 * - `chance-none`: a goal has a chance, and a part of its paths has no chance record of the part or of its kind.
 * - `chance-low`: the low end of the chance that a part works is less than the chance of its goal. With a limit of time, the part
 *   must also end its work in time.
 * - `no-read`: a search passed its limit. The gate has no result for the goal, so it does not pass. With the option `interval`,
 *   an interval of a chance on one side of the goal gives a result. A low bound at the goal or more passes. A high bound
 *   under the goal gives `chance-low` or `case-low`. An interval that holds the goal gives `no-read`.
 * - `goal-hazard`: the chance of a goal in each hazard case is not from 0 to 1.
 * - `case-none`: a goal has a chance in each hazard case, and the gate got no case. Then the gate has no result for the goal.
 * - `case-low`: in a hazard case, the low end of the chance that a part works is less than the field `hazard` of its goal.
 *   Each cut part of the case is down. A case with parts with no chance record gives `chance-none`, one time for each goal.
 *
 * The paths of messages:
 * - `path-duplicate`: two paths have one `id`.
 * - `path-part`: a path serves a part that is not in the stack, or one of its needs names such a part.
 * - `path-range`: the cost, the capacity or the time-out of a path is less than 0 or is not finite. Or its delay points are not in order.
 * - `path-short`: the parts of a path work, and the function that the path serves does not. The path forgets a part, so its chance is too high.
 *
 * The faults are in the sequence of the chance records, the kind records, the accepted risks, the goals and the paths. The function is pure.
 *
 * @throws RangeError when `today` is not a date `YYYY-MM-DD`, or `maxSets` or `maxSteps` is not valid
 */
export function checkRisk(layer: RiskLayer, stack: Stack, options: RiskOptions): RiskFault[] {
  const today = dayNumber(options.today);
  if (today === undefined) throw new RangeError(`The date "${options.today}" is not a date of the form YYYY-MM-DD.`);
  const limits = {
    ...(options.maxSets === undefined ? {} : { maxSets: options.maxSets }),
    ...(options.maxSteps === undefined ? {} : { maxSteps: options.maxSteps }),
    ...(options.interval === true ? { interval: true } : {}),
  };
  // The goals and the hazard cases share one memo: many of them have the same path sets.
  const memo = chanceMemo(layer, stack);
  const faults: RiskFault[] = [];
  const add = (code: RiskCode, at: string, message: string, more: { readonly other?: string; readonly parts?: readonly string[] } = {}): void => {
    faults.push({ level: "error", code, at, message, ...more });
  };
  const parts = partsById(stack);

  const chanceParts = new Set<string>();
  let chancesValid = true;
  for (const chance of layer.chances ?? []) {
    const at = chance.part;
    if (chanceParts.has(at)) {
      add("chance-duplicate", at, `Two chance records name the part "${at}".`);
      continue;
    }
    chanceParts.add(at);
    if (!parts.has(at)) add("chance-part", at, `A chance record names "${at}", which is no part of the stack.`);
    if (!intervalValid(chance)) {
      add("chance-range", at, `The chance ${chanceText(chance)} of "${at}" is not from 0 to 1${rangeText(chance)}.`);
      chancesValid = false;
    }
    const fault = delayFault(chance);
    if (fault !== undefined) {
      add("chance-delay", at, fault);
      chancesValid = false;
    }
  }

  const kinds = new Set(stack.parts.map((part) => part.kind));
  const kindRecords = new Set<string>();
  for (const record of layer.kinds ?? []) {
    const at = record.kind;
    if (kindRecords.has(at)) {
      add("chance-duplicate", at, `Two kind records name the kind "${at}".`);
      continue;
    }
    kindRecords.add(at);
    if (!kinds.has(at)) add("chance-part", at, `A kind record names the kind "${at}", and no part of the stack has it.`);
    if (!intervalValid(record)) {
      add("chance-range", at, `The chance ${chanceText(record)} of the kind "${at}" is not from 0 to 1${rangeText(record)}.`);
      chancesValid = false;
    }
    const fault = delayFault({ part: `kind ${at}`, works: record.works, wait: record.wait, delay: record.delay });
    if (fault !== undefined) {
      add("chance-delay", at, fault);
      chancesValid = false;
    }
  }

  const goals = new Map(firstGoals(layer).map((goal) => [goal.part, goal]));
  // Each accepted risk with a correct form, with the key of its set. `used` tells that the set is a stop set of its goal.
  const accepted: { readonly record: Accepted; readonly key: string; readonly ended: boolean; used: boolean }[] = [];
  for (const record of layer.accepted ?? []) {
    const at = record.part;
    let valid = true;
    if (!goals.has(at)) {
      add("accept-part", at, `An accepted risk names "${at}", which has no goal.`);
      valid = false;
    }
    if (record.stop.length === 0) {
      add("accept-stop", at, `An accepted risk of "${at}" names no part.`);
      valid = false;
    }
    for (const id of record.stop) {
      if (parts.has(id)) continue;
      add("accept-stop", at, `An accepted risk of "${at}" names "${id}", which is no part of the stack.`, { other: id });
      valid = false;
    }
    const last = record.until === undefined ? undefined : dayNumber(record.until);
    if (record.until !== undefined && last === undefined) {
      add("accept-date", at, `The date "${record.until}" of an accepted risk of "${at}" is not a date of the form YYYY-MM-DD.`);
      valid = false;
    }
    if (valid) accepted.push({ record, key: setKey(record.stop), ended: last !== undefined && last < today, used: false });
  }

  // The goals whose stop sets the gate read. An accepted risk of a different goal gets no examination.
  const read = new Set<string>();
  const seen = new Set<string>();
  for (const goal of layer.goals) {
    const at = goal.part;
    if (seen.has(at)) {
      add("goal-duplicate", at, `Two goals name the part "${at}".`);
      continue;
    }
    seen.add(at);
    if (!parts.has(at)) {
      add("goal-part", at, `A goal names "${at}", which is no part of the stack.`);
      continue;
    }
    const counted = Number.isInteger(goal.survives) && goal.survives >= 0;
    if (!counted) add("goal-survives", at, `The count ${String(goal.survives)} of the goal of "${at}" is not a whole number from 0.`);
    if (goal.chance !== undefined && !isChance(goal.chance)) add("goal-chance", at, `The chance ${String(goal.chance)} of the goal of "${at}" is not from 0 to 1.`);
    const { within } = goal;
    const timed = within === undefined || (within >= 0 && goal.chance !== undefined);
    if (within !== undefined && !(within >= 0)) add("goal-within", at, `The limit of time ${String(within)} of the goal of "${at}" is not a time of 0 or more.`);
    else if (within !== undefined && goal.chance === undefined) add("goal-within", at, `The goal of "${at}" has a limit of time and no chance.`);
    if (!works(stack, at)) {
      add("stopped", at, `The part "${at}" does not work, with each part of the stack in operation: one of its needs does not hold.`);
      continue;
    }
    if (counted) {
      const stops = stopSets(stack, at, { ...limits, size: goal.survives });
      if (stops.kind === "budget") add("no-read", at, `The search of the stop sets of "${at}" passed its limit. The gate has no result for this goal.`);
      else {
        read.add(at);
        for (const set of stops.sets) {
          const key = setKey(set);
          const records = accepted.filter((entry) => entry.record.part === at && entry.key === key);
          for (const entry of records) entry.used = true;
          if (records.some((entry) => !entry.ended)) continue;
          const old = records[0];
          if (old === undefined) {
            add("stop-set", at, `The failure of the set ${setText(set)} stops "${at}". The goal of "${at}" is to survive each set of ${String(goal.survives)} or fewer parts.`, { parts: set });
          } else {
            add("accept-old", at, `The acceptance of the stop set ${setText(set)} of "${at}" ended on ${old.record.until ?? ""}. The failure of the set stops "${at}".`, { parts: set });
          }
        }
      }
    }
    const { hazard } = goal;
    if (hazard !== undefined && !isChance(hazard)) add("goal-hazard", at, `The chance ${String(hazard)} of the goal of "${at}" in each hazard case is not from 0 to 1.`);
    if (!chancesValid || !timed) continue;
    const chanceLimits = within === undefined ? { ...limits, memo } : { ...limits, memo, within };
    const what = within === undefined ? "works" : `works and ends within ${String(within)} seconds`;
    const valueText = (chance: WorksChance): string => {
      if (chance.kind === "budget") return `from ${String(chance.low)} to ${String(chance.high)} (the calculation passed its limit)`;
      return chance.low === chance.value ? String(chance.value) : `${String(chance.value)}, with the low end ${String(chance.low)}`;
    };
    // The result of one chance against its goal: "pass", "low" or "none" (no result). A result with bounds decides only when the
    // full interval is on one side of the goal. The true low end is from the low bound to the high bound.
    const verdict = (chance: WorksChance, target: number): "pass" | "low" | "none" => {
      if (chance.kind === "exact") return chance.low < target ? "low" : "pass";
      if (!hasBounds(chance)) return "none";
      if (chance.low >= target) return "pass";
      return chance.high < target ? "low" : "none";
    };
    const openText = (chance: WorksChance): string => (hasBounds(chance) ? ` The chance is ${valueText(chance)}, and the interval holds the goal.` : "");
    let named = false;
    const none = (assumed: readonly string[], when: string): void => {
      if (named) return;
      named = true;
      add("chance-none", at, `The goal of "${at}" has a chance${when}, and these parts of its paths have no chance record of the part or of its kind: ${setText(assumed)}.`, { parts: assumed });
    };
    if (goal.chance !== undefined && isChance(goal.chance)) {
      const chance = worksChance(layer, stack, at, chanceLimits);
      const result = verdict(chance, goal.chance);
      if (chance.kind === "budget" && !hasBounds(chance)) add("no-read", at, `The calculation of the chance of "${at}" passed its limit. The gate has no result for this goal.`);
      else if ((chance.assumed ?? []).length > 0) none(chance.assumed ?? [], "");
      else if (result === "none") add("no-read", at, `The calculation of the chance of "${at}" passed its limit.${openText(chance)} The gate has no result for this goal.`);
      else if (result === "low") add("chance-low", at, `The chance that "${at}" ${what} is ${valueText(chance)}. The goal is ${String(goal.chance)}.`);
    }
    if (hazard === undefined || !isChance(hazard)) continue;
    const cases = options.cases ?? [];
    if (cases.length === 0) {
      add("case-none", at, `The goal of "${at}" has a chance in each hazard case, and the gate got no case. The gate has no result for this goal.`);
      continue;
    }
    for (const result of caseChances(layer, stack, at, cases, chanceLimits)) {
      const { chance } = result;
      const decided = verdict(chance, hazard);
      if (chance.kind === "budget" && !hasBounds(chance)) add("no-read", at, `The calculation of the chance of "${at}" in the case "${result.case}" passed its limit. The gate has no result for this goal.`);
      else if ((chance.assumed ?? []).length > 0) none(chance.assumed ?? [], " in each hazard case");
      else if (decided === "none") add("no-read", at, `The calculation of the chance of "${at}" in the case "${result.case}" passed its limit.${openText(chance)} The gate has no result for this goal.`);
      else if (decided === "low") {
        add("case-low", at, `In the case "${result.case}", the chance that "${at}" ${what} is ${valueText(chance)}. The goal in each hazard case is ${String(hazard)}.`, { parts: result.cut });
      }
    }
  }

  for (const entry of accepted) {
    const at = entry.record.part;
    if (entry.used || !read.has(at)) continue;
    const survives = goals.get(at)?.survives ?? 0;
    add("accept-unused", at, `An accepted risk of "${at}" names the set ${setText(entry.record.stop)}. It is no stop set of "${at}" of ${String(survives)} or fewer parts.`, { parts: entry.record.stop });
  }

  const paths = new Set<string>();
  for (const path of layer.paths ?? []) {
    const at = path.for;
    if (paths.has(path.id)) {
      add("path-duplicate", at, `Two paths have the id "${path.id}".`);
      continue;
    }
    paths.add(path.id);
    const fault = pathFault(path);
    if (fault !== undefined) add("path-range", at, fault);
    const unknown = [...new Set([at, ...path.needs.flatMap(needParts)])].filter((id) => !parts.has(id));
    for (const id of unknown) add("path-part", at, `The path "${path.id}" names "${id}", which is no part of the stack.`, { other: id });
    if (unknown.length > 0) continue;
    const joined = withPaths(stack, [path]);
    const sets = pathSets(joined.stack, joined.partOf(path), limits);
    if (sets.kind === "budget") {
      add("no-read", at, `The search of the parts of the path "${path.id}" passed its limit. The gate has no result for this path.`);
      continue;
    }
    // The path must be sufficient: with only the parts of one of its sets in operation, the function works.
    for (const set of sets.sets) {
      const up = new Set([at, ...set]);
      if (works(stack, at, stack.parts.map((part) => part.id).filter((id) => !up.has(id)))) continue;
      add("path-short", at, `The parts ${setText(set)} of the path "${path.id}" work, and "${at}" does not. The path forgets a need of "${at}".`, { parts: set });
      break;
    }
  }
  return faults;
}
