import type { Source } from "@mark1russell7/guidebook";
import { fuelEnergyPerMass, type HeatingValue, type RateBound, type StoveFacts, type SupplyCatalog } from "@mark1russell7/market/supplies";
import { valueIn, type Quantity } from "@mark1russell7/quantity";
import { COLD_START_CELSIUS, type CookElevation, type CookRead, type CookStart, type StoveShare } from "./cook.ts";
import type { FragmentResource, FragmentStore } from "./household.ts";
import { inUnit, stoveOf, stoveRate, yieldHeat } from "./stove.ts";
import { STORED_WATER } from "./uses.ts";
import { BOIL_CELSIUS, WATER_DENSITY_MAX, WATER_SPECIFIC_HEAT, type CookCheck, type CookConstant } from "./water-facts.ts";

// The treatment of raw water, as converters of an endurance layer (M2-water-treat). Since 0.10.15.
// A cut that lasts longer than the stored water needs raw water made safe: water from a spring, a stream, a pond or rain.
// Each converter takes raw water and a treatment supply, and gives safe water in `water.stored`. The records have the form of `Converter` of stack-endurance.
// Each value comes from a cited constant or a cited input. A missing fact gives a no read.

/** The source of the boil time, the bleach doses, the wait and the filter rule: the CDC page about safe water in an emergency. It is a work of the United States federal government. */
export const CDC_EMERGENCY_WATER_SOURCE: Source = {
  id: "cdc-water-emergency",
  title: "How to Make Water Safe in an Emergency, CDC",
  url: "https://www.cdc.gov/water-emergency/about/index.html",
  license: "us-public-domain",
  checked: "2026-11-30",
  updated: "2024-09-19",
  by: "Centers for Disease Control and Prevention",
  terms: "https://www.cdc.gov/other/agencymaterials.html",
  note: "The page shows the date Sept. 19, 2024. It has no copyright notice.",
};

/** The source of the filter classes: the CDC page about water treatment for hiking, camping and travel. It is a work of the United States federal government. */
export const CDC_TRAVEL_WATER_SOURCE: Source = {
  id: "cdc-water-treatment-travel",
  title: "About Water Treatment Options When Hiking, Camping, or Traveling, CDC",
  url: "https://www.cdc.gov/drinking-water/prevention/water-treatment-hiking-camping-traveling.html",
  license: "us-public-domain",
  checked: "2026-11-30",
  updated: "2026-11-10",
  by: "Centers for Disease Control and Prevention",
  terms: "https://www.cdc.gov/other/agencymaterials.html",
  note: "The page shows the date Nov. 10, 2026. It has no copyright notice.",
};

/**
 * The source of the checks and of the elevation of the long boil: the EPA page about the emergency disinfection of drinking water.
 * It is a work of the United States federal government.
 */
export const EPA_EMERGENCY_DISINFECTION_SOURCE: Source = {
  id: "epa-emergency-disinfection",
  title: "Emergency Disinfection of Drinking Water, US EPA",
  url: "https://www.epa.gov/ground-water-and-drinking-water/emergency-disinfection-drinking-water",
  license: "us-public-domain",
  checked: "2026-11-30",
  updated: "2026-02-24",
  by: "U.S. Environmental Protection Agency",
  terms: "https://www.epa.gov/web-policies-and-procedures/epa-disclaimers",
  note: "The page has no copyright notice. The EPA disclaimers tell that a document can have other terms, and that a commercial use can be protected. The model takes only facts, with a citation.",
};

/** The time of the rolling boil at a low place: 1 min. The time starts when the water boils. */
export const BOIL_MINUTES: CookConstant = {
  value: 1,
  unit: "min",
  source: CDC_EMERGENCY_WATER_SOURCE,
  locator: "How to boil: Bring clear water to a rolling boil for 1 minute (at elevations above 6,500 feet, boil for 3 minutes).",
  note: "The time of the rolling boil. The heat to the boil comes before it.",
  check: {
    source: EPA_EMERGENCY_DISINFECTION_SOURCE,
    locator: "Boiling: Bring water to a rolling boil for at least one minute.",
    note: "EPA gives the same time.",
  },
};

