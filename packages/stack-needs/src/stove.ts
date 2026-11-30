import type { CitedRate, StoveFacts, StoveFactor, StoveYield, SupplyCatalog } from "@mark1russell7/market/supplies";
import { valueIn } from "@mark1russell7/quantity";
import { BOIL_CELSIUS, WATER_DENSITY_MIN, WATER_SPECIFIC_HEAT } from "./water-facts.ts";

// The internal rules of a stove that the cook fragment and the water fragment share. The root entry does not give them.
// The water constants come from `water-facts.ts`, a leaf module. Thus the module does not import `cook.ts`, and the package has no import cycle.

/** This function gives the value of an amount in a unit, or `undefined` when the units do not convert. */
export function inUnit(value: number, from: string, to: string): number | undefined {
  try {
    const out = valueIn({ value, unit: from }, to);
    return Number.isFinite(out) ? out : undefined;
  } catch {
    return undefined;
  }
}

/** A fuel rate of a stove, in an energy or in a mass for each minute. */
export type StoveRate = { readonly kind: "energy"; readonly perMin: number } | { readonly kind: "mass"; readonly perMin: number };

/** This function gives a cited temperature of a boil yield in °C, or `undefined` when the value is not a finite number with a fact. */
function citedCelsius(value: unknown): number | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { celsius, fact } = value as { readonly celsius?: unknown; readonly fact?: unknown };
  return typeof celsius === "number" && Number.isFinite(celsius) && typeof fact === "string" ? celsius : undefined;
}

/**
 * This function gives the heat that 1 kg of fuel puts into the test water of a boil yield, in `kJ/kg`. Else it gives the reason of a no read.
 * The test water takes `WATER_DENSITY_MIN`. Thus the heat is not more than the true heat, so the fuel is not less.
 * The rise goes from the cited start to the cited end of the test, the boil point at the place of the test.
 * A warmer start or a colder end gives less heat. Thus each one needs its citation, and a yield with no cited start or end gives a no read.
 * An end of `BOIL_CELSIUS` is not a default: at a high place the test water boils at less, and that default gives too little fuel.
 * A yield with the bound `most` is a best case, so it gives too little fuel and a no read. A yield with the bound `least` or no bound gives a read.
 *
 * The adverse factor of the stove multiplies the boil fuel: cold, snow melt and wind take more fuel than the calm test.
 * The factor is relative to the cited calm yield. Thus the heat of 1 kg of fuel is the calm heat over the factor.
 * - A factor with the bound `most` gives the boil fuel at the top of its cited range. It also takes a yield with the bound `most`.
 *   The fuel is an estimate, not a proven upper limit: a source can give a typical range, not a ceiling.
 * - A factor with a typical range (`typical`) and no bound is an estimate in that range. It also takes a yield with the bound `most`.
 *   The function also gives the heat at each end of the range (`spread`), so a line can show the fuel at each end.
 * - A factor with no bound and no range is the value. It takes a yield with the bound `least` or no bound, as the calm case does.
 * - A factor with the bound `least` gives too little fuel, so it gives a no read. So does a factor that is not a finite number of 1 or more.
 * - A factor with a bound and a range, a range that is not `1 <= low <= high`, or a factor outside its range gives a no read.
 */
