import { STACK_SCHEMA, type CaseCuts, type Part, type Stack } from "@mark1russell7/system-stack";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { caseChances, worksChance, worstCase, type CaseChance, type WorksChance } from "./chance.ts";
import { checkRisk, type RiskFault } from "./check.ts";
import { RISK_SCHEMA, type RiskLayer } from "./layer.ts";

// The chance of a part in each hazard case, and the gate of the goals in each case.

const stack = (...parts: Part[]): Stack => ({ schema: STACK_SCHEMA, parts });
const risk = (fields: Partial<RiskLayer>): RiskLayer => ({ schema: RISK_SCHEMA, goals: [], ...fields });
const today = "2026-11-30";

// The part `a` needs one of `b` and `c`, and the part `d`.
const small = stack({ id: "b", kind: "x" }, { id: "c", kind: "x" }, { id: "d", kind: "x" }, { id: "a", kind: "function", needs: [{ any: ["b", "c"] }, "d"] });
const chances = ["b", "c", "d"].map((part) => ({ part, works: 0.9 }));
const layer = risk({ chances });
const storm = (...cut: string[]): CaseCuts => ({ case: `storm.${cut.join("-")}`, title: "A storm", cuts: cut.map((part) => ({ part, title: `No ${part}`, source: "definition" })) });
const value = (chance: WorksChance): number => (chance.kind === "exact" ? chance.value : Number.NaN);
const codes = (faults: readonly RiskFault[]): string[] => faults.map((fault) => fault.code);

describe("caseChances", () => {
  it("sets each cut part down and keeps the chance of each other part", () => {
    const [one, two] = caseChances(layer, small, "a", [storm("b"), storm("d")]);
    expect(one?.cut).toEqual(["b"]);
    expect(value(one?.chance ?? { kind: "budget" })).toBeCloseTo(0.81, 12);
    expect(two?.chance).toEqual({ kind: "exact", value: 0, low: 0, high: 0, importance: [], assumed: [] });
  });

  it("gives the chance with no case for a case that cuts no part of the stack", () => {
    const [result] = caseChances(layer, small, "a", [storm("elsewhere")]);
    expect(result?.cut).toEqual([]);
    expect(result?.chance).toEqual(worksChance(layer, small, "a"));
  });

  it("names each cut part one time, and adds the parts of the option down", () => {
    const twice: CaseCuts = { case: "two", title: "Two cuts of one part", cuts: [storm("b").cuts[0]!, storm("b").cuts[0]!] };
    const [result] = caseChances(layer, small, "a", [twice], { down: ["c"] });
    expect(result?.cut).toEqual(["b"]);
    expect(value(result?.chance ?? { kind: "budget" })).toBe(0);
  });

  const shared = (name: string, ...cuts: [string, number, number][]): CaseCuts => ({
    case: name,
    title: name,
    cuts: cuts.map(([part, low, high]) => ({ part, title: `No ${part}`, source: "definition", share: { low, high, source: "definition" } })),
  });

  it("keeps the full cut as the low end, and mixes the low end of a share into the high end", () => {
    const [result] = caseChances(layer, small, "a", [shared("half", ["d", 0.2, 1])]);
    if (result?.chance.kind !== "exact") throw new Error("no exact chance");
    expect(result.chance.low).toBe(0);
    expect(result.chance.value).toBe(0);
    expect(result.chance.high).toBeCloseTo(0.8 * 0.891, 12);
  });

  it("mixes the nested sets of comonotone shares", () => {
    const [result] = caseChances(layer, small, "a", [shared("two", ["b", 0.3, 0.3], ["c", 0.6, 0.6])]);
    // u < 0.3 cuts b and c (0), u < 0.6 cuts c (0.9 * 0.9), and each other u cuts nothing (0.99 * 0.9).
    expect(value(result?.chance ?? { kind: "budget" })).toBeCloseTo(0.3 * 0.81 + 0.4 * 0.891, 12);
  });

  it("refuses a share with a fault", () => {
    expect(() => caseChances(layer, small, "a", [shared("bad", ["d", 0.5, 1.5])])).toThrow(RangeError);
  });

  it("never gives a larger chance when a case cuts one more part", async () => {
    const ids = ["b", "c", "d"];
    await fc.assert(
      fc.property(fc.subarray(ids), fc.constantFrom(...ids), fc.array(fc.double({ min: 0, max: 1, noNaN: true }), { minLength: 3, maxLength: 3 }), (cut, more, works) => {
        const records = risk({ chances: ids.map((part, at) => ({ part, works: works[at] ?? 1 })) });
        const [fewer, larger] = caseChances(records, small, "a", [storm(...cut), storm(...cut, more)]);
        expect(value(larger?.chance ?? { kind: "budget" })).toBeLessThanOrEqual(value(fewer?.chance ?? { kind: "budget" }) + 1e-12);
      }),
      { seed: 20261130, numRuns: 200 },
    );
  });
});

