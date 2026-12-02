import { checkSources } from "@mark1russell7/guidebook";
import { checkEndurance, enduranceOf, hasEnduranceError, joinEndurance, type CaseCuts, type DrawEndurance, type EnduranceLayer } from "@mark1russell7/stack-endurance";
import { describe, expect, it } from "vitest";
import {
  CDC_RAINWATER_SOURCE,
  DOE_RAINWATER_SOURCE,
  GALLON_L,
  INCH_MM,
  NOAA_NORMALS_SOURCE,
  RAIN_COLLECTION_EFFICIENCY,
  RAIN_FIRST_FLUSH_INPUT,
  RAIN_FIRST_FLUSH_RULE,
  RAIN_FIRST_FLUSH_VOLUME,
  RAIN_ROOF_LOSSES,
  RAIN_GALLONS_PER_INCH_SQUARE_FOOT,
  RAIN_TREAT_RULE,
  rainCatchFragment,
  SQUARE_FOOT_M2,
  USACE_RAINWATER_SOURCE,
  type RainCatchInput,
} from "./rain.ts";
import { STORED_WATER, WATER_NEED } from "./uses.ts";
import { RAW_WATER, waterTreatFragment } from "./water.ts";

// TEST DATA: each area, rain, coefficient, first flush, event count, tank and amount of water of this file is made up, with the license `invented`.
// No value is the rain of a real place. Only the cited constants of rain.ts come from DOE and CDC.

const fact = "test.fact";

/** The probe: a made-up roof of 100 m², a coefficient of 0.8, a first flush of 0.5 L/m² and a tank of 10000 L. */
const probe: RainCatchInput = {
  area: { squareMeters: 100, cite: fact },
  rain: { millimeters: [50, 0, 100, 20, 20, 20, 20, 20, 20, 20, 20, 20], cite: fact },
  runoff: { value: 0.8, cite: fact, roof: "test-roof" },
  firstFlush: { litersPerSquareMeter: 0.5, cite: fact },
  events: { counts: [5, 3, 5, 2, 2, 2, 2, 2, 2, 2, 2, 2], cite: fact },
  tank: { capacity: 10000, cite: fact },
};

// January: 100 m² x 50 mm = 5000 L. Times 0.8 = 4000 L. The first flush is 5 x 0.5 L/m² x 100 m² = 250 L. The catch is 3750 L.
// March: 100 x 100 x 0.8 - 250 = 7750 L, which is 250 L for each of its 31 days: the wettest month, so the limit perDay.
// April: 100 x 20 x 0.8 - 2 x 0.5 x 100 = 1500 L, which is 50 L for each of its 30 days: the share 0.2.
const JANUARY_NET = 100 * 50 * 0.8 - 5 * 0.5 * 100;
const PER_DAY = (100 * 100 * 0.8 - 5 * 0.5 * 100) / 31;

const cut: CaseCuts = { case: "test.water-cut", title: "A test stop of the water main", cuts: [{ part: "water.main", title: "No water main", source: "test" }] };

/** A drinking draw of 2 L each day for one person, and the stored safe water. */
function drink(storedL: number): EnduranceLayer {
  return {
    schema: "endurance/1",
    levels: ["life"],
    resources: [{ code: STORED_WATER, unit: "L" }],
    stores: storedL > 0 ? [{ id: "test:water", resource: STORED_WATER, amount: storedL }] : [],
    draws: [{ need: WATER_NEED, level: "life", perDay: 2, users: 1, supply: "water.main" }],
    direct: [{ resource: STORED_WATER, need: WATER_NEED, amount: 1 }],
  };
}

/** The water days of the drinking draw, with 100 mL of 6% bleach to treat the raw water, and the rain fragment of the input. */
function waterDays(rain: RainCatchInput, storedL: number, horizon: number): DrawEndurance {
  const join = joinEndurance([
    { from: "drink", layer: drink(storedL) },
    { from: "treat", layer: waterTreatFragment({ bleach: { percent: 6, milliliters: 100, cite: fact } }).layer },
    { from: "rain", layer: rainCatchFragment(rain).layer },
  ]);
  if (!join.ok) throw new Error(JSON.stringify(join.errors));
  expect(hasEnduranceError(checkEndurance(join.layer))).toBe(false);
  const result = enduranceOf(join.layer, cut, { at: "2026-12-01", horizon }).needs[WATER_NEED];
  if (result === undefined) throw new Error("The drinking draw has no result.");
  return result;
}

