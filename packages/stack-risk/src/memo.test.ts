import { STACK_SCHEMA, type CaseCuts, type Part, type Stack } from "@mark1russell7/system-stack";
import * as fc from "fast-check";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RiskLayer } from "./layer.ts";

// The spy counts the calculations of the chance. It calls the real function, so each result stays the same.
const calls = vi.hoisted(() => ({ count: 0 }));
vi.mock("@mark1russell7/collections/graph", async (importActual) => {
  const actual = await importActual<typeof import("@mark1russell7/collections/graph")>();
  return {
    ...actual,
    pathSetReliability: (...args: Parameters<typeof actual.pathSetReliability>) => {
      calls.count += 1;
      return actual.pathSetReliability(...args);
    },
  };
});

const { caseChances, chanceMemo, worksChance } = await import("./chance.ts");
const { checkRisk } = await import("./check.ts");
const { RISK_SCHEMA } = await import("./layer.ts");

const stack = (...parts: Part[]): Stack => ({ schema: STACK_SCHEMA, parts });
// The part a needs b or c, and d. The parts e, f and g are in no path of a.
const home = stack(
  { id: "b", kind: "x" },
  { id: "c", kind: "x" },
  { id: "d", kind: "x" },
  { id: "e", kind: "x" },
  { id: "f", kind: "x" },
  { id: "g", kind: "x" },
  { id: "a", kind: "function", needs: [{ any: ["b", "c"] }, "d"] },
);
const layer: RiskLayer = { schema: RISK_SCHEMA, goals: [], chances: ["b", "c", "d", "e", "f", "g"].map((part, at) => ({ part, works: 0.9 - at / 100, low: 0.8, high: 0.95 })) };
const storm = (...cut: string[]): CaseCuts => ({ case: `storm.${cut.join("-")}`, title: "A storm", cuts: cut.map((part) => ({ part, title: `No ${part}`, source: "definition" })) });

beforeEach(() => {
  calls.count = 0;
});

describe("chanceMemo", () => {
  it("calculates one time for the cases that cut no part of the paths", () => {
    const results = caseChances(layer, home, "a", [storm("e"), storm("f"), storm("g"), storm("e", "f")]);
    // One worksChance makes three calculations: the value, the low end and the high end.
    expect(calls.count).toBe(3);
    const none = worksChance(layer, home, "a");
    for (const result of results) expect(result.chance).toEqual(none);
  });

  it("calculates again for a case that changes the path sets", () => {
    caseChances(layer, home, "a", [storm("e"), storm("b"), storm("f"), storm("b", "g")]);
    expect(calls.count).toBe(6);
  });

  it("shares one memo between the goals and the cases of checkRisk", () => {
    const goals: RiskLayer = { ...layer, goals: [{ part: "a", survives: 0, chance: 0.5, hazard: 0.1 }] };
    checkRisk(goals, home, { today: "2026-12-02", cases: [storm("e"), storm("f")] });
    expect(calls.count).toBe(3);
  });

  it("gives the result of the call with no memo, to the last digit", async () => {
    const parts = ["b", "c", "d", "e", "f", "g"];
    const cases = fc.array(fc.subarray(parts, { minLength: 1 }).map((cut) => storm(...cut)), { minLength: 1, maxLength: 6 });
    await fc.assert(
      fc.property(cases, fc.boolean(), (list, interval) => {
        const memo = chanceMemo(layer, home);
        for (const item of list) {
          const down = item.cuts.map((cut) => cut.part);
          expect(worksChance(layer, home, "a", { down, interval, memo })).toEqual(worksChance(layer, home, "a", { down, interval }));
        }
        const plain = list.map((item) => worksChance(layer, home, "a", { down: item.cuts.map((cut) => cut.part), interval }));
        expect(caseChances(layer, home, "a", list, { interval }).map((result) => result.chance)).toEqual(plain);
      }),
      { seed: 20261202, numRuns: 50 },
    );
  });

  it("keeps a limit of time of Infinity apart from no limit", () => {
    const timed: RiskLayer = { ...layer, chances: (layer.chances ?? []).map((record) => ({ ...record, wait: 10, delay: [{ within: 5, chance: 0.5 }, { within: 20, chance: 0.9 }] })) };
    const memo = chanceMemo(timed, home);
    const plain = worksChance(timed, home, "a", { memo });
    expect(worksChance(timed, home, "a", { memo, within: Number.POSITIVE_INFINITY })).toEqual(worksChance(timed, home, "a", { within: Number.POSITIVE_INFINITY }));
    expect(memo.results.size).toBe(2);
    expect(worksChance(timed, home, "a", { memo })).toBe(plain);
  });

  it("refuses a memo of a different layer or stack", () => {
    const memo = chanceMemo(layer, home);
    expect(() => worksChance({ ...layer }, home, "a", { memo })).toThrow(RangeError);
    expect(() => worksChance(layer, stack(...home.parts), "a", { memo })).toThrow(RangeError);
  });
});
