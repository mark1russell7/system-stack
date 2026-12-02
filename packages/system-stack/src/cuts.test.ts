import { describe, expect, it } from "vitest";
import { bandFault, countsFault, CUT_BOUNDS, curveFault, cutBound, holdShare, intervalFault, isCutBound, shareFault, sumsFault, survivalAt, weakestBound, type CaseCuts, type Cut, type DurationCounts } from "./cuts.ts";

describe("the bound of a cut", () => {
  const curve = [
    [0, 1],
    [2, 0],
  ] as const;
  const cut: Cut = { part: "grid", title: "No power", duration: curve, source: "https://data.example.net/outages" };

  it("reads a missing bound as a law, and gives no bound for a cut with no curve", () => {
    expect(cutBound(cut)).toBe("law");
    expect(cutBound({ ...cut, bound: "upper" })).toBe("upper");
    expect(cutBound({ part: "grid", title: "No power", source: "definition", bound: "upper" })).toBeUndefined();
  });

  it("gives the weakest bound of some curves", () => {
    expect(weakestBound([])).toBe("law");
    expect(weakestBound(["law", "law"])).toBe("law");
    expect(weakestBound(["law", "upper"])).toBe("upper");
    expect(weakestBound(["lower", "law"])).toBe("lower");
    expect(weakestBound(["law", "none"])).toBe("none");
    expect(weakestBound(["upper", "lower"])).toBe("none");
    expect(weakestBound(["upper", "upper", "law"])).toBe("upper");
  });

  it("tells each value of CUT_BOUNDS from a bad value", () => {
    expect(CUT_BOUNDS.every((bound) => isCutBound(bound))).toBe(true);
    for (const value of ["exact", "", undefined, 1]) expect(isCutBound(value)).toBe(false);
  });
});

describe("survivalAt", () => {
  const road = [[0, 1], [1, 0.6], [4, 0.2], [10, 0]] as const;
  it("reads a curve at each point, linear between the points, and 0 after the last point", () => {
    expect(survivalAt(road, -1)).toBe(1);
    expect(survivalAt(road, 0)).toBe(1);
    expect(survivalAt(road, 0.5)).toBeCloseTo(0.8, 12);
    for (const [days, chance] of road) expect(survivalAt(road, days)).toBe(chance);
    expect(survivalAt(road, 7)).toBeCloseTo(0.1, 12);
    expect(survivalAt(road, 11)).toBe(0);
  });
  it("gives a chance that does not go up and stays between the chances of the two points around it", () => {
    let last = 1;
    for (let days = 0; days <= 11; days += 0.25) {
      const chance = survivalAt(road, days);
      expect(chance).toBeLessThanOrEqual(last);
      last = chance;
    }
  });
});

describe("holdShare", () => {
  // TEST DATA: a made-up curve of the days of a power cut, with the license `invented`.
  const curve = [
    [0, 1],
    [0.25, 0.5],
    [1, 0],
  ] as const;
  const cut: Cut = { part: "cells", title: "Power outage", duration: curve, source: "law" };
  const hold = { hours: { low: 3, high: 6 }, source: "battery" };

  it("gives the chance that the cut outlasts the run time: the long run time gives the low end", () => {
    expect(holdShare(cut, hold)).toEqual({ low: survivalAt(curve, 6 / 24), high: survivalAt(curve, 3 / 24), source: "battery law" });
    expect(holdShare(cut, { hours: { low: 0, high: 0 }, source: "none" })).toEqual({ low: 1, high: 1, source: "none law" });
    expect(holdShare(cut, { hours: { low: 48, high: 48 }, source: "big" })).toEqual({ low: 0, high: 0, source: "big law" });
  });

  it("keeps only the ends that the bound of the curve holds", () => {
    const share = holdShare(cut, hold)!;
    expect(holdShare({ ...cut, bound: "upper" }, hold)).toEqual({ ...share, low: 0 });
    expect(holdShare({ ...cut, bound: "lower" }, hold)).toEqual({ ...share, high: 1 });
    expect(holdShare({ ...cut, bound: "none" }, hold)).toEqual({ ...share, low: 0, high: 1 });
  });

  it("gives the Fréchet bounds with the share of the cut", () => {
    const held = holdShare(cut, hold)!;
    const share = { low: 0.6, high: 0.9, source: "reports" };
    expect(holdShare({ ...cut, share }, hold)).toEqual({ low: Math.max(0, 0.6 + held.low - 1), high: Math.min(0.9, held.high), source: "battery law reports" });
    expect(holdShare({ ...cut, share: { low: 0, high: 1, source: "s" } }, hold)).toEqual({ low: 0, high: held.high, source: "battery law s" });
  });

  it("gives no share for a cut with no curve or a run time that is not two ordered numbers of 0 or more", () => {
    expect(holdShare({ part: "cells", title: "Power outage", source: "law" }, hold)).toBeUndefined();
    for (const hours of [{ low: 6, high: 3 }, { low: -1, high: 3 }, { low: 0, high: Number.NaN }, { low: 0, high: Number.POSITIVE_INFINITY }]) {
      expect(holdShare(cut, { hours, source: "bad" })).toBeUndefined();
    }
  });

  it("gives a share that passes shareFault, with low <= high", () => {
    for (const bound of CUT_BOUNDS) {
      for (const share of [undefined, { low: 0.2, high: 0.7, source: "s" }]) {
        const result = holdShare({ ...cut, bound, ...(share === undefined ? {} : { share }) }, hold)!;
        expect(shareFault(result)).toBeUndefined();
      }
    }
  });
});

