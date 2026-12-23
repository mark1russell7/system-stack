# @mark1russell7/stack-endurance

The stores, the draws and the converters of a system stack. The package tells how many days each draw holds when a case cuts its supply. It also tells the shortfall of each level in one year.

It is the endurance add-on of [`@mark1russell7/system-stack`](../system-stack/README.md). The core knows only parts and needs. This package tells what a part takes each day, and what the stores give when its supply stops.

The package names no topic. One query gives the battery days of a rack and the days of water of a building. The resources, the needs and the levels are data.

Each function is a plain function with no clock, no network and no file. The unit of time is the day.

## The records

| Record | What it tells |
| --- | --- |
| `Resource` | A resource of a store and its unit, for example `water.stored` in `L`. |
| `Store` | An amount of one resource, with an optional due date and an optional part that holds it. |
| `Draw` | A need that a load takes each day, its level, its count of users and the part that supplies it. |
| `DirectUse` | One unit of a resource gives an amount of a need. |
| `Converter` | A run takes some resources and gives an amount of a need or of a resource. Examples are a stove that cooks dry rice with water and fuel, and a generator that charges a battery from fuel. |
| `CaseCuts` | A case: the parts that it cuts, the survival curve of the duration of each cut, and factors on the rates. |
| `Prior` | The events of a case in one year at one place, and the share that reach the place. |

## The rule of endurance

- A draw takes from the stores only when the case stops its supply part.
- The draws take the resources in the order of their level, then of the codes of their needs.
- A draw takes from its direct uses first, then from its converters.
- A take of a resource uses its stock first, then the converters that make it, through each chain. Thus a direct use of the battery can use the fuel of the generator.
- The days of a draw are the largest `T` at which the stores give `T` days of its demand, after each higher draw.
- Each higher draw keeps back its own days times its demand. Thus the takes of all the draws are not more than the stores at any time.
- The take order is a rule, not the best share. The days are the days of this order. A draw with a shared device is different (refer to the limit `perDay` below). `takes` gives the amount of each resource that a draw takes.
- `jointDays` gives the best share for a set of draws. `bestEndurance` gives the best share for all the draws, level by level. Refer to the sections on the joint days and on the best endurance.
- A store gives nothing on its due date and after it. A store or a converter whose part stops gives nothing.
- A converter can have a limit `perDay`, the most runs of one device in a day, and a count `devices` (default 1). Over `T` days, the converters of one device use `devices` times `T` days of the device or less. One run uses `1 / perDay` of a day of the device. A maker and its taker on one device share these days.
- The higher draws use the days of a device first. Each higher draw keeps back its part of each day for all the days of a lower draw. This is the safe side.
- A draw can reach two converters of one device, each with a limit `perDay` more than 0. Then the draw does not use the take order. A linear program with exact rationals gives the best share of its stocks and of the device-days. The days of the draw are the largest `T` of this share. The take order gave the device-days to the first converter of the list, also when a faster converter gave more.
- `capped` names the converters whose limit stops a draw while their inputs have more. After `days`, the shortfall counts each day as a full shortfall.

With a base stack, a cut also stops each part that cannot work without the cut part. Thus a pump that needs the grid stops with the grid.

## Food that grows: a converter with a season

A converter can have a `season`. It has a window of sow days in each year (`from` and `to` as `MM-DD`). It also has a delay to the harvest (`delayDays`) and the runs of each sowing (`runs`). For example, a bed of potatoes takes seed, and gives potatoes 100 days after its sow day. Since 0.8.16.

