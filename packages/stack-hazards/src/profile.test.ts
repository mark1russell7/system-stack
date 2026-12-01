import { survivalAt } from "@mark1russell7/system-stack";
import { describe, expect, it } from "vitest";
import { hazardCase, hazardOf } from "./case.ts";
import { HAZARD_LIST } from "./data.ts";
import { HAZARDS_SCHEMA, SUPPLY_PARTS, type HazardList } from "./hazard.ts";
import { caseProfile, NO_BOUND_CURVE, NO_CAUSE_CURVE, NO_REGION_CURVE } from "./profile.ts";

const curve = [[0, 1], [1, 0.5], [2, 0]] as const;
const terms = { by: "An agency", license: "public-domain", terms: "https://data.example.net/terms", checked: "2026-12-01" } as const;
const defined = [{ definition: true, says: "The case stops it." }] as const;
const told = { source: "page", basis: "told", says: "A page tells it." } as const;
const law = { read: true, source: "outages", fit: { family: "exponential", method: "maximum likelihood", count: 9 }, scheme: "test-region", curves: { A: curve } } as const;
const list: HazardList = {
  schema: HAZARDS_SCHEMA,
  sources: {
    page: { id: "page", title: "A page", url: "https://data.example.net/page", ...terms },
    outages: { id: "outages", title: "Outages", url: "https://data.example.net/outages", ...terms, regions: { scheme: "test-region", codes: ["A"] } },
  },
  hazards: [
    {
      case: "infra.power.outage",
      title: "Power outage",
      examined: ["page", "outages"],
      cuts: [
        { part: "power.grid", title: "No power", claims: defined, duration: law },
        { part: "phone.network", title: "No phone", claims: defined, duration: law, share: { low: 0.2, high: 0.6, says: "A page tells the share.", claims: [told] } },
        { part: "road.local", title: "No roads", claims: defined, duration: { read: false, reason: "No source gives the days." } },
        { part: "water.main", title: "No water", claims: defined, duration: { read: false, reason: "none" }, follows: { part: "road.local" } },
      ],
    },
  ],
};
const hazard = list.hazards[0]!;
const region = { scheme: "test-region", code: "A" };
const starts = [0, 0.5, 1, 3];

describe("the profile of a case", () => {
  it("gives the chance that each part is stopped at each start, from the curve of the law", () => {
    const profile = caseProfile(list, hazard, starts, { region });
    expect(profile.case).toBe("infra.power.outage");
    expect(profile.starts).toEqual(starts);
    expect(profile.parts[0]).toEqual({
      part: "power.grid",
      state: "cut",
      title: "No power",
      bound: "law",
      chances: [
        { days: 0, low: 1, high: 1 },
        { days: 0.5, low: 0.75, high: 0.75 },
        { days: 1, low: 0.5, high: 0.5 },
        { days: 3, low: 0, high: 0 },
      ],
    });
  });

  it("multiplies the curve by the ends of the share of the cut", () => {
    const phone = caseProfile(list, hazard, starts, { region }).parts.find((part) => part.part === "phone.network");
    const near = (low: number, high: number) => [expect.closeTo(low, 12), expect.closeTo(high, 12)];
    expect(phone?.state === "cut" ? phone.chances.map((chance) => [chance.low, chance.high]) : undefined).toEqual([near(0.2, 0.6), near(0.15, 0.45), near(0.1, 0.3), near(0, 0)]);
  });

  it("tells no cut for a part that no source names, never a pass, in the order of the reference parts", () => {
    const profile = caseProfile(list, hazard, starts, { region });
    expect(profile.parts.map((part) => part.part)).toEqual(SUPPLY_PARTS.map((part) => part.id));
    expect(profile.parts.find((part) => part.part === "law.order")).toEqual({ part: "law.order", state: "no-cut" });
  });

  it("tells the reason of each cut with no curve", () => {
    const reasons = (options: Parameters<typeof caseProfile>[3]) =>
      caseProfile(list, hazard, starts, options).parts.flatMap((part) => (part.state === "no-law" ? [[part.part, part.reason]] : []));
    expect(reasons({ region })).toEqual([
      ["water.main", NO_CAUSE_CURVE],
      ["road.local", "No source gives the days."],
    ]);
    expect(reasons({ region: { scheme: "test-region", code: "B" } })).toEqual([
      ["power.grid", NO_REGION_CURVE],
      ["water.main", NO_CAUSE_CURVE],
      ["phone.network", NO_REGION_CURVE],
      ["road.local", "No source gives the days."],
    ]);
  });

  it("uses the sampling band of the law for the two ends", () => {
    const band = { low: [[0, 1], [1, 0.3], [2, 0]], high: [[0, 1], [1, 0.7], [2, 0]] } as const;
    const banded: HazardList = { ...list, hazards: [{ ...hazard, cuts: [{ ...hazard.cuts[0]!, duration: { ...law, bands: { A: band } } }] }] };
    const grid = caseProfile(banded, banded.hazards[0]!, [1], { region, parts: [SUPPLY_PARTS[0]!] }).parts[0];
    expect(grid).toEqual({ part: "power.grid", state: "cut", title: "No power", bound: "law", chances: [{ days: 1, low: 0.3, high: 0.7 }] });
  });

  it("gives the low end 0 for a dependent cut with an upper curve, and no read for a curve that is no bound", () => {
    const outage = hazardOf(HAZARD_LIST, "infra.power.outage")!;
    const options = { region: { scheme: "us-state-fips", code: "48" } };
    const cuts = hazardCase(HAZARD_LIST, outage, options).cuts;
    const profile = caseProfile(HAZARD_LIST, outage, [2], options);
    for (const cut of cuts) {
      const part = profile.parts.find((item) => item.part === cut.part);
      if (cut.bound === "none") expect(part).toMatchObject({ state: "no-law", reason: NO_BOUND_CURVE });
      else if (cut.bound === "upper") expect(part).toMatchObject({ state: "cut", bound: "upper", chances: [{ days: 2, low: 0 }] });
      else if (cut.duration !== undefined && cut.band === undefined && cut.share === undefined) {
        const chance = survivalAt(cut.duration, 2);
        expect(part).toMatchObject({ state: "cut", bound: "law", chances: [{ days: 2, low: chance, high: chance }] });
      }
    }
    expect(profile.parts.some((part) => part.state === "cut")).toBe(true);
  });

  it("refuses a start that is not a finite number of days of 0 or more", () => {
    expect(() => caseProfile(list, hazard, [-1])).toThrow(RangeError);
    expect(() => caseProfile(list, hazard, [Number.NaN])).toThrow(RangeError);
  });
});