describe("worstCase", () => {
  const result = (name: string, chance: WorksChance): CaseChance => ({ case: name, title: name, cut: [], chance });
  const exact = (low: number): WorksChance => ({ kind: "exact", value: low, low, high: low, importance: [], assumed: [] });

  it("gives the case with the smallest low end, and the first of two equal cases", () => {
    expect(worstCase([result("p", exact(0.9)), result("q", exact(0.5)), result("r", exact(0.5))])?.case).toBe("q");
  });

  it("puts a result with no value first", () => {
    expect(worstCase([result("p", exact(0)), result("q", { kind: "budget" })])?.case).toBe("q");
  });

  it("gives undefined for no case", () => {
    expect(worstCase([])).toBeUndefined();
  });
});

describe("checkRisk with hazard cases", () => {
  const goal = { part: "a", survives: 0, hazard: 0.8 };

  it("passes when the chance in each case holds the goal", () => {
    expect(checkRisk(risk({ goals: [goal], chances }), small, { today, cases: [storm("b"), storm("c")] })).toEqual([]);
  });

  it("gives case-low with the cut parts for each case under the goal", () => {
    const faults = checkRisk(risk({ goals: [goal], chances }), small, { today, cases: [storm("b"), storm("d")] });
    expect(faults).toEqual([{ level: "error", code: "case-low", at: "a", message: 'In the case "storm.d", the chance that "a" works is 0. The goal in each hazard case is 0.8.', parts: ["d"] }]);
  });

  it("gives case-none when the gate gets no case", () => {
    expect(codes(checkRisk(risk({ goals: [goal], chances }), small, { today }))).toEqual(["case-none"]);
    expect(codes(checkRisk(risk({ goals: [goal], chances }), small, { today, cases: [] }))).toEqual(["case-none"]);
  });

  it("gives goal-hazard for a chance that is not from 0 to 1", () => {
    expect(codes(checkRisk(risk({ goals: [{ ...goal, hazard: 1.5 }], chances }), small, { today, cases: [storm("b")] }))).toEqual(["goal-hazard"]);
  });

  it("gives chance-none one time for a goal with a chance and a hazard chance", () => {
    const faults = checkRisk(risk({ goals: [{ ...goal, chance: 0.5 }], chances: chances.slice(0, 2) }), small, { today, cases: [storm("b"), storm("c")] });
    expect(codes(faults)).toEqual(["chance-none"]);
    expect(faults[0]?.parts).toEqual(["d"]);
  });

  it("gives chance-none in the cases for a goal with only a hazard chance", () => {
    const faults = checkRisk(risk({ goals: [goal], chances: chances.slice(0, 2) }), small, { today, cases: [storm("b")] });
    expect(faults[0]?.message).toBe('The goal of "a" has a chance in each hazard case, and these parts of its paths have no chance record of the part or of its kind: ["d"].');
  });

  it("gives no case fault for a goal with no hazard chance", () => {
    expect(checkRisk(risk({ goals: [{ part: "a", survives: 0 }], chances }), small, { today, cases: [storm("d")] })).toEqual([]);
  });
});
