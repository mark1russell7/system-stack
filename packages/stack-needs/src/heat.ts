import type { Source } from "@mark1russell7/guidebook";
import { fuelEnergyPerMass, type SupplyCatalog } from "@mark1russell7/market/supplies";
import { valueIn } from "@mark1russell7/quantity";
import type { CookRead } from "./cook.ts";
import { WARMTH_NEED } from "./daily.ts";
import type { FragmentResource, FragmentStore } from "./household.ts";
import { inUnit } from "./stove.ts";
import type { CookCheck, CookConstant } from "./water-facts.ts";

// The space heat of a home from a stored fuel, as converters of an endurance layer (M2-heat-stove). Since 0.10.16.
// A wood stove, a propane heater and a kerosene heater each change 1 unit of fuel into the warmth need `warmth.shelter`, in `kWh`.
// The heat of 1 unit is the cited heat content of the fuel times the cited efficiency of the heater. A missing fact gives a no read.
// Since 0.11.0, an unvented fuel heater and a vented propane heater have federal default efficiencies (M2-heater-efficiency-read).
// Each fuel heater has cited use rules about carbon monoxide. The rules are data of the result. They do not change a value.

/** The source of the heat of a cord of wood and the check of the heat of propane: the EIA page about British thermal units. */
export const EIA_BTU_SOURCE: Source = {
  id: "eia-btu-units",
  title: "British thermal units (Btu), U.S. Energy Information Administration",
  url: "https://www.eia.gov/energyexplained/units-and-calculators/british-thermal-units.php",
  license: "us-public-domain",
  checked: "2026-11-30",
  by: "U.S. Energy Information Administration",
  terms: "https://www.eia.gov/about/copyrights_reuse.php",
  note: "The page shows no date. Its text has no copyright notice. Its stock photo has a copyright, and the model does not use the photo.",
};

/** The source of the check of the heat of kerosene: the EIA page of the carbon dioxide of each volume or mass of a fuel. */
export const EIA_CO2_SOURCE: Source = {
  id: "eia-co2-vol-mass",
  title: "Carbon Dioxide Emissions Coefficients, U.S. Energy Information Administration",
  url: "https://www.eia.gov/environment/emissions/co2_vol_mass.php",
  license: "us-public-domain",
  checked: "2026-11-30",
  updated: "2024-09-18",
  by: "U.S. Energy Information Administration",
  terms: "https://www.eia.gov/about/copyrights_reuse.php",
  note: "The page shows the release date September 18, 2024. It tells that EPA gives the carbon factors.",
};

/**
 * The source of the heat of a gallon of propane and of kerosene: the DOE notice 89 FR 83672 of the unit costs of energy.
 * It is a work of the United States federal government. The model reads the official text on govinfo.gov.
 */
export const DOE_ENERGY_COSTS_SOURCE: Source = {
  id: "doe-energy-costs-2024",
  title: "Energy Conservation Program for Consumer Products: Representative Average Unit Costs of Energy, 89 FR 83672",
  url: "https://www.govinfo.gov/content/pkg/FR-2024-10-17/html/2024-23893.htm",
  license: "us-public-domain",
  checked: "2026-11-30",
  updated: "2024-10-17",
  by: "U.S. Department of Energy",
  terms: "https://www.usa.gov/government-copyright",
  note: "The notice is in the Federal Register of October 17, 2024, Vol. 89, No. 201. Its costs have effect from November 18, 2024.",
};

/** The source of the efficiency of each class of wood stove and of the inspection rule: the EPA Burn Wise questions page. */
export const EPA_WOOD_FAQ_SOURCE: Source = {
  id: "epa-burnwise-faq",
  title: "Frequent Questions about Wood-Burning Appliances, US EPA",
  url: "https://www.epa.gov/burnwise/frequent-questions-about-wood-burning-appliances",
  license: "us-public-domain",
  checked: "2026-11-30",
  updated: "2026-03-05",
  by: "U.S. Environmental Protection Agency",
  terms: "https://www.epa.gov/web-policies-and-procedures/epa-disclaimers",
  note: "The page has no copyright notice. The model takes only facts, with a citation.",
};

/** The source of the alarm rule and of the rule of unvented appliances: the CPSC questions page about carbon monoxide. */
export const CPSC_CO_SOURCE: Source = {
  id: "cpsc-co-questions",
  title: "Carbon Monoxide Questions and Answers, CPSC",
  url: "https://www.cpsc.gov/Safety-Education/Safety-Education-Centers/Carbon-Monoxide-Information-Center/Carbon-Monoxide-Questions-and-Answers",
  license: "us-public-domain",
  checked: "2026-11-30",
  by: "U.S. Consumer Product Safety Commission",
  terms: "https://www.usa.gov/government-copyright",
  note: "The page shows no date and no copyright notice.",
};

