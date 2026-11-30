import type { Source } from "@mark1russell7/guidebook";
import type { FragmentResource } from "./household.ts";
import type { CookCheck, CookConstant } from "./water-facts.ts";
import { RAW_WATER } from "./water.ts";

// The catch of rain from a roof into a tank, as a source converter of an endurance layer (M2-water-rain). Since 0.10.17.
// The form is the form of `solarConverter`: a limit `perDay` for the wettest month, and the share of each month in `monthly`.
// The converter gives raw water (`RAW_WATER`), so the treatment converters of `waterTreatFragment` take it. Rain water is not safe to drink.
// The place is input data. The monthly rain of a place, for example from the NOAA normals, comes from the caller with its citation. This file names no place.

/** The source of the collection efficiency and of the gallon check: the FEMP review of rain water systems of DOE. */
export const DOE_RAINWATER_SOURCE: Source = {
  id: "doe-femp-rainwater-review",
  title: "Rainwater Harvesting Systems Technology Review, Federal Energy Management Program, U.S. Department of Energy",
  url: "https://www.energy.gov/cmei/femp/rainwater-harvesting-systems-technology-review",
  license: "us-public-domain",
  checked: "2026-11-30",
  updated: "2026-09-16",
  by: "U.S. Department of Energy, Federal Energy Management Program",
  terms: "https://www.usa.gov/government-copyright",
  note: "The page shows the date September 16, 2026. It has no copyright notice and no notice of a third party.",
};

/** The source of the treatment rule and of the first-flush device: the CDC page about rain water and health. */
export const CDC_RAINWATER_SOURCE: Source = {
  id: "cdc-collecting-rainwater",
  title: "Collecting Rainwater and Your Health: An Overview, CDC",
  url: "https://www.cdc.gov/drinking-water/about/collecting-rainwater-and-your-health-an-overview.html",
  license: "us-public-domain",
  checked: "2026-11-30",
  updated: "2026-11-10",
  by: "Centers for Disease Control and Prevention",
  terms: "https://www.cdc.gov/other/agencymaterials.html",
  note: "The page shows the date Nov. 10, 2026, as the date of its review. It has no copyright notice.",
};

/**
 * A source of the monthly rain of a place: the U.S. Climate Normals of NOAA NCEI, for 1991 to 2020.
 * The normals give the precipitation of each month and the count of days with precipitation. The model takes no value from this page.
 */
export const NOAA_NORMALS_SOURCE: Source = {
  id: "noaa-ncei-us-climate-normals",
  title: "U.S. Climate Normals, NOAA National Centers for Environmental Information",
  url: "https://www.ncei.noaa.gov/products/land-based-station/us-climate-normals",
  license: "us-public-domain",
  checked: "2026-11-30",
  by: "NOAA National Centers for Environmental Information",
  terms: "https://www.usa.gov/government-copyright",
  note: "The page shows no date and no license. NCEI is a part of NOAA, an agency of the United States federal government. The caller gives the normals of a place with its citation.",
};

/** The millimetres in 1 inch: 25.4, exactly, from the definition of the inch. */
export const INCH_MM = 25.4;
/** The square metres in 1 square foot: 0.09290304, exactly, from the definition of the foot as 0.3048 m. */
export const SQUARE_FOOT_M2 = 0.09290304;
/** The litres in 1 US gallon: 3.785411784, exactly, from the definition of the gallon as 231 cubic inches. */
export const GALLON_L = 3.785411784;

/**
 * The gallons of 1 inch of rain on 1 square foot: 144 / 231, approximately 0.6234.
 * It comes from the sizes of the units, so it needs no source. 1 mm of rain on 1 m² is 1 L.
 * The DOE review gives 0.62, the same value to two places (`RAIN_GALLONS_CHECK`).
 */
export const RAIN_GALLONS_PER_INCH_SQUARE_FOOT: number = (INCH_MM * SQUARE_FOOT_M2) / GALLON_L;

/** The check of `RAIN_GALLONS_PER_INCH_SQUARE_FOOT` against the DOE review. */
export const RAIN_GALLONS_CHECK: CookCheck = {
  source: DOE_RAINWATER_SOURCE,
  locator: "0.62 is a conversion factor to convert inches of rainfall per square foot of area to gallons",
  note: "The page rounds the value to two places.",
};

/**
 * The collection efficiency of a rain water system: 0.75, the low end of the DOE range 0.75 to 0.9.
 * The page gives one range for all roofs. A rough roof loses more water. The model takes the low end, because less water is the safe side.
 * The losses of the range include the first flush. Thus a first flush of the caller counts that loss two times: this is the safe side.
 */
