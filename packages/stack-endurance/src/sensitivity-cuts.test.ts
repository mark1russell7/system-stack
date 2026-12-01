import { random } from "@mark1russell7/rigor-generators";
import { greenwoodRead, kaplanMeier, survivalAt, wilson, Z95, type TimeToEvent } from "@mark1russell7/rigor-statistics";
import type { DurationCounts } from "@mark1russell7/system-stack";
import { describe, expect, it } from "vitest";
import { ENDURANCE_SCHEMA, type CaseCuts, type Cut, type EnduranceLayer, type Survival } from "./layer.ts";
import { enduranceSensitivity, SENSITIVITY_RUNS, type SensitivityChance, type SensitivityOptions } from "./sensitivity.ts";
import { eventStop, independentStop, stopCurves, stopCuts, stopRebuild, survivalAt as curveAt, upperStop } from "./shortfall.ts";

// The gate of the interval of a stop of two or more cuts (M2-sensitivity-interval-many). Each name and each value is an example.

const AT = "2026-12-01";

// One store of `amount` units and one draw of 1 unit a day: the days are the amount of the store.
const layerOf = (amount: number): EnduranceLayer => ({
  schema: ENDURANCE_SCHEMA,
  levels: ["first"],
  resources: [{ code: "stock", unit: "u" }],
  stores: [{ id: "tank", resource: "stock", amount }],
  draws: [{ need: "use", level: "first", perDay: 1, supply: "main" }],
  direct: [{ resource: "stock", need: "use", amount: 1 }],
});

// Two cuts of the same part. Each cut stops the supply alone, so the stop is a series of the two: the event curve is the longer cut.
const caseOf = (a: Cut, b: Cut, id = "out"): CaseCuts => ({ case: id, title: "No supply from the main", cuts: [a, b] });

const tankChance = (amount: number, caseCuts: CaseCuts, step: number, options: Partial<SensitivityOptions> = {}): SensitivityChance | undefined =>
  enduranceSensitivity(layerOf(amount), caseCuts, { at: AT, step, ...options }).inputs.find((input) => input.id === "store:tank")?.needs[0]?.chance;

