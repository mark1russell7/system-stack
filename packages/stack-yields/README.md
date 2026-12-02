# @mark1russell7/stack-yields

The yields of converters as reference data. A yield tells what a converter gives for what it takes. Each value has a cited fact with its source and license, or a no read with its reason.

It is an add-on of [`@mark1russell7/system-stack`](../system-stack/README.md). It gives the converters with a season of [`@mark1russell7/stack-endurance`](../stack-endurance/README.md): a bed of a crop takes seed, and gives a harvest after a delay. The data names no person and no place of a user. The place of a bed is input data.

Each function is a plain function with no clock, no network and no file.

## The tables

The catalog has one format, `yield-catalog/1`, for each kind of yield. The crops are the first table. A later table has a place in the same catalog, with the same rules. For example:

- The water of a well for each hour of its pump, with the source of the flow.
- The water of a still for each kWh, with the source of its rate.

Each table has its rows, the facts of its values and the sources of its facts.

## The crops

| Crop | Harvest | Resource | Usual dates |
| --- | --- | --- | --- |
| Potatoes | 454 cwt/acre (2024) | `food.potato` | Field crops handbook: fall, summer, spring and all potatoes |
| Sweet potatoes | 166.5 cwt/acre (2024) | `food.sweet-potato` | Field crops handbook |
| Pinto beans, dry | 1,957 lb/acre (2024) | `food.legume-dry` | Field crops handbook: dry edible beans |
| Cabbage | 406.5 cwt/acre (2024) | `food.cabbage` | Vegetables handbook: cabbage for fresh market |
| Carrots | 396.2 cwt/acre (2024) | `food.carrot` | Vegetables handbook: carrots for fresh market |

The harvest of the table is the mean of the fields of the United States.

## A home garden

Since 0.0.2, a crop can have home rows (`home`) from a guide for home gardens. They give the space between rows, and the harvest and the seed for a length of a row. `homeYieldOf(crop)` gives the harvest and the seed for each m^2, as a range.

| Crop | Rows apart | Seed in a 10-ft row | Harvest in a 10-ft row | Harvest for each m^2 | Seed for each m^2 |
| --- | --- | --- | --- | --- | --- |
| Potatoes | 24 to 42 in | 1 lb | 10 to 20 lb | 1.39 to 4.88 kg | 0.139 to 0.244 kg |
| Sweet potatoes | 30 to 48 in | 15 slips | 8 to 12 lb | 0.98 to 2.34 kg | 4.0 to 6.5 plants |
| Cabbage | 18 to 36 in | 10 transplants | 10 to 25 lb | 1.63 to 8.14 kg | 3.6 to 7.2 plants |
| Carrots | 6 to 12 in | 1/20 oz | 7 to 10 lb | 3.42 to 9.76 kg | 1.5 to 3.1 g |
| Pinto beans, dry | No read | No read | No read | No read | No read |

- The area of a row is its length times the space between rows. The low end is the low value over the widest space. The high end is the high value over the narrowest space.
- The source is Table 5 of the Virginia Cooperative Extension publication 426-331 (May 2025). Its terms permit public use, reprint and citation, with a credit to the authors and to Virginia Cooperative Extension.
- The guide gives bush, lima and pole beans for a fresh harvest, and no dry beans. Thus the dry pinto beans have no read of a home garden.
- A seed of slips or transplants is a count, in the unit `plant`.
- `bedOf` takes the input `harvest`: `field` (the default), `home-low` or `home-high`. Two beds, one at each end, give the band of a home garden.

