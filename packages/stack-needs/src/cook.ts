import type { Source } from "@mark1russell7/guidebook";
import { cookTimeMass, foodEnergyPerMass, fuelEnergyPerMass, giftsOf, cookWater, quickSoakWater, soakWater, unsoakedCookWater, type CitedSpan, type HeatingValue, type RateBound, type StoveFacts, type SupplyCatalog, type SupplyProduct, type SupplyResource } from "@mark1russell7/market/supplies";
import { valueIn, type Quantity } from "@mark1russell7/quantity";
import { FOOD_NEED, FORMULA_POWDER, STORED_WATER } from "./uses.ts";
import { inUnit, stoveOf, stoveRate, yieldHeat } from "./stove.ts";
import { BOIL_CELSIUS, WATER_DENSITY_MAX, WATER_SPECIFIC_HEAT, type CookConstant } from "./water-facts.ts";

// The water and the fuel to cook the dry food of a buy list, as converters of an endurance layer.
// One run of a converter is one pot: the dry food, the cook water and the fuel of the pot give the food energy of the pot.
// Thus a dry food with no fuel or no water gives no meal. The records have the form of `Converter` of stack-endurance.
// Each value comes from a cited fact of the catalog, a cited input or a cited constant. A missing fact gives a no read.

/**
 * The source of the elevation limit of the cook time: Guide 1 of the USDA Complete Guide to Home Canning. It is a work of the United States federal government.
 * The guide is about canning. The model takes from it only the elevation where a time for a boil at sea level stops being enough.
 */
export const USDA_CANNING_GUIDE_SOURCE: Source = {
  id: "usda-home-canning-guide-1",
  title: "Complete Guide to Home Canning, Guide 1: Principles of Home Canning (Agriculture Information Bulletin No. 539, revised 2015)",
  url: "https://nchfp.uga.edu/papers/guide/GUIDE01_HomeCan_rev0715.pdf",
  license: "us-public-domain",
  checked: "2026-11-24",
  by: "U.S. Department of Agriculture, through the National Center for Home Food Preservation",
  terms: "https://www.usa.gov/government-copyright",
  sha256: "60d1e1a74a9fe61c19e6f5312a76d291905a8ca51b28d0def04c677294416d86",
};

/**
 * The lowest elevation where the cited cook times stop being enough: 1000 ft, which is 304.8 m. Since 0.10.6.
 * The cook times of the catalog are for a boil at sea level. USDA Guide 1 tells that a sea-level time gives spoilage from 1000 ft, because water boils at a lower temperature.
 * The model has no cited rule for the longer time. Thus, from this elevation, the cook time and the fuel are a no read.
 */
export const SEA_LEVEL_TIME_ELEVATION: CookConstant = {
  value: 304.8,
  unit: "m",
  source: USDA_CANNING_GUIDE_SOURCE,
  locator: "Page 1-10, Process adjustments at high altitudes: the process time for sea level is not enough at altitudes of 1,000 feet or more, because water boils at lower temperatures.",
  note: "1000 ft times 0.3048 m/ft is 304.8 m. The guide gives the limit for the process time of canning. The model applies the same limit to the cook time of a dry food in boiling water.",
};

/** The elevation of the cook, with the citation of the caller, for example the elevation of the home. Since 0.10.6. */
export interface CookElevation {
  /** The elevation above sea level in `m`. A place below sea level has a negative value. */
  readonly meters: number;
  /** The citation of the value: the `id` of a fact or a source of the caller. */
  readonly cite: string;
}

/**
 * The default start temperature of the cook water, in °C: 0, the freezing point. Liquid water at the pressure of the sea is
 * not colder. Thus the default gives the most heat. A caller gives a warmer start with its citation.
 */
export const COLD_START_CELSIUS = 0;

/** The start temperature of the cook water, with the citation of the caller, for example a read of the stored water. */
export interface CookStart {
  /** The temperature in °C, from 0 up to less than `BOIL_CELSIUS`. */
  readonly celsius: number;
  /** The citation of the value: the `id` of a fact or a source of the caller. */
  readonly cite: string;
}

/**
 * The stove share is the part of the heat of the fuel that goes into the water and the food of the pot.
 * Its value is from more than 0 to 1, with its citation. The heat of the pot itself is in the losses. `heating` tells the heating value of the fuel energy that the share applies to.
 */
export interface StoveShare {
  readonly value: number;
  readonly heating: HeatingValue;
  /** The citation of the value: the `id` of a fact or a source of the caller. */
  readonly cite: string;
}

/**
 * The soak method of the dry food. Since 0.10.5.
 * - `cold`: the cold soak, `soak` of market. The soak water gets no heat and no fuel.
 * - `quick`: the quick soak, `quickSoak` of market. The soak water boils for its cited boil time, then the food stands off the heat.
 * - `none`: no soak. The cook time is `unsoakedTime` of market.
 */
export type SoakMethod = "cold" | "quick" | "none";