describe("rainCatchFragment: the months", () => {
  it("gives the hand-computed month: area x rain x coefficient - first flush", () => {
    const result = rainCatchFragment(probe);
    expect(result.months[0]).toMatchObject({ month: 1, rain: 50, gross: 5000, runoff: 4000, flush: 250, cap: 50000, net: 3750 });
    expect(result.months[0]?.net).toBe(JANUARY_NET);
    expect(result.months[0]?.perDay).toBeCloseTo(3750 / 31, 9);
    expect(result.months[2]?.perDay).toBeCloseTo(250, 9);
    expect(result.months[3]).toMatchObject({ net: 1500, perDay: 50 });
    expect(result.coefficient).toEqual({ value: 0.8, cite: fact, roof: "test-roof" });
    const converter = result.layer.converters[0];
    expect(converter).toMatchObject({ id: "rain:catch", device: "rain:catch", takes: [], gives: { resource: RAW_WATER, amount: 1 } });
    expect(converter?.perDay).toBeCloseTo(PER_DAY, 9);
    expect(converter?.monthly[0]).toBeCloseTo(3750 / 31 / 250, 9);
    expect(converter?.monthly[2]).toBe(1);
    expect(converter?.monthly[3]).toBeCloseTo(0.2, 9);
    expect(result.layer.stores).toEqual([{ id: "rain:tank", resource: RAW_WATER, amount: 0, capacity: 10000 }]);
    expect(result.layer.resources).toEqual([{ code: RAW_WATER, unit: "L" }]);
  });

  it("adds nothing in a month with no rain", () => {
    // February has 0 mm and 3 events. The first flush of 150 L does not make the catch less than 0.
    const result = rainCatchFragment(probe);
    expect(result.months[1]).toMatchObject({ gross: 0, runoff: 0, flush: 150, net: 0, perDay: 0 });
    expect(result.layer.converters[0]?.monthly[1]).toBe(0);
    const dry = rainCatchFragment({ ...probe, rain: { millimeters: Array.from({ length: 12 }, () => 0), cite: fact } });
    expect(dry.layer.converters).toEqual([]);
    expect(dry.layer.stores).toHaveLength(1);
  });

  it("takes the low end of the DOE range when the caller gives no coefficient", () => {
    const result = rainCatchFragment({ ...probe, runoff: undefined, firstFlush: undefined });
    expect(result.coefficient).toEqual({ value: 0.75, cite: DOE_RAINWATER_SOURCE.id });
    expect(RAIN_COLLECTION_EFFICIENCY.value).toBe(0.75);
    expect(result.months[0]).toMatchObject({ runoff: 3750, flush: 0, net: 3750 });
  });

  it("takes the safe side of each rule with no count of events", () => {
    // 10 m² x 60 mm x 0.75 = 450 L each month. The first flush counts one event each day: 31 x 0.1 x 10 = 31 L in January.
    // The tank of 100 L fills one time in a month, so the catch of each month is 100 L. February has the most catch in a day: 100 / 29.
    const result = rainCatchFragment({
      area: { squareMeters: 10, cite: fact },
      rain: { millimeters: Array.from({ length: 12 }, () => 60), cite: fact },
      firstFlush: { litersPerSquareMeter: 0.1, cite: fact },
      tank: { capacity: 100, cite: fact },
    });
    expect(result.months[0]?.flush).toBeCloseTo(31, 9);
    expect(result.months[0]).toMatchObject({ runoff: 450, cap: 100, net: 100 });
    expect(result.layer.converters[0]?.perDay).toBeCloseTo(100 / 29, 9);
    expect(result.layer.converters[0]?.monthly[0]).toBeCloseTo(29 / 31, 9);
  });

  it("gives the cited use rules", () => {
    expect(rainCatchFragment(probe).rules).toEqual([RAIN_TREAT_RULE, RAIN_FIRST_FLUSH_RULE]);
  });

  it("refuses bad inputs", () => {
    expect(() => rainCatchFragment({ ...probe, area: { squareMeters: 0, cite: fact } })).toThrow(RangeError);
    expect(() => rainCatchFragment({ ...probe, rain: { millimeters: [1, 2, 3], cite: fact } })).toThrow(RangeError);
    expect(() => rainCatchFragment({ ...probe, runoff: { value: 1.2, cite: fact } })).toThrow(RangeError);
    expect(() => rainCatchFragment({ ...probe, tank: { capacity: 100, liters: 200, cite: fact } })).toThrow(RangeError);
    expect(() => rainCatchFragment({ ...probe, events: { counts: Array.from({ length: 12 }, () => 0), cite: fact } })).toThrow(RangeError);
  });
});

