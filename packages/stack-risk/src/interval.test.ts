import { SAMPLE_STACK, STACK_SCHEMA, type CaseCuts, type Need, type Part, type Stack } from "@mark1russell7/system-stack";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { caseChances, hasBounds, worksChance, worstCase, type CaseChance, type WorksChance } from "./chance.ts";
import { checkRisk } from "./check.ts";
import { RISK_SCHEMA, type Chance, type RiskLayer } from "./layer.ts";
import { SAMPLE_RISK } from "./sample.ts";

// The option `interval`: a calculation that passes its limit of steps gives bounds of the chance, not only `budget`.

const stack = (...parts: Part[]): Stack => ({ schema: STACK_SCHEMA, parts });
const risk = (fields: Partial<RiskLayer>): RiskLayer => ({ schema: RISK_SCHEMA, goals: [], ...fields });
const exact = (result: WorksChance): Extract<WorksChance, { kind: "exact" }> => {
  if (result.kind !== "exact") throw new Error("The calculation gave no value.");
  return result;
};
const bounds = (result: WorksChance): { low: number; high: number; assumed: readonly string[] } => {
  if (!hasBounds(result)) throw new Error("The calculation gave no bounds.");
  return result;
};
const EPSILON = 1e-12;

// A grid of two rows of three links, with a rung between the rows at each step: many paths share parts.
const ladder = stack(
  { id: "s", kind: "x" },
  { id: "a1", kind: "x", needs: ["s"] },
  { id: "b1", kind: "x", needs: ["s"] },
  { id: "r1", kind: "x" },
  { id: "a2", kind: "x", needs: [{ any: ["a1", { all: ["b1", "r1"] }] }] },
  { id: "b2", kind: "x", needs: [{ any: ["b1", { all: ["a1", "r1"] }] }] },
  { id: "r2", kind: "x" },
  { id: "a3", kind: "x", needs: [{ any: ["a2", { all: ["b2", "r2"] }] }] },
  { id: "b3", kind: "x", needs: [{ any: ["b2", { all: ["a2", "r2"] }] }] },
  { id: "t", kind: "function", needs: [{ any: ["a3", "b3"] }] },
);
const ladderChances: Chance[] = ["s", "a1", "b1", "r1", "a2", "b2", "r2", "a3", "b3"].map((part, at) => ({ part, works: 0.9 - at * 0.02, low: 0.8 - at * 0.02, high: 0.95 - at * 0.01 }));
const ladderLayer = risk({ chances: ladderChances });

describe("worksChance with the option interval", () => {
  it("gives bounds that hold the exact interval when the calculation passes its limit", () => {
    const full = exact(worksChance(ladderLayer, ladder, "t"));
    const cut = bounds(worksChance(ladderLayer, ladder, "t", { maxSteps: 3, interval: true }));
    expect(cut.low).toBeLessThanOrEqual(full.low + EPSILON);
    expect(cut.high).toBeGreaterThanOrEqual(full.high - EPSILON);
    expect(cut.low).toBeGreaterThanOrEqual(0);
    expect(cut.high).toBeLessThanOrEqual(1);
    expect(cut.assumed).toEqual(full.assumed);
  });

  it("gives an interval that is not wider with more steps, and the exact result with enough steps", () => {
    const full = exact(worksChance(ladderLayer, ladder, "t"));
    let last = { low: 0, high: 1 };
    let reached = false;
    for (const maxSteps of [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024]) {
      const result = worksChance(ladderLayer, ladder, "t", { maxSteps, interval: true });
      if (result.kind === "exact") {
        expect(result).toEqual(full);
        reached = true;
        break;
      }
      const now = bounds(result);
      expect(now.low).toBeGreaterThanOrEqual(last.low - EPSILON);
      expect(now.high).toBeLessThanOrEqual(last.high + EPSILON);
      last = now;
    }
    expect(reached).toBe(true);
  });

  it("keeps the result budget with no bounds without the option, and for a search of the paths that passes its limit", () => {
    expect(worksChance(ladderLayer, ladder, "t", { maxSteps: 3 })).toEqual({ kind: "budget" });
    expect(worksChance(SAMPLE_RISK, SAMPLE_STACK, "alert", { maxSteps: 1 })).toEqual({ kind: "budget" });
    expect(worksChance(ladderLayer, ladder, "t", { maxSets: 1, interval: true })).toEqual({ kind: "budget" });
  });

  it("gives the low bound 0 for a part with no record on each path, as the exact low end does", () => {
    const open = risk({ chances: ladderChances.filter((record) => record.part !== "s") });
    const cut = bounds(worksChance(open, ladder, "t", { maxSteps: 3, interval: true }));
    expect(cut.low).toBe(0);
    expect(cut.assumed).toEqual(["s"]);
  });
});

// Generated stacks, as in the tests of the chance: each need names a part of the stack, or a part that is not in it.
const IDS = ["p0", "p1", "p2", "p3", "p4", "p5"];
const needArbitrary: fc.Arbitrary<Need> = fc.letrec<{ need: Need }>((tie) => ({
  need: fc.oneof(
    { maxDepth: 2 },
    fc.constantFrom(...IDS, "not-a-part"),
    fc.record({ all: fc.array(tie("need"), { maxLength: 3 }) }),
    fc.record({ any: fc.array(tie("need"), { maxLength: 3 }) }),
  ),
})).need;
const stackArbitrary: fc.Arbitrary<Stack> = fc
  .array(fc.array(needArbitrary, { maxLength: 2 }), { minLength: IDS.length, maxLength: IDS.length })
  .map((needs) => stack(...IDS.map((id, index) => ({ id, kind: "x", needs: needs[index] ?? [] }))));