describe("the interval of the change of the chance for a stop of two cuts", () => {
  // Cut A is the longer cut at each point, so the event curve is the curve of A. The sums are near those of 100 subjects.
  const curveA: Survival = [[0, 1], [2, 0.8], [4, 0.5], [6, 0.2], [8, 0]];
  const sumsA = [0, 0.0025, 0.01, 0.04, 0.04];
  const curveB: Survival = [[0, 1], [2, 0.6], [4, 0.3], [6, 0.1], [8, 0]];
  const sumsB = [0, 0.0067, 0.0233, 0.09, 0.09];
  const cutOf = (duration: Survival, sums: readonly number[]): Cut => ({ part: "main", title: "No supply", duration, sums, source: "test" });
  const two = (scale = 1, id?: string): CaseCuts => caseOf(cutOf(curveA, sumsA.map((sum) => sum * scale)), cutOf(curveB, sumsB.map((sum) => sum * scale)), id);
  // The delta method of cut A alone. From day 3 to day 5, the change is S(3) - S(5) = (S(2) - S(6)) / 2, because S(4) cancels.
  // Var = (S(2)^2 V(2) + S(6)^2 V(6) - 2 S(2) S(6) V(2)) / 4 = (0.0016 + 0.0016 - 0.0008) / 4 = 0.0006.
  const seA = Math.sqrt(0.0006);

  it("uses the two cuts, and gives the hand-computed change of the event curve", () => {
    expect(stopCuts(two(), layerOf(3).draws[0]!)).toEqual([0, 1]);
    const chance = tankChance(3, two(), 2);
    // The event curve is A: S(3) = 0.65 and S(5) = 0.35. The change of the chance is 0.65 - 0.35 = 0.3.
    expect(chance?.before.event).toBeCloseTo(0.35, 12);
    expect(chance?.after.event).toBeCloseTo(0.65, 12);
    expect(chance?.change.event).toBeCloseTo(0.3, 12);
    // The one-cut path of cut A alone gives the delta interval. Its se is the hand value.
    const alone = tankChance(3, { ...two(), cuts: [cutOf(curveA, sumsA)] }, 2);
    expect(alone?.interval?.se).toBeCloseTo(seA, 12);
    expect(alone?.interval?.runs).toBeUndefined();
  });

  it("holds the point value, is near the delta interval of the longer cut, and has the default runs", () => {
    const interval = tankChance(3, two(), 2)?.interval;
    expect(interval?.runs).toBe(SENSITIVITY_RUNS);
    expect(interval?.low).toBeLessThan(0.3);
    expect(interval?.high).toBeGreaterThan(0.3);
    // Cut B is far below cut A, so the width is near the width of the delta interval of A: 2 * 1.96 * 0.0245 = 0.096.
    const width = (interval?.high ?? 0) - (interval?.low ?? 0);
    expect(width).toBeGreaterThan((2 * Z95 * seA) / 1.5);
    expect(width).toBeLessThan(2 * Z95 * seA * 1.5);
    expect(interval?.se).toBeCloseTo(width / (2 * Z95), 12);
    // A sanity limit by hand: the change of the event curve is between 0 and S(3) of the longer cut, so the ends are too.
    expect(interval?.low).toBeGreaterThanOrEqual(0);
    expect(interval?.high).toBeLessThanOrEqual(0.65);
  });

  it("is deterministic for a seed, and the seed comes from the case, the need and the input", () => {
    const first = tankChance(3, two(), 2, { runs: 300 })?.interval;
    expect(tankChance(3, two(), 2, { runs: 300 })?.interval).toEqual(first);
    const other = tankChance(3, two(1, "other"), 2, { runs: 300 })?.interval;
    expect(other).not.toEqual(first);
    expect(other?.runs).toBe(300);
  });

  it("narrows when the sums shrink", () => {
    const wide = tankChance(3, two(), 2)?.interval;
    const narrow = tankChance(3, two(1 / 4), 2)?.interval;
    const widthOf = (interval: typeof wide): number => (interval?.high ?? 0) - (interval?.low ?? 0);
    // A quarter of the sums gives half the standard error.
    expect(widthOf(narrow)).toBeLessThan(0.7 * widthOf(wide));
    expect(widthOf(narrow)).toBeGreaterThan(0.3 * widthOf(wide));
    expect(narrow?.low).toBeLessThan(0.3);
    expect(narrow?.high).toBeGreaterThan(0.3);
  });

  it("gives 0 to 0 when the days do not change in the horizon, and clamps a change down", () => {
    // With a horizon of 2 days, the draw lasts before and after the step for certain.
    expect(tankChance(3, two(), 2, { horizon: 2 })?.interval).toEqual({ se: 0, low: 0, high: 0, runs: SENSITIVITY_RUNS });
    // The draw input takes off half of the draw: 3 days become 6 days. The interval is in 0 to 1.
    const draw = enduranceSensitivity(layerOf(3), two(), { at: AT, step: 2 }).inputs.find((input) => input.id === "draw:use")?.needs[0]?.chance;
    expect(draw?.change.event).toBeCloseTo(0.8 - 0.35, 12);
    expect(draw?.interval?.low).toBeGreaterThanOrEqual(0);
    expect(draw?.interval?.high).toBeLessThanOrEqual(1);
  });

  it("makes the curves of the stop again from other curves of the used cuts (stopRebuild)", () => {
    const draw = layerOf(3).draws[0]!;
    const rebuild = stopRebuild(two(), draw);
    expect(rebuild?.used).toEqual([0, 1]);
    expect(rebuild?.curves).toEqual(stopCurves(two(), draw));
    expect(rebuild?.curvesWith([curveA, curveB])).toEqual(rebuild?.curves);
    // With the curves of the two cuts swapped, the event curve is the same: it is the longer cut at each time.
    expect(rebuild?.eventWith([curveB, curveA])).toEqual(rebuild?.curves.event);
    const shorter: Survival = [[0, 1], [2, 0.5], [4, 0.2], [6, 0.05], [8, 0]];
    expect(rebuild?.eventWith([shorter, curveB])).toEqual(stopCurves(caseOf(cutOf(shorter, sumsA), cutOf(curveB, sumsB)), draw)?.event);
    expect(rebuild?.curvesWith([shorter, curveB])).toEqual(stopCurves(caseOf(cutOf(shorter, sumsA), cutOf(curveB, sumsB)), draw));
  });

  it("gives an interval for each curve of the stop from one bootstrap (M2-interval-independent-upper)", () => {
    const chance = tankChance(3, two(), 2);
    const intervals = chance?.intervals;
    expect(intervals?.event).toEqual(chance?.interval);
    // Each cut stops the supply alone. Independent: 1 - (1 - A)(1 - B). Upper: min(1, A + B).
    // Independent: S(3) = 1 - 0.35 * 0.55 = 0.8075 and S(5) = 1 - 0.65 * 0.8 = 0.48, so the change is 0.3275.
    // The stop reads the product on a fine grid, so the match is to 5 places.
    expect(chance?.change.independent).toBeCloseTo(0.3275, 5);
    // Upper: S(3) = min(1, 0.65 + 0.45) = 1 and S(5) = 0.35 + 0.2 = 0.55, so the change is 0.45.
    expect(chance?.change.upper).toBeCloseTo(0.45, 12);
    for (const curve of ["event", "independent", "upper"] as const) {
      const interval = intervals?.[curve];
      expect(interval?.runs).toBe(SENSITIVITY_RUNS);
      expect(interval?.low).toBeLessThan(chance?.change[curve] ?? Number.NaN);
      expect(interval?.high).toBeGreaterThan(chance?.change[curve] ?? Number.NaN);
      expect(interval?.low).toBeGreaterThanOrEqual(0);
      expect(interval?.high).toBeLessThanOrEqual(1);
      expect(interval?.se).toBeCloseTo(((interval?.high ?? 0) - (interval?.low ?? 0)) / (2 * Z95), 12);
    }
    // The independent change uses both cuts, so its interval differs from the event interval.
    expect(intervals?.independent).not.toEqual(intervals?.event);
    // The same query gives the same three intervals.
    expect(tankChance(3, two(), 2)?.intervals).toEqual(intervals);
  });

  it("gives three equal intervals for one cut, and three intervals of 0 to 0 when the days do not change", () => {
    const alone = tankChance(3, { ...two(), cuts: [cutOf(curveA, sumsA)] }, 2);
    expect(alone?.intervals).toEqual({ event: alone?.interval, independent: alone?.interval, upper: alone?.interval });
    const none = { se: 0, low: 0, high: 0, runs: SENSITIVITY_RUNS };
    expect(tankChance(3, two(), 2, { horizon: 2 })?.intervals).toEqual({ event: none, independent: none, upper: none });
  });

  it("has no interval when one cut has no sums and no counts, and refuses bad runs", () => {
    const { sums: _, ...bare } = cutOf(curveB, sumsB);
    expect(tankChance(3, caseOf(cutOf(curveA, sumsA), bare), 2)?.interval).toBeUndefined();
    expect(tankChance(3, caseOf(cutOf(curveA, sumsA), bare), 2)?.intervals).toBeUndefined();
    expect(() => tankChance(3, two(), 2, { runs: 0 })).toThrow(RangeError);
    expect(() => tankChance(3, two(), 2, { runs: 2.5 })).toThrow(RangeError);
  });
});

