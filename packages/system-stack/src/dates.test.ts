import { describe, expect, it } from "vitest";
import { dateOfDay, dayNumber } from "./dates.ts";

describe("dayNumber", () => {
  it("gives the count of days from 1970-01-01", () => {
    expect(dayNumber("1970-01-01")).toBe(0);
    expect(dayNumber("1970-01-02")).toBe(1);
    expect(dayNumber("2026-11-16")).toBe(20773);
    expect((dayNumber("2028-03-01") ?? 0) - (dayNumber("2028-02-28") ?? 0)).toBe(2);
  });

  it("gives undefined for a text that is not a date of the calendar", () => {
    expect(dayNumber("2026-02-30")).toBeUndefined();
    expect(dayNumber("2026-13-01")).toBeUndefined();
    expect(dayNumber("2026-1-1")).toBeUndefined();
    expect(dayNumber("2026-11-16T00:00:00Z")).toBeUndefined();
    expect(dayNumber("")).toBeUndefined();
    // A year from 0 to 99 is a year of the calendar, not 1900 and the year.
    expect(dayNumber("0050-02-29")).toBeUndefined();
    expect((dayNumber("1950-01-01") ?? 0) - (dayNumber("0050-01-01") ?? 0)).toBe(693_960);
  });
});

describe("dateOfDay", () => {
  it("gives the date of a day number, the inverse of dayNumber", () => {
    expect(dateOfDay(0)).toBe("1970-01-01");
    expect(dateOfDay(20773)).toBe("2026-11-16");
    for (const date of ["2028-02-29", "1000-01-01", "0001-01-01", "0099-12-31", "0000-02-29", "9999-12-31", "1969-12-31"]) expect(dateOfDay(dayNumber(date) ?? Number.NaN)).toBe(date);
  });

  it("refuses a day that is not a whole number, or a year past 9999", () => {
    expect(() => dateOfDay(1.5)).toThrow(RangeError);
    expect(() => dateOfDay(Number.NaN)).toThrow(RangeError);
    expect(() => dateOfDay((dayNumber("9999-12-31") ?? 0) + 1)).toThrow(RangeError);
  });
});