export const RAIN_COLLECTION_EFFICIENCY: CookConstant = {
  value: 0.75,
  unit: "1",
  source: DOE_RAINWATER_SOURCE,
  locator:
    "Typical system efficiency is between 0.75 and 0.9,5 depending on how efficient the rainwater harvesting system is at collecting rainfall, primarily driven by water lost from type of roof material (e.g., rough surface equals more water lost), first flush, evaporation, spillage from gutters, and leaks in the system.",
  note: "The page prints the high end as 0.9,5: the 5 is a stray mark. The model takes the low end of the range.",
};

/**
 * The source of the first-flush volume and of the roof losses: a rain water bulletin of the U.S. Army Corps of Engineers.
 * The PDF has 61 pages. The locators give the page of the PDF file.
 */
export const USACE_RAINWATER_SOURCE: Source = {
  id: "usace-pwtb-200-1-75",
  title: "Public Works Technical Bulletin 200-1-75, Rainwater Harvesting for Army Installations, U.S. Army Corps of Engineers",
  url: "https://www.wbdg.org/FFC/ARMYCOE/PWTB/pwtb_200_1_75.pdf",
  license: "us-public-domain",
  checked: "2026-11-30",
  by: "U.S. Army Corps of Engineers",
  terms: "https://www.usa.gov/government-copyright",
  note: "A work of the federal government on the WBDG site. The SHA-256 of the PDF that was read is 88d6e9076214b510d66340cf04475f65265a619846c7a70876e1538eb1603bdb.",
};

/**
 * The first flush of one rain event: 10 US gallons for each 1,000 square feet of the catch area, approximately 0.407 L for each m².
 * The bulletin gives it as a minimum. The value in `L/m²` comes from the exact sizes of the units.
 */
export const RAIN_FIRST_FLUSH_VOLUME: CookConstant = {
  value: (10 * GALLON_L) / (1000 * SQUARE_FOOT_M2),
  unit: "L/m2",
  source: USACE_RAINWATER_SOURCE,
  locator: "PDF page 30, First-Flush Diverters: to divert a minimum of 10 gal for every 1000 sq ft",
  note: "10 gal times GALLON_L, divided by 1,000 sq ft times SQUARE_FOOT_M2. The bulletin gives a minimum, so a larger device diverts more.",
};

/** The first flush of `RAIN_FIRST_FLUSH_VOLUME`, as the input `firstFlush` of `rainCatchFragment`. */
export const RAIN_FIRST_FLUSH_INPUT: RainFirstFlushInput = { litersPerSquareMeter: RAIN_FIRST_FLUSH_VOLUME.value, cite: USACE_RAINWATER_SOURCE.id };

/** A cited loss of the rain on a roof from its material, as a share of the rain, with a range. */
export interface RainRoofLoss {
  /** The roof kind of the loss, or `any` for a range over the materials. */
  readonly roof: string;
  /** The low end of the loss, from 0 to 1. */
  readonly low: number;
  /** The high end of the loss, from 0 to 1. */
  readonly high: number;
  readonly source: Source;
  readonly locator: string;
  readonly note: string;
}

/**
 * The cited losses of the rain on a roof from its material. The model does not use them, so the default coefficient does not change.
 * A material loss is one part of the losses of a system. Thus `1 - low` is a high limit of the coefficient of the roof, not a coefficient.
 *
 * The range of `any` goes to a loss of 70%. That is more than the loss 25% of `RAIN_COLLECTION_EFFICIENCY`. For a porous roof, give a lower coefficient.
 */
export const RAIN_ROOF_LOSSES: readonly RainRoofLoss[] = [
  {
    roof: "any",
    low: 0.2,
    high: 0.7,
    source: USACE_RAINWATER_SOURCE,
    locator: "PDF page 27, before the section Roofing Materials: can range from 20 to 70 percent",
    note: "The loss of potentially collected rain water from the roof material: absorption, texture, inefficient flow and evaporation.",
  },
  {
    roof: "composite-shingle",
    low: 0.1,
    high: 0.1,
    source: USACE_RAINWATER_SOURCE,
    locator: "PDF page 27, Composite or Asphalt Shingle: Composite roofs have an approximate 10-percent loss",
    note: "The bulletin gives one approximate value. It also says that composite shingles are not right for drinking water.",
  },
];