/** The time of the rolling boil at a high place: 3 min. From `LONG_BOIL_ELEVATION`, the boil takes this time. */
export const LONG_BOIL_MINUTES: CookConstant = {
  value: 3,
  unit: "min",
  source: CDC_EMERGENCY_WATER_SOURCE,
  locator: "How to boil: Bring clear water to a rolling boil for 1 minute (at elevations above 6,500 feet, boil for 3 minutes).",
  note: "The time of the rolling boil above the elevation of the long boil.",
  check: {
    source: EPA_EMERGENCY_DISINFECTION_SOURCE,
    locator: "Boiling: At altitudes above 5,000 feet (1,000 meters), boil water for three minutes.",
    note: "EPA gives the same time.",
  },
};

/**
 * The elevation above which the rolling boil takes `LONG_BOIL_MINUTES`: 1000 m.
 * The EPA page gives 5,000 ft and 1,000 m in one sentence. The two values do not agree, because 5,000 ft is 1524 m.
 * The CDC page gives 6,500 ft, which is 1981.2 m. The model takes the lowest value, because a lower limit gives more fuel.
 */
export const LONG_BOIL_ELEVATION: CookConstant = {
  value: 1000,
  unit: "m",
  source: EPA_EMERGENCY_DISINFECTION_SOURCE,
  locator: "Boiling: At altitudes above 5,000 feet (1,000 meters), boil water for three minutes.",
  note: "The lowest value of the two pages. 5,000 ft is 1524 m, so the EPA sentence gives two values. The model takes 1,000 m.",
  check: {
    source: CDC_EMERGENCY_WATER_SOURCE,
    locator: "How to boil: at elevations above 6,500 feet, boil for 3 minutes.",
    note: "6,500 ft times 0.3048 m/ft is 1981.2 m. The CDC limit is higher, so it gives less fuel.",
  },
};

/** The dose of household bleach for 1 L of clear water, for a range of the strength of the bleach. */
export interface BleachDose {
  /** The least strength of the range, in percent of sodium hypochlorite. */
  readonly low: number;
  /** The most strength of the range, in percent of sodium hypochlorite. */
  readonly high: number;
  /** The bleach for 1 L of water, in `mL`. */
  readonly milliliters: number;
  readonly source: Source;
  readonly locator: string;
}

/**
 * The cited doses of unscented household bleach for 1 L of clear water. The CDC page gives a dose for 5% to 9% and a dose for 1%.
 * A bleach of a different strength has no cited dose, so it gives a no read.
 * The EPA page checks the first dose: 2 drops for 1 quart or liter of 6% or 8.25% bleach.
 */
export const BLEACH_DOSES: readonly BleachDose[] = [
  {
    low: 5,
    high: 9,
    milliliters: 0.1,
    source: CDC_EMERGENCY_WATER_SOURCE,
    locator: "How to disinfect with bleach, 5% to 9% sodium hypochlorite, 1 quart or liter of water: Add 0.1 mL of bleach.",
  },
  {
    low: 1,
    high: 1,
    milliliters: 0.5,
    source: CDC_EMERGENCY_WATER_SOURCE,
    locator: "How to disinfect with bleach, 1% sodium hypochlorite, 1 quart or liter of water: Add 1/2 mL of bleach.",
  },
];

/** The factor of the bleach dose for cloudy, murky, colored or very cold water: 2. */
export const CLOUDY_BLEACH_FACTOR: CookConstant = {
  value: 2,
  unit: "1",
  source: CDC_EMERGENCY_WATER_SOURCE,
  locator: "How to disinfect with bleach: If the water is cloudy, murky, colored, or very cold, add double the amount of bleach listed below.",
  note: "The dose of the table times 2.",
  check: {
    source: EPA_EMERGENCY_DISINFECTION_SOURCE,
    locator: "Double the amount of bleach if the water is cloudy, colored, or very cold.",
    note: "EPA gives the same factor. EPA also tells to repeat the dose when the water has no slight chlorine odor after 30 minutes.",
  },
};

/**
 * The wait after a dose of bleach, before a person drinks the water: 30 min.
 * The wait does not change the days: a store of safe water gives the water of the wait.
 * The wait of a tablet is on its label, so the model gives no wait for a tablet.
 */
