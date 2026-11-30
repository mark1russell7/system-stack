import { dayNumber } from "@mark1russell7/system-stack";
import type { IsoDate } from "./layer.ts";

// The days and months of an event. This module is a leaf: it imports no module of the queries.

/** This function gives the day number of a date, or throws a `RangeError` for a date that is not `YYYY-MM-DD`. */
export function dayOf(date: IsoDate): number {
  const day = dayNumber(date);
  if (day === undefined) throw new RangeError(`The date "${date}" is not a date YYYY-MM-DD.`);
  return day;
}

const DAY_MS = 86_400_000;

/** This function gives the month of the day `day` after the start, 0 for January (M2-solar). It throws a `RangeError` for a bad date. */
export function monthOf(start: IsoDate, day: number): number {
  dayOf(start);
  return new Date(Date.parse(`${start}T00:00:00Z`) + Math.floor(day) * DAY_MS).getUTCMonth();
}

/**
 * This function gives the days from the start to the first day of each month, in increasing order (M2-solar). Each
 * day is more than 0 and less than the horizon. It throws a `RangeError` for a date that is not `YYYY-MM-DD`.
 */
export function monthEdges(start: IsoDate, horizon: number): number[] {
  dayOf(start);
  const first = Date.parse(`${start}T00:00:00Z`);
  const date = new Date(first);
  const out: number[] = [];
  for (let month = date.getUTCMonth() + 1; ; month += 1) {
    const day = Math.round((Date.UTC(date.getUTCFullYear(), month, 1) - first) / DAY_MS);
    if (!(day < horizon)) break;
    out.push(day);
  }
  return out;
}
