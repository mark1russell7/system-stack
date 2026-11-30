import { describe, expect, it } from "vitest";
import { bestEndurance } from "./best.ts";
import { checkEndurance } from "./check.ts";
import { enduranceOf, isSource, monthEdges, monthOf } from "./endurance.ts";
import { jointDays } from "./joint.ts";
import { ENDURANCE_SCHEMA, type CaseCuts, type Converter, type EnduranceLayer, type Survival } from "./layer.ts";
import { parseEndurance } from "./schema.ts";

// A made-up solar site (M2-solar). Each name and each value is an example, not a cited yield.
// The panel gives 1500 Wh in a full day. Its shares go from 0.2 in December and January to 1 from May to August.
// The load takes 1000 Wh a day. The battery holds 3000 Wh and gets no charge from the panel: this is the safe side.

const GRID: Survival = [
  [0, 1],
  [400, 0],
];
const SHARES = [0.2, 0.4, 0.6, 0.8, 1, 1, 1, 1, 0.8, 0.6, 0.4, 0.2];

const panel: Converter = { id: "panel", device: "array", takes: [], gives: { need: "power", amount: 1 }, perDay: 1500, monthly: SHARES };

function site(converter: Converter = panel, battery = 3000): EnduranceLayer {
  return {
    schema: ENDURANCE_SCHEMA,
    levels: ["life"],
    resources: [{ code: "battery", unit: "Wh" }],
    stores: [{ id: "bank", resource: "battery", amount: battery }],
    draws: [{ need: "power", level: "life", perDay: 1000, supply: "grid" }],
    direct: [{ resource: "battery", need: "power", amount: 1 }],
    converters: [converter],
    cases: [{ case: "out", title: "Grid out", cuts: [{ part: "grid", title: "Grid out", duration: GRID, source: "a test input" }] }],
  };
}

const out = (layer: EnduranceLayer): CaseCuts => layer.cases?.[0] as CaseCuts;
const spans = (again: readonly { from: number; to: number }[] | undefined): number[][] => (again ?? []).map(({ from, to }) => [from, Number(to.toFixed(6))]);

describe("the months of a query", () => {
  it("gives the first day of each month in the horizon, and the month of a day", () => {
    expect(monthEdges("2027-01-15", 50)).toEqual([17, 45]);
    expect(monthEdges("2027-12-01", 62)).toEqual([31]);
    expect(monthEdges("2028-02-01", 30)).toEqual([29]);
    expect(monthOf("2027-01-15", 16.5)).toBe(0);
    expect(monthOf("2027-01-15", 17)).toBe(1);
    expect(monthOf("2027-12-01", 31)).toBe(0);
    expect(() => monthEdges("2027-13-01", 10)).toThrow(RangeError);
  });

  it("tells a source from a converter with inputs or no limit", () => {
    expect(isSource(panel)).toBe(true);
    expect(isSource({ ...panel, perDay: undefined })).toBe(false);
    expect(isSource({ ...panel, perDay: 0 })).toBe(false);
    expect(isSource({ ...panel, takes: [{ resource: "battery", amount: 1 }] })).toBe(false);
  });
});

