import { checkEndurance, ENDURANCE_SCHEMA, enduranceOf, type CaseCuts, type EnduranceLayer } from "@mark1russell7/stack-endurance";
import { describe, expect, it } from "vitest";
import {
  bedOf,
  checkYields,
  cropOf,
  datesOf,
  harvestPerArea,
  homeYieldOf,
  parseUsualDates,
  parseVegetableDates,
  seasonOf,
  USUAL_DATES,
  YIELD_CATALOG,
  YIELD_CROPS,
  type HomeRows,
  type HomeYield,
  type NoRead,
  type UsualRow,
  type YieldCatalog,
} from "./index.ts";

// The handbook texts of these tests are made up, in the form of the sources. Each place and each value is an example.
const FIELD = [
  "Usual Planting and Harvesting Dates by Crop - Testland",
  "",
  "                        :Harvested:      Usual planting dates      :      Usual harvesting dates",
  "         Crop           :  acres  :--------------------------------:--------------------------------",
  "Potatoes, fall .........:    319     Apr 6   Apr 28 - May 19  Jun 9    Aug 15  Sept 22 - Oct 13 Oct 27",
  "Sweet potatoes .........:   (NA)     May 1   May 10 - Jun 1   Jun 20   Sep 1   Sep 15 - Oct 20  Nov 1",
  "Beans, dry edible ......:     1/     May 15  (NA)             Jun 10   Aug 25  Sep 1 - Sep 20   Oct 5",
  "Usual Planting and Harvesting Dates",
  "Idaho ..................:    999     Jan 1   Jan 2 - Jan 3    Jan 4    Feb 1   Feb 2 - Feb 3    Feb 4",
].join("\n");

const VEGETABLES = [
  "                              Cabbage for Fresh Market (continued)",
  "------------------------------------------------------------------------",
  "  State and   : Usual Planting Dates : Usual Harvesting Dates",
  "    Season    :  Begins     Ends     :  Begins   Most Active    Ends",
  "Summer        :",
  "  NC          :  Mar 20    Apr 15    :  Jun 10   Jul 15 - Oct 15  Oct 31",
  "Winter        :",
  "  TX 1/       :  Sep 1     Sep 30    :  Oct 1    Oct 15 - Mar 15  Apr 15",
  "                              Cabbage Acreage",
  "------------------------------------------------------------------------",
  "  NC          :  1,200     1,300",
].join("\n");

describe("parseUsualDates", () => {
  it("reads each row of a state table, with (NA), a footnote mark and the spelling Sept", () => {
    const rows = parseUsualDates(FIELD);
    expect(rows).toEqual([
      {
        state: "Testland",
        crop: "Potatoes, fall",
        acres: 319,
        planting: { begin: "04-06", active: { from: "04-28", to: "05-19" }, end: "06-09" },
        harvest: { begin: "08-15", active: { from: "09-22", to: "10-13" }, end: "10-27" },
      },
      {
        state: "Testland",
        crop: "Sweet potatoes",
        planting: { begin: "05-01", active: { from: "05-10", to: "06-01" }, end: "06-20" },
        harvest: { begin: "09-01", active: { from: "09-15", to: "10-20" }, end: "11-01" },
      },
      {
        state: "Testland",
        crop: "Beans, dry edible",
        planting: { begin: "05-15", end: "06-10" },
        harvest: { begin: "08-25", active: { from: "09-01", to: "09-20" }, end: "10-05" },
      },
    ]);
    // A title with no state starts a table with no state, so the parser does not give its rows.
    expect(rows.some((row) => row.acres === 999)).toBe(false);
    expect(parseUsualDates(FIELD, ["Sweet potatoes"]).map((row) => row.crop)).toEqual(["Sweet potatoes"]);
  });
});

