import { describe, expect, it } from "vitest";
import { bestEndurance } from "./best.ts";
import { checkEndurance } from "./check.ts";
import { enduranceOf, SEASON_HORIZON_DAYS, sowDays } from "./endurance.ts";
import { jointDays } from "./joint.ts";
import { ENDURANCE_SCHEMA, type CaseCuts, type Converter, type EnduranceLayer, type Survival } from "./layer.ts";
import { parseEndurance } from "./schema.ts";
import { caseShortfall, heldTail, stopCurves, tailDays, yearShortfall } from "./shortfall.ts";

// A made-up garden (M2-grow). Each name and each value is an example, not a cited yield.
// The cans give 60000 kcal at 2000 kcal a day: 30 days. Each harvest gives 10 runs x 3 kg x 800 kcal = 24000 kcal: 12 days.
// From 2026-12-01, the sow days are 2027-04-15 (day 135) and 2028-04-15 (day 501). The harvests come 100 days later.

const AT = "2026-12-01";
const ROAD: Survival = [
  [0, 1],
  [400, 0],
];

const grow: Converter = {
  id: "potato-bed",
  device: "garden",
  takes: [{ resource: "seed.potato", amount: 0.25 }],
  gives: { resource: "food.potato", amount: 3 },
  season: { from: "04-15", to: "05-31", delayDays: 100, runs: 10 },
};

function garden(seed = 10, converter: Converter = grow): EnduranceLayer {
  return {
    schema: ENDURANCE_SCHEMA,
    levels: ["life"],
    resources: [
      { code: "food.ready", unit: "kcal" },
      { code: "food.potato", unit: "kg" },
      { code: "seed.potato", unit: "kg" },
    ],
    stores: [
      { id: "cans", resource: "food.ready", amount: 60_000 },
      { id: "seed", resource: "seed.potato", amount: seed },
    ],
    draws: [{ need: "food.energy", level: "life", perDay: 2000, supply: "road" }],
    direct: [
      { resource: "food.ready", need: "food.energy", amount: 1 },
      { resource: "food.potato", need: "food.energy", amount: 800 },
    ],
    converters: [converter],
    cases: [{ case: "closed", title: "Closed road", cuts: [{ part: "road", title: "Closed road", duration: ROAD, source: "a test input" }] }],
    priors: [{ case: "closed", place: "home", perYear: 1, reach: 1, source: "a test input", asOf: "2026-01-01" }],
  };
}

const closed = (layer: EnduranceLayer): CaseCuts => layer.cases?.[0] as CaseCuts;

describe("sowDays", () => {
  it("gives the first day of the window of each year on the start or after it", () => {
    expect(sowDays(grow.season!, AT, SEASON_HORIZON_DAYS)).toEqual([135, 501]);
    // A start in the window sows on the first day of the event.
    expect(sowDays(grow.season!, "2027-05-01", SEASON_HORIZON_DAYS)).toEqual([0, 350, 715]);
    expect(sowDays(grow.season!, "2027-06-01", 100)).toEqual([]);
  });

  it("reads a window across the end of the year, and a year with no day of the window", () => {
    expect(sowDays({ from: "11-01", to: "02-28" }, "2027-01-10", 400)).toEqual([0, 295]);
    expect(sowDays({ from: "02-29", to: "03-01" }, "2027-01-01", 800)).toEqual([424]);
  });

  it("refuses a bad horizon and a bad start", () => {
    expect(() => sowDays(grow.season!, AT, 0)).toThrow(RangeError);
    expect(() => sowDays(grow.season!, "tomorrow", 10)).toThrow(RangeError);
  });
});