describe("enduranceOf with a source and shares monthly (M2-solar)", () => {
  it("holds the battery days of a dark month, then holds again in the bright months", () => {
    // January: the panel gives 300 Wh a day, the battery gives 700 Wh a day for 3000 / 700 days.
    // April (day 90) to September: 1200 Wh or more a day. October (day 273): 900 Wh a day, and the battery is empty.
    const layer = site();
    const held = enduranceOf(layer, out(layer), { at: "2027-01-01", horizon: 365 }).needs["power"];
    expect(held?.days).toBeCloseTo(3000 / 700, 6);
    expect(held?.binding).toEqual(["battery"]);
    expect(held?.capped).toBeUndefined();
    expect(spans(held?.again)).toEqual([[90, 273]]);
  });

  it("takes the panel before the battery, thus the battery holds the first dark month", () => {
    // From June 1: the panel feeds June to September (122 days). In October, the battery gives 100 Wh a day for 30 days.
    // With the battery first, the battery is empty in June, and the draw stops on October 1 (day 122).
    const layer = site();
    const held = enduranceOf(layer, out(layer), { at: "2027-06-01", horizon: 365 }).needs["power"];
    expect(held?.days).toBeCloseTo(152, 6);
    expect(held?.takes).toEqual({ battery: 3000 });
    // April 1 of 2028 is day 305: 2028 is a leap year.
    expect(spans(held?.again)).toEqual([[305, 365]]);
  });

  it("holds the horizon when each month of the panel gives the load", () => {
    const layer = site({ ...panel, monthly: SHARES.map(() => 0.7) });
    const held = enduranceOf(layer, out(layer), { at: "2027-01-01", horizon: 200 }).needs["power"];
    expect(held?.atHorizon).toBe(true);
    expect(held?.days).toBe(200);
    expect(held?.takes).toEqual({});
  });

  it("reads a source with no shares to the horizon", () => {
    // The panel gives 500 Wh each day. The battery gives the other 500 Wh for 6 days.
    const layer = site({ ...panel, perDay: 500, monthly: undefined });
    const held = enduranceOf(layer, out(layer), { at: "2027-01-01" }).needs["power"];
    expect(held?.days).toBeCloseTo(6, 6);
    expect(held?.again).toBeUndefined();
    const always = site({ ...panel, perDay: 1000, monthly: undefined });
    expect(enduranceOf(always, out(always), { at: "2027-01-01", horizon: 90 }).needs["power"]).toMatchObject({ days: 90, atHorizon: true });
  });

  it("gives the panel no runs when its device is down", () => {
    const layer = site();
    const held = enduranceOf(layer, out(layer), { at: "2027-06-01", horizon: 365, down: ["array"] }).needs["power"];
    expect(held?.days).toBeCloseTo(3, 6);
    expect(held?.again).toBeUndefined();
  });

  it("keeps for the higher draw its largest part of the device-days, in each month", () => {
    // The fridge takes 300 Wh a day first. In January the panel gives 300 Wh a day: all of it to the fridge.
    // The light gets no panel days in January, so the battery gives it 3000 / 700 days, as the one draw before.
    const layer: EnduranceLayer = {
      ...site(),
      levels: ["life", "comfort"],
      draws: [
        { need: "power", level: "life", perDay: 300, supply: "grid" },
        { need: "light", level: "comfort", perDay: 700, supply: "grid" },
      ],
      direct: [
        { resource: "battery", need: "power", amount: 1 },
        { resource: "battery", need: "light", amount: 1 },
      ],
      converters: [panel, { ...panel, id: "panel-light", gives: { need: "light", amount: 1 } }],
    };
    expect(checkEndurance(layer).filter((fault) => fault.level === "error")).toEqual([]);
    const result = enduranceOf(layer, out(layer), { at: "2027-01-01", horizon: 365 });
    expect(result.needs["power"]).toMatchObject({ days: 365, atHorizon: true });
    expect(result.needs["light"]?.days).toBeCloseTo(3000 / 700, 6);
  });
});

describe("the linear programs with a source and shares monthly (M2-solar)", () => {
  it("give one draw the days and the spans of enduranceOf", () => {
    for (const at of ["2027-01-01", "2027-06-01"]) {
      const layer = site();
      const options = { at, horizon: 365 };
      const sweep = enduranceOf(layer, out(layer), options).needs["power"];
      const best = bestEndurance(layer, out(layer), options).needs["power"];
      expect(best?.days).toBeCloseTo(sweep!.days, 6);
      expect(spans(best?.again)).toEqual(spans(sweep?.again));
      expect(jointDays(layer, out(layer), options, ["power"]).days).toBeCloseTo(sweep!.days, 6);
    }
  });
});

