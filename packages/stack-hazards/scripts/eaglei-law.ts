import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { Z95 } from "@mark1russell7/rigor-statistics";
import { countOf } from "@mark1russell7/text";
import type { DurationBand, DurationSums, Survival } from "@mark1russell7/system-stack";
import type * as LawModule from "../src/eaglei-law.ts";
import type { DurationLaw, HazardSource } from "../src/hazard.ts";
import type { RegionCurve } from "../src/law.ts";
import { LAWS_SCHEMA, type CauseLaws, type EagleLaws } from "./eaglei-fit.ts";
import { ZONE_FILE } from "./storm-files.ts";

// The step after the fit job: the artifact eaglei-laws becomes the source and the law of the module src/eaglei-law.ts.
// The module is the data of the grid cut of the case of a power outage. A person runs this script and commits the module.

/** The id of the source of EAGLE-I in the table of the sources. */
export const EAGLEI_SOURCE_ID = "eaglei.outages";

/** The least count of events of a state for a curve. A state with fewer events gets no curve, and it is not a region of the source. */
export const MIN_EVENTS = 30;

/** The id of the source of the storm events of NOAA in the table of the sources. */
export const STORM_EVENTS_SOURCE_ID = "noaa.storm-events";

/** The id of the source of the zone-county file of the NWS in the table of the sources. */
export const ZONE_COUNTY_SOURCE_ID = "nws.zone-county";

/**
 * The license that the converter accepts. A change of the license of the dataset stops the converter.
 * The field `name` is the name in the record of the fit. The field `id` is the license of the guidebook, and `url` is the page of its terms.
 */
export const EAGLEI_LICENSE = { name: "CC BY 4.0", id: "cc-by-4.0", url: "https://creativecommons.org/licenses/by/4.0/" } as const;

// NOAA is a federal agency. The law 17 U.S.C. 105 puts each work of the federal government in the public domain.
const FEDERAL = "us-public-domain";
const STORMS_TERMS = "https://www.copyright.gov/title17/92chap1.html#105";
const ZONES_TERMS = "https://www.weather.gov/disclaimer";

/** This function gives the id of the source of the law of a storm case, for example `eaglei.met.tornado`. */
export const causeSourceId = (name: string): string => `eaglei.${name}`;

/**
 * The law of the grid cut of one storm case, and its source. The source is the outages of EAGLE-I in the storm events of the case.
 * Its regions are the states with `MIN_EVENTS` events of the case or more, so the law has a curve for each region of its source.
 */
export interface CauseLaw {
  readonly id: string;
  readonly source: HazardSource;
  readonly law: DurationLaw;
}

/** The laws of the grid cut of the storm cases, and the sources of the causes. */
export interface CauseLawSet {
  /** The law of each case with one state of `MIN_EVENTS` events or more, by the code of the case. */
  readonly laws: Readonly<Record<string, CauseLaw>>;
  readonly storms: HazardSource;
  readonly zones: HazardSource;
}

/** The source and the laws of the grid cut from one fit, and the states with too few events. */
export interface EagleLaw {
  readonly source: HazardSource;
  readonly law: DurationLaw;
  /** The codes of the states with fewer than `MIN_EVENTS` events. */
  readonly dropped: readonly string[];
  readonly causes: CauseLawSet;
}

const hours = (seconds: number): string => countOf(seconds / 3600, "hour");

/**
 * This function gives the band of each kept region, or `undefined` when a region has no band.
 * A record of a fit before the bands has no band, so its laws have no `bands`.
 */
function bandsOf(regions: Readonly<Record<string, Partial<RegionCurve>>>, kept: readonly string[]): DurationLaw["bands"] {
  const bands: Record<string, DurationBand> = {};
  for (const code of kept) {
    const band = regions[code]?.band;
    if (band === undefined) return undefined;
    bands[code] = band;
  }
  return bands;
}

/**
 * This function gives the sums of each kept region, or `undefined` when a region has no sums.
 * A record of a fit before the sums has no sums, so its laws have no `sums`.
 */