describe("rainCatchFragment: the tank", () => {
  it("does not change the days with a tank of capacity 0 or with no tank", () => {
    const zero = rainCatchFragment({ ...probe, tank: { capacity: 0, cite: fact } });
    expect(zero.layer).toEqual({ schema: "endurance/1", levels: [], resources: [], stores: [], draws: [], converters: [] });
    expect(rainCatchFragment({ ...probe, tank: undefined }).layer).toEqual(zero.layer);
    // With no raw water, the 10 L of stored water give 2 L a day for 5 days.
    expect(waterDays({ ...probe, tank: { capacity: 0, cite: fact } }, 10, 60).days).toBeCloseTo(5, 6);
  });

  it("feeds the treatment: the raw water of the tank becomes the drinking water", () => {
    // The tank of 100 L gives 100 L each month: 100 / 31 L a day in December and January, more than the draw of 2 L.
    // With no rain and no stored water, the draw holds 0 days. With the rain, it holds the horizon of 60 days.
    const rain: RainCatchInput = {
      area: { squareMeters: 10, cite: fact },
      rain: { millimeters: Array.from({ length: 12 }, () => 60), cite: fact },
      tank: { capacity: 100, cite: fact },
    };
    expect(waterDays(rain, 0, 60)).toMatchObject({ days: 60, atHorizon: true });
  });
});

describe("the constants of rainCatchFragment", () => {
  it("gives the gallons of 1 inch of rain on 1 square foot from the sizes of the units", () => {
    expect(INCH_MM * SQUARE_FOOT_M2).toBeCloseTo(2.359737216, 12);
    expect(RAIN_GALLONS_PER_INCH_SQUARE_FOOT).toBeCloseTo(144 / 231, 12);
    expect(RAIN_GALLONS_PER_INCH_SQUARE_FOOT).toBeCloseTo(0.62, 2);
    expect(GALLON_L / 231).toBeCloseTo(0.016387064, 12);
  });

  it("cites each source with its publisher and terms", () => {
    const sources = [DOE_RAINWATER_SOURCE, CDC_RAINWATER_SOURCE, NOAA_NORMALS_SOURCE, USACE_RAINWATER_SOURCE];
    expect(checkSources(sources, { require: ["by", "terms"], https: true, at: "2026-11-30" })).toEqual([]);
  });

  it("gives the first flush of the Army Corps of Engineers: 10 gal for each 1,000 sq ft, in L for each m²", () => {
    expect(RAIN_FIRST_FLUSH_VOLUME.value).toBeCloseTo(0.40746, 5);
    expect(RAIN_FIRST_FLUSH_VOLUME.value * 1000 * SQUARE_FOOT_M2).toBeCloseTo(10 * GALLON_L, 12);
    expect(RAIN_FIRST_FLUSH_INPUT).toEqual({ litersPerSquareMeter: RAIN_FIRST_FLUSH_VOLUME.value, cite: USACE_RAINWATER_SOURCE.id });
    const january = rainCatchFragment({ ...probe, firstFlush: RAIN_FIRST_FLUSH_INPUT }).months[0];
    expect(january?.flush).toBeCloseTo(5 * RAIN_FIRST_FLUSH_VOLUME.value * 100, 12);
  });

  it("gives each cited roof loss a valid range, and keeps the default coefficient", () => {
    for (const loss of RAIN_ROOF_LOSSES) {
      expect(0 <= loss.low && loss.low <= loss.high && loss.high <= 1).toBe(true);
      expect(loss.source).toBe(USACE_RAINWATER_SOURCE);
    }
    expect(RAIN_ROOF_LOSSES.map((loss) => loss.roof)).toEqual(["any", "composite-shingle"]);
    expect(rainCatchFragment({ ...probe, runoff: undefined }).coefficient.value).toBe(RAIN_COLLECTION_EFFICIENCY.value);
  });
});