const recordArbitrary = fc.array(
  fc.option(fc.tuple(fc.constantFrom(0.25, 0.5, 0.9), fc.constantFrom(0, 0.05, 0.2)), { nil: undefined }),
  { minLength: IDS.length, maxLength: IDS.length },
);

describe("the bounds of generated stacks", () => {
  it("hold the exact interval at each limit of steps", async () => {
    await fc.assert(
      fc.property(stackArbitrary, fc.constantFrom(...IDS), recordArbitrary, fc.integer({ min: 1, max: 40 }), (generated, root, values, maxSteps) => {
        const chances: Chance[] = IDS.flatMap((part, at) => {
          const entry = values[at];
          if (entry === undefined) return [];
          const [works, spread] = entry;
          return [{ part, works, low: Math.max(0, works - spread), high: Math.min(1, works + spread) }];
        });
        const layer = risk({ chances });
        const full = worksChance(layer, generated, root);
        if (full.kind !== "exact") throw new Error("A small stack gave no result.");
        const cut = worksChance(layer, generated, root, { maxSteps, interval: true });
        if (cut.kind === "exact") {
          expect(cut).toEqual(full);
          return;
        }
        const ends = bounds(cut);
        expect(ends.low).toBeLessThanOrEqual(full.low + EPSILON);
        expect(ends.high).toBeGreaterThanOrEqual(full.high - EPSILON);
        expect(ends.assumed).toEqual(full.assumed);
      }),
      { seed: 20261201, numRuns: 300 },
    );
  });
});

describe("caseChances and the gate with the option interval", () => {
  const storm = (...cuts: [string, number, number][]): CaseCuts => ({
    case: "storm",
    title: "A storm",
    cuts: cuts.map(([part, low, high]) => ({ part, title: `No ${part}`, source: "definition", share: { low, high, source: "definition" } })),
  });

  it("mixes the bounds of the nested sets of a share, and the bounds hold the exact mixture", () => {
    const cases = [storm(["r1", 0.2, 0.6], ["a1", 0.1, 0.3])];
    const [full] = caseChances(ladderLayer, ladder, "t", cases);
    const [cut] = caseChances(ladderLayer, ladder, "t", cases, { maxSteps: 3, interval: true });
    if (full?.chance.kind !== "exact" || cut === undefined) throw new Error("no result");
    const ends = bounds(cut.chance);
    expect(ends.low).toBeLessThanOrEqual(full.chance.low + EPSILON);
    expect(ends.high).toBeGreaterThanOrEqual(full.chance.high - EPSILON);
    expect(cut.cut).toEqual(["r1", "a1"]);
  });

  it("gives budget with no bounds without the option", () => {
    const [cut] = caseChances(ladderLayer, ladder, "t", [storm(["r1", 0.2, 0.6])], { maxSteps: 3 });
    expect(cut?.chance).toEqual({ kind: "budget" });
  });

  it("counts the low bound in worstCase, after a result with no bounds", () => {
    const row = (name: string, chance: WorksChance): CaseChance => ({ case: name, title: name, cut: [], chance });
    const results = [row("exact", { kind: "exact", value: 0.5, low: 0.4, high: 0.6, importance: [], assumed: [] }), row("bounds", { kind: "budget", low: 0.3, high: 0.7, assumed: [] })];
    expect(worstCase(results)?.case).toBe("bounds");
    expect(worstCase([...results, row("none", { kind: "budget" })])?.case).toBe("none");
  });

  it("passes a goal under the low bound, gives chance-low for a goal over the high bound, and no-read for a goal in the interval", () => {
    const cut = bounds(worksChance(ladderLayer, ladder, "t", { maxSteps: 3, interval: true }));
    const gate = (chance: number, interval: boolean) =>
      checkRisk(risk({ chances: ladderChances, goals: [{ part: "t", survives: 0, chance }] }), ladder, { today: "2026-12-01", maxSteps: 3, interval }).map((fault) => fault.code);
    expect(gate(cut.low / 2, true)).toEqual([]);
    expect(gate(Math.min(1, cut.high + (1 - cut.high) / 2), true)).toEqual(["chance-low"]);
    expect(gate((cut.low + cut.high) / 2, true)).toEqual(["no-read"]);
    expect(gate(cut.low / 2, false)).toEqual(["no-read"]);
  });

  it("decides each hazard case with its bounds", () => {
    const cases = [storm(["r1", 0.2, 0.6])];
    const [cut] = caseChances(ladderLayer, ladder, "t", cases, { maxSteps: 3, interval: true });
    const ends = bounds(cut?.chance ?? { kind: "budget" });
    const gate = (hazard: number) =>
      checkRisk(risk({ chances: ladderChances, goals: [{ part: "t", survives: 0, hazard }] }), ladder, { today: "2026-12-01", maxSteps: 3, interval: true, cases }).map((fault) => fault.code);
    expect(gate(ends.low / 2)).toEqual([]);
    expect(gate(Math.min(1, ends.high + (1 - ends.high) / 2))).toEqual(["case-low"]);
    expect(gate((ends.low + ends.high) / 2)).toEqual(["no-read"]);
  });
});
