import { checkSources } from "@mark1russell7/guidebook";
import type { StoveFacts, SupplyCatalog } from "@mark1russell7/market/supplies";
import { checkEndurance, enduranceOf, hasEnduranceError, joinEndurance, type CaseCuts, type EnduranceLayer } from "@mark1russell7/stack-endurance";
import { describe, expect, it } from "vitest";
import type { StoveShare } from "./cook.ts";
import { STORED_WATER, WATER_NEED } from "./uses.ts";
import { WATER_SPECIFIC_HEAT } from "./water-facts.ts";
import {
  BLEACH_DOSES,
  BLEACH_STOCK,
  BOIL_MINUTES,
  CDC_EMERGENCY_WATER_SOURCE,
  CDC_TRAVEL_WATER_SOURCE,
  EPA_EMERGENCY_DISINFECTION_SOURCE,
  FILTER_CAPACITY,
  FILTER_RATINGS,
  LONG_BOIL_ELEVATION,
  LONG_BOIL_MINUTES,
  RAW_WATER,
  TABLET_STOCK,
  waterTreatFragment,
  type WaterTreatInput,
} from "./water.ts";

// TEST DATA: each stove, share, fuel energy, filter, bleach, tablet and amount of water of this file is made up, with the license `invented`.
// Only the cited constants of water.ts come from CDC and EPA.

const fact = "test.fact";

/** A made-up catalog. The test fuel has 40000 kJ/kg at the lower heating value. */
const catalog: SupplyCatalog = {
  format: "supply-catalog/1",
  sources: [{ id: "test.source", title: "Made-up test data", url: "https://example.org/test", license: "invented", checked: "2026-11-30" }],
  facts: [{ id: fact, use: "fact", text: "A made-up value for the tests.", source: "test.source" }],
  resources: [
    { code: STORED_WATER, unit: "L", title: "Stored drinking water", kind: "water" },
    { code: "fuel.test", unit: "kg", title: "Made-up fuel", kind: "heat", fuelEnergy: { amount: 40000, unit: "kJ", per: { amount: 1, unit: "kg" }, fact, heating: "lower" } },
  ],
  products: [],
};

/** A made-up stove: 600 kJ each minute at the lower heating value. */
const rate = { amount: 600, unit: "kJ", per: { amount: 1, unit: "min" }, fact };
const stove: StoveFacts = { fuel: "fuel.test", rate, heating: "lower" };
/** A made-up share of 0.5 at the lower heating value. */
const share: StoveShare = { value: 0.5, heating: "lower", cite: fact };
const boil = { catalog, stove, pot: { value: 2, unit: "L" }, share, start: { celsius: 0, cite: fact } };

// One pot of 2 L takes 2 kg x 4.19002 kJ/(kg.K) x 100 K = 838.004 kJ. The pot gets 600 x 0.5 = 300 kJ/min, and the stove burns 600 / 40000 = 0.015 kg/min.
// The heat takes 838.004 / 300 min, which is 0.0419002 kg of fuel. The rolling boil of 1 min adds 0.015 kg.
const HEAT = 2 * 4.19002 * 100;
const PER_MIN = 600 / 40000;
const HEAT_FUEL = (HEAT / 300) * PER_MIN;
const POT_FUEL = HEAT_FUEL + 1 * PER_MIN;

const cut: CaseCuts = { case: "test.water-cut", title: "A test stop of the water main", cuts: [{ part: "water.main", title: "No water main", source: "test" }] };

/** A drinking draw of 2 L each day for one person. */
const drink: EnduranceLayer = {
  schema: "endurance/1",
  levels: ["life"],
  resources: [{ code: STORED_WATER, unit: "L" }],
  stores: [],
  draws: [{ need: WATER_NEED, level: "life", perDay: 2, users: 1, supply: "water.main" }],
  direct: [{ resource: STORED_WATER, need: WATER_NEED, amount: 1 }],
};

/** A fragment of the stored safe water and the fuel. */
function stores(waterL: number, fuelKg: number): EnduranceLayer {
  return {
    schema: "endurance/1",
    levels: [],
    resources: [
      { code: STORED_WATER, unit: "L" },
      { code: "fuel.test", unit: "kg" },
    ],
    stores: [...(waterL > 0 ? [{ id: "test:water", resource: STORED_WATER, amount: waterL }] : []), ...(fuelKg > 0 ? [{ id: "test:fuel", resource: "fuel.test", amount: fuelKg }] : [])],
    draws: [],
  };
}

