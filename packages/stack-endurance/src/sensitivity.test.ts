import { describe, expect, it } from "vitest";
import { enduranceOf } from "./endurance.ts";
import { ENDURANCE_SCHEMA, type CaseCuts, type Converter, type EnduranceLayer, type Survival } from "./layer.ts";
import { SAMPLE_ENDURANCE, SAMPLE_ENDURANCE_STACK } from "./sample.ts";
import { enduranceSensitivity, SENSITIVITY_STEP, type SensitivityInput } from "./sensitivity.ts";

// The gate of M2-endurance-sensitivity. Each name and each value is an example.

const AT = "2026-12-01";
// The cut lasts from 0 to 10 days, with each length the same chance. Thus S(t) = 1 - t / 10.
const EVEN: Survival = [[0, 1], [10, 0]];

// One store of A = 30 units and one constant draw of r = 4 units a day: A / r = 7.5 days.
// The store "spare" has a resource that no draw uses. The draw "other" has a supply that the case does not cut.
const single: EnduranceLayer = {
  schema: ENDURANCE_SCHEMA,
  levels: ["first"],
  resources: [{ code: "stock", unit: "u" }, { code: "spare", unit: "u" }],
  stores: [{ id: "tank", resource: "stock", amount: 30 }, { id: "spare", resource: "spare", amount: 5 }],
  draws: [
    { need: "use", level: "first", perDay: 4, supply: "main" },
    { need: "other", level: "first", perDay: 2, supply: "gas" },
  ],
  direct: [{ resource: "stock", need: "use", amount: 1 }],
};
const out: CaseCuts = { case: "out", title: "No supply from the main", cuts: [{ part: "main", title: "No supply", duration: EVEN, source: "test" }] };

const byId = (inputs: readonly SensitivityInput[], id: string): SensitivityInput => {
  const found = inputs.find((input) => input.id === id);
  if (found === undefined) throw new Error(`No input ${id}.`);
  return found;
};

/** The brute-force sweep of the test: each input changes by its step in a copy of the layer, and `enduranceOf` gives the days. */
function sweep(layer: EnduranceLayer, caseCuts: CaseCuts, options: { at: string; stack?: typeof SAMPLE_ENDURANCE_STACK }, step: number): Map<string, Record<string, number>> {
  const base = enduranceOf(layer, caseCuts, options);
  const levelSums = (changed: EnduranceLayer): Record<string, number> => {
    const after = enduranceOf(changed, caseCuts, options);
    const sums: Record<string, number> = Object.fromEntries(layer.levels.map((level) => [level, 0]));
    for (const draw of layer.draws) {
      const before = base.needs[draw.need];
      if (before === undefined) continue;
      sums[draw.level] = (sums[draw.level] ?? 0) + ((after.needs[draw.need]?.days ?? before.days) - before.days);
    }
    return sums;
  };
  const down = (value: number): number => (value > step ? value - step : value / 2);
  const table = new Map<string, Record<string, number>>();
  for (const store of layer.stores) table.set(`store:${store.id}`, levelSums({ ...layer, stores: layer.stores.map((item) => (item.id === store.id ? { ...item, amount: item.amount + step } : item)) }));
  for (const draw of layer.draws) table.set(`draw:${draw.need}`, levelSums({ ...layer, draws: layer.draws.map((item) => (item.need === draw.need ? { ...item, perDay: down(item.perDay) } : item)) }));
  for (const converter of layer.converters ?? []) {
    // The copy keeps the order of the converters, because the take order reads it.
    const swap = (changed: Converter): EnduranceLayer => ({ ...layer, converters: (layer.converters ?? []).map((item) => (item.id === converter.id ? changed : item)) });
    table.set(`converter:${converter.id}.gives`, levelSums(swap({ ...converter, gives: { ...converter.gives, amount: converter.gives.amount + step } })));
    for (const input of converter.takes) {
      const takes = converter.takes.map((item) => (item.resource === input.resource ? { ...item, amount: down(item.amount) } : item));
      table.set(`converter:${converter.id}.takes.${input.resource}`, levelSums(swap({ ...converter, takes })));
    }
  }
  return table;
}

/** This function gives the key of the largest sums of the levels, in the order of the levels, then the first key. */
function topOf(layer: EnduranceLayer, sums: ReadonlyMap<string, Record<string, number>>): string {
  const keys = [...sums.keys()].sort();
  let best = keys[0] ?? "";
  for (const key of keys.slice(1)) {
    for (const level of layer.levels) {
      const diff = (sums.get(key)?.[level] ?? 0) - (sums.get(best)?.[level] ?? 0);
      if (diff > 0) best = key;
      if (diff !== 0) break;
    }
  }
  return best;
}

