import type { CutBound, Stack } from "@mark1russell7/system-stack";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { enduranceOf } from "./endurance.ts";
import { ENDURANCE_SCHEMA, type CaseCuts, type EnduranceLayer, type Survival } from "./layer.ts";
import { SAMPLE_ENDURANCE, SAMPLE_ENDURANCE_STACK } from "./sample.ts";
import { curveFault } from "./check.ts";
import { caseShortfall, eventStop, INDEPENDENT_TOLERANCE, independentStop, longestStop, minimalStops, stopCurves, stopRebuild, survivalAt, upperStop, survivalQuantile, tailDays, yearChance, yearRate, yearShortfall } from "./shortfall.ts";

const AT = "2026-12-01";
const ROAD: Survival = [[0, 1], [1, 0.6], [3, 0.2], [10, 0]];
const storm = SAMPLE_ENDURANCE.cases?.find((item) => item.case === "storm") as CaseCuts;
const GRID: Survival = storm.cuts.find((cut) => cut.part === "grid")?.duration ?? [];
const MAIN: Survival = storm.cuts.find((cut) => cut.part === "water-main")?.duration ?? [];
const DRINK = SAMPLE_ENDURANCE.draws.find((item) => item.need === "hydration.drink") as (typeof SAMPLE_ENDURANCE.draws)[number];
const TIMES = [0, 0.25, 0.5, 0.8, 1, 1.7, 2, 3, 4.5, 6.9, 7, 8, 12, 29, 31];
const MAIN_NEEDS_GRID: Stack = { ...SAMPLE_ENDURANCE_STACK, parts: SAMPLE_ENDURANCE_STACK.parts.map((part) => (part.id === "water-main" ? { ...part, needs: ["grid"] } : part)) };

describe("the survival curve", () => {
  it("is linear between its points, 1 before the start and 0 after the end", () => {
    expect(survivalAt(ROAD, -1)).toBe(1);
    expect(survivalAt(ROAD, 0.5)).toBeCloseTo(0.8, 12);
    expect(survivalAt(ROAD, 2)).toBeCloseTo(0.4, 12);
    expect(survivalAt(ROAD, 10)).toBe(0);
    expect(survivalAt(ROAD, 11)).toBe(0);
  });

  it("gives the exact chance at each point, and never a rounding below the lower point", () => {
    // Before 0.3.2, the line gave -1.1e-16 at the third point, and upperStop of this curve threw.
    const curve: Survival = [[0, 1], [0.023448894038205687, 0.9999999999999987], [0.062489255095649725, 0], [1.3218730114693862, 0]];
    for (const [days, chance] of curve) expect(survivalAt(curve, days)).toBe(chance);
    for (const days of [0.01, 0.03, 0.05, 0.0624892550956497, 0.5]) expect(survivalAt(curve, days)).toBeGreaterThanOrEqual(0);
    expect(survivalAt(upperStop([curve], [[0]]), 0.062489255095649725)).toBe(0);
  });

  it("gives the mean duration as the tail from 0, and the tail after a time", () => {
    // The area: 0.8 + 0.8 + 0.7 = 2.3 days.
    expect(tailDays(ROAD, 0)).toBeCloseTo(2.3, 12);
    expect(tailDays(ROAD, 3)).toBeCloseTo(0.7, 12);
    expect(tailDays(ROAD, 10)).toBe(0);
  });

  it("stops the tail at a horizon", () => {
    // From 0 to 2: 0.8 + 0.5 = 1.3 days. From 1 to 5: 0.8 + the area from 3 to 5 (0.2 to 0.143) = 1.143 days.
    expect(tailDays(ROAD, 0, 2)).toBeCloseTo(1.3, 12);
    expect(tailDays(ROAD, 1, 5)).toBeCloseTo(0.8 + ((0.2 + 0.2 * (5 / 7)) / 2) * 2, 12);
    expect(tailDays(ROAD, 4, 4)).toBe(0);
    expect(tailDays(ROAD, 5, 3)).toBe(0);
    expect(tailDays(ROAD, 0, 100)).toBeCloseTo(tailDays(ROAD, 0), 12);
  });

  it("adds the tail of two intervals to the tail of their union", async () => {
    const time = fc.double({ min: 0, max: 12, noNaN: true });
    await fc.assert(
      fc.property(time, time, time, (a, b, c) => {
        const [x, y, z] = [a, b, c].sort((p, q) => p - q) as [number, number, number];
        expect(tailDays(ROAD, x, y) + tailDays(ROAD, y, z)).toBeCloseTo(tailDays(ROAD, x, z), 10);
      }),
    );
  });

  it("gives the 90th percentile and the median", () => {
    expect(survivalQuantile(ROAD, 0.1)).toBeCloseTo(6.5, 12);
    expect(survivalQuantile(ROAD, 0.5)).toBeCloseTo(1.5, 12);
    expect(survivalQuantile(ROAD, 1)).toBe(0);
    expect(survivalQuantile([[0, 1], [5, 0.5]], 0.1)).toBe(Infinity);
  });

  it("has a tail that falls by the chance at each time", async () => {
    await fc.assert(
      fc.property(fc.double({ min: 0, max: 9.9, noNaN: true }), (from) => {
        const step = 1e-4;
        const slope = (tailDays(ROAD, from) - tailDays(ROAD, from + step)) / step;
        expect(slope).toBeCloseTo(survivalAt(ROAD, from + step / 2), 3);
      }),
    );
  });
});

describe("yearChance", () => {
  it("gives the chance of one or more events in a year", () => {
    expect(yearChance({ case: "c", place: "p", perYear: 0.8, reach: 1, source: "s", asOf: AT })).toBeCloseTo(1 - Math.exp(-0.8), 12);
    expect(yearChance({ case: "c", place: "p", perYear: 2, reach: 0, source: "s", asOf: AT })).toBe(0);
  });
});

