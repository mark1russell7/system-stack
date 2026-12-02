import type { Source } from "@mark1russell7/guidebook";

// The power of a fixed solar panel, as a source converter of an endurance layer (M2-solar).
// The irradiation of each month on the plane of the panel is input data, for example from `geo.solarAtPoint` of `@procedures/geo`.
// The energy of a day is the peak power times the irradiation of the day times the performance ratio.
// One run of the converter is 1 Wh. The limit `perDay` is the energy of the best month, and `monthly` has the share of each month.
// The point and the panel are input data. This file names no place.

/** The need of electric power, in Wh. The sample layer of `@mark1russell7/stack-endurance` uses the same code. */
export const POWER_NEED = "power.electric";

/** The source of the irradiation and of the sample energy of the tests: PVGIS 5.2 of the Joint Research Centre of the European Commission. */
export const PVGIS_SOURCE: Source = {
  id: "pvgis-5.2",
  title: "PVGIS 5.2: the monthly radiation tool (MRcalc) and the grid-connected PV tool (PVcalc)",
  url: "https://re.jrc.ec.europa.eu/pvg_tools/en/",
  license: "cc-by-4.0",
  checked: "2026-11-29",
  by: "Joint Research Centre of the European Commission",
  terms: "https://eur-lex.europa.eu/eli/dec/2011/833/oj",
  note: "© European Union. Reuse under Commission Decision 2011/833/EU, with the license CC BY 4.0. PVGIS-NSRDB uses the National Solar Radiation Database of NREL.",
};

/** The irradiation of one month of one year on the plane of the panel, in kWh/m² for the full month. */
export interface MonthIrradiation {
  readonly year: number;
  /** The month, from 1 for January to 12 for December. */
  readonly month: number;
  readonly kwh: number;
}

/** The inputs of `solarConverter`. */
export interface SolarPanelInput {
  /** The id of the converter. */
  readonly id: string;
  /** The device of the converter. The default is the id. */
  readonly device?: string | undefined;
  /** The need that the panel gives. The default is `POWER_NEED`. */
  readonly need?: string | undefined;
  /** The peak power of the panels in W, at 1000 W/m² and 25 °C. */
  readonly peakWatts: number;
  /** The mean irradiation of one day of each month on the plane of the panel, in kWh/m², January first: 12 values. */
  readonly daily: readonly number[];
  /**
   * The performance ratio: the part of the peak energy that the system gives. The losses are of the cables, the inverter,
   * the heat and the angle. It is one value, or 12 values for the months. Each value is more than 0 and at most 1.
   */
  readonly ratio: number | readonly number[];
}

/** A converter of the solar fragment, with the form of `Converter` of `@mark1russell7/stack-endurance`. */
export interface SolarConverter {
  readonly id: string;
  readonly device: string;
  readonly takes: readonly never[];
  readonly gives: { readonly need: string; readonly amount: 1 };
  /** The energy of one day of the best month, in Wh. */
  readonly perDay: number;
  /** The energy of one day of each month as a share of `perDay`, January first. */
  readonly monthly: readonly number[];
}

/** The converter of a panel, and the energy of one day of each month. */
export interface SolarConverterResult {
  readonly converter: SolarConverter;
  /** The energy of one day of each month in Wh, January first. */
  readonly energy: readonly number[];
}