describe("enduranceSensitivity", () => {
  it("gives the closed form of one store and one constant draw", () => {
    const result = enduranceSensitivity(single, out, { at: AT });
    expect(result.step).toBe(SENSITIVITY_STEP);
    expect(result.base.needs["use"]?.days).toBeCloseTo(7.5, 9);
    // One unit more of the store gives 1 / r more days. One unit less of the draw gives A / (r - 1) - A / r.
    const tank = byId(result.inputs, "store:tank");
    expect(tank).toMatchObject({ kind: "store", target: "tank", field: "amount", value: 30, delta: 1 });
    expect(tank.needs[0]?.change).toBeCloseTo(1 / 4, 9);
    expect(tank.needs[0]?.perUnit).toBeCloseTo(1 / 4, 9);
    const use = byId(result.inputs, "draw:use");
    expect(use).toMatchObject({ kind: "draw", target: "use", field: "perDay", value: 4, delta: -1 });
    expect(use.needs[0]?.change).toBeCloseTo(30 / 3 - 30 / 4, 9);
    expect(use.levels["first"]).toBeCloseTo(2.5, 9);
    // The chance is T / 10 before and after the step: 0.75, then 0.775 for the store and 1 for the draw.
    expect(tank.needs[0]?.chance?.before.event).toBeCloseTo(0.75, 9);
    expect(tank.needs[0]?.chance?.after.event).toBeCloseTo(0.775, 9);
    expect(tank.needs[0]?.chance?.change.event).toBeCloseTo(0.025, 9);
    expect(use.needs[0]?.chance?.after.event).toBeCloseTo(1, 9);
  });

  it("gives the change for each unit with a step of 2", () => {
    const result = enduranceSensitivity(single, out, { at: AT, step: 2 });
    const tank = byId(result.inputs, "store:tank");
    expect(tank.needs[0]?.change).toBeCloseTo(2 / 4, 9);
    expect(tank.needs[0]?.perUnit).toBeCloseTo(1 / 4, 9);
    const use = byId(result.inputs, "draw:use");
    expect(use.delta).toBe(-2);
    expect(use.needs[0]?.change).toBeCloseTo(30 / 2 - 30 / 4, 9);
    expect(use.needs[0]?.perUnit).toBeCloseTo((30 / 2 - 30 / 4) / 2, 9);
  });

  it("gives a change of 0 to an input that no draw uses, and ranks with a stable order", () => {
    const result = enduranceSensitivity(single, out, { at: AT });
    for (const id of ["store:spare", "draw:other"]) {
      const input = byId(result.inputs, id);
      expect(input.levels).toEqual({ first: 0 });
      for (const need of input.needs) expect(need.change).toBe(0);
    }
    // The draw "other" holds without end, so it has no record in the needs.
    expect(byId(result.inputs, "draw:other").needs.map((need) => need.need)).toEqual(["use"]);
    expect(result.inputs.map((input) => input.id)).toEqual(["draw:use", "store:tank", "draw:other", "store:spare"]);
  });

  it("gives the bands of the chance before and after the step", () => {
    const band = { low: [[0, 1], [8, 0]], high: [[0, 1], [12, 0]] } as const;
    const banded: CaseCuts = { ...out, cuts: out.cuts.map((cut) => ({ ...cut, band })) };
    const tank = byId(enduranceSensitivity(single, banded, { at: AT }).inputs, "store:tank").needs[0];
    // The shorter end: S(t) = 1 - t / 8. The longer end: S(t) = 1 - t / 12.
    expect(tank?.chance?.beforeBand?.shorter.lasts.event).toBeCloseTo(7.5 / 8, 9);
    expect(tank?.chance?.afterBand?.shorter.lasts.event).toBeCloseTo(7.75 / 8, 9);
    expect(tank?.chance?.afterBand?.longer.lasts.event).toBeCloseTo(7.75 / 12, 9);
    // With no band on the cut, the chance has no band.
    expect(byId(enduranceSensitivity(single, out, { at: AT }).inputs, "store:tank").needs[0]?.chance?.beforeBand).toBeUndefined();
  });

  it("has the top of a brute-force sweep on the sample household", () => {
    const storm = SAMPLE_ENDURANCE.cases?.find((item) => item.case === "storm") as CaseCuts;
    for (const stack of [undefined, SAMPLE_ENDURANCE_STACK]) {
      const options = stack === undefined ? { at: AT } : { at: AT, stack };
      const result = enduranceSensitivity(SAMPLE_ENDURANCE, storm, options);
      const sums = sweep(SAMPLE_ENDURANCE, storm, options, SENSITIVITY_STEP);
      expect(result.inputs.map((input) => input.id).sort()).toEqual([...sums.keys()].sort());
      for (const input of result.inputs) {
        for (const level of SAMPLE_ENDURANCE.levels) expect(input.levels[level], `${input.id} ${level}`).toBeCloseTo(sums.get(input.id)?.[level] ?? Number.NaN, 9);
      }
      expect(result.inputs[0]?.id).toBe(topOf(SAMPLE_ENDURANCE, sums));
      // A lower drink costs nothing, and it moves the days of the first level most.
      expect(result.inputs[0]?.id).toBe("draw:hydration.drink");
      // The bottles are past their due date, so one more unit gives nothing.
      expect(byId(result.inputs, "store:bottles").levels).toEqual({ life: 0, health: 0, comfort: 0 });
      // The take of 0.05 kg of fuel is not more than the step, so the step takes off half of it.
      expect(byId(result.inputs, "converter:cook-rice.takes.fuel.propane").delta).toBeCloseTo(-0.025, 12);
    }
  });

  it("gives the limit perDay and the count of devices of a converter with a limit", () => {
    const cooked: EnduranceLayer = {
      ...single,
      converters: [{ id: "cook", device: "stove", takes: [{ resource: "spare", amount: 1 }], gives: { need: "use", amount: 1 }, perDay: 1, devices: 2 }],
    };
    const result = enduranceSensitivity(cooked, out, { at: AT });
    expect(byId(result.inputs, "converter:cook.perDay")).toMatchObject({ value: 1, delta: 1 });
    expect(byId(result.inputs, "device:stove.devices")).toMatchObject({ kind: "converter", target: "stove", field: "devices", value: 2, delta: 1 });
    for (const input of result.inputs) expect(Number.isFinite(input.levels["first"])).toBe(true);
  });

  it("refuses a step that is not a finite number more than 0", () => {
    for (const step of [0, -1, Number.NaN, Infinity]) expect(() => enduranceSensitivity(single, out, { at: AT, step })).toThrow(RangeError);
  });
});