describe("caseShortfall", () => {
  it("reads the needs of the stack the same number of times for 1 draw and for 20 draws of one supply", () => {
    const reads = (count: number): number => {
      let total = 0;
      const parts = SAMPLE_ENDURANCE_STACK.parts.map(({ needs, ...part }) => ({
        ...part,
        get needs() {
          total += 1;
          return needs;
        },
      }));
      const layer: EnduranceLayer = { ...SAMPLE_ENDURANCE, draws: Array.from({ length: count }, (_, at) => ({ ...DRINK, need: `need-${String(at)}` })) };
      const plain = { stack: SAMPLE_ENDURANCE_STACK, at: AT };
      const endurance = enduranceOf(layer, storm, plain);
      expect(caseShortfall(layer, storm, endurance, { ...plain, stack: { ...SAMPLE_ENDURANCE_STACK, parts } })).toEqual(caseShortfall(layer, storm, endurance, plain));
      return total;
    };
    expect(reads(1)).toBeGreaterThan(0);
    expect(reads(20)).toBe(reads(1));
  });

  it("gives the user-days of each level in one storm", () => {
    const shortfall = caseShortfall(SAMPLE_ENDURANCE, storm, enduranceOf(SAMPLE_ENDURANCE, storm, { at: AT }));
    expect(shortfall.unread).toEqual([]);
    expect(Object.keys(shortfall.levels)).toEqual(["life", "health", "comfort"]);
    // The water holds 20/3 days. The main stops longer with a chance of 0.3 (7 - 20/3) / 5 = 0.02. The tail is 0.02 / 2 x 1/3 = 1/300 days, for 3 users.
    expect(shortfall.levels["life"]).toBeCloseTo(0.01, 9);
  });

  it("uses the curve of a cut that stops the supply through the stack", () => {
    const gridOnly: CaseCuts = { ...storm, cuts: storm.cuts.filter((cut) => cut.part === "grid") };
    const endurance = enduranceOf(SAMPLE_ENDURANCE, gridOnly, { at: AT, stack: MAIN_NEEDS_GRID });
    const shortfall = caseShortfall(SAMPLE_ENDURANCE, gridOnly, endurance, { stack: MAIN_NEEDS_GRID });
    expect(shortfall.unread).toEqual([]);
    // The grid curve at 20/3 days is 0.36 - 0.347 x 17/18 = 0.03228. The tail is 0.00755 to 7 days and 0.1495 after 7 days: 0.15705 days, for 3 users.
    expect(shortfall.levels["life"]).toBeCloseTo(0.4711, 4);
  });

  it("uses the longest cut when two cuts stop the supply, and their sum as the upper limit", () => {
    const curves = stopCurves(storm, DRINK, { stack: MAIN_NEEDS_GRID });
    for (const days of TIMES) {
      expect(survivalAt(curves?.event ?? [], days), String(days)).toBeCloseTo(Math.max(survivalAt(GRID, days), survivalAt(MAIN, days)), 9);
      expect(survivalAt(curves?.upper ?? [], days), String(days)).toBeCloseTo(Math.min(1, survivalAt(GRID, days) + survivalAt(MAIN, days)), 9);
    }
    // Independent cuts in series: the stop lasts while either cut is on.
    for (const days of [...TIMES, 0.37, 2.5, 6.1]) {
      const either = 1 - (1 - survivalAt(GRID, days)) * (1 - survivalAt(MAIN, days));
      expect(Math.abs(survivalAt(curves?.independent ?? [], days) - either), String(days)).toBeLessThanOrEqual(INDEPENDENT_TOLERANCE);
    }
    const alone = stopCurves(storm, DRINK);
    for (const days of TIMES) expect(survivalAt(alone?.independent ?? [], days)).toBeCloseTo(survivalAt(MAIN, days), 9);
    for (const days of TIMES) expect(survivalAt(alone?.event ?? [], days)).toBeCloseTo(survivalAt(MAIN, days), 9);
    for (const days of TIMES) expect(survivalAt(alone?.upper ?? [], days)).toBeCloseTo(survivalAt(MAIN, days), 9);
    // Without the stack, the grid cut does not stop the water main.
    expect(stopCurves({ ...storm, cuts: storm.cuts.filter((cut) => cut.part === "grid") }, DRINK)).toBeUndefined();
  });

  it("ends a stop through a need of any of two parts with the shorter of their cuts", () => {
    // The water main needs the grid or the road. The minimal sets are {main} and {grid, road}.
    const stack: Stack = { ...SAMPLE_ENDURANCE_STACK, parts: SAMPLE_ENDURANCE_STACK.parts.map((part) => (part.id === "water-main" ? { ...part, needs: [{ any: ["grid", "road"] }] } : part)) };
    const curves = stopCurves(storm, DRINK, { stack });
    const road = storm.cuts.find((cut) => cut.part === "road")?.duration ?? [];
    for (const days of TIMES) {
      const pair = Math.min(survivalAt(GRID, days), survivalAt(road, days));
      expect(survivalAt(curves?.event ?? [], days), String(days)).toBeCloseTo(Math.max(survivalAt(MAIN, days), pair), 9);
      expect(survivalAt(curves?.upper ?? [], days), String(days)).toBeCloseTo(Math.min(1, survivalAt(MAIN, days) + pair), 9);
      // Independent cuts: the main is on, or the grid and the road are on together.
      const both = survivalAt(GRID, days) * survivalAt(road, days);
      const independent = 1 - (1 - survivalAt(MAIN, days)) * (1 - both);
      expect(Math.abs(survivalAt(curves?.independent ?? [], days) - independent), String(days)).toBeLessThanOrEqual(INDEPENDENT_TOLERANCE);
    }
    // The road ends at 10 days, so the pair ends then: the grid cut alone does not stop the water after 10 days.
    expect(survivalAt(curves?.event ?? [], 12)).toBe(0);
    const shortfall = caseShortfall(SAMPLE_ENDURANCE, storm, enduranceOf(SAMPLE_ENDURANCE, storm, { at: AT, stack }), { stack });
    expect(shortfall.upper["life"] ?? 0).toBeGreaterThanOrEqual(shortfall.levels["life"] ?? 0);
    expect(shortfall.upper["life"] ?? 0).toBeGreaterThanOrEqual((shortfall.independent["life"] ?? 0) - 1e-9);
    expect(shortfall.levels["life"] ?? 0).toBeGreaterThan(0.01);
  });

  it("gives a draw as no read when a cut with no curve can be part of its stop, and reads it when the cut cannot", () => {
    const bare = (part: string): CaseCuts => ({ ...storm, cuts: storm.cuts.map((cut) => (cut.part === part ? { part: cut.part, title: cut.title, source: cut.source } : cut)) });
    // The water main has no curve: the drinking water is no read, with and without the stack.
    for (const options of [{}, { stack: MAIN_NEEDS_GRID }]) {
      expect(stopCurves(bare("water-main"), DRINK, options)).toBeUndefined();
      const shortfall = caseShortfall(SAMPLE_ENDURANCE, bare("water-main"), enduranceOf(SAMPLE_ENDURANCE, bare("water-main"), { at: AT, ...options }), options);
      expect(shortfall.unread).toContain("hydration.drink");
      expect(shortfall.levels["life"]).toBe(0);
    }
    // The grid has no curve. The power is no read. Without the stack, the grid cannot stop the water, so the water keeps its curves.
    const noGrid = caseShortfall(SAMPLE_ENDURANCE, bare("grid"), enduranceOf(SAMPLE_ENDURANCE, bare("grid"), { at: AT }));
    expect(noGrid.unread).toEqual(["power.electric"]);
    expect(stopCurves(bare("grid"), DRINK)).toEqual(stopCurves(storm, DRINK));
    // With the stack, the grid cut alone stops the water: the water is no read.
    expect(stopCurves(bare("grid"), DRINK, { stack: MAIN_NEEDS_GRID })).toBeUndefined();
    // The water main needs the grid or the road, and the case does not cut the road. The grid is in no minimal set, so the water is read.
    const stack: Stack = { ...SAMPLE_ENDURANCE_STACK, parts: SAMPLE_ENDURANCE_STACK.parts.map((part) => (part.id === "water-main" ? { ...part, needs: [{ any: ["grid", "road"] }] } : part)) };
    const noRoad = (caseCuts: CaseCuts): CaseCuts => ({ ...caseCuts, cuts: caseCuts.cuts.filter((cut) => cut.part !== "road") });
    const read = stopCurves(noRoad(bare("grid")), DRINK, { stack });
    expect(read).toBeDefined();
    for (const days of TIMES) {
      expect(survivalAt(read?.event ?? [], days)).toBeCloseTo(survivalAt(MAIN, days), 9);
      expect(survivalAt(read?.independent ?? [], days)).toBeCloseTo(survivalAt(MAIN, days), 9);
      expect(survivalAt(read?.upper ?? [], days)).toBeCloseTo(survivalAt(MAIN, days), 9);
    }
  });

  it("gives a draw that only a part of down stops as no read", () => {
    const none: CaseCuts = { case: "none", title: "None", cuts: [] };
    const shortfall = caseShortfall(SAMPLE_ENDURANCE, none, enduranceOf(SAMPLE_ENDURANCE, none, { at: AT, down: ["water-main"] }), { down: ["water-main"] });
    expect(shortfall.unread).toEqual(["hydration.drink"]);
    expect(shortfall.levels["life"]).toBe(0);
  });

  it("counts only the cuts that can reach the supply, and gives an exact independent stop past 12 cuts", () => {
    // Thirteen cuts of parts that the water main does not need do not change its curves.
    const others = Array.from({ length: 13 }, (_, index) => ({ part: `other-${String(index)}`, title: "Other", duration: GRID, source: "s" }));
    const wide: CaseCuts = { ...storm, cuts: [...storm.cuts, ...others] };
    expect(stopCurves(wide, DRINK, { stack: MAIN_NEEDS_GRID })).toEqual(stopCurves(storm, DRINK, { stack: MAIN_NEEDS_GRID }));
    expect(stopCurves(wide, DRINK, { stack: MAIN_NEEDS_GRID })?.coarse).toBe(false);
    expect(caseShortfall(SAMPLE_ENDURANCE, wide, enduranceOf(SAMPLE_ENDURANCE, wide, { at: AT }), {}).coarse).toEqual([]);
    // When the water main needs each of 13 feeds, 14 cuts count. Each cut stops it alone, so upper is the sum of their curves.
    // Before 0.5.0, upper was coarse here. Before 0.6.0, the 14 cuts were more than MINIMAL_STOP_CUTS, so independent was upper.
    const feeds = others.map((cut) => cut.part);
    const stack: Stack = {
      ...SAMPLE_ENDURANCE_STACK,
      parts: [...SAMPLE_ENDURANCE_STACK.parts.map((part) => (part.id === "water-main" ? { ...part, needs: feeds } : part)), ...feeds.map((id) => ({ id, kind: "feed", name: id }))],
    };
    const curves = stopCurves(wide, DRINK, { stack });
    expect(curves?.coarse).toBe(false);
    expect(curves?.independentUpper).toBe(false);
    for (const days of TIMES) {
      const [grid, main] = [survivalAt(GRID, days), survivalAt(MAIN, days)];
      expect(survivalAt(curves?.upper ?? [], days)).toBeCloseTo(Math.min(1, main + 13 * grid), 9);
      expect(Math.abs(survivalAt(curves?.independent ?? [], days) - (1 - (1 - main) * (1 - grid) ** 13)), String(days)).toBeLessThanOrEqual(INDEPENDENT_TOLERANCE);
    }
    const shortfall = caseShortfall(SAMPLE_ENDURANCE, wide, enduranceOf(SAMPLE_ENDURANCE, wide, { at: AT, stack }), { stack });
    expect(shortfall.coarse).toEqual([]);
    expect(shortfall.independentUpper).toEqual([]);
  });

  it("gives exact curves from the needs of the stack past 12 cuts that count", () => {
    // The water main needs the grid, and 1 of 13 feeds or the road. The case does not cut the road.
    // Thus 15 cuts count, and the minimal sets are {water main} and {grid}. Before 0.5.0, upper was the sum of the 15 curves.
    const feeds = Array.from({ length: 13 }, (_, index) => `feed-${String(index)}`);
    const stack: Stack = {
      ...SAMPLE_ENDURANCE_STACK,
      parts: [...SAMPLE_ENDURANCE_STACK.parts.map((part) => (part.id === "water-main" ? { ...part, needs: ["grid", { any: [...feeds, "road"] }] } : part)), ...feeds.map((id) => ({ id, kind: "feed" }))],
    };
    const cuts = [...storm.cuts.filter((cut) => cut.part !== "road"), ...feeds.map((part) => ({ part, title: "Feed", duration: ROAD, source: "s" }))];
    const curves = stopCurves({ ...storm, cuts }, DRINK, { stack });
    expect(curves?.coarse).toBe(false);
    expect(curves?.independentUpper).toBe(false);
    for (const days of [...TIMES, 0.37, 2.5, 6.1]) {
      const [grid, main] = [survivalAt(GRID, days), survivalAt(MAIN, days)];
      expect(survivalAt(curves?.event ?? [], days), String(days)).toBeCloseTo(Math.max(grid, main), 9);
      expect(survivalAt(curves?.upper ?? [], days), String(days)).toBeCloseTo(Math.min(1, grid + main), 9);
      expect(Math.abs(survivalAt(curves?.independent ?? [], days) - (1 - (1 - grid) * (1 - main))), String(days)).toBeLessThanOrEqual(INDEPENDENT_TOLERANCE);
    }
  });

  it("gives an exact upper limit and an exact independent stop for 7 pairs of feeds", () => {
    // The water main needs 7 stages, and each stage needs 1 of 2 feeds. A stop needs the main, or the two feeds of a stage.
    const stages = Array.from({ length: 7 }, (_, index) => [`a-${String(index)}`, `b-${String(index)}`]);
    const stack: Stack = {
      ...SAMPLE_ENDURANCE_STACK,
      parts: [...SAMPLE_ENDURANCE_STACK.parts.map((part) => (part.id === "water-main" ? { ...part, needs: stages.map((any) => ({ any })) } : part)), ...stages.flat().map((id) => ({ id, kind: "feed" }))],
    };
    const cuts = [
      ...storm.cuts.filter((cut) => cut.part === "water-main"),
      ...stages.flatMap(([a, b]) => [
        { part: a ?? "", title: "Feed", duration: GRID, source: "s" },
        { part: b ?? "", title: "Feed", duration: ROAD, source: "s" },
      ]),
    ];
    const curves = stopCurves({ ...storm, cuts }, DRINK, { stack });
    expect(curves?.coarse).toBe(false);
    expect(curves?.independentUpper).toBe(false);
    for (const days of TIMES) {
      const [grid, road, main] = [survivalAt(GRID, days), survivalAt(ROAD, days), survivalAt(MAIN, days)];
      const pair = Math.min(grid, road);
      expect(survivalAt(curves?.upper ?? [], days), String(days)).toBeCloseTo(Math.min(1, main + 7 * pair), 9);
      expect(survivalAt(curves?.event ?? [], days), String(days)).toBeCloseTo(Math.max(main, pair), 9);
      expect(Math.abs(survivalAt(curves?.independent ?? [], days) - (1 - (1 - main) * (1 - grid * road) ** 7)), String(days)).toBeLessThanOrEqual(INDEPENDENT_TOLERANCE);
    }
  });

  it("keeps a coarse upper limit when the search of the needs passes its budget", () => {
    // 13 stages of 2 feeds have 2 to the power 13 path sets, more than the budget. The 27 cuts are more than MINIMAL_STOP_CUTS.
    const stages = Array.from({ length: 13 }, (_, index) => [`a-${String(index)}`, `b-${String(index)}`]);
    const stack: Stack = {
      ...SAMPLE_ENDURANCE_STACK,
      parts: [...SAMPLE_ENDURANCE_STACK.parts.map((part) => (part.id === "water-main" ? { ...part, needs: stages.map((any) => ({ any })) } : part)), ...stages.flat().map((id) => ({ id, kind: "feed" }))],
    };
    const cuts = [...storm.cuts.filter((cut) => cut.part === "water-main"), ...stages.flat().map((part) => ({ part, title: "Feed", duration: GRID, source: "s" }))];
    const curves = stopCurves({ ...storm, cuts }, DRINK, { stack });
    expect(curves?.coarse).toBe(true);
    expect(curves?.independentUpper).toBe(true);
    for (const days of TIMES) expect(survivalAt(curves?.upper ?? [], days)).toBeCloseTo(Math.min(1, survivalAt(MAIN, days) + 26 * survivalAt(GRID, days)), 9);
    // A feed with no curve can be part of the stop, and the query cannot tell. The water is no read.
    const bare = cuts.map((cut, index) => (index === 1 ? { part: cut.part, title: cut.title, source: cut.source } : cut));
    expect(stopCurves({ ...storm, cuts: bare }, DRINK, { stack })).toBeUndefined();
  });

  it("takes the budget of the search of the needs as the option maxSets", () => {
    // 7 stages of 2 feeds have 2 to the power 7 path sets. A budget of 64 sets is too small, and the 15 cuts are more than MINIMAL_STOP_CUTS.
    const stages = Array.from({ length: 7 }, (_, index) => [`a-${String(index)}`, `b-${String(index)}`]);
    const stack: Stack = {
      ...SAMPLE_ENDURANCE_STACK,
      parts: [...SAMPLE_ENDURANCE_STACK.parts.map((part) => (part.id === "water-main" ? { ...part, needs: stages.map((any) => ({ any })) } : part)), ...stages.flat().map((id) => ({ id, kind: "feed" }))],
    };
    const cuts = [...storm.cuts.filter((cut) => cut.part === "water-main"), ...stages.flat().map((part) => ({ part, title: "Feed", duration: GRID, source: "s" }))];
    expect(stopCurves({ ...storm, cuts }, DRINK, { stack })?.coarse).toBe(false);
    expect(stopCurves({ ...storm, cuts }, DRINK, { stack, maxSets: 64 })?.coarse).toBe(true);
    const exact = stopCurves({ ...storm, cuts }, DRINK, { stack, maxSets: 128 });
    expect(exact?.coarse).toBe(false);
    // The 15 cuts of the sets are more than MINIMAL_STOP_CUTS, and the expansion of independentStop is in its budget.
    expect(exact?.independentUpper).toBe(false);
    for (const days of TIMES) expect(survivalAt(exact?.upper ?? [], days)).toBeCloseTo(Math.min(1, survivalAt(MAIN, days) + 7 * survivalAt(GRID, days)), 9);
    // caseShortfall gives the option to the stop curves of each draw.
    const endurance = enduranceOf(SAMPLE_ENDURANCE, { ...storm, cuts }, { at: AT, stack });
    expect(caseShortfall(SAMPLE_ENDURANCE, { ...storm, cuts }, endurance, { stack, maxSets: 64 }).coarse).toContain("hydration.drink");
    expect(caseShortfall(SAMPLE_ENDURANCE, { ...storm, cuts }, endurance, { stack, maxSets: 128 }).coarse).toEqual([]);
    // A budget that is not a whole number from 1 is refused, also with no stack.
    for (const maxSets of [0, 1.5, Number.NaN]) {
      expect(() => stopCurves(storm, DRINK, { maxSets })).toThrow(RangeError);
      expect(() => caseShortfall(SAMPLE_ENDURANCE, storm, enduranceOf(SAMPLE_ENDURANCE, storm, { at: AT }), { maxSets })).toThrow(RangeError);
      expect(() => yearShortfall(SAMPLE_ENDURANCE, "elsewhere", { at: AT, maxSets })).toThrow(RangeError);
    }
  });
});