describe("parseVegetableDates", () => {
  it("reads the rows of a date table with the season and the state name, and not the rows of other tables", () => {
    expect(parseVegetableDates(VEGETABLES)).toEqual([
      {
        state: "North Carolina",
        crop: "Cabbage for Fresh Market",
        season: "Summer",
        planting: { begin: "03-20", end: "04-15" },
        harvest: { begin: "06-10", active: { from: "07-15", to: "10-15" }, end: "10-31" },
      },
      {
        state: "Texas",
        crop: "Cabbage for Fresh Market",
        season: "Winter",
        planting: { begin: "09-01", end: "09-30" },
        harvest: { begin: "10-01", active: { from: "10-15", to: "03-15" }, end: "04-15" },
      },
    ]);
    expect(parseVegetableDates(VEGETABLES, ["Carrots for Fresh Market"])).toEqual([]);
  });

  it("refuses a postal code that is not a state", () => {
    expect(() => parseVegetableDates(VEGETABLES.replace("  NC  ", "  ZZ  "))).toThrow(RangeError);
  });
});

describe("seasonOf", () => {
  const row = (planting: UsualRow["planting"], harvest: UsualRow["harvest"]): UsualRow => ({ state: "Testland", crop: "Test crop", planting, harvest });

  it("sows in the most active span, and waits from its middle to the middle of the harvest span", () => {
    const [fall] = parseUsualDates(FIELD);
    // The middle of 04-28 to 05-19 is day 127.5. The middle of 09-22 to 10-13 is day 274.5.
    expect(seasonOf(fall!, 12)).toEqual({ from: "04-28", to: "05-19", delayDays: 147, runs: 12 });
  });

  it("uses begin to end when the row gives no active span, and reads a span across the end of the year", () => {
    const [, texas] = parseVegetableDates(VEGETABLES);
    // Sow 09-01 to 09-30: middle day 257.5. Harvest 10-15 to 03-15: middle day 287 + 75.5 = 362.5.
    expect(seasonOf(texas!, 1)).toEqual({ from: "09-01", to: "09-30", delayDays: 105, runs: 1 });
    // A sow span across the end of the year: 12-01 to 01-31 has its middle on day 364.5, and 04-01 to 04-30 on day 104.5.
    expect(seasonOf(row({ begin: "12-01", end: "01-31" }, { begin: "04-01", end: "04-30" }), 1).delayDays).toBe(105);
  });

  it("refuses a row with no span and a count of runs less than 0", () => {
    expect(() => seasonOf(row({ begin: "04-01" }, { begin: "08-01", end: "08-30" }), 1)).toThrow(RangeError);
    expect(() => seasonOf(row({ begin: "04-01", end: "04-30" }, { begin: "08-01", end: "08-30" }), -1)).toThrow(RangeError);
    expect(() => seasonOf(row({ begin: "13-01", end: "04-30" }, { begin: "08-01", end: "08-30" }), 1)).toThrow(RangeError);
  });
});

describe("the reference catalog", () => {
  it("passes its gate, and each crop has rows of its usual dates", () => {
    expect(checkYields(YIELD_CATALOG)).toEqual([]);
    for (const crop of YIELD_CROPS) expect(datesOf(crop.id).length).toBeGreaterThan(0);
    expect(USUAL_DATES.length).toBe(72);
  });

  it("gives the cited harvests in kg/m^2", () => {
    // 454 cwt/acre = 454 x 45.359237 kg / 4046.8564224 m^2.
    expect(harvestPerArea(cropOf("potato"))).toBeCloseTo(5.0887, 4);
    // 1,957 lb/acre = 1957 x 0.45359237 kg / 4046.8564224 m^2.
    expect(harvestPerArea(cropOf("pinto-bean"))).toBeCloseTo(0.21935, 5);
  });

  it("gives the usual dates of a crop in a state, from its handbook", () => {
    const [idaho] = datesOf("potato", "Idaho").filter((row) => row.crop === "Potatoes, fall");
    expect(idaho?.planting.active).toEqual({ from: "04-28", to: "05-19" });
    expect(datesOf("cabbage", "Texas").map((row) => row.season)).toEqual(["Spring", "Fall", "Winter"]);
    expect(() => cropOf("no-such-crop")).toThrow(RangeError);
  });
});