- The sow day of a year is the first day of its window on the start of the event or after it. A window can go across the end of the year.
- Each sowing takes the inputs of its runs before the first draw. It takes from the stores, and from each harvest that is ready on its sow day. Thus a sowing of year 2 can take seed from the harvest of year 1 (since 0.8.17). When the seed is short, the sowing has fewer runs.
- The harvest adds the runs times the gift to the stock of its resource on its day. With `shelfDays`, the rest of the harvest spoils `shelfDays` after its day (since 0.8.17). The field `spoiled` of a draw gives the amount that spoils before the draw takes it.
- Each sowing and each draw takes first expiring first out: first the harvest that spoils first, then the oldest lot. A store has no spoil day. With no `shelfDays`, a draw thus takes the stores first, then each harvest in the order of its day.
- A converter with a season is not a maker of a take, and it has no `perDay` or `devices`.
- The query reads the sowings up to the horizon (`horizon` of `enduranceOf`, default `SEASON_HORIZON_DAYS` = 730). `start` moves the event in the year, and the stores stay the stores at `at`.
- `days` is the first stop of a draw. `again` gives the spans after it in which a harvest feeds the draw. `harvests` lists each sowing with its runs and its amount.
- The shortfall leaves out the fed spans (`heldTail`). For a layer with a season, `yearShortfall` gives the mean over `starts` start dates in the year (default `YEAR_STARTS` = 12). An event can start on any day.
- Since 0.8.18, `bestEndurance` and `jointDays` read the harvests. The days go in segments that end at each harvest day, at each spoil day and at the horizon. A segment takes only the lots that are ready and not spoiled in all of it.
- In `bestEndurance`, `days` is the first stop of each draw, with the same share by level and leximin. A last program gives the most fed days after the stops to each level (`again`). Two draws that use one limited device after their stops take turns on it. This is the safe side.
- `jointDays` gives the largest common first stop. With `atHorizon`, the plan holds the horizon.
- Since 0.8.19, a draw of `enduranceOf` with a shared device and a season gets the programs of `bestEndurance` for itself alone (M2-grow-share-sweep). Its stocks, harvest lots and device-days are those that the higher draws leave. It has no field `spoiled`.

## Power from the sun: a source with shares in each month

A converter with a limit `perDay` more than 0 can take nothing. It is a source, for example a solar panel. A converter can also have `monthly`: 12 shares from 0 to 1, January first. In a day of month `m`, the converter has `devices` times `monthly[m]` device-days. Thus a panel with `perDay` 1500 and a share of 0.2 in January gives 300 runs in a day of January. Since 0.8.20 (M2-solar).

- The energy of a day that no draw takes is lost, unless a store of its resource has a `capacity`. Then the store takes a charge (the next section).
- A take uses a source first, before the stores and the other converters. The runs of a source in a day are lost when no draw uses them.
- A layer with a source or with shares goes in segments to the horizon, as a layer with a season. A segment also ends at the start of each month. A source can feed a draw with no end, thus the horizon is the upper limit of its days.
- After a stop, a draw can hold again from the start of a month with more device-days. `again` gives these spans.
- A higher draw keeps the largest part of the device-days that it uses in a month, for each month of a lower draw. This is the safe side.
- The converters of one device have the same shares. A converter with shares has a limit `perDay` and no season. The gate refuses the other cases (`endurance-monthly`).

### A battery: a store with a capacity

A store can have a `capacity`: the most amount that it holds. A source that gives the resource of the store charges it with the runs that no draw takes on their day. Example: a battery of 6000 Wh takes the energy of a sunny day, and gives it back on a dark day. Since 0.8.21 (M2-solar-charge).

- `bestEndurance` and `jointDays` give the charge in each segment of the days. In a segment, the takes are not more than the level at the start of the segment. Also the level at the start plus the charge is not more than the capacity. Thus each order of the takes and the charges in the segment is a plan. This is the safe side.
- Since 0.8.23, the sweep of `enduranceOf` gives the charge too (M2-solar-charge-sweep). Each draw that can take the store gets the programs of `bestEndurance` for itself alone, in the order of the levels. Thus one draw gets the days of `bestEndurance`.
- In the sweep, a draw charges the store as much as it can, the earliest first. Its takes and its charge in each segment then stay as they are.
- A lower draw takes only the level that the higher draws leave. Its takes keep the takes and the charges of the higher draws possible in each segment. It adds a charge only with the device-days that the higher draws leave.
- The device-days of a charge count as device-days of its draw for each lower draw. This is the safe side.
- Only a source charges a store. A maker with inputs gives no charge, because its inputs keep to the day of the take.
- The stores of one resource all have a capacity, or none has one. A store with a capacity has no due date, and its capacity is not less than its amount. The gate refuses the other cases (`endurance-capacity`).

