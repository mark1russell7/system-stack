import { survivalAt, type Part } from "@mark1russell7/system-stack";
import { hazardCase, supplyState, type BasisOptions, type HazardCaseOptions } from "./case.ts";
import { SUPPLY_PARTS, type Hazard, type HazardList } from "./hazard.ts";

// The profile of a case: the state of each reference part at the start of each horizon. A case is then a point in the space of the parts.

/** The options of `caseProfile`. Since 0.7.20. */
export interface ProfileOptions extends BasisOptions {
  /** The region of the user, as in `hazardCase`. */
  readonly region?: HazardCaseOptions["region"];
  /** The reference parts of the profile, in their order. The default is `SUPPLY_PARTS`. */
  readonly parts?: readonly Part[] | undefined;
}

/** The chance that a case stops a part at one start, as an interval. Since 0.7.20. */
export interface StopChance {
  /** The start, in days after the start of the case. */
  readonly days: number;
  /** The low end of the chance, in [0, 1]. */
  readonly low: number;
  /** The high end of the chance, in [`low`, 1]. */
  readonly high: number;
}

/**
 * The state of one reference part in a case. Since 0.7.20.
 *
 * `no-cut`: no source that the dataset read tells that the case can stop the part. It is no read, not a pass.
 * `no-law`: the case can stop the part, but no curve gives the duration. The field `reason` tells why.
 * `cut`: the chance that the case stops the part at each start.
 */
export type PartProfile =
  | { readonly part: string; readonly state: "no-cut" }
  | { readonly part: string; readonly state: "no-law"; readonly title: string; readonly reason: string }
  | { readonly part: string; readonly state: "cut"; readonly title: string; readonly bound: "law" | "upper"; readonly chances: readonly StopChance[] };

/** The profile of a case: the state of each reference part at each start. Since 0.7.20. */
export interface CaseProfile {
  readonly case: string;
  readonly title: string;
  /** The starts, in days, in the order of the input. */
  readonly starts: readonly number[];
  readonly parts: readonly PartProfile[];
}

/** The reason of a cut with a law but with no curve for the region of the user. */
export const NO_REGION_CURVE = "The law of the cut has no curve for the region of the user.";

/** The reason of a dependent cut whose cause has no curve. */
export const NO_CAUSE_CURVE = "The cut follows the stop of another part, and that cause has no curve.";

/** The reason of a dependent cut whose curve is no bound of the true days. */
export const NO_BOUND_CURVE = "The curve of this dependent cut is no bound of its true days.";

/**
 * This function gives the profile of a case: for each reference part, the chance that the case stops the part at each start.
 * The chance at a start is the share of the cut times the chance that the cut still holds then (`survivalAt` of the core).
 * A cut with no share is a full cut, with the share 1.
 *
 * The sampling band of the law, when it has one, gives the ends of the interval. With no band, the two ends use the curve.
 * A dependent cut with an upper curve gives the low end 0, because the curve is only an upper bound.
 * The function is pure.
 *
 * @param starts - The start of each horizon, in days after the start of the case, for example 0, 5 minutes, 5 hours and 5 days.
 * @throws RangeError when a start is not a finite number of 0 or more.
 */
export function caseProfile(list: HazardList, hazard: Hazard, starts: readonly number[], options: ProfileOptions = {}): CaseProfile {
  for (const days of starts) {
    if (!Number.isFinite(days) || days < 0) throw new RangeError(`A start must be a finite number of days of 0 or more, not ${String(days)}.`);
  }
  const basis = options.assessed === undefined ? {} : { assessed: options.assessed };
  const cuts = hazardCase(list, hazard, { ...basis, ...(options.region === undefined ? {} : { region: options.region }) }).cuts;
  const parts = (options.parts ?? SUPPLY_PARTS).map((part): PartProfile => {
    const state = supplyState(hazard, part.id, basis);
    if (state.state === "no-read") return { part: part.id, state: "no-cut" };
    const title = state.cut.title;
    const cut = cuts.find((item) => item.part === part.id);
    const curve = cut?.duration;
    if (cut === undefined || curve === undefined) {
      const law = state.cut.duration;
      const reason = state.cut.follows !== undefined ? NO_CAUSE_CURVE : law.read ? NO_REGION_CURVE : law.reason;
      return { part: part.id, state: "no-law", title, reason };
    }
    if (cut.bound === "none") return { part: part.id, state: "no-law", title, reason: NO_BOUND_CURVE };
    const bound = cut.bound === "upper" ? "upper" : "law";
    const shareLow = state.cut.share?.low ?? 1;
    const shareHigh = state.cut.share?.high ?? 1;
    const chances = starts.map((days): StopChance => {
      const high = shareHigh * survivalAt(cut.band?.high ?? curve, days);
      const low = bound === "upper" ? 0 : Math.min(high, shareLow * survivalAt(cut.band?.low ?? curve, days));
      return { days, low, high };
    });
    return { part: part.id, state: "cut", title, bound, chances };
  });
  return { case: hazard.case, title: hazard.title, starts: [...starts], parts };
}
