import { checkSources } from "@mark1russell7/guidebook";
import type { SupplyCatalog } from "@mark1russell7/market/supplies";
import { checkEndurance, enduranceOf, hasEnduranceError, joinEndurance, type CaseCuts, type DrawEndurance, type EnduranceLayer } from "@mark1russell7/stack-endurance";
import { describe, expect, it } from "vitest";
import { WARMTH_NEED } from "./daily.ts";
import {
  CO_ALARM_RULE,
  CPSC_CO_SOURCE,
  CPSC_HEATERS_SOURCE,
  DOE_ENERGY_COSTS_SOURCE,
  DOE_HEATER_STANDARDS_SOURCE,
  DOE_UNVENTED_TEST_SOURCE,
  DOE_VENTED_TEST_SOURCE,
  EIA_BTU_SOURCE,
  EIA_CO2_SOURCE,
  EPA_WOOD_FAQ_SOURCE,
  FUEL_INSPECTION_RULE,
  heatStoveFragment,
  KEROSENE_FUEL,
  KEROSENE_GRADE_RULE,
  KEROSENE_HEAT_CONTENT,
  PROPANE_HEAT_CONTENT,
  PROPANE_LIQUID_FUEL,
  UNVENTED_HEATER_EFFICIENCY,
  UNVENTED_SLEEP_RULE,
  VENTED_HEATER_MINIMUMS,
  ventedHeaterMinimum,
  WOOD_FUEL,
  WOOD_HEAT_CONTENT,
  WOOD_STOVE_EFFICIENCIES,
  type HeatStoveInput,
} from "./heat.ts";
import { warmthHeat, warmthNeed } from "./warmth.ts";

// TEST DATA: each home, temperature, amount of fuel, efficiency, rate and catalog of this file is made up, with the license `invented`.
// Only the cited constants of heat.ts come from EIA, DOE, EPA and CPSC.

const fact = "test.fact";
/** The kWh of 1 Btu (IT): 1055.05585262 J over 3,600,000 J. */
const BTU_KWH = 1055.05585262 / 3_600_000;
/** A made-up label efficiency of a propane or a kerosene heater. */
const label = { value: 0.9, cite: fact };
/** A read efficiency in the unit `1`. */
const read = (value: number) => ({ read: true, value, unit: "1" });

/** A made-up catalog with propane in kg: 50000 kJ/kg at the higher heating value. */
const catalog: SupplyCatalog = {
  format: "supply-catalog/1",
  sources: [{ id: "test.source", title: "Made-up test data", url: "https://example.org/test", license: "invented", checked: "2026-11-30" }],
  facts: [{ id: fact, use: "fact", text: "A made-up value for the tests.", source: "test.source" }],
  resources: [{ code: "fuel.propane", unit: "kg", title: "Made-up propane", kind: "heat", fuelEnergy: { amount: 50000, unit: "kJ", per: { amount: 1, unit: "kg" }, fact, heating: "higher" } }],
  products: [],
};

const cut: CaseCuts = { case: "test.grid-cut", title: "A test stop of the grid", cuts: [{ part: "power.grid", title: "No grid", source: "test" }] };

/** The heat of the worst day of a made-up month: a home of 100 W/K at 18 °C indoors. */
function monthNeed(outdoorC: number): number {
  const need = warmthNeed(warmthHeat({ heatLossWK: 100, indoorC: 18, outdoorC: [outdoorC, outdoorC + 1, outdoorC + 2] })).rate;
  if (!need.read) throw new Error("The warmth need has no read.");
  return need.perDay.value;
}
/** January at -2 °C: 100 W/K x 20 K = 2000 W, which is 48 kWh each day. */
const JANUARY = monthNeed(-2);
/** March at 8 °C: 100 W/K x 10 K = 1000 W, which is 24 kWh each day. */
const MARCH = monthNeed(8);

/** A warmth draw of the home, and a made-up store of heat in kWh with a direct use. */
function home(perDay: number, storedKWh: number): EnduranceLayer {
  return {
    schema: "endurance/1",
    levels: ["life"],
    resources: [{ code: "test.heat", unit: "kWh" }],
    stores: storedKWh > 0 ? [{ id: "test:heat", resource: "test.heat", amount: storedKWh }] : [],
    draws: [{ need: WARMTH_NEED, level: "life", perDay, users: 1, supply: "power.grid" }],
    direct: [{ resource: "test.heat", need: WARMTH_NEED, amount: 1 }],
  };
}