/** The source of the grade rule of kerosene: the CPSC page about portable heaters and camping equipment. */
export const CPSC_HEATERS_SOURCE: Source = {
  id: "cpsc-portable-heaters",
  title: "Portable Heaters & Camping Equipment, CPSC",
  url: "https://www.cpsc.gov/Safety-Education/Safety-Education-Centers/Carbon-Monoxide-Information-Center/Portable-Heaters--Camping-Equipment",
  license: "us-public-domain",
  checked: "2026-11-30",
  by: "U.S. Consumer Product Safety Commission",
  terms: "https://www.usa.gov/government-copyright",
  note: "The page shows no date and no copyright notice.",
};

/** The source of the efficiency of an unvented fuel heater: the DOE test procedure of unvented home heating equipment. */
export const DOE_UNVENTED_TEST_SOURCE: Source = {
  id: "doe-10cfr430-appendix-g",
  title: "10 CFR Part 430, Subpart B, Appendix G: Uniform Test Method for Measuring the Energy Consumption of Unvented Home Heating Equipment",
  url: "https://www.ecfr.gov/current/title-10/chapter-II/subchapter-D/part-430/subpart-B/appendix-Appendix%20G%20to%20Subpart%20B%20of%20Part%20430",
  license: "us-public-domain",
  checked: "2026-11-30",
  by: "U.S. Department of Energy",
  terms: "https://www.usa.gov/government-copyright",
  note: "The model reads the eCFR text, up to date as of November 25, 2026. A federal regulation is a work of the United States federal government.",
};

/** The source of the propane test of a vented heater: the DOE test procedure of vented home heating equipment. */
export const DOE_VENTED_TEST_SOURCE: Source = {
  id: "doe-10cfr430-appendix-o",
  title: "10 CFR Part 430, Subpart B, Appendix O: Uniform Test Method for Measuring the Energy Consumption of Vented Home Heating Equipment",
  url: "https://www.ecfr.gov/current/title-10/chapter-II/subchapter-D/part-430/subpart-B/appendix-Appendix%20O%20to%20Subpart%20B%20of%20Part%20430",
  license: "us-public-domain",
  checked: "2026-11-30",
  by: "U.S. Department of Energy",
  terms: "https://www.usa.gov/government-copyright",
  note: "The model reads the eCFR text, up to date as of November 25, 2026.",
};

/** The source of the least efficiency of a vented gas heater: the DOE energy conservation standards of direct heating equipment. */
export const DOE_HEATER_STANDARDS_SOURCE: Source = {
  id: "doe-10cfr430-32-i",
  title: "10 CFR 430.32(i): Energy conservation standards of direct heating equipment",
  url: "https://www.ecfr.gov/current/title-10/chapter-II/subchapter-D/part-430/subpart-C/section-430.32",
  license: "us-public-domain",
  checked: "2026-11-30",
  by: "U.S. Department of Energy",
  terms: "https://www.usa.gov/government-copyright",
  note: "The model reads the eCFR text, up to date as of November 25, 2026. The model takes the table of paragraph (i)(2), for a heater made on or after April 16, 2013.",
};

/**
 * The heat content of 1 cord of wood: 20,000,000 Btu.
 * EIA gives one sample factor. The heat of a cord changes with the kind of wood and its water. The page does not tell the heating value.
 */
export const WOOD_HEAT_CONTENT: CookConstant = {
  value: 20_000_000,
  unit: "Btu/{cord}",
  source: EIA_BTU_SOURCE,
  locator: "Sample Btu conversion factors: Wood, 1 cord=20,000,000 Btu",
  note: "One sample factor. The page tells that the Monthly Energy Review has the current tables of heat content.",
};

/**
 * The heat content of 1 gallon of liquid propane: 91,333 Btu.
 * DOE gives 91,333 Btu, and EIA gives 91,452 Btu. The model takes the lower value, because less heat gives more fuel.
 */
export const PROPANE_HEAT_CONTENT: CookConstant = {
  value: 91_333,
  unit: "Btu/gal",
  source: DOE_ENERGY_COSTS_SOURCE,
  locator: "Footnote 8: For the purposes of this table, one gallon of liquid propane has an energy equivalence of 91,333 Btu.",
  note: "The lower value of the two pages.",
  check: {
    source: EIA_BTU_SOURCE,
    locator: "Sample Btu conversion factors: Propane, 1 gallon=91,452 Btu",
    note: "EIA gives 0.13% more heat.",
  },
};

/** The heat content of 1 gallon of kerosene: 135,000 Btu. */
export const KEROSENE_HEAT_CONTENT: CookConstant = {
  value: 135_000,
  unit: "Btu/gal",
  source: DOE_ENERGY_COSTS_SOURCE,
  locator: "Footnote 9: For the purposes of this table, one gallon of kerosene has an energy equivalence of 135,000 Btu.",
  note: "The value of the DOE table.",
  check: {
    source: EIA_CO2_SOURCE,
    locator: "Kerosene: 21.78 pounds CO2 for each gallon, and 161.35 pounds CO2 for each million Btu.",
    note: "The ratio of the two factors is 0.134986 million Btu for each gallon, 0.01% less than the DOE value.",
  },
};