export const CHLORINE_WAIT: CookConstant = {
  value: 30,
  unit: "min",
  source: CDC_EMERGENCY_WATER_SOURCE,
  locator: "How to disinfect with bleach: Let the water stand for at least 30 minutes before you drink it.",
  note: "The least wait.",
  check: {
    source: EPA_EMERGENCY_DISINFECTION_SOURCE,
    locator: "Stir and let stand for 30 minutes.",
    note: "EPA gives the same wait.",
  },
};

/** A kind of germ that a filter removes. */
export type WaterGerm = "parasites" | "bacteria" | "viruses";

/**
 * A class of a portable water filter, from the label of the filter.
 * - `absolute-1-micron`: an absolute pore size of 1 micron or smaller.
 * - `nsf-53-58-cyst`: certified for NSF standards 53 or 58 for cyst reduction or removal.
 * - `absolute-0.3-micron`: an absolute pore size of 0.3 micron or smaller.
 * - `reverse-osmosis`: a reverse osmosis filter.
 */
export type FilterClass = "absolute-1-micron" | "nsf-53-58-cyst" | "absolute-0.3-micron" | "reverse-osmosis";

/** The germs that a class of filter removes, with its source. */
export interface FilterRating {
  readonly rating: FilterClass;
  readonly removes: readonly WaterGerm[];
  readonly source: Source;
  readonly locator: string;
}

/** The cited rating of each class of filter. Only a reverse osmosis filter removes viruses. */
export const FILTER_RATINGS: readonly FilterRating[] = [
  {
    rating: "absolute-1-micron",
    removes: ["parasites"],
    source: CDC_TRAVEL_WATER_SOURCE,
    locator: "A filter labeled with either of the following will remove parasites, but not viruses or all bacteria: Absolute pore (hole) size of 1 micron or smaller.",
  },
  {
    rating: "nsf-53-58-cyst",
    removes: ["parasites"],
    source: CDC_TRAVEL_WATER_SOURCE,
    locator: "A filter labeled with either of the following will remove parasites, but not viruses or all bacteria: Certified for NSF standards 53 or 58 for cyst reduction or removal.",
  },
  {
    rating: "absolute-0.3-micron",
    removes: ["parasites", "bacteria"],
    source: CDC_TRAVEL_WATER_SOURCE,
    locator: "A filter with an absolute pore (hole) size of 0.3 micron or smaller will remove bacteria and parasites, but not viruses.",
  },
  {
    rating: "reverse-osmosis",
    removes: ["parasites", "bacteria", "viruses"],
    source: CDC_TRAVEL_WATER_SOURCE,
    locator: "Reverse osmosis filters remove parasites, bacteria, and viruses.",
  },
];

/** The rule of a filter that does not remove all the germs: a chemical disinfectant after the filter. */
export const FILTER_DISINFECT: CookCheck = {
  source: CDC_EMERGENCY_WATER_SOURCE,
  locator: "Portable water filters: After filtering, add a chemical disinfectant (iodine, chlorine, or chlorine dioxide) to the filtered water.",
  note: "The page has dashes in place of the parentheses. A filter that does not remove viruses gives safe water only with a dose of a chemical after it.",
};

/** The resource of the raw water, in `L`: water from a spring, a stream, a pond or rain. It has no direct use. */
export const RAW_WATER = "water.raw";
/** The resource of the capacity of the filters, in `L`. Each liter of filtered water uses 1 L of it. */
export const FILTER_CAPACITY = "water.filter";
/** The resource of the household bleach, in `mL`. */
export const BLEACH_STOCK = "water.bleach";
/** The resource of the water tablets, in `{each}`. */
export const TABLET_STOCK = "water.tablet";

/** The raw water of the plan, with the citation of the caller. */
export interface RawWaterInput {
  /** The raw water in `L`, 0 or more, for example the water that the persons can carry in the cut. */
  readonly liters: number;
  /** The citation of the value: the `id` of a fact or a source of the caller. */
  readonly cite: string;
}

/** The inputs of the boil converter. */
export interface WaterBoilInput {
  /** The catalog of supplies of `@mark1russell7/market`. It gives the fuel resource and its energy. */
  readonly catalog: SupplyCatalog;
  /** The stove: the `id` of a product of the catalog with stove facts, or the cited stove facts of the caller. */
  readonly stove: string | StoveFacts;
  /** The water of one pot, for example `{ "value": 2, "unit": "L" }`. It is a plan of the caller. It has no default. */
  readonly pot: Quantity;
  /** The stove share. It has no default. Without it, only a boil yield of the stove gives the fuel of the heat. */
  readonly share?: StoveShare | undefined;
  /** The start temperature of the raw water. The default is `COLD_START_CELSIUS`. */
  readonly start?: CookStart | undefined;
  /** The elevation of the boil. It has no default. Without it, the model takes a boil at sea level. */
  readonly elevation?: CookElevation | undefined;
  /** The `id` of the stove in the stack. The converter stops when the stove stops. */
  readonly device?: string | undefined;
}

