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

The resource of each harvest is a food in kg of the supply catalog of [`@mark1russell7/market`](https://github.com/mark1russell7/market). Market has the one table of the food energy of each food, from FoodData Central. This package imports it, and does not keep a second copy.

## The rules of the data

1. Each harvest is a cited rate: an amount for each area, with a fact that gives the amount.
2. Each source has its license, its terms, its check date and the sha256 of the text that the parser read.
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
  // The catalog has no read of the seed, so the user gives the seed of 1 m^2.
  seed: { resource: "seed.potato", amount: 0.25 },
  device: "garden",
});

// bed.converter: takes 0.25 kg of seed for each m^2, gives approximately 5.09 kg for each m^2.
// Its season sows from 04-28 to 05-19, and harvests 147 days later. It has 10 runs.
// bed.energy: 1 kg of potatoes gives 770 kcal of the need food.energy.
```

One run of a bed is 1 m^2. The runs of a sowing are the area of the bed in m^2.

The season comes from a row of the usual dates:

- The sow window is the most active span of the planting, when the row gives it. Else it is the span from the begin to the end.
- The delay is the days from the middle of the sow window to the middle of the harvest window, with the same rule.

`bed.energy` is a direct use of the harvest. Use it only for a food that a person eats with no cooking. Cook a food with a cook converter of [`@mark1russell7/stack-needs`](../stack-needs/README.md). The dry pinto beans already have a cook profile in the supply catalog.

## The parsers

| Function | Source |
| --- | --- |
| `parseUsualDates(text, crops?)` | The text file of "Field Crops Usual Planting and Harvesting Dates" (Agricultural Handbook 628, October 2010). One row for each crop of each state table. |
| `parseVegetableDates(text, crops?)` | The text file of "Vegetables: Usual Planting and Harvesting Dates" (Agricultural Handbook 507, May 2007). One row for each state and season of each date table. |

Each date is `MM-DD`. A span with its first day after its last day goes across the end of the year. The parsers read a text that the caller gives. They do not fetch.

## The gaps

These values are no read. Each one has an item on the roadmap.

- **The seed of each area.** No source of the catalog gives it for a home garden. The user gives it as input.
- **The yields of a home garden.** The harvests are the means of the fields of the United States. A home garden gives a different yield. Extension pages with terms that permit reuse can give it later (M2-grow-home).
- **The cooking of fresh crops.** The fuel, the water and the time to cook fresh potatoes are no read. The catalog also does not tell which fresh foods a person eats raw (M2-grow-cook).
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

The terms of each source are the policies of USDA: a work of the US federal government is in the public domain. `YIELD_SOURCES` has the URL and the sha256 of each text.

## The entries

| Entry | What it has |
| --- | --- |
| `@mark1russell7/stack-yields` | The catalog, the gate, `bedOf`, `seasonOf`, `datesOf`, `harvestPerArea` and the parsers. |