## The rule of shortfall

- For one draw in one case, the shortfall is `E[max(0, D - T)] * users`. `T` is the endurance of the draw. `D` is the duration of the stop of its supply.
- A set of cuts stops the supply when the supply cannot work without the cut parts, through the needs of the stack. A need of `any` parts stops only when enough of them are cut.
- `E[max(0, D - T)]` is the area under the survival curve from `T` on. The curve is linear between its points, so the area is exact.
- For one year, the shortfall is the sum over the cases of `perYear * reach` times the shortfall of the case. Thus it is the expected user-days of one year.
- The query adds the draws of one level. It does not add two levels.

With the option `horizon` of `h` days, the shortfall counts only the first `h` days of each cut: `E[max(0, min(D, h) - T)] * users`. A draw that holds `h` days has no shortfall. Thus a buy plan can aim at a target, for example 14 days and then 90 days.

The option `share` of `yearShortfall` sets the share of the stores in each case. The default `take` uses `enduranceOf`. With `best`, the query uses `bestEndurance`, and the horizon of the shortfall is the horizon of the share. Thus a draw at the horizon keeps back only `h` times its demand, and the lower levels get the rest.

Since 0.8.15, a prior can have an `interval` of its `perYear` at a level (`RateInterval` of the core). Then `yearShortfall` gives a `range`. It is the same sum with the rate of each case at the low end of its interval, and at the high end. Each end holds only for each case alone, so the range shows the sampling error of the rates. It is not a joint interval. A case with no interval is in `range.without`, and its rate is at the two ends.

### The risk in a window

Since 0.8.40, `riskNow(layer, place, { at, days, live })` gives the risk at one place in a window of `days` from `at`. For each case, it gives the chance of an event in the window and the parts that the case cuts. It also gives the endurance and the shortfall of one event, and the expected user-days.

- The expected count of the events of a case in the window is `perYear * reach * days / 365`, from the prior of the case at the place. The chance of one or more events is `1 - exp(-count)`. The interval of the prior gives the range.
- A live chance (`LiveChance`) is the chance that an event reaches the place in the window, as a band from `low` to `high`. An open alert that covers the place can give it. It raises the chance and the count of the case to the band at each end. The point value of a band is its middle.
- The reports of one event are not independent. Thus two live chances of one case do not add: the query takes the largest.
- Since 0.8.41, the band of a live chance is the chance of an event in the area of its source (`areaKm2`). One event reaches only a part of that area. With the footprint of the case (the option `footprints`, in square kilometres), the band at the place is the band times the share `min(1, footprint / areaKm2)`. Each item of `live` of a case gives its `share`.
- A live chance with no share (no footprint or no area) raises only the high end. Its share can be 0, so the low end and the point value stay those of the prior. An alert in a circle of 25 km thus does not give its band to each home in the circle.
- The endurance and the shortfall are those of one event that starts at `at` (`yearShortfall` with one start date).
- The cases come in the order of their upper user-days at the first level, then at the next level.
- A case with no prior and no live chance is in `unread`. A live chance of a case that is not in the layer is in `unknown`. They are no read, not a risk of 0.
- `expected.low` and `expected.high` put each case at each end of its range. Each end holds only for each case alone, so the two values are a range, not a joint interval.

A draw that only the parts of `down` stop has no curve of its duration. The query puts it in `unread`, and its shortfall is not in the sum. A gate shows it as no read, not as a pass.

A cut can have no `duration`, as before a source gives its curve. Then each draw whose stop the cut can be part of goes in `unread`. A draw whose minimal stop sets do not have the cut keeps its curves. When the query has no minimal sets, it cannot tell, so the draw goes in `unread`. The gate gives the warning `endurance-cut-no-curve` for each such cut.