describe("checkYields", () => {
  const potato = cropOf("potato");
  const withCrop = (change: Partial<typeof potato>): YieldCatalog => ({ ...YIELD_CATALOG, crops: [...YIELD_CATALOG.crops.filter((crop) => crop.id !== "potato"), { ...potato, ...change }] });
  const codes = (catalog: YieldCatalog): string[] => checkYields(catalog).map((each) => each.code);

  it("refuses a rate that its fact does not give, or that names no fact", () => {
    expect(codes(withCrop({ harvest: { ...potato.harvest, amount: 450 } }))).toEqual(["yields-fact"]);
    expect(codes(withCrop({ harvest: { ...potato.harvest, fact: "no.such-fact" } }))).toEqual(["yields-fact"]);
  });

  it("refuses a harvest that is not a mass for each area", () => {
    expect(codes(withCrop({ harvest: { ...potato.harvest, per: { amount: 1, unit: "L" } } }))).toEqual(["yields-rate"]);
  });

  it("refuses a resource that is not a food in kg with a food energy", () => {
    expect(codes(withCrop({ resource: "food.no-such" }))).toEqual(["yields-resource"]);
    expect(codes(withCrop({ resource: "water.stored" }))).toEqual(["yields-resource"]);
  });

  it("refuses a crop with no rows, a bad source of dates and a duplicate id", () => {
    expect(codes(withCrop({ dates: { source: "nass-uph-2010", crops: ["No such crop"] } }))).toEqual(["yields-dates"]);
    expect(codes({ ...YIELD_CATALOG, crops: [...YIELD_CATALOG.crops, potato] })).toEqual(["yields-duplicate"]);
    expect(codes({ ...YIELD_CATALOG, format: "yield-catalog/0" as never })).toEqual(["yields-format"]);
  });

  it("gives the findings of the guidebook gate over the sources and the facts", () => {
    const sources = YIELD_CATALOG.sources.map((source) => (source.id === "nass-pots-2024" ? { ...source, license: "no-such-license" as never } : source));
    expect(checkYields({ ...YIELD_CATALOG, sources }).length).toBeGreaterThan(0);
  });

  it("keeps the evidence of the grant of reuse with credit (M2-grow-home-license)", () => {
    const vce = YIELD_CATALOG.sources.find((source) => source.id === "vce-426-331");
    expect(vce?.license).toBe("reuse-with-credit");
    expect(vce?.note).toContain("reprint");
    const bare = YIELD_CATALOG.sources.map((source) => (source.id === "vce-426-331" ? { ...source, note: "" } : source));
    expect(checkYields({ ...YIELD_CATALOG, sources: bare }).map((each) => `${each.code} ${each.id}`)).toEqual(["missing-field vce-426-331"]);
  });
});