describe("minimalStops", () => {
  it("gives each minimal set that stops, and nothing for too many cuts", () => {
    // Cut 0 stops alone. Cuts 1 and 2 stop together. Cut 3 does nothing.
    const stops = (cuts: readonly number[]): boolean => cuts.includes(0) || (cuts.includes(1) && cuts.includes(2));
    expect(minimalStops(4, stops)).toEqual([[0], [1, 2]]);
    expect(minimalStops(13, stops)).toBeUndefined();
  });
});

describe("eventStop and upperStop", () => {
  it("give 0 at each time when no set stops, and a sum of all curves with no sets", () => {
    expect(eventStop([GRID, MAIN], () => false)).toEqual([[0, 0]]);
    const upper = upperStop([GRID, MAIN], undefined);
    for (const days of TIMES) expect(survivalAt(upper, days)).toBeCloseTo(Math.min(1, survivalAt(GRID, days) + survivalAt(MAIN, days)), 9);
  });
});

describe("the chances of a stop at one time (StopRebuild.chancesWith)", () => {
  // The water main needs the parts of `needs`. Each part with no record in the sample is a feed.
  const stackOf = (needs: Stack["parts"][number]["needs"], feeds: readonly string[]): Stack => ({
    ...SAMPLE_ENDURANCE_STACK,
    parts: [...SAMPLE_ENDURANCE_STACK.parts.map((part) => (part.id === "water-main" ? { ...part, needs } : part)), ...feeds.map((id) => ({ id, kind: "feed" }))],
  });
  const feeds = Array.from({ length: 13 }, (_, index) => `feed-${String(index)}`);
  const feedCuts = feeds.map((part) => ({ part, title: "Feed", duration: GRID, source: "s" }));

  it("are the chances of the curves of curvesWith, also for other curves of the cuts", async () => {
    // The minimal sets are {main} and {grid, road}, so the cuts make two groups.
    const rebuild = stopRebuild(storm, DRINK, { stack: stackOf([{ any: ["grid", "road"] }], []) });
    expect(rebuild?.used.length).toBe(3);
    const chance = fc.double({ min: 0, max: 1, noNaN: true });
    const drawn = fc.tuple(chance, chance, fc.double({ min: 0.1, max: 9, noNaN: true })).map(([a, b, last]): Survival => [[0, 1], [last / 3, Math.max(a, b)], [last / 2, Math.min(a, b)], [last, 0]]);
    await fc.assert(
      fc.property(fc.array(drawn, { minLength: 3, maxLength: 3 }), fc.double({ min: 0, max: 10, noNaN: true }), (curves, time) => {
        const stop = rebuild?.curvesWith(curves);
        const chancesAt = rebuild?.chancesWith(curves);
        for (const days of [0, time, 10]) {
          const read = chancesAt?.(days);
          expect(Math.abs((read?.event ?? Number.NaN) - survivalAt(stop?.event ?? [], days)), String(days)).toBeLessThanOrEqual(1e-9);
          expect(Math.abs((read?.independent ?? Number.NaN) - survivalAt(stop?.independent ?? [], days)), String(days)).toBeLessThanOrEqual(INDEPENDENT_TOLERANCE);
        }
      }),
      { numRuns: 100 },
    );
  });

  it("are exact in a group of more than 12 cuts", () => {
    // Each of 13 stages needs its feed or the road. The sets are {main} and {feed, road} for each feed, so 14 cuts are in one group.
    const wide: CaseCuts = { ...storm, cuts: [...storm.cuts.filter((cut) => cut.part !== "grid"), ...feedCuts] };
    const rebuild = stopRebuild(wide, DRINK, { stack: stackOf(feeds.map((feed) => ({ any: [feed, "road"] })), feeds) });
    expect(rebuild?.used.length).toBe(15);
    expect(rebuild?.curves.independentUpper).toBe(false);
    const road = storm.cuts.find((cut) => cut.part === "road")?.duration ?? [];
    const chancesAt = rebuild?.chancesWith(rebuild.used.map((index) => wide.cuts[index]?.duration ?? []));
    for (const days of TIMES) {
      const group = survivalAt(road, days) * (1 - (1 - survivalAt(GRID, days)) ** 13);
      expect(chancesAt?.(days).independent, String(days)).toBeCloseTo(1 - (1 - survivalAt(MAIN, days)) * (1 - group), 12);
    }
  });

  it("read the upper curve when the independent curve of the case is the upper curve", () => {
    // 13 feeds of one group with a budget of 1 step: the expansion passes its budget. With no stack, 13 cuts of the main have no minimal sets.
    const wide: CaseCuts = { ...storm, cuts: [...storm.cuts.filter((cut) => cut.part !== "grid"), ...feedCuts] };
    const many: CaseCuts = { ...storm, cuts: feedCuts.map((cut) => ({ ...cut, part: "water-main" })) };
    const refused = stopRebuild(wide, DRINK, { stack: stackOf(feeds.map((feed) => ({ any: [feed, "road"] })), feeds), maxWork: 1 });
    for (const [caseCuts, rebuild] of [[wide, refused], [many, stopRebuild(many, DRINK)]] as const) {
      expect(rebuild?.curves.independentUpper).toBe(true);
      const chancesAt = rebuild?.chancesWith(rebuild.used.map((index) => caseCuts.cuts[index]?.duration ?? []));
      for (const days of TIMES) expect(chancesAt?.(days).independent, String(days)).toBeCloseTo(survivalAt(rebuild?.curves.upper ?? [], days), 9);
    }
  });
});