/** The inputs of the cook fragment. */
export interface CookFragmentInput {
  /** The catalog of supplies of `@mark1russell7/market`. */
  readonly catalog: SupplyCatalog;
  /** The count of units of each product of the buy list, by the `id` of the product. */
  readonly units: Readonly<Record<string, number>>;
  /**
   * The food resources to cook from their own cook facts and food energy, by the code of the resource. Since 0.11.4.
   * An example is the harvest of a garden bed of stack-yields, for example `food.potato`. Each resource is a food in a unit of mass.
   * A resource with no cook water, no cook time or no food energy gives a no read, not 0.
   */
  readonly foods?: readonly string[] | undefined;
  /** The stove: the `id` of a product of the catalog with stove facts, or the cited stove facts of the caller. */
  readonly stove: string | StoveFacts;
  /**
   * The dry mass of the food of one pot, for example `{ "value": 0.5, "unit": "kg" }`. It is a plan of the caller. It has no default.
   * Give the smallest pot that the cook makes. A batch above the real pot gives too little fuel, because each pot takes its own cook time.
   */
  readonly batch: Quantity;
  /**
   * The stove share. It has no default. Without it, only a boil yield of the stove gives the fuel of the boil.
   * Without a share and a yield with a read, each fuel is a no read.
   */
  readonly share?: StoveShare | undefined;
  /** The start temperature of the cook water. The default is `COLD_START_CELSIUS`. */
  readonly start?: CookStart | undefined;
  /**
   * The elevation of the cook. It has no default. Without it, the model takes a cook at sea level. Since 0.10.6.
   * From `SEA_LEVEL_TIME_ELEVATION`, each cook time and fuel is a no read. Below sea level, each heat is a no read.
   */
  readonly elevation?: CookElevation | undefined;
  /**
   * The soak method of each dry food of the buy list. The default is `cold`, which gives the same lines as before 0.10.5. Since 0.10.5.
   * A product with no cited soak, cold or quick, takes no soak with each method.
   */
  readonly soak?: SoakMethod | undefined;
  /** The `id` of the stove in the stack. The converters stop when the stove stops. */
  readonly device?: string | undefined;
  /**
   * The stove time of one day: the most time that the stove burns in a day, for example `{ "value": 240, "unit": "min" }`. Since 0.10.9.
   * It is a plan of the caller, for example from the hours of the cook and the air of the room. It has no default.
   * With it, each converter has the limit `perDay` of stack-endurance: the whole pots of this time at the most stove time of one pot.
   * It needs `device`, so that the converters of the dry foods share the day of the stove.
   */
  readonly stoveDay?: Quantity | undefined;
  /** The start of the `id` of each converter. The default is `cook`. */
  readonly prefix?: string | undefined;
}

/**
 * A value of the cook model with a read, in its unit, or no read with the reasons. A no read is not 0.
 * A read with the field `bound` holds on one side only, because the stove rate is a bound. With `most`, the true value is at most the read.
 * A read with no field `bound` is the value of the model. Since 0.10.8.
 */
export type CookRead = { readonly read: true; readonly value: number; readonly unit: string; readonly bound?: RateBound | undefined } | { readonly read: false; readonly why: string };

/** The cook values of one dry food of the buy list, for one pot. */
export interface CookLine {
  /** The `id` of the product. For a food of the input `foods`, it is the code of the resource. */
  readonly product: string;
  /** The dry resource of the product, for example `food.rice-white-dry`. */
  readonly resource: string;
  /** The food energy of the dry food, in `kcal/kg`. */
  readonly energy: CookRead;
  /**
   * The cook water, in `L/kg` of dry food, from `cookWater` of market.
   * With no soak, a food with a cited soak takes `unsoakedCookWater` of market. Since 0.10.7.
   */
  readonly water: CookRead;
  /**
   * The soak water, in `L/kg` of dry food. The cook discards it. The water comes from the soak method (`soakMethod`):
   * - The cold soak (the default) takes `soakWater` of market. That water gets no heat and no fuel.
   * - The quick soak takes `quickSoakWater` of market. That water gets heat and fuel (`soakHeat`). Since 0.10.5.
   * - With no soak, the line has 0. Since 0.10.5.
   *
   * A product with no cited soak, cold or quick, has 0. A cited soak that does not convert to `L/kg` is a no read.
   * A product with a cold soak and no quick soak is a no read of the quick soak.
   */
  readonly soak: CookRead;
  /**
   * The soak method of the line, `quick` or `none`. A line of the cold soak, the default, has no field. Since 0.10.5.
   */
  readonly soakMethod?: "quick" | "none" | undefined;
  /**
   * The heat to boil the quick soak water and the dry food of one pot, in `kJ`. Only a line of the quick soak has the field. Since 0.10.5.
   * A product with no cited soak has 0.
   */
  readonly soakHeat?: CookRead | undefined;
  /** The heat to boil the cook water of one pot, in `kJ`. */
  readonly heat: CookRead;
  /**
   * The time of the stove for one pot: the boil time and the high end of the cook time, in `min`.
   * With the quick soak, it also has the boil time of the soak water and the high end of its boil span. The stand time is off the stove.
   * With no soak, the cook time of a soaked food is `unsoakedTime` of market.
   * A cook time for a mass of the food (the field `per` of market) is that time times the batch, divided by that mass. Since 0.11.3.
   * A stove rate with the bound `least` gives a most time, with `bound: "most"`. A limit of the runs of the stove in a day can use it.
   */
  readonly minutes: CookRead;
  /** The fuel of one pot, in `kg`. */
  readonly fuel: CookRead;
  /**
   * The fuel of one pot at the low end and at the high end of the typical range of the adverse factor, in `kg`.
   * The value of `fuel` is an estimate in this spread. The spread makes no claim of a floor or a ceiling.
   * A line has the field only when the stove has a typical range and the fuel has a read.
   */
  readonly fuelSpread?: { readonly low: number; readonly high: number; readonly unit: "kg" } | undefined;
}

