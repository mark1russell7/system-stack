// The land areas come from one query of the Census Bureau TIGERweb service, layer 0 (States) of State_County, read 2026-12-02:
// https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/State_County/MapServer/0/query?where=1%3D1&outFields=STATE,STUSAB,AREALAND,AREAWATER&returnGeometry=false&f=json
// The field AREALAND is in square metres. This module gives it in square kilometres, rounded to 0.01.
// TIGER/Line data is a work of the United States government, so it is in the public domain.
import type { HazardPrior } from "./priors.ts";

/** The area of each region of one scheme of regions, in square kilometres. Since 0.7.23. */
export interface RegionAreas {
  /** The scheme of the region codes, for example `us-state-fips`. */
  readonly scheme: string;
  /** The URL of the source. */
  readonly source: string;
  /** The license of the source, in plain words. */
  readonly license: string;
  /** The date of the read of the source, as an ISO date. */
  readonly asOf: string;
  /** The method of the areas, in plain words. */
  readonly method: string;
  /** The area of each region in square kilometres, by the code of the region. */
  readonly km2: Readonly<Record<string, number>>;
}

/** The URL of the TIGERweb layer of the states. */
const TIGERWEB_STATES = "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/State_County/MapServer/0";

/** The land area of each state, of the District of Columbia and of the five territories with a FIPS code. Since 0.7.23. */
export const US_STATE_LAND_AREAS: RegionAreas = {
  scheme: "us-state-fips",
  source: TIGERWEB_STATES,
  license: "Public domain (a work of the United States government)",
  asOf: "2026-12-02",
  method: "The field AREALAND of the current TIGERweb layer of the states: the land area, with no inland or coastal water.",
  km2: {"10":5046.81,"11":158.32,"12":138974.02,"13":149487.97,"15":16634.44,"16":214050.83,"17":143779.39,"18":92786.79,"19":144660.48,"20":211754.29,"21":102267.83,"22":111943.09,"23":79888.54,"24":25151.39,"25":20204.5,"26":146625.95,"27":206245.47,"28":121534.78,"29":178052.69,"30":376973.52,"31":198950.73,"32":284537.08,"33":23190.73,"34":19049.45,"35":314199.6,"36":122049.23,"37":125936.74,"38":178694.39,"39":105824.56,"40":177664.38,"41":248630.76,"42":115882.23,"44":2677.77,"45":77865.99,"46":196345.15,"47":106771.88,"48":676658.96,"49":213921.72,"50":23872.62,"51":102256.27,"53":172121.72,"54":62266.83,"55":140295.17,"56":251458.18,"60":197.76,"66":543.56,"69":472.29,"72":8868.52,"78":348.02,"01":131187.05,"02":1479942.81,"04":294366.47,"05":134658.81,"06":403676.53,"08":268419.34,"09":12542.14},
};

/** The land area of the nation: the sum of the 50 states and the District of Columbia, with no territory. Since 0.7.23. */
export const US_NATION_LAND_AREAS: RegionAreas = {
  scheme: "us-nation",
  source: TIGERWEB_STATES,
  license: "Public domain (a work of the United States government)",
  asOf: "2026-12-02",
  method: "The sum of the field AREALAND of the 50 states and the District of Columbia. The five territories are not in the sum.",
  km2: { US: 9152136.38 },
};

/** The areas of the schemes of the prior tables of this package. Since 0.7.23. */
export const REGION_AREAS: readonly RegionAreas[] = [US_STATE_LAND_AREAS, US_NATION_LAND_AREAS];

/**
 * This function gives the footprint of one event of each case at the place, in square kilometres, from the priors.
 * The footprint of a case is the reach of its prior times the area of the region of the prior.
 * `riskNow` of stack-endurance takes it as the option `footprints`.
 *
 * - The reach of a prior is a share of the region. For the outage tables it is a share of the customers of the region.
 *   Thus the footprint assumes that the customers spread evenly over the land of the region.
 * - A prior whose region has no area is not in the result. Thus its live chances have no share.
 * - The function is pure.
 *
 * @param priors - The priors of `hazardPriors`
 * @param areas - The areas of the schemes, `REGION_AREAS` by default
 */
export function hazardFootprints(priors: readonly HazardPrior[], areas: readonly RegionAreas[] = REGION_AREAS): Record<string, number> {
  const out: Record<string, number> = {};
  for (const prior of priors) {
    const at = prior.region.indexOf(":");
    const scheme = prior.region.slice(0, at);
    const code = prior.region.slice(at + 1);
    const area = areas.find((item) => item.scheme === scheme)?.km2[code];
    if (at > 0 && area !== undefined) out[prior.case] = prior.reach * area;
  }
  return out;
}