describe("the yields of a home garden (M2-grow-home)", () => {
  const potato = cropOf("potato");
  const rows = potato.home as HomeRows;
  const withHome = (home: unknown): YieldCatalog => ({
    ...YIELD_CATALOG,
    crops: [...YIELD_CATALOG.crops.filter((crop) => crop.id !== "potato"), { ...potato, home: home as HomeRows }],
  });
  const codes = (catalog: YieldCatalog): string[] => checkYields(catalog).map((each) => each.code);
  const read = (id: string): HomeYield => homeYieldOf(cropOf(id)) as HomeYield;

  it("gives the harvest and the seed of each m^2 from the rows of the guide", () => {
    // A 10-ft row is 3.048 m long. The rows of potatoes are 24 to 42 in apart, so a row is 1.858 to 3.252 m^2.
    const potatoes = read("potato");
    expect(potatoes.harvest.unit).toBe("kg/m^2");
    expect(potatoes.harvest.low).toBeCloseTo(1.39498, 4);
    expect(potatoes.harvest.high).toBeCloseTo(4.88243, 4);
    expect(potatoes.seed).toMatchObject({ unit: "kg/m^2" });
    expect((potatoes.seed as HomeYield["harvest"]).low).toBeCloseTo(0.139498, 5);
    expect((potatoes.seed as HomeYield["harvest"]).high).toBeCloseTo(0.244121, 5);
    // Slips and transplants are a count of plants.
    const slips = read("sweet-potato").seed as HomeYield["harvest"];
    expect(slips.unit).toBe("plant/m^2");
    expect(slips.low).toBeCloseTo(4.03647, 4);
    expect(slips.high).toBeCloseTo(6.45835, 4);
    expect(read("cabbage").harvest.high).toBeCloseTo(8.13738, 4);
    // 1/20 oz of carrot seed in a 10-ft row.
    expect((read("carrot").seed as HomeYield["harvest"]).high).toBeCloseTo(0.00305152, 7);
    // The high end of potatoes in a home garden is below the field mean of the United States.
    expect(potatoes.harvest.high).toBeLessThan(harvestPerArea(potato));
  });

  it("gives a no read for dry beans and for a crop with no home rows", () => {
    expect(homeYieldOf(cropOf("pinto-bean"))).toMatchObject({ read: false });
    expect((homeYieldOf(cropOf("pinto-bean")) as NoRead).why).toContain("no dry beans");
    expect(homeYieldOf({ ...potato, home: undefined })).toMatchObject({ read: false });
  });

  it("gives a bed the low or the high end of a home garden", () => {
    const [idaho] = datesOf("potato", "Idaho").filter((row) => row.crop === "Potatoes, fall");
    const input = { id: "home-bed", crop: "potato", area: { value: 4, unit: "m^2" }, dates: idaho!, seed: { resource: "seed.potato", amount: 0.2 } };
    expect(bedOf({ ...input, harvest: "home-low" }).converter.gives.amount).toBeCloseTo(1.39498, 4);
    expect(bedOf({ ...input, harvest: "home-high" }).converter.gives.amount).toBeCloseTo(4.88243, 4);
    expect(bedOf({ ...input, harvest: "field" }).converter.gives.amount).toBeCloseTo(5.0887, 4);
    expect(() => bedOf({ ...input, crop: "pinto-bean", harvest: "home-low" })).toThrow(RangeError);
    expect(() => bedOf({ ...input, harvest: "home-middle" as never })).toThrow(RangeError);
  });

  it("refuses home rows with a bad range, unit, length, record or reason", () => {
    expect(codes(withHome({ ...rows, harvest: { ...rows.harvest, low: 30 } }))).toContain("yields-home");
    expect(codes(withHome({ ...rows, harvest: { ...rows.harvest, low: 0 } }))).toContain("yields-home");
    expect(codes(withHome({ ...rows, harvest: { ...rows.harvest, unit: "L" } }))).toEqual(["yields-home"]);
    expect(codes(withHome({ ...rows, harvest: { ...rows.harvest, per: { amount: 1, unit: "kg" } } }))).toEqual(["yields-home"]);
    expect(codes(withHome({ ...rows, spacing: { ...rows.spacing, unit: "lb" } }))).toEqual(["yields-home"]);
    expect(codes(withHome({ ...rows, seed: { ...(rows.seed as HomeRows["harvest"]), unit: "slip" } }))).toEqual(["yields-home"]);
    expect(codes(withHome({ ...rows, seed: { read: false, why: " " } }))).toEqual(["yields-home"]);
    expect(codes(withHome({ read: false, why: "" }))).toEqual(["yields-home"]);
    expect(codes(withHome("rows"))).toEqual(["yields-home"]);
    expect(codes(withHome({ ...rows, spacing: 24 }))).toEqual(["yields-home"]);
  });

  it("refuses a value of the home rows that its fact does not give, or that names no fact", () => {
    expect(codes(withHome({ ...rows, spacing: { ...rows.spacing, high: 40 } }))).toEqual(["yields-fact"]);
    expect(codes(withHome({ ...rows, harvest: { ...rows.harvest, fact: "no.such-fact" } }))).toEqual(["yields-fact"]);
    // A seed that is a no read with its reason, and a count of plants, pass.
    expect(codes(withHome({ ...rows, seed: { read: false, why: "The guide gives no seed." } }))).toEqual([]);
    expect(codes(withHome({ ...rows, seed: { ...(rows.seed as HomeRows["harvest"]), unit: "plant" } }))).toEqual([]);
  });
});

