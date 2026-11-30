import { describe, expect, it } from "vitest";
import { daysPerDollar, type PriceTable } from "./buy.ts";
import { enduranceOf } from "./endurance.ts";
import { ENDURANCE_SCHEMA, type CaseCuts, type EnduranceLayer } from "./layer.ts";
import { enduranceSensitivity, type Sensitivity, type SensitivityInput } from "./sensitivity.ts";

// The gate of M2-days-per-dollar. Each name, each amount and each price is an example. XTS is the ISO 4217 code for tests.

const AT = "2026-12-01";

// A jug of 20 L of water and a barrel of 12 L of raw water. A filter takes 2 L of raw water and gives 1 L of water.
// The drink takes 2 L a day. It takes the jug first, then the filter: 20 + 12 / 2 = 26 L, thus 13 days.
// The cut has no curve, thus the sensitivity does not call `caseOutlook` for each input. Each `enduranceOf` call has a cost.
const layer: EnduranceLayer = {
  schema: ENDURANCE_SCHEMA,
  levels: ["life"],
  resources: [{ code: "water", unit: "L" }, { code: "raw", unit: "L" }],
  stores: [{ id: "jug", resource: "water", amount: 20 }, { id: "barrel", resource: "raw", amount: 12 }],
  draws: [{ need: "drink", level: "life", perDay: 2, supply: "main" }],
  direct: [{ resource: "water", need: "drink", amount: 1 }],
  converters: [{ id: "filter", takes: [{ resource: "raw", amount: 2 }], gives: { resource: "water", amount: 1 } }],
};
const out: CaseCuts = { case: "out", title: "No supply from the main", cuts: [{ part: "main", title: "No supply", source: "test" }] };

// One unit of each input, by hand:
// - store:jug, 1 L more: 27 L, 13.5 days, +0.5 days. At 3 XTS: 1 / 6 days for each XTS.
// - store:barrel, 1 L more: 20 + 13 / 2 = 26.5 L, 13.25 days, +0.25 days. At 1 XTS: 0.25 days for each XTS.
// - converter:filter.gives, 2 L for each run: 20 + 12 = 32 L, 16 days, +3 days. At 4 XTS: 0.75 days for each XTS.
// - draw:drink and converter:filter.takes.raw have no price, thus they have no rank.
const prices: PriceTable = { currency: "XTS", prices: { "store:jug": 3, "store:barrel": 1, "converter:filter.gives": 4 } };
const BUDGET = 4;

/** This function gives the layer after a whole count of units of each input with a price. */
function bought(counts: Readonly<Record<string, number>>): EnduranceLayer {
  const add = (id: string): number => counts[id] ?? 0;
  return {
    ...layer,
    stores: layer.stores.map((store) => ({ ...store, amount: store.amount + add(`store:${store.id}`) })),
    converters: (layer.converters ?? []).map((converter) => ({ ...converter, gives: { ...converter.gives, amount: converter.gives.amount + add(`converter:${converter.id}.gives`) } })),
  };
}

/** This function gives each whole count of units of each input with a price that the budget allows, with its cost. */
function combinations(ids: readonly string[], budget: number): { counts: Record<string, number>; cost: number }[] {
  const [first, ...rest] = ids;
  if (first === undefined) return [{ counts: {}, cost: 0 }];
  const price = prices.prices[first] ?? Number.NaN;
  const found: { counts: Record<string, number>; cost: number }[] = [];
  for (let count = 0; count * price <= budget; count += 1) {
    for (const tail of combinations(rest, budget - count * price)) found.push({ counts: { ...tail.counts, [first]: count }, cost: tail.cost + count * price });
  }
  return found;
}

const sensitivityOf = (inputs: readonly SensitivityInput[]): Sensitivity => ({ case: "made-up", at: AT, step: 1, base: { case: "made-up", at: AT, needs: {} }, inputs });
const input = (id: string, delta: number, levels: Record<string, number>): SensitivityInput => ({ id, kind: id.startsWith("draw:") ? "draw" : id.startsWith("store:") ? "store" : "converter", target: id, field: "amount", value: 1, delta, needs: [], levels });