describe("bandFault", () => {
  const curve = [[0, 1], [1, 0.5], [3, 0]] as const;
  it("takes a band with each end on its side of the curve, also with other days", () => {
    expect(bandFault(curve, { low: [[0, 1], [1, 0.4], [3, 0]], high: [[0, 1], [1, 0.6], [2, 0.3], [3, 0]] })).toBeUndefined();
    expect(bandFault(curve, { low: curve, high: curve })).toBeUndefined();
  });

  it("gives the first fault of a band", () => {
    expect(bandFault(curve, { low: [[0, 1], [1, 0.6], [3, 0]], high: curve })).toBe("At 1 days, the low end is above the curve.");
    expect(bandFault(curve, { low: curve, high: [[0, 1], [1, 0.4], [3, 0]] })).toBe("At 1 days, the high end is below the curve.");
    // Between the points of the curve: the low end is below it at 1 day, and above it at 2 days (0.3 against 0.25).
    expect(bandFault(curve, { low: [[0, 1], [1, 0.45], [2, 0.3], [3, 0]], high: [[0, 1], [4, 0]] })).toBe("At 2 days, the low end is above the curve.");
    expect(bandFault(curve, { low: [[0, 1], [1, 0.5]], high: curve })).toBe("The low end: The curve does not end at a chance of 0.");
  });
});

describe("sumsFault", () => {
  // The made-up sample of countsFault: the Greenwood sum is 1/30 from 1 day, 1/6 from 2 days and 2/3 from 4 days.
  const curve = [[0, 1], [1, 5 / 6], [1.5, 5 / 6], [2, 1 / 2], [3, 1 / 2], [4, 1 / 4], [5, 1 / 4], [10, 0]] as const;
  const sums = [0, 1 / 30, 1 / 30, 1 / 6, 1 / 6, 2 / 3, 2 / 3, 2 / 3];

  it("takes one sum of 0 or more for each point, with no decrease, also after a JSON round trip", () => {
    expect(sumsFault(curve, sums)).toBeUndefined();
    const cut: Cut = { part: "grid", title: "No power", duration: curve, sums, source: "test" };
    const copy = JSON.parse(JSON.stringify(cut)) as Cut;
    expect(copy).toEqual(cut);
    expect(sumsFault(copy.duration ?? [], copy.sums ?? [])).toBeUndefined();
    // A float error under the tolerance is not a decrease.
    expect(sumsFault(curve, [0, 1 / 30, 1 / 30 - 1e-15, 1 / 6, 1 / 6, 2 / 3, 2 / 3, 2 / 3])).toBeUndefined();
  });

  it("gives the first fault of the sums", () => {
    expect(sumsFault(curve, sums.slice(1))).toBe("The sums have 7 items, but the curve has 8 points.");
    expect(sumsFault(curve, [0, -1, 0, 0, 0, 0, 0, 0])).toBe("The sum of the point 1 is not a finite number of 0 or more.");
    expect(sumsFault(curve, [0, Infinity, 0, 0, 0, 0, 0, 0])).toBe("The sum of the point 1 is not a finite number of 0 or more.");
    expect(sumsFault(curve, [0.1, ...sums.slice(1)])).toBe("The sum of the point 0 is not 0, but its chance is 1.");
    expect(sumsFault(curve, [0, 1 / 30, 1 / 30, 1 / 6, 1 / 7, 2 / 3, 2 / 3, 2 / 3])).toBe("The sum of the point 4 is less than the sum of the point before it.");
  });
});

