import { dayNumber, stopped, type Stack } from "@mark1russell7/system-stack";
import { canRun, deviceKey, inputsOf, isSource } from "./converter.ts";
import { largestFit, type Try } from "./fit.ts";
import type { CaseCuts, Converter, DirectUse, Draw, DrawEndurance, Endurance, EnduranceLayer, Harvest, IsoDate, Season } from "./layer.ts";
import { inputClosure as closureOf } from "./program.ts";
import { type ChargeRest, seasonDraw, storeCapacities } from "./seasonal.ts";
import { bestShare } from "./share.ts";

// The endurance query: the days that each draw holds when a case stops its supply.

/** The options of the queries of a case. */
export interface CaseOptions {
  /** The date of the query. A store whose due date is on this date or before it gives nothing. */
  readonly at: IsoDate;
  /** The base stack. With it, a cut also stops each part that cannot work without a cut part (`stopped` of the core). */
  readonly stack?: Stack | undefined;
  /** The `id` of more parts that are down, with the cuts of the case. */
  readonly down?: readonly string[] | undefined;
  /**
   * The first day of the event, for the sow days of each converter with a season (M2-grow) and the months of the shares
   * `monthly` (M2-solar). The default is `at`. The
   * stores are the stores at `at`. Thus a query can move the event in the year and keep the stores.
   */
  readonly start?: IsoDate | undefined;
  /**
   * The horizon in days, more than 0. A layer with no converter with a season, shares `monthly` or a source does not use
   * it in `enduranceOf`. With such a converter, the query reads the sowings up to the horizon, and a draw holds the horizon at most. The default
   * is `SEASON_HORIZON_DAYS`.
   */
  readonly horizon?: number | undefined;
}

/** The default horizon of a layer with a converter with a season: 730 days, thus two seasons of each year. */
export const SEASON_HORIZON_DAYS = 730;

/**
 * This function gives the `id` of each part that does not work in a case: the cut parts and the parts of `down`.
 * With a stack, it also gives each part that stops.
 */
export function caseStopped(caseCuts: CaseCuts, options: Pick<CaseOptions, "stack" | "down">): Set<string> {
  const down = [...caseCuts.cuts.map((cut) => cut.part), ...(options.down ?? [])];
  const out = new Set(down);
  if (options.stack !== undefined) for (const id of stopped(options.stack, down)) out.add(id);
  return out;
}

/** This function gives the day number of a date, or throws a `RangeError` for a date that is not `YYYY-MM-DD`. */
function dayOf(date: IsoDate): number {
  const day = dayNumber(date);
  if (day === undefined) throw new RangeError(`The date "${date}" is not a date YYYY-MM-DD.`);
  return day;
}

const DAY_MS = 86_400_000;

/** This function gives the month of the day `day` after the start, 0 for January (M2-solar). It throws a `RangeError` for a bad date. */
export function monthOf(start: IsoDate, day: number): number {
  dayOf(start);
  return new Date(Date.parse(`${start}T00:00:00Z`) + Math.floor(day) * DAY_MS).getUTCMonth();
}

/**
 * This function gives the days from the start to the first day of each month, in increasing order (M2-solar). Each
 * day is more than 0 and less than the horizon. It throws a `RangeError` for a date that is not `YYYY-MM-DD`.
 */
export function monthEdges(start: IsoDate, horizon: number): number[] {
  dayOf(start);
  const first = Date.parse(`${start}T00:00:00Z`);
  const date = new Date(first);
  const out: number[] = [];
  for (let month = date.getUTCMonth() + 1; ; month += 1) {
    const day = Math.round((Date.UTC(date.getUTCFullYear(), month, 1) - first) / DAY_MS);
    if (!(day < horizon)) break;
    out.push(day);
  }
  return out;
}

/** This function gives the shares `monthly` of each device key of the converters with a limit and shares (M2-solar). */
export function monthlyShares(converters: Iterable<Converter>): Map<string, readonly number[]> {
  const out = new Map<string, readonly number[]>();
  for (const converter of converters) if (converter.monthly !== undefined && converter.perDay !== undefined) out.set(deviceKey(converter), converter.monthly);
  return out;
}

/** This function gives the share of the device-days of a key in a month: its share `monthly`, or 1. */
export function shareOf(shares: ReadonlyMap<string, readonly number[]>, key: string, month: number): number {
  return shares.get(key)?.[month] ?? 1;
}

// The rule of a source is in converter.ts, with canRun. The root entry gives it (M2-solar).
export { isSource };

/**
 * This function gives the amount of each resource in the stores at a date, by the code of the resource.
 *
 * - A store gives nothing on its due date and after it.
 * - A store gives nothing when its part is in `stoppedParts`.
 */
export function storeAmounts(layer: EnduranceLayer, at: IsoDate, stoppedParts: ReadonlySet<string> = new Set()): Map<string, number> {
  const today = dayOf(at);
  const out = new Map<string, number>();
  for (const store of layer.stores) {
    if (store.due !== undefined && today >= dayOf(store.due)) continue;
    if (store.part !== undefined && stoppedParts.has(store.part)) continue;
    out.set(store.resource, (out.get(store.resource) ?? 0) + store.amount);
  }
  return out;
}