/** A cited rule for the use of rain water. The rule is data for the caller. It does not change a value of the model. */
export interface RainRule {
  readonly id: string;
  /** The rule in plain words. */
  readonly text: string;
  readonly source: Source;
  readonly locator: string;
}

/** The treatment rule of rain water: it is raw water. */
export const RAIN_TREAT_RULE: RainRule = {
  id: "rain-treat",
  text: "Rain water is raw water. Remove its germs and chemicals before a person drinks it.",
  source: CDC_RAINWATER_SOURCE,
  locator: "Rainwater is not necessarily safe to drink without first removing germs and chemicals from it.",
};

/** The rule of the first-flush device. The volume of the first flush is `RAIN_FIRST_FLUSH_VOLUME`. */
export const RAIN_FIRST_FLUSH_RULE: RainRule = {
  id: "rain-first-flush",
  text: "A first-flush device sends the first rain of each storm away from the tank.",
  source: CDC_RAINWATER_SOURCE,
  locator: "The device directs the first rainwater that falls during a storm away from your rainwater collection system.",
};

/** The catch area of the roof, with the citation of the caller. */
export interface RainAreaInput {
  /** The catch area in `m²`, more than 0: the area of the roof in plan that sends its water to the tank. */
  readonly squareMeters: number;
  /** The citation of the value: the `id` of a fact or a source of the caller. */
  readonly cite: string;
}

/** The monthly rain of the place, with the citation of the caller. */
export interface RainNormalsInput {
  /** The rain of each month in `mm`, January first: 12 values of 0 or more. For an inch, multiply by `INCH_MM`. */
  readonly millimeters: readonly number[];
  /** The citation of the values, for example the normals of a station of NOAA (`NOAA_NORMALS_SOURCE`). */
  readonly cite: string;
}

/** The cited runoff coefficient of the roof kind. */
export interface RainRunoffInput {
  /** The part of the rain that the system catches, more than 0 and at most 1. */
  readonly value: number;
  /** The citation of the value: the `id` of a fact or a source. */
  readonly cite: string;
  /** The roof kind of the value, for example `metal`. It is a label for the caller. */
  readonly roof?: string | undefined;
}

/** The first flush, with the citation of the caller. */
export interface RainFirstFlushInput {
  /** The water that the first-flush device sends away in one rain event, in `L` for each `m²` of the catch area, 0 or more. */
  readonly litersPerSquareMeter: number;
  /** The citation of the value: the `id` of a fact or a source of the caller. */
  readonly cite: string;
}

/** The count of rain events of each month, with the citation of the caller. */
export interface RainEventsInput {
  /** The rain events of each month, January first: 12 values of 0 or more, for example the normal days with precipitation. */
  readonly counts: readonly number[];
  /** The citation of the values: the `id` of a fact or a source of the caller. */
  readonly cite: string;
}

/** The tank of the plan. */
export interface RainTankInput {
  /** The capacity of the tank in `L`, 0 or more. A tank of capacity 0 gives no store and no converter. */
  readonly capacity: number;
  /** The water in the tank at the start in `L`, from 0 to the capacity. The default is 0. */
  readonly liters?: number | undefined;
  /** The citation of the capacity: the `id` of a fact or a source of the caller. */
  readonly cite: string;
}

/** The inputs of the rain fragment. */
export interface RainCatchInput {
  readonly area: RainAreaInput;
  readonly rain: RainNormalsInput;
  /** The cited runoff coefficient of the roof kind. The default is `RAIN_COLLECTION_EFFICIENCY`. */
  readonly runoff?: RainRunoffInput | undefined;
  /** The first flush. The default is no first flush in addition to the losses of the coefficient. */
  readonly firstFlush?: RainFirstFlushInput | undefined;
  /** The rain events of each month. Without them, the model uses the safe side of each rule that needs a count. */
  readonly events?: RainEventsInput | undefined;
  /** The tank. Without a tank, the fragment has no store and no converter, so the days do not change. */
  readonly tank?: RainTankInput | undefined;
  /** The `id` of the roof or the tank in the stack. The converter stops when the device stops. The default is the `id` of the converter. */
  readonly device?: string | undefined;
  /** The start of the `id` of the store and the converter. The default is `rain`. */
  readonly prefix?: string | undefined;
}

/** The gift of one run of the rain converter: 1 L of raw water. */
export interface RainGift {
  readonly resource: string;
  readonly amount: 1;
}

/** The converter of the rain fragment, with the form of `Converter` of `@mark1russell7/stack-endurance`. It is a source. */
export interface RainConverter {
  readonly id: string;
  readonly device: string;
  readonly takes: readonly never[];
  readonly gives: RainGift;
  /** The catch of one day of the wettest month, in `L`. */
  readonly perDay: number;
  /** The catch of one day of each month as a share of `perDay`, January first. */
  readonly monthly: readonly number[];
}