/** A converter of the cook fragment, with the form of `Converter` of `@mark1russell7/stack-endurance`. */
export interface FragmentConverter {
  readonly id: string;
  readonly device?: string | undefined;
  readonly takes: readonly { readonly resource: string; readonly amount: number }[];
  readonly gives: { readonly need: string; readonly amount: number };
  /** The most pots of one day of the stove, from the input `stoveDay`. A converter has it only with a stove day. Since 0.10.9. */
  readonly perDay?: number | undefined;
}

/** The cook fragment of an endurance layer: the resources and one converter for each dry resource with a read. It has no store and no draw. */
export interface CookFragment {
  /** The format of an endurance layer, `endurance/1`. */
  readonly schema: "endurance/1";
  readonly levels: readonly string[];
  readonly resources: readonly { readonly code: string; readonly unit: string }[];
  readonly stores: readonly never[];
  readonly draws: readonly never[];
  readonly converters: readonly FragmentConverter[];
}

/** A dry resource of the buy list with no converter, and the reasons. */
export interface CookNoRead {
  readonly resource: string;
  readonly why: string;
}

/** The cook fragment, the line of each dry food and the dry resources with no converter. */
export interface CookFragmentResult {
  readonly layer: CookFragment;
  /** The line of each dry food of the buy list, in the order of the list. */
  readonly lines: readonly CookLine[];
  /** The dry resources with no converter. Their dry food gives no meal in the layer. */
  readonly noReads: readonly CookNoRead[];
  /** True when each dry resource of the buy list has a converter. When it is false, the cooked days are a lower limit. */
  readonly read: boolean;
}

const read = (value: number, unit: string, bound?: RateBound): CookRead => (bound === undefined ? { read: true, value, unit } : { read: true, value, unit, bound });
const noRead = (why: string): CookRead => ({ read: false, why });

/** The food of one cook line: a product of the buy list, or a food resource of the input `foods`. */
interface CookItem {
  /** The `id` of the product, or the code of the resource. */
  readonly id: string;
  /** The name of the food in a reason, for example `product test.grain-1kg` or `resource food.potato`. */
  readonly name: string;
  readonly cook: SupplyProduct["cook"];
}

/** The inputs of one line that do not change with the product. */
interface StoveContext {
  readonly stove: StoveFacts;
  readonly batchKg: number;
  readonly share: StoveShare | undefined;
  readonly startC: number;
  /** The energy of the fuel in `kJ/kg`, and its heating value, or `undefined` when the fuel has no cited energy. */
  readonly fuelEnergy: { readonly perKg: number; readonly heating: HeatingValue } | undefined;
  readonly method: SoakMethod;
  /** The elevation of the cook in `m`, or `undefined` for a cook at sea level. */
  readonly elevationM: number | undefined;
}

/**
 * This function gives the cook line of one dry food. Each missing fact gives a no read with its reason.
 * The fuel is a safe upper limit: the stove burns at its full rate for the boil time and the cook time.
 * A stove rate with a bound gives a read only on its safe side, with the field `bound: "most"`. A least rate gives the stove time and no fuel.
 * A most rate gives the fuel and no stove time. Another bound gives a no read of both.
 * At a high place the cook time is longer. From `SEA_LEVEL_TIME_ELEVATION`, the cook time and the fuel are a no read.
 * A boil fuel from an adverse factor is an estimate (`yieldHeat`), so that fuel is not a proven upper limit.
 */
function productEnergy(product: SupplyProduct, resource: string, perUnitKg: number | undefined, foodGifts: number): CookRead {
  if (foodGifts > 1) return noRead(`The product ${product.id} gives ${String(foodGifts)} foods. The catalog gives one energy for the whole product, not the energy of each food.`);
  if (product.energy === undefined) return noRead(`The product ${product.id} has no food energy in the catalog.`);
  if (!product.energy.read) return noRead(`The food energy of the product ${product.id} is a no read: ${product.energy.why}`);
  const kcal = inUnit(product.energy.amount, product.energy.unit, "kcal");
  if (kcal === undefined) return noRead(`The food energy of the product ${product.id} is in ${product.energy.unit}, which does not convert to kcal.`);
  if (perUnitKg === undefined || !(perUnitKg > 0)) return noRead(`The gift of ${resource} of the product ${product.id} has no read in kg.`);
  return read(kcal / perUnitKg, "kcal/kg");
}

/** This function gives the food energy of a food resource in `kcal/kg`, from `foodEnergyPerMass` of market. */
function resourceEnergy(food: SupplyResource): CookRead {
  const perMass = foodEnergyPerMass(food);
  return perMass === undefined ? noRead(`The resource ${food.code} has no food energy in the catalog.`) : read(valueIn(perMass, "kcal/kg"), "kcal/kg");
}