/** This function gives the amount of a need for each day in a case: the rate of the draw times the factor of the case. */
export function drawDemand(draw: Draw, caseCuts: CaseCuts): number {
  return draw.perDay * (caseCuts.factors?.[draw.need] ?? 1);
}

/**
 * This function gives the draws that take from the stores in a case: each draw whose supply stops, with a demand more than 0.
 * The sequence is by the level (the order of `levels`), then by the code of the need.
 */
export function caseDraws(layer: EnduranceLayer, caseCuts: CaseCuts, stoppedParts: ReadonlySet<string>): Draw[] {
  const rank = (level: string): number => {
    const index = layer.levels.indexOf(level);
    return index < 0 ? layer.levels.length : index;
  };
  return layer.draws
    .filter((draw) => stoppedParts.has(draw.supply) && drawDemand(draw, caseCuts) > 0)
    .sort((a, b) => rank(a.level) - rank(b.level) || (a.need < b.need ? -1 : a.need > b.need ? 1 : 0));
}

/** This function gives the need that a converter gives, or `undefined` when it gives a resource. */
export function giftNeed(converter: Converter): string | undefined {
  return "need" in converter.gives ? converter.gives.need : undefined;
}

/** This function gives the resource that a converter gives, or `undefined` when it gives a need. */
export function giftResource(converter: Converter): string | undefined {
  return "resource" in converter.gives ? converter.gives.resource : undefined;
}

/** The converters of a case that make each resource, in the order of the layer, by the code of the resource. */
type Makers = ReadonlyMap<string, readonly Converter[]>;

function makersOf(layer: EnduranceLayer, stoppedParts: ReadonlySet<string>): Makers {
  const out = new Map<string, Converter[]>();
  for (const converter of layer.converters ?? []) {
    const resource = giftResource(converter);
    // A converter with a season gives its resource only at its harvests, thus it is not a maker of a take.
    if (resource === undefined || converter.season !== undefined || !canRun(converter, stoppedParts)) continue;
    out.set(resource, [...(out.get(resource) ?? []), converter]);
  }
  return out;
}

/** The ways to get one need in a case: its direct uses, then the converters that give it, in the order of the layer. `makers` make the resources. */
interface Ways {
  readonly direct: readonly DirectUse[];
  readonly converters: readonly Converter[];
  readonly makers: Makers;
  /** The converters that are sources (M2-solar), and the other converters, in the order of the layer. A layer with no source has no cost in the take. */
  readonly sources: readonly Converter[];
  readonly others: readonly Converter[];
  /** The sources of `converters` and of the makers. With one of them, the stock gives no limit to a span. */
  readonly open: readonly Converter[];
}

function waysOf(layer: EnduranceLayer, need: string, stoppedParts: ReadonlySet<string>, makers: Makers): Ways {
  const converters = (layer.converters ?? []).filter((converter) => giftNeed(converter) === need && canRun(converter, stoppedParts));
  const sources = converters.filter(isSource);
  return {
    direct: (layer.direct ?? []).filter((use) => use.need === need && use.amount > 0),
    converters,
    makers,
    sources,
    others: sources.length === 0 ? converters : converters.filter((converter) => !isSource(converter)),
    open: [...new Set([...sources, ...[...makers.values()].flat().filter(isSource)])],
  };
}

// A chain: the resources on the path of a take. A maker does not take a resource of its own path, so a cycle of the layer stops there.
const NO_PATH: ReadonlySet<string> = new Set();

// The device-days that are left to the converters with a limit `perDay` are in the map of the resources, under a key that
// no code of a resource has. Thus each copy of the map in a try copies them too. The converters of one device share one
// key (`deviceKey`), and a converter with no device has a key of its own. One run of a converter uses `1 / perDay` of a device-day.
const RUNS = "\u0000runs:";

function runsKey(converter: Converter): string {
  return RUNS + deviceKey(converter);
}

/** This function gives the device-days that a converter has left in `left`, or undefined with no limit. */
function daysLeft(left: ReadonlyMap<string, number>, converter: Converter): number | undefined {
  return converter.perDay === undefined ? undefined : left.get(runsKey(converter));
}

/** This function gives the map with no runs left of the converters: a map of the resources only. */
function resourcesOnly(left: ReadonlyMap<string, number>): Map<string, number> {
  return new Map([...left].filter(([key]) => !key.startsWith(RUNS)));
}

/**
 * This function gives the most of a resource that `left` gives: its stock, and the runs of each maker.
 * It is an upper limit. When two inputs come from one resource, the true amount can be less.
 */
function mostResource(left: ReadonlyMap<string, number>, makers: Makers, resource: string, path: ReadonlySet<string>): number {
  let total = left.get(resource) ?? 0;
  if (path.has(resource)) return total;
  const next = new Set(path).add(resource);
  for (const maker of makers.get(resource) ?? []) total += mostRuns(left, makers, maker, next) * maker.gives.amount;
  return total;
}

/** This function gives the most runs of a converter that `left` gives. It is an upper limit, as for `mostResource`. */
function mostRuns(left: ReadonlyMap<string, number>, makers: Makers, converter: Converter, path: ReadonlySet<string>): number {
  const limit = daysLeft(left, converter);
  let runs = limit === undefined ? Infinity : limit * (converter.perDay ?? 0);
  for (const [resource, each] of inputsOf(converter)) runs = Math.min(runs, mostResource(left, makers, resource, path) / each);
  return Number.isFinite(runs) ? runs : 0;
}

