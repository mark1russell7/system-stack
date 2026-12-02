import { checkEndurance, ENDURANCE_SCHEMA, enduranceOf, type CaseCuts, type EnduranceLayer } from "@mark1russell7/stack-endurance";
import { describe, expect, it } from "vitest";
import { dailyIrradiation, POWER_NEED, PVGIS_SOURCE, pvcalcRatios, solarConverter, type MonthIrradiation } from "./solar.ts";

// The sample answers of PVGIS 5.2 (PVGIS_SOURCE) at the neutral point 39.05, -95.68 of the fixture of `@procedures/geo`, read on 2026-11-29.
// The database is PVGIS-NSRDB with the years 2005 to 2015. The plane has a slope of 36 degrees to the south.

/** MRcalc with `selectrad=1&angle=36`: the mean of the years of `H(i)_m` of each month, in kWh/m². */
const PLANE_MONTHS = [118.772, 123.257, 156.346, 164.028, 175.298, 184.034, 193.128, 190.878, 164.977, 159.621, 132.818, 104.514];

/** PVcalc with `peakpower=1&loss=14&angle=36&aspect=0`: `E_d` of each month, in kWh for one day of 1 kWp. */
const PVCALC_DAY = [3.28, 3.72, 4.09, 4.32, 4.34, 4.59, 4.58, 4.55, 4.19, 4.09, 3.66, 2.88];

/** PVcalc: the yearly energy `E_y` of 1 kWp in kWh, and its total loss `l_total` in percent. */
const PVCALC_YEAR = 1469.44;
const PVCALC_LOSS = -21.32;

/** The ratio of the sample: all the losses of the year of PVcalc. */
const RATIO = 1 + PVCALC_LOSS / 100;

/** The rows of the sample as one year that is not a leap year. */
const rows: MonthIrradiation[] = PLANE_MONTHS.map((kwh, index) => ({ year: 2005, month: index + 1, kwh }));

describe("dailyIrradiation", () => {
  it("divides each month by its days, then gives the mean of the years", () => {
    const daily = dailyIrradiation(rows);
    expect(daily[0]).toBeCloseTo(118.772 / 31, 9);
    expect(daily[1]).toBeCloseTo(123.257 / 28, 9);
    // February of a leap year has 29 days.
    const two = dailyIrradiation([...rows, ...rows.map((row) => ({ ...row, year: 2008, kwh: row.month === 2 ? 29 * 5 : row.kwh }))]);
    expect(two[1]).toBeCloseTo((123.257 / 28 + 5) / 2, 9);
  });

  it("refuses a missing month, a month two times and a bad row", () => {
    expect(() => dailyIrradiation(rows.slice(1))).toThrow(/month 1 has no row/);
    expect(() => dailyIrradiation([...rows, rows[0] as MonthIrradiation])).toThrow(/two rows/);
    expect(() => dailyIrradiation([...rows.slice(1), { year: 2005, month: 13, kwh: 1 }])).toThrow(RangeError);
    expect(() => dailyIrradiation([...rows.slice(1), { year: 2005, month: 1, kwh: -1 }])).toThrow(RangeError);
  });
});