/** A class of wood stove: catalytic or non-catalytic. */
export type WoodStoveClass = "catalytic" | "non-catalytic";

/** The efficiency of a class of wood stove, as a part of the heat of the fuel, with its range and its source. */
export interface WoodStoveEfficiency {
  readonly rating: WoodStoveClass;
  /** The low end of the range. The converter takes this value, because a lower efficiency gives more fuel. */
  readonly low: number;
  readonly mean: number;
  readonly high: number;
  readonly source: Source;
  readonly locator: string;
  readonly note: string;
}

/**
 * The cited efficiency of each class of wood stove, from the EPA questions page.
 * The page gives a mean and a range for each class. The model keeps the range, and the converter takes the low end.
 */
export const WOOD_STOVE_EFFICIENCIES: readonly WoodStoveEfficiency[] = [
  {
    rating: "catalytic",
    low: 0.63,
    mean: 0.78,
    high: 0.84,
    source: EPA_WOOD_FAQ_SOURCE,
    locator: "Catalytic stoves: Efficiencies average around 78% (with a range of 63- 84%) using the higher heating of fuel (HHV).",
    note: "The page tells the higher heating value.",
  },
  {
    rating: "non-catalytic",
    low: 0.6,
    mean: 0.71,
    high: 0.8,
    source: EPA_WOOD_FAQ_SOURCE,
    locator: "Non-catalytic stoves: They tend to be less expensive and have an average efficiency of 71% (with a range of 60-80%).",
    note: "The page does not tell the heating value of this range.",
  },
];

/** A cited rule for the safe use of a fuel heater. The rule is data for the caller. It does not change a value of the model. */
export interface HeatRule {
  readonly id: string;
  /** The rule in plain words. */
  readonly text: string;
  readonly source: Source;
  readonly locator: string;
}

/** The alarm rule of each fuel heater. */
export const CO_ALARM_RULE: HeatRule = {
  id: "co-alarm",
  text: "Put a carbon monoxide alarm with a battery on each level of the home and outside each sleeping area.",
  source: CPSC_CO_SOURCE,
  locator: "Install battery-operated CO alarms or CO alarms with battery backup on every level of the home and outside sleeping areas.",
};

/** The inspection rule of each fuel heater. */
export const FUEL_INSPECTION_RULE: HeatRule = {
  id: "fuel-inspection",
  text: "Get a professional inspection of each fuel heater each year, to find carbon monoxide leaks.",
  source: EPA_WOOD_FAQ_SOURCE,
  locator:
    "CPSC urges consumers to have an annual professional inspection of all fuel-burning appliances -- including furnaces, wood and gas stoves, fireplaces, clothes dryers, water heaters, and space heaters -- to detect potentially deadly carbon monoxide leaks.",
};

/** The rule of an unvented fuel heater. */
export const UNVENTED_SLEEP_RULE: HeatRule = {
  id: "unvented-sleep",
  text: "Do not operate an unvented fuel heater in a room where persons sleep.",
  source: CPSC_CO_SOURCE,
  locator: "Never operate unvented fuel-burning appliances in any room where people are sleeping.",
};

/** The grade rule of a kerosene heater. */
export const KEROSENE_GRADE_RULE: HeatRule = {
  id: "kerosene-grade",
  text: "Use only water-clear 1-K grade kerosene. Do not use gasoline.",
  source: CPSC_HEATERS_SOURCE,
  locator: "Make sure to use only water-clear 1-K grade kerosene. Never use gasoline.",
};

/**
 * The efficiency of an unvented propane or kerosene heater: 1.
 * The DOE test of an unvented heater sets its rated output equal to its fuel input. Each Btu of the fuel stays in the room.
 */
export const UNVENTED_HEATER_EFFICIENCY: CookConstant = {
  value: 1,
  unit: "1",
  source: DOE_UNVENTED_TEST_SOURCE,
  locator:
    "3.4 Rated output for unvented heaters using either natural gas, propane, or oil. For unvented heaters using either natural gas, propane, or oil equipped without auxiliary electrical systems, the rated output (Qout), expressed in Btu's per hour, is equal to PF, as determined in section 2.2 of this appendix.",
  note: "Section 2.2 defines PF as the maximum fuel input of the heater. Thus the output of the test is the full heat of the fuel.",
  check: {
    source: DOE_UNVENTED_TEST_SOURCE,
    locator: "1.4.4 Oil supply. For an unvented oil heater utilizing kerosene, determine the higher heating value in Btu's per gallon with an error no greater than one percent.",
    note: "The test of an unvented oil heater burns kerosene. Thus section 3.4 applies to a kerosene heater.",
  },
};

/** A class of vented gas heater of the DOE standards. */
export type VentedHeaterClass = "gas-wall-fan" | "gas-wall-gravity" | "gas-floor" | "gas-room";