/** The heat days of the draw, with the heat fragment of the input or with no fragment. */
function heatDays(input: HeatStoveInput | undefined, perDay: number, storedKWh = 0): DrawEndurance {
  const join = joinEndurance([{ from: "home", layer: home(perDay, storedKWh) }, ...(input === undefined ? [] : [{ from: "heat", layer: heatStoveFragment(input).layer }])]);
  if (!join.ok) throw new Error(JSON.stringify(join.errors));
  expect(hasEnduranceError(checkEndurance(join.layer))).toBe(false);
  const result = enduranceOf(join.layer, cut, { at: "2026-11-30" }).needs[WARMTH_NEED];
  if (result === undefined) throw new Error("The warmth draw has no result.");
  return result;
}

describe("heatStoveFragment: one probe for each fuel", () => {
  it("takes the need of each month from the warmth read", () => {
    expect(JANUARY).toBeCloseTo(48, 9);
    expect(MARCH).toBeCloseTo(24, 9);
  });

  it("gives the wood days of each month: need / (heat content x efficiency)", () => {
    // 1 cord: 20,000,000 Btu x 0.000293071 kWh/Btu = 5861.42 kWh. The low end of a catalytic stove is 0.63, so 3692.70 kWh.
    // January takes 48 / 3692.70 cords each day, so 1 cord holds 76.93 days. March takes half, so 153.86 days.
    const perCord = 20_000_000 * BTU_KWH * 0.63;
    const wood: HeatStoveInput = { wood: { cords: 1, rating: "catalytic" } };
    expect(WOOD_HEAT_CONTENT.value).toBe(20_000_000);
    expect(WOOD_STOVE_EFFICIENCIES.find((item) => item.rating === "catalytic")?.low).toBe(0.63);
    expect(heatStoveFragment(wood).layer.converters).toEqual([{ id: "heat:wood", takes: [{ resource: WOOD_FUEL, amount: 1 }], gives: { need: WARMTH_NEED, amount: expect.closeTo(perCord, 9) } }]);
    const january = heatDays(wood, JANUARY);
    expect(january.days).toBeCloseTo(1 / (JANUARY / perCord), 3);
    expect(january.days).toBeCloseTo(76.931, 2);
    expect(january.binding).toContain(WOOD_FUEL);
    expect(heatDays(wood, MARCH).days).toBeCloseTo(153.862, 2);
  });

  it("takes the low end of a non-catalytic stove, and a cited efficiency in place of the class", () => {
    const low = heatStoveFragment({ wood: { cords: 1, rating: "non-catalytic" } }).lines[0];
    expect(low?.efficiency).toEqual({ read: true, value: 0.6, unit: "1" });
    const cited = heatStoveFragment({ wood: { cords: 1, rating: "non-catalytic", efficiency: { value: 0.75, cite: fact } } }).lines[0];
    expect(cited?.efficiency).toEqual({ read: true, value: 0.75, unit: "1" });
  });

  it("gives the propane days of liquid propane in gallons", () => {
    // 1 gal: 91,333 Btu = 26.7671 kWh, times 0.9 = 24.0904 kWh. March takes 24 / 24.0904 gal each day, so 50 gal hold 50.19 days.
    const perGal = 91_333 * BTU_KWH * 0.9;
    expect(PROPANE_HEAT_CONTENT.value).toBe(91_333);
    const result = heatDays({ propane: { amount: 50, unit: "gal", efficiency: label } }, MARCH);
    expect(result.days).toBeCloseTo(50 / (MARCH / perGal), 3);
    expect(result.days).toBeCloseTo(50.188, 2);
    expect(result.binding).toContain(PROPANE_LIQUID_FUEL);
  });

  it("gives the propane days of propane in pounds from the fuel energy of the catalog", () => {
    // 20 lb = 9.07185 kg. 1 kg: 50000 kJ = 13.8889 kWh, times 0.9 = 12.5 kWh. March takes 24 / 12.5 kg each day, so 4.725 days.
    const input: HeatStoveInput = { propane: { amount: 20, unit: "lb", catalog, efficiency: label } };
    const fragment = heatStoveFragment(input).layer;
    expect(fragment.stores).toEqual([{ id: "heat:propane", resource: "fuel.propane", amount: expect.closeTo(9.0718474, 9) }]);
    expect(fragment.resources).toEqual([{ code: "fuel.propane", unit: "kg" }]);
    expect(heatDays(input, MARCH).days).toBeCloseTo(9.0718474 / (MARCH / 12.5), 3);
  });

  it("gives the kerosene days", () => {
    // 1 gal: 135,000 Btu = 39.5646 kWh, times 0.9 = 35.6081 kWh. March takes 24 / 35.6081 gal each day, so 10 gal hold 14.84 days.
    const perGal = 135_000 * BTU_KWH * 0.9;
    expect(KEROSENE_HEAT_CONTENT.value).toBe(135_000);
    const result = heatDays({ kerosene: { gallons: 10, efficiency: label } }, MARCH);
    expect(result.days).toBeCloseTo(10 / (MARCH / perGal), 3);
    expect(result.days).toBeCloseTo(14.837, 2);
    expect(result.binding).toContain(KEROSENE_FUEL);
  });
});