`stopCuts(caseCuts, draw, options)` gives the cuts that the stop of a draw uses, as indexes in `caseCuts.cuts`. A used cut has a curve and is in a minimal set of cuts that stops the supply. Since 0.8.27.

The gate checks the counts of a cut (`Cut.counts`) with `countsFault` of the core. Counts that do not give the curve of the cut, or counts on a cut with no curve, are the error `endurance-curve`. Since 0.8.27.

The gate checks the sums of a cut (`Cut.sums`) with `sumsFault` of the core in the same way. Since 0.8.30.

Since 0.8.4, `stopCurves`, `caseShortfall` and `yearShortfall` give a `bound`: the weakest bound of the curves that the result uses (`weakestBound` of the core). A cut with no `bound` has a law. The shortfall does not decrease when a cut lasts longer, so the bound of each curve carries to the result.

| Bounds of the curves | Bound of the result |
| --- | --- |
| Each one `law`, or no curve | `law` |
| `law` and `upper` | `upper`: each value is too high or equal |
| `law` and `lower` | `lower`: each value is too low or equal |
| Any `none`, or `upper` and `lower` | `none`: a value can be too high or too low |

A stop uses the cuts of its minimal sets, or each cut with a curve when the query has no minimal sets. A draw in `unread` does not change the bound of its case. In one year, a case with no prior or with an expected count of 0 adds 0, so it does not change the bound. The gate refuses a bound that is not in `CUT_BOUNDS` (`endurance-bound`).

The cuts of one case come from one event. `levels` takes each cut longer together with the event (`eventStop`). Then a stop with two cuts lasts as long as the longer cut. A stop through a need of `any` of two parts ends with the shorter cut. `levels` is not a limit: when the cuts are independent, the true stop can be longer or shorter.

`upper` is an upper limit for each dependence of the cuts (`upperStop`). At each time, its chance is the sum over the minimal sets of cuts of the smallest chance of the set, to 1 or less. A gate of a high level can use `upper`.

`independent` is the shortfall when the cuts are independent (`independentStop`). At each time, the supply is stopped when the cuts that are still on contain a minimal set. The query adds the chance of each such state of the cuts. A stop of two cuts in series is then `1 - (1 - s1)(1 - s2)`, and a stop through a need of `any` of two parts is `s1 * s2`. `independent` is not more than `upper`. Between two bend times the chance is not linear, so the curve has more points, each within `1e-6` of the chance.

Only the cuts of the supply, and of the parts that it needs through the stack, count. With a stack, the minimal sets come from the paths of the needs (`stopSets` of the core, with the cut parts as `among`). Thus a case with more than 12 such cuts has exact sets. When that search passes its budget, the query examines each set of 12 cuts or fewer. The option `maxSets` sets the budget: the largest count of sets in one step of the search. The default is 4096. With no minimal sets, `upper` is the sum of the curves, `independent` is `upper`, and `coarse` names the need.

Two groups of cuts that share no minimal set are independent, so the independent stop takes the product over the groups. In a group of up to 12 cuts, it adds the chance of each state of the cuts. In a larger group, it uses the Shannon expansion of `pathSetReliability` (`@mark1russell7/collections`). The expansion merges two states with the same sets left, so sets with few shared cuts give a small expansion. The expansion is exponential in the worst case. The groups share one budget, `INDEPENDENT_MAX_WORK`, and the option `maxWork` changes it. When the expansions pass the budget, `independent` is `upper`, and `independentUpper` names the need.

## The outlook of a case

`caseOutlook(layer, caseCuts, options)` gives the outlook of one event of a case, for each draw. A page of a place can show it for each case of its region.