/**
 * This function takes an amount of a resource from `left`: the stock first, then the makers in the order of the layer.
 * It changes `left`, and it gives the amount that it could not take.
 */
function takeResource(left: Map<string, number>, makers: Makers, resource: string, amount: number, path: ReadonlySet<string>): number {
  let rest = amount;
  const ways = path.has(resource) ? undefined : makers.get(resource);
  let next: ReadonlySet<string> | undefined;
  // A source gives first: its runs of a day are lost when no draw uses them (M2-solar).
  if (ways !== undefined && ways.some(isSource)) {
    next = new Set(path).add(resource);
    for (const maker of ways) {
      if (rest <= 0) break;
      if (isSource(maker)) rest -= run(left, makers, maker, rest / maker.gives.amount, next) * maker.gives.amount;
    }
  }
  const has = left.get(resource) ?? 0;
  const got = Math.min(Math.max(0, rest), has);
  left.set(resource, has - got);
  rest -= got;
  if (rest <= 0 || ways === undefined) return Math.max(0, rest);
  next ??= new Set(path).add(resource);
  for (const maker of ways) {
    if (rest <= 0) break;
    if (!isSource(maker)) rest -= run(left, makers, maker, rest / maker.gives.amount, next) * maker.gives.amount;
  }
  return Math.max(0, rest);
}

/**
 * This function runs a converter up to `wanted` times with the resources of `left`, and it gives the count of runs.
 * It changes `left`. When two inputs come from one resource, `largestFit` finds the runs that the resources give.
 */
function run(left: Map<string, number>, makers: Makers, converter: Converter, wanted: number, path: ReadonlySet<string>): number {
  const inputs = inputsOf(converter);
  const most = Math.min(wanted, mostRuns(left, makers, converter, path));
  if (!(most > 0)) return 0;
  const attempt = (runs: number): Try<Map<string, number>> => {
    const copy = new Map(left);
    let need = 0;
    let short = 0;
    // The converter takes its device-days before its inputs. Thus a maker on the same device gets only the rest.
    const limit = daysLeft(copy, converter);
    if (limit !== undefined && converter.perDay !== undefined && converter.perDay > 0) {
      const wanted = runs / converter.perDay;
      const got = Math.min(wanted, limit);
      copy.set(runsKey(converter), limit - got);
      need += runs;
      short += (wanted - got) * converter.perDay;
    }
    for (const [resource, each] of inputs) {
      need += runs * each;
      short += takeResource(copy, makers, resource, runs * each, path);
    }
    return { short, need, value: copy };
  };
  const { x: runs, value: best } = largestFit(most, attempt);
  if (best === undefined) return 0;
  for (const [resource, amount] of best) left.set(resource, amount);
  return runs;
}

/**
 * This function takes an amount of a need from the resources in `left`: the direct uses first, then the converters.
 * A direct use or a converter takes each resource from its stock first, then from its makers.
 * It changes `left`, and it gives the amount that it could not take.
 */
function take(left: Map<string, number>, ways: Ways, amount: number): number {
  let rest = amount;
  // A source gives first: its runs of a day are lost when no draw uses them (M2-solar).
  for (const converter of ways.sources) {
    if (rest <= 0) break;
    rest -= run(left, ways.makers, converter, rest / converter.gives.amount, NO_PATH) * converter.gives.amount;
  }
  for (const use of ways.direct) {
    if (rest <= 0) break;
    const wanted = rest / use.amount;
    rest -= (wanted - takeResource(left, ways.makers, use.resource, wanted, NO_PATH)) * use.amount;
  }
  for (const converter of ways.others) {
    if (rest <= 0) break;
    rest -= run(left, ways.makers, converter, rest / converter.gives.amount, NO_PATH) * converter.gives.amount;
  }
  return Math.max(0, rest);
}

/** This function gives each resource that a need can use: the inputs of its ways, and the inputs of their makers, through each chain. */
function inputClosure(ways: Ways): Set<string> {
  return closureOf(
    ways.direct.map((use) => use.resource),
    ways.converters,
    [...ways.makers.values()].flat(),
  );
}

/** The relative tolerance of a used-up resource. */
const USED_UP = 1e-9;

/** This function gives the day number of a day `MM-DD` of a year. A day that the year does not have gives undefined. */
function yearDay(year: number, monthDay: string): number | undefined {
  return dayNumber(`${String(year).padStart(4, "0")}-${monthDay}`);
}

/**
 * This function gives the sow days of a season, in days from the start of the event, before the horizon, in increasing
 * order (M2-grow). The sow day of a year is the first day of its window on the start or after it. A window with `from`
 * after `to` goes across the end of the year. A year that does not have a day of the window (`02-29`) has no sowing.
 *
 * @throws RangeError when the start is not `YYYY-MM-DD`, or the horizon is not more than 0.
 */
