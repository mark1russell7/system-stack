import type { Source } from "@mark1russell7/guidebook";

// The cited facts of liquid water that the cook, the stove and the water fragments share: the specific heat, the density and the boil point.
// The module imports no other module of the package. Thus `cook.ts` and `stove.ts` both import it, and they make no import cycle.

/** The source of the specific heat of water: the NIST Guide to the SI (Special Publication 811). It is a work of the United States federal government. */
export const NIST_SI_GUIDE_SOURCE: Source = {
  id: "nist-sp-811",
  title: "NIST Guide to the SI (Special Publication 811), Appendix B.8 and footnotes",
  url: "https://www.nist.gov/pml/special-publication-811/nist-guide-si-appendix-b-conversion-factors/nist-guide-si-appendix-b8",
  license: "us-public-domain",
  checked: "2026-11-24",
  by: "National Institute of Standards and Technology",
  terms: "https://www.nist.gov/oism/copyrights",
  note: "The footnotes are at https://www.nist.gov/pml/special-publication-811/nist-guide-si-footnotes.",
};

/** The source of the density of water: the page Water Density of the USGS Water Science School. It is a work of the United States federal government. */
export const USGS_WATER_DENSITY_SOURCE: Source = {
  id: "usgs-water-density",
  title: "Water Density, USGS Water Science School",
  url: "https://www.usgs.gov/special-topics/water-science-school/science/water-density",
  license: "us-public-domain",
  checked: "2026-11-24",
  by: "U.S. Geological Survey",
  terms: "https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits",
};

/**
 * The source of the check of the range of the specific heat: the fluid data of water in the NIST Chemistry WebBook (Standard Reference Data 69).
 * NIST keeps the copyright of its standard reference data (15 USC 290e). Its terms do not permit a copy without prior permission, and they tell nothing about facts.
 * The model takes only facts from it, with a citation. That use rests on US law, which gives no copyright to facts. It does not rest on the terms of NIST.
 */
export const NIST_WEBBOOK_WATER_SOURCE: Source = {
  id: "nist-webbook-fluid-water",
  title: "Thermophysical Properties of Fluid Systems, NIST Chemistry WebBook (SRD 69), water, isobaric data at 0.101325 MPa",
  url: "https://webbook.nist.gov/chemistry/fluid/",
  license: "all-rights-reserved",
  checked: "2026-11-24",
  by: "National Institute of Standards and Technology",
  terms: "https://www.nist.gov/srd/public-law",
  note: "The data of water come from the IAPWS-95 formulation. The table read is water, isobaric, 0.101325 MPa, 0 °C to 99.9 °C in steps of 10 °C.",
};

/** The check of a cited constant against a second source. */
export interface CookCheck {
  readonly source: Source;
  readonly locator: string;
  /** What the second source shows about the value. */
  readonly note: string;
}

/** A physical constant of the cook model, with its source and the place of the value in the source. */
export interface CookConstant {
  readonly value: number;
  readonly unit: string;
  readonly source: Source;
  readonly locator: string;
  /** How the value comes from the source. */
  readonly note: string;
  /** The check of the value against a second source. */
  readonly check?: CookCheck;
}

/**
 * The mean specific heat of liquid water from 0 °C to 100 °C: 4.19002 kJ/(kg.K).
 * The NIST Guide to the SI gives 4.190 02 J for the calorie (mean). The common definition of that calorie is the mean over this range.
 * SP 811 does not state the range. Its footnote 10 tells that the calorie is the energy to raise 1 g of water by 1 kelvin.
 *
 * The check of the range comes from the enthalpy of liquid water at 0.101325 MPa in the NIST Chemistry WebBook.
 * The mean from 0.01 °C to the boil (99.9743 °C) is 4.19104 kJ/(kg.K), 0.024% above this value.
 * From a start of 10 °C to 30 °C, the heat of the rise is within 0.02% of the table.
 * The specific heat of water is higher near the boil. Thus from a warmer start, the value gives less heat than the table. From 90 °C, it gives 0.48% less.
 * The error of the stove share is much larger. For example, the adverse factor of a stove is a factor of 3 to 4.
 * The model also heats the dry food with this value, above the specific heat of a dry food. That term holds the heat of the pot above the true value.
 */
export const WATER_SPECIFIC_HEAT: CookConstant = {
  value: 4.19002,
  unit: "kJ/(kg.K)",
  source: NIST_SI_GUIDE_SOURCE,
  locator: "Appendix B.8, row calorie (mean): 4.190 02 E+00 J. Footnotes, footnote 10: the energy to raise 1 gram of water by 1 °C.",
  note: "The calorie (mean) in joules, for 1 g of water and 1 K. By its common definition, the mean is over the range from 0 °C to 100 °C. SP 811 does not state the range.",
  check: {
    source: NIST_WEBBOOK_WATER_SOURCE,
    locator: "Water, isobaric data at 0.101325 MPa, column Enthalpy (kJ/kg) of the liquid: 0.103208 at 0.0100 °C, 377.106 at 90.0100 °C, 419.058 at 99.9743 °C.",
    note: "The mean from 0.01 °C to the boil is (419.058 - 0.103208) / 99.9643 = 4.19104 kJ/(kg.K), 0.024% above the value. From 90.01 °C, the value gives 0.48% less heat than the table.",
  },
};

/**
 * The largest density of liquid water: 1 kg/L. The USGS table gives 1.00000 g/cm3 at 4.0 °C, its largest value.
 * Thus 1 L of cook water is 1 kg or less.
 */
export const WATER_DENSITY_MAX: CookConstant = {
  value: 1,
  unit: "kg/L",
  source: USGS_WATER_DENSITY_SOURCE,
  locator: "Table of the density and the weight of water by temperature, row 39.2 °F/4.0 °C: 1.00000 g/cm3",
  note: "The largest density of the table, from 0 °C to 100 °C. Each other row is less.",
};

/**
 * The least density of liquid water from 0 °C to 100 °C: 0.95865 kg/L. The USGS table gives 0.95865 g/cm3 at 100 °C, its least value.
 * Thus 1 L of the test water of a boil yield is 0.95865 kg or more. The least mass of the test water gives the most fuel for each kg of the pot.
 */
export const WATER_DENSITY_MIN: CookConstant = {
  value: 0.95865,
  unit: "kg/L",
  source: USGS_WATER_DENSITY_SOURCE,
  locator: "Table of the density and the weight of water by temperature, row 212 °F/100 °C: 0.95865 g/cm3",
  note: "The least density of the table, from 0 °C to 100 °C. Each other row is more.",
};

/**
 * The temperature at the end of the heat to boil, in °C.
 * Water boils at a lower temperature at a high place. Then the heat is less, and 100 °C gives more heat than the true boil.
 * But the cook time is longer there. From `SEA_LEVEL_TIME_ELEVATION`, the cook time and the fuel are a no read.
 * Below sea level, water boils above 100 °C, so the heat is a no read.
 */
export const BOIL_CELSIUS = 100;