/** The filters of the plan. */
export interface WaterFilterInput {
  /** The class of the filter, from its label. */
  readonly rating: FilterClass;
  /** The capacity of one filter in `L`, more than 0. It is a fact of the product, from its label. */
  readonly liters: number;
  /** The count of filters, 0 or more. */
  readonly count: number;
  /** The citation of the label: the `id` of a fact or a source of the caller. */
  readonly cite: string;
}

/** The household bleach of the plan. */
export interface WaterBleachInput {
  /** The strength of the bleach in percent of sodium hypochlorite, from its label. */
  readonly percent: number;
  /** The bleach in `mL`, 0 or more. */
  readonly milliliters: number;
  /** The citation of the label: the `id` of a fact or a source of the caller. */
  readonly cite: string;
}

/** The water tablets of the plan. */
export interface WaterTabletInput {
  /** The water that one tablet treats in `L`, more than 0. CDC and EPA tell to follow the label, so it is a fact of the product. */
  readonly liters: number;
  /** The count of tablets, 0 or more. */
  readonly count: number;
  /** The citation of the label: the `id` of a fact or a source of the caller. */
  readonly cite: string;
}

/** The inputs of the water fragment. Each input is optional. A method with no input has no converter. */
export interface WaterTreatInput {
  /** The raw water. Without it, each converter has no input, and the days do not change. */
  readonly raw?: RawWaterInput | undefined;
  readonly boil?: WaterBoilInput | undefined;
  readonly filter?: WaterFilterInput | undefined;
  readonly bleach?: WaterBleachInput | undefined;
  readonly tablet?: WaterTabletInput | undefined;
  /** True when the raw water is cloudy, murky, colored or very cold. Then the bleach dose is `CLOUDY_BLEACH_FACTOR` times the table. */
  readonly cloudy?: boolean | undefined;
  /** The start of the `id` of each store and converter. The default is `treat`. */
  readonly prefix?: string | undefined;
}

/** A method of the treatment. */
export type WaterMethod = "filter" | "bleach" | "tablet" | "boil";

/** A converter of the water fragment, with the form of `Converter` of `@mark1russell7/stack-endurance`. It gives a resource. */
export interface WaterConverter {
  readonly id: string;
  readonly device?: string | undefined;
  readonly takes: readonly { readonly resource: string; readonly amount: number }[];
  readonly gives: { readonly resource: string; readonly amount: number };
}

/** The water fragment of an endurance layer: the resources, the stores of the treatment supplies and the converters. It has no draw. */
export interface WaterTreatFragment {
  /** The format of an endurance layer, `endurance/1`. */
  readonly schema: "endurance/1";
  readonly levels: readonly string[];
  readonly resources: readonly FragmentResource[];
  readonly stores: readonly FragmentStore[];
  readonly draws: readonly never[];
  readonly converters: readonly WaterConverter[];
}

/** The values of one pot of the boil converter. */
export interface WaterBoilLine {
  /** The heat to boil the water of one pot, in `kJ`. */
  readonly heat: CookRead;
  /** The time of the rolling boil, in `min`: `BOIL_MINUTES`, or `LONG_BOIL_MINUTES` above `LONG_BOIL_ELEVATION`. */
  readonly boil: CookRead;
  /** The fuel of one pot, in `kg`: the fuel of the heat and the full rate for the time of the rolling boil. */
  readonly fuel: CookRead;
}

/** A method with an input and no converter, and the reasons. */
export interface WaterTreatNoRead {
  readonly method: WaterMethod;
  readonly why: string;
}

/** The water fragment, the line of the boil and the methods with no converter. */
export interface WaterTreatResult {
  readonly layer: WaterTreatFragment;
  /** The line of one pot. The result has it only with the input `boil`. */
  readonly boil?: WaterBoilLine | undefined;
  readonly noReads: readonly WaterTreatNoRead[];
  /** True when each method with an input has a converter. */
  readonly read: boolean;
}

