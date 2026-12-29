import { dayNumber } from "@mark1russell7/system-stack";
import { app, each, ref, type Expr } from "@mark1russell7/vex";
import { HARD_LIMIT, HARD_LIMITS } from "./formulas.ts";
import type { Limit, Service, SpendLayer } from "./layer.ts";
import { LEVEL_TOLERANCE, USE_SOURCES, type GapKind, type UseGap, type UseRead } from "./reads.ts";
import { evaluateService, firstServices, spendSpace } from "./states.ts";
import type { UsePlan } from "./use-plan.ts";
import { numberOf } from "./values.ts";

// The hard limit that the use of a month reaches first, with the use that it does not count. This module is internal.
// A limit that starts in the month counts only the use from its first day, so its use is a difference of two amounts.

/** The keys of the hard limits in force of a service. The program evaluates at a service of the tree of `spendSpace`. */
const HARD_KEYS: Expr = app("keys", each(HARD_LIMITS, ref("kind")));

/** The hard limit of the use of a service in the month of the check. */
export interface UseLimit {
  /** The amount of the limit. A service with no hard limit in force has none, and a service whose use from the first day is not known has none. */
  readonly limit?: number | undefined;
  /** The used amount of the month that the limit does not count. It is 0 for a limit of the whole month. */
  readonly before: number;
  /** The first day of the limit, when it is in the month and after the first day of the month. */
  readonly from?: string | undefined;
  /** The limits whose use from the first day is not known. */
  readonly gaps: readonly UseGap[];
}

/** A correct read of a service in the month of the check: its day of the month and its amount. */
interface DayRead {
  readonly day: number;
  readonly amount: number;
}

/** The use of one source for a limit that starts in the month: the largest amount, and the amount before the first day. */
type SourceUse = { readonly top: number; readonly before: number } | { readonly top: number; readonly missing: GapKind };

/** This function gives the largest amount of a list of reads, 0 or more. */
function largest(reads: readonly DayRead[]): number {
  return Math.max(0, ...reads.map((read) => read.amount));
}

/** This function gives the hard limits in force of a service, from the definition `IS_HARD` of the formulas. */
function hardLimits(service: Service, tree: ReturnType<typeof spendSpace>): readonly Limit[] {
  const keys = evaluateService(HARD_KEYS, tree, service.part);
  if (!keys.ok || !Array.isArray(keys.value)) return [];
  const held = new Set(keys.value);
  return (service.limits ?? []).filter((_, index) => held.has(`limit:${service.part}:${String(index)}`));
}

/**
 * This function gives the use of one source for a limit whose first day is the day `start` of the month.
 *
 * - The amount before the first day comes from a read of the day before it, or from the field `usedBefore` of the limit.
 *   With the two of them, it is the larger one, because the cost of a month does not go down.
 * - A field `usedBefore` that is more than the reads from the first day does not agree with this source, so it does not count.
 */
function sourceUse(reads: readonly DayRead[], start: number, usedBefore: number | undefined): SourceUse {
  const top = largest(reads);
  const later = reads.filter((read) => read.day >= start);
  if (later.length === 0) return { top, missing: "read" };
  const known: number[] = [];
  if (reads.some((read) => read.day === start - 1)) known.push(largest(reads.filter((read) => read.day < start)));
  if (usedBefore !== undefined && usedBefore >= 0 && usedBefore <= largest(later)) known.push(usedBefore);
  if (known.length === 0) return { top, missing: usedBefore === undefined ? "before" : "less" };
  return { top, before: Math.max(...known) };
}

/**
 * This function gives the used amount that a limit does not count, or the value that is missing.
 * Each source has its own difference, because the count of the stack and the amount of the provider can be different.
 * The larger difference counts. A source with no difference is a gap only when it shows more than each source that has one.
 * With a gap, the known difference is not all the use. It cannot tell that the limit holds, but it can tell that the limit broke.
 */
function beforeOf(sources: readonly (readonly DayRead[])[], start: number, limit: Limit): { readonly before: number } | { readonly missing: GapKind } {
  const uses = sources.filter((reads) => reads.length > 0).map((reads) => sourceUse(reads, start, limit.usedBefore));
  const top = Math.max(0, ...uses.map((use) => use.top));
  let best: { readonly top: number; readonly before: number } | undefined;
  let shown = Number.NEGATIVE_INFINITY;
  for (const use of uses) {
    if ("missing" in use) continue;
    shown = Math.max(shown, use.top);
    if (best === undefined || use.top - use.before > best.top - best.before) best = use;
  }
  const open = uses.flatMap((use) => ("missing" in use && use.top > shown ? [use] : [])).sort((first, second) => second.top - first.top)[0];
  if (best === undefined) return { missing: open?.missing ?? "read" };
  const known = best.top - best.before;
  if (open !== undefined && known <= limit.amount + LEVEL_TOLERANCE) return { missing: open.missing };
  return { before: best.before + (top - best.top) };
}

/**
 * This function gives the hard limit of the use of each service: the limit that the use reaches first.
 *
 * - A limit that starts in the month counts only the use from its first day. A different limit counts the use of the whole month.
 * - The use reaches the limit with the smallest sum of its amount and of the use that it does not count.
 *   With no first day in the month, that is the smallest amount: the hard limit of `serviceStates`.
 * - A limit with no known use from its first day is a gap. It is not a limit of the result.
 */
export function useLimits(layer: SpendLayer, reads: readonly UseRead[], plan: UsePlan): ReadonlyMap<string, UseLimit> {
  const tree = spendSpace(layer, { today: plan.date });
  const firstOfMonth = plan.today - Number(plan.date.slice(8, 10)) + 1;
  const limits = new Map<string, UseLimit>();
  for (const service of firstServices(layer)) {
    const { part } = service;
    const hard = hardLimits(service, tree).map((limit) => ({ limit, day: limit.from === undefined ? undefined : dayNumber(limit.from) }));
    if (!hard.some(({ day }) => day !== undefined && day > firstOfMonth)) {
      limits.set(part, { limit: numberOf(evaluateService(HARD_LIMIT, tree, part)), before: 0, gaps: [] });
      continue;
    }
    const sources = USE_SOURCES.map((source) =>
      reads.flatMap((read, index): DayRead[] => {
        const day = plan.days[index];
        return read.part === part && read.source === source && plan.codes[index] === undefined && day !== undefined && day >= 1 ? [{ day, amount: read.amount }] : [];
      }),
    );
    const gaps: UseGap[] = [];
    let first: { readonly limit: number; readonly before: number; readonly from?: string } | undefined;
    for (const { limit, day } of hard) {
      // The gate of the layer tells an amount that is not valid.
      if (!Number.isFinite(limit.amount) || limit.amount < 0) continue;
      const starts = day !== undefined && day > firstOfMonth && limit.from !== undefined ? limit.from : undefined;
      const use: ReturnType<typeof beforeOf> = starts === undefined || day === undefined ? { before: 0 } : beforeOf(sources, day - firstOfMonth + 1, limit);
      if ("missing" in use) {
        if (starts !== undefined) gaps.push({ limit: limit.amount, from: starts, missing: use.missing });
        continue;
      }
      if (first !== undefined && first.limit + first.before <= limit.amount + use.before) continue;
      first = { limit: limit.amount, before: use.before, ...(starts === undefined ? {} : { from: starts }) };
    }
    limits.set(part, { before: 0, ...first, gaps });
  }
  return limits;
}