- `days` are the days that the stores give the draw. The option `share` sets the share, as for `yearShortfall`.
- `lasts` is the chance that the draw gets its need through the event: `P(min(D, h) <= T)`. A draw that holds to the horizon has the chance 1.
- `shortfall` is the user-days of one event, `E[max(0, min(D, h) - T)] * users`. The sum of each level is the value of `caseShortfall`.
- Each value has one number for each curve of `stopCurves`: `event`, `independent` and `upper`.
- The chance of `upper` is not more than the true chance, for each dependence of the cuts. Thus the range from `upper` to the other two shows the doubt of the dependence.
- `holds` names the draws whose supply the case does not stop. `unread` names the draws whose stop has no curve.
- `band` gives the same values with each cut at the low end of its band (`shorter`) and at the high end (`longer`). The days do not change. Each end holds only at each day, so the two values are a range of the sampling error, not a joint interval. A draw has no `band` when a cut of its stop has a curve and no band. Since 0.8.14.

## The sensitivity of a layer

`enduranceSensitivity(layer, caseCuts, options)` tells which input moves the days most. For each input, it gives the change in the days of each draw for one step of the input. Then it ranks the inputs. Since 0.8.22 (M2-endurance-sensitivity).

- The inputs are the amount of each store and the rate `perDay` of each draw. Each converter gives its gift, each take, its limit `perDay` and its count of devices.
- The key of an input tells what it is, for example `store:jugs`, `draw:hydration.drink`, `converter:cook-rice.takes.water.stored` or `device:stove.devices`.
- The step adds to a store, a gift, a limit and a count of devices. It takes off a draw and a take, because less of them gives more days. Thus a lower draw is an input that costs nothing.
- The option `step` sets the step, in the unit of each input. The default is `SENSITIVITY_STEP`, 1 unit. A count of devices always takes 1 more device. When a draw or a take is not more than the step, the step takes off half of it.
- The change of a draw is a finite difference of `enduranceOf`: the days after the step minus the days before it. `perUnit` gives the change for each unit of the input.
- An input that no draw of the case uses has a change of 0.
- The rank is by level, as the take order. It compares the sum of the changes of the first level, then of the next level, and so on. The largest sum comes first. Two equal inputs go in the order of their keys.
- `chance` gives the chance that the draw gets its need through the event (`lasts` of `caseOutlook`), before and after the step. It also gives the values at the two ends of the sampling bands of the cuts, before and after the step. The change of the chance is the change of the point values.
- `chance.interval` gives the 95% interval of the change (`ChanceInterval`: `se`, `low` and `high`). Since 0.8.27 (M2-sensitivity-interval).
  - Each cut that the stop of the draw uses (`stopCuts`) must have sums (`Cut.sums` of the core) or counts (`Cut.counts`) with no fault. Else the interval is absent.
  - Since 0.8.30, the sums give the interval with no counts. When a cut has good sums and good counts, the sums come first. The two give the same interval.
  - With one cut, the change is a weighted sum of the chances of the Kaplan-Meier curve at up to four days. A read between two points of the curve has a weight on each point.
  - `survivalCombination` of rigor-statistics gives the Greenwood error of the sum. The covariance of the chances at two days `a <= b` is `S(a) * S(b) * V(a)`.
  - With two or more cuts, the curves of the stop are not smooth functions of the curves of the cuts. Thus the interval comes from a parametric bootstrap. Since 0.8.31.
  - Each run of the bootstrap draws the curve of each cut (`survivalBootstrap` of rigor-statistics). Then it reads the change of the event curve of the stop from the drawn curves (`stopRebuild`).
  - `interval` is for `change.event`. `interval.runs` gives the count of runs. The option `runs` sets it, and the default is `SENSITIVITY_RUNS`, 1000.
  - The seed is the hash of the case, the need and the input. Thus the same query gives the same interval.
  - Since 0.8.34, the interval is the bias-corrected percentile interval (option `biasCorrected` of rigor-statistics). It moves the two ends by the share of the runs below the change.
  - At a kink of the event curve, as for two cuts with equal curves, the coverage is still less than 95%. The correction makes the gap smaller: 277 of 300 intervals, not 266, in the tests of rigor-statistics.
