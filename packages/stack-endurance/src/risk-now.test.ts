import { describe, expect, it } from "vitest";
import { enduranceOf } from "./endurance.ts";
import { ENDURANCE_SCHEMA, type CaseCuts, type EnduranceLayer, type Prior, type Survival } from "./layer.ts";
import { riskNow } from "./risk-now.ts";
import { caseShortfall } from "./shortfall.ts";

const AT = "2026-12-01";
const PLACE = "region-a";
// Each cut lasts from 0 to 10 days, with each length the same chance. Thus S(t) = 1 - t / 10.
const EVEN: Survival = [[0, 1], [10, 0]];

// Water 4 L for a drink of 1 L a day at the level life. The food at the level health comes from a shop, with no store.
const dry: CaseCuts = { case: "dry", title: "No water", cuts: [{ part: "main", title: "No water from the main", duration: EVEN, source: "test" }] };
const shut: CaseCuts = { case: "shut", title: "Closed shop", cuts: [{ part: "shop", title: "Closed shop", duration: EVEN, source: "test" }] };
const calm: CaseCuts = { case: "calm", title: "No read", cuts: [{ part: "shop", title: "Closed shop", duration: EVEN, source: "test" }] };
const prior = (id: string, perYear: number, extra: Partial<Prior> = {}): Prior => ({ case: id, place: PLACE, perYear, reach: 0.5, source: "test", asOf: AT, ...extra });
const layer: EnduranceLayer = {
  schema: ENDURANCE_SCHEMA,
  levels: ["life", "health"],
  resources: [{ code: "water", unit: "L" }],
  stores: [{ id: "water", resource: "water", amount: 4 }],
  draws: [
    { need: "drink", level: "life", perDay: 1, supply: "main" },
    { need: "food", level: "health", perDay: 1, supply: "shop" },
  ],
  direct: [{ resource: "water", need: "drink", amount: 1 }],
  cases: [dry, shut, calm],
  priors: [prior("dry", 7.3, { interval: { level: 0.95, low: 3.65, high: 14.6 } }), prior("shut", 1)],
};

/** The shortfall of one event of a case, as the reference of the expected user-days. */
const oneEvent = (caseCuts: CaseCuts) => caseShortfall(layer, caseCuts, enduranceOf(layer, caseCuts, { at: AT }));