function sumsOf(regions: Readonly<Record<string, Partial<RegionCurve>>>, kept: readonly string[]): DurationLaw["sums"] {
  const sums: Record<string, DurationSums> = {};
  for (const code of kept) {
    const read = regions[code]?.sums;
    if (read === undefined) return undefined;
    sums[code] = read;
  }
  return sums;
}

/**
 * This function gives the Greenwood sums of a curve from its band, or `undefined` when the band does not have the form of `bandOf`.
 *
 * - `bandOf` reads `survivalBand` of rigor-statistics: `low = S^exp(w)` and `high = S^exp(-w)`, with `w = z * sqrt(V) / |log(S)|`.
 * - Thus `log(low) / log(high) = exp(2 * w)`, and `V = (w * |log(S)| / z)^2`. The band has no clamp, so this is the exact inverse.
 * - A point with the chance 1 has the sum 0. A point with the chance 0 has no error, so it gets the sum of the point before it.
 * - The band must have the days of the curve. A point with a chance from 0 to 1 must have `0 < low <= S <= high < 1`.
 *
 * @param curve - The curve of a region
 * @param band - The band of the curve (`bandOf`)
 * @param z - The normal quantile of the band. The default `Z95` is the default of `bandOf`
 */
export function bandSums(curve: Survival, band: DurationBand, z: number = Z95): DurationSums | undefined {
  if (band.low.length !== curve.length || band.high.length !== curve.length) return undefined;
  const sums: number[] = [];
  for (const [index, [day, chance]] of curve.entries()) {
    const [lowDay, low] = band.low[index] ?? [Number.NaN, Number.NaN];
    const [highDay, high] = band.high[index] ?? [Number.NaN, Number.NaN];
    if (lowDay !== day || highDay !== day) return undefined;
    if (chance === 1 || chance === 0) {
      if (low !== chance || high !== chance) return undefined;
      sums.push(chance === 1 ? 0 : (sums[index - 1] ?? 0));
      continue;
    }
    if (!(low > 0 && low <= chance && chance <= high && high < 1)) return undefined;
    const width = Math.log(Math.log(low) / Math.log(high)) / 2;
    const sum = ((width * Math.abs(Math.log(chance))) / z) ** 2;
    if (!Number.isFinite(sum)) return undefined;
    sums.push(sum);
  }
  return sums;
}

/** This function gives the sums of each region of a law from its bands. A law with no bands, or a band of the wrong form, gives `undefined`. */
function lawBandSums(law: DurationLaw): DurationLaw["sums"] {
  if (law.bands === undefined) return undefined;
  const sums: Record<string, DurationSums> = {};
  for (const [code, curve] of Object.entries(law.curves)) {
    const band = law.bands[code];
    const read = band === undefined ? undefined : bandSums(curve, band);
    if (read === undefined) return undefined;
    sums[code] = read;
  }
  return sums;
}

/**
 * This function gives the laws of a result with the sums of each law that has none, from its bands (`bandSums`).
 * It is for a module of a fit before the sums: the bands keep the sums, so no new fit is necessary.
 *
 * @throws {RangeError} When a law with no sums has no bands, or a band that does not have the form of `bandOf`
 */
export function withBandSums(result: EagleLaw): EagleLaw {
  const fill = (name: string, law: DurationLaw): DurationLaw => {
    if (law.sums !== undefined) return law;
    const sums = lawBandSums(law);
    if (sums === undefined) throw new RangeError(`withBandSums: the law ${name} has no bands, or a band that does not have the form of bandOf.`);
    return { ...law, sums };
  };
  const laws = Object.fromEntries(Object.entries(result.causes.laws).map(([name, cause]) => [name, { ...cause, law: fill(name, cause.law) }]));
  return { ...result, law: fill(result.law.source, result.law), causes: { ...result.causes, laws } };
}

/**
 * This function gives the result of `eagleLaw` from the values of the module `src/eaglei-law.ts`.
 * The module does not keep the dropped states, so `dropped` is empty. `lawModule` does not write them.
 *
 * @throws {RangeError} When the module has no source for the law of a storm case
 */