describe("heatStoveFragment: the gate", () => {
  it("does not change the heat days with no fuel", () => {
    // The made-up store of 30 kWh holds 30 / 24 = 1.25 days in March.
    const empty: HeatStoveInput = {
      wood: { cords: 0, rating: "catalytic" },
      propane: { amount: 0, unit: "gal", efficiency: label },
      kerosene: { gallons: 0, efficiency: label },
    };
    const base = heatDays(undefined, MARCH, 30);
    expect(base.days).toBeCloseTo(1.25, 6);
    expect(heatDays(empty, MARCH, 30).days).toBeCloseTo(base.days, 6);
  });

  it("names the fuel that runs out first, in a case with two fuels", () => {
    // The kerosene heater burns 0.0234029 gal in one hour, so it gives 20 kWh each day. The draw takes 40 kWh each day.
    // The wood stove gives the other 20 kWh. 0.1 cord gives 369.270 kWh, so the draw holds 369.270 / 20 = 18.46 days.
    // Then the wood is used up. The kerosene has more, but its rate stops the draw.
    const perGal = 135_000 * BTU_KWH * 0.9;
    const woodKWh = 0.1 * 20_000_000 * BTU_KWH * 0.63;
    const input: HeatStoveInput = {
      wood: { cords: 0.1, rating: "catalytic" },
      kerosene: { gallons: 100, efficiency: label, rate: { perHour: 20 / 24 / perGal, cite: fact } },
    };
    expect(heatStoveFragment(input).layer.converters[1]?.perDay).toBeCloseTo(20 / perGal, 9);
    const result = heatDays(input, 40);
    expect(result.days).toBeCloseTo(woodKWh / 20, 3);
    expect(result.days).toBeCloseTo(18.463, 2);
    expect(result.binding).toContain(WOOD_FUEL);
    expect(result.binding).not.toContain(KEROSENE_FUEL);
    expect(result.capped).toEqual(["heat:kerosene"]);
  });

  it("gives an unvented propane or kerosene heater the federal test efficiency of 1, with its source", () => {
    const result = heatStoveFragment({ propane: { amount: 5, unit: "gal" }, kerosene: { gallons: 5 } });
    expect(result.read).toBe(true);
    expect(UNVENTED_HEATER_EFFICIENCY.value).toBe(1);
    expect(result.lines.map((line) => line.efficiency)).toEqual([read(1), read(1)]);
    expect(result.lines.map((line) => line.efficiencySource)).toEqual([DOE_UNVENTED_TEST_SOURCE, DOE_UNVENTED_TEST_SOURCE]);
    expect(result.layer.converters.map((converter) => converter.gives.amount)).toEqual([
      expect.closeTo(PROPANE_HEAT_CONTENT.value * BTU_KWH, 9),
      expect.closeTo(KEROSENE_HEAT_CONTENT.value * BTU_KWH, 9),
    ]);
    // A cited label value replaces the default, and the line names no default source.
    const cited = heatStoveFragment({ kerosene: { gallons: 5, efficiency: label } });
    expect(cited.lines[0]?.efficiency).toEqual(read(0.9));
    expect(cited.lines[0]).not.toHaveProperty("efficiencySource");
  });

  it("gives a vented propane heater the federal least efficiency of its row, else the lowest row", () => {
    const at = (inputBtuPerHour: number) =>
      heatStoveFragment({ propane: { amount: 5, unit: "gal", vented: true, ventedRating: { rating: "gas-room", inputBtuPerHour } } }).lines[0]?.efficiency;
    expect([at(18_000), at(20_000), at(20_001), at(30_000), at(50_000)]).toEqual([read(0.61), read(0.61), read(0.66), read(0.67), read(0.68)]);
    const plain = heatStoveFragment({ propane: { amount: 5, unit: "gal", vented: true } });
    expect(plain.lines[0]?.efficiency).toEqual(read(Math.min(...VENTED_HEATER_MINIMUMS.map((row) => row.afue))));
    expect(plain.lines[0]?.efficiency).toEqual(read(0.57));
    expect(plain.lines[0]?.efficiencySource).toBe(DOE_HEATER_STANDARDS_SOURCE);
    expect(ventedHeaterMinimum({ rating: "gas-wall-fan", inputBtuPerHour: 42_000 }).afue).toBe(0.75);
  });

  it("keeps the rows of the standards table in the order of fuel input, with the values of 10 CFR 430.32(i)(2)", () => {
    const classes = [...new Set(VENTED_HEATER_MINIMUMS.map((row) => row.rating))];
    expect(classes).toEqual(["gas-wall-fan", "gas-wall-gravity", "gas-floor", "gas-room"]);
    for (const rating of classes) {
      const rows = VENTED_HEATER_MINIMUMS.filter((row) => row.rating === rating);
      const limits = rows.map((row) => row.upTo);
      expect(limits.at(-1), rating).toBeUndefined();
      const bounded = limits.slice(0, -1) as number[];
      expect(bounded, rating).toEqual([...bounded].sort((a, b) => a - b));
      expect(bounded.every((limit) => limit !== undefined), rating).toBe(true);
    }
    expect(VENTED_HEATER_MINIMUMS.map((row) => Math.round(row.afue * 100))).toEqual([75, 76, 65, 66, 67, 57, 58, 61, 66, 67, 68]);
    for (const row of VENTED_HEATER_MINIMUMS) expect(row.locator).toContain(` ${Math.round(row.afue * 100)}`);
  });

  it("gives a no read for a wood stove with no class and a vented kerosene heater with no cited efficiency", () => {
    const result = heatStoveFragment({ wood: { cords: 1 }, propane: { amount: 5, unit: "gal" }, kerosene: { gallons: 5, vented: true } });
    expect(result.read).toBe(false);
    expect(result.noReads.map((item) => item.heater)).toEqual(["wood", "kerosene"]);
    expect(result.noReads[1]?.why).toContain("vented oil heater");
    expect(result.layer.converters.map((converter) => converter.id)).toEqual(["heat:propane"]);
    expect(result.layer.stores.map((store) => store.resource)).toEqual([WOOD_FUEL, PROPANE_LIQUID_FUEL, KEROSENE_FUEL]);
    expect(result.lines.map((line) => line.heat.read)).toEqual([false, true, false]);
  });

  it("carries the cited carbon monoxide rules on each line, and they do not change a value", () => {
    const unvented = heatStoveFragment({ wood: { cords: 1, rating: "catalytic" }, propane: { amount: 5, unit: "gal", efficiency: label }, kerosene: { gallons: 5, efficiency: label } });
    expect(unvented.lines.map((line) => line.rules.map((rule) => rule.id))).toEqual([
      ["co-alarm", "fuel-inspection"],
      ["co-alarm", "fuel-inspection", "unvented-sleep"],
      ["co-alarm", "fuel-inspection", "unvented-sleep", "kerosene-grade"],
    ]);
    expect(unvented.lines[2]?.rules).toEqual([CO_ALARM_RULE, FUEL_INSPECTION_RULE, UNVENTED_SLEEP_RULE, KEROSENE_GRADE_RULE]);
    const vented = heatStoveFragment({ wood: { cords: 1, rating: "catalytic" }, propane: { amount: 5, unit: "gal", efficiency: label, vented: true }, kerosene: { gallons: 5, efficiency: label, vented: true } });
    expect(vented.lines.map((line) => line.rules.some((rule) => rule.id === "unvented-sleep"))).toEqual([false, false, false]);
    expect(vented.layer).toEqual(unvented.layer);
  });

  it("throws a RangeError on a bad input", () => {
    expect(() => heatStoveFragment({ wood: { cords: -1, rating: "catalytic" } })).toThrow(RangeError);
    expect(() => heatStoveFragment({ kerosene: { gallons: 5, efficiency: { value: 1.2, cite: fact } } })).toThrow(RangeError);
    expect(() => heatStoveFragment({ propane: { amount: 5, unit: "lb", efficiency: label } })).toThrow(RangeError);
    expect(() => heatStoveFragment({ kerosene: { gallons: 5, efficiency: label, rate: { perHour: 0, cite: fact } } })).toThrow(RangeError);
    expect(() => heatStoveFragment({ propane: { amount: 5, unit: "gal", ventedRating: { rating: "gas-room", inputBtuPerHour: 18_000 } } })).toThrow(RangeError);
    expect(() => ventedHeaterMinimum({ rating: "gas-room", inputBtuPerHour: 0 })).toThrow(RangeError);
  });

  it("cites each source with its publisher and terms", () => {
    const sources = [
      EIA_BTU_SOURCE,
      EIA_CO2_SOURCE,
      DOE_ENERGY_COSTS_SOURCE,
      EPA_WOOD_FAQ_SOURCE,
      CPSC_CO_SOURCE,
      CPSC_HEATERS_SOURCE,
      DOE_UNVENTED_TEST_SOURCE,
      DOE_VENTED_TEST_SOURCE,
      DOE_HEATER_STANDARDS_SOURCE,
    ];
    expect(checkSources(sources, { require: ["by", "terms"], https: true, at: "2026-11-30" })).toEqual([]);
  });
});