describe("a store with a capacity and a charge from a source (M2-solar-charge)", () => {
  // The panel gives the resource of the battery, and a direct use gives the power from it. Thus the energy of a day passes through.
  // The battery is empty on June 1. From June to September the panel gives 200 Wh a day or more above the load.
  const charging = (capacity: number): EnduranceLayer => ({
    ...site({ ...panel, gives: { resource: "battery", amount: 1 } }),
    stores: [{ id: "bank", resource: "battery", amount: 0, capacity }],
  });
  const options = { at: "2027-06-01", horizon: 365 };

  it("fills the battery in June, and holds to the battery days of November", () => {
    // June fills 6000 Wh. October takes 100 Wh a day for 31 days, thus 2900 Wh are left on November 1 (day 153).
    // November takes 400 Wh a day from the battery, for 2900 / 400 days.
    const layer = charging(6000);
    expect(checkEndurance(layer).filter((fault) => fault.level === "error")).toEqual([]);
    const best = bestEndurance(layer, out(layer), options).needs["power"];
    expect(best?.days).toBeCloseTo(153 + 2900 / 400, 6);
    expect(best?.binding).toEqual(["battery"]);
    expect(jointDays(layer, out(layer), options, ["power"]).days).toBeCloseTo(153 + 2900 / 400, 6);
  });

  it("keeps the level at most the capacity", () => {
    // 2000 Wh on October 1 (day 122) give 100 Wh a day for 20 days.
    const layer = charging(2000);
    expect(bestEndurance(layer, out(layer), options).needs["power"]?.days).toBeCloseTo(142, 6);
  });

  it("gives the charge in the sweep of enduranceOf: one draw holds the days of bestEndurance (M2-solar-charge-sweep)", () => {
    for (const capacity of [6000, 2000]) {
      const layer = charging(capacity);
      const sweep = enduranceOf(layer, out(layer), options).needs["power"];
      expect(sweep?.days).toBeCloseTo(bestEndurance(layer, out(layer), options).needs["power"]!.days, 6);
    }
    const full = charging(6000);
    const held = enduranceOf(full, out(full), options).needs["power"];
    expect(held?.days).toBeCloseTo(153 + 2900 / 400, 6);
    expect(held?.binding).toEqual(["battery"]);
    const small = charging(2000);
    expect(enduranceOf(small, out(small), options).needs["power"]?.days).toBeCloseTo(142, 6);
  });

  it("gives no charge to a store with no capacity", () => {
    // With no charge, the empty battery gives nothing, and the draw stops on October 1, also in the sweep.
    const layer: EnduranceLayer = { ...charging(6000), stores: [{ id: "bank", resource: "battery", amount: 0 }] };
    expect(bestEndurance(layer, out(layer), options).needs["power"]?.days).toBeCloseTo(122, 6);
    expect(enduranceOf(layer, out(layer), options).needs["power"]?.days).toBeCloseTo(122, 6);
  });

  // Two draws on one battery (M2-solar-charge-sweep). The power is the higher draw, and the light is the lower draw.
  const twoDraws = (power: number, light: number, store: EnduranceLayer["stores"][number]): EnduranceLayer => ({
    ...charging(6000),
    levels: ["life", "comfort"],
    stores: [store],
    draws: [
      { need: "power", level: "life", perDay: power, supply: "grid" },
      { need: "light", level: "comfort", perDay: light, supply: "grid" },
    ],
    direct: [
      { resource: "battery", need: "power", amount: 1 },
      { resource: "battery", need: "light", amount: 1 },
    ],
  });

  it("gives the lower draw no level that the higher draw needs to its stop", () => {
    // The power holds the days that it holds alone. It uses all the device-days of October, thus the light gets no panel days.
    // The battery is empty on June 1, and the power takes all of the charge to its stop in November. Thus the light stops on day 0.
    const layer = twoDraws(1000, 100, { id: "bank", resource: "battery", amount: 0, capacity: 6000 });
    expect(checkEndurance(layer).filter((fault) => fault.level === "error")).toEqual([]);
    const result = enduranceOf(layer, out(layer), options);
    expect(result.needs["power"]?.days).toBeCloseTo(153 + 2900 / 400, 6);
    expect(result.needs["light"]?.days).toBeCloseTo(0, 6);
  });

  it("gives the lower draw the level that the higher draw leaves", () => {
    // The power takes 300 Wh a day, and the panel gives it in each month: 300 Wh a day in December and January.
    // The power keeps all the device-days of December, thus the light gets no panel days. It takes from the battery only.
    // The battery has 3000 Wh on June 1. The power charges it with 3000 Wh in June, the most and the earliest charge.
    // In June, the takes are not more than the level on June 1: the light holds 3000 / 700 days.
    // On July 1, the light holds again with the 3000 Wh of the charge, for 3000 / 700 days.
    const layer = twoDraws(300, 700, { id: "bank", resource: "battery", amount: 3000, capacity: 6000 });
    expect(checkEndurance(layer).filter((fault) => fault.level === "error")).toEqual([]);
    const result = enduranceOf(layer, out(layer), options);
    expect(result.needs["power"]).toMatchObject({ days: 365, atHorizon: true });
    const light = result.needs["light"];
    expect(light?.days).toBeCloseTo(3000 / 700, 6);
    expect(spans(light?.again)).toEqual([[30, Number((30 + 3000 / 700).toFixed(6))]]);
    expect(light?.takes["battery"]).toBeCloseTo(6000, 6);
    expect(light?.binding).toEqual(["battery"]);
    // With no capacity, the battery gets no charge: the power holds the horizon, and the light holds 3000 / 700 days.
    const plain = enduranceOf(twoDraws(300, 700, { id: "bank", resource: "battery", amount: 3000 }), out(layer), options);
    expect(plain.needs["power"]).toMatchObject({ days: 365, atHorizon: true });
    expect(plain.needs["light"]?.days).toBeCloseTo(3000 / 700, 6);
  });

  it("refuses a bad capacity, a capacity with a due date, and a resource with a mix of stores", () => {
    const codes = (stores: EnduranceLayer["stores"]): string[] =>
      checkEndurance({ ...charging(6000), stores })
        .filter((fault) => fault.level === "error")
        .map((fault) => fault.code);
    expect(codes([{ id: "bank", resource: "battery", amount: 0, capacity: 0 }])).toEqual(["endurance-capacity"]);
    expect(codes([{ id: "bank", resource: "battery", amount: 7000, capacity: 6000 }])).toEqual(["endurance-capacity"]);
    expect(codes([{ id: "bank", resource: "battery", amount: 0, capacity: 6000, due: "2028-01-01" }])).toEqual(["endurance-capacity"]);
    expect(codes([{ id: "bank", resource: "battery", amount: 0, capacity: 6000 }, { id: "spare", resource: "battery", amount: 500 }])).toEqual(["endurance-capacity"]);
    expect(parseEndurance(charging(6000)).ok).toBe(true);
    expect(parseEndurance({ ...charging(6000), stores: [{ id: "bank", resource: "battery", amount: 0, capacity: "big" }] }).ok).toBe(false);
  });
});