export function sowDays(season: Pick<Season, "from" | "to">, start: IsoDate, horizon: number): number[] {
  if (!(horizon > 0)) throw new RangeError(`The horizon ${String(horizon)} is not a number of days more than 0.`);
  const first = dayOf(start);
  const out: number[] = [];
  // The window of the year before the start can go across the end of the year into the start.
  for (let year = Number(start.slice(0, 4)) - 1; ; year += 1) {
    const from = yearDay(year, season.from);
    const sameYear = yearDay(year, season.to);
    const to = from !== undefined && sameYear !== undefined && sameYear < from ? yearDay(year + 1, season.to) : sameYear;
    const opens = from ?? yearDay(year, "01-01")!;
    if (opens - first >= horizon) break;
    if (from === undefined || to === undefined || to < first) continue;
    const day = Math.max(from, first) - first;
    if (day < horizon) out.push(day);
  }
  return out;
}

/**
 * A lot of a resource in the ledger of a season (M2-grow-seed): a store before the event, or a harvest. A harvest is
 * ready from `day`, and its rest spoils on `spoils`. A store has the day -Infinity and no spoil day (Infinity).
 */
interface Lot {
  readonly resource: string;
  readonly day: number;
  readonly spoils: number;
  /** The amount that is not taken and not spoiled. */
  left: number;
  /** The amount that spoiled. */
  lost: number;
}

/** This function gives a lot of a store: it is ready before the event, and it does not spoil. */
function storeLot(resource: string, amount: number): Lot {
  return { resource, day: -Infinity, spoils: Infinity, left: amount, lost: 0 };
}

/** This function compares two numbers for a sort, also two that are Infinity. */
function compare(a: number, b: number): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * This function takes the use of each resource from `from` to `to` from the lots, first expiring first out. It takes
 * the lot that spoils first, then the lot of the earliest day. A store comes after each lot with a spoil day, and before each
 * harvest with no spoil day. With no spoil day, the order is thus the stores, then each harvest in the order of its day.
 */
function useLots(lots: readonly Lot[], from: ReadonlyMap<string, number>, to: ReadonlyMap<string, number>): void {
  for (const [resource, had] of from) {
    let rest = had - (to.get(resource) ?? 0);
    if (!(rest > 0)) continue;
    const order = lots.filter((lot) => lot.resource === resource && lot.left > 0).sort((a, b) => compare(a.spoils, b.spoils) || compare(a.day, b.day));
    for (const lot of order) {
      if (!(rest > 0)) break;
      const taken = Math.min(lot.left, rest);
      lot.left -= taken;
      rest -= taken;
    }
  }
}

/**
 * This function gives the sowings of the converters with a season that can operate in a case, up to the horizon. It
 * also gives the lot of each harvest. The order is the order of their sow days, then of the layer. Each sowing takes its inputs
 * from `stock`, and from each harvest that is ready and not spoiled on its sow day (M2-grow-seed). It changes `stock`,
 * and the `left` of each lot is the rest of its harvest after the later sowings.
 */
function sowings(layer: EnduranceLayer, stoppedParts: ReadonlySet<string>, stock: Map<string, number>, makers: Makers, start: IsoDate, horizon: number): { readonly harvests: Harvest[]; readonly lots: Lot[] } {
  const plan: { readonly converter: Converter; readonly season: Season; readonly sow: number; readonly order: number }[] = [];
  (layer.converters ?? []).forEach((converter, order) => {
    const season = converter.season;
    if (season === undefined || !(season.runs > 0) || !canRun(converter, stoppedParts)) return;
    for (const sow of sowDays(season, start, horizon)) plan.push({ converter, season, sow, order });
  });
  plan.sort((a, b) => a.sow - b.sow || a.order - b.order);
  const stores = [...stock].map(([resource, amount]) => storeLot(resource, amount));
  const lots: Lot[] = [];
  const out: Harvest[] = [];
  for (const { converter, season, sow } of plan) {
    const ready = [...stores, ...lots.filter((lot) => lot.day <= sow && lot.spoils > sow)];
    const pool = new Map<string, number>();
    for (const lot of ready) pool.set(lot.resource, (pool.get(lot.resource) ?? 0) + lot.left);
    const had = new Map(pool);
    const runs = run(pool, makers, converter, season.runs, NO_PATH);
    useLots(ready, had, pool);
    const resource = giftResource(converter);
    if (resource === undefined) continue;
    const day = sow + season.delayDays;
    const amount = runs * converter.gives.amount;
    const spoils = season.shelfDays === undefined ? Infinity : day + season.shelfDays;
    out.push({ converter: converter.id, sow, day, runs, resource, amount, ...(season.shelfDays === undefined ? {} : { spoils }) });
    lots.push({ resource, day, spoils, left: amount, lost: 0 });
  }
  for (const store of stores) stock.set(store.resource, store.left);
  return { harvests: out, lots };
}

/** A lot of a harvest that the draws can take: its resource, its day, its spoil day (Infinity for none) and its amount. */
export interface HarvestLot {
  readonly resource: string;
  readonly day: number;
  readonly spoils: number;
  readonly amount: number;
}

