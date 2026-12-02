import { greenwoodRead, kaplanMeier, survivalAt, survivalDifference, Z95 } from "@mark1russell7/rigor-statistics";
import { STACK_SCHEMA, type DurationCounts, type Stack } from "@mark1russell7/system-stack";
import { describe, expect, it } from "vitest";
import { enduranceOf } from "./endurance.ts";
import { ENDURANCE_SCHEMA, type CaseCuts, type Converter, type EnduranceLayer, type Survival } from "./layer.ts";
import { SAMPLE_ENDURANCE, SAMPLE_ENDURANCE_STACK } from "./sample.ts";
import { enduranceSensitivity, SENSITIVITY_STEP, type SensitivityChance, type SensitivityInput } from "./sensitivity.ts";
import { stopCuts } from "./shortfall.ts";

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

/** The weights of the points of a curve in the linear read of the core at `days`, times `sign`. It is the read of 0.8.29. */
function weights(curve: Survival, days: number, sign: number): [day: number, weight: number][] {
  for (let index = 1; index < curve.length; index += 1) {
    const [t0] = curve[index - 1] ?? [0, 1];
    const [t1] = curve[index] ?? [0, 0];
    if (days < t1) {
      const weight = (days - t0) / (t1 - t0);
      return [[t0, sign * (1 - weight)], [t1, sign * weight]];
    }
    if (days === t1) return [[t1, sign]];
  }
  return [];
}

