import { describe, expect, it } from "vitest";
import { bestEndurance } from "./best.ts";
import { checkEndurance } from "./check.ts";
import { enduranceOf, SEASON_HORIZON_DAYS, sowDays } from "./endurance.ts";
import { jointDays } from "./joint.ts";
import { ENDURANCE_SCHEMA, type CaseCuts, type Converter, type EnduranceLayer, type Survival } from "./layer.ts";
import { parseEndurance } from "./schema.ts";
import { caseShortfall, heldTail, stopCurves, tailDays, yearShortfall } from "./shortfall.ts";

// A made-up garden (M2-grow). Each name and each value is an example, not a cited yield.
// The cans give 60000 kcal at 2000 kcal a day: 30 days. Each harvest gives 10 runs x 3 kg x 800 kcal = 24000 kcal: 12 days.
// From 2026-12-01, the sow days are 2027-04-15 (day 135) and 2028-04-15 (day 501). The harvests come 100 days later.

const AT = "2026-12-01";
const ROAD: Survival = [
  [0, 1],
  [400, 0],
];

const grow: Converter = {
  id: "potato-bed",
  device: "garden",
  takes: [{ resource: "seed.potato", amount: 0.25 }],
  gives: { resource: "food.potato", amount: 3 },
  season: { from: "04-15", to: "05-31", delayDays: 100, runs: 10 },
};

function garden(seed = 10, converter: Converter = grow): EnduranceLayer {
  return {
    schema: ENDURANCE_SCHEMA,
    levels: ["life"],
    resources: [
      { code: "food.ready", unit: "kcal" },
      { code: "food.potato", unit: "kg" },
      { code: "seed.potato", unit: "kg" },
    ],
    stores: [
      { id: "cans", resource: "food.ready", amount: 60_000 },
      { id: "seed", resource: "seed.potato", amount: seed },
    ],
    draws: [{ need: "food.energy", level: "life", perDay: 2000, supply: "road" }],
    direct: [
      { resource: "food.ready", need: "food.energy", amount: 1 },
      { resource: "food.potato", need: "food.energy", amount: 800 },
    ],
    converters: [converter],
    cases: [{ case: "closed", title: "Closed road", cuts: [{ part: "road", title: "Closed road", duration: ROAD, source: "a test input" }] }],
    priors: [{ case: "closed", place: "home", perYear: 1, reach: 1, source: "a test input", asOf: "2026-01-01" }],
  };
}

const closed = (layer: EnduranceLayer): CaseCuts => layer.cases?.[0] as CaseCuts;

describe("sowDays", () => {
  it("gives the first day of the window of each year on the start or after it", () => {
    expect(sowDays(grow.season!, AT, SEASON_HORIZON_DAYS)).toEqual([135, 501]);
    // A start in the window sows on the first day of the event.
    expect(sowDays(grow.season!, "2027-05-01", SEASON_HORIZON_DAYS)).toEqual([0, 350, 715]);
    expect(sowDays(grow.season!, "2027-06-01", 100)).toEqual([]);
  });

  it("reads a window across the end of the year, and a year with no day of the window", () => {
    expect(sowDays({ from: "11-01", to: "02-28" }, "2027-01-10", 400)).toEqual([0, 295]);
    expect(sowDays({ from: "02-29", to: "03-01" }, "2027-01-01", 800)).toEqual([424]);
  });

  it("refuses a bad horizon and a bad start", () => {
    expect(() => sowDays(grow.season!, AT, 0)).toThrow(RangeError);
    expect(() => sowDays(grow.season!, "tomorrow", 10)).toThrow(RangeError);
  });
});