/** The supply of a case with a season: the stocks after the sowings, the sowings, and the lots of the harvests before the horizon. */
export interface SeasonSupply {
  /** The stock of each resource of the stores at `at`, less the inputs of the sowings. */
  readonly stock: Map<string, number>;
  readonly harvests: Harvest[];
  /** The rest of each harvest after the later sowings, in the order of its day. Each lot has a day before the horizon and an amount more than 0. */
  readonly lots: readonly HarvestLot[];
  /** The horizon in days (`horizon` of the options, default `SEASON_HORIZON_DAYS`). */
  readonly horizon: number;
  /** The first day of the event (`start` of the options, or `at`). The shares `monthly` read the month of each day from it (M2-solar). */
  readonly start: IsoDate;
}

/**
 * This function gives the supply of a case with a season (M2-grow-share). `enduranceOf`, `bestEndurance` and `jointDays`
 * use it, so they read the same sowings. It throws a `RangeError` for a horizon that is not more than 0, or a date that is not `YYYY-MM-DD`.
 */
export function seasonSupply(layer: EnduranceLayer, stoppedParts: ReadonlySet<string>, options: CaseOptions): SeasonSupply {
  const stock = storeAmounts(layer, options.at, stoppedParts);
  const horizon = seasonHorizon(options.horizon);
  const start = options.start ?? options.at;
  const sown = sowings(layer, stoppedParts, stock, makersOf(layer, stoppedParts), start, horizon);
  // Two crops with different delays give their harvests in a different order from their sowings.
  const lots = sown.lots
    .filter((lot) => lot.day < horizon && lot.left > 0)
    .sort((a, b) => a.day - b.day)
    .map((lot) => ({ resource: lot.resource, day: lot.day, spoils: lot.spoils, amount: lot.left }));
  return { stock, harvests: sown.harvests, lots, horizon, start };
}

/**
 * This function tells if a layer has a converter with a season, with shares `monthly` or a source (M2-solar) that can run
 * in a case. Such a layer needs the queries in segments of days to a horizon. A harvest, a spoil day and the start of a
 * month end a segment. A source can feed a draw with no end, thus the horizon is the upper limit of its days.
 */
export function hasSeason(layer: EnduranceLayer, stoppedParts: ReadonlySet<string>): boolean {
  return (layer.converters ?? []).some((converter) => (converter.season !== undefined || converter.monthly !== undefined || isSource(converter)) && canRun(converter, stoppedParts));
}

/**
 * This function gives the days that each draw holds when a case stops its supply, and the resources that are used up then.
 *
 * - A draw takes from the stores only when the case stops its supply part. Each other draw holds without end, and the result leaves it out.
 * - The demand of a draw for each day is its rate times the factor of the case.
 * - The draws take the resources in the order of their level, then of their codes. A draw takes from its direct uses first, then from its converters.
 * - The days of a draw are the largest `T` at which the stores give `T` days of its demand, after each higher draw.
 * - Each higher draw keeps back its own days times its demand. Thus the takes of all the draws are not more than the stores at any time.
 * - The take order is a rule, not the best share: the direct uses in the order of the list, then the converters. The days are the days of this order.
 *   A draw with a shared device is different. Refer to the last item.
 * - A converter whose device stops gives nothing. A store whose part stops gives nothing.
 * - A converter can give a resource. A take of a resource uses the stock first, then the converters that make it, through each chain.
 * - A converter with a limit `perDay` runs `perDay` times `devices` times `T` times or less in `T` days. The converters of one device share it.
 * - The higher draws use the runs of a limit first.
 * - A higher draw keeps back its runs of each day for all the days of a lower draw, also when its own days are fewer. This is the safe side.
 * - Two limited converters of one device can make the shortfall of the take order decrease when the days increase.
 *   Thus a draw whose ways reach two converters of one device, each with a limit `perDay` more than 0, does not use the take order.
 *   A linear program with exact rationals gives its days: the largest `T` with the best share of its stocks and of the device-days.
 *   At this `T`, the draw takes the smallest sum of its takes of the stocks, each over its stock, then the fewest device-days.

 * - A converter with a season (M2-grow) is not a maker of a take. Its sowings take their inputs from the stores before
 *   the first draw, and each harvest adds to the stocks on its day. Refer to `Season`. The query reads the sowings
 *   and the harvests up to the horizon (`horizon`, default `SEASON_HORIZON_DAYS`), and a draw holds the horizon at most.
 * - With a season, each draw takes its stocks over spans from harvest to harvest. `days` is the first stop of the
 *   draw. A later harvest can feed the draw again: `again` gives these spans, and `takes` is the sum to the horizon.
 *   A lower draw gets the stocks that the higher draws leave, the earliest stocks first taken. This is the safe side.
 * - A draw with a shared device and a season gets the programs of `bestEndurance` for itself alone (M2-grow-share-sweep). Its stocks,
 *   its harvest lots and its device-days are those that the higher draws leave. It has no field `spoiled`.
 * - A source (M2-solar) takes nothing and has a limit `perDay`. A take uses it first: its runs of a day are lost when no
 *   draw uses them. With shares `monthly`, the device-days of a day are the devices times the share of its month. Each
 *   span also ends at the start of a month, and a draw can hold again from the start of a month.
 * - A store with a capacity that a source charges (M2-solar-charge-sweep) takes a charge. Each draw that can take it gets the
 *   programs of `bestEndurance` for itself alone, in the order of the levels. Thus one draw gets the days of `bestEndurance`.
 *   A lower draw takes only the level that the higher draws leave. It charges the store only with the device-days that they leave.
 *
 * The function is pure, but for an internal count of the tries of its fits for the tests. It throws a `RangeError` for a date that is not `YYYY-MM-DD`. The gate `checkEndurance` examines the layer before.
 *
 * @param layer - The endurance layer
 * @param caseCuts - The case
 * @param options - The date, and the stack or the parts that are also down
 * @returns The endurance of each draw whose supply stops
 */