function cookLine(item: CookItem, resource: string, energy: CookRead, context: StoveContext): CookLine {
  const { stove, batchKg, share, startC, fuelEnergy, method, elevationM } = context;

  const facts = item.cook;
  const soaked = facts?.soak !== undefined || facts?.quickSoak !== undefined;
  // The cited cook water of a soaked food is for the food after its soak. An unsoaked food takes up more water, so that rate is too low.
  // Thus with no soak, a soaked food takes only its cited cook water with no soak.
  const unsoakedWater = method === "none" && soaked;
  const litres = unsoakedWater ? unsoakedCookWater(item) : cookWater(item);
  const water =
    unsoakedWater && facts?.unsoakedWater === undefined
      ? noRead(`The ${item.name} cites a soak and no cook water for the food with no soak. The cook water after a soak is too low for it.`)
      : unsoakedWater && litres === undefined
        ? noRead(`The unsoaked cook water of the ${item.name} does not convert to L/kg. A rate for each volume needs a bulk mass.`)
        : litres === undefined
        ? noRead(`The catalog cites no cook water for the ${item.name}, or no bulk mass for its water rate.`)
        : read(valueIn(litres, "L/kg"), "L/kg");
  // The soak water of the soak method. A product with no cited soak has none. A soak rate that gives no L/kg is a no read, not 0.
  const quickSoak = method === "quick" ? facts?.quickSoak : undefined;
  let soak: CookRead;
  if (method === "cold") {
    const soakLitres = facts?.soak === undefined ? undefined : soakWater(item);
    soak =
      facts?.soak === undefined
        ? read(0, "L/kg")
        : soakLitres === undefined
          ? noRead(`The soak water of the ${item.name} does not convert to L/kg. A rate for each volume needs a bulk mass.`)
          : read(valueIn(soakLitres, "L/kg"), "L/kg");
  } else if (method === "none" || !soaked) soak = read(0, "L/kg");
  else if (quickSoak === undefined)
    soak = noRead(`The ${item.name} cites a cold soak and no quick soak. The cold soak gives no water and no boil time for the quick soak.`);
  else {
    const quickLitres = quickSoakWater(item);
    soak = quickLitres === undefined ? noRead(`The quick soak water of the ${item.name} does not convert to L/kg. A rate for each volume needs a bulk mass.`) : read(valueIn(quickLitres, "L/kg"), "L/kg");
  }

  // The heat to boil one pot: the mass of the water and the dry food times the specific heat of water times the rise to the boil.
  // Below sea level, water boils above 100 °C. The rise to 100 °C then gives too little heat.
  const belowSea = elevationM !== undefined && elevationM < 0 ? `The elevation is ${String(elevationM)} m. Below sea level, water boils above ${String(BOIL_CELSIUS)} °C, and the model has no cited boil point there.` : undefined;
  const heat = !water.read
    ? noRead(`The heat to boil is a no read: ${water.why}`)
    : belowSea !== undefined
      ? noRead(`The heat to boil is a no read. ${belowSea}`)
      : read((water.value * WATER_DENSITY_MAX.value + 1) * batchKg * WATER_SPECIFIC_HEAT.value * (BOIL_CELSIUS - startC), "kJ");
  // The heat to boil the quick soak water, with the same rule. The dry food is in the soak water, so the mass also has the dry food.
  let soakHeat: CookRead | undefined;
  if (method === "quick") {
    if (!soak.read) soakHeat = noRead(`The heat of the quick soak is a no read: ${soak.why}`);
    else if (quickSoak === undefined) soakHeat = read(0, "kJ");
    else if (belowSea !== undefined) soakHeat = noRead(`The heat of the quick soak is a no read. ${belowSea}`);
    else soakHeat = read((soak.value * WATER_DENSITY_MAX.value + 1) * batchKg * WATER_SPECIFIC_HEAT.value * (BOIL_CELSIUS - startC), "kJ");
  }
  // The fields of the soak method. A line of the cold soak has none, so its shape stays as before 0.10.5.
  const methodFields = method === "cold" ? {} : { soakMethod: method, ...(soakHeat === undefined ? {} : { soakHeat }) };

  const why: string[] = [];
  if (!heat.read) why.push(heat.why);
  if (soakHeat !== undefined && !soakHeat.read) why.push(soakHeat.why);
  // The boil time of the quick soak: the high end of its span, as for the cook time. The stand time is off the heat, so it takes no fuel.
  let soakBoilMin = 0;
  if (quickSoak !== undefined) {
    // The check of the field stays, because a catalog of a caller can have a bad value.
    const boil = quickSoak.boil as CitedSpan | undefined;
    const boilMin = boil === undefined ? undefined : inUnit(boil.high, boil.unit, "min");
    if (boil === undefined) why.push(`The quick soak of the ${item.name} has no cited boil time.`);
    else if (boilMin === undefined || !(boilMin >= 0)) why.push(`The boil time of the quick soak of the ${item.name} is ${String(boil.high)} ${boil.unit}, which is not a time of 0 min or more.`);
    else soakBoilMin = boilMin;
  }
  // With no soak, a soaked food cooks for its unsoaked time. A food with no soak facts keeps its one cook time.
  const unsoaked = method === "none" && soaked;
  const time = unsoaked ? facts?.unsoakedTime : facts?.time;
  const timeName = unsoaked ? "unsoaked cook time" : "cook time";
  const citedMin = time === undefined ? undefined : inUnit(time.high, time.unit, "min");
  // A cook time for a mass of the food grows with the batch: a skillet bread cooks one piece after the other. Since 0.11.3.
  let timeKg: number | undefined;
  try {
    const mass = time === undefined ? undefined : cookTimeMass(time);
    timeKg = mass === undefined ? undefined : valueIn(mass, "kg");
  } catch {
    timeKg = Number.NaN;
  }
  const cookMin = citedMin === undefined || timeKg === undefined ? citedMin : timeKg > 0 ? (citedMin * batchKg) / timeKg : undefined;
  if (time === undefined)
    why.push(
      unsoaked
        ? `The ${item.name} cites a soak and no unsoaked cook time. The cook time of the food with no soak has no source.`
        : `The catalog cites no cook time for the ${item.name}.`,
    );
  else if (citedMin === undefined) why.push(`The ${timeName} of the ${item.name} is in ${time.unit}, which does not convert to min.`);
  else if (cookMin === undefined) why.push(`The ${timeName} of the ${item.name} is for a mass of the food that is not a mass above 0 kg.`);
  // The cited cook times are for a boil at sea level. From the cited elevation, the time is longer, and no cited rule gives it.
  if (elevationM !== undefined && elevationM >= SEA_LEVEL_TIME_ELEVATION.value)
    why.push(
      `The elevation is ${String(elevationM)} m. From ${String(SEA_LEVEL_TIME_ELEVATION.value)} m (1000 ft), water boils at a lower temperature and a cook time for sea level is not enough. No cited rule gives the longer time.`,
    );

  // A rate with a bound gives a read only on its safe side. The stove time falls when the rate rises, and the fuel of the cook time rises.
  // So a least rate gives the most stove time and too little fuel. A most rate gives the most fuel and too little stove time. An unknown bound has no side.
  const bound: unknown = stove.rate !== undefined && "bound" in stove.rate ? stove.rate.bound : undefined;
  const rateBound: RateBound | undefined = bound === "least" || bound === "most" ? bound : undefined;
  const rate = stove.rate === undefined || (bound !== undefined && rateBound === undefined) ? undefined : stoveRate(stove.rate);
  if (stove.rate === undefined) why.push(`The stove of ${stove.fuel} has no cited fuel rate.`);
  else if (bound !== undefined && rateBound === undefined)
    why.push(`The fuel rate of the stove has the bound ${String(bound)}. Only a rate with no bound, or with the bound least or most, gives a read.`);
  else if (rate === undefined) why.push(`The fuel rate of the stove is in ${stove.rate.unit} for each ${stove.rate.per.unit}, which is not an energy or a mass in a time.`);

  // The heat of the stove into the pot for each minute, in kJ/min. It needs a cited share with the same heating value as the energy rate.
  // A share or a boil yield gives the fuel of the boil. Each one that has a read gives a boil fuel, and the line takes the most.
  const boilWhy: string[] = [];
  let potPerMin: number | undefined;
  if (share === undefined) boilWhy.push("No cited stove share gives the part of the stove heat that goes into the pot.");
  else if (rate !== undefined) {
    if (rate.kind === "energy") {
      if (stove.heating !== share.heating) boilWhy.push(`The stove share is for the ${share.heating} heating value, and the stove rate is for the ${String(stove.heating ?? "unknown")} heating value.`);
      else potPerMin = rate.perMin * share.value;
    } else if (fuelEnergy === undefined) boilWhy.push(`The fuel ${stove.fuel} has no cited energy, so its mass rate gives no heat for the boil.`);
    else if (fuelEnergy.heating !== share.heating) boilWhy.push(`The stove share is for the ${share.heating} heating value, and the energy of the fuel ${stove.fuel} is the ${fuelEnergy.heating} value.`);
    else potPerMin = rate.perMin * fuelEnergy.perKg * share.value;
  }
  // The heat of 1 kg of fuel into the pot, from the boil yield of the stove. It needs no share and no energy of the fuel.
  const fromYield = stove.boil === undefined ? { why: "The stove has no cited boil yield." } : yieldHeat(stove.boil, stove.adverse);
  if ("why" in fromYield) boilWhy.push(fromYield.why);
  if (potPerMin === undefined && "why" in fromYield) why.push(`The fuel of the boil is a no read. ${boilWhy.join(" ")}`);

  // The fuel mass for each minute at the full rate, in kg/min. An energy rate converts only through the cited fuel energy of the same heating value.
  let fuelPerMin: number | undefined;
  if (rate?.kind === "mass") fuelPerMin = rate.perMin;
  else if (rate?.kind === "energy") {
    if (fuelEnergy === undefined) why.push(`The fuel ${stove.fuel} has no cited energy, so the energy rate of the stove gives no fuel mass.`);
    else if (stove.heating === undefined) why.push("The energy rate of the stove has no heating value.");
    else if (stove.heating !== fuelEnergy.heating) why.push(`The stove rate is for the ${stove.heating} heating value, and the energy of the fuel ${stove.fuel} is the ${fuelEnergy.heating} value.`);
    else fuelPerMin = rate.perMin / fuelEnergy.perKg;
  }

  if (why.length > 0 || !heat.read || cookMin === undefined || fuelPerMin === undefined || !(fuelPerMin > 0)) {
    const text = why.join(" ");
    return { product: item.id, resource, energy, water, soak, heat, minutes: noRead(text), fuel: noRead(text), ...methodFields };
  }
  // The boil fuel in kg: from the share, the boil time at the full rate; from the yield, the heat over the heat of 1 kg of fuel.
  const shareFuelsOf = (kJ: number): number[] => (potPerMin !== undefined && potPerMin > 0 ? [(kJ / potPerMin) * fuelPerMin] : []);
  const shareFuels = shareFuelsOf(heat.value);
  const boilFuels = [...shareFuels, ...("perKg" in fromYield ? [heat.value / fromYield.perKg] : [])];
  // The checks above give a share above 0 or a yield with a read. The guard keeps a line with no boil fuel from a value of -Infinity.
  if (boilFuels.length === 0) {
    const text = `The fuel of the boil is a no read. ${boilWhy.join(" ")}`;
    return { product: item.id, resource, energy, water, soak, heat, minutes: noRead(text), fuel: noRead(text), ...methodFields };
  }
  const boilFuel = Math.max(...boilFuels);
  // The fuel of the quick soak: the boil fuel of the soak heat by the same rule, and the full rate for the boil time of the soak.
  const soakKJ = quickSoak !== undefined && soakHeat?.read === true ? soakHeat.value : 0;
  const soakShareFuels = shareFuelsOf(soakKJ);
  const soakBoilFuel = quickSoak === undefined ? 0 : Math.max(...soakShareFuels, ...("perKg" in fromYield ? [soakKJ / fromYield.perKg] : []));
  const withSoak = (cook: number, soakPart: number): number => (quickSoak === undefined ? cook : cook + soakPart);
  // The stove time of a least rate is a most. The fuel of a most rate is a most: the boil fuel does not change with the rate.
  const minutes =
    rateBound === "most"
      ? noRead("The fuel rate of the stove has the bound most. A most rate gives too little stove time, so only the fuel has a read.")
      : read(withSoak(boilFuel / fuelPerMin + cookMin, soakBoilFuel / fuelPerMin + soakBoilMin), "min", rateBound === "least" ? "most" : undefined);
  if (rateBound === "least") {
    const text = "The fuel rate of the stove has the bound least. A least rate gives too little fuel for the cook time, so only the stove time has a read.";
    return { product: item.id, resource, energy, water, soak, heat, minutes, fuel: noRead(text), ...methodFields };
  }
  const fuel = read(withSoak(boilFuel + cookMin * fuelPerMin, soakBoilFuel + soakBoilMin * fuelPerMin), "kg", rateBound);
  // The fuel at each end of the typical range of the adverse factor. The share fuel stays in the most, as in the value.
  const spread = "spread" in fromYield ? fromYield.spread : undefined;
  if (spread === undefined) return { product: item.id, resource, energy, water, soak, heat, minutes, fuel, ...methodFields };
  const potFuel = (perKg: number): number =>
    withSoak(Math.max(...shareFuels, heat.value / perKg) + cookMin * fuelPerMin, Math.max(...soakShareFuels, soakKJ / perKg) + soakBoilMin * fuelPerMin);
  const fuelSpread = { low: potFuel(spread.atLow), high: potFuel(spread.atHigh), unit: "kg" as const };
  return { product: item.id, resource, energy, water, soak, heat, minutes, fuel, fuelSpread, ...methodFields };
}