/** The least efficiency (AFUE) of a vented gas heater of one class, up to a fuel input, with its source. */
export interface VentedHeaterMinimum {
  readonly rating: VentedHeaterClass;
  /** The highest fuel input of the row in `Btu/h`, with the row. No value: the row has no upper limit. */
  readonly upTo: number | undefined;
  /** The least efficiency of the federal table (`AFUE`), as a part of 1. */
  readonly afue: number;
  readonly source: Source;
  readonly locator: string;
  /** The check that the standard applies to a propane heater. */
  readonly check: CookCheck;
}

/** The check that a gas heater of the standards includes a propane heater: the DOE test of a vented heater has a propane supply. */
const VENTED_PROPANE_CHECK: CookCheck = {
  source: DOE_VENTED_TEST_SOURCE,
  locator: "2.3.2 Propane gas. For a propane-gas-fueled vented heater, maintain the gas supply to the unit under test at an inlet pressure of 11 to 13 inches water column.",
  note: "The DOE test of a vented heater has a propane supply. Thus a propane heater is a gas heater of the standards.",
};

/** This function gives one row of the standards table. */
function minimumRow(rating: VentedHeaterClass, upTo: number | undefined, afue: number, row: string): VentedHeaterMinimum {
  return { rating, upTo, afue, source: DOE_HEATER_STANDARDS_SOURCE, locator: `(i)(2), manufactured on or after April 16, 2013: ${row}`, check: VENTED_PROPANE_CHECK };
}

/**
 * The least efficiency of each class of vented gas heater made on or after April 16, 2013, from 10 CFR 430.32(i)(2).
 * The rows of a class go up in fuel input. A heater has at least this efficiency, so the value is on the safe side.
 */
export const VENTED_HEATER_MINIMUMS: readonly VentedHeaterMinimum[] = [
  minimumRow("gas-wall-fan", 42_000, 0.75, "Gas wall fan type up to 42,000 Btu/h 75"),
  minimumRow("gas-wall-fan", undefined, 0.76, "Gas wall fan type over 42,000 Btu/h 76"),
  minimumRow("gas-wall-gravity", 27_000, 0.65, "Gas wall gravity type up to 27,000 Btu/h 65"),
  minimumRow("gas-wall-gravity", 46_000, 0.66, "Gas wall gravity type over 27,000 Btu/h up to 46,000 Btu/h 66"),
  minimumRow("gas-wall-gravity", undefined, 0.67, "Gas wall gravity type over 46,000 Btu/h 67"),
  minimumRow("gas-floor", 37_000, 0.57, "Gas floor up to 37,000 Btu/h 57"),
  minimumRow("gas-floor", undefined, 0.58, "Gas floor over 37,000 Btu/h 58"),
  minimumRow("gas-room", 20_000, 0.61, "Gas room up to 20,000 Btu/h 61"),
  minimumRow("gas-room", 27_000, 0.66, "Gas room over 20,000 Btu/h up to 27,000 Btu/h 66"),
  minimumRow("gas-room", 46_000, 0.67, "Gas room over 27,000 Btu/h up to 46,000 Btu/h 67"),
  minimumRow("gas-room", undefined, 0.68, "Gas room over 46,000 Btu/h 68"),
];

/** The class and the fuel input of a vented gas heater, from its label. */
export interface VentedRating {
  readonly rating: VentedHeaterClass;
  /** The fuel input of the heater in `Btu/h`, above 0. */
  readonly inputBtuPerHour: number;
}

/**
 * This function gives the row of `VENTED_HEATER_MINIMUMS` of a vented gas heater: the first row of its class that holds its fuel input.
 *
 * @param rating - The class and the fuel input of the heater
 * @returns The row with the least efficiency of the heater
 * @throws RangeError when the fuel input is not a finite number above 0, or the class has no row
 */
export function ventedHeaterMinimum(rating: VentedRating): VentedHeaterMinimum {
  const input = rating.inputBtuPerHour;
  if (!(Number.isFinite(input) && input > 0)) throw new RangeError(`The fuel input of the vented heater is ${String(input)} Btu/h. It must be a finite number above 0.`);
  const row = VENTED_HEATER_MINIMUMS.find((item) => item.rating === rating.rating && (item.upTo === undefined || input <= item.upTo));
  if (row === undefined) throw new RangeError(`The class ${String(rating.rating)} is not a class of VENTED_HEATER_MINIMUMS.`);
  return row;
}

/** The lowest efficiency of all the rows of `VENTED_HEATER_MINIMUMS`: the default of a vented propane heater with no class. */
const LOWEST_VENTED_MINIMUM: VentedHeaterMinimum = VENTED_HEATER_MINIMUMS.reduce((low, row) => (row.afue < low.afue ? row : low));