describe("enduranceOf with a season", () => {
  it("stops the draw when the stores end, and feeds it again at each harvest", () => {
    const result = enduranceOf(garden(), closed(garden()), { at: AT });
    const held = result.needs["food.energy"];
    expect(held?.days).toBeCloseTo(30, 6);
    expect(held?.atHorizon).toBeUndefined();
    expect(held?.again?.length).toBe(2);
    expect(held?.again?.[0]?.from).toBe(235);
    expect(held?.again?.[0]?.to).toBeCloseTo(247, 6);
    expect(held?.again?.[1]?.from).toBe(601);
    expect(held?.again?.[1]?.to).toBeCloseTo(613, 6);
    expect(held?.takes["food.ready"]).toBeCloseTo(60_000, 3);
    expect(held?.takes["food.potato"]).toBeCloseTo(60, 6);
    expect(result.harvests).toEqual([
      { converter: "potato-bed", sow: 135, day: 235, runs: 10, resource: "food.potato", amount: 30 },
      { converter: "potato-bed", sow: 501, day: 601, runs: 10, resource: "food.potato", amount: 30 },
    ]);
  });

  it("gives a sowing fewer runs when the seed is short", () => {
    const result = enduranceOf(garden(3), closed(garden(3)), { at: AT });
    expect(result.harvests?.map((harvest) => harvest.runs)).toEqual([10, 2]);
    expect(result.needs["food.energy"]?.again?.[1]?.to).toBeCloseTo(601 + 2.4, 6);
  });

  it("holds the draw to the horizon when the harvests feed it with no gap", () => {
    const big: Converter = { ...grow, gives: { resource: "food.potato", amount: 300 } };
    const layer = garden(10, big);
    const near = { ...layer, stores: layer.stores.map((store) => (store.id === "cans" ? { ...store, amount: 2000 * 240 } : store)) };
    const held = enduranceOf(near, closed(near), { at: AT }).needs["food.energy"];
    expect(held?.days).toBe(SEASON_HORIZON_DAYS);
    expect(held?.atHorizon).toBe(true);
    expect(held?.again).toBeUndefined();
  });

  it("reads the sowings and the harvests up to the horizon only", () => {
    const result = enduranceOf(garden(), closed(garden()), { at: AT, horizon: 240 });
    expect(result.harvests?.map((harvest) => harvest.sow)).toEqual([135]);
    expect(result.needs["food.energy"]?.again).toEqual([{ from: 235, to: 240 }]);
    expect(() => enduranceOf(garden(), closed(garden()), { at: AT, horizon: 0 })).toThrow(RangeError);
  });

  it("moves the sow days with the start of the event, and keeps the stores at the date of the query", () => {
    const result = enduranceOf(garden(), closed(garden()), { at: AT, start: "2027-05-01" });
    expect(result.harvests?.map((harvest) => harvest.day)).toEqual([100, 450, 815]);
    expect(result.needs["food.energy"]?.days).toBeCloseTo(30, 6);
  });

  it("gives no harvest when the device of the season is down", () => {
    const result = enduranceOf(garden(), closed(garden()), { at: AT, down: ["garden"] });
    expect(result.harvests).toBeUndefined();
    expect(result.needs["food.energy"]?.days).toBeCloseTo(30, 6);
    expect(result.needs["food.energy"]?.again).toBeUndefined();
  });

});