const read = (value: number, unit: string, bound?: RateBound): CookRead => (bound === undefined ? { read: true, value, unit } : { read: true, value, unit, bound });
const noRead = (why: string): CookRead => ({ read: false, why });

/** All the kinds of germs. A filter that removes all of them needs no chemical after it. */
const ALL_GERMS: readonly WaterGerm[] = ["parasites", "bacteria", "viruses"];

/** This function gives the amount of an input, or throws a `RangeError` for an amount that is not a finite number of 0 or more. */
function amountOf(value: number, what: string): number {
  if (!(Number.isFinite(value) && value >= 0)) throw new RangeError(`The ${what} is ${String(value)}. It must be a finite number of 0 or more.`);
  return value;
}

/** This function gives the rate of an input, or throws a `RangeError` for a rate that is not a finite number above 0. */
function rateOf(value: number, what: string): number {
  if (!(Number.isFinite(value) && value > 0)) throw new RangeError(`The ${what} is ${String(value)}. It must be a finite number above 0.`);
  return value;
}

/** The inputs of the boil line that come from the catalog and the input. */
interface BoilContext {
  readonly stove: StoveFacts;
  readonly potL: number;
  readonly share: StoveShare | undefined;
  readonly startC: number;
  /** The energy of the fuel in `kJ/kg`, and its heating value, or `undefined` when the fuel has no cited energy. */
  readonly fuelEnergy: { readonly perKg: number; readonly heating: HeatingValue } | undefined;
  readonly elevationM: number | undefined;
}

/**
 * This function gives the line of one pot of the boil. Each missing fact gives a no read of the fuel with its reason.
 * It has the rules of the cook line, with the water of the pot and no food:
 * - The heat is the water mass times `WATER_SPECIFIC_HEAT` times the rise to `BOIL_CELSIUS`. The water mass takes `WATER_DENSITY_MAX`.
 * - The fuel of the heat comes from the share or from the boil yield of the stove. When the two give a fuel, the line takes the most.
 * - The rolling boil adds the full rate of the stove for its time. Thus the boil needs a stove rate.
 * - A stove rate with the bound `most` gives the fuel as a most. A least rate gives too little fuel, so it gives a no read.
 */