- `chance.intervals` gives the 95% interval of the change of each curve of the stop: `event`, `independent` and `upper` (`CurveIntervals`). Since 0.8.32 (M2-interval-independent-upper).
  - `intervals.event` is equal to `interval`.
  - With one cut, the three changes are equal, so the three intervals are the interval of the delta method.
  - With two or more cuts, one bootstrap gives the three intervals (`survivalBootstrapMany` of rigor-statistics). Each run reads the three curves of the stop before and after the step, from the same drawn curves.
    Since 0.8.45, a run makes no curve of the stop (`StopRebuild.chancesWith`). Thus the `independent` interval can change by less than 0.000001.
  - The draws are the draws of 0.8.31. Since 0.8.34, each of the three intervals is bias-corrected.
  - The upper curve has a kink where the sum of the chances of the cuts reaches 1. Since 0.8.36, its interval comes from the terms of its change before the cap (`StopRebuild.upperSumWith`).
    There, a percentile interval of the capped change held the true change in 356 of 400 samples. The interval from the terms holds it in 387.
    When the terms can tie, the high end uses the quantile 1 - alpha / 4 of each term. Thus the interval is wider there.

An example on the sample:

```ts
import { enduranceSensitivity, SAMPLE_ENDURANCE } from "@mark1russell7/stack-endurance";

const storm = SAMPLE_ENDURANCE.cases?.find((item) => item.case === "storm");
if (storm !== undefined) {
  const rank = enduranceSensitivity(SAMPLE_ENDURANCE, storm, { at: "2026-12-01" });
  // rank.inputs[0].id is "draw:hydration.drink": 1 L less of drink each day gives 0.644 more days of water.
}
```

## The days for one unit of money

`daysPerDollar(sensitivity, prices, options)` names the next buy. It ranks the inputs of a sensitivity by the days that they add for one unit of money. Since 0.8.25 (M2-days-per-dollar).

- The prices are input data: a `PriceTable` with a currency code and the price of one unit of each input. The caller owns the source of the prices.
- The key of a price is the key of the input, for example `store:jugs`. The kind and the target are not sufficient, because the inputs of one converter have one target.
- The function reads the result of `enduranceSensitivity`. It does not calculate the days again.
- `perUnit` gives the days of each level for one unit of the input. `perDollar` divides them by the price.
- The rank is by level, as the rank of the sensitivity. It compares the days for one unit of money of the first level, then of the next level. The largest value comes first. Two equal inputs go in the order of their keys.
- Thus a buy that adds days to a higher level comes before each buy for a lower level.
- An input with a change of 0 days stays in the rank, after each input that adds days at its level.
- An input with no price has no rank. It goes in `unpriced` with the reason `no-price`. It does not get a price of 0.
- A price that is not a finite number more than 0 is a bad price. The input goes in `unpriced` with the reason `bad-price`. The function does not throw, so one bad price does not stop the rank.
- `unused` names each key of the table that is not the key of an input. Thus an error in a key shows.

```ts
import { daysPerDollar, enduranceSensitivity, SAMPLE_ENDURANCE } from "@mark1russell7/stack-endurance";

const storm = SAMPLE_ENDURANCE.cases?.find((item) => item.case === "storm");
if (storm !== undefined) {
  const sensitivity = enduranceSensitivity(SAMPLE_ENDURANCE, storm, { at: "2026-12-01" });
  const prices = { currency: "XTS", prices: { "store:jugs": 0.5 } };
  const rank = daysPerDollar(sensitivity, prices, { levels: SAMPLE_ENDURANCE.levels });
  // rank.ranked[0] is the next buy. Each input with no price is in rank.unpriced.
}
```

## The joint days

`jointDays(layer, caseCuts, options, needs)` gives the joint days of a set of draws. These are the largest count of days `d` at which each draw of the set holds `d` days together.

