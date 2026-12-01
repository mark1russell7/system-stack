import { STACK_SCHEMA, type CaseCuts, type Part, type Stack } from "@mark1russell7/system-stack";
import fc from "fast-check";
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

  it("never gives a larger chance when a case cuts one more part", () => {
    const ids = ["b", "c", "d"];
    fc.assert(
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