export function moduleLaw(module: typeof LawModule): EagleLaw {
  const laws = Object.fromEntries(
    Object.entries(module.EAGLEI_CAUSE_LAWS).map(([name, law]): [string, CauseLaw] => {
      const source = module.EAGLEI_CAUSE_SOURCES[law.source];
      if (source === undefined) throw new RangeError(`moduleLaw: the module has no source ${law.source}.`);
      return [name, { id: law.source, source, law }];
    }),
  );
  return { source: module.EAGLEI_SOURCE, law: module.EAGLEI_GRID_LAW, dropped: [], causes: { laws, storms: module.STORM_EVENTS_SOURCE, zones: module.ZONE_COUNTY_SOURCE } };
}

/** This function gives the law of each storm case with one state of `MIN_EVENTS` events or more, and the sources of the causes. */
function causeLaws(causes: CauseLaws, eaglei: HazardSource, scheme: string): CauseLawSet {
  const { before, after } = causes.options;
  const { checked } = eaglei;
  const method = `product limit with right censoring, over the outages that start in a county from ${hours(before)} before to ${hours(after)} after a storm event of the case`;
  const laws = Object.entries(causes.cases).flatMap(([name, entry]): [string, CauseLaw][] => {
    const kept = Object.keys(entry.regions)
      .sort()
      .filter((code) => (entry.regions[code]?.count ?? 0) >= MIN_EVENTS);
    if (kept.length === 0) return [];
    const id = causeSourceId(name);
    const count = kept.reduce((sum, code) => sum + (entry.regions[code]?.count ?? 0), 0);
    const curves = Object.fromEntries(kept.map((code) => [code, entry.regions[code]?.curve ?? []]));
    const bands = bandsOf(entry.regions, kept);
    const sums = sumsOf(entry.regions, kept);
    const source: HazardSource = { ...eaglei, id, title: `${eaglei.title}, in the storm events of the case ${name}`, regions: { scheme, codes: kept } };
    return [[name, { id, source, law: { read: true, source: id, fit: { family: "kaplan-meier", method, count }, scheme, curves, ...(bands === undefined ? {} : { bands }), ...(sums === undefined ? {} : { sums }) } }]];
  });
  const updated = causes.storms.files
    .flatMap((file) => {
      const date = /_c(\d{4})(\d{2})(\d{2})\.csv\.gz$/u.exec(file.name);
      return date === null ? [] : [`${String(date[1])}-${String(date[2])}-${String(date[3])}`];
    })
    .sort()
    .at(-1);
  return {
    laws: Object.fromEntries(laws),
    storms: {
      id: STORM_EVENTS_SOURCE_ID,
      title: "NOAA Storm Events Database",
      url: "https://www.ncei.noaa.gov/stormevents/",
      by: "NOAA National Centers for Environmental Information",
      license: FEDERAL,
      terms: STORMS_TERMS,
      updated,
      checked,
    },
    zones: {
      id: ZONE_COUNTY_SOURCE_ID,
      title: `The zone-county file of the NWS (${causes.storms.zones})`,
      url: ZONE_FILE,
      by: "National Weather Service",
      license: FEDERAL,
      terms: ZONES_TERMS,
      checked,
    },
  };
}

/**
 * This function gives the source and the law of the grid cut from the record of a fit.
 *
 * @param laws - The record of `fitEagle`, for example the artifact `eaglei-laws`
 * @returns The source, the law, and the codes of the states with too few events
 * @throws {RangeError} When the record has another schema, another license or no DOI, or when no state has enough events
 */
