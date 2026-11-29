import { gate } from "@mark1russell7/guidebook";
import { SUPPLY_CATALOG, foodEnergyPerMass, type SupplyResource } from "@mark1russell7/market/supplies";
import { divide, quantity, valueIn, type Quantity } from "@mark1russell7/quantity";
import { DATE_HANDBOOKS, YIELD_CROPS, YIELD_FACTS, YIELD_FORMAT, YIELD_SOURCES, type CitedRate, type CropYield, type DatedRow, type YieldCatalog } from "./catalog.ts";
import { USUAL_DATES } from "./dates.ts";
import type { MonthDay, UsualRow, UsualWindow } from "./usual.ts";

// The records of a bed have the form of the records of `@mark1russell7/stack-endurance`. An add-on does not import a
// different add-on, so the form is a copy. The tests give the records to stack-endurance, so its types check the copy.

/** A season of a converter, with the form of `Season` of stack-endurance: the sow window, the delay and the runs. */
export interface BedSeason {
  /** The first sow day of the window of each year, as `MM-DD`. */
  readonly from: MonthDay;
  /** The last sow day of the window of each year, as `MM-DD`. */
  readonly to: MonthDay;
  /** The days from the sow day to the harvest, more than 0. */
  readonly delayDays: number;
  /** The runs of each sowing, 0 or more. */
  readonly runs: number;
}

/** A converter with a season, with the form of `Converter` of stack-endurance. One run takes `takes` and gives `gives`. */
export interface BedConverter {
  readonly id: string;
  readonly device?: string | undefined;
  readonly takes: readonly { readonly resource: string; readonly amount: number }[];
  readonly gives: { readonly resource: string; readonly amount: number };
  readonly season: BedSeason;
}

/** A direct use, with the form of `DirectUse` of stack-endurance: 1 unit of the resource gives `amount` of the need. */
export interface HarvestUse {
  readonly resource: string;
  readonly need: string;
  readonly amount: number;
}

/** The reference catalog of yields: USDA sources, crops and usual dates. */
export const YIELD_CATALOG: YieldCatalog = { format: YIELD_FORMAT, sources: YIELD_SOURCES, facts: YIELD_FACTS, crops: YIELD_CROPS, dates: USUAL_DATES };

/** The need of food energy, in kcal, with the code of `FOOD_NEED` of `@mark1russell7/stack-needs`. */
export const FOOD_ENERGY_NEED = "food.energy";

/** The unit of the harvest of one run of a bed: a mass for each square metre. */
export const HARVEST_UNIT = "kg/m^2";

const DAYS_BEFORE = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];

/** This function gives the day of a year with no leap day, from 0 for `01-01` to 364 for `12-31`. */
function dayOf(day: MonthDay): number {
  const match = /^(\d{2})-(\d{2})$/.exec(day);
  const month = Number(match?.[1]);
  const date = Number(match?.[2]);
  if (match === null || month < 1 || month > 12 || date < 1 || date > 31) throw new RangeError(`The day "${day}" is not MM-DD.`);
  return (DAYS_BEFORE[month - 1] ?? 0) + date - 1;
}

/** This function gives the span of a window: the most active span when the source gives it, else begin to end. */
function spanOf(window: UsualWindow): { from: MonthDay; to: MonthDay } | undefined {
  if (window.active !== undefined) return window.active;
  if (window.begin !== undefined && window.end !== undefined) return { from: window.begin, to: window.end };
  return undefined;
}

/** This function gives the middle day of a span, as a day of a year. A span with `from` after `to` goes across the end of the year. */
function middleOf(span: { from: MonthDay; to: MonthDay }): number {
  const from = dayOf(span.from);
  const length = (dayOf(span.to) - from + 365) % 365;
  return from + length / 2;
}

/**
 * This function gives the season of a sowing from a row of the usual dates, with `runs` runs.
 *
 * - The sow window is the most active span of the planting, when the row gives it, else the span from its begin to its end.
 * - The delay is the days from the middle of the sow window to the middle of the harvest window. The harvest window has
 *   the same rule. The delay is a whole number of days, 1 or more.
 *
 * @throws RangeError when the row gives no span of planting or of harvest, or when `runs` is less than 0
 */