describe("the linear programs of the share with a season (M2-grow-share)", () => {
  const spans = (again: readonly { from: number; to: number }[] | undefined): number[][] => (again ?? []).map(({ from, to }) => [from, Number(to.toFixed(6))]);

  it("gives one draw the days and the spans of enduranceOf", () => {
    for (const layer of [garden(), garden(0, { ...grow, takes: [{ resource: "food.potato", amount: 0.25 }] })]) {
      const seeded: EnduranceLayer = { ...layer, stores: [...layer.stores, { id: "seed-potatoes", resource: "food.potato", amount: 2.5 }] };
      const sweep = enduranceOf(seeded, closed(seeded), { at: AT });
      const best = bestEndurance(seeded, closed(seeded), { at: AT });
      const held = best.needs["food.energy"];
      expect(held?.days).toBeCloseTo(sweep.needs["food.energy"]!.days, 6);
      expect(spans(held?.again)).toEqual(spans(sweep.needs["food.energy"]?.again));
      expect(best.harvests).toEqual(sweep.harvests);
    }
  });

  it("does not add a harvest that comes after the stop", () => {
    // The cans give 30 days. A program over the totals of one span adds the two harvests: 54 days. The harvests come on days 235 and 601.
    const layer = garden();
    const joint = jointDays(layer, closed(layer), { at: AT }, ["food.energy"]);
    expect(joint.days).toBeCloseTo(30, 6);
    expect(joint.binding).toEqual(["food.ready"]);
    expect(joint.takes["food.energy"]).toEqual({ "food.ready": 60_000 });
  });

  it("adds a harvest that comes before the stop", () => {
    // 600000 kcal give 300 days. The harvest of day 235 adds 12 days, and the harvest of day 601 comes after the stop.
    const base = garden();
    const layer: EnduranceLayer = { ...base, stores: [{ id: "cans", resource: "food.ready", amount: 600_000 }, { id: "seed", resource: "seed.potato", amount: 10 }] };
    const sweep = enduranceOf(layer, closed(layer), { at: AT }).needs["food.energy"];
    expect(sweep?.days).toBeCloseTo(312, 6);
    expect(jointDays(layer, closed(layer), { at: AT }, ["food.energy"]).days).toBeCloseTo(312, 6);
    const held = bestEndurance(layer, closed(layer), { at: AT }).needs["food.energy"];
    expect(held?.days).toBeCloseTo(312, 6);
    expect(spans(held?.again)).toEqual([[601, 613]]);
  });

  it("shares the stores and each harvest that spoils between two draws of one level", () => {
    // Two draws of the level life take the cans and the potatoes. The take order gives 30 days and 0 days. The leximin share gives 20 days to each.
    // Each harvest spoils 5 days after its day, and the two draws eat 18.75 kg of its 30 kg in these 5 days.
    const keeps: Converter = { ...grow, season: { ...grow.season!, shelfDays: 5 } };
    const base = garden(10, keeps);
    const layer: EnduranceLayer = {
      ...base,
      resources: [...base.resources, { code: "pet.food", unit: "kcal" }],
      draws: [...base.draws, { need: "pet.food", level: "life", perDay: 1000, supply: "road" }],
      direct: [...(base.direct ?? []), { resource: "food.ready", need: "pet.food", amount: 1 }, { resource: "food.potato", need: "pet.food", amount: 800 }],
    };
    const best = bestEndurance(layer, closed(layer), { at: AT });
    for (const need of ["food.energy", "pet.food"]) {
      expect(best.needs[need]?.days).toBeCloseTo(20, 6);
      expect(spans(best.needs[need]?.again)).toEqual([[235, 240], [601, 606]]);
      expect(best.needs[need]?.binding).toEqual(["food.ready"]);
    }
    expect(best.needs["food.energy"]?.takes["food.ready"]).toBeCloseTo(40_000, 6);
    expect(best.needs["food.energy"]?.takes["food.potato"]).toBeCloseTo(25, 6);
    expect(best.needs["pet.food"]?.takes["food.potato"]).toBeCloseTo(12.5, 6);
    expect(jointDays(layer, closed(layer), { at: AT }, ["food.energy", "pet.food"]).days).toBeCloseTo(20, 6);
  });

  it("feeds each harvest in the order of its day, also when two delays change the order", () => {
    const early: Converter = { ...grow, id: "early-bed", season: { from: "05-01", to: "05-31", delayDays: 30, runs: 10 } };
    const layer: EnduranceLayer = { ...garden(10), converters: [grow, early] };
    const again = bestEndurance(layer, closed(layer), { at: AT }).needs["food.energy"]?.again;
    expect(spans(again).slice(0, 2)).toEqual([[181, 193], [235, 247]]);
  });

  it("gives turns on one stove to two draws after their stops", () => {
    // Each draw cooks the potatoes on one stove of 4 runs a day. In a span after the stops, the draws take turns: their spans do not overlap.
    const keeps: Converter = { ...grow, season: { ...grow.season!, shelfDays: 5 } };
    const cook = (id: string, need: string): Converter => ({ id, device: "stove", perDay: 4, takes: [{ resource: "food.potato", amount: 1 }], gives: { need, amount: 800 } });
    const base = garden(10, keeps);
    const layer: EnduranceLayer = {
      ...base,
      resources: [...base.resources, { code: "pet.food", unit: "kcal" }],
      draws: [...base.draws, { need: "pet.food", level: "life", perDay: 1000, supply: "road" }],
      direct: [{ resource: "food.ready", need: "food.energy", amount: 1 }, { resource: "food.ready", need: "pet.food", amount: 1 }],
      converters: [keeps, cook("stove-people", "food.energy"), cook("stove-pet", "pet.food")],
    };
    const best = bestEndurance(layer, closed(layer), { at: AT });
    const all = ["food.energy", "pet.food"].flatMap((need) => spans(best.needs[need]?.again)).sort((a, b) => a[0]! - b[0]!);
    for (let index = 1; index < all.length; index += 1) expect(all[index]![0]!).toBeGreaterThanOrEqual(all[index - 1]![1]! - 1e-9);
    const inFirst = all.filter(([from]) => from! < 240).reduce((sum, [from, to]) => sum + to! - from!, 0);
    expect(inFirst).toBeCloseTo(5, 6);
  });

  describe("a draw with a shared device in the take order (M2-grow-share-sweep)", () => {
    // Two cooks on one stove: a boil of 4 runs a day and a bake of 2 runs a day with a better yield. The potatoes need a cook.
    const stove = (id: string, perDay: number, amount: number, need = "food.energy"): Converter => ({ id, device: "stove", perDay, takes: [{ resource: "food.potato", amount: 1 }], gives: { need, amount } });
    const cooked = (draws: EnduranceLayer["draws"], levels: readonly string[], converters: readonly Converter[]): EnduranceLayer => {
      const base = garden();
      return { ...base, levels: [...levels], draws, direct: (base.direct ?? []).filter((use) => use.resource === "food.ready"), converters: [grow, ...converters] };
    };

    it("gives one draw the days and the spans of bestEndurance", () => {
      const layer = cooked(garden().draws, ["life"], [stove("boil", 4, 800), stove("bake", 2, 900)]);
      const sweep = enduranceOf(layer, closed(layer), { at: AT }).needs["food.energy"];
      const best = bestEndurance(layer, closed(layer), { at: AT }).needs["food.energy"];
      expect(sweep?.days).toBeCloseTo(30, 6);
      expect(sweep?.days).toBeCloseTo(best!.days, 6);
      expect(spans(sweep?.again)).toEqual(spans(best?.again));
      expect(spans(sweep?.again).length).toBeGreaterThan(0);
      expect(sweep?.takes["food.potato"]).toBeCloseTo(best!.takes["food.potato"]!, 6);
    });

    it("gives the higher draw the days of bestEndurance, and the lower draw no more days than bestEndurance", () => {
      const draws: EnduranceLayer["draws"] = [...garden().draws, { need: "pet.food", level: "comfort", perDay: 500, supply: "road" }];
      const base = cooked(draws, ["life", "comfort"], [stove("boil", 4, 800), stove("bake", 2, 900), stove("pet-boil", 4, 800, "pet.food")]);
      const layer: EnduranceLayer = { ...base, resources: [...base.resources, { code: "pet.food", unit: "kcal" }], direct: [...(base.direct ?? []), { resource: "food.ready", need: "pet.food", amount: 1 }] };
      const sweep = enduranceOf(layer, closed(layer), { at: AT }).needs;
      const best = bestEndurance(layer, closed(layer), { at: AT }).needs;
      expect(sweep["food.energy"]?.days).toBeCloseTo(best["food.energy"]!.days, 6);
      expect(spans(sweep["food.energy"]?.again)).toEqual(spans(best["food.energy"]?.again));
      expect(sweep["pet.food"]?.days).toBeLessThanOrEqual(best["pet.food"]!.days + 1e-9);
      const fed = (again: readonly { from: number; to: number }[] | undefined): number => (again ?? []).reduce((sum, span) => sum + span.to - span.from, 0);
      expect(fed(sweep["pet.food"]?.again)).toBeLessThanOrEqual(fed(best["pet.food"]?.again) + 1e-9);
    });
  });

  it("holds the horizon at most", () => {
    const base = garden();
    const layer: EnduranceLayer = { ...base, stores: [{ id: "cans", resource: "food.ready", amount: 6_000_000 }, { id: "seed", resource: "seed.potato", amount: 10 }] };
    const joint = jointDays(layer, closed(layer), { at: AT, horizon: 100 }, ["food.energy"]);
    expect(joint.days).toBe(100);
    expect(joint.atHorizon).toBe(true);
    const held = bestEndurance(layer, closed(layer), { at: AT, horizon: 100 }).needs["food.energy"];
    expect(held?.days).toBe(100);
    expect(held?.atHorizon).toBe(true);
  });
});