export function enduranceOf(layer: EnduranceLayer, caseCuts: CaseCuts, options: CaseOptions): Endurance {
  const stoppedParts = caseStopped(caseCuts, options);
  const seasonal = hasSeason(layer, stoppedParts);
  const supply = seasonal ? seasonSupply(layer, stoppedParts, options) : undefined;
  const start = supply?.stock ?? storeAmounts(layer, options.at, stoppedParts);
  const makers = makersOf(layer, stoppedParts);
  const stocked = new Set(layer.stores.map((store) => store.resource));
  const limited = (layer.converters ?? []).filter((converter) => converter.perDay !== undefined && canRun(converter, stoppedParts));
  // The count of devices of each key (`deviceKey`). The gate refuses two counts for one device.
  const devices = new Map(limited.map((converter) => [deviceKey(converter), converter.devices ?? 1]));
  // The share of the device-days of each key in the month of a day (M2-solar). With no shares, each share is 1.
  const monthShares = monthlyShares(limited);
  const begin = options.start ?? options.at;
  const shareAt = (key: string, at: number): number => (monthShares.size === 0 ? 1 : shareOf(monthShares, key, monthOf(begin, at)));
  const months = monthShares.size === 0 || supply === undefined ? [] : monthEdges(begin, supply.horizon);
  const nextMonth = (at: number): number => months.find((day) => day > at) ?? Infinity;
  // The device-days of each day that the higher draws use, by the key of the device. A higher draw keeps back its
  // device-days of each day for all the days of a lower draw, also after its own days end. This is the safe side.
  const used = new Map<string, number>();
  // The stocks that the higher draws leave after their own days.
  let before = new Map(start);
  // The sowings take their inputs from the stocks before each draw (M2-grow). Each harvest is a part of the stocks
  // from its day. `later` holds the amount of each harvest that the higher draws leave.
  const horizon = supply?.horizon ?? Infinity;
  const harvests = supply?.harvests ?? [];
  // The rest of each harvest after the sowings, in the order of its day (`seasonSupply`).
  const later = (supply?.lots ?? []).map((lot) => ({ ...lot }));
  // The stores with a capacity that a source charges (M2-solar-charge-sweep), and the rest of each that the higher draws leave.
  const capacities = storeCapacities(layer, stoppedParts);
  const chargedResources = new Set([...capacities.keys()].filter((resource) => (makers.get(resource) ?? []).some(isSource)));
  const rests = new Map<string, readonly ChargeRest[]>();
  const needs: Record<string, DrawEndurance> = {};
  for (const draw of caseDraws(layer, caseCuts, stoppedParts)) {
    const ways = waysOf(layer, draw.need, stoppedParts, makers);
    const demand = drawDemand(draw, caseCuts);
    // The device-days of each day that the higher draws leave to this draw, by the key of the device.
    const room = new Map([...devices].map(([key, count]) => [key, Math.max(0, count - (used.get(key) ?? 0))] as const));
    const closure = inputClosure(ways);
    // The converters that the draw can use: the converters that give its need, and the makers of its inputs through each chain.
    const reach = new Set([...ways.converters, ...[...closure].flatMap((resource) => makers.get(resource) ?? [])]);
    // The take of `days` days of the need from `stock`, with the device-days of those days from the day `at`.
    const after = (stock: ReadonlyMap<string, number>, days: number, at = 0): { left: Map<string, number>; short: number } => {
      const tried = new Map(stock);
      for (const [key, free] of room) tried.set(RUNS + key, free * shareAt(key, at) * days);
      return { left: tried, short: take(tried, ways, days * demand) };
    };
    // The days of one span from `stock`, `limit` days or less. `bound` is an upper limit of the need that the stock gives.
    const span = (stock: ReadonlyMap<string, number>, limit: number, bound: number, at = 0): { days: number; left: Map<string, number> } => {
      const fit = largestFit(Math.min(limit, bound / demand), (days) => {
        const tried = after(stock, days, at);
        return { short: tried.short, need: days * demand, value: tried.left };
      });
      return { days: fit.x, left: fit.value ?? after(stock, fit.x, at).left };
    };
    // With two limited converters of one device, the shortfall of the take order can decrease when the days increase.
    // For such a draw, a linear program gives the best share of the device-days and of the stocks.
    const shares = sharesDevice(reach);
    // A draw that can take a store with a charge gets the same programs, with the rest that the higher draws leave (M2-solar-charge-sweep).
    const charging = [...closure].some((resource) => chargedResources.has(resource));
    if ((shares || charging) && seasonal) {
      const lots = later.map((lot) => ({ resource: lot.resource, day: lot.day, spoils: lot.spoils, amount: lot.amount }));
      const held = seasonDraw(layer, stoppedParts, caseCuts, draw, resourcesOnly(before), lots, horizon, room, begin, capacities, rests);
      needs[draw.need] = held.need;
      for (const [key, each] of held.perDay) used.set(key, (used.get(key) ?? 0) + each);
      for (const [resource, rest] of held.rests) rests.set(resource, rest);
      before = held.stock;
      for (const [index, amount] of held.lots.entries()) (later[index] as { amount: number }).amount = amount;
      continue;
    }
    const share = shares ? bestShare({ draw, stock: before, room, direct: ways.direct, converters: ways.converters, makers: [...reach].filter((converter) => !ways.converters.includes(converter)), demand }) : undefined;
    let low: number;
    let left: Map<string, number>;
    // The stocks at the end of the sweep, and the stocks that came in it: the stocks before the draw and the harvests.
    let final: Map<string, number>;
    const came = new Map(before);
    // The amount of each resource that spoils in the sweep of the draw (M2-grow-seed).
    const lost = new Map<string, number>();
    // The ledger of the sweep of a season (M2-grow-seed): a lot for each stock before the draw, then each harvest that arrives.
    const pool = [...before].map(([resource, amount]) => storeLot(resource, amount));
    const arrived: { readonly lot: Lot; readonly harvest: (typeof later)[number] }[] = [];
    const again: { from: number; to: number }[] = [];
    let atHorizon = false;
    // The device-days of each day that the draw uses, the most of each span, by the key of the device. With shares
    // `monthly`, a span gives `free` times its share, and the use counts as its part of that share (M2-solar). Thus a
    // draw that uses all the device-days of a dark month keeps all the device-days of each month. This is the safe side.
    const perDay = new Map<string, number>();
    const count = (spanLeft: ReadonlyMap<string, number>, days: number, at = 0): void => {
      if (days > 0) for (const [key, free] of room) {
        const share = shareAt(key, at);
        if (!(share > 0)) continue;
        const each = (free * share * days - (spanLeft.get(RUNS + key) ?? 0)) / days / share;
        perDay.set(key, perDay.has(key) ? Math.max(perDay.get(key)!, each) : each);
      }
    };
    // The length and the first day of the span of the first stop, for the limits of the runs.
    let spanDays: number;
    let spanAt = 0;
    if (share !== undefined) {
      low = share.days;
      spanDays = low;
      left = new Map(before);
      for (const [resource, amount] of share.taken) left.set(resource, Math.max(0, (left.get(resource) ?? 0) - amount));
      for (const [key, free] of room) left.set(RUNS + key, Math.max(0, free * low - (share.used.get(key) ?? 0)));
      final = left;
      count(left, low);
    } else if (later.length === 0 && !seasonal) {
      // The upper limit: the days that the draw holds when it takes all the stores itself. `largestFit` finds the days below it.
      ({ days: low, left } = span(before, Infinity, capacity(start, ways)));
      spanDays = low;
      final = left;
      count(left, low);
    } else {
      // The sweep from harvest to harvest (M2-grow). In each span, the draw takes from the stocks of the span, first
      // expiring first out. A span ends at the next harvest, at the next spoil day of a lot (M2-grow-seed) or at the
      // horizon. After a stop, the draw holds again from the next harvest that feeds it.
      let stock: Map<string, number> = new Map(before);
      let next = 0;
      let at = 0;
      let first: { days: number; left: Map<string, number>; spanDays: number; spanAt: number } | undefined;
      let resumed = 0;
      // The harvests arrive on their days, and then the rest of each lot spoils on its spoil day. During a stop, the
      // draw takes nothing, thus a lot that arrives and spoils in the stop is lost in full.
      const advance = (): void => {
        while (next < later.length && later[next]!.day <= at) {
          const harvest = later[next]!;
          const lot: Lot = { resource: harvest.resource, day: harvest.day, spoils: harvest.spoils, left: harvest.amount, lost: 0 };
          pool.push(lot);
          arrived.push({ lot, harvest });
          stock.set(lot.resource, (stock.get(lot.resource) ?? 0) + lot.left);
          came.set(lot.resource, (came.get(lot.resource) ?? 0) + lot.left);
          next += 1;
        }
        for (const lot of pool) {
          if (!(lot.left > 0) || lot.spoils > at) continue;
          stock.set(lot.resource, Math.max(0, (stock.get(lot.resource) ?? 0) - lot.left));
          lost.set(lot.resource, (lost.get(lot.resource) ?? 0) + lot.left);
          lot.lost += lot.left;
          lot.left = 0;
        }
      };
      advance();
      for (;;) {
        const spoil = Math.min(...pool.filter((lot) => lot.left > 0).map((lot) => lot.spoils));
        const end = Math.min(next < later.length ? later[next]!.day : Infinity, spoil, horizon, nextMonth(at));
        const part = span(stock, end - at, capacity(stock, ways, shareAt, at), at);
        count(part.left, part.days, at);
        const rest = resourcesOnly(part.left);
        useLots(pool, stock, rest);
        stock = rest;
        const stop = at + part.days;
        if (part.days < end - at) {
          if (first === undefined) first = { days: stop, left: part.left, spanDays: part.days, spanAt: at };
          else if (stop > resumed) again.push({ from: resumed, to: stop });
          // After a stop, the draw holds again from the next harvest, or from the start of the next month (M2-solar).
          const resume = Math.min(next < later.length ? later[next]!.day : Infinity, nextMonth(at));
          if (!(resume < horizon)) break;
          at = resume;
          resumed = at;
        } else {
          at = end;
          if (at >= horizon) {
            if (first === undefined) atHorizon = true;
            else again.push({ from: resumed, to: horizon });
            break;
          }
        }
        advance();
      }
      low = first?.days ?? horizon;
      left = first?.left ?? stock;
      spanDays = first?.spanDays ?? horizon;
      spanAt = first?.spanAt ?? 0;
      final = stock;
    }
    // The binding resources are of the stores only: a used-up limit of runs is in `capped`, not here.
    const stores = resourcesOnly(left);
    const binding = atHorizon
      ? []
      : [...closure]
          .filter((resource) => !makers.has(resource) || stocked.has(resource))
          .filter((resource) => mostResource(stores, makers, resource, NO_PATH) <= USED_UP * Math.max(1, start.get(resource) ?? 0))
          .sort();
    const takes: Record<string, number> = {};
    for (const [resource, amount] of came) {
      const taken = amount - (final.get(resource) ?? 0) - (lost.get(resource) ?? 0);
      if (taken > 0) takes[resource] = taken;
    }
    const spoiled = Object.fromEntries([...lost].filter(([, amount]) => amount > 0));
    // A limit stops the draw when its limit gives the converter no runs left, and its inputs give more runs.
    // The runs left are the device-days left times `perDay`. Thus a limit of 0 stops the draw, also with its device-days left.
    const runsLeft = (converter: Converter): number => (daysLeft(left, converter) ?? 0) * (converter.perDay ?? 0);
    const runsGiven = (converter: Converter): number => (devices.get(deviceKey(converter)) ?? 1) * shareAt(deviceKey(converter), spanAt) * (converter.perDay ?? 0) * spanDays;
    const capped = atHorizon
      ? []
      : limited
          .filter((converter) => reach.has(converter))
          .filter((converter) => runsLeft(converter) <= USED_UP * Math.max(1, runsGiven(converter)))
          .filter((converter) => mostRuns(stores, makers, converter, NO_PATH) > USED_UP)
          .map((converter) => converter.id)
          .sort();
    needs[draw.need] = {
      days: low,
      binding,
      takes,
      ...(capped.length === 0 ? {} : { capped }),
      ...(atHorizon ? { atHorizon: true as const } : {}),
      ...(again.length === 0 ? {} : { again }),
      ...(Object.keys(spoiled).length === 0 ? {} : { spoiled }),
    };
    // The device-days of each day of this draw count against each lower draw, for all of its days.
    for (const [key, each] of perDay) used.set(key, (used.get(key) ?? 0) + each);
    if (later.length === 0 && !seasonal) {
      before = resourcesOnly(final);
      continue;
    }
    // The lower draws get the rest of each lot after the takes of this draw. A lower draw reads the spoil of each lot
    // again, thus the spoiled rest of a lot is a part of its rest. With no spoil day, the takes come from the earliest
    // stocks: the stocks before the draw, then each harvest in the order of its day.
    for (const lot of pool) if (lot.day === -Infinity) before.set(lot.resource, lot.left);
    for (const { lot, harvest } of arrived) harvest.amount = lot.left + lot.lost;
  }
  return { case: caseCuts.case, at: options.at, needs, ...(harvests.length === 0 ? {} : { harvests }) };
}