- The function finds the best share of the stores and of the runs of the converters. It does not use the take order.
- It solves a linear program with exact rationals (`@mark1russell7/linear`). Only the change back to a number rounds.
- Each later objective starts from the optimal basis of the objective before it (the warm start of `@mark1russell7/linear`). Thus it does no phase 1.
- The variables are the days, the take of each direct use, the runs of each converter, and the share of each stock for each draw.
- Each draw of the set gets `d` times its demand. The takes of a resource are not more than its stock plus the gifts of its makers.
- The runs of a converter with a limit `perDay` are not more than `perDay` times `devices` times `d`. The converters of one device share the limit.
- After the largest `d`, the program takes the smallest sum of the shares of the stocks. Thus the takes have no waste.
- A third objective takes the fewest device-days of the converters. Thus the runs are not more than the plan uses.
- The draws that are not in the set are outside this plan. They take nothing.
- A draw of the set whose supply works, or whose demand is 0, holds without end. It goes in `holds`, as `enduranceOf` leaves it out.
- A need code that is not the need of a draw is an error, a `RangeError`.
- A store gives all of its amount when its due date is after the date of the query. This is the rule of `enduranceOf`.
- `binding` gives the resources with a store that the optimum uses up. `takes` gives the takes of each draw. `runs` gives the runs of each converter.
- `capped` gives the converters of the plan whose limit `perDay` stops more runs at the optimum. A maker that the plan does not use is not in the list.

An example: a tank holds 20 L of water. The drink takes 3 L each day, at the higher level. Only a cook feeds the food, 2000 kcal each day. One run of the cook takes 1 L of water, 0.5 kg of grain and 0.125 kg of fuel, and gives 2000 kcal.

```ts
import { enduranceOf, jointDays } from "@mark1russell7/stack-endurance";

const ordered = enduranceOf(layer, dry, { at: "2026-12-01" });
// ordered.needs.drink.days is 6.667, and ordered.needs.food.days is 0.
const joint = jointDays(layer, dry, { at: "2026-12-01" }, ["drink", "food"]);
// joint.days is 5, and joint.binding is ["water"].
// joint.takes is { drink: { water: 15 }, food: { water: 5, grain: 2.5, fuel: 0.625 } }.
```

The take order gives the drink 6.667 days. The drink keeps back all the water for these days, so the food gets 0 days. Together, the two draws take 4 L each day. Thus the water holds 5 days for the two.

The joint days are not more than the days of each draw alone. The take order tells the days of a rule of priority. The joint days tell the days of the best share.

## The best endurance

`bestEndurance(layer, caseCuts, options)` gives the days of each draw with the best share of the stores and of the devices. Its result has the form of `enduranceOf`, so `caseShortfall` takes it.

- The share is lexicographic by level. The draws of the first level get their best days. Then the draws of the next level get their best days, and so on.
- In one level, the share is the best for the draw with the fewest days, then for the next draw, and so on. This is the leximin share.
- Thus a draw cannot take a store that another draw of its level needs more. A higher draw does not take a store that a lower draw needs, when the higher draw has a second way.
- Each step is a linear program with exact rationals. It takes the largest common floor of the open draws.
- A draw whose floor row has a dual value that is not 0 cannot get more days. The step fixes its days. Each step fixes one draw or more.
- A fixed draw keeps its days. Its share of the stocks can change in a later step.
- A fixed draw keeps the device-days of each day that it uses, for all the days of the later draws. This is the safe side, as in `enduranceOf`.
- A draw with no end gets `Infinity` days. It takes no stock.
- The stores, the uses, the converters and the devices follow the rules of `jointDays`.
- The fewest days of the first level are the joint days of the draws of that level.

An example: the draw `a` drinks water or juice, and the draw `b` drinks only water. Each draw takes 1 L each day, and the stores have 10 L of each. The two draws are at one level.

```ts
import { bestEndurance, enduranceOf } from "@mark1russell7/stack-endurance";

const ordered = enduranceOf(layer, dry, { at: "2026-12-01" });
// ordered.needs.a.days is 20, and ordered.needs.b.days is 0.
const best = bestEndurance(layer, dry, { at: "2026-12-01" });
// best.needs.a is { days: 10, binding: ["juice", "water"], takes: { juice: 10 } }.
// best.needs.b is { days: 10, binding: ["water"], takes: { water: 10 } }.
```

The take order gives the water to `a` first, so `b` gets 0 days. The best share gives the juice to `a` and the water to `b`.

### A horizon