export function seasonOf(row: UsualRow, runs: number): BedSeason {
  const planting = spanOf(row.planting);
  const harvest = spanOf(row.harvest);
  if (planting === undefined || harvest === undefined) throw new RangeError(`The row of ${row.crop} in ${row.state} gives no span of planting or of harvest.`);
  if (!Number.isFinite(runs) || runs < 0) throw new RangeError(`The runs of a season are 0 or more, not ${runs}.`);
  const delay = Math.round((middleOf(harvest) - middleOf(planting) + 365) % 365);
  return { from: planting.from, to: planting.to, delayDays: Math.max(1, delay), runs };
}

/** This function gives the amount of a cited rate as a quantity, for example 454 cwt/acre. */
function rateOf(rate: CitedRate): Quantity {
  return divide(quantity(rate.amount, rate.unit), quantity(rate.per.amount, rate.per.unit));
}

/** This function gives the harvest of a crop for each square metre, in `kg/m^2`. */
export function harvestPerArea(crop: CropYield): number {
  return valueIn(rateOf(crop.harvest), HARVEST_UNIT);
}

/** The input of a bed: one crop in one area, with its usual dates and its seed. */
export interface BedInput {
  /** The `id` of the converter. */
  readonly id: string;
  /** The `id` of the crop in the catalog, for example `potato`. */
  readonly crop: string;
  /** The area of the bed, for example 12 m^2. It is the runs of each sowing: one run is 1 m^2. */
  readonly area: Quantity;
  /** The row of the usual dates of the place of the bed. A row of the catalog, or a row of a local source. */
  readonly dates: UsualRow;
  /** The seed of 1 m^2, from the user: the catalog has no read of the seed. A seed of 0 is not a run. */
  readonly seed: { readonly resource: string; readonly amount: number };
  /** The `id` of the device of the bed in the stack, for example the garden. The converter stops when it stops. */
  readonly device?: string | undefined;
}

/** A bed as the records of an endurance layer: its converter and the food energy of its harvest. */
export interface Bed {
  readonly converter: BedConverter;
  /**
   * The food energy of 1 kg of the harvest, for a direct use of the harvest. The layer uses it only for a food that a
   * person eats with no cooking: the catalog does not tell which foods that is. A food to cook goes to a cook converter.
   */
  readonly energy: HarvestUse;
}

/** This function finds a crop of a catalog by its `id`. @throws RangeError when the catalog has no such crop */
export function cropOf(id: string, catalog: YieldCatalog = YIELD_CATALOG): CropYield {
  const crop = catalog.crops.find((each) => each.id === id);
  if (crop === undefined) throw new RangeError(`The yield catalog has no crop "${id}".`);
  return crop;
}

/** This function gives the rows of the usual dates of a crop, in the state when given. */
export function datesOf(crop: string, state?: string, catalog: YieldCatalog = YIELD_CATALOG): DatedRow[] {
  const { dates } = cropOf(crop, catalog);
  return catalog.dates.filter((row) => row.source === dates.source && dates.crops.includes(row.crop) && (state === undefined || row.state === state));
}

function resourceOf(code: string): SupplyResource | undefined {
  return SUPPLY_CATALOG.resources.find((each) => each.code === code);
}

/**
 * This function gives a bed as a converter with a season, and the food energy of its harvest.
 * One run is 1 m^2: it takes the seed of 1 m^2 and gives the harvest of 1 m^2 of the catalog, in kg.
 *
 * @throws RangeError when the catalog has no such crop, or when the seed is not more than 0
 * @throws RangeError when the resource of the harvest has no food energy in kg in the supply catalog
 * @throws Error when the area does not convert to m^2
 */
export function bedOf(input: BedInput, catalog: YieldCatalog = YIELD_CATALOG): Bed {
  const crop = cropOf(input.crop, catalog);
  const runs = valueIn(input.area, "m^2");
  if (!(input.seed.amount > 0)) throw new RangeError(`The seed of the bed "${input.id}" is more than 0, not ${input.seed.amount}.`);
  const resource = resourceOf(crop.resource);
  const energy = resource === undefined ? undefined : foodEnergyPerMass(resource);
  if (resource === undefined || energy === undefined || resource.unit !== "kg") {
    throw new RangeError(`The harvest "${crop.resource}" of ${crop.id} has no food energy in kg in the supply catalog.`);
  }
  return {
    converter: {
      id: input.id,
      ...(input.device === undefined ? {} : { device: input.device }),
      takes: [{ resource: input.seed.resource, amount: input.seed.amount }],
      gives: { resource: crop.resource, amount: harvestPerArea(crop) },
      season: seasonOf(input.dates, runs),
    },
    energy: { resource: crop.resource, need: FOOD_ENERGY_NEED, amount: valueIn(energy, "kcal/kg") },
  };
}