/** This function gives the horizon of a layer with a season, or throws a `RangeError` for a horizon that is not more than 0. */
function seasonHorizon(horizon: number | undefined): number {
  const value = horizon ?? SEASON_HORIZON_DAYS;
  if (!(value > 0) || !Number.isFinite(value)) throw new RangeError(`The horizon ${String(horizon)} is not a number of days more than 0.`);
  return value;
}

/** This function tells if two converters of `reach` with a limit `perDay` more than 0 share one device. */
function sharesDevice(reach: ReadonlySet<Converter>): boolean {
  const seen = new Set<string>();
  for (const converter of reach) {
    if (converter.perDay === undefined || !(converter.perDay > 0)) continue;
    const key = deviceKey(converter);
    if (seen.has(key)) return true;
    seen.add(key);
  }
  return false;
}

/**
 * This function gives an upper limit of a need that the stores give with no other draw, through each chain. A source
 * (M2-solar) with a share more than 0 gives no upper limit, thus the limit is Infinity. The span of the sweep is finite.
 */
function capacity(start: ReadonlyMap<string, number>, ways: Ways, shareAt?: (key: string, at: number) => number, at = 0): number {
  for (const converter of ways.open) if ((shareAt === undefined ? 1 : shareAt(deviceKey(converter), at)) > 0) return Infinity;
  let total = 0;
  for (const use of ways.direct) total += mostResource(start, ways.makers, use.resource, NO_PATH) * use.amount;
  for (const converter of ways.converters) total += mostRuns(start, ways.makers, converter, NO_PATH) * converter.gives.amount;
  return total;
}
