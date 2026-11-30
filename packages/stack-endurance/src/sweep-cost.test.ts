import { describe, expect, it, vi } from "vitest";
import { bestEndurance } from "./best.ts";
import { enduranceOf } from "./endurance.ts";
import { type CaseCuts, ENDURANCE_SCHEMA, type EnduranceLayer } from "./layer.ts";

// The probe of the cost of a query with a season (M2-sweep-speed). It counts the linear programs that one query solves.
// A count is the same on each machine. A time is not, thus a time limit comes from CI runs only.
// The mode sets the warm start of each solve (M2-linear-warm-start). "as-is" keeps the option of the caller.
type Mode = "as-is" | "warm" | "cold";
const count = vi.hoisted(() => ({ programs: 0, pivots: 0, mode: "as-is" as Mode }));
vi.mock("@mark1russell7/linear", async (importOriginal) => {
  const real = await importOriginal<typeof import("@mark1russell7/linear")>();
  return {
    ...real,
    solveLexicographic: (...args: Parameters<typeof real.solveLexicographic>) => {
      const [constraints, objectives, options] = args;
      const mode = count.mode;
      const result = real.solveLexicographic(constraints, objectives, mode === "as-is" ? options : { ...options, warm: mode === "warm" });
      count.programs += result.stages.length;
      for (const stage of result.stages) count.pivots += stage.pivots ?? 0;
      return result;
    },
  };
});

// A made-up solar site with a battery that gets a charge from the panel. Each value is an example.
// The battery is empty on June 1. The draw holds to a stop in November with a capacity of 6000 Wh, and in October with 2000 Wh.
const SHARES = [0.2, 0.4, 0.6, 0.8, 1, 1, 1, 1, 0.8, 0.6, 0.4, 0.2];
const charging = (capacity: number): EnduranceLayer => ({
  schema: ENDURANCE_SCHEMA,
  levels: ["life"],
  resources: [{ code: "battery", unit: "Wh" }],
  stores: [{ id: "bank", resource: "battery", amount: 0, capacity }],
  draws: [{ need: "power", level: "life", perDay: 1000, supply: "grid" }],
  direct: [{ resource: "battery", need: "power", amount: 1 }],
  converters: [{ id: "panel", device: "array", takes: [], gives: { resource: "battery", amount: 1 }, perDay: 1500, monthly: SHARES }],
  cases: [{ case: "out", title: "Grid out", cuts: [{ part: "grid", title: "Grid out", duration: [[0, 1], [400, 0]], source: "a test input" }] }],
});
const out = (layer: EnduranceLayer): CaseCuts => layer.cases?.[0] as CaseCuts;
// Each stop comes before day 200, thus the counts are the same as with a horizon of one year.
const options = { at: "2027-06-01", horizon: 200 };

const programsOf = (run: () => void): number => {
  count.programs = 0;
  run();
  return count.programs;
};

describe("the count of the linear programs of a query with a season (M2-sweep-speed)", () => {
  // The first stop solves one program for each segment to the segment of the stop, and the later objectives of that segment.
  // The last program solves one stage for each of its objectives. The bound of a query is that sum, and no program more.
  it("solves the programs of the segments to the stop, and no more, in the sweep of enduranceOf", () => {
    // 6000 Wh: six segments to November, two later objectives, five objectives of the last program.
    const full = charging(6000);
    expect(programsOf(() => enduranceOf(full, out(full), options))).toBeLessThanOrEqual(6 + 2 + 5);
    // 2000 Wh: five segments to October.
    const small = charging(2000);
    expect(programsOf(() => enduranceOf(small, out(small), options))).toBeLessThanOrEqual(5 + 2 + 5);
  });

  it("solves the programs of the segments to the stop, and no more, in bestEndurance", () => {
    // Six segments, one later objective, and four objectives of the last program.
    const full = charging(6000);
    expect(programsOf(() => bestEndurance(full, out(full), options))).toBeLessThanOrEqual(6 + 1 + 4);
  });
});

/** This function gives the results of the queries of the probe in one mode, and the sum of their pivots. */
const queriesIn = (mode: Mode): { results: unknown[]; pivots: number } => {
  count.mode = mode;
  count.pivots = 0;
  try {
    const full = charging(6000);
    const small = charging(2000);
    const results = [enduranceOf(full, out(full), options), enduranceOf(small, out(small), options), bestEndurance(full, out(full), options)];
    return { results, pivots: count.pivots };
  } finally {
    count.mode = "as-is";
  }
};

describe("the warm start of the linear programs of a query with a season (M2-linear-warm-start)", () => {
  // The gate: the warm start must lower the work count, with the same results.
  // The layer has one draw and one store. Thus we do not expect a tie in a last objective, and the test compares the full results.
  it("gives the same results as the cold solve, with fewer pivots", () => {
    const cold = queriesIn("cold");
    const warm = queriesIn("warm");
    expect(warm.results).toEqual(cold.results);
    expect(cold.pivots).toBeGreaterThan(0);
    expect(warm.pivots).toBeLessThan(cold.pivots);
  });
});