function boilLine(context: BoilContext): WaterBoilLine {
  const { stove, potL, share, startC, fuelEnergy, elevationM } = context;
  const boilMin = elevationM !== undefined && elevationM > LONG_BOIL_ELEVATION.value ? LONG_BOIL_MINUTES.value : BOIL_MINUTES.value;
  const boil = read(boilMin, "min");
  // Below sea level, water boils above 100 °C. The rise to 100 °C then gives too little heat.
  // At a high place, water boils below 100 °C. The rise to 100 °C then gives more heat than the true rise.
  const heat =
    elevationM !== undefined && elevationM < 0
      ? noRead(`The elevation is ${String(elevationM)} m. Below sea level, water boils above ${String(BOIL_CELSIUS)} °C, and the model has no cited boil point there.`)
      : read(potL * WATER_DENSITY_MAX.value * WATER_SPECIFIC_HEAT.value * (BOIL_CELSIUS - startC), "kJ");

  const why: string[] = [];
  if (!heat.read) why.push(`The heat to boil is a no read. ${heat.why}`);
  // The fuel of the rolling boil is the rate times the time. A most rate gives a most fuel. A least rate gives too little fuel.
  const bound: unknown = stove.rate !== undefined && "bound" in stove.rate ? stove.rate.bound : undefined;
  const rate = stove.rate === undefined || (bound !== undefined && bound !== "most") ? undefined : stoveRate(stove.rate);
  if (stove.rate === undefined) why.push(`The stove of ${stove.fuel} has no cited fuel rate. The rolling boil needs it.`);
  else if (bound === "least") why.push("The fuel rate of the stove has the bound least. A least rate gives too little fuel for the rolling boil.");
  else if (bound !== undefined && bound !== "most") why.push(`The fuel rate of the stove has the bound ${String(bound)}. Only a rate with no bound, or with the bound most, gives the fuel.`);
  else if (rate === undefined) why.push(`The fuel rate of the stove is in ${stove.rate.unit} for each ${stove.rate.per.unit}, which is not an energy or a mass in a time.`);

  // The fuel mass for each minute at the full rate, in kg/min. An energy rate converts only through the cited fuel energy of the same heating value.
  let fuelPerMin: number | undefined;
  if (rate?.kind === "mass") fuelPerMin = rate.perMin;
  else if (rate?.kind === "energy") {
    if (fuelEnergy === undefined) why.push(`The fuel ${stove.fuel} has no cited energy, so the energy rate of the stove gives no fuel mass.`);
    else if (stove.heating === undefined) why.push("The energy rate of the stove has no heating value.");
    else if (stove.heating !== fuelEnergy.heating) why.push(`The stove rate is for the ${stove.heating} heating value, and the energy of the fuel ${stove.fuel} is the ${fuelEnergy.heating} value.`);
    else fuelPerMin = rate.perMin / fuelEnergy.perKg;
  }

  // The heat of the stove into the pot for each minute, in kJ/min, from the share. The boil yield gives the heat of 1 kg of fuel with no share.
  const heatWhy: string[] = [];
  let potPerMin: number | undefined;
  if (share === undefined) heatWhy.push("No cited stove share gives the part of the stove heat that goes into the pot.");
  else if (rate !== undefined) {
    if (rate.kind === "energy") {
      if (stove.heating !== share.heating) heatWhy.push(`The stove share is for the ${share.heating} heating value, and the stove rate is for the ${String(stove.heating ?? "unknown")} heating value.`);
      else potPerMin = rate.perMin * share.value;
    } else if (fuelEnergy === undefined) heatWhy.push(`The fuel ${stove.fuel} has no cited energy, so its mass rate gives no heat for the boil.`);
    else if (fuelEnergy.heating !== share.heating) heatWhy.push(`The stove share is for the ${share.heating} heating value, and the energy of the fuel ${stove.fuel} is the ${fuelEnergy.heating} value.`);
    else potPerMin = rate.perMin * fuelEnergy.perKg * share.value;
  }
  const fromYield = stove.boil === undefined ? { why: "The stove has no cited boil yield." } : yieldHeat(stove.boil, stove.adverse);
  if ("why" in fromYield) heatWhy.push(fromYield.why);

  if (why.length > 0 || !heat.read || fuelPerMin === undefined || !(fuelPerMin > 0)) return { heat, boil, fuel: noRead(why.join(" ")) };
  const heatFuels = [...(potPerMin !== undefined && potPerMin > 0 ? [(heat.value / potPerMin) * fuelPerMin] : []), ...("perKg" in fromYield ? [heat.value / fromYield.perKg] : [])];
  if (heatFuels.length === 0) return { heat, boil, fuel: noRead(`The fuel of the heat to boil is a no read. ${heatWhy.join(" ")}`) };
  const rateBound: RateBound | undefined = bound === "most" ? "most" : undefined;
  return { heat, boil, fuel: read(Math.max(...heatFuels) + boilMin * fuelPerMin, "kg", rateBound) };
}