/** The tank of the rain fragment: a store of raw water with a capacity. It takes the charge of the converter. */
export interface RainTankStore {
  readonly id: string;
  readonly resource: string;
  readonly amount: number;
  readonly capacity: number;
}

/** The rain fragment of an endurance layer: the raw water resource, the tank and the converter. It has no draw. */
export interface RainCatchFragment {
  /** The format of an endurance layer, `endurance/1`. */
  readonly schema: "endurance/1";
  readonly levels: readonly string[];
  readonly resources: readonly FragmentResource[];
  readonly stores: readonly RainTankStore[];
  readonly draws: readonly never[];
  readonly converters: readonly RainConverter[];
}

/** The values of one month of the catch. Each volume is in `L` for the full month. */
export interface RainMonth {
  /** The month, from 1 for January to 12 for December. */
  readonly month: number;
  /** The rain of the month in `mm`. */
  readonly rain: number;
  /** The rain on the catch area: the area times the rain. */
  readonly gross: number;
  /** The gross volume times the runoff coefficient. */
  readonly runoff: number;
  /** The first flush: the events times the first flush of 1 m² times the area. */
  readonly flush: number;
  /** The most water that the tank takes in the month: the events times the capacity. */
  readonly cap: number;
  /** The catch: the runoff minus the flush, from 0 to the cap. */
  readonly net: number;
  /** The catch of one day: the net volume divided by the days of the month, in `L`. */
  readonly perDay: number;
}

/** The rain fragment, the values of each month, the coefficient and the cited use rules. */
export interface RainCatchResult {
  readonly layer: RainCatchFragment;
  /** The 12 months, January first. */
  readonly months: readonly RainMonth[];
  /** The runoff coefficient of the model: the input, else `RAIN_COLLECTION_EFFICIENCY` with the `id` of its source. */
  readonly coefficient: RainRunoffInput;
  /** The cited use rules of rain water. They do not change a value. */
  readonly rules: readonly RainRule[];
}

/** The most days of each month, January first. February has 29 days, so a day of a year with no leap day gets less water: this is the safe side. */
const MONTH_DAYS: readonly number[] = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** This function gives the amount of an input, or throws a `RangeError` for an amount that is not a finite number of 0 or more. */
function amountOf(value: number, what: string): number {
  if (!(Number.isFinite(value) && value >= 0)) throw new RangeError(`The ${what} is ${String(value)}. It must be a finite number of 0 or more.`);
  return value;
}

/** This function gives the 12 values of a monthly input, or throws a `RangeError` when they are not 12 finite numbers of 0 or more. */
function monthsOf(values: readonly number[], what: string): readonly number[] {
  if (values.length !== 12 || values.some((value) => !(Number.isFinite(value) && value >= 0))) throw new RangeError(`The ${what} is 12 values, January first, each a finite number of 0 or more.`);
  return values;
}

/**
 * This function gives the catch of rain from a roof as a source converter, and the tank as a store.
 * The two are a fragment of an endurance layer.
 *
 * - The rain of a month on the area gives the gross volume: 1 mm of rain on 1 m² is 1 L.
 * - The runoff is the gross volume times the runoff coefficient. The default coefficient is `RAIN_COLLECTION_EFFICIENCY`, the low end of the DOE range.
 *   No federal source that we read gives a coefficient for each roof kind. `RAIN_ROOF_LOSSES` gives the cited material losses.
 *   The caller gives the coefficient of a roof kind, with its citation.
 * - The first flush of a month is the events times the first flush of 1 m² times the area. The default is no first flush.
 *   `RAIN_FIRST_FLUSH_INPUT` gives the cited minimum of the Army Corps of Engineers. The net volume is the runoff minus the flush, and not less than 0.
 * - The tank takes at most its capacity in one rain event. Thus the net volume of a month is not more than the events times the capacity.
 * - Without the input `events`, the first flush counts one event on each day of the month, and the tank fills one time in the month.
 *   Each choice gives less water, so each is the safe side. A day with rain counts as one event, so a storm of many days counts many first flushes.
 * - The catch of one day is the net volume of the month divided by its days. The model spreads the catch of a month evenly on its days.
 * - One run of the converter gives 1 L of raw water (`RAW_WATER`). The limit `perDay` is the catch of one day of the wettest month.
 *   The shares `monthly` give each month as a part of it. A month with no rain has the share 0, so it adds nothing.
 * - The tank is a store of raw water with a capacity. It takes the charge of the converter on the days that no draw takes it.
 *   The water at the start of the tank is the input `liters` of the tank. Do not also give the input `raw` of `waterTreatFragment`.
 *   The stores of one resource all have a capacity, or none has one.
 * - Each result has the cited use rules `RAIN_TREAT_RULE` and `RAIN_FIRST_FLUSH_RULE`. The rules do not change a value.
 *
 * With no tank or a tank of capacity 0, the fragment has no store and no converter, so the days do not change.
 * When no month gives water, the fragment has no converter. A tank with water at the start still gives its store.
 * The converter needs `@mark1russell7/stack-endurance` 0.8.21 or later, for the charge of a store with a capacity.
 *
 * The function is pure.
 *
 * @param input - The area, the rain, the coefficient, the first flush, the events, the tank and the start of the `id` values
 * @returns The fragment, the values of each month, the coefficient and the cited use rules
 * @throws RangeError when the area is not more than 0, or when the rain or the events are not 12 finite numbers of 0 or more
 * @throws RangeError when the coefficient is not more than 0 and at most 1
 * @throws RangeError when the first flush or the capacity is not 0 or more
 * @throws RangeError when the water at the start of the tank is more than its capacity
 * @throws RangeError when a month has rain and 0 events
 */
