import { describe, expect, it } from "vitest";
import type { HazardPrior } from "./priors.ts";
import { hazardFootprints, REGION_AREAS, US_NATION_LAND_AREAS, US_STATE_LAND_AREAS, type RegionAreas } from "./region-areas.ts";

const prior = (id: string, region: string, reach: number): HazardPrior => ({ case: id, place: "home", region, perYear: 1, reach, source: "test", asOf: "2026-12-01" });

describe("the region areas", () => {
  it("give a finite area more than 0 for each state code and the nation", () => {
    expect(Object.keys(US_STATE_LAND_AREAS.km2)).toHaveLength(56);
    for (const table of REGION_AREAS) {
      for (const area of Object.values(table.km2)) expect(Number.isFinite(area) && area > 0).toBe(true);
    }
    // The nation is the sum of the 50 states and the District of Columbia, with no territory.
    const territories = new Set(["60", "66", "69", "72", "78"]);
    const sum = Object.entries(US_STATE_LAND_AREAS.km2).filter(([code]) => !territories.has(code)).reduce((total, [, area]) => total + area, 0);
    expect(US_NATION_LAND_AREAS.km2["US"]).toBeCloseTo(sum, 0);
  });

  it("give the land area of Texas above the land area of Rhode Island", () => {
    expect(US_STATE_LAND_AREAS.km2["48"]!).toBeGreaterThan(600_000);
    expect(US_STATE_LAND_AREAS.km2["44"]!).toBeLessThan(3_000);
  });
});

describe("hazardFootprints", () => {
  const areas: readonly RegionAreas[] = [{ scheme: "s", source: "test", license: "test", asOf: "2026-12-01", method: "test", km2: { "1": 1000 } }];

  it("gives the reach of each prior times the area of its region", () => {
    expect(hazardFootprints([prior("flood", "s:1", 0.002)], areas)).toEqual({ flood: 2 });
  });

  it("leaves out a prior whose region has no area or whose region has no scheme", () => {
    expect(hazardFootprints([prior("flood", "s:2", 0.1), prior("storm", "t:1", 0.1), prior("heat", "1", 0.1)], areas)).toEqual({});
  });

  it("reads the areas of the package by default", () => {
    const footprint = hazardFootprints([prior("outage", "us-state-fips:44", 0.01)])["outage"];
    expect(footprint).toBeCloseTo((US_STATE_LAND_AREAS.km2["44"] ?? 0) * 0.01, 9);
  });
});
