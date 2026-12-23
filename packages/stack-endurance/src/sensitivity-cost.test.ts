import { describe, expect, it, vi } from "vitest";
import { ENDURANCE_SCHEMA, type CaseCuts, type Cut, type EnduranceLayer } from "./layer.ts";
import { enduranceSensitivity } from "./sensitivity.ts";

// The probe of the cost of the bootstrap of a stop of two cuts. It counts the reads of a survival curve.
// A count is the same on each machine. A time is not, thus a time limit comes from CI runs only.
const count = vi.hoisted(() => ({ reads: 0 }));
vi.mock("@mark1russell7/system-stack", async (importOriginal) => {
  const real = await importOriginal<typeof import("@mark1russell7/system-stack")>();
  return {
    ...real,
    survivalAt: (...args: Parameters<typeof real.survivalAt>) => {
      count.reads += 1;
      return real.survivalAt(...args);
    },
  };
});

// Each name and each value is an example.
const layer: EnduranceLayer = {
  schema: ENDURANCE_SCHEMA,
  levels: ["first"],
  resources: [{ code: "stock", unit: "u" }],
  stores: [{ id: "tank", resource: "stock", amount: 3 }],
  draws: [{ need: "use", level: "first", perDay: 1, supply: "main" }],
  direct: [{ resource: "stock", need: "use", amount: 1 }],
};
const cutOf = (chances: readonly [number, number, number], sums: readonly number[]): Cut => ({
  part: "main",
  title: "No supply",
  duration: [[0, 1], [2, chances[0]], [4, chances[1]], [6, chances[2]], [8, 0]],
  sums,
  source: "a test input",
});
const out: CaseCuts = {
  case: "out",
  title: "No supply from the main",
  cuts: [cutOf([0.8, 0.5, 0.2], [0, 0.0025, 0.01, 0.04, 0.04]), cutOf([0.6, 0.3, 0.1], [0, 0.0067, 0.0233, 0.09, 0.09])],
};

describe("the cost of the interval of a stop of two cuts", () => {
  it("reads each drawn curve only at the times before and after the step", () => {
    const readsOf = (runs: number): number => {
      count.reads = 0;
      enduranceSensitivity(layer, out, { at: "2026-12-01", step: 2, runs });
      return count.reads;
    };
    // The step of the store and the step of the draw each have one bootstrap. A run reads two cuts at two times for the event chance,
    // the independent chance and the sum. The second bootstrap of the sum reads them again. Thus one run has 2 * 2 * 2 * 4 reads.
    // A run that makes the curves of the stop has more than 1000 reads.
    const perRun = (readsOf(200) - readsOf(100)) / 100;
    expect(perRun).toBeGreaterThan(0);
    expect(perRun).toBeLessThanOrEqual(2 * 2 * 2 * 4);
  });
});