export function rainCatchFragment(input: RainCatchInput): RainCatchResult {
  const prefix = input.prefix ?? "rain";
  const area = input.area.squareMeters;
  if (!(Number.isFinite(area) && area > 0)) throw new RangeError(`The catch area is ${String(area)} m². It must be a finite number more than 0.`);
  const rain = monthsOf(input.rain.millimeters, "rain of each month");
  const events = input.events === undefined ? undefined : monthsOf(input.events.counts, "count of rain events of each month");
  const coefficient: RainRunoffInput = input.runoff ?? { value: RAIN_COLLECTION_EFFICIENCY.value, cite: RAIN_COLLECTION_EFFICIENCY.source.id };
  if (!(Number.isFinite(coefficient.value) && coefficient.value > 0 && coefficient.value <= 1)) {
    throw new RangeError(`The runoff coefficient is ${String(coefficient.value)}. It must be more than 0 and at most 1.`);
  }
  const flushPerArea = input.firstFlush === undefined ? 0 : amountOf(input.firstFlush.litersPerSquareMeter, "first flush");
  const capacity = input.tank === undefined ? 0 : amountOf(input.tank.capacity, "capacity of the tank");
  const startLiters = input.tank?.liters;
  const start = startLiters === undefined ? 0 : amountOf(startLiters, "water at the start of the tank");
  if (start > capacity) throw new RangeError(`The water at the start of the tank is ${String(start)} L. It must not be more than the capacity of ${String(capacity)} L.`);

  const months: RainMonth[] = rain.map((mm, index) => {
    const days = MONTH_DAYS[index] as number;
    const count = events?.[index];
    if (count === 0 && mm > 0) throw new RangeError(`The month ${String(index + 1)} has ${String(mm)} mm of rain and 0 rain events.`);
    const gross = area * mm;
    const runoff = gross * coefficient.value;
    const flush = (count ?? days) * flushPerArea * area;
    const cap = (count ?? (mm > 0 ? 1 : 0)) * capacity;
    const net = Math.min(Math.max(runoff - flush, 0), cap);
    return { month: index + 1, rain: mm, gross, runoff, flush, cap, net, perDay: net / days };
  });

  const stores: RainTankStore[] = capacity > 0 ? [{ id: `${prefix}:tank`, resource: RAW_WATER, amount: start, capacity }] : [];
  const perDay = Math.max(...months.map((month) => month.perDay));
  const id = `${prefix}:catch`;
  const converters: RainConverter[] =
    perDay > 0
      ? [
          {
            id,
            device: input.device ?? id,
            takes: [],
            gives: { resource: RAW_WATER, amount: 1 },
            perDay,
            monthly: months.map((month) => month.perDay / perDay),
          },
        ]
      : [];

  return {
    layer: {
      schema: "endurance/1",
      levels: [],
      resources: stores.length > 0 || converters.length > 0 ? [{ code: RAW_WATER, unit: "L" }] : [],
      stores,
      draws: [],
      converters,
    },
    months,
    coefficient,
    rules: [RAIN_TREAT_RULE, RAIN_FIRST_FLUSH_RULE],
  };
}