export function eagleLaw(laws: EagleLaws): EagleLaw {
  if (laws.schema !== LAWS_SCHEMA) throw new RangeError(`eagleLaw: the schema "${String(laws.schema)}" is not "${LAWS_SCHEMA}".`);
  if (laws.source.license !== EAGLEI_LICENSE.name) throw new RangeError(`eagleLaw: the license "${laws.source.license}" is not "${EAGLEI_LICENSE.name}".`);
  if (!/^10\.\d+\/\S+$/u.test(laws.source.doi)) throw new RangeError(`eagleLaw: the record has no DOI of the dataset.`);
  const codes = Object.keys(laws.regions).sort();
  const kept = codes.filter((code) => (laws.regions[code]?.count ?? 0) >= MIN_EVENTS);
  if (kept.length === 0) throw new RangeError(`eagleLaw: no state has ${String(MIN_EVENTS)} events or more.`);
  if (laws.causes === undefined) throw new RangeError("eagleLaw: the record has no causes. The fit job gives them with the storm events.");
  const source: HazardSource = {
    id: EAGLEI_SOURCE_ID,
    title: `EAGLE-I outage records of the counties of the United States (version ${String(laws.source.version)})`,
    url: `https://doi.org/${laws.source.doi}`,
    by: "Oak Ridge National Laboratory",
    license: EAGLEI_LICENSE.id,
    terms: EAGLEI_LICENSE.url,
    updated: laws.source.modified.slice(0, 10),
    checked: laws.read.slice(0, 10),
    regions: { scheme: laws.scheme, codes: kept },
  };
  const curves = Object.fromEntries(kept.map((code) => [code, laws.regions[code]?.curve ?? []]));
  const count = kept.reduce((sum, code) => sum + (laws.regions[code]?.count ?? 0), 0);
  const bands = bandsOf(laws.regions, kept);
  const sums = sumsOf(laws.regions, kept);
  const law: DurationLaw = {
    read: true,
    source: EAGLEI_SOURCE_ID,
    fit: { family: "kaplan-meier", method: "product limit with right censoring", count },
    scheme: laws.scheme,
    curves,
    ...(bands === undefined ? {} : { bands }),
    ...(sums === undefined ? {} : { sums }),
  };
  return { source, law, dropped: codes.filter((code) => !kept.includes(code)), causes: causeLaws(laws.causes, source, laws.scheme) };
}

/** This function gives the lines of the curves of a law, in the order of the codes as text. */
function curveLines(curves: DurationLaw["curves"], codes: readonly string[], indent: string): string[] {
  return codes.map((code) => `${indent}${JSON.stringify(code)}: ${JSON.stringify(curves[code] ?? [])},`);
}

/** This function gives the lines of the bands of a law, in the order of the codes as text. A law with no bands gives no line. */
function bandLines(bands: DurationLaw["bands"], codes: readonly string[], indent: string): string[] {
  if (bands === undefined) return [];
  const inner = indent.slice(2);
  return [`${inner}bands: {`, ...codes.map((code) => `${indent}${JSON.stringify(code)}: ${JSON.stringify(bands[code] ?? { low: [], high: [] })},`), `${inner}},`];
}

/** This function gives the lines of the sums of a law, in the order of the codes as text. A law with no sums gives no line. */
function sumLines(sums: DurationLaw["sums"], codes: readonly string[], indent: string): string[] {
  if (sums === undefined) return [];
  const inner = indent.slice(2);
  return [`${inner}sums: {`, ...codes.map((code) => `${indent}${JSON.stringify(code)}: ${JSON.stringify(sums[code] ?? [])},`), `${inner}},`];
}

/** The options of `lawModule`. */
export interface ModuleOptions {
  /** `true` when the sums come from the bands (`withBandSums`). Then the header of the module tells it. */
  readonly sumsFromBands?: boolean | undefined;
}

/** This function gives the JSON of a source, with its codes of regions on one line. */
const sourceText = (source: HazardSource, indent: number): string =>
  JSON.stringify(source, null, 2)
    .replace(/"codes": \[[^\]]*\]/u, () => `"codes": ${JSON.stringify(source.regions?.codes ?? [])}`)
    .replaceAll("\n", () => `\n${" ".repeat(indent)}`);