describe("independentStop", () => {
  const curve = fc
    .array(fc.double({ min: 0.01, max: 5, noNaN: true }), { minLength: 1, maxLength: 3 })
    .chain((gaps) => fc.array(fc.double({ min: 0, max: 1, noNaN: true }), { minLength: gaps.length - 1, maxLength: gaps.length - 1 }).map((falls) => ({ gaps, falls })))
    .map(({ gaps, falls }): Survival => {
      const chances = [...falls.sort((x, y) => y - x), 0];
      let days = 0;
      return [[0, 1], ...gaps.map((gap, index): [number, number] => [(days += gap), chances[index] ?? 0])];
    });

  /** Up to 5 curves, and up to 4 sets of them. A list of sets can be empty. */
  const curvesAndSets = fc
    .tuple(fc.array(curve, { minLength: 1, maxLength: 5 }), fc.array(fc.integer({ min: 1, max: 31 }), { minLength: 1, maxLength: 4 }))
    .map(([curves, rawSets]) => ({
      curves,
      sets: [...new Set(rawSets.map((mask) => mask & ((1 << curves.length) - 1)).filter((mask) => mask > 0))].map((mask) => curves.flatMap((_, index) => ((mask >> index) & 1 ? [index] : []))),
    }));

  /** The exact chance by its definition: the sum over each state of the cuts that contains a set. `on` has the chance of each cut. */
  const exactChance = (stopping: readonly boolean[], on: readonly number[]): number => {
    let exact = 0;
    for (let state = 0; state < stopping.length; state += 1) {
      if (!stopping[state]) continue;
      let product = 1;
      for (let index = 0; index < on.length; index += 1) product *= (state >> index) & 1 ? (on[index] ?? 0) : 1 - (on[index] ?? 0);
      exact += product;
    }
    return exact;
  };
  const stoppingStates = (count: number, sets: readonly (readonly number[])[]): boolean[] => Array.from({ length: 1 << count }, (_, state) => sets.some((set) => set.every((index) => (state >> index) & 1)));

  /** The reads of the test: fixed times, and 15 fractions of each piece of the curve, with the value of its line. */
  const readsOf = (independent: Survival): [number, number][] => {
    const reads: [number, number][] = [0, 0.3, 1, 2.2, 4, 7.5, 12, 20].map((days) => [days, survivalAt(independent, days)]);
    for (const [index, [t1, c1]] of independent.slice(1).entries()) {
      const [t0, c0] = independent[index] ?? [0, 1];
      for (let step = 1; step < 16; step += 1) reads.push([t0 + ((t1 - t0) * step) / 16, c0 + ((c1 - c0) * step) / 16]);
    }
    return reads;
  };

  it("lies within the tolerance of the exact chance for each curve and set", async () => {
    await fc.assert(
      fc.property(curvesAndSets, ({ curves, sets }) => {
        if (sets.length === 0) return;
        const independent = independentStop(curves, sets) ?? [];
        expect(curveFault(independent)).toBeUndefined();
        const stopping = stoppingStates(curves.length, sets);
        let worst = 0;
        let worstAt = 0;
        for (const [days, value] of readsOf(independent)) {
          const off = Math.abs(value - exactChance(stopping, curves.map((item) => survivalAt(item, days))));
          if (off > worst) [worst, worstAt] = [off, days];
        }
        expect(worst, String(worstAt)).toBeLessThanOrEqual(INDEPENDENT_TOLERANCE);
      }),
      { numRuns: 400 },
    );
  }, 30_000);

  it("lies between the chance of one set and upperStop, for each curve and set", async () => {
    await fc.assert(
      fc.property(curvesAndSets, ({ curves, sets }) => {
        if (sets.length === 0) return;
        const upper = upperStop(curves, sets);
        let faults = 0;
        for (const [days, value] of readsOf(independentStop(curves, sets) ?? [])) {
          const on = curves.map((item) => survivalAt(item, days));
          if (value > survivalAt(upper, days) + INDEPENDENT_TOLERANCE) faults += 1;
          for (const set of sets) if (value < set.reduce((product, index) => product * (on[index] ?? 0), 1) - INDEPENDENT_TOLERANCE) faults += 1;
        }
        expect(faults).toBe(0);
      }),
      { numRuns: 400 },
    );
  }, 30_000);

  it("gives a curve with no two points at one time when two bend times are next to each other", () => {
    const curves: Survival[] = [[[0, 1], [0.18848476106898124, 0]], [[0, 1], [0.04644542849054632, 4.180786278414646e-219], [2.135038516073287, 0], [2.145846001067972, 0]], [[0, 1], [0.01, 0]]];
    expect(curveFault(independentStop(curves, [[1], [0]]) ?? [])).toBeUndefined();
  });

  it("keeps each piece within the tolerance where the error is not at the middle of the piece", () => {
    // Under the midpoint rule of the first version, this case was 1.14e-6 off at 0.0294 days.
    const curves: Survival[] = [[[0, 1], [0.04958005580156582, 0], [0.05958005580156582, 0]], [[0, 1], [0.05593706829136056, 0], [0.06593706829136056, 0]], [[0, 1], [0.06122488094294064, 0], [0.07122488094294063, 0]], [[0, 1], [4.608966653311293, 0]]];
    const independent = independentStop(curves, [[3], [0, 1, 2]]) ?? [];
    let worst = 0;
    for (const [index, [t1, c1]] of independent.slice(1).entries()) {
      const [t0, c0] = independent[index] ?? [0, 1];
      for (let step = 1; step < 16; step += 1) {
        const days = t0 + ((t1 - t0) * step) / 16;
        const [a, b, c, d] = curves.map((curve) => survivalAt(curve, days)) as [number, number, number, number];
        const exact = 1 - (1 - d) * (1 - a * b * c);
        worst = Math.max(worst, Math.abs(c0 + ((c1 - c0) * step) / 16 - exact));
      }
    }
    expect(worst).toBeLessThanOrEqual(INDEPENDENT_TOLERANCE);
  });

  it("gives nothing with no sets, and a chance of 0 with an empty list of sets", () => {
    expect(independentStop([GRID, MAIN], undefined)).toBeUndefined();
    expect(independentStop([GRID, MAIN], [])).toEqual(eventStop([GRID, MAIN], () => false));
    expect(curveFault(independentStop(Array.from({ length: 13 }, () => GRID), [[0], [12]]) ?? [])).toBeUndefined();
  });

  it("past 12 cuts, lies within the tolerance of the exact chance for each curve and set", async () => {
    await fc.assert(
      fc.property(fc.array(curve, { minLength: 13, maxLength: 13 }), fc.array(fc.integer({ min: 1, max: (1 << 13) - 1 }), { minLength: 1, maxLength: 5 }), (curves, rawMasks) => {
        // The set of all cuts puts each cut in a set, so the 13 cuts are past MINIMAL_STOP_CUTS.
        const masks = [...new Set([...rawMasks, (1 << 13) - 1])];
        const sets = masks.map((mask) => curves.flatMap((_, index) => ((mask >> index) & 1 ? [index] : [])));
        const independent = independentStop(curves, sets) ?? [];
        expect(curveFault(independent)).toBeUndefined();
        const stopping = Array.from({ length: 1 << 13 }, (_, state) => masks.some((mask) => (mask & state) === mask));
        const reads: [number, number][] = [0, 0.3, 1, 2.2, 4, 7.5, 12, 20].map((days) => [days, survivalAt(independent, days)]);
        // The middle of each 50th piece of the result, with the value of its line.
        for (let index = 0; index + 1 < independent.length; index += 50) {
          const [[t0, c0], [t1, c1]] = [independent[index] ?? [0, 1], independent[index + 1] ?? [0, 0]];
          reads.push([(t0 + t1) / 2, (c0 + c1) / 2]);
        }
        let worst = 0;
        for (const [days, value] of reads) {
          worst = Math.max(worst, Math.abs(value - exactChance(stopping, curves.map((item) => survivalAt(item, days)))));
        }
        expect(worst).toBeLessThanOrEqual(INDEPENDENT_TOLERANCE);
      }),
      { numRuns: 25 },
    );
  }, 60_000);

  it("past 12 cuts, gives the closed forms of a set of all cuts, of pairs from two feeds and of 20 stages", () => {
    const all = independentStop(Array.from({ length: 13 }, () => GRID), [Array.from({ length: 13 }, (_, index) => index)]) ?? [];
    // Two feeds of 7 cuts: a stop needs one cut of each feed, so the 49 sets are each pair (a, b).
    const feeds = [...Array.from({ length: 7 }, () => GRID), ...Array.from({ length: 7 }, () => ROAD)];
    const pairs = independentStop(feeds, Array.from({ length: 49 }, (_, index) => [Math.floor(index / 7), 7 + (index % 7)])) ?? [];
    // 20 stages of 2 feeds: a stop needs the two feeds of one stage.
    const stages = Array.from({ length: 40 }, (_, index) => (index % 2 === 0 ? GRID : ROAD));
    const wide = independentStop(stages, Array.from({ length: 20 }, (_, index) => [2 * index, 2 * index + 1])) ?? [];
    for (const days of [...TIMES, 0.37, 2.5, 6.1]) {
      const [grid, road] = [survivalAt(GRID, days), survivalAt(ROAD, days)];
      expect(Math.abs(survivalAt(all, days) - grid ** 13), String(days)).toBeLessThanOrEqual(INDEPENDENT_TOLERANCE);
      expect(Math.abs(survivalAt(pairs, days) - (1 - (1 - grid) ** 7) * (1 - (1 - road) ** 7)), String(days)).toBeLessThanOrEqual(INDEPENDENT_TOLERANCE);
      expect(Math.abs(survivalAt(wide, days) - (1 - (1 - grid * road) ** 20)), String(days)).toBeLessThanOrEqual(INDEPENDENT_TOLERANCE);
    }
  });

  it("multiplies a group past 12 cuts with small groups", () => {
    // Two feeds of 7 cuts give one group of 14 cuts. 3 stages of 2 feeds give 3 groups of 2 cuts.
    const curves = [...Array.from({ length: 7 }, () => GRID), ...Array.from({ length: 7 }, () => ROAD), ...Array.from({ length: 6 }, (_, index) => (index % 2 === 0 ? GRID : ROAD))];
    const sets = [...Array.from({ length: 49 }, (_, index) => [Math.floor(index / 7), 7 + (index % 7)]), ...Array.from({ length: 3 }, (_, index) => [14 + 2 * index, 15 + 2 * index])];
    const mixed = independentStop(curves, sets) ?? [];
    expect(curveFault(mixed)).toBeUndefined();
    for (const days of [...TIMES, 0.37, 2.5, 6.1]) {
      const [grid, road] = [survivalAt(GRID, days), survivalAt(ROAD, days)];
      const pairs = (1 - (1 - grid) ** 7) * (1 - (1 - road) ** 7);
      expect(Math.abs(survivalAt(mixed, days) - (1 - (1 - pairs) * (1 - grid * road) ** 3)), String(days)).toBeLessThanOrEqual(INDEPENDENT_TOLERANCE);
    }
  });

  it("gives nothing when the expansion of a group past 12 cuts passes the budget maxWork, and refuses a bad budget", () => {
    const feeds = [...Array.from({ length: 7 }, () => GRID), ...Array.from({ length: 7 }, () => ROAD)];
    const pairs = Array.from({ length: 49 }, (_, index) => [Math.floor(index / 7), 7 + (index % 7)]);
    expect(independentStop(feeds, pairs)).toBeDefined();
    expect(independentStop(feeds, pairs, 1)).toBeUndefined();
    // 7 stages of 2 feeds are 7 groups of 2 cuts, so the sum over the states needs no budget.
    const stages = Array.from({ length: 7 }, (_, index) => [2 * index, 2 * index + 1]);
    expect(independentStop(feeds, stages, 1)).toBeDefined();
    for (const maxWork of [0, 1.5, Number.NaN]) expect(() => independentStop(feeds, pairs, maxWork)).toThrow(RangeError);
  });

  it("gives the budget maxWork of stopCurves to the independent stop, and refuses a bad budget", () => {
    // The water main needs 7 stages of 2 feeds: 15 cuts in 8 groups. A budget of 1 is enough, because no group is past 12 cuts.
    const stages = Array.from({ length: 7 }, (_, index) => [`a-${String(index)}`, `b-${String(index)}`]);
    const stack: Stack = {
      ...SAMPLE_ENDURANCE_STACK,
      parts: [...SAMPLE_ENDURANCE_STACK.parts.map((part) => (part.id === "water-main" ? { ...part, needs: stages.map((any) => ({ any })) } : part)), ...stages.flat().map((id) => ({ id, kind: "feed" }))],
    };
    const cuts = [...storm.cuts.filter((cut) => cut.part === "water-main"), ...stages.flat().map((part) => ({ part, title: "Feed", duration: GRID, source: "s" }))];
    expect(stopCurves({ ...storm, cuts }, DRINK, { stack, maxWork: 1 })?.independentUpper).toBe(false);
    // The water main needs 1 of 13 feeds. The one stop set has the 13 feeds, so its group is past 12 cuts.
    const feeds = Array.from({ length: 13 }, (_, index) => `f-${String(index)}`);
    const any: Stack = {
      ...SAMPLE_ENDURANCE_STACK,
      parts: [...SAMPLE_ENDURANCE_STACK.parts.map((part) => (part.id === "water-main" ? { ...part, needs: [{ any: feeds }] } : part)), ...feeds.map((id) => ({ id, kind: "feed" }))],
    };
    const anyCuts = [...storm.cuts.filter((cut) => cut.part === "water-main"), ...feeds.map((part) => ({ part, title: "Feed", duration: GRID, source: "s" }))];
    const exact = stopCurves({ ...storm, cuts: anyCuts }, DRINK, { stack: any });
    expect(exact?.independentUpper).toBe(false);
    for (const days of TIMES) {
      const [grid, main] = [survivalAt(GRID, days), survivalAt(MAIN, days)];
      expect(Math.abs(survivalAt(exact?.independent ?? [], days) - (1 - (1 - main) * (1 - grid ** 13))), String(days)).toBeLessThanOrEqual(INDEPENDENT_TOLERANCE);
    }
    expect(stopCurves({ ...storm, cuts: anyCuts }, DRINK, { stack: any, maxWork: 1 })?.independentUpper).toBe(true);
    for (const maxWork of [0, 1.5, Number.NaN]) {
      expect(() => stopCurves(storm, DRINK, { maxWork })).toThrow(RangeError);
      expect(() => yearShortfall(SAMPLE_ENDURANCE, "elsewhere", { at: AT, maxWork })).toThrow(RangeError);
    }
  });
});