export function yieldHeat(
  boil: StoveYield,
  adverse: StoveFactor | undefined,
): { readonly perKg: number; readonly spread?: { readonly atLow: number; readonly atHigh: number } } | { readonly why: string } {
  const factorBound: unknown = adverse !== undefined && "bound" in adverse ? adverse.bound : undefined;
  const factor: unknown = adverse?.factor;
  if (adverse !== undefined) {
    if (typeof factor !== "number" || !Number.isFinite(factor) || !(factor >= 1))
      return { why: `The adverse factor of the stove is ${String(factor)}. It must be a finite number of 1 or more.` };
    if (factorBound !== undefined && factorBound !== "most")
      return { why: `The adverse factor of the stove has the bound ${String(factorBound)}. Only a factor with the bound most or no bound gives the boil fuel.${factorBound === "least" ? " A least factor gives too little fuel." : ""}` };
  }
  // The typical range of the factor. The check of the range stays, because a catalog of a caller can have a bad value.
  const typical: unknown = adverse !== undefined && "typical" in adverse ? adverse.typical : undefined;
  let range: { readonly low: number; readonly high: number } | undefined;
  if (typical !== undefined) {
    if (factorBound !== undefined) return { why: "The adverse factor of the stove has a bound and a typical range. A typical range is not a bound, so the factor must have only one of the two." };
    const low: unknown = typeof typical === "object" && typical !== null && "low" in typical ? typical.low : undefined;
    const high: unknown = typeof typical === "object" && typical !== null && "high" in typical ? typical.high : undefined;
    if (typeof low !== "number" || typeof high !== "number" || !Number.isFinite(low) || !Number.isFinite(high) || !(low >= 1) || !(high >= low))
      return { why: "The typical range of the adverse factor of the stove must have finite numbers with 1 <= low <= high." };
    if (typeof factor === "number" && !(factor >= low && factor <= high)) return { why: `The adverse factor of the stove is ${String(factor)}, outside its typical range ${String(low)} to ${String(high)}.` };
    range = { low, high };
  }
  const bound: unknown = "bound" in boil ? boil.bound : undefined;
  const estimate = adverse !== undefined && (factorBound === "most" || range !== undefined);
  if (bound !== undefined && bound !== "least" && !(bound === "most" && estimate))
    return { why: `The boil yield of the stove has the bound ${String(bound)}. Only a yield with the bound least or no bound gives the fuel, or a most yield with an adverse factor that has the bound most or a typical range.${bound === "most" ? " A most yield gives too little fuel for the boil." : ""}` };
  const startC = citedCelsius(boil.start);
  if (startC === undefined) return { why: "The boil yield of the stove has no cited start temperature. A colder start of the test gives too little fuel." };
  // The end of the test, the field `end` of market. The check of the value stays, because a catalog of a caller can have a bad value.
  const endC = citedCelsius(boil.end);
  if (endC === undefined)
    return { why: "The boil yield of the stove has no cited end temperature, the boil point of the test. At a high place the test water boils below 100 °C, so 100 °C gives too little fuel." };
  if (!(startC >= 0 && startC < endC && endC <= BOIL_CELSIUS))
    return { why: `The boil yield goes from ${String(startC)} °C to ${String(endC)} °C. The start must be from 0 °C, and less than the end. The end must be up to ${String(BOIL_CELSIUS)} °C.` };
  const litres = inUnit(boil.amount, boil.unit, "L");
  const fuelKg = inUnit(boil.per.amount, boil.per.unit, "kg");
  if (litres === undefined || fuelKg === undefined || !(litres > 0) || !(fuelKg > 0))
    return { why: `The boil yield of the stove is ${String(boil.amount)} ${boil.unit} for each ${String(boil.per.amount)} ${boil.per.unit}, which is not a volume above 0 for a mass above 0.` };
  const calm = (litres * WATER_DENSITY_MIN.value * WATER_SPECIFIC_HEAT.value * (endC - startC)) / fuelKg;
  const perKg = typeof factor === "number" ? calm / factor : calm;
  return range === undefined ? { perKg } : { perKg, spread: { atLow: calm / range.low, atHigh: calm / range.high } };
}

/** This function gives the fuel rate of a stove in `kJ/min` or `kg/min`. It gives `undefined` for a rate that is not an energy or a mass in a time. */
export function stoveRate(rate: CitedRate): StoveRate | undefined {
  const minutes = inUnit(rate.per.amount, rate.per.unit, "min");
  if (minutes === undefined || !(minutes > 0)) return undefined;
  const energy = inUnit(rate.amount, rate.unit, "kJ");
  if (energy !== undefined) return { kind: "energy", perMin: energy / minutes };
  const mass = inUnit(rate.amount, rate.unit, "kg");
  if (mass !== undefined) return { kind: "mass", perMin: mass / minutes };
  return undefined;
}

/** This function gives the stove facts of the input: the facts of the caller, or the facts of a product of the catalog. */
export function stoveOf(catalog: SupplyCatalog, stove: string | StoveFacts): StoveFacts {
  if (typeof stove !== "string") return stove;
  const product = catalog.products.find((item) => item.id === stove);
  if (product === undefined) throw new RangeError(`The catalog has no product "${stove}".`);
  if (product.stove === undefined) throw new RangeError(`The product "${stove}" has no stove facts.`);
  return product.stove;
}