/** The resource of the wood, in cords. */
export const WOOD_FUEL = "fuel.wood";
/** The resource of the liquid propane in gallons. The propane in a mass is the resource of the catalog of market. */
export const PROPANE_LIQUID_FUEL = "fuel.propane-liquid";
/** The resource of the kerosene, in gallons. */
export const KEROSENE_FUEL = "fuel.kerosene";

/** A heater of the fragment. */
export type HeaterKind = "wood" | "propane" | "kerosene";

/** The cited efficiency of a heater, from its label or a test, as a part of the heat of the fuel. */
export interface HeaterEfficiency {
  /** The efficiency, above 0 and up to 1. */
  readonly value: number;
  /** The citation of the value: the `id` of a fact or a source of the caller. */
  readonly cite: string;
}

/** The most fuel that a heater burns in one hour, from its label. */
export interface HeaterRate {
  /** The fuel in one hour, above 0, in the unit of the input of the heater: cords, gallons or pounds. */
  readonly perHour: number;
  /** The citation of the value: the `id` of a fact or a source of the caller. */
  readonly cite: string;
}

/** The inputs that each heater has. */
export interface HeaterBase {
  /** The cited efficiency of the heater. It replaces the default of the heater. A vented kerosene heater has no default, so it needs this value. */
  readonly efficiency?: HeaterEfficiency | undefined;
  /** The cited rate of the heater. Without it, the runs of the converter in a day have no limit. */
  readonly rate?: HeaterRate | undefined;
  /** The `id` of the heater in the stack. The converter stops when the heater stops. */
  readonly device?: string | undefined;
}

/** The wood stove of the plan. A wood stove has a chimney, so it is vented. */
export interface WoodStoveInput extends HeaterBase {
  /** The wood in cords, 0 or more. */
  readonly cords: number;
  /** The class of the stove. Without a class, only a cited efficiency gives a converter. */
  readonly rating?: WoodStoveClass | undefined;
}

/** The propane heater of the plan. */
export interface PropaneHeaterInput extends HeaterBase {
  /** The propane, 0 or more, in the unit `unit`. */
  readonly amount: number;
  /** The unit of the propane: `gal` of liquid propane, or `lb` of propane in a cylinder. */
  readonly unit: "gal" | "lb";
  /** The catalog of supplies of `@mark1russell7/market`. A unit `lb` needs it, because market has the cited heat of propane in a mass. */
  readonly catalog?: SupplyCatalog | undefined;
  /** The code of the propane resource of the catalog. The default is `fuel.propane`. */
  readonly code?: string | undefined;
  /** True when the heater sends its gases outdoors. The default is false, because many portable heaters are unvented. */
  readonly vented?: boolean | undefined;
  /** The class and the fuel input of a vented heater. It gives the row of `VENTED_HEATER_MINIMUMS`. It needs `vented`. */
  readonly ventedRating?: VentedRating | undefined;
}

/** The kerosene heater of the plan. */
export interface KeroseneHeaterInput extends HeaterBase {
  /** The kerosene in gallons, 0 or more. */
  readonly gallons: number;
  /** True when the heater sends its gases outdoors. The default is false, because many portable heaters are unvented. */
  readonly vented?: boolean | undefined;
}

/** The inputs of the heat fragment. Each heater is optional. A heater with no input has no store and no converter. */
export interface HeatStoveInput {
  readonly wood?: WoodStoveInput | undefined;
  readonly propane?: PropaneHeaterInput | undefined;
  readonly kerosene?: KeroseneHeaterInput | undefined;
  /** The start of the `id` of each store and converter. The default is `heat`. */
  readonly prefix?: string | undefined;
}

/** A take of a heat converter: an amount of a fuel. */
export interface HeatTake {
  readonly resource: string;
  readonly amount: number;
}

/** The gift of a heat converter: an amount of the warmth need, in `kWh`. */
export interface HeatGift {
  readonly need: string;
  readonly amount: number;
}

/** A converter of the heat fragment, with the form of `Converter` of `@mark1russell7/stack-endurance`. It gives the warmth need. */
export interface HeatConverter {
  readonly id: string;
  readonly device?: string | undefined;
  readonly takes: readonly HeatTake[];
  readonly gives: HeatGift;
  /** The most runs in a day: the rate of the heater times 24 hours. */
  readonly perDay?: number | undefined;
}

/** The heat fragment of an endurance layer: the resources, the fuel stores and the converters. It has no draw. */
export interface HeatStoveFragment {
  /** The format of an endurance layer, `endurance/1`. */
  readonly schema: "endurance/1";
  readonly levels: readonly string[];
  readonly resources: readonly FragmentResource[];
  readonly stores: readonly FragmentStore[];
  readonly draws: readonly never[];
  readonly converters: readonly HeatConverter[];
}