describe("seed from a harvest, and a harvest that spoils (M2-grow-seed)", () => {
  it("sows year 2 with seed from the harvest of year 1", () => {
    // The bed takes its own harvest as seed. The store of 2.5 kg gives the 10 runs of year 1 only.
    const own: Converter = { ...grow, takes: [{ resource: "food.potato", amount: 0.25 }] };
    const base = garden(0, own);
    const layer: EnduranceLayer = { ...base, stores: [...base.stores, { id: "seed-potatoes", resource: "food.potato", amount: 2.5 }] };
    const result = enduranceOf(layer, closed(layer), { at: AT });
    expect(result.harvests?.map((harvest) => harvest.runs)).toEqual([10, 10]);
    // The draw gets the 27.5 kg that the sowing of year 2 leaves: 22000 kcal, 11 days.
    const again = result.needs["food.energy"]?.again;
    expect(again?.[0]?.from).toBe(235);
    expect(again?.[0]?.to).toBeCloseTo(246, 6);
    expect(again?.[1]?.to).toBeCloseTo(613, 6);
  });

  it("spoils the rest of a harvest on its spoil day", () => {
    const keeps: Converter = { ...grow, season: { ...grow.season!, shelfDays: 5 } };
    const layer = garden(10, keeps);
    const result = enduranceOf(layer, closed(layer), { at: AT });
    const held = result.needs["food.energy"];
    // The draw eats 2.5 kg a day for 5 days of each harvest: 12.5 kg. The other 17.5 kg spoil.
    expect(held?.again?.[0]).toEqual({ from: 235, to: 240 });
    expect(held?.again?.[1]).toEqual({ from: 601, to: 606 });
    expect(held?.takes["food.potato"]).toBeCloseTo(25, 6);
    expect(held?.spoiled?.["food.potato"]).toBeCloseTo(35, 6);
    expect(result.harvests?.map((harvest) => harvest.spoils)).toEqual([240, 606]);
  });

  it("takes the lot that spoils first before a store", () => {
    // From 2027-04-15, the bed sows on day 0, and the harvest of 30 kg comes on day 10 and spoils on day 15.
    const quick: Converter = { ...grow, season: { from: "04-15", to: "05-31", delayDays: 10, runs: 10, shelfDays: 5 } };
    const base = garden(10, quick);
    const layer: EnduranceLayer = { ...base, stores: [{ id: "sacks", resource: "food.potato", amount: 100 }, { id: "seed", resource: "seed.potato", amount: 10 }] };
    const result = enduranceOf(layer, closed(layer), { at: "2027-04-15", horizon: 100 });
    const held = result.needs["food.energy"];
    // Days 0 to 10 take 25 kg of the sacks. Days 10 to 15 take 12.5 kg of the harvest, and 17.5 kg spoil. The 75 kg of
    // the sacks then give 30 days. A store first would give 40 days, and the full harvest would spoil.
    expect(held?.days).toBeCloseTo(45, 6);
    expect(held?.spoiled?.["food.potato"]).toBeCloseTo(17.5, 6);
    expect(held?.takes["food.potato"]).toBeCloseTo(112.5, 6);
  });

  it("feeds the draw from each harvest in the order of its day, also when two delays change the order", () => {
    // The early bed sows on day 151, after the potato bed (day 135), but its harvest comes on day 181, before day 235.
    const early: Converter = { ...grow, id: "early-bed", season: { from: "05-01", to: "05-31", delayDays: 30, runs: 10 } };
    const base = garden(10);
    const layer: EnduranceLayer = { ...base, converters: [grow, early] };
    const again = enduranceOf(layer, closed(layer), { at: AT }).needs["food.energy"]?.again;
    expect(again?.length).toBe(4);
    expect(again?.[0]?.from).toBe(181);
    expect(again?.[0]?.to).toBeCloseTo(193, 6);
    expect(again?.[1]?.from).toBe(235);
    expect(again?.[1]?.to).toBeCloseTo(247, 6);
  });

  it("gives the lower draw the rest of each lot after the higher draw", () => {
    // A second draw of food at the level life, after the first one. The first draw eats 12.5 kg of each harvest before
    // it spoils, so the second draw gets nothing of the harvests.
    const keeps: Converter = { ...grow, season: { ...grow.season!, shelfDays: 5 } };
    const base = garden(10, keeps);
    const layer: EnduranceLayer = {
      ...base,
      resources: [...base.resources, { code: "pet.food", unit: "kcal" }],
      draws: [...base.draws, { need: "pet.food", level: "life", perDay: 500, supply: "road" }],
      direct: [...(base.direct ?? []), { resource: "food.potato", need: "pet.food", amount: 800 }],
    };
    const result = enduranceOf(layer, closed(layer), { at: AT });
    // The pet draw has no store, and the higher draw leaves 17.5 kg of each harvest that spoils 5 days later. The pet
    // draw eats 0.625 kg a day of that rest: 5 days, then the rest spoils.
    const pet = result.needs["pet.food"];
    expect(pet?.days).toBe(0);
    expect(pet?.again?.[0]).toEqual({ from: 235, to: 240 });
    expect(pet?.takes["food.potato"]).toBeCloseTo(6.25, 6);
    expect(pet?.spoiled?.["food.potato"]).toBeCloseTo(2 * (17.5 - 3.125), 6);
  });
});

