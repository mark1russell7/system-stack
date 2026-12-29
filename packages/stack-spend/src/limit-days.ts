import { dayNumber } from "@mark1russell7/system-stack";
import type { Limit } from "./layer.ts";

// The limits in force on a day. This module is internal: no entry exports it.
// The limits of one kind are a law over time: the newest first day replaces the limit before it.

/**
 * This function gives the name of the law of a limit: its kind. Two stops by code with different parts `stop` are two laws,
 * because each part stops the use at its own amount.
 */
export function lawOf(limit: Limit): string {
  return limit.kind === "code" ? `code:${limit.stop ?? ""}` : limit.kind;
}

/** The start of a limit with no first day: before each day. */
const ALWAYS = Number.NEGATIVE_INFINITY;

/** This function gives the day number of the first day of a limit. A text that is not a date gives `undefined`. */
export function startOf(limit: Limit): number | undefined {
  return limit.from === undefined ? ALWAYS : dayNumber(limit.from);
}

/** This function gives the largest use that a limit permits. A balance that gets money automatically permits each use. */
function reachOf(limit: Limit): number {
  return limit.recharge === true ? Number.POSITIVE_INFINITY : limit.amount;
}

/**
 * This function gives the limits that are in force on a day, in the sequence of the record.
 *
 * - A law with no first day is in force on each day, with each of its limits.
 * - In a different law, the limit with the newest first day until that day is in force. A first day that is not a date does not count.
 * - With no day, such a law gives its limit that permits the most use, so a bound holds on each day.
 *   It gives none when no limit is in force before the first day of the law.
 */
export function limitsOn(limits: readonly Limit[], day: number | undefined): readonly Limit[] {
  const laws = new Map<string, Limit[]>();
  for (const limit of limits) laws.set(lawOf(limit), [...(laws.get(lawOf(limit)) ?? []), limit]);
  const held = new Set<Limit>();
  for (const law of laws.values()) {
    if (law.every((limit) => limit.from === undefined)) {
      for (const limit of law) held.add(limit);
      continue;
    }
    if (day === undefined) {
      if (law.some((limit) => limit.from === undefined)) held.add(law.reduce((most, limit) => (reachOf(limit) > reachOf(most) ? limit : most)));
      continue;
    }
    let newest: number | undefined;
    for (const limit of law) {
      const start = startOf(limit);
      if (start !== undefined && start <= day && (newest === undefined || start > newest)) newest = start;
    }
    if (newest !== undefined) for (const limit of law) if (startOf(limit) === newest) held.add(limit);
  }
  return limits.filter((limit) => held.has(limit));
}