/** The water days and the used-up resources of the drinking draw, with the water fragment of the input or with no fragment. */
function water(input: WaterTreatInput | undefined, waterL: number, fuelKg = 0): { days: number; binding: readonly string[] } {
  const join = joinEndurance([
    { from: "drink", layer: drink },
    { from: "stores", layer: stores(waterL, fuelKg) },
    ...(input === undefined ? [] : [{ from: "water", layer: waterTreatFragment(input).layer }]),
  ]);
  if (!join.ok) throw new Error(JSON.stringify(join.errors));
  expect(hasEnduranceError(checkEndurance(join.layer))).toBe(false);
  const result = enduranceOf(join.layer, cut, { at: "2026-11-30" }).needs[WATER_NEED];
  if (result === undefined) throw new Error("The drinking draw has no result.");
  return result;
}

const raw = (liters: number) => ({ liters, cite: fact });

describe("waterTreatFragment: the boil", () => {
  it("gives the hand-computed fuel of one pot", () => {
    const result = waterTreatFragment({ raw: raw(100), boil });
    expect(HEAT).toBeCloseTo(2 * WATER_SPECIFIC_HEAT.value * 100, 9);
    expect(result.boil?.heat).toMatchObject({ read: true, unit: "kJ" });
    expect(result.boil?.heat.read === true && result.boil.heat.value).toBeCloseTo(838.004, 6);
    expect(result.boil?.boil).toEqual({ read: true, value: BOIL_MINUTES.value, unit: "min" });
    expect(result.boil?.fuel.read === true && result.boil.fuel.value).toBeCloseTo(0.0569002, 9);
    expect(result.read).toBe(true);
    expect(result.layer.converters).toEqual([
      {
        id: "treat:boil",
        takes: [
          { resource: RAW_WATER, amount: 2 },
          { resource: "fuel.test", amount: expect.closeTo(POT_FUEL, 12) },
        ],
        gives: { resource: STORED_WATER, amount: 2 },
      },
    ]);
  });

  it("takes the long boil above the cited elevation", () => {
    const high = waterTreatFragment({ raw: raw(100), boil: { ...boil, elevation: { meters: 1500, cite: fact } } });
    expect(LONG_BOIL_ELEVATION.value).toBe(1000);
    expect(high.boil?.boil).toEqual({ read: true, value: LONG_BOIL_MINUTES.value, unit: "min" });
    expect(high.boil?.fuel.read === true && high.boil.fuel.value).toBeCloseTo(HEAT_FUEL + 3 * PER_MIN, 9);
    const edge = waterTreatFragment({ raw: raw(100), boil: { ...boil, elevation: { meters: 1000, cite: fact } } });
    expect(edge.boil?.boil).toEqual({ read: true, value: 1, unit: "min" });
  });

  it("gives a no read below sea level and for a least rate", () => {
    const low = waterTreatFragment({ raw: raw(100), boil: { ...boil, elevation: { meters: -10, cite: fact } } });
    expect(low.boil?.heat.read).toBe(false);
    expect(low.layer.converters).toEqual([]);
    expect(low.noReads.map((item) => item.method)).toEqual(["boil"]);
    const least = waterTreatFragment({ raw: raw(100), boil: { ...boil, stove: { ...stove, rate: { ...rate, bound: "least" } } } });
    expect(least.read).toBe(false);
    expect(least.noReads[0]?.why).toMatch(/least/);
  });

  it("gives the fuel of a most rate as a most", () => {
    const most = waterTreatFragment({ raw: raw(100), boil: { ...boil, stove: { ...stove, rate: { ...rate, bound: "most" } } } });
    expect(most.boil?.fuel).toMatchObject({ read: true, bound: "most" });
  });

  it("gives the water days of the fuel", () => {
    // 10 pots of fuel boil 20 L. The draw of 2 L each day holds 10 days, and the fuel runs out first.
    const result = water({ raw: raw(1000), boil }, 0, 10 * POT_FUEL);
    expect(result.days).toBeCloseTo(10, 4);
    expect(result.binding).toContain("fuel.test");
    expect(result.binding).not.toContain(RAW_WATER);
  });
});

describe("waterTreatFragment: the filter", () => {
  it("adds the capacity of a reverse osmosis filter", () => {
    // 20 L of stored water and one filter of 30 L hold (20 + 30) / 2 = 25 days.
    const result = water({ raw: raw(1000), filter: { rating: "reverse-osmosis", liters: 30, count: 1, cite: fact } }, 20);
    expect(result.days).toBeCloseTo(25, 4);
    expect(result.binding).toContain(FILTER_CAPACITY);
    expect(result.binding).not.toContain(RAW_WATER);
  });

  it("needs a chemical after a filter that does not remove viruses", () => {
    const alone = waterTreatFragment({ raw: raw(1000), filter: { rating: "absolute-1-micron", liters: 30, count: 1, cite: fact } });
    expect(alone.read).toBe(false);
    expect(alone.noReads.map((item) => item.method)).toEqual(["filter"]);
    expect(alone.layer.converters).toEqual([]);
    const dosed = waterTreatFragment({
      raw: raw(1000),
      filter: { rating: "absolute-1-micron", liters: 30, count: 1, cite: fact },
      tablet: { liters: 4, count: 10, cite: fact },
    });
    expect(dosed.layer.converters[0]).toEqual({
      id: "treat:filter",
      takes: [
        { resource: RAW_WATER, amount: 1 },
        { resource: FILTER_CAPACITY, amount: 1 },
        { resource: TABLET_STOCK, amount: 0.25 },
      ],
      gives: { resource: STORED_WATER, amount: 1 },
    });
    expect(FILTER_RATINGS.filter((item) => item.removes.includes("viruses")).map((item) => item.rating)).toEqual(["reverse-osmosis"]);
  });
});