describe("the shortfall with a season", () => {
  it("leaves out the days that a harvest feeds", () => {
    const held = { days: 30, again: [{ from: 235, to: 247 }] };
    expect(heldTail(ROAD, held)).toBeCloseTo(tailDays(ROAD, 30) - tailDays(ROAD, 235, 247), 9);
    expect(heldTail(ROAD, held, 240)).toBeCloseTo(tailDays(ROAD, 30, 240) - tailDays(ROAD, 235, 240), 9);
    expect(heldTail(ROAD, { days: 30 })).toBeCloseTo(tailDays(ROAD, 30), 9);
  });

  it("gives the shortfall of a case from the fed spans", () => {
    const layer = garden();
    const endurance = enduranceOf(layer, closed(layer), { at: AT });
    const held = endurance.needs["food.energy"]!;
    const curve = stopCurves(closed(layer), layer.draws[0]!)!.event;
    const shortfall = caseShortfall(layer, closed(layer), endurance);
    expect(shortfall.levels["life"]).toBeCloseTo(heldTail(curve, held), 9);
    expect(shortfall.levels["life"]).toBeLessThan(tailDays(curve, held.days));
  });

  it("gives the mean shortfall of a year over the start dates", () => {
    const layer = garden();
    const year = yearShortfall(layer, "home", { at: AT, starts: 4 });
    const starts = year.cases[0]?.starts ?? [];
    expect(starts.map((item) => item.start)).toEqual(["2026-12-01", "2027-03-02", "2027-06-01", "2027-08-31"]);
    const mean = starts.reduce((sum, item) => sum + (item.shortfall.levels["life"] ?? 0), 0) / 4;
    expect(year.levels["life"]).toBeCloseTo(mean, 9);
    expect(() => yearShortfall(layer, "home", { at: AT, starts: 0 })).toThrow(RangeError);
  });
});