/** The codes of the findings of the gate of a yield catalog. */
export const YIELD_CODES = ["yields-format", "yields-duplicate", "yields-fact", "yields-rate", "yields-resource", "yields-dates", "yields-source"] as const;

/** A finding of the gate of a yield catalog. */
export interface YieldFinding {
  readonly level: "error" | "warning";
  readonly code: (typeof YIELD_CODES)[number] | string;
  readonly id: string;
  readonly message: string;
}

/**
 * This function gives the findings of a yield catalog: the gate of guidebook over its sources and facts, and these errors.
 *
 * - `yields-format`: the format is not `yield-catalog/1`.
 * - `yields-duplicate`: two crops have one `id`.
 * - `yields-fact`: a rate names no fact of the catalog, or its fact does not give its amount.
 * - `yields-rate`: a harvest is not more than 0, or it does not convert to `kg/m^2`.
 * - `yields-resource`: the resource of a harvest is not a food in kg with a food energy in the supply catalog of market.
 * - `yields-dates`: a crop has no row of its usual dates, or a row gives no span of planting or of harvest.
 * - `yields-source`: a row of the usual dates names a source that is not a handbook of the catalog.
 */
export function checkYields(catalog: YieldCatalog): YieldFinding[] {
  const findings: YieldFinding[] = gate(catalog.facts, catalog.sources).findings.map((each) => ({ level: each.level, code: each.code, id: each.id, message: each.message }));
  const error = (code: (typeof YIELD_CODES)[number], id: string, message: string): void => void findings.push({ level: "error", code, id, message });
  if (catalog.format !== YIELD_FORMAT) error("yields-format", "catalog", `The format is "${String(catalog.format)}", not "${YIELD_FORMAT}".`);
  const facts = new Map(catalog.facts.map((fact) => [fact.id, fact] as const));
  const sources = new Set(catalog.sources.map((source) => source.id));
  const seen = new Set<string>();
  for (const crop of catalog.crops) {
    if (seen.has(crop.id)) error("yields-duplicate", crop.id, `Two crops have the id "${crop.id}".`);
    seen.add(crop.id);
    const fact = facts.get(crop.harvest.fact);
    if (fact === undefined) error("yields-fact", crop.id, `The harvest names the fact "${crop.harvest.fact}", which the catalog does not have.`);
    else if (!fact.text.replaceAll(",", "").includes(String(crop.harvest.amount))) error("yields-fact", crop.id, `The fact "${fact.id}" does not give the amount ${crop.harvest.amount}.`);
    let perArea: number | undefined;
    try {
      perArea = harvestPerArea(crop);
    } catch {
      perArea = undefined;
    }
    if (perArea === undefined || !(perArea > 0)) error("yields-rate", crop.id, `The harvest ${crop.harvest.amount} ${crop.harvest.unit} in ${crop.harvest.per.amount} ${crop.harvest.per.unit} is not a mass for each area more than 0.`);
    const resource = resourceOf(crop.resource);
    if (resource === undefined || resource.kind !== "food" || resource.unit !== "kg" || foodEnergyPerMass(resource) === undefined) {
      error("yields-resource", crop.id, `The resource "${crop.resource}" is not a food in kg with a food energy in the supply catalog.`);
    }
    if (!(DATE_HANDBOOKS as readonly string[]).includes(crop.dates.source) || !sources.has(crop.dates.source)) error("yields-source", crop.id, `The dates name the source "${crop.dates.source}", which is not a handbook of the catalog.`);
    const rows = catalog.dates.filter((row) => row.source === crop.dates.source && crop.dates.crops.includes(row.crop));
    if (rows.length === 0) error("yields-dates", crop.id, `The crop has no row of its usual dates.`);
  }
  for (const [index, row] of catalog.dates.entries()) {
    const id = `${row.source}:${index}`;
    if (!(DATE_HANDBOOKS as readonly string[]).includes(row.source) || !sources.has(row.source)) error("yields-source", id, `The row names the source "${row.source}", which is not a handbook of the catalog.`);
    if (spanOf(row.planting) === undefined || spanOf(row.harvest) === undefined) error("yields-dates", id, `The row of ${row.crop} in ${row.state} gives no span of planting or of harvest.`);
  }
  return findings;
}
