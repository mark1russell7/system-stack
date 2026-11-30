import type { IsoDate } from "./layer.ts";
import type { Sensitivity, SensitivityInput, SensitivityKind } from "./sensitivity.ts";

// The rank of the next buy (M2-days-per-dollar): the days that each input adds for one unit of money.
// The core names no topic. The prices are input data, and the caller owns their source.

/**
 * A table of prices: the price of one unit of each input, in one currency.
 * The key of a price is the key of the input (`SensitivityInput.id`), for example `store:jugs` or `converter:cook.gives`.
 * The key is the input key, because the kind and the target do not identify one input. A converter has an input
 * for its gift, for each take and for its limit, all with the same target.
 */
export interface PriceTable {
  /** The code of the currency of each price, for example `USD`. The rank does not convert a currency. */
  readonly currency: string;
  /** The price of one unit of each input, by the key of the input. The unit is the unit of the input, for example 1 L of a store. */
  readonly prices: Readonly<Record<string, number>>;
}

/** The options of `daysPerDollar`. */
export interface DaysPerDollarOptions {
  /** The levels of the layer, the most important first (`EnduranceLayer.levels`). The rank compares the levels in this order. */
  readonly levels: readonly string[];
}

/** The reason why an input has no rank: the table has no price for it, or its price is bad. A bad price is not a finite number more than 0. */
export type UnpricedReason = "no-price" | "bad-price";

/** One input with a price, and its days for one unit and for one unit of money. */
export interface PricedInput {
  readonly id: string;
  readonly kind: SensitivityKind;
  readonly target: string;
  readonly field: string;
  /** The price of one unit of the input, in the currency of the table. */
  readonly price: number;
  /** The days of each level for one unit of the input: the sum of the changes of the level divided by the size of `delta`. */
  readonly perUnit: Readonly<Record<string, number>>;
  /** The days of each level for one unit of money: `perUnit` divided by `price`. */
  readonly perDollar: Readonly<Record<string, number>>;
}

/** One input with no rank, and the reason. It has no price, so it has no days for one unit of money. */
export interface UnpricedInput {
  readonly id: string;
  readonly kind: SensitivityKind;
  readonly target: string;
  readonly field: string;
  /** The days of each level for one unit of the input. */
  readonly perUnit: Readonly<Record<string, number>>;
  readonly reason: UnpricedReason;
}

/** The rank of the inputs by the days that they add for one unit of money. */
export interface DaysPerDollar {
  readonly case: string;
  readonly at: IsoDate;
  /** The currency of the table. */
  readonly currency: string;
  /** The inputs with a price, in the order of the rank. The first input is the next buy. Refer to `daysPerDollar`. */
  readonly ranked: readonly PricedInput[];
  /** The inputs with no price or with a bad price, in the order of the sensitivity. They have no rank. */
  readonly unpriced: readonly UnpricedInput[];
  /** The keys of the table that are not the key of an input, in the order of their codes. A key with an error shows here. */
  readonly unused: readonly string[];
}

/** This function gives the days of each level for one unit of an input, in the order of the levels. */
function perUnitOf(input: SensitivityInput, levels: readonly string[]): Record<string, number> {
  const size = Math.abs(input.delta);
  return Object.fromEntries(levels.map((level) => [level, (input.levels[level] ?? 0) / size] as const));
}

/** This function compares two inputs with a price. It compares the days for one unit of money of each level in order, the largest first, then the key. */
function rankOrder(levels: readonly string[]): (a: PricedInput, b: PricedInput) => number {
  return (a, b) => {
    for (const level of levels) {
      const diff = (b.perDollar[level] ?? 0) - (a.perDollar[level] ?? 0);
      if (diff > 0) return 1;
      if (diff < 0) return -1;
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  };
}

/**
 * This function ranks the inputs of a sensitivity by the days that they add for one unit of money.
 * With the price of one unit of each input, the first input of the rank is the next buy.
 *
 * - The function reads the result of `enduranceSensitivity`. It does not calculate the days again.
 * - The days of an input for one unit are the sum of the changes of each level divided by the size of `delta`.
 *   Thus a step of 2, or a half step of a low draw, gives the days of 1 unit.
 * - The days for one unit of money are the days for one unit divided by the price of one unit.
 * - The rank is by level, as the rank of the sensitivity. It compares the days for one unit of money of the first level,
 *   then of the next level, and so on. The largest value comes first. Two equal inputs go in the order of their keys.
 * - Thus an input that adds days to a higher level comes before each input that adds days only to lower levels. A buy
 *   for a lower level does not go before a buy for a higher level, also when it gives more days for its money.
 * - An input with a change of 0 days has 0 days for one unit of money. It stays in the rank, after each input that adds
 *   days at its level.
 * - An input with no price in the table has no rank. It goes in `unpriced` with the reason `no-price`. It does not get a price of 0.
 * - A price that is not a finite number more than 0 is a bad price. The input goes in `unpriced` with the reason
 *   `bad-price`. The function does not throw, so one bad price of a live table does not stop the rank of the others.
 *   A lower draw costs nothing, but the table gives it a price only when a buy lowers it.
 * - `unused` names each key of the table that is not the key of an input.
 *
 * The function is pure.
 *
 * @param sensitivity - The result of `enduranceSensitivity`
 * @param prices - The price of one unit of each input, by the key of the input
 * @param options - The levels of the layer, the most important first
 * @returns The inputs with a price in the order of the rank, the inputs with no rank, and the keys that are not used
 */
export function daysPerDollar(sensitivity: Sensitivity, prices: PriceTable, options: DaysPerDollarOptions): DaysPerDollar {
  const { levels } = options;
  const ranked: PricedInput[] = [];
  const unpriced: UnpricedInput[] = [];
  const ids = new Set<string>();
  for (const input of sensitivity.inputs) {
    ids.add(input.id);
    const { id, kind, target, field } = input;
    const perUnit = perUnitOf(input, levels);
    const price = Object.hasOwn(prices.prices, id) ? prices.prices[id] : undefined;
    if (price === undefined) {
      unpriced.push({ id, kind, target, field, perUnit, reason: "no-price" });
      continue;
    }
    if (!(price > 0) || !Number.isFinite(price)) {
      unpriced.push({ id, kind, target, field, perUnit, reason: "bad-price" });
      continue;
    }
    const perDollar = Object.fromEntries(levels.map((level) => [level, (perUnit[level] ?? 0) / price] as const));
    ranked.push({ id, kind, target, field, price, perUnit, perDollar });
  }
  ranked.sort(rankOrder(levels));
  const unused = Object.keys(prices.prices)
    .filter((key) => !ids.has(key))
    .sort();
  return { case: sensitivity.case, at: sensitivity.at, currency: prices.currency, ranked, unpriced, unused };
}