describe("solarConverter", () => {
  const result = solarConverter({ id: "roof", peakWatts: 1000, daily: dailyIrradiation(rows), ratio: RATIO });

  it("gives the energy of each month of the sample within 10 % of PVcalc", () => {
    const errors = result.energy.map((wh, index) => Math.abs(wh / (1000 * (PVCALC_DAY[index] as number)) - 1));
    expect(Math.max(...errors)).toBeLessThan(0.1);
    // One ratio for the year misses the heat loss of each month. January and December are the worst months, at approximately 8 %.
    expect(Math.max(...errors)).toBeGreaterThan(0.07);
    const year = result.energy.reduce((sum, wh, index) => sum + (wh * new Date(Date.UTC(2005, index + 1, 0)).getUTCDate()) / 1000, 0);
    expect(Math.abs(year / PVCALC_YEAR - 1)).toBeLessThan(0.001);
  });

  it("gives a source converter with the best month as its limit, and the share of each month", () => {
    const { converter } = result;
    expect(converter).toMatchObject({ id: "roof", device: "roof", takes: [], gives: { need: POWER_NEED, amount: 1 } });
    expect(converter.perDay).toBeCloseTo((1000 * RATIO * 193.128) / 31, 6);
    expect(Math.max(...converter.monthly)).toBe(1);
    expect(converter.monthly.every((share) => share > 0 && share <= 1)).toBe(true);
    expect(converter.monthly[11]).toBeCloseTo(104.514 / 193.128, 9);
  });

  it("takes a ratio for each month, and refuses bad inputs", () => {
    const ratios = PVCALC_DAY.map((kwh, index) => kwh / ((result.energy[index] as number) / 1000 / RATIO));
    const exact = solarConverter({ id: "roof", peakWatts: 1000, daily: dailyIrradiation(rows), ratio: ratios });
    exact.energy.forEach((wh, index) => expect(wh).toBeCloseTo(1000 * (PVCALC_DAY[index] as number), 6));
    const daily = dailyIrradiation(rows);
    expect(() => solarConverter({ id: "x", peakWatts: 0, daily, ratio: RATIO })).toThrow(RangeError);
    expect(() => solarConverter({ id: "x", peakWatts: 1000, daily: daily.slice(1), ratio: RATIO })).toThrow(RangeError);
    expect(() => solarConverter({ id: "x", peakWatts: 1000, daily, ratio: 1.2 })).toThrow(RangeError);
    expect(() => solarConverter({ id: "x", peakWatts: 1000, daily, ratio: [RATIO] })).toThrow(RangeError);
    expect(() => solarConverter({ id: "x", peakWatts: 1000, daily: daily.map(() => 0), ratio: RATIO })).toThrow(/no energy/);
  });

  it("gives each month of the sample within 3 % of PVcalc with the ratios of pvcalcRatios (M2-solar-heat)", () => {
    const daily = dailyIrradiation(rows);
    const ratios = pvcalcRatios(PVCALC_DAY, daily);
    const monthly = solarConverter({ id: "roof", peakWatts: 1000, daily, ratio: ratios });
    const errors = monthly.energy.map((wh, index) => Math.abs(wh / (1000 * (PVCALC_DAY[index] as number)) - 1));
    expect(Math.max(...errors)).toBeLessThan(0.03);
    // The heat loss: the ratio of the hot months is less than the ratio of the cold months.
    expect(ratios[6] as number).toBeLessThan(ratios[0] as number);
    expect(ratios.every((ratio) => ratio > 0.7 && ratio < 0.9)).toBe(true);
  });

  it("refuses the energy and the irradiation of two different planes, and keeps a month with no sun", () => {
    const daily = dailyIrradiation(rows);
    expect(() => pvcalcRatios(PVCALC_DAY.slice(1), daily)).toThrow(RangeError);
    expect(() => pvcalcRatios(PVCALC_DAY, daily.map(() => -1))).toThrow(RangeError);
    expect(() => pvcalcRatios(PVCALC_DAY.map((kwh) => kwh * 2), daily)).toThrow(/same plane/);
    expect(() => pvcalcRatios(PVCALC_DAY, daily.map((kwh, index) => (index === 11 ? 0 : kwh)))).toThrow(/no irradiation/);
    const night = pvcalcRatios(PVCALC_DAY.map((kwh, index) => (index === 11 ? 0 : kwh)), daily.map((kwh, index) => (index === 11 ? 0 : kwh)));
    expect(night[11]).toBe(1);
  });

  it("cites PVGIS with its license", () => {
    expect(PVGIS_SOURCE).toMatchObject({ license: "cc-by-4.0", checked: "2026-11-29" });
  });
});

describe("the days of power of a sample load", () => {
  // A made-up load of 3000 Wh a day on the panel of the sample (1 kWp) and a battery of 5000 Wh with no charge from the panel.
  const { converter, energy } = solarConverter({ id: "roof", peakWatts: 1000, daily: dailyIrradiation(rows), ratio: RATIO });
  const layer: EnduranceLayer = {
    schema: ENDURANCE_SCHEMA,
    levels: ["life"],
    resources: [{ code: "energy.battery", unit: "Wh" }],
    stores: [{ id: "bank", resource: "energy.battery", amount: 5000 }],
    draws: [{ need: POWER_NEED, level: "life", perDay: 3000, supply: "grid" }],
    direct: [{ resource: "energy.battery", need: POWER_NEED, amount: 1 }],
    converters: [converter],
    cases: [{ case: "out", title: "Grid out", cuts: [{ part: "grid", title: "Grid out", duration: [[0, 1], [400, 0]], source: "a test input" }] }],
  };

  it("passes the gate of the endurance layer", () => {
    expect(checkEndurance(layer).filter((fault) => fault.level === "error")).toEqual([]);
  });

  it("gives the battery days of December, then holds again from January", () => {
    // December gives less than the load, so the battery gives the rest. January gives more than the load.
    expect(energy[11]).toBeLessThan(3000);
    expect(energy[0]).toBeGreaterThan(3000);
    const held = enduranceOf(layer, layer.cases?.[0] as CaseCuts, { at: "2027-12-01", horizon: 365 }).needs[POWER_NEED];
    expect(held?.days).toBeCloseTo(5000 / (3000 - (energy[11] as number)), 6);
    expect(held?.binding).toEqual(["energy.battery"]);
    expect((held?.again ?? []).map(({ from, to }) => [from, to])).toEqual([[31, 365]]);
  });
});