/** The values of one heater, for 1 unit of its fuel resource, and its use rules. */
export interface HeatLine {
  readonly heater: HeaterKind;
  /** The fuel resource of the heater. */
  readonly resource: string;
  /** The heat content of 1 unit of the fuel, in `kWh`. */
  readonly content: CookRead;
  /** The efficiency of the heater, in the unit `1`. */
  readonly efficiency: CookRead;
  /** The source of a default efficiency. No value when the caller gives the efficiency or the efficiency has no read. */
  readonly efficiencySource?: Source | undefined;
  /** The heat into the home from 1 unit of the fuel, in `kWh`: the content times the efficiency. */
  readonly heat: CookRead;
  readonly vented: boolean;
  /** The cited use rules of the heater. They do not change a value. */
  readonly rules: readonly HeatRule[];
}

/** A heater with an input and no converter, and the reason. */
export interface HeatNoRead {
  readonly heater: HeaterKind;
  readonly why: string;
}

/** The heat fragment, the line of each heater and the heaters with no converter. */
export interface HeatStoveResult {
  readonly layer: HeatStoveFragment;
  readonly lines: readonly HeatLine[];
  readonly noReads: readonly HeatNoRead[];
  /** True when each heater with an input has a converter. */
  readonly read: boolean;
}

const read = (value: number, unit: string): CookRead => ({ read: true, value, unit });
const noRead = (why: string): CookRead => ({ read: false, why });

/** This function gives the amount of an input, or throws a `RangeError` for an amount that is not a finite number of 0 or more. */
function amountOf(value: number, what: string): number {
  if (!(Number.isFinite(value) && value >= 0)) throw new RangeError(`The ${what} is ${String(value)}. It must be a finite number of 0 or more.`);
  return value;
}

/** This function gives the energy of an amount in `kWh`, or throws an `Error` when the unit is not an energy. */
function kwhOf(value: number, unit: string): number {
  const out = inUnit(value, unit, "kWh");
  if (out === undefined) throw new Error(`The unit ${unit} is not an energy.`);
  return out;
}

/** This function gives the cited efficiency of the caller, or throws a `RangeError` for a value that is not above 0 and up to 1. */
function efficiencyOf(efficiency: HeaterEfficiency, heater: HeaterKind): number {
  const { value } = efficiency;
  if (!(Number.isFinite(value) && value > 0 && value <= 1)) throw new RangeError(`The efficiency of the ${heater} heater is ${String(value)}. It must be above 0 and up to 1.`);
  return value;
}

/** This function gives the most runs of a heater in a day from its cited rate. It throws a `RangeError` for a bad rate. */
function perDayOf(rate: HeaterRate | undefined, heater: HeaterKind, fromUnit: string, toUnit: string): number | undefined {
  if (rate === undefined) return undefined;
  const { perHour } = rate;
  if (!(Number.isFinite(perHour) && perHour > 0)) throw new RangeError(`The rate of the ${heater} heater is ${String(perHour)}. It must be a finite number above 0.`);
  const each = fromUnit === toUnit ? perHour : inUnit(perHour, fromUnit, toUnit);
  if (each === undefined) throw new RangeError(`The rate of the ${heater} heater in ${fromUnit} does not convert to ${toUnit}.`);
  return each * 24;
}

/** The facts of one heater that the fragment needs. */
interface HeaterPlan {
  readonly heater: HeaterKind;
  readonly resource: string;
  readonly unit: string;
  readonly amount: number;
  /** The heat content of 1 unit of the resource in `kWh`, or the reason of a no read. */
  readonly content: CookRead;
  /** The efficiency, or the reason of a no read. */
  readonly efficiency: CookRead;
  /** The source of a default efficiency. */
  readonly efficiencySource: Source | undefined;
  readonly vented: boolean;
  readonly perDay: number | undefined;
  readonly device: string | undefined;
}

/** This function gives the use rules of a heater: the rules of each fuel heater, then the rules of its kind. */
function rulesOf(heater: HeaterKind, vented: boolean): HeatRule[] {
  return [CO_ALARM_RULE, FUEL_INSPECTION_RULE, ...(vented ? [] : [UNVENTED_SLEEP_RULE]), ...(heater === "kerosene" ? [KEROSENE_GRADE_RULE] : [])];
}

/** This function gives the plan of the wood stove. */
function woodPlan(input: WoodStoveInput): HeaterPlan {
  const cited = input.efficiency === undefined ? undefined : efficiencyOf(input.efficiency, "wood");
  const rating = input.rating === undefined ? undefined : WOOD_STOVE_EFFICIENCIES.find((item) => item.rating === input.rating);
  if (input.rating !== undefined && rating === undefined) throw new RangeError(`The wood stove class ${String(input.rating)} is not a class of WOOD_STOVE_EFFICIENCIES.`);
  const efficiency =
    cited !== undefined
      ? read(cited, "1")
      : rating !== undefined
        ? read(rating.low, "1")
        : noRead("The wood stove has no class and no cited efficiency. EPA gives an efficiency only for a catalytic or a non-catalytic stove.");
  return {
    heater: "wood",
    resource: WOOD_FUEL,
    unit: "{cord}",
    amount: amountOf(input.cords, "wood"),
    content: read(kwhOf(WOOD_HEAT_CONTENT.value, "BTU"), "kWh"),
    efficiency,
    efficiencySource: cited === undefined ? rating?.source : undefined,
    vented: true,
    perDay: perDayOf(input.rate, "wood", "{cord}", "{cord}"),
    device: input.device,
  };
}