describe("the gate of a season", () => {
  const codes = (converter: Converter): string[] =>
    checkEndurance(garden(10, converter))
      .filter((fault) => fault.level === "error")
      .map((fault) => fault.code);

  it("passes a good season, and a seed from its own harvest", () => {
    expect(codes(grow)).toEqual([]);
    const own: Converter = { ...grow, takes: [{ resource: "food.potato", amount: 0.25 }] };
    expect(codes(own)).toEqual([]);
  });

  it("refuses a bad day, a bad delay, bad runs, a need gift and a limit", () => {
    const season = grow.season!;
    expect(codes({ ...grow, season: { ...season, from: "13-01" } })).toEqual(["endurance-season"]);
    expect(codes({ ...grow, season: { ...season, to: "4-15" } })).toEqual(["endurance-season"]);
    expect(codes({ ...grow, season: { ...season, delayDays: 0 } })).toEqual(["endurance-season"]);
    expect(codes({ ...grow, season: { ...season, runs: -1 } })).toEqual(["endurance-season"]);
    expect(codes({ ...grow, gives: { need: "food.energy", amount: 2400 } })).toEqual(["endurance-season"]);
    expect(codes({ ...grow, perDay: 1 })).toEqual(["endurance-season"]);
    expect(codes({ ...grow, season: { ...season, shelfDays: 0 } })).toEqual(["endurance-season"]);
    expect(codes({ ...grow, season: { ...season, shelfDays: 5 } })).toEqual([]);
  });

  it("reads a season from JSON, and refuses a field that it does not know", () => {
    expect(parseEndurance(garden()).ok).toBe(true);
    expect(parseEndurance(garden(10, { ...grow, season: { ...grow.season!, shelfDays: 5 } })).ok).toBe(true);
    const extra = { ...garden(), converters: [{ ...grow, season: { ...grow.season, water: 1 } }] };
    expect(parseEndurance(extra).ok).toBe(false);
  });
});