/** This function tells if a resource of the catalog is a food. */
function isFood(catalog: SupplyCatalog, code: string): boolean {
  return catalog.resources.find((item) => item.code === code)?.kind === "food";
}

/**
 * This function tells if a resource of the catalog is a dry food to cook: a food resource in a unit of mass.
 * `FORMULA_POWDER` is not a food to cook: `formulaMixFragment` mixes it with water, with no fuel.
 */
function isDryFood(catalog: SupplyCatalog, code: string): boolean {
  if (code === FORMULA_POWDER) return false;
  const resource = catalog.resources.find((item) => item.code === code);
  return resource !== undefined && resource.kind === "food" && inUnit(1, resource.unit, "kg") !== undefined;
}

/**
 * This function gives the converters that cook the dry food of a buy list, with the water and the fuel of each pot.
 * Since 0.11.4, it also cooks each food resource of the input `foods` from its own cook facts, for example a harvest.
 *
 * - One run of a converter is one pot of `batch`. It takes the dry food, the cook water from `water.stored` and the fuel of the stove.
 *   It gives the food energy of the pot to the need `food.energy`. Thus a dry food with no fuel or no water gives no meal.
 * - The converter of a dry resource takes the worst line of its products: the most water, soak and fuel, and the least food energy.
 *   Since market 0.11.0, the check `supplies-cook-profile` gives the products of one dry resource equal cook values. The worst line is then the line of each product.
 *   A catalog with no such check can have products with unequal lines. Then the worst line gives too much water and fuel to the other products.
 * - The cook water is `cookWater` of market times the dry mass. It is the resource of the drinking water.
 * - The heat to boil is the mass of the water and the dry food times `WATER_SPECIFIC_HEAT` times the rise from the start to `BOIL_CELSIUS`.
 *   The water mass takes `WATER_DENSITY_MAX`. The dry food takes the specific heat of water, which is higher than its own.
 * - The boil time is the heat divided by the stove rate times the share. The time of the stove is the boil time plus the high end of the cook time.
 * - A boil yield of the stove (`boil` of market) gives the boil fuel with no share and no fuel energy.
 *   The boil fuel is the heat of the pot over the heat of 1 kg of fuel in the test.
 *   The test water takes `WATER_DENSITY_MIN`, and the rise goes from the cited start to the cited end of the test. The boil time is then the boil fuel over the mass rate.
 *   A yield with the bound `most`, or with no cited start or end, gives a no read. When the share and the yield both have a read, the line takes the most boil fuel.
 * - The adverse factor of the stove (`adverse` of market) multiplies the boil fuel of the yield, for cold, snow melt and wind. The cook part stays the rate times the cook time.
 *   A factor with the bound `most` gives the boil fuel at the top of its cited range, also from a yield with the bound `most`. That fuel is an estimate.
 *   So is the fuel from a factor with a typical range. The line then gives the fuel at each end of the range (`fuelSpread`).
 *   A factor with no bound is the value.
 *   A factor with the bound `least` gives a no read of the yield.
 * - The fuel is a safe upper limit: the stove burns at its full rate for all of that time. A boil fuel from an adverse factor is an estimate.
 * - The input `elevation` gives the elevation of the cook. Since 0.10.6. Without it, the model takes a cook at sea level.
 *   From `SEA_LEVEL_TIME_ELEVATION` (1000 ft, 304.8 m), the cook time of the catalog is not enough, and no cited rule gives the longer time.
 *   Thus each cook time and fuel is a no read there. The heat to 100 °C stays, because it is more than the heat to the true boil.
 *   Below sea level, water boils above 100 °C, so each heat, cook time and fuel is a no read.
 * - A stove rate with a bound gives a read only on its safe side. The fuel of the cook time is the rate times the time, and the stove time falls when the rate rises.
 *   So a least rate gives the stove time as a most and no fuel. A most rate gives the fuel as a most and no stove time. Another bound gives a no read of both.
 * - A rate in a mass gives the fuel directly. A rate in an energy gives a mass only through the cited energy of the fuel, with the same heating value.
 *
 * A dry food is a gift of a food resource in a unit of mass, except `FORMULA_POWDER`. `formulaMixFragment` gives its converter.
 * Each missing fact gives a line with no read and its reasons, not a figure.
 *
 * Two products of the list can give one dry resource, for example rice and oats. The converter then takes the worst case of their lines:
 * the most water, the most fuel and the least food energy. When a line of the resource has no read, the resource has no converter.
 * A store of the resource from a different fragment gets the converter of this list.
 *
 * The water take of a pot is the cook water and the soak water. The cook discards the soak water, so the soak adds to the water take.
 * The input `soak` gives the soak method. Since 0.10.5. A product with no cited soak, cold or quick, takes no soak water with each method.
 * - `cold`, the default: the soak water is `soakWater` of market. It adds no heat and no fuel. The lines are the same as before 0.10.5.
 * - `quick`: the soak water is `quickSoakWater` of market. Its heat to boil has the rule of the cook water, from the start temperature.
 *   The fuel adds the boil fuel of that heat. It also adds the full rate for the high end of the boil span (`quickSoak.boil`).
 *   The stand time is off the heat, so it adds no fuel.
 * - A product with a cold soak and no quick soak gives a no read of the quick soak. It does not take the cold soak.
 * - `none`: no soak water. A food with a cited soak, cold or quick, cooks for the high end of `unsoakedTime` of market.
 *   Such a food with no `unsoakedTime` gives a no read, because the cook time of the food with no soak has no source.
 *   Such a food takes the cook water `unsoakedCookWater` of market. Since 0.10.7. With none, the cook water is a no read.
 *   The cited cook water `cookWater` is for the food after its soak, and an unsoaked food takes up more water.
 *   A food with no soak facts keeps its cook time `time` and its cook water `cookWater`.
 *
 * A soak rate that does not convert to `L/kg` gives a no read.
 * A product that gives more than one food has no energy for each food, so its energy is a no read.
 *
 * The cook water is `water.stored`, the store of the drinking water. A cook can use tap water. The subset converter of
 * `householdFragment` also gives the bottled water of the buy list as `water.stored`. A drinking draw at a higher level of the same store takes
 * its water first, by the take order of `enduranceOf`. The drinking draw keeps back its days times its demand, which is all of the store.
 * Thus, when a case cuts the water supply, the dry food adds 0 days at each amount of stored water.
 *
 * With the input `stoveDay`, each converter has the limit `perDay`: the whole pots of the stove day at the most stove time of one pot.
 * A dry food with no read of the stove time, or with a stove time that is not a most, then has no converter.
 *
 * The function is pure.
 *
 * @param input - The catalog and the buy list, the stove, the dry mass of one pot, the share and the start temperature
 * @returns The fragment, the line of each dry food and the dry resources with no converter
 * @throws RangeError when the batch is not a mass above 0, or when the share is not above 0 and up to 1
 * @throws RangeError when the start is not from 0 up to less than 100 °C
 * @throws RangeError when the soak method is not `cold`, `quick` or `none`
 * @throws RangeError when the elevation is not a finite number of metres
 * @throws RangeError when the stove day is not a time above 0, or when it has no device
 * @throws RangeError when the stove is a product with no stove facts
 * @throws RangeError when the catalog has no product of an `id` of the buy list
 * @throws RangeError when the catalog has no resource of a code of `foods`, or when that resource is not a food in a unit of mass
 * @throws RangeError when the catalog has no resource of the fuel in a unit of mass
 * @throws RangeError when a converter has a read and the catalog has no resource `water.stored` in a unit of volume
 * @throws RangeError for the errors of `giftsOf`
 */