describe("waterTreatFragment: the chemicals", () => {
  it("gives the bleach days from the cited dose", () => {
    // 5 mL of 6% bleach at 0.1 mL/L treat 50 L. With 20 L of stored water, the draw holds (20 + 50) / 2 = 35 days.
    const result = water({ raw: raw(1000), bleach: { percent: 6, milliliters: 5, cite: fact } }, 20);
    expect(result.days).toBeCloseTo(35, 4);
    expect(result.binding).toContain(BLEACH_STOCK);
    expect(result.binding).not.toContain(RAW_WATER);
  });

  it("doubles the bleach dose for cloudy water", () => {
    // 0.2 mL/L treats 25 L, so the draw holds (20 + 25) / 2 = 22.5 days.
    const result = water({ raw: raw(1000), bleach: { percent: 6, milliliters: 5, cite: fact }, cloudy: true }, 20);
    expect(result.days).toBeCloseTo(22.5, 4);
  });

  it("gives a no read for a strength with no cited dose", () => {
    const result = waterTreatFragment({ raw: raw(1000), bleach: { percent: 3, milliliters: 5, cite: fact } });
    expect(result.noReads.map((item) => item.method)).toEqual(["bleach"]);
    expect(result.layer.converters).toEqual([]);
    expect(BLEACH_DOSES.map((dose) => dose.milliliters)).toEqual([0.1, 0.5]);
  });

  it("gives the tablet days from the label", () => {
    // 5 tablets of 4 L treat 20 L. With 20 L of stored water, the draw holds 20 days.
    const result = water({ raw: raw(1000), tablet: { liters: 4, count: 5, cite: fact } }, 20);
    expect(result.days).toBeCloseTo(20, 4);
    expect(result.binding).toContain(TABLET_STOCK);
  });

  it("names the raw water when it runs out first", () => {
    // 100 mL of bleach treat 1000 L, but only 10 L of raw water is there. The draw holds (20 + 10) / 2 = 15 days.
    const result = water({ raw: raw(10), bleach: { percent: 6, milliliters: 100, cite: fact } }, 20);
    expect(result.days).toBeCloseTo(15, 4);
    expect(result.binding).toContain(RAW_WATER);
    expect(result.binding).not.toContain(BLEACH_STOCK);
  });
});

describe("waterTreatFragment: the gate", () => {
  const all: WaterTreatInput = {
    boil,
    filter: { rating: "reverse-osmosis", liters: 30, count: 2, cite: fact },
    bleach: { percent: 6, milliliters: 100, cite: fact },
    tablet: { liters: 4, count: 10, cite: fact },
  };

  it("does not change the days with no raw water", () => {
    const base = water(undefined, 20, 1);
    expect(base.days).toBeCloseTo(10, 6);
    expect(water(all, 20, 1).days).toBeCloseTo(base.days, 6);
  });

  it("does not change the days with raw water and no fuel, filter, bleach or tablet", () => {
    const empty: WaterTreatInput = {
      raw: raw(1000),
      boil,
      filter: { rating: "reverse-osmosis", liters: 30, count: 0, cite: fact },
      bleach: { percent: 6, milliliters: 0, cite: fact },
      tablet: { liters: 4, count: 0, cite: fact },
    };
    expect(water(empty, 20, 0).days).toBeCloseTo(water(undefined, 20, 0).days, 6);
  });

  it("throws a RangeError on a bad input", () => {
    expect(() => waterTreatFragment({ raw: raw(-1) })).toThrow(RangeError);
    expect(() => waterTreatFragment({ tablet: { liters: 0, count: 1, cite: fact } })).toThrow(RangeError);
    expect(() => waterTreatFragment({ boil: { ...boil, pot: { value: 2, unit: "kg" } } })).toThrow(RangeError);
  });

  it("cites each source with its publisher and terms", () => {
    expect(checkSources([CDC_EMERGENCY_WATER_SOURCE, CDC_TRAVEL_WATER_SOURCE, EPA_EMERGENCY_DISINFECTION_SOURCE], { require: ["by", "terms"], https: true, at: "2026-11-30" })).toEqual([]);
  });
});
