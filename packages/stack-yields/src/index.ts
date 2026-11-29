// @mark1russell7/stack-yields: the yields of converters as reference data, each value with its source or a no read.
// The first table is the crops: the harvest of each area, the usual dates of planting and harvest, and the seed.
export {
  DATE_HANDBOOKS,
  YIELD_CROPS,
  YIELD_FACTS,
  YIELD_FORMAT,
  YIELD_SOURCES,
  type CitedRate,
  type CropYield,
  type DateHandbook,
  type DatedRow,
  type NoRead,
  type YieldCatalog,
} from "./catalog.ts";
export { USUAL_DATES } from "./dates.ts";
export {
  FOOD_ENERGY_NEED,
  HARVEST_UNIT,
  YIELD_CATALOG,
  YIELD_CODES,
  bedOf,
  checkYields,
  cropOf,
  datesOf,
  harvestPerArea,
  seasonOf,
  type Bed,
  type BedConverter,
  type BedInput,
  type BedSeason,
  type HarvestUse,
  type YieldFinding,
} from "./garden.ts";
export { STATE_NAMES, parseUsualDates, parseVegetableDates, type MonthDay, type UsualRow, type UsualWindow } from "./usual.ts";