describe("the coverage of the interval of a stop of two cuts", () => {
  // Each sample: two cuts of 150 subjects, with true exponential durations and exponential censoring (rate 0.05 a day).
  // The interval of the change from day 2 to day 4 must hold the true change.
  const SUBJECTS = 150;
  const SAMPLES = 200;
  const RUNS = 400;
  const GRID = [1, 2, 3, 4, 6, 9, 13];

  /** The cut of a sample: the Kaplan-Meier estimate read at the grid, with its sums or its counts. */
  function sampleCut(rate: number, seed: string, withCounts: boolean): Cut {
    const r = random(seed);
    const observations: TimeToEvent[] = Array.from({ length: SUBJECTS }, () => {
      const time = -Math.log(1 - r.next()) / rate;
      const censor = -Math.log(1 - r.next()) / 0.05;
      return time <= censor ? { time } : { time: censor, censored: true };
    });
    const estimate = kaplanMeier(observations);
    const days = GRID.filter((day) => day < estimate.last);
    const points: [number, number][] = [[0, 1], ...days.map((day): [number, number] => [day, survivalAt(estimate, day) ?? 0])];
    points.push([estimate.last, survivalAt(estimate, estimate.last) ?? 0], [2 * estimate.last, 0]);
    if (withCounts) {
      const counts: DurationCounts = { steps: estimate.steps.map((step) => [step.time, step.atRisk, step.events] as const), last: estimate.last };
      return { part: "main", title: "No supply", duration: points, counts, source: "test" };
    }
    const total = greenwoodRead(estimate, estimate.last)?.sum ?? 0;
    const sums = points.map(([day]) => (day > estimate.last ? total : (greenwoodRead(estimate, day)?.sum ?? total)));
    return { part: "main", title: "No supply", duration: points, sums, source: "test" };
  }

  /** The count of samples whose interval holds the true change, for each curve of the stop. Each cut stops the supply alone. */
  function coverage(rates: readonly [number, number], prefix: string): Record<"event" | "independent" | "upper", number> {
    // The true event curve from the true curves through the same shortfall function, on a fine grid.
    const trueCurve = (rate: number): Survival => [...Array.from({ length: 401 }, (_, index): [number, number] => [index / 10, Math.exp(-rate * (index / 10))]), [1000, 0]];
    const curves = rates.map(trueCurve);
    const truth = eventStop(curves, (cuts) => cuts.length > 0);
    const changeOf = (curve: Survival): number => 1 - curveAt(curve, 4) - (1 - curveAt(curve, 2));
    const trueChange = changeOf(truth);
    const slow = Math.min(...rates);
    expect(trueChange).toBeCloseTo(Math.exp(-2 * slow) - Math.exp(-4 * slow), 12);
    // Each cut stops the supply alone, so the minimal sets are [0] and [1].
    const sets = [[0], [1]];
    const trueChanges = { event: trueChange, independent: changeOf(independentStop(curves, sets)!), upper: changeOf(upperStop(curves, sets)) };
    const held = { event: 0, independent: 0, upper: 0 };
    for (let sample = 0; sample < SAMPLES; sample += 1) {
      const caseCuts = caseOf(sampleCut(rates[0], `${prefix}a${String(sample)}`, sample % 2 === 0), sampleCut(rates[1], `${prefix}b${String(sample)}`, sample % 2 === 1), `sample-${String(sample)}`);
      const intervals = tankChance(2, caseCuts, 2, { runs: RUNS })?.intervals;
      expect(intervals?.event.runs).toBe(RUNS);
      for (const curve of ["event", "independent", "upper"] as const) {
        const interval = intervals?.[curve];
        if (interval !== undefined && interval.low <= trueChanges[curve] && trueChanges[curve] <= interval.high) held[curve] += 1;
      }
    }
    for (const curve of ["event", "independent", "upper"] as const) {
      const band = wilson(held[curve], SAMPLES);
      console.info(`${prefix || "apart"}: ${curve} coverage ${String(held[curve])}/${String(SAMPLES)}, Wilson ${band.low.toFixed(3)} to ${band.high.toFixed(3)}`);
    }
    return held;
  }

  /** The gate: the Wilson interval of the coverage meets the band 0.92 to 0.98 around 0.95. */
  const gate = (held: number): void => {
    const band = wilson(held, SAMPLES);
    expect(band.high).toBeGreaterThanOrEqual(0.92);
    expect(band.low).toBeLessThanOrEqual(0.98);
  };

  it("holds the true change in about 95% of the samples for two different cuts (Wilson gate)", () => {
    // Rates 0.25 and 0.4 a day, so the event curve has no kink. The true upper sum at day 2 is 1.056, near the cap of 1.
    // On 2026-11-30, with percentile intervals (0.8.33), the counts were 188, 185 and 188 of 200.
    // With the bias correction (0.8.34), they were 186, 188 and 183. On 400 samples the upper count was 368 (Wilson 0.889 to 0.943).
    // With the interval of the upper curve from its terms before the cap (0.8.36), they are 186, 188 and 193 (387 of 400).
    const held = coverage([0.25, 0.4], "");
    for (const curve of ["event", "independent", "upper"] as const) gate(held[curve]);
  }, 120_000);

  it("holds the true change near 95% at the kink of two equal cuts, with the bias correction (M2-interval-kink)", () => {
    // Two cuts with the same rate, 0.3 a day: the event curve is the longer of two equal curves, a kink of the maximum.
    // The seeds differ from the gate above, so the two cuts of a sample differ.
    // On 2026-11-30, with the bias correction, the counts were 193, 192 and 188 of 200 (event, independent, upper).
    // With 0.8.36, they are 193, 192 and 192.
    const held = coverage([0.3, 0.3], "kink-");
    for (const curve of ["event", "independent", "upper"] as const) gate(held[curve]);
  }, 120_000);

  it("holds the true change of the upper curve near 95% where its cap starts (M2-interval-kink-residual)", () => {
    // Rates 0.25 and 0.4664 a day: the true upper sum at day 2 is exp(-0.5) + exp(-0.9328) = 1.0000, so the cap of 1 starts there.
    // A percentile interval of the capped change held the truth in 356 of 400 samples, with 37 misses low.
    // From the intervals of the terms before the cap (0.8.36), the counts are 192, 187 and 190 of 200 (387 of 400 for the upper curve).
    const held = coverage([0.25, 0.4664], "edge-");
    for (const curve of ["event", "independent", "upper"] as const) gate(held[curve]);
  }, 120_000);
});