describe("longestStop", () => {
  const curve = fc
    .array(fc.tuple(fc.double({ min: 0.01, max: 5, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true })), { minLength: 1, maxLength: 5 })
    .map((steps): Survival => {
      let t = 0;
      let p = 1;
      const out: [number, number][] = [[0, 1]];
      for (const [dt, keep] of steps) {
        t += dt;
        p *= keep;
        out.push([t, p]);
      }
      out.push([t + 1, 0]);
      return out;
    });

  it("gives at each time the largest chance of the curves, and a curve that the gate passes", async () => {
    await fc.assert(
      fc.property(fc.array(curve, { minLength: 1, maxLength: 4 }), fc.double({ min: 0, max: 30, noNaN: true }), (curves, days) => {
        const longest = longestStop(curves);
        expect(survivalAt(longest, days)).toBeCloseTo(Math.max(...curves.map((item) => survivalAt(item, days))), 9);
        expect(curveFault(longest)).toBeUndefined();
        for (const item of curves) expect(tailDays(longest, days)).toBeGreaterThanOrEqual(tailDays(item, days) - 1e-9);
      }),
    );
  });

  it("refuses an empty list", () => {
    expect(() => longestStop([])).toThrow(RangeError);
  });
});

describe("yearShortfall", () => {
  it("gives the user-days of each level in one year at a place", () => {
    const year = yearShortfall(SAMPLE_ENDURANCE, "home", { at: AT });
    expect(year.place).toBe("home");
    expect(year.unread).toEqual([]);
    // The storm comes 0.8 times a year. The food holds only 0.889 days, because the drinking water keeps back all the water.
    expect(year.levels["life"]).toBeCloseTo(0.008, 3);
    expect(year.levels["health"]).toBeCloseTo(3.7659, 3);
    expect(year.levels["comfort"]).toBeCloseTo(0.3769, 3);
    expect(year.cases.map((item) => item.rate)).toEqual([0.8, 0.003]);
    expect(yearRate({ case: "storm", place: "home", perYear: 0.8, reach: 0.5, source: "s", asOf: "2026-01-01" })).toBeCloseTo(0.4, 12);
    expect(year.cases.map((item) => item.case)).toEqual(["storm", "fire"]);
    expect(year.cases[1]?.shortfall.levels).toEqual({ life: 0, health: 0, comfort: 0 });
  });

  it("counts only the days up to the horizon", () => {
    const full = yearShortfall(SAMPLE_ENDURANCE, "home", { at: AT });
    // Each cut of the sample ends at 30 days or before, so a horizon of 30 days changes nothing.
    const month = yearShortfall(SAMPLE_ENDURANCE, "home", { at: AT, horizon: 30 });
    for (const level of SAMPLE_ENDURANCE.levels) expect(month.levels[level]).toBeCloseTo(full.levels[level] ?? 0, 12);
    // The power outage lasts up to 30 days. With 14 days, the power counts less, and the water and the food do not change.
    const short = yearShortfall(SAMPLE_ENDURANCE, "home", { at: AT, horizon: 14 });
    expect(short.levels["comfort"] ?? 0).toBeLessThan(full.levels["comfort"] ?? 0);
    expect(short.levels["life"]).toBeCloseTo(full.levels["life"] ?? 0, 12);
    expect(short.levels["health"]).toBeCloseTo(full.levels["health"] ?? 0, 12);
    // A horizon at the endurance of the water gives no shortfall for the water.
    const water = enduranceOf(SAMPLE_ENDURANCE, storm, { at: AT }).needs["hydration.drink"]?.days ?? 0;
    expect(caseShortfall(SAMPLE_ENDURANCE, storm, enduranceOf(SAMPLE_ENDURANCE, storm, { at: AT }), { horizon: water }).levels["life"]).toBe(0);
    const two = yearShortfall(SAMPLE_ENDURANCE, "home", { at: AT, horizon: 2 });
    for (const level of SAMPLE_ENDURANCE.levels) expect(two.levels[level] ?? 0).toBeLessThanOrEqual(full.levels[level] ?? 0);
  });

  it("gives the range of the intervals of the rates, and no range with no interval", () => {
    const plain = yearShortfall(SAMPLE_ENDURANCE, "home", { at: AT });
    expect(plain.range).toBeUndefined();
    expect(plain.cases.every((item) => item.rateInterval === undefined)).toBe(true);
    const storm = { level: 0.95, low: 0.4, high: 1.6 };
    const priors = (SAMPLE_ENDURANCE.priors ?? []).map((prior) => (prior.case === "storm" ? { ...prior, reach: 0.5, interval: storm } : prior));
    const year = yearShortfall({ ...SAMPLE_ENDURANCE, priors }, "home", { at: AT });
    const range = year.range;
    if (range === undefined) throw new Error("The year has no range.");
    expect(range.level).toBe(0.95);
    expect(range.without).toEqual(["fire"]);
    expect(year.cases[0]?.rateInterval).toEqual([0.2, 0.8]);
    // The fire has no interval, so its rate is at the two ends. The storm counts with its rate at each end.
    const [stormCase, fire] = year.cases;
    for (const curve of ["levels", "independent", "upper"] as const) {
      for (const level of SAMPLE_ENDURANCE.levels) {
        const days = (rate: number): number => rate * (stormCase?.shortfall[curve][level] ?? 0) + (fire?.rate ?? 0) * (fire?.shortfall[curve][level] ?? 0);
        expect(range.low[curve][level]).toBeCloseTo(days(0.2), 12);
        expect(range.high[curve][level]).toBeCloseTo(days(0.8), 12);
        expect(year[curve][level]).toBeCloseTo(days(0.4), 12);
      }
    }
    // The least level of the cases gives the level of the range.
    const both = (SAMPLE_ENDURANCE.priors ?? []).map((prior) => ({ ...prior, interval: { level: prior.case === "fire" ? 0.9 : 0.95, low: 0, high: prior.perYear * 2 } }));
    const wide = yearShortfall({ ...SAMPLE_ENDURANCE, priors: both }, "home", { at: AT }).range;
    expect(wide?.level).toBe(0.9);
    expect(wide?.without).toEqual([]);
    expect(wide?.low.levels).toEqual({ life: 0, health: 0, comfort: 0 });
  });

  it("refuses a horizon that is not more than 0", () => {
    expect(() => yearShortfall(SAMPLE_ENDURANCE, "home", { at: AT, horizon: 0 })).toThrow(RangeError);
    expect(() => caseShortfall(SAMPLE_ENDURANCE, storm, enduranceOf(SAMPLE_ENDURANCE, storm, { at: AT }), { horizon: Number.NaN })).toThrow(RangeError);
  });

  describe("with the best share", () => {
    // Water 10 L. The drink takes 1 L a day at the level life. The food at the level health is rice, cooked with 2 L of
    // water a pot. Each cut lasts 30 days, so a horizon of 5 days is in each event. The case comes one time a year.
    const LONG: Survival = [[0, 1], [30, 1], [31, 0]];
    const cook: EnduranceLayer = {
      schema: ENDURANCE_SCHEMA,
      levels: ["life", "health"],
      resources: [{ code: "water", unit: "L" }, { code: "rice", unit: "u" }],
      stores: [{ id: "water", resource: "water", amount: 10 }, { id: "rice", resource: "rice", amount: 100 }],
      draws: [
        { need: "drink", level: "life", perDay: 1, supply: "main" },
        { need: "food", level: "health", perDay: 1, supply: "shop" },
      ],
      direct: [{ resource: "water", need: "drink", amount: 1 }],
      converters: [{ id: "cook", takes: [{ resource: "rice", amount: 1 }, { resource: "water", amount: 2 }], gives: { need: "food", amount: 1 } }],
      cases: [
        {
          case: "dry",
          title: "No water and no shop",
          cuts: [
            { part: "main", title: "No water from the main", duration: LONG, source: "test" },
            { part: "shop", title: "Closed shop", duration: LONG, source: "test" },
          ],
        },
      ],
      priors: [{ case: "dry", place: "home", perYear: 1, reach: 1, source: "test", asOf: "2026-01-01" }],
    };

    it("gives the food the horizon less 2.5 days, where the take order gives it the horizon", () => {
      const take = yearShortfall(cook, "home", { at: AT, horizon: 5 });
      const best = yearShortfall(cook, "home", { at: AT, horizon: 5, share: "best" });
      expect(take.levels["health"]).toBeCloseTo(5, 9);
      expect(best.levels["health"]).toBeCloseTo(5 - 2.5, 9);
      expect(take.levels["life"]).toBeCloseTo(0, 9);
      expect(best.levels["life"]).toBeCloseTo(0, 9);
      expect(best.cases[0]?.endurance.needs["drink"]?.atHorizon).toBe(true);
    });

    it("gives the result of the take order with the default share", () => {
      expect(yearShortfall(cook, "home", { at: AT, horizon: 5, share: "take" })).toEqual(yearShortfall(cook, "home", { at: AT, horizon: 5 }));
      expect(yearShortfall(SAMPLE_ENDURANCE, "home", { at: AT, share: "take" })).toEqual(yearShortfall(SAMPLE_ENDURANCE, "home", { at: AT }));
    });

    it("gives the first level of each case of the sample no fewer days than the take order", () => {
      // The leximin share takes the largest fewest days of the first level. The take order is one share, so it is not more.
      const [first] = SAMPLE_ENDURANCE.levels;
      const fewest = (year: ReturnType<typeof yearShortfall>, index: number): number => {
        const needs = SAMPLE_ENDURANCE.draws.filter((draw) => draw.level === first).map((draw) => year.cases[index]?.endurance.needs[draw.need]?.days);
        return Math.min(...needs.filter((days): days is number => days !== undefined));
      };
      const take = yearShortfall(SAMPLE_ENDURANCE, "home", { at: AT });
      const best = yearShortfall(SAMPLE_ENDURANCE, "home", { at: AT, share: "best" });
      expect(best.cases.map((item) => item.case)).toEqual(take.cases.map((item) => item.case));
      for (const index of take.cases.keys()) expect(fewest(best, index)).toBeGreaterThanOrEqual(fewest(take, index) - 1e-9);
    });

    it("refuses a share that it does not know", () => {
      expect(() => yearShortfall(cook, "home", { at: AT, share: "fair" as never })).toThrow(RangeError);
    });
  });

  it("gives 0 at a place with no prior", () => {
    expect(yearShortfall(SAMPLE_ENDURANCE, "elsewhere", { at: AT })).toEqual({ place: "elsewhere", levels: { life: 0, health: 0, comfort: 0 }, independent: { life: 0, health: 0, comfort: 0 }, upper: { life: 0, health: 0, comfort: 0 }, unread: [], coarse: [], independentUpper: [], bound: "law", cases: [] });
  });
});