/** This function gives the text of the module `src/eaglei-law.ts` for a source and a law. */
export function lawModule({ source, law, causes }: EagleLaw, options: ModuleOptions = {}): string {
  // The order of the codes of the source: an object puts the keys that look like integers ("10") before the others ("01").
  const codes = source.regions?.codes ?? Object.keys(law.curves).sort();
  const curves = curveLines(law.curves, codes, "    ");
  const cases = Object.entries(causes.laws);
  const caseLines = cases.flatMap(([name, { law: one }]) => [
    `  ${JSON.stringify(name)}: {`,
    "    read: true,",
    `    source: ${JSON.stringify(one.source)},`,
    `    fit: ${JSON.stringify(one.fit)},`,
    `    scheme: ${JSON.stringify(one.scheme)},`,
    "    curves: {",
    ...curveLines(one.curves, Object.keys(one.curves).sort(), "      "),
    "    },",
    ...bandLines(one.bands, Object.keys(one.curves).sort(), "      "),
    ...sumLines(one.sums, Object.keys(one.curves).sort(), "      "),
    "  },",
  ]);
  const sourceLines = cases.map(([, one]) => `  ${JSON.stringify(one.id)}: ${sourceText(one.source, 2)},`);
  return [
    "// This module is made by `scripts/eaglei-law.ts` from the artifact `eaglei-laws` of the workflow `hazards-fit`. Do not change it by hand.",
    "// The curves are a derived work of the EAGLE-I dataset (CC BY 4.0). They read no outage under 15 minutes.",
    ...(options.sumsFromBands === true ? ["// The fit had no Greenwood sums, so the sums come from the bands (`bandSums` of the script)."] : []),
    'import type { DurationLaw, HazardSource } from "./hazard.ts";',
    "",
    "/** The source of the law of the grid cut: the county outage records of EAGLE-I. */",
    `export const EAGLEI_SOURCE: HazardSource = ${sourceText(source, 0)};`,
    "",
    "/** The law of the duration of a stop of the grid, for all causes: one survival curve in days for each state. */",
    "export const EAGLEI_GRID_LAW: DurationLaw = {",
    "  read: true,",
    `  source: ${JSON.stringify(law.source)},`,
    `  fit: ${JSON.stringify(law.fit)},`,
    `  scheme: ${JSON.stringify(law.scheme)},`,
    "  curves: {",
    ...curves,
    "  },",
    ...bandLines(law.bands, codes, "    "),
    ...sumLines(law.sums, codes, "    "),
    "};",
    "",
    "/** The source of the causes of the storm cases: the storm events of NOAA. */",
    `export const STORM_EVENTS_SOURCE: HazardSource = ${JSON.stringify(causes.storms, null, 2)};`,
    "",
    "/** The source of the counties of each forecast zone of the storm events. */",
    `export const ZONE_COUNTY_SOURCE: HazardSource = ${JSON.stringify(causes.zones, null, 2)};`,
    "",
    "/** The source of the law of each storm case, by its id: the outages of EAGLE-I in the storm events of the case. */",
    "export const EAGLEI_CAUSE_SOURCES: Readonly<Record<string, HazardSource>> = {",
    ...sourceLines,
    "};",
    "",
    "/** The law of the duration of a stop of the grid in each storm case, by the code of the case. It is from the outages in the storm events of the case. */",
    "export const EAGLEI_CAUSE_LAWS: Readonly<Record<string, DurationLaw>> = {",
    ...caseLines,
    "};",
    "",
  ].join("\n");
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: "string", default: "src/eaglei-law.ts" }, "sums-from-bands": { type: "boolean", default: false } } });
  const file = positionals[0];
  if (values["sums-from-bands"]) {
    // The module of a fit before the sums: its bands give the sums, with no new fit.
    const result = withBandSums(moduleLaw(await import("../src/eaglei-law.ts")));
    writeFileSync(values.out, lawModule(result, { sumsFromBands: true }));
    console.log(`${values.out}: the sums of ${String(Object.keys(result.law.sums ?? {}).length)} states and ${String(Object.keys(result.causes.laws).length)} storm cases, from the bands.`);
    process.exit(0);
  }
  if (file === undefined) throw new Error("Usage: node scripts/eaglei-law.ts <eaglei-laws.json> [--out src/eaglei-law.ts], or node scripts/eaglei-law.ts --sums-from-bands [--out src/eaglei-law.ts]");
  const result = eagleLaw(JSON.parse(readFileSync(file, "utf8")) as EagleLaws);
  writeFileSync(values.out, lawModule(result));
  console.log(`${values.out}: ${String(result.source.regions?.codes.length ?? 0)} states, ${String(result.law.fit.count)} events, dropped ${result.dropped.join(" ") || "none"}.`);
  for (const [name, { law }] of Object.entries(result.causes.laws)) console.log(`${name}: ${String(Object.keys(law.curves).length)} states, ${String(law.fit.count)} events.`);
}
