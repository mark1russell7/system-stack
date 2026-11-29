import type { CitedUnit, Source } from "@mark1russell7/guidebook";
import type { UsualRow } from "./usual.ts";

/*
 * This module is the format and the reference data of the yields of converters (M2-grow). A yield tells what a
 * converter gives for what it takes: a crop gives a harvest for each area of a bed, after a delay from its sowing.
 * The crops are the first table. A later table, for example the water of a well or of a still, is a second table
 * of the same catalog, with the same rule: each value has a cited fact, or a no read with its reason.
 */

/** The format of a catalog of yields. */
export const YIELD_FORMAT = "yield-catalog/1";

/** The date of the check of each source of the reference catalog. */
const CHECKED = "2026-11-29";

/** The terms of use of the works of USDA: a work of the US federal government is in the public domain. */
const USDA_TERMS = "https://www.usda.gov/policies-and-links";

/** A value that the sources do not give, with the reason. */
export interface NoRead {
  readonly read: false;
  readonly why: string;
}

/**
 * A rate with its fact: `amount` of `unit` in `per`, for example 454 cwt in 1 acre. The two amounts are the values that
 * the source gives, so the record keeps them as they are. It has the form of `CitedRate` of `@mark1russell7/market`.
 */
export interface CitedRate {
  readonly amount: number;
  readonly unit: string;
  readonly per: { readonly amount: number; readonly unit: string };
  /** The `id` of the fact that gives the rate. */
  readonly fact: string;
}

/** The handbooks of the usual dates. Each one has its own text form and its own parser. */
export const DATE_HANDBOOKS = ["nass-uph-2010", "nass-ah507-2007"] as const;

/** A handbook of the usual dates, by the id of its source. */
export type DateHandbook = (typeof DATE_HANDBOOKS)[number];

/** A row of the usual dates with the id of its handbook. */
export interface DatedRow extends UsualRow {
  readonly source: DateHandbook;
}

/**
 * The yield of one crop: the resource of its harvest, the harvest for each area, the rows of its usual dates and
 * its seed. The harvest is a mean of the fields of a country, not of a home garden. The README tells the gaps.
 */
export interface CropYield {
  readonly id: string;
  readonly title: string;
  /**
   * The resource code of the harvest in a store, for example `food.potato`. It is a food resource of the supply catalog
   * of `@mark1russell7/market`, which gives its food energy. The unit of the resource is a mass.
   */
  readonly resource: string;
  /** The harvest for each area, for example 454 cwt in 1 acre, with its fact. */
  readonly harvest: CitedRate;
  /** The crops of the rows of the usual dates of this crop, as the handbook names them, for example `Potatoes, fall`. */
  readonly dates: { readonly source: DateHandbook; readonly crops: readonly string[] };
  /** The seed for each area. No source of the catalog gives it for a home garden, so it is a no read. A user gives it as input. */
  readonly seed: CitedRate | NoRead;
}

/** A catalog of yields: the sources, the cited facts, the crops and the rows of the usual dates. */
export interface YieldCatalog {
  readonly format: typeof YIELD_FORMAT;
  readonly sources: readonly Source[];
  readonly facts: readonly CitedUnit[];
  readonly crops: readonly CropYield[];
  readonly dates: readonly DatedRow[];
}

/** The sources of the reference catalog. Each one is a work of USDA, in the public domain. */
export const YIELD_SOURCES: readonly Source[] = [
  {
    id: "nass-pots-2024",
    title: "Potatoes 2024 Summary",
    url: "https://esmis.nal.usda.gov/sites/default/release-files/fx719m44h/wh248r00m/b2775v872/pots0925.txt",
    license: "us-public-domain",
    checked: CHECKED,
    by: "USDA National Agricultural Statistics Service",
    note: "Released September 2025. The text form of the report.",
    terms: USDA_TERMS,
    sha256: "4d062fc286ed2632756d3436e7ac7aa5d9fe61d32bc892d5d8f23229902d14da",
  },
  {
    id: "nass-veg-2024",
    title: "Vegetables 2024 Summary",
    url: "https://esmis.nal.usda.gov/sites/default/release-files/02870v86p/v405v633x/zc77vn16j/vegean25.txt",
    license: "us-public-domain",
    checked: CHECKED,
    by: "USDA National Agricultural Statistics Service",
    note: "Released February 2025. The text form of the report.",
    terms: USDA_TERMS,
    sha256: "7e01c02663bfd3e7d990f8ec437ffca1cc290aa6d46b868936d4fb7203d8a974",
  },
  {
    id: "nass-cropan-2024",
    title: "Crop Production 2024 Summary",
    url: "https://esmis.nal.usda.gov/sites/default/release-files/k3569432s/nk324887m/vx023905r/cropan25.txt",
    license: "us-public-domain",
    checked: CHECKED,
    by: "USDA National Agricultural Statistics Service",
    note: "Released 2025-01-10. The text form of the report.",
    terms: USDA_TERMS,
    sha256: "d0f902548f924e6c14b56ff0f485174dffe643a46d0c95c710395e46a39b6f41",
  },
  {
    id: "nass-uph-2010",
    title: "Field Crops Usual Planting and Harvesting Dates",
    url: "https://esmis.nal.usda.gov/sites/default/release-files/vm40xr56k/dv13zw65p/z603r1055/planting-10-29-2010.txt",
    license: "us-public-domain",
    checked: CHECKED,
    by: "USDA National Agricultural Statistics Service",
    note: "Agricultural Handbook 628, October 2010. The text form of the handbook.",
    terms: USDA_TERMS,
    sha256: "1dde6d6c5cc5a22e0076da8c2ff235d870cb597c324e0007f82e4709d158ed34",
  },
  {
    id: "nass-ah507-2007",
    title: "Vegetables: Usual Planting and Harvesting Dates",
    url: "https://esmis.nal.usda.gov/sites/default/release-files/v118rd53f/4j03d2382/6108vf125/UsuPlant-05-31-2007.txt",
    license: "us-public-domain",
    checked: CHECKED,
    by: "USDA National Agricultural Statistics Service",
    note: "Agricultural Handbook 507, May 2007. The text form of the handbook.",
    terms: USDA_TERMS,
    sha256: "3b6e0c13c9077def21f188c2520b56da021c435676c89602127d666760d9c2e8",
  },
];