/** The reason of a no read for a vented kerosene heater with no cited efficiency. */
const NO_VENTED_OIL_EFFICIENCY =
  "No federal standard that we read gives a least efficiency for a vented oil heater. The caller gives the efficiency from the label of the heater, with its citation.";

/** The efficiency of a fuel heater and the source of a default. */
interface EfficiencyPick {
  readonly efficiency: CookRead;
  readonly efficiencySource: Source | undefined;
}

/**
 * This function gives the efficiency of a propane or a kerosene heater: the cited value of the caller, else the federal default.
 * An unvented heater gets `UNVENTED_HEATER_EFFICIENCY`. A vented propane heater gets the least efficiency of its row, else the lowest row.
 * A vented kerosene heater has no default.
 */
function fuelEfficiency(heater: "propane" | "kerosene", cited: HeaterEfficiency | undefined, vented: boolean, rating: VentedRating | undefined): EfficiencyPick {
  if (rating !== undefined && !vented) throw new RangeError(`The ${heater} heater has a vented rating, but it is not vented. Give vented: true.`);
  const row = rating === undefined ? undefined : ventedHeaterMinimum(rating);
  if (cited !== undefined) return { efficiency: read(efficiencyOf(cited, heater), "1"), efficiencySource: undefined };
  if (!vented) return { efficiency: read(UNVENTED_HEATER_EFFICIENCY.value, "1"), efficiencySource: UNVENTED_HEATER_EFFICIENCY.source };
  if (heater === "kerosene") return { efficiency: noRead(NO_VENTED_OIL_EFFICIENCY), efficiencySource: undefined };
  const pick = row ?? LOWEST_VENTED_MINIMUM;
  return { efficiency: read(pick.afue, "1"), efficiencySource: pick.source };
}

/** This function gives the plan of the propane heater. */
function propanePlan(input: PropaneHeaterInput): HeaterPlan {
  const vented = input.vented ?? false;
  const { efficiency, efficiencySource } = fuelEfficiency("propane", input.efficiency, vented, input.ventedRating);
  const amount = amountOf(input.amount, "propane");
  if (input.unit === "gal")
    return {
      heater: "propane",
      resource: PROPANE_LIQUID_FUEL,
      unit: "gal",
      amount,
      content: read(kwhOf(PROPANE_HEAT_CONTENT.value, "BTU"), "kWh"),
      efficiency,
      efficiencySource,
      vented,
      perDay: perDayOf(input.rate, "propane", "gal", "gal"),
      device: input.device,
    };
  if (input.unit !== "lb") throw new RangeError(`The unit of the propane is ${String(input.unit)}. It must be gal or lb.`);
  const code = input.code ?? "fuel.propane";
  if (input.catalog === undefined) throw new RangeError("The propane in lb needs the catalog of market, which has the cited heat of propane in a mass.");
  const fuel = input.catalog.resources.find((resource) => resource.code === code);
  const kgPerUnit = fuel === undefined ? undefined : inUnit(1, fuel.unit, "kg");
  const stored = fuel === undefined ? undefined : inUnit(amount, "lb", fuel.unit);
  if (fuel === undefined || kgPerUnit === undefined || stored === undefined) throw new RangeError(`The catalog has no resource "${code}" in a unit of mass for the propane.`);
  const perKg = fuelEnergyPerMass(fuel);
  const content =
    perKg === undefined ? noRead(`The resource ${code} of the catalog has no cited fuel energy.`) : read(kwhOf(valueIn(perKg, "kJ/kg") * kgPerUnit, "kJ"), "kWh");
  return { heater: "propane", resource: code, unit: fuel.unit, amount: stored, content, efficiency, efficiencySource, vented, perDay: perDayOf(input.rate, "propane", "lb", fuel.unit), device: input.device };
}

/** This function gives the plan of the kerosene heater. */
function kerosenePlan(input: KeroseneHeaterInput): HeaterPlan {
  const vented = input.vented ?? false;
  const { efficiency, efficiencySource } = fuelEfficiency("kerosene", input.efficiency, vented, undefined);
  return {
    heater: "kerosene",
    resource: KEROSENE_FUEL,
    unit: "gal",
    amount: amountOf(input.gallons, "kerosene"),
    content: read(kwhOf(KEROSENE_HEAT_CONTENT.value, "BTU"), "kWh"),
    efficiency,
    efficiencySource,
    vented,
    perDay: perDayOf(input.rate, "kerosene", "gal", "gal"),
    device: input.device,
  };
}