With the option `horizon` of `h` days, each draw holds `h` days at most. A draw at the horizon keeps back only `h` times its demand. The rest of the stores goes to the lower levels.

- A draw at the horizon has `days: h` and `atHorizon: true`. It can hold more days.
- A draw with no end also gets `h` days.
- With no horizon, the result is the same as before the option.

An example: the stores have 10 L of water. The drink at the level `life` takes 1 L each day. The food at the level `health` is rice, cooked with 2 L of water for each pot.

```ts
const best = bestEndurance(layer, dry, { at: "2026-12-01", horizon: 5 });
// best.needs.drink is { days: 5, binding: ["water"], takes: { water: 5 }, atHorizon: true }.
// best.needs.food.days is 2.5: the other 5 L cook 2.5 pots.
```

With no horizon, the drink takes all the water for 10 days, and the food gets 0 days.

## The entries

| Entry | What it has |
| --- | --- |
| `@mark1russell7/stack-endurance` | The records of a layer, the endurance, joint days, best endurance, shortfall and sensitivity queries, the rank of a buy by days for one unit of money, the gate, the join and a sample. |
| `@mark1russell7/stack-endurance/schema` | `enduranceSchema`, the zod schema of a layer, with `parseEndurance`. |
| `@mark1russell7/stack-endurance/add-on` | `enduranceAddOn`, the add-on in the form of the layer contract of the core. |

The root entry has no schema library.

## Install

```sh
npm install @mark1russell7/stack-endurance @mark1russell7/system-stack
```

## An example

```ts
import { enduranceOf, SAMPLE_ENDURANCE, yearShortfall } from "@mark1russell7/stack-endurance";

const storm = SAMPLE_ENDURANCE.cases?.find((item) => item.case === "storm");
if (storm !== undefined) {
  const held = enduranceOf(SAMPLE_ENDURANCE, storm, { at: "2026-12-01" });
  // held.needs["food.energy"] is { days: 0.889, binding: ["food.ready", "water.stored"] }.
}
const year = yearShortfall(SAMPLE_ENDURANCE, "home", { at: "2026-12-01" });
// year.levels is { life: 0.008, health: 3.766, comfort: 0.377 }, in user-days.
```

In the sample, the rice needs 2 L of water for each kg. The drinking water holds 6.667 days, and it keeps back all the water for these days. So the rice gives nothing, and the food holds 0.889 days on the cans.

## The join

`joinEndurance(pieces)` joins the endurance layers of the fragments of a stack, for example one file of stores for each owner.

- Two fragments can declare one resource code. When the two records are equal, the joined layer has one record.
- The join compares the records with canonical JSON (RFC 8785). Thus the order of the keys has no effect.
- When the unit or a different field is not equal, the join has a fault. The message names the fragments and the resource code. Each record of a fragment is on its own line, in canonical JSON, so the different field is easy to find.
- The join is `joinRecords` of the core with the options `equal` and `text`.
- One key of a store, a draw, a direct use, a converter, a case or a prior in two fragments is a fault.
- The levels are one setting. Each fragment with levels gives the same list.

## The gate

`checkEndurance(layer, stack)` gives the faults of a layer. `ENDURANCE_CODES` lists the codes. The gate finds two records with one key, and an unknown level, resource or part. It also finds a value out of range, a bad date, an empty converter and a bad survival curve. Converters that make a resource from itself are a cycle, and the gate refuses them. Two counts of devices for one device are a fault (`endurance-devices`). A device with a limited converter and a converter with no limit is a warning (`endurance-device-mix`), because the converter with no limit uses no device-days. A draw with no way to get its need is a warning, and a cut with no curve is a warning. A store whose resource no direct use and no converter takes is a warning (`endurance-store-unused`, since 0.8.37), because its amount adds no day. A bad season is a fault (`endurance-season`). Bad shares `monthly` are a fault (`endurance-monthly`). A converter that takes nothing is a fault, but for a source with a limit `perDay` more than 0. A converter with a season is not part of a cycle, because its harvest comes after its sowing.