/**
 * This function gives the converters that make raw water safe, and the stores of their supplies, as a fragment of an endurance layer.
 *
 * - Each converter takes raw water (`RAW_WATER`) and gives the same volume of safe water in `water.stored`, the resource of the drinking water.
 *   Thus the drinking draw and the cook converters take it. A take of `water.stored` uses the stored water first, then the converters.
 * - The raw water is a store of the fragment, from the input `raw`. With a store, `enduranceOf` reads the days in one sweep.
 *   A source converter (a limit `perDay` and no inputs) also works in the engine, for example a stream. But a source makes the query read the days in segments up to a horizon, as for a season.
 *   A caller can add such a source that gives `RAW_WATER` in place of the store.
 * - The filter converter takes 1 L of raw water and 1 L of `FILTER_CAPACITY` for each liter. The store of the capacity is the count of filters times the liters of one filter, a fact of its label.
 *   Only a filter that removes all the germs of `FILTER_RATINGS` gives safe water alone: a reverse osmosis filter.
 *   Each other class also takes the dose of a chemical (`FILTER_DISINFECT`): the bleach dose, else the tablet dose. With no such dose, the filter has a no read.
 * - The bleach converter takes 1 L of raw water and the cited dose of `BLEACH_DOSES` for the strength of the bleach, in `mL`.
 *   With the input `cloudy`, the dose is `CLOUDY_BLEACH_FACTOR` times the table. A strength with no cited dose gives a no read.
 * - The tablet converter takes 1 L of raw water and `1 / liters` tablets, from the label of the tablet.
 * - The boil converter takes the water of one pot and its fuel, and gives the water of the pot.
 *   The fuel is the fuel of the heat to the boil and the full rate for the rolling boil.
 *   The rolling boil takes `BOIL_MINUTES`, and `LONG_BOIL_MINUTES` above `LONG_BOIL_ELEVATION`.
 *   Below sea level, the heat and the fuel are a no read.
 *
 *   The steam of the boil takes some water. No cited rate gives it, so the converter gives back all the water of the pot.
 * - The order of the converters is the take order: filter, bleach, tablet, boil. Each one gives 1 L of safe water for each liter of raw water.
 *   Thus the order does not change the use of the raw water.
 * - The wait (`CHLORINE_WAIT`) does not change the days. A store of safe water gives the water of the wait.
 *
 * With no raw water, no converter has an input, so the days do not change. With raw water and no fuel, filter, bleach or tablet, the days do not change.
 * When a treatment supply is used up first, the field `binding` of `enduranceOf` names its resource.
 *
 * The function is pure.
 *
 * @param input - The raw water, the treatment supplies, the boil and the start of the `id` values
 * @returns The fragment, the line of one pot of the boil and the methods with no converter
 * @throws RangeError when an amount is not a finite number of 0 or more
 * @throws RangeError when the liters of a filter or a tablet are not above 0
 * @throws RangeError when the filter class is not in `FILTER_RATINGS`
 * @throws RangeError when the pot is not a volume above 0, or when the share is not above 0 and up to 1
 * @throws RangeError when the start is not from 0 up to less than 100 °C
 * @throws RangeError when the elevation is not a finite number of metres
 * @throws RangeError when the stove is a product with no stove facts
 * @throws RangeError when the catalog has no resource of the fuel in a unit of mass
 */