describe("bedOf", () => {
  const [idaho] = datesOf("potato", "Idaho").filter((row) => row.crop === "Potatoes, fall");
  const input = { id: "potato-bed", crop: "potato", area: { value: 10, unit: "m^2" }, dates: idaho!, seed: { resource: "seed.potato", amount: 0.25 }, device: "garden" };

  it("gives a converter with a season, and the food energy of the harvest", () => {
    const bed = bedOf(input);
    expect(bed.converter).toMatchObject({ id: "potato-bed", device: "garden", takes: [{ resource: "seed.potato", amount: 0.25 }], season: { from: "04-28", to: "05-19", delayDays: 147, runs: 10 } });
    expect(bed.converter.gives.resource).toBe("food.potato");
    expect(bed.converter.gives.amount).toBeCloseTo(5.0887, 4);
    expect(bed.energy.need).toBe("food.energy");
    expect(bed.energy.amount).toBeCloseTo(770, 9);
    // An area in another unit gives the same runs.
    expect(bedOf({ ...input, area: { value: 1, unit: "ha" } }).converter.season.runs).toBeCloseTo(10_000, 6);
  });

  it("gives the raw use of the harvest from the supply catalog (M2-grow-cook)", () => {
    // People cook potatoes, and eat carrots and cabbage raw. The catalog has no read of the raw use of sweet potatoes.
    expect(bedOf(input).raw).toBe(false);
    expect(bedOf({ ...input, crop: "carrot" }).raw).toBe(true);
    expect(bedOf({ ...input, crop: "cabbage" }).raw).toBe(true);
    expect(bedOf({ ...input, crop: "sweet-potato" }).raw).toBeUndefined();
  });

  it("refuses a seed of 0, an area that is not an area and a crop that the catalog does not have", () => {
    expect(() => bedOf({ ...input, seed: { resource: "seed.potato", amount: 0 } })).toThrow(RangeError);
    expect(() => bedOf({ ...input, area: { value: 10, unit: "kg" } })).toThrow();
    expect(() => bedOf({ ...input, crop: "no-such-crop" })).toThrow(RangeError);
  });

  it("feeds a draw of an endurance layer at each harvest", () => {
    const bed = bedOf(input);
    const layer: EnduranceLayer = {
      schema: ENDURANCE_SCHEMA,
      levels: ["life"],
      resources: [
        { code: "food.ready", unit: "kcal" },
        { code: "food.potato", unit: "kg" },
        { code: "seed.potato", unit: "kg" },
      ],
      stores: [
        { id: "cans", resource: "food.ready", amount: 60_000 },
        { id: "seed", resource: "seed.potato", amount: 10 },
      ],
      draws: [{ need: "food.energy", level: "life", perDay: 2000, supply: "road" }],
      direct: [{ resource: "food.ready", need: "food.energy", amount: 1 }, bed.energy],
      converters: [bed.converter],
      cases: [{ case: "closed", title: "Closed road", cuts: [{ part: "road", title: "Closed road", duration: [[0, 1], [400, 0]], source: "a test input" }] }],
      priors: [{ case: "closed", place: "home", perYear: 1, reach: 1, source: "a test input", asOf: "2026-01-01" }],
    };
    expect(checkEndurance(layer).filter((fault) => fault.level === "error")).toEqual([]);
    const result = enduranceOf(layer, layer.cases?.[0] as CaseCuts, { at: "2026-12-01" });
    // From 2026-12-01, the first sow day is 2027-04-28 (day 148), and its harvest comes 147 days later.
    expect(result.harvests?.[0]).toMatchObject({ converter: "potato-bed", sow: 148, day: 295, runs: 10, resource: "food.potato" });
    expect(result.harvests?.[0]?.amount).toBeCloseTo(50.887, 2);
    expect(result.needs["food.energy"]?.days).toBeCloseTo(30, 6);
  });

  it("gives a year of food energy for one person from a sample bed within the cited yield", () => {
    // One person draws 2000 kcal a day: 730000 kcal in a year. A cited potato bed gives 5.0887 kg x 770 kcal for each m^2.
    const bed = bedOf({ ...input, area: { value: 200, unit: "m^2" } });
    const year = bed.converter.season.runs * bed.converter.gives.amount * bed.energy.amount;
    expect(year).toBeGreaterThan(2000 * 365);
    expect(bedOf({ ...input, area: { value: 150, unit: "m^2" } }).converter.season.runs * bed.converter.gives.amount * bed.energy.amount).toBeLessThan(2000 * 365);
  });
});
