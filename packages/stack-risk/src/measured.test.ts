import { wilson, Z95 } from "@mark1russell7/rigor-statistics";
import { describe, expect, it } from "vitest";
import type { Chance } from "./layer.ts";
import { CHANCES_READ_SCHEMA, measuredChance, measuredFaults, withMeasured, type ChancesRead, type MeasuredChance } from "./measured.ts";
import { parseChancesRead } from "./schema.ts";

// Made-up parts and counts. No record names a real service.

const measure = (part: string, successes: number, trials: number): MeasuredChance => ({
  part,
  works: wilson(successes, trials, Z95).low,
  mean: successes / trials,
  successes,
  trials,
  unit: "call",
  from: "2026-11-01T00:00:00Z",
  to: "2026-11-29T00:00:00Z",
  method: "channel-calls",
  source: "Receipts of the test channel.",
});

const read = (...chances: MeasuredChance[]): ChancesRead => ({ schema: CHANCES_READ_SCHEMA, date: "2026-11-30", reader: "test", chances });

describe("measuredFaults", () => {
  it("gives no fault for a correct read of today", () => {
    expect(measuredFaults(read(measure("a", 95, 100)), "2026-11-30")).toEqual([]);
  });

  it("finds a works that is not the low end of the Wilson interval", () => {
    const wrong = { ...measure("a", 95, 100), works: 0.95 };
    expect(measuredFaults(read(wrong), "2026-11-30").map((fault) => [fault.code, fault.at])).toEqual([["chance-interval", "a"]]);
  });

  it("finds an old read and a read from the future, but no age fault with no chances", () => {
    expect(measuredFaults(read(measure("a", 9, 10)), "2026-12-15").map((fault) => fault.code)).toEqual(["chance-read-old"]);
    expect(measuredFaults(read(measure("a", 9, 10)), "2026-12-15", { maxDays: 30 })).toEqual([]);
    expect(measuredFaults(read(), "2027-01-30")).toEqual([]);
    expect(measuredFaults(read(), "2026-11-29", { at: "file.json" })).toEqual([expect.objectContaining({ code: "chance-read-date", at: "file.json" })]);
  });
});

describe("measuredChance and withMeasured", () => {
  it("gives the Wilson interval with the low end as works", () => {
    const chance = measuredChance(measure("a", 95, 100));
    const interval = wilson(95, 100, Z95);
    expect(chance).toMatchObject({ part: "a", works: interval.low, low: interval.low, high: interval.high });
    expect(chance.source).toContain("95 of 100 calls");
  });

  it("keeps the lower chance of each part, keeps the order, and adds the new parts at the end", () => {
    const records: Chance[] = [
      { part: "high", works: 0.999, source: "A cited agreement.", license: "public-domain" },
      { part: "low", works: 0.5, source: "A cited guess." },
      { part: "none", works: 0.9 },
    ];
    const joined = withMeasured(records, read(measure("high", 90, 100), measure("low", 95, 100), measure("new", 10, 10)));
    expect(joined.map((chance) => chance.part)).toEqual(["high", "low", "none", "new"]);
    expect(joined[0]).toMatchObject({ works: wilson(90, 100, Z95).low, license: "public-domain" });
    expect(joined[0]?.source).toContain("below the chance 0.999 of the record: A cited agreement.");
    expect(joined[1]).toBe(records[1]);
    expect(joined[2]).toBe(records[2]);
    expect(joined[3]).toMatchObject({ works: wilson(10, 10, Z95).low });
  });
});

describe("parseChancesRead", () => {
  it("reads a correct read", () => {
    const value = JSON.parse(JSON.stringify(read(measure("a", 9, 10))));
    expect(parseChancesRead(value)).toEqual({ ok: true, read: value });
  });

  it("refuses more successes than trials, a window that does not end after its start, and two chances of one part", () => {
    const bad = read({ ...measure("a", 9, 10), successes: 11 }, { ...measure("b", 9, 10), to: "2026-10-01T00:00:00Z" }, measure("a", 1, 2));
    const parse = parseChancesRead(bad);
    expect(parse.ok).toBe(false);
    if (!parse.ok) {
      expect(parse.errors).toHaveLength(3);
      expect(parse.errors.join("\n")).toMatch(/more successes than trials[\s\S]*does not end after[\s\S]*two chances/);
    }
  });

  it("refuses another schema, an unknown unit and an unknown field", () => {
    expect(parseChancesRead({ ...read(), schema: "chances-read/2" }).ok).toBe(false);
    expect(parseChancesRead(read({ ...measure("a", 1, 2), unit: "day" as never })).ok).toBe(false);
    expect(parseChancesRead({ ...read(), extra: 1 }).ok).toBe(false);
  });
});