/**
 * This function gives the converters that make space heat from a stored fuel, and the fuel stores, as a fragment of an endurance layer.
 *
 * - Each converter takes 1 unit of its fuel and gives the warmth need `warmth.shelter` in `kWh`. A draw of that need takes it.
 *   `warmthNeed` gives the rate of the draw from the heat of the worst day of a plan, for example one month.
 * - The heat of 1 unit is the heat content of the fuel times the efficiency of the heater.
 * - The wood stove takes cords of wood (`WOOD_FUEL`). The heat content is `WOOD_HEAT_CONTENT`.
 *   The efficiency is the cited efficiency of the caller, else the low end of its class in `WOOD_STOVE_EFFICIENCIES`.
 * - The propane heater takes gallons of liquid propane (`PROPANE_LIQUID_FUEL`) with `PROPANE_HEAT_CONTENT`.
 *   Or it takes the propane resource of the catalog of market in a mass, with its cited fuel energy. Then a cook converter can share the store.
 * - The kerosene heater takes gallons of kerosene (`KEROSENE_FUEL`) with `KEROSENE_HEAT_CONTENT`.
 * - A cited efficiency of the caller replaces each default.
 * - An unvented propane or kerosene heater gets `UNVENTED_HEATER_EFFICIENCY`, 1, from the DOE test of unvented heaters.
 * - A vented propane heater gets the least efficiency of its row of `VENTED_HEATER_MINIMUMS` (input `ventedRating`).
 *   Without a rating, it gets the lowest row of the table. A vented kerosene heater with no cited efficiency has a no read.
 * - The field `efficiencySource` of a line names the source of a default efficiency.
 * - A cited rate of a heater gives the limit `perDay` of its converter: the rate times 24 hours.
 * - The order of the converters is the take order: wood, propane, kerosene.
 * - Each line has the cited use rules of its heater: `CO_ALARM_RULE` and `FUEL_INSPECTION_RULE` for each heater,
 *   `UNVENTED_SLEEP_RULE` for an unvented heater and `KEROSENE_GRADE_RULE` for kerosene. The rules do not change a value.
 *   The caller shows them, and plans the hours of an unvented heater.
 *
 * With no fuel, no converter has an input, so the days do not change. When a fuel is used up first, the field `binding` of `enduranceOf` names its resource.
 *
 * The function is pure.
 *
 * @param input - The heaters, their fuels and the start of the `id` values
 * @returns The fragment, the line of each heater and the heaters with no converter
 * @throws RangeError when an amount is not a finite number of 0 or more
 * @throws RangeError when an efficiency is not above 0 and up to 1, or a rate is not above 0
 * @throws RangeError when the class of the wood stove is not in `WOOD_STOVE_EFFICIENCIES`
 * @throws RangeError when the propane is in `lb` and the catalog has no propane resource in a unit of mass
 * @throws RangeError when a vented rating has a bad fuel input, or the heater is not vented
 */
export function heatStoveFragment(input: HeatStoveInput): HeatStoveResult {
  const prefix = input.prefix ?? "heat";
  const plans: HeaterPlan[] = [
    ...(input.wood === undefined ? [] : [woodPlan(input.wood)]),
    ...(input.propane === undefined ? [] : [propanePlan(input.propane)]),
    ...(input.kerosene === undefined ? [] : [kerosenePlan(input.kerosene)]),
  ];
  const resources: FragmentResource[] = [];
  const stores: FragmentStore[] = [];
  const converters: HeatConverter[] = [];
  const lines: HeatLine[] = [];
  const noReads: HeatNoRead[] = [];

  for (const plan of plans) {
    const id = `${prefix}:${plan.heater}`;
    resources.push({ code: plan.resource, unit: plan.unit });
    stores.push({ id, resource: plan.resource, amount: plan.amount });
    const { content, efficiency } = plan;
    const heat = content.read && efficiency.read ? read(content.value * efficiency.value, "kWh") : noRead([content, efficiency].flatMap((item) => (item.read ? [] : [item.why])).join(" "));
    lines.push({
      heater: plan.heater,
      resource: plan.resource,
      content,
      efficiency,
      ...(plan.efficiencySource === undefined ? {} : { efficiencySource: plan.efficiencySource }),
      heat,
      vented: plan.vented,
      rules: rulesOf(plan.heater, plan.vented),
    });
    if (heat.read)
      converters.push({
        id,
        ...(plan.device === undefined ? {} : { device: plan.device }),
        takes: [{ resource: plan.resource, amount: 1 }],
        gives: { need: WARMTH_NEED, amount: heat.value },
        ...(plan.perDay === undefined ? {} : { perDay: plan.perDay }),
      });
    else noReads.push({ heater: plan.heater, why: heat.why });
  }

  return {
    layer: { schema: "endurance/1", levels: [], resources, stores, draws: [], converters },
    lines,
    noReads,
    read: noReads.length === 0,
  };
}