describe("the gate of the shares monthly", () => {
  const codes = (converter: Converter, layer: EnduranceLayer = site(converter)): string[] =>
    checkEndurance(layer)
      .filter((fault) => fault.level === "error")
      .map((fault) => fault.code);

  it("passes a source with a limit and good shares", () => {
    expect(codes(panel)).toEqual([]);
    expect(codes({ ...panel, monthly: undefined })).toEqual([]);
  });

  it("refuses a converter that takes nothing with no limit", () => {
    expect(codes({ ...panel, perDay: undefined, monthly: undefined })).toEqual(["endurance-converter-empty"]);
    expect(codes({ ...panel, perDay: 0, monthly: undefined })).toEqual(["endurance-converter-empty"]);
  });

  it("refuses bad shares, shares with no limit, and two shares of one device", () => {
    expect(codes({ ...panel, monthly: SHARES.slice(1) })).toEqual(["endurance-monthly"]);
    expect(codes({ ...panel, monthly: [...SHARES.slice(1), 1.2] })).toEqual(["endurance-monthly"]);
    expect(codes({ ...panel, monthly: [...SHARES.slice(1), Number.NaN] })).toEqual(["endurance-monthly"]);
    const charger: Converter = { id: "charger", takes: [{ resource: "battery", amount: 1 }], gives: { need: "power", amount: 1 }, monthly: SHARES };
    expect(codes(charger)).toEqual(["endurance-monthly"]);
    const two: EnduranceLayer = { ...site(), converters: [panel, { ...panel, id: "panel-2", monthly: SHARES.map(() => 1) }] };
    expect(codes(panel, two)).toEqual(["endurance-monthly"]);
    const same: EnduranceLayer = { ...site(), converters: [panel, { ...panel, id: "panel-2" }] };
    expect(codes(panel, same)).toEqual([]);
  });

  it("reads the shares from JSON, and refuses shares that are not numbers", () => {
    expect(parseEndurance(site()).ok).toBe(true);
    expect(parseEndurance({ ...site(), converters: [{ ...panel, monthly: ["high"] }] }).ok).toBe(false);
  });
});
