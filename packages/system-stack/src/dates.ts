// The dates of the records. A record gives a date as a text `YYYY-MM-DD`. A check has no clock: its caller gives the date of the check.

const DAY = 86_400_000;

/**
 * This function gives the number of the day of a date `YYYY-MM-DD`: the count of days from 1970-01-01.
 * A text that is not a date of the calendar gives `undefined`. Thus `2026-02-30` is not a date.
 */
export function dayNumber(date: string): number | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (match === null) return undefined;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  // Date.UTC reads a year from 0 to 99 as 1900 and the year. Thus the year goes in after it.
  const time = new Date(Date.UTC(2000, month - 1, day));
  time.setUTCFullYear(year, month - 1, day);
  if (time.getUTCFullYear() !== year || time.getUTCMonth() !== month - 1 || time.getUTCDate() !== day) return undefined;
  return time.getTime() / DAY;
}

/**
 * This function gives the date `YYYY-MM-DD` of a day number, the inverse of `dayNumber`. Since 0.1.16.
 *
 * @throws RangeError when the day is not a whole number, or its year is not from 0 to 9999
 */
export function dateOfDay(day: number): string {
  const time = new Date(day * DAY);
  const year = Number.isSafeInteger(day) ? time.getUTCFullYear() : Number.NaN;
  if (!(year >= 0 && year <= 9999)) throw new RangeError(`The day ${String(day)} is not a whole day number of a year from 0 to 9999.`);
  return `${String(year).padStart(4, "0")}-${String(time.getUTCMonth() + 1).padStart(2, "0")}-${String(time.getUTCDate()).padStart(2, "0")}`;
}