export function waterTreatFragment(input: WaterTreatInput): WaterTreatResult {
  const prefix = input.prefix ?? "treat";
  const units = new Map<string, string>([
    [RAW_WATER, "L"],
    [STORED_WATER, "L"],
    [FILTER_CAPACITY, "L"],
    [BLEACH_STOCK, "mL"],
    [TABLET_STOCK, "{each}"],
  ]);
  const stores: FragmentStore[] = [];
  const converters: WaterConverter[] = [];
  const noReads: WaterTreatNoRead[] = [];
  const safe = (litres: number): { readonly resource: string; readonly amount: number } => ({ resource: STORED_WATER, amount: litres });
  const raw = { resource: RAW_WATER, amount: 1 };

  if (input.raw !== undefined) stores.push({ id: `${prefix}:raw`, resource: RAW_WATER, amount: amountOf(input.raw.liters, "raw water") });

  // The dose of each chemical for 1 L of raw water.
  let bleachDose: number | undefined;
  if (input.bleach !== undefined) {
    const { percent } = input.bleach;
    stores.push({ id: `${prefix}:bleach`, resource: BLEACH_STOCK, amount: amountOf(input.bleach.milliliters, "bleach") });
    const dose = BLEACH_DOSES.find((row) => percent >= row.low && percent <= row.high);
    if (dose === undefined) noReads.push({ method: "bleach", why: `The bleach has ${String(percent)}% sodium hypochlorite. The cited doses are for 5% to 9% and for 1% only.` });
    else bleachDose = dose.milliliters * (input.cloudy === true ? CLOUDY_BLEACH_FACTOR.value : 1);
  }
  let tabletDose: number | undefined;
  if (input.tablet !== undefined) {
    const liters = rateOf(input.tablet.liters, "water of one tablet");
    stores.push({ id: `${prefix}:tablet`, resource: TABLET_STOCK, amount: amountOf(input.tablet.count, "count of tablets") });
    tabletDose = 1 / liters;
  }

  if (input.filter !== undefined) {
    const { rating } = input.filter;
    const record = FILTER_RATINGS.find((item) => item.rating === rating);
    if (record === undefined) throw new RangeError(`The filter class ${String(rating)} is not a class of FILTER_RATINGS.`);
    const liters = rateOf(input.filter.liters, "capacity of one filter");
    stores.push({ id: `${prefix}:filter`, resource: FILTER_CAPACITY, amount: liters * amountOf(input.filter.count, "count of filters") });
    const missing = ALL_GERMS.filter((germ) => !record.removes.includes(germ));
    const chemical =
      missing.length === 0
        ? []
        : bleachDose !== undefined
          ? [{ resource: BLEACH_STOCK, amount: bleachDose }]
          : tabletDose !== undefined
            ? [{ resource: TABLET_STOCK, amount: tabletDose }]
            : undefined;
    if (chemical === undefined)
      noReads.push({
        method: "filter",
        why: `The filter class ${rating} does not remove ${missing.join(" or ")}. After such a filter, CDC tells to add a chemical disinfectant, and the input has no bleach or tablet dose with a read.`,
      });
    else converters.push({ id: `${prefix}:filter`, takes: [raw, { resource: FILTER_CAPACITY, amount: 1 }, ...chemical], gives: safe(1) });
  }
  if (bleachDose !== undefined) converters.push({ id: `${prefix}:bleach`, takes: [raw, { resource: BLEACH_STOCK, amount: bleachDose }], gives: safe(1) });
  if (tabletDose !== undefined) converters.push({ id: `${prefix}:tablet`, takes: [raw, { resource: TABLET_STOCK, amount: tabletDose }], gives: safe(1) });

  let boil: WaterBoilLine | undefined;
  if (input.boil !== undefined) {
    const spec = input.boil;
    const potL = inUnit(spec.pot.value, spec.pot.unit, "L");
    if (potL === undefined || !(potL > 0)) throw new RangeError(`The pot ${String(spec.pot.value)} ${spec.pot.unit} is not a volume above 0.`);
    const { share } = spec;
    if (share !== undefined && !(share.value > 0 && share.value <= 1)) throw new RangeError(`The stove share is ${String(share.value)}. It must be above 0 and up to 1.`);
    const startC = spec.start?.celsius ?? COLD_START_CELSIUS;
    if (!(startC >= 0 && startC < BOIL_CELSIUS)) throw new RangeError(`The start temperature is ${String(startC)} °C. It must be from 0 up to less than ${String(BOIL_CELSIUS)} °C.`);
    const elevationM = spec.elevation?.meters;
    if (elevationM !== undefined && !Number.isFinite(elevationM)) throw new RangeError(`The elevation is ${String(elevationM)} m. It must be a finite number of metres.`);
    const stove = stoveOf(spec.catalog, spec.stove);
    const fuel = spec.catalog.resources.find((resource) => resource.code === stove.fuel);
    const fuelUnitPerKg = fuel === undefined ? undefined : inUnit(1, "kg", fuel.unit);
    if (fuel === undefined || fuelUnitPerKg === undefined) throw new RangeError(`The catalog has no resource "${stove.fuel}" in a unit of mass for the fuel of the stove.`);
    const perKg = fuelEnergyPerMass(fuel);
    const line = boilLine({
      stove,
      potL,
      share,
      startC,
      fuelEnergy: perKg === undefined || fuel.fuelEnergy === undefined ? undefined : { perKg: valueIn(perKg, "kJ/kg"), heating: fuel.fuelEnergy.heating },
      elevationM,
    });
    boil = line;
    units.set(fuel.code, fuel.unit);
    if (line.fuel.read)
      converters.push({
        id: `${prefix}:boil`,
        ...(spec.device === undefined ? {} : { device: spec.device }),
        takes: [
          { resource: RAW_WATER, amount: potL },
          { resource: fuel.code, amount: line.fuel.value * fuelUnitPerKg },
        ],
        gives: safe(potL),
      });
    else noReads.push({ method: "boil", why: line.fuel.why });
  }

  const codes = [...new Set([...stores.map((store) => store.resource), ...converters.flatMap((converter) => [...converter.takes.map((take) => take.resource), converter.gives.resource])])];
  return {
    layer: {
      schema: "endurance/1",
      levels: [],
      resources: codes.map((code) => ({ code, unit: units.get(code) ?? "" })),
      stores,
      draws: [],
      converters,
    },
    ...(boil === undefined ? {} : { boil }),
    noReads,
    read: noReads.length === 0,
  };
}