describe("countsFault", () => {
  // A made-up sample: events at 1, 2, 2 and 4 days, censored at 3 and 5 days. S = 5/6 at 1, 1/2 at 2 and 1/4 at 4.
  const counts: DurationCounts = { steps: [[1, 6, 1], [2, 5, 2], [4, 2, 1]], last: 5 };
  const curve = [[0, 1], [1, 5 / 6], [1.5, 5 / 6], [2, 1 / 2], [3, 1 / 2], [4, 1 / 4], [5, 1 / 4], [10, 0]] as const;

  it("takes a table that gives the chance of each point of the curve, also after a JSON round trip", () => {
    expect(countsFault(curve, counts)).toBeUndefined();
    const cut: Cut = { part: "grid", title: "No power", duration: curve, counts, source: "test" };
    const copy = JSON.parse(JSON.stringify(cut)) as Cut;
    expect(copy).toEqual(cut);
    expect(countsFault(copy.duration ?? [], copy.counts ?? counts)).toBeUndefined();
    // A table with no events gives the chance 1 up to its last day.
    expect(countsFault([[0, 1], [2, 1], [4, 0]], { steps: [], last: 2 })).toBeUndefined();
  });

  it("gives the first fault of a table", () => {
    expect(countsFault([[0, 1], [1, 5 / 6], [2, 1 / 2], [4, 0.3], [10, 0]], counts)).toBe("At 4 days, the chance of the curve is not the chance of the counts.");
    // After the last observed day, each point has the chance 0.
    expect(countsFault([[0, 1], [1, 5 / 6], [2, 1 / 2], [4, 1 / 4], [6, 1 / 4], [10, 0]], counts)).toBe("At 6 days, the chance of the curve is not the chance of the counts.");
    expect(countsFault(curve, { ...counts, steps: [[1, 6, 1], [1, 5, 2], [4, 2, 1]] })).toBe("The days of the step 1 are not more than 0 and more than the days of the step before it.");
    expect(countsFault(curve, { ...counts, steps: [[1, 6, 1], [2, 6, 2], [4, 2, 1]] })).toBe("The count at risk of the step 1 is not a whole number from 1 to the count that is left after the step before it.");
    expect(countsFault(curve, { ...counts, steps: [[1, 6, 0], [2, 5, 2], [4, 2, 1]] })).toBe("The count of events of the step 0 is not a whole number from 1 to the count at risk.");
    expect(countsFault(curve, { ...counts, last: 3 })).toBe("The last time 3 is not a finite number of days more than 0 and at or after the last step.");
    expect(countsFault([[0, 1], [1, 0.5], [2, 0]], { steps: [[1, 2, 1], [2, 1, 1]], last: 3 })).toBe("No observation is left after the last step, but the last time 3 is after it.");
  });
});

describe("curveFault", () => {
  it("gives the first fault of a curve", () => {
    expect(curveFault([[0, 1], [1, 0]])).toBeUndefined();
    expect(curveFault([])).toBe("The curve does not start at [0, 1].");
    expect(curveFault([[0, 0.9], [1, 0]])).toBe("The curve does not start at [0, 1].");
    expect(curveFault([[0, 1], [0, 0]])).toMatch(/days of the point 1/);
    expect(curveFault([[0, 1], [1, 0.5], [2, 0.6], [3, 0]])).toMatch(/chance of the point 2/);
    expect(curveFault([[0, 1], [1, 0.5]])).toBe("The curve does not end at a chance of 0.");
  });

  it("takes a cut with no curve", () => {
    const storm: CaseCuts = { case: "met.winter.storm", title: "Winter storm", cuts: [{ part: "grid", title: "No power", source: "definition" }] };
    expect(storm.cuts[0]?.duration).toBeUndefined();
  });
});

describe("intervalFault", () => {
  it("takes an interval at a level in (0, 1) with 0 <= low <= high, also with the mean above the high end", () => {
    expect(intervalFault({ level: 0.95, low: 0.2, high: 3 })).toBeUndefined();
    expect(intervalFault({ level: 0.5, low: 0, high: 0 })).toBeUndefined();
  });

  it("gives the first fault of an interval", () => {
    expect(intervalFault({ level: 1, low: 0, high: 1 })).toBe("The level 1 is not in (0, 1).");
    expect(intervalFault({ level: 0.95, low: -1, high: 1 })).toBe("The low end -1 is not a finite count of 0 or more.");
    expect(intervalFault({ level: 0.95, low: 2, high: 1 })).toBe("The high end 1 is not a finite count at or above the low end.");
    expect(intervalFault({ level: 0.95, low: 0, high: Number.POSITIVE_INFINITY })).toBe("The high end Infinity is not a finite count at or above the low end.");
  });
});