The resource of each harvest is a food in kg of the supply catalog of [`@mark1russell7/market`](https://github.com/mark1russell7/market). Market has the one table of the food energy of each food, from FoodData Central. This package imports it, and does not keep a second copy.

## The rules of the data

1. Each harvest is a cited rate: an amount for each area, with a fact that gives the amount.
2. Each source has its license, its terms, its check date and the sha256 of the text that was read.
3. A value that no source gives is a no read with its reason. It is not a guess.
4. The rows of the usual dates are the output of the parser of each handbook, not values typed by hand.

`checkYields` is the gate of the rules. The sources and the facts go through the gate of [`@mark1russell7/guidebook`](https://github.com/mark1russell7/guidebook). The gate refuses these faults:

- `yields-fact`: a rate that its fact does not give, or a rate that names no fact.
- `yields-rate`: a harvest that is not a mass for each area.
- `yields-resource`: a resource that is not a food in kg with a food energy.
- `yields-dates`: a crop with no row of usual dates, or a row with no span.
- `yields-source`: a row from a source that is not a handbook of the catalog.
- `yields-duplicate`: two crops with one id.
- `yields-format`: a format that is not `yield-catalog/1`.
- `yields-home`: home rows that are not a record, or a no read with no reason. Also a range of 0 or less, a low end above its high end, or a unit that does not convert. A value of the home rows that its fact does not give is `yields-fact`.

## A first look

```ts
import { bedOf, datesOf } from "@mark1russell7/stack-yields";

// The usual dates of the place of the bed. Here a row of the catalog. A local source can give its own row.
const [dates] = datesOf("potato", "Idaho").filter((row) => row.crop === "Potatoes, fall");

const bed = bedOf({
  id: "potato-bed",
  crop: "potato",
  area: { value: 10, unit: "m^2" },
  dates: dates!,
  // The seed of 1 m^2. homeYieldOf(cropOf("potato")) gives 0.139 to 0.244 kg for a home garden.
  seed: { resource: "seed.potato", amount: 0.25 },
  device: "garden",
});

// bed.converter: takes 0.25 kg of seed for each m^2, gives approximately 5.09 kg for each m^2.
// Its season sows from 04-28 to 05-19, and harvests 147 days later. It has 10 runs.
// bed.energy: 1 kg of potatoes gives 770 kcal of the need food.energy.
// bed.raw: false. People cook potatoes.
```

One run of a bed is 1 m^2. The runs of a sowing are the area of the bed in m^2.

The season comes from a row of the usual dates:

- The sow window is the most active span of the planting, when the row gives it. Else it is the span from the begin to the end.
- The delay is the days from the middle of the sow window to the middle of the harvest window, with the same rule.

`bed.energy` is a direct use of the harvest. Use it only when `bed.raw` is true. Since 0.0.4, `bed.raw` comes from `eatenRaw` of the supply catalog of market 0.12.2: true for carrots and cabbage, false for potatoes. It is undefined for sweet potatoes, a no read. Cook a food with a cook converter of [`@mark1russell7/stack-needs`](../stack-needs/README.md): give its resource in the input `foods` of `cookFragment`. The dry pinto beans already have a cook profile in the supply catalog.

## The parsers

| Function | Source |
| --- | --- |
| `parseUsualDates(text, crops?)` | The text file of "Field Crops Usual Planting and Harvesting Dates" (Agricultural Handbook 628, October 2010). One row for each crop of each state table. |
| `parseVegetableDates(text, crops?)` | The text file of "Vegetables: Usual Planting and Harvesting Dates" (Agricultural Handbook 507, May 2007). One row for each state and season of each date table. |

Each date is `MM-DD`. A span with its first day after its last day goes across the end of the year. The parsers read a text that the caller gives. They do not fetch.

## The gaps

These values are no read. Each one has an item on the roadmap.

- **The seed of a field.** No source of the catalog gives it. The home rows give the seed of a home garden.
- **The home rows of dry beans.** The guide for home gardens gives no dry beans.
- **The home rows of one place.** The guide is for Virginia. A guide for another place can give its own rows, with the same rules.
- **The raw use of sweet potatoes.** It is a no read. Since market 0.12.5, the catalog cites the cook water of fresh potatoes and sweet potatoes. The input `foods` of `cookFragment` of stack-needs 0.11.4 then gives the water and the fuel to cook a harvest.
- **The local dates.** The rows of the catalog are the usual dates of a state. The dates of one place come from the land data of a user (LD19-season of prep-land).
- **Seed from a harvest, and a harvest that spoils.** The season of stack-endurance does not read them yet (M2-grow-seed).

## The sources

| Source | License | What it gives |
| --- | --- | --- |
| USDA NASS, Potatoes 2024 Summary | US public domain | The potato yield |
| USDA NASS, Vegetables 2024 Summary | US public domain | The yields of sweet potatoes, cabbage and carrots |
| USDA NASS, Crop Production 2024 Summary | US public domain | The yield of pinto beans |
| USDA NASS, Agricultural Handbook 628 | US public domain | The usual dates of the field crops |
| USDA NASS, Agricultural Handbook 507 | US public domain | The usual dates of the vegetables |
| Virginia Cooperative Extension, publication 426-331 | Reuse with credit (`reuse-with-credit`) | The home rows of potatoes, sweet potatoes, cabbage and carrots |

The terms of each NASS source are the policies of USDA: a work of the US federal government is in the public domain. `YIELD_SOURCES` has the URL and the sha256 of each text.

The terms of Virginia Cooperative Extension permit public use, reprint and citation with a credit. Since 0.0.3, the catalog gives that grant the license `reuse-with-credit` of guidebook 0.11.2. The note of the source quotes the grant, and the field `terms` gives its address.

## The entries

| Entry | What it has |
| --- | --- |
| `@mark1russell7/stack-yields` | The catalog, the gate, `bedOf`, `seasonOf`, `datesOf`, `harvestPerArea`, `homeYieldOf` and the parsers. |