describe("enduranceOf with a season", () => {
  it("stops the draw when the stores end, and feeds it again at each harvest", () => {
    const result = enduranceOf(garden(), closed(garden()), { at: AT });
    const held = result.needs["food.energy"];
    expect(held?.days).toBeCloseTo(30, 6);
    expect(held?.atHorizon).toBeUndefined();
    expect(held?.again?.length).toBe(2);
    expect(held?.again?.[0]?.from).toBe(235);
    expect(held?.again?.[0]?.to).toBeCloseTo(247, 6);
    expect(held?.again?.[1]?.from).toBe(601);
    expect(held?.again?.[1]?.to).toBeCloseTo(613, 6);
    expect(held?.takes["food.ready"]).toBeCloseTo(60_000, 3);
    expect(held?.takes["food.potato"]).toBeCloseTo(60, 6);
    expect(result.harvests).toEqual([
      { converter: "potato-bed", sow: 135, day: 235, runs: 10, resource: "food.potato", amount: 30 },
      { converter: "potato-bed", sow: 501, day: 601, runs: 10, resource: "food.potato", amount: 30 },
    ]);
  });

  it("gives a sowing fewer runs when the seed is short", () => {
    const result = enduranceOf(garden(3), closed(garden(3)), { at: AT });
    expect(result.harvests?.map((harvest) => harvest.runs)).toEqual([10, 2]);
    expect(result.needs["food.energy"]?.again?.[1]?.to).toBeCloseTo(601 + 2.4, 6);
  });

  it("holds the draw to the horizon when the harvests feed it with no gap", () => {
    const big: Converter = { ...grow, gives: { resource: "food.potato", amount: 300 } };
    const layer = garden(10, big);
    const near = { ...layer, stores: layer.stores.map((store) => (store.id === "cans" ? { ...store, amount: 2000 * 240 } : store)) };
    const held = enduranceOf(near, closed(near), { at: AT }).needs["food.energy"];
    expect(held?.days).toBe(SEASON_HORIZON_DAYS);
    expect(held?.atHorizon).toBe(true);
    expect(held?.again).toBeUndefined();
  });

  it("reads the sowings and the harvests up to the horizon only", () => {
    const result = enduranceOf(garden(), closed(garden()), { at: AT, horizon: 240 });
    expect(result.harvests?.map((harvest) => harvest.sow)).toEqual([135]);
    expect(result.needs["food.energy"]?.again).toEqual([{ from: 235, to: 240 }]);
    expect(() => enduranceOf(garden(), closed(garden()), { at: AT, horizon: 0 })).toThrow(RangeError);
  });

  it("moves the sow days with the start of the event, and keeps the stores at the date of the query", () => {
    const result = enduranceOf(garden(), closed(garden()), { at: AT, start: "2027-05-01" });
    expect(result.harvests?.map((harvest) => harvest.day)).toEqual([100, 450, 815]);
    expect(result.needs["food.energy"]?.days).toBeCloseTo(30, 6);
  });

  it("gives no harvest when the device of the season is down", () => {
    const result = enduranceOf(garden(), closed(garden()), { at: AT, down: ["garden"] });
    expect(result.harvests).toBeUndefined();
    expect(result.needs["food.energy"]?.days).toBeCloseTo(30, 6);
    expect(result.needs["food.energy"]?.again).toBeUndefined();
  });

  it("refuses a season in the linear programs of the share", () => {
    expect(() => bestEndurance(garden(), closed(garden()), { at: AT })).toThrow(RangeError);
    expect(() => jointDays(garden(), closed(garden()), { at: AT }, ["food.energy"])).toThrow(RangeError);
  });
});

describe("the shortfall with a season", () => {
  it("leaves out the days that a harvest feeds", () => {
    const held = { days: 30, again: [{ from: 235, to: 247 }] };
    expect(heldTail(ROAD, held)).toBeCloseTo(tailDays(ROAD, 30) - tailDays(ROAD, 235, 247), 9);
    expect(heldTail(ROAD, held, 240)).toBeCloseTo(tailDays(ROAD, 30, 240) - tailDays(ROAD, 235, 240), 9);
    expect(heldTail(ROAD, { days: 30 })).toBeCloseTo(tailDays(ROAD, 30), 9);
  });

  it("gives the shortfall of a case from the fed spans", () => {
    const layer = garden();
    const endurance = enduranceOf(layer, closed(layer), { at: AT });
    const held = endurance.needs["food.energy"]!;
    const curve = stopCurves(closed(layer), layer.draws[0]!)!.event;
    const shortfall = caseShortfall(layer, closed(layer), endurance);
    expect(shortfall.levels["life"]).toBeCloseTo(heldTail(curve, held), 9);
    expect(shortfall.levels["life"]).toBeLessThan(tailDays(curve, held.days));
  });

  it("gives the mean shortfall of a year over the start dates", () => {
    const layer = garden();
    const year = yearShortfall(layer, "home", { at: AT, starts: 4 });
    const starts = year.cases[0]?.starts ?? [];
    expect(starts.map((item) => item.start)).toEqual(["2026-12-01", "2027-03-02", "2027-06-01", "2027-08-31"]);
    const mean = starts.reduce((sum, item) => sum + (item.shortfall.levels["life"] ?? 0), 0) / 4;
    expect(year.levels["life"]).toBeCloseTo(mean, 9);
    expect(() => yearShortfall(layer, "home", { at: AT, starts: 0 })).toThrow(RangeError);
  });
});

describe("the gate of a season", () => {
  const codes = (converter: Converter): string[] =>
    checkEndurance(garden(10, converter))
      .filter((fault) => fault.level === "error")
      .map((fault) => fault.code);

  it("passes a good season, and a seed from its own harvest", () => {
    expect(codes(grow)).toEqual([]);
    const own: Converter = { ...grow, takes: [{ resource: "food.potato", amount: 0.25 }] };
    expect(codes(own)).toEqual([]);
  });

  it("refuses a bad day, a bad delay, bad runs, a need gift and a limit", () => {
    const season = grow.season!;
    expect(codes({ ...grow, season: { ...season, from: "13-01" } })).toEqual(["endurance-season"]);
    expect(codes({ ...grow, season: { ...season, to: "4-15" } })).toEqual(["endurance-season"]);
    expect(codes({ ...grow, season: { ...season, delayDays: 0 } })).toEqual(["endurance-season"]);
    expect(codes({ ...grow, season: { ...season, runs: -1 } })).toEqual(["endurance-season"]);
    expect(codes({ ...grow, gives: { need: "food.energy", amount: 2400 } })).toEqual(["endurance-season"]);
    expect(codes({ ...grow, perDay: 1 })).toEqual(["endurance-season"]);
  });

  it("reads a season from JSON, and refuses a field that it does not know", () => {
    expect(parseEndurance(garden()).ok).toBe(true);
    const extra = { ...garden(), converters: [{ ...grow, season: { ...grow.season, water: 1 } }] };
    expect(parseEndurance(extra).ok).toBe(false);
  });
});