describe("riskNow", () => {
  it("gives the events, the chance and the expected user-days of each case from its prior in the window", () => {
    const risk = riskNow(layer, PLACE, { at: AT, days: 7 });
    expect(risk).toMatchObject({ place: PLACE, at: AT, days: 7, unread: ["calm"], unknown: [] });
    const dryRisk = risk.cases.find((item) => item.case === "dry")!;
    // 7.3 events a year, half of them reach the place: 3.65 a year, or 0.07 in 7 days. The interval of the rate gives the range.
    expect(dryRisk.events.value).toBeCloseTo(0.07, 12);
    expect(dryRisk.events.low).toBeCloseTo(0.035, 12);
    expect(dryRisk.events.high).toBeCloseTo(0.14, 12);
    expect(dryRisk.chance.value).toBeCloseTo(1 - Math.exp(-0.07), 12);
    expect(dryRisk).toMatchObject({ basis: "prior", parts: ["main"], live: [], title: "No water" });
    // The water lasts 4 days and the cut lasts up to 10 days: one event gives E[max(0, D - 4)] = 6 * 6 / 20 = 1.8 user-days of life.
    const one = oneEvent(dry);
    expect(one.levels["life"]).toBeCloseTo(1.8, 12);
    expect(dryRisk.shortfall.levels).toEqual(one.levels);
    expect(dryRisk.expected.levels["life"]).toBeCloseTo(0.07 * 1.8, 12);
    expect(dryRisk.expected.low.levels["life"]).toBeCloseTo(0.035 * 1.8, 12);
    expect(dryRisk.expected.high.levels["life"]).toBeCloseTo(0.14 * 1.8, 12);
    // A prior with no interval has the same value at each end.
    const shutRisk = risk.cases.find((item) => item.case === "shut")!;
    expect(shutRisk.events.low).toBe(shutRisk.events.value);
    expect(shutRisk.events.high).toBe(shutRisk.events.value);
  });

  it("puts the case with the largest user-days at the first level first, and sums the cases", () => {
    const risk = riskNow(layer, PLACE, { at: AT, days: 7 });
    // The dry case cuts the drink at the level life, and the closed shop cuts only the food at the level health.
    expect(risk.cases.map((item) => item.case)).toEqual(["dry", "shut"]);
    const life = risk.cases.reduce((total, item) => total + (item.expected.upper["life"] ?? 0), 0);
    const health = risk.cases.reduce((total, item) => total + (item.expected.levels["health"] ?? 0), 0);
    expect(risk.expected.upper["life"]).toBeCloseTo(life, 12);
    expect(risk.expected.levels["health"]).toBeCloseTo(health, 12);
    expect(risk.bound).toBe("law");
  });

  it("raises the chance of a case to its live chance, and takes the largest of two live chances of one case", () => {
    const live = [
      { case: "shut", low: 0.5, high: 1, source: "incident-1" },
      { case: "shut", low: 0.2, high: 0.6, source: "incident-2" },
    ];
    const shutRisk = riskNow(layer, PLACE, { at: AT, days: 7, live }).cases.find((item) => item.case === "shut")!;
    expect(shutRisk).toMatchObject({ basis: "live", live });
    expect(shutRisk.chance).toEqual({ value: 0.75, low: 0.5, high: 1 });
    expect(shutRisk.events).toEqual({ value: 0.75, low: 0.5, high: 1 });
    expect(shutRisk.expected.levels["health"]).toBeCloseTo(0.75 * (oneEvent(shut).levels["health"] ?? 0), 12);
    // The closed shop now has more user-days than the dry case, but at a lower level, so the dry case stays first.
    expect(riskNow(layer, PLACE, { at: AT, days: 7, live }).cases[0]!.case).toBe("dry");
  });

  it("keeps the prior as the basis when a live chance is below the chance of the prior", () => {
    const shutRisk = riskNow(layer, PLACE, { at: AT, days: 365, live: [{ case: "shut", low: 0, high: 0.05, source: "incident-3" }] }).cases.find((item) => item.case === "shut")!;
    // 0.5 events in a year give the chance 1 - exp(-0.5) = 0.39, above the live band.
    expect(shutRisk.basis).toBe("prior");
    expect(shutRisk.chance.value).toBeCloseTo(1 - Math.exp(-0.5), 12);
  });

  it("reads a case with only a live chance, and gives a live chance of an unknown case as no read", () => {
    const live = [
      { case: "calm", low: 1, high: 1, source: "incident-4" },
      { case: "quake", low: 0.1, high: 0.3, source: "incident-5" },
    ];
    const risk = riskNow(layer, PLACE, { at: AT, days: 7, live });
    const calmRisk = risk.cases.find((item) => item.case === "calm")!;
    expect(calmRisk).toMatchObject({ basis: "live", prior: undefined, events: { value: 1, low: 1, high: 1 } });
    expect(calmRisk.expected.levels["health"]).toBeCloseTo(oneEvent(calm).levels["health"] ?? 0, 12);
    expect(risk.unread).toEqual([]);
    expect(risk.unknown).toEqual([live[1]]);
  });

  it("gives no case for a place with no prior and no live chance", () => {
    const risk = riskNow(layer, "region-b", { at: AT, days: 7 });
    expect(risk.cases).toEqual([]);
    expect(risk.unread).toEqual(["dry", "shut", "calm"]);
    expect(risk.expected.levels).toEqual({ life: 0, health: 0 });
  });

  it("refuses a bad window and a bad live band", () => {
    expect(() => riskNow(layer, PLACE, { at: AT, days: 0 })).toThrow(RangeError);
    expect(() => riskNow(layer, PLACE, { at: AT, days: Infinity })).toThrow(RangeError);
    expect(() => riskNow(layer, PLACE, { at: AT, days: 7, live: [{ case: "dry", low: 0.6, high: 0.4, source: "x" }] })).toThrow(RangeError);
    expect(() => riskNow(layer, PLACE, { at: AT, days: 7, live: [{ case: "dry", low: 0, high: 1.2, source: "x" }] })).toThrow(RangeError);
  });
});