/** This function gives the days of a month of a year. */
function daysIn(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * This function gives the mean irradiation of one day of each month, from the monthly rows of some years.
 * The value of a row is divided by the days of its month in its year. Then the mean of the years of each month is calculated.
 *
 * @param rows - The irradiation of each month of each year, for example the rows of `geo.solarAtPoint` on one plane.
 * @returns 12 values in kWh/m², January first.
 * @throws RangeError when a row is not valid, when a month and a year come two times, or when a month has no row.
 */
export function dailyIrradiation(rows: readonly MonthIrradiation[]): number[] {
  const sums = Array.from({ length: 12 }, () => ({ total: 0, count: 0 }));
  const seen = new Set<string>();
  for (const row of rows) {
    if (!Number.isInteger(row.year) || !Number.isInteger(row.month) || row.month < 1 || row.month > 12 || !Number.isFinite(row.kwh) || row.kwh < 0) {
      throw new RangeError(`The row ${row.year}-${row.month} is not valid: a whole year, a month from 1 to 12, and a value of 0 or more.`);
    }
    const key = `${row.year}-${row.month}`;
    if (seen.has(key)) throw new RangeError(`The month ${key} has two rows.`);
    seen.add(key);
    const sum = sums[row.month - 1] as { total: number; count: number };
    sum.total += row.kwh / daysIn(row.year, row.month);
    sum.count += 1;
  }
  return sums.map(({ total, count }, index) => {
    if (count === 0) throw new RangeError(`The month ${index + 1} has no row.`);
    return total / count;
  });
}

/**
 * This function gives the performance ratio of each month from the answer of PVcalc of PVGIS (since 0.10.14).
 * The ratio of a month is the energy of PVcalc divided by the irradiation of the month on the same plane.
 * The ratio of PVcalc includes the heat loss of each month at the place, from the temperature of the place.
 * Ask PVcalc for the plane of the panel and the losses of the system, with `peakpower=1`.
 * A month with no irradiation and no energy gets the ratio 1, because its energy is 0 with each ratio.
 *
 * @param energy - `E_d` of each month of PVcalc: the energy of one day of 1 kWp in kWh, January first, 12 values.
 * @param daily - The mean irradiation of one day of each month on the plane of the panel in kWh/m², for example from `dailyIrradiation`.
 * @returns 12 ratios for the input `ratio` of `solarConverter`.
 * @throws RangeError when a list is not 12 values of 0 or more, or when a ratio is more than 1.
 * It also throws when a month has energy and no irradiation. The cause is often an energy and an irradiation of two different planes.
 */
export function pvcalcRatios(energy: readonly number[], daily: readonly number[]): number[] {
  for (const [name, values] of [["energy", energy], ["irradiation", daily]] as const) {
    if (values.length !== 12 || values.some((value) => !Number.isFinite(value) || value < 0)) {
      throw new RangeError(`The ${name} is 12 values for one day, each 0 or more.`);
    }
  }
  return energy.map((kwh, index) => {
    const sun = daily[index] as number;
    if (sun === 0) {
      if (kwh === 0) return 1;
      throw new RangeError(`The month ${index + 1} has energy and no irradiation.`);
    }
    const ratio = kwh / sun;
    if (ratio === 0 || ratio > 1) throw new RangeError(`The ratio of the month ${index + 1} is ${ratio}. A ratio is more than 0 and at most 1: use the same plane for the energy and the irradiation.`);
    return ratio;
  });
}

/** This function gives the 12 ratios of the input, or throws a RangeError. */
function ratiosOf(ratio: number | readonly number[]): readonly number[] {
  const all = typeof ratio === "number" ? Array.from({ length: 12 }, () => ratio) : ratio;
  if (all.length !== 12 || all.some((value) => !Number.isFinite(value) || value <= 0 || value > 1)) {
    throw new RangeError("The performance ratio is one value or 12 values, each more than 0 and at most 1.");
  }
  return all;
}

/**
 * This function gives the source converter of a fixed panel: the energy of one day of each month, and its shares.
 * The energy of one day is `peakWatts` times `daily` (the hours at 1000 W/m²) times the ratio of the month.
 * One ratio for the year misses the heat loss of each month. With PVGIS at a sample point, a month is wrong by at most approximately 8 %.
 * The 12 ratios of `pvcalcRatios` include the heat loss of each month.
 *
 * @throws RangeError when the peak power is not more than 0, or when `daily` is not 12 values of 0 or more.
 * It also throws when a ratio is not valid, or when no month gives energy.
 */
export function solarConverter(input: SolarPanelInput): SolarConverterResult {
  if (!Number.isFinite(input.peakWatts) || input.peakWatts <= 0) throw new RangeError("The peak power is a number of W more than 0.");
  if (input.daily.length !== 12 || input.daily.some((value) => !Number.isFinite(value) || value < 0)) {
    throw new RangeError("The irradiation is 12 values of kWh/m² for one day, each 0 or more.");
  }
  const ratios = ratiosOf(input.ratio);
  const energy = input.daily.map((kwh, month) => input.peakWatts * kwh * (ratios[month] as number));
  const perDay = Math.max(...energy);
  if (perDay <= 0) throw new RangeError("The panel gives no energy in any month.");
  return {
    converter: {
      id: input.id,
      device: input.device ?? input.id,
      takes: [],
      gives: { need: input.need ?? POWER_NEED, amount: 1 },
      perDay,
      monthly: energy.map((value) => value / perDay),
    },
    energy,
  };
}