describe("daysPerDollar", () => {
  it("has the top of a brute-force sweep over a fixed budget", () => {
    const sensitivity = enduranceSensitivity(layer, out, { at: AT });
    const rank = daysPerDollar(sensitivity, prices, { levels: layer.levels });
    expect(rank.ranked.map((item) => item.id)).toEqual(["converter:filter.gives", "store:barrel", "store:jug"]);
    expect(rank.ranked.map((item) => item.perDollar["life"])).toEqual([expect.closeTo(0.75, 9), expect.closeTo(0.25, 9), expect.closeTo(1 / 6, 9)]);
    expect(rank.unpriced.map((item) => [item.id, item.reason])).toEqual([["draw:drink", "no-price"], ["converter:filter.takes.raw", "no-price"]]);

    // The sweep: each whole count of units that the budget of 4 XTS allows. The 8 combinations take 8 calls of `enduranceOf`.
    const base = enduranceOf(layer, out, { at: AT }).needs["drink"]?.days ?? Number.NaN;
    expect(base).toBeCloseTo(13, 9);
    const sweep = combinations(Object.keys(prices.prices), BUDGET).map((item) => {
      const units = Object.values(item.counts).reduce((sum, count) => sum + count, 0);
      const days = units === 0 ? base : (enduranceOf(bought(item.counts), out, { at: AT }).needs["drink"]?.days ?? Number.NaN);
      return { ...item, units, days };
    });
    expect(sweep).toHaveLength(8);
    // The first buy: of the single units, the unit with the most days for each XTS. It is the top of the rank.
    const singles = sweep.filter((item) => item.units === 1).map((item) => ({ id: Object.keys(item.counts).find((key) => item.counts[key] === 1) ?? "", perDollar: (item.days - base) / item.cost }));
    singles.sort((a, b) => b.perDollar - a.perDollar);
    expect(singles[0]?.id).toBe(rank.ranked[0]?.id);
    for (const single of singles) expect(rank.ranked.find((item) => item.id === single.id)?.perDollar["life"]).toBeCloseTo(single.perDollar, 9);
    // The best combination of the budget is the top of the rank alone: 16 days. Four units of the barrel give 14 days.
    const best = sweep.reduce((a, b) => (b.days > a.days ? b : a));
    expect(best.days).toBeCloseTo(16, 9);
    expect(best.counts).toEqual({ "store:jug": 0, "store:barrel": 0, "converter:filter.gives": 1 });
  });

  it("ranks by level first, then by days for each unit of money, then by key", () => {
    const sensitivity = sensitivityOf([
      input("store:a", 1, { life: 1, comfort: 0 }),
      input("store:b", 1, { life: 0, comfort: 5 }),
      // A half step of a take: 0.5 days for 0.5 units is 1 day for each unit.
      input("converter:c.takes.x", -0.5, { life: 0.5, comfort: 0 }),
      input("store:z0", 1, { life: 0, comfort: 0 }),
      input("store:d", 1, { life: 0, comfort: 0 }),
    ]);
    const table: PriceTable = { currency: "XTS", prices: { "store:a": 10, "store:b": 1, "converter:c.takes.x": 2, "store:z0": 1, "store:d": 1 } };
    const rank = daysPerDollar(sensitivity, table, { levels: ["life", "comfort"] });
    // store:b gives 5 days of comfort for each XTS, but store:a gives days of life. An input with 0 days goes last.
    expect(rank.ranked.map((item) => item.id)).toEqual(["converter:c.takes.x", "store:a", "store:b", "store:d", "store:z0"]);
    expect(rank.ranked[0]).toMatchObject({ price: 2, perUnit: { life: 1, comfort: 0 }, perDollar: { life: 0.5, comfort: 0 } });
    expect(rank.ranked[1]?.perDollar).toEqual({ life: 0.1, comfort: 0 });
    expect(rank.ranked[2]?.perDollar).toEqual({ life: 0, comfort: 5 });
    expect(rank.ranked[3]?.perDollar).toEqual({ life: 0, comfort: 0 });
    expect(rank).toMatchObject({ case: "made-up", at: AT, currency: "XTS", unpriced: [], unused: [] });
  });

  it("lists an input with no price or with a bad price with no rank, never with a price of 0", () => {
    const sensitivity = sensitivityOf([
      input("draw:e", -1, { life: 2 }),
      input("store:zero", 1, { life: 1 }),
      input("store:minus", 1, { life: 1 }),
      input("store:nan", 1, { life: 1 }),
      input("store:infinite", 1, { life: 1 }),
      input("store:ok", 1, { life: 0.5 }),
    ]);
    const table: PriceTable = { currency: "XTS", prices: { "store:zero": 0, "store:minus": -1, "store:nan": Number.NaN, "store:infinite": Infinity, "store:ok": 1, "store:typo": 1 } };
    const rank = daysPerDollar(sensitivity, table, { levels: ["life"] });
    expect(rank.ranked.map((item) => item.id)).toEqual(["store:ok"]);
    expect(rank.unpriced.map((item) => [item.id, item.reason])).toEqual([
      ["draw:e", "no-price"],
      ["store:zero", "bad-price"],
      ["store:minus", "bad-price"],
      ["store:nan", "bad-price"],
      ["store:infinite", "bad-price"],
    ]);
    for (const item of rank.unpriced) expect(item).not.toHaveProperty("price");
    expect(rank.unpriced[0]?.perUnit).toEqual({ life: 2 });
    expect(rank.unused).toEqual(["store:typo"]);
  });

  it("does not read a key of the prototype as a price", () => {
    const rank = daysPerDollar(sensitivityOf([input("toString", 1, { life: 1 })]), { currency: "XTS", prices: {} }, { levels: ["life"] });
    expect(rank.unpriced.map((item) => item.reason)).toEqual(["no-price"]);
  });
});