export function cookFragment(input: CookFragmentInput): CookFragmentResult {
  const { catalog, units } = input;
  const batchKg = inUnit(input.batch.value, input.batch.unit, "kg");
  if (batchKg === undefined || !(batchKg > 0)) throw new RangeError(`The batch ${String(input.batch.value)} ${input.batch.unit} is not a mass above 0.`);
  const { share } = input;
  if (share !== undefined && !(share.value > 0 && share.value <= 1)) throw new RangeError(`The stove share is ${String(share.value)}. It must be above 0 and up to 1.`);
  const startC = input.start?.celsius ?? COLD_START_CELSIUS;
  if (!(startC >= 0 && startC < BOIL_CELSIUS)) throw new RangeError(`The start temperature is ${String(startC)} °C. It must be from 0 up to less than ${String(BOIL_CELSIUS)} °C.`);
  const method = input.soak ?? "cold";
  if (method !== "cold" && method !== "quick" && method !== "none") throw new RangeError(`The soak method is ${String(method)}. It must be cold, quick or none.`);
  const elevationM = input.elevation?.meters;
  if (elevationM !== undefined && !Number.isFinite(elevationM)) throw new RangeError(`The elevation is ${String(elevationM)} m. It must be a finite number of metres.`);
  const stoveDayMin = input.stoveDay === undefined ? undefined : inUnit(input.stoveDay.value, input.stoveDay.unit, "min");
  if (input.stoveDay !== undefined && (stoveDayMin === undefined || !(stoveDayMin > 0)))
    throw new RangeError(`The stove day ${String(input.stoveDay.value)} ${input.stoveDay.unit} is not a time above 0.`);
  if (input.stoveDay !== undefined && input.device === undefined) throw new RangeError("A stove day needs the device of the stove. Then the converters of the dry foods share its day.");
  const stove = stoveOf(catalog, input.stove);
  const fuel = catalog.resources.find((resource) => resource.code === stove.fuel);
  const fuelUnitPerKg = fuel === undefined ? undefined : inUnit(1, "kg", fuel.unit);
  if (fuel === undefined || fuelUnitPerKg === undefined) throw new RangeError(`The catalog has no resource "${stove.fuel}" in a unit of mass for the fuel of the stove.`);
  const perKg = fuelEnergyPerMass(fuel);
  const context: StoveContext = {
    stove,
    batchKg,
    share,
    startC,
    fuelEnergy: perKg === undefined || fuel.fuelEnergy === undefined ? undefined : { perKg: valueIn(perKg, "kJ/kg"), heating: fuel.fuelEnergy.heating },
    method,
    elevationM,
  };

  const unitOf = new Map(catalog.resources.map((resource) => [resource.code, resource.unit]));
  const lines: CookLine[] = [];
  for (const [id, count] of Object.entries(units)) {
    if (!(count > 0)) continue;
    const product = catalog.products.find((item) => item.id === id);
    if (product === undefined) throw new RangeError(`The catalog has no product "${id}".`);
    if (product.kind !== "food") continue;
    const gifts = giftsOf(catalog, id, 1);
    const foodGifts = gifts.filter((gift) => isFood(catalog, gift.resource)).length;
    for (const gift of gifts) {
      if (!isDryFood(catalog, gift.resource)) continue;
      const perUnitKg = gift.read ? inUnit(gift.amount, gift.unit, "kg") : undefined;
      lines.push(cookLine({ id: product.id, name: `product ${product.id}`, cook: product.cook }, gift.resource, productEnergy(product, gift.resource, perUnitKg, foodGifts), context));
    }
  }
  // A food resource cooks from its own cook facts and food energy, for example the harvest of a garden bed.
  for (const code of input.foods ?? []) {
    const food = catalog.resources.find((item) => item.code === code);
    if (food === undefined) throw new RangeError(`The catalog has no resource "${code}" of the foods to cook.`);
    if (!isDryFood(catalog, code)) throw new RangeError(`The resource "${code}" of the foods to cook is not a food to cook in a unit of mass.`);
    lines.push(cookLine({ id: code, name: `resource ${code}`, cook: food.cook }, code, resourceEnergy(food), context));
  }

  const prefix = input.prefix ?? "cook";
  const converters: FragmentConverter[] = [];
  const noReads: CookNoRead[] = [];
  for (const resource of [...new Set(lines.map((line) => line.resource))]) {
    const own = lines.filter((line) => line.resource === resource);
    const why = own.flatMap((line) => [line.energy, line.water, line.soak, line.fuel].flatMap((value) => (value.read ? [] : [`${line.product}: ${value.why}`])));
    // A limit of the pots of a day needs a most stove time of each pot. A converter with no limit can cook more pots than the stove day gives.
    if (stoveDayMin !== undefined)
      for (const line of own) {
        if (!line.minutes.read) why.push(`${line.product}: ${line.minutes.why} The stove day needs the stove time of each pot.`);
        else if (line.minutes.bound !== undefined && line.minutes.bound !== "most") why.push(`${line.product}: The stove time has the bound ${line.minutes.bound}. The stove day needs a most stove time.`);
      }
    if (why.length > 0) {
      noReads.push({ resource, why: [...new Set(why)].join(" ") });
      continue;
    }
    const most = (pick: (line: CookLine) => CookRead): number => Math.max(...own.map((line) => valueOf(pick(line))));
    const least = (pick: (line: CookLine) => CookRead): number => Math.min(...own.map((line) => valueOf(pick(line))));
    const dryPerKg = inUnit(1, "kg", unitOf.get(resource) ?? "") ?? 1;
    const waterPerL = inUnit(1, "L", unitOf.get(STORED_WATER) ?? "");
    if (waterPerL === undefined) throw new RangeError(`The catalog has no resource "${STORED_WATER}" in a unit of volume for the cook water.`);
    converters.push({
      id: `${prefix}:${resource}`,
      ...(input.device === undefined ? {} : { device: input.device }),
      takes: [
        { resource, amount: batchKg * dryPerKg },
        // The cook water and the soak water of one pot. The worst line is the one with the most of the two together.
        { resource: STORED_WATER, amount: Math.max(...own.map((line) => valueOf(line.water) + valueOf(line.soak))) * batchKg * waterPerL },
        { resource: stove.fuel, amount: most((line) => line.fuel) * fuelUnitPerKg },
      ],
      gives: { need: FOOD_NEED, amount: least((line) => line.energy) * batchKg },
      // The whole pots of the stove day at the most stove time. A part of a pot is not a pot, so the limit rounds down.
      ...(stoveDayMin === undefined ? {} : { perDay: Math.floor(stoveDayMin / most((line) => line.minutes)) }),
    });
  }

  const codes = [...new Set(converters.flatMap((converter) => converter.takes.map((take) => take.resource)))];
  return {
    layer: {
      schema: "endurance/1",
      levels: [],
      resources: codes.map((code) => ({ code, unit: unitOf.get(code) ?? "" })),
      stores: [],
      draws: [],
      converters,
    },
    lines,
    noReads,
    read: noReads.length === 0,
  };
}

/** This function gives the value of a read. The caller tests the read first. */
function valueOf(value: CookRead): number {
  return value.read ? value.value : Number.NaN;
}