/** The cited facts of the reference catalog: the harvest of each crop, and the rule of the usual dates. */
export const YIELD_FACTS: readonly CitedUnit[] = [
  {
    id: "nass.potato-yield-2024",
    use: "fact",
    text: "In 2024, the potatoes of the United States gave 454 cwt for each harvested acre.",
    source: "nass-pots-2024",
    locator: "Table Potato Area Planted and Harvested, Yield, and Production, row United States, column 2024 of Yield per acre",
  },
  {
    id: "nass.sweet-potato-yield-2024",
    use: "fact",
    text: "In 2024, the sweet potatoes for fresh market and processing of the United States gave 166.5 cwt for each harvested acre.",
    source: "nass-veg-2024",
    locator: "Table Sweet Potato for Fresh Market and Processing, row United States, column 2024 of Yield per acre",
  },
  {
    id: "nass.cabbage-yield-2024",
    use: "fact",
    text: "In 2024, the cabbage for fresh market and processing of the United States gave 406.5 cwt for each harvested acre.",
    source: "nass-veg-2024",
    locator: "Table Cabbage for Fresh Market and Processing, row United States, column 2024 of Yield per acre",
  },
  {
    id: "nass.carrot-yield-2024",
    use: "fact",
    text: "In 2024, the carrots for fresh market and processing of the United States gave 396.2 cwt for each harvested acre.",
    source: "nass-veg-2024",
    locator: "Table Carrots for Fresh Market and Processing, row United States, column 2024 of Yield per acre",
  },
  {
    id: "nass.pinto-yield-2024",
    use: "fact",
    text: "In 2024, the pinto beans of the United States gave 1,957 lb of dry beans for each harvested acre.",
    source: "nass-cropan-2024",
    locator: "Table Dry Edible Bean Area Planted, Harvested, Yield, and Production by Commercial Class, class Pinto, row United States, column 2024 of Yield per acre",
  },
  {
    id: "nass.usual-dates-field",
    use: "fact",
    text: "For each state, the handbook gives the date when planting and harvest begin, the most active span, and the date when they end.",
    source: "nass-uph-2010",
    locator: "Definitions",
  },
  {
    id: "nass.usual-dates-vegetables",
    use: "fact",
    text: "For each state and season, the handbook gives the dates when planting begins and ends, and the dates and the most active span of the harvest.",
    source: "nass-ah507-2007",
    locator: "Definitions",
  },
];

const noSeed = (crop: string): NoRead => ({
  read: false,
  why: `The sources of the catalog give no seed for each area of ${crop} in a home garden. Give the seed of the bed as input.`,
});

/** The crops of the reference catalog. The rows of their usual dates are in `USUAL_DATES`. */
export const YIELD_CROPS: readonly CropYield[] = [
  {
    id: "potato",
    title: "Potatoes",
    resource: "food.potato",
    harvest: { amount: 454, unit: "cwt", per: { amount: 1, unit: "acre" }, fact: "nass.potato-yield-2024" },
    dates: { source: "nass-uph-2010", crops: ["Potatoes, all", "Potatoes, fall", "Potatoes, summer", "Potatoes, spring"] },
    seed: noSeed("potatoes"),
  },
  {
    id: "sweet-potato",
    title: "Sweet potatoes",
    resource: "food.sweet-potato",
    harvest: { amount: 166.5, unit: "cwt", per: { amount: 1, unit: "acre" }, fact: "nass.sweet-potato-yield-2024" },
    dates: { source: "nass-uph-2010", crops: ["Sweet potatoes"] },
    seed: noSeed("sweet potatoes"),
  },
  {
    id: "pinto-bean",
    title: "Pinto beans, dry",
    resource: "food.legume-dry",
    harvest: { amount: 1957, unit: "lb", per: { amount: 1, unit: "acre" }, fact: "nass.pinto-yield-2024" },
    dates: { source: "nass-uph-2010", crops: ["Beans, dry edible"] },
    seed: noSeed("pinto beans"),
  },
  {
    id: "cabbage",
    title: "Cabbage",
    resource: "food.cabbage",
    harvest: { amount: 406.5, unit: "cwt", per: { amount: 1, unit: "acre" }, fact: "nass.cabbage-yield-2024" },
    dates: { source: "nass-ah507-2007", crops: ["Cabbage for Fresh Market"] },
    seed: noSeed("cabbage"),
  },
  {
    id: "carrot",
    title: "Carrots",
    resource: "food.carrot",
    harvest: { amount: 396.2, unit: "cwt", per: { amount: 1, unit: "acre" }, fact: "nass.carrot-yield-2024" },
    dates: { source: "nass-ah507-2007", crops: ["Carrots for Fresh Market"] },
    seed: noSeed("carrots"),
  },
];