describe("the bound of a shortfall", () => {
  // The bound of each cut of the storm, by its part. A part that is not in the map keeps no bound, so it reads as a law.
  const bounded = (bounds: Readonly<Record<string, CutBound>>): CaseCuts => ({
    ...storm,
    cuts: storm.cuts.map((cut) => (bounds[cut.part] === undefined ? cut : { ...cut, bound: bounds[cut.part] })),
  });
  const caseBound = (caseCuts: CaseCuts): CutBound => caseShortfall(SAMPLE_ENDURANCE, caseCuts, enduranceOf(SAMPLE_ENDURANCE, caseCuts, { at: AT })).bound;

  it("reads a missing bound as a law", () => {
    expect(stopCurves(storm, DRINK, { stack: MAIN_NEEDS_GRID })?.bound).toBe("law");
    expect(caseBound(storm)).toBe("law");
  });

  it("gives the weakest bound of the curves of a stop: law and law, law and upper, law and none, upper and lower", () => {
    const stop = (bounds: Readonly<Record<string, CutBound>>): CutBound | undefined => stopCurves(bounded(bounds), DRINK, { stack: MAIN_NEEDS_GRID })?.bound;
    expect(stop({ grid: "law", "water-main": "law" })).toBe("law");
    expect(stop({ grid: "upper" })).toBe("upper");
    expect(stop({ grid: "law", "water-main": "lower" })).toBe("lower");
    expect(stop({ grid: "none" })).toBe("none");
    expect(stop({ grid: "upper", "water-main": "lower" })).toBe("none");
    // With no stack, the grid cut does not stop the water main, so its bound does not change the stop of the water.
    expect(stopCurves(bounded({ grid: "none" }), DRINK)?.bound).toBe("law");
  });

  it("gives the weakest bound of the draws of a case", () => {
    expect(caseBound(bounded({ "water-main": "upper" }))).toBe("upper");
    expect(caseBound(bounded({ road: "upper", grid: "upper" }))).toBe("upper");
    expect(caseBound(bounded({ grid: "none" }))).toBe("none");
    expect(caseBound(bounded({ road: "upper", "water-main": "lower" }))).toBe("none");
  });

  it("does not let a case that adds 0 weaken the yearly bound", () => {
    const loose = { ...bounded({ grid: "none" }), case: "quake", title: "Earthquake" };
    const lean = { ...bounded({ road: "upper" }), case: "flood", title: "Flood" };
    const layer = { ...SAMPLE_ENDURANCE, cases: [...(SAMPLE_ENDURANCE.cases ?? []), loose, lean] };
    // The quake has no prior, and the flood has an expected count of 0. Neither adds to the sum.
    const quiet = { ...layer, priors: [...(SAMPLE_ENDURANCE.priors ?? []), { case: "flood", place: "home", perYear: 0, reach: 1, source: "sample", asOf: "2025-12-01" }] };
    const year = yearShortfall(quiet, "home", { at: AT });
    expect(year.bound).toBe("law");
    expect(year.cases.find((item) => item.case === "flood")?.shortfall.bound).toBe("upper");
    // With a prior, the quake weakens the yearly bound to none, and the flood to upper.
    const prior = (code: string) => ({ case: code, place: "home", perYear: 0.1, reach: 1, source: "sample", asOf: "2025-12-01" });
    expect(yearShortfall({ ...layer, priors: [...(SAMPLE_ENDURANCE.priors ?? []), prior("flood")] }, "home", { at: AT }).bound).toBe("upper");
    expect(yearShortfall({ ...layer, priors: [...(SAMPLE_ENDURANCE.priors ?? []), prior("flood"), prior("quake")] }, "home", { at: AT }).bound).toBe("none");
  });

  it("gives a draw that the query cannot read no part in the bound", () => {
    // The grid cut has no curve and a bound to ignore. The power draw is no read, so the case keeps a law.
    const { duration: _, ...bare } = storm.cuts.find((cut) => cut.part === "grid") ?? storm.cuts[0]!;
    const caseCuts: CaseCuts = { ...storm, cuts: storm.cuts.map((cut) => (cut.part === "grid" ? { ...bare, bound: "none" as const } : cut)) };
    const shortfall = caseShortfall(SAMPLE_ENDURANCE, caseCuts, enduranceOf(SAMPLE_ENDURANCE, caseCuts, { at: AT }));
    expect(shortfall.unread).toEqual(["power.electric"]);
    expect(shortfall.bound).toBe("law");
  });
});