describe("the interval of the change of the chance (M2-sensitivity-interval)", () => {
  // A made-up sample of 6 cuts: events at 1, 2, 2 and 4 days, censored at 3 and 5 days.
  // The Kaplan-Meier chance is 5/6 from 1 day, 1/2 from 2 days and 1/4 from 4 days. The Greenwood sum is 1/30, 1/6 and 2/3.
  // The curve of the core reads the estimate at its points. After the last observed day (5), it falls to 0 at 10 days.
  const curve: Survival = [[0, 1], [1, 5 / 6], [1.5, 5 / 6], [2, 1 / 2], [3, 1 / 2], [4, 1 / 4], [5, 1 / 4], [10, 0]];
  const counts: DurationCounts = { steps: [[1, 6, 1], [2, 5, 2], [4, 2, 1]], last: 5 };
  const counted: CaseCuts = { ...out, cuts: [{ part: "main", title: "No supply", duration: curve, counts, source: "test" }] };
  // One store and one draw of 1 unit a day: the days are the amount of the store.
  const small = (amount: number): EnduranceLayer => ({ ...single, stores: [{ id: "tank", resource: "stock", amount }], draws: [{ need: "use", level: "first", perDay: 1, supply: "main" }] });
  const tankChance = (layer: EnduranceLayer, caseCuts: CaseCuts, step: number, horizon?: number): SensitivityChance | undefined =>
    byId(enduranceSensitivity(layer, caseCuts, { at: AT, step, ...(horizon === undefined ? {} : { horizon }) }).inputs, "store:tank").needs[0]?.chance;

  it("gives the hand-computed interval of the change from day 1.5 to day 4", () => {
    // S(1.5) - S(4) = 5/6 - 1/4 = 7/12. Var = (7/12)^2 * 1/30 + (1/4)^2 * (2/3 - 1/30) = 11/216.
    const chance = tankChance(small(1.5), counted, 2.5);
    expect(chance?.change.event).toBeCloseTo(7 / 12, 12);
    expect(chance?.change.independent).toBeCloseTo(7 / 12, 12);
    expect(chance?.interval?.se).toBeCloseTo(Math.sqrt(11 / 216), 12);
    expect(chance?.interval?.se).toBeCloseTo(0.2256677, 7);
    expect(chance?.interval?.low).toBeCloseTo(7 / 12 - Z95 * Math.sqrt(11 / 216), 12);
    // The high end is clamped to 1.
    expect(chance?.interval?.high).toBe(1);
  });

  it("gives the weights of two points to a read between them", () => {
    // From day 2.5 to day 4.5: each read is halfway between two points with one chance, so the change is S(2) - S(4) = 1/4.
    // Var = (1/4)^2 * 1/6 + (1/4)^2 * (2/3 - 1/6) = 1/24.
    const chance = tankChance(small(2.5), counted, 2);
    expect(chance?.change.event).toBeCloseTo(1 / 4, 12);
    expect(chance?.interval?.se).toBeCloseTo(Math.sqrt(1 / 24), 12);
    // The Wald low end 1/4 - 1.96 * sqrt(1/24) is below 0. A later read cannot raise the chance, so the low end is 0.
    expect(1 / 4 - Z95 * Math.sqrt(1 / 24)).toBeLessThan(0);
    expect(chance?.interval?.low).toBe(0);
    expect(chance?.interval?.high).toBeCloseTo(1 / 4 + Z95 * Math.sqrt(1 / 24), 12);
  });

  it("gives no term to a read at or after the horizon", () => {
    // With a horizon of 3 days, the draw lasts after the step for certain. The change is S(1.5) = 5/6, and Var = (5/6)^2 * 1/30 = 5/216.
    const chance = tankChance(small(1.5), counted, 2.5, 3);
    expect(chance?.change.event).toBeCloseTo(5 / 6, 12);
    expect(chance?.interval?.se).toBeCloseTo(Math.sqrt(5 / 216), 12);
    expect(chance?.interval?.low).toBeCloseTo(5 / 6 - Z95 * Math.sqrt(5 / 216), 12);
    expect(chance?.interval?.high).toBe(1);
  });

  it("gives the same interval from the sums of the curve as from its counts (to 12 digits)", () => {
    // The Greenwood sum at each point of the curve. The point at 10 days has the chance 0, so its sum has no effect.
    const sums = [0, 1 / 30, 1 / 30, 1 / 6, 1 / 6, 2 / 3, 2 / 3, 2 / 3];
    const summed: CaseCuts = { ...out, cuts: [{ part: "main", title: "No supply", duration: curve, sums, source: "test" }] };
    const both: CaseCuts = { ...out, cuts: [{ part: "main", title: "No supply", duration: curve, counts, sums, source: "test" }] };
    const runs: [amount: number, step: number, horizon?: number][] = [[1.5, 2.5], [2.5, 2], [1.5, 2.5, 3], [0.5, 4], [3, 1], [4.5, 3], [0.25, 0.5], [6, 2]];
    for (const [amount, step, horizon] of runs) {
      const fromCounts = tankChance(small(amount), counted, step, horizon)?.interval;
      expect(fromCounts, `${String(amount)} + ${String(step)}`).toBeDefined();
      for (const caseCuts of [summed, both]) {
        const read = tankChance(small(amount), caseCuts, step, horizon)?.interval;
        expect(read?.se).toBeCloseTo(fromCounts?.se ?? Number.NaN, 12);
        expect(read?.low).toBeCloseTo(fromCounts?.low ?? Number.NaN, 12);
        expect(read?.high).toBeCloseTo(fromCounts?.high ?? Number.NaN, 12);
      }
    }
    // The hand-computed interval of the change from day 1.5 to day 4, from the sums alone.
    expect(tankChance(small(1.5), summed, 2.5)?.interval?.se).toBeCloseTo(Math.sqrt(11 / 216), 12);
  });

  it("gives the interval of the polarization of 0.8.29 on a larger made-up sample, from the counts and from the sums", () => {
    // A made-up sample of 40 times: each fifth time is censored. The last time is censored, so the curve has an open tail.
    const sample = Array.from({ length: 40 }, (_, index) => ({ time: 1 + ((index * 7) % 23) / 2, censored: index % 5 === 0 || index === 39 }));
    const estimate = kaplanMeier([...sample, { time: 13, censored: true }]);
    const days = [0.5, 1, 1.5, 2, 3, 4, 5, 6, 7, 8, 10, 12];
    const points: [number, number][] = [[0, 1], ...days.map((day): [number, number] => [day, survivalAt(estimate, day) ?? 0])];
    points.push([estimate.last, survivalAt(estimate, estimate.last) ?? 0], [2 * estimate.last, 0]);
    const total = greenwoodRead(estimate, estimate.last)?.sum ?? 0;
    const sums = points.map(([day]) => (day > estimate.last ? total : (greenwoodRead(estimate, day)?.sum ?? total)));
    const table: DurationCounts = { steps: estimate.steps.map((step) => [step.time, step.atRisk, step.events] as const), last: estimate.last };
    const cutOf = (extra: Pick<CaseCuts["cuts"][number], "counts" | "sums">): CaseCuts => ({ ...out, cuts: [{ part: "main", title: "No supply", duration: points, ...extra, source: "test" }] });
    // The method of 0.8.29: the covariance of two chances from the variance of each difference, `Cov(a, b) = (Var S(a) + Var S(b) - Var(S(a) - S(b))) / 2`.
    const square = (from: number, to: number): number => (survivalDifference(estimate, from, to)?.se ?? Number.NaN) ** 2;
    const polarization = (before: number, after: number): number => {
      const terms = [...weights(points, before, 1), ...weights(points, after, -1)].filter(([day]) => day > 0 && day <= estimate.last);
      let variance = 0;
      for (const [a, wa] of terms) for (const [b, wb] of terms) variance += wa * wb * ((square(0, a) + square(0, b) - square(a, b)) / 2);
      return Math.sqrt(Math.max(0, variance));
    };
    let compared = 0;
    for (const amount of [0.25, 0.75, 1.5, 2.5, 4.5, 7.5, 11]) {
      for (const step of [0.5, 1.25, 3]) {
        const expected = polarization(amount, amount + step);
        for (const extra of [{ counts: table }, { sums }]) {
          const read = tankChance(small(amount), cutOf(extra), step)?.interval;
          expect(read?.se, `${String(amount)} + ${String(step)}`).toBeCloseTo(expected, 12);
          compared += 1;
        }
      }
    }
    expect(compared).toBe(42);
  });

  it("has no interval for a cut with no counts, with counts that have a fault, or for a stop of two cuts with a cut that has no reads", () => {
    expect(tankChance(small(1.5), { ...counted, cuts: counted.cuts.map(({ counts: _, ...cut }) => cut) }, 2.5)?.interval).toBeUndefined();
    expect(byId(enduranceSensitivity(single, out, { at: AT }).inputs, "store:tank").needs[0]?.chance?.interval).toBeUndefined();
    const wrong: CaseCuts = { ...counted, cuts: counted.cuts.map((cut) => ({ ...cut, counts: { steps: [[1, 6, 1]], last: 5 } })) };
    expect(tankChance(small(1.5), wrong, 2.5)).toBeDefined();
    expect(tankChance(small(1.5), wrong, 2.5)?.interval).toBeUndefined();
    // Sums with a fault give no interval. With good counts on the same cut, the counts give it.
    const short = [0, 1 / 30];
    expect(tankChance(small(1.5), { ...counted, cuts: counted.cuts.map(({ counts: _, ...cut }) => ({ ...cut, sums: short })) }, 2.5)?.interval).toBeUndefined();
    expect(tankChance(small(1.5), { ...counted, cuts: counted.cuts.map((cut) => ({ ...cut, sums: short })) }, 2.5)?.interval?.se).toBeCloseTo(Math.sqrt(11 / 216), 12);
    // The main needs the feed, and the case cuts both. Each cut stops the supply alone, so the stop uses two cuts.
    // The cut of the feed has no sums and no counts, so the bootstrap of two cuts has no reads of it.
    const stack: Stack = { schema: STACK_SCHEMA, parts: [{ id: "main", kind: "water", needs: ["feed"] }, { id: "feed", kind: "power" }] };
    const two: CaseCuts = { ...counted, cuts: [...counted.cuts, { part: "feed", title: "No feed", duration: EVEN, source: "test" }] };
    const draw = small(1.5).draws[0]!;
    expect(stopCuts(counted, draw)).toEqual([0]);
    expect(stopCuts(two, draw, { stack })).toEqual([0, 1]);
    // Without the stack, the cut of the feed does not count, so the stop uses one cut.
    expect(stopCuts(two, draw)).toEqual([0]);
    const read = byId(enduranceSensitivity(small(1.5), two, { at: AT, step: 2.5, stack }).inputs, "store:tank").needs[0]?.chance;
    expect(read).toBeDefined();
    expect(read?.interval).toBeUndefined();
  });
});
