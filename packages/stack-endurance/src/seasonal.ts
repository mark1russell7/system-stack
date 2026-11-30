import { type Objective, solveLexicographic } from "@mark1russell7/linear";
import { add, div, equals, mul, neg, ONE, type Rational, sign, sub, toNumber, ZERO } from "@mark1russell7/rational";
import { monthEdges, monthOf } from "./calendar.ts";
import { deviceKey, giftResource, isSource, monthlyShares, shareOf } from "./converter.ts";
import { drawDemand, type HarvestLot, type SeasonSupply } from "./supply.ts";
import type { CaseCuts, Converter, Draw, DrawEndurance, EnduranceLayer, IsoDate } from "./layer.ts";
import { type CaseParts, caseParts, deviceUse, drawBlock, type DrawBlock, fewestRow, partsOf, Program, reachOf, valueAt } from "./program.ts";
import { addTo, dense, exact, type Row } from "./rows.ts";

// The linear programs of a case with a season (M2-grow-share): the best endurance and the joint days with harvests.
// The days go in segments. A segment ends at each harvest day, at each spoil day and at the horizon. In a segment,
// no lot comes and no lot spoils, so the programs over the totals of a segment are exact. The root entry does not give them.
// With shares `monthly` (M2-solar), a segment also ends at the start of each month, so the device-days of a segment are exact too.

/** A lot of the programs: a store (day 0, no spoil day) or the rest of a harvest after the sowings. */
export interface PlanLot {
  readonly resource: string;
  readonly day: number;
  readonly spoils: number;
  readonly amount: Rational;
  /** The index of a harvest lot in the lots of the supply (`SeasonSupply.lots`). A store lot has none. */
  readonly origin?: number;
}

/** The parts of the programs of a case with a season. */
export interface SeasonPlan {
  /** The parts of the case. The stock of each resource is the stores after the sowings plus the harvests. */
  readonly parts: CaseParts;
  readonly caseCuts: CaseCuts;
  /** The draws whose supply stops, in the order of `caseDraws`. */
  readonly draws: readonly Draw[];
  /** The count of devices of each key. */
  readonly devices: ReadonlyMap<string, number>;
  readonly lots: readonly PlanLot[];
  /** The ends of the segments: 0, each harvest day and each spoil day in the horizon, and the horizon. With shares, also the start of each month. */
  readonly edges: readonly number[];
  /** The shares `monthly` of each device key (M2-solar). A key with no shares has the share 1 in each month. */
  readonly shares: ReadonlyMap<string, readonly number[]>;
  /** The month of each segment, 0 for January. */
  readonly months: readonly number[];
  /** The stores with a capacity that a source charges (M2-solar-charge), in the order of their resources. */
  readonly charges: readonly PlanCharge[];
}

/** A resource whose stores have a capacity, with the sources that charge it (M2-solar-charge). */
export interface PlanCharge {
  readonly resource: string;
  /** The sum of the capacities of the stores of the resource. */
  readonly capacity: Rational;
  /** The lot of the stores of the resource. Its amount is the level on day 0, and it can be 0. */
  readonly lot: PlanLot;
  /** The sources that give the resource: converters with a limit `perDay` and no inputs. */
  readonly sources: readonly Converter[];
  /** The right side of the takes of each segment (M2-solar-charge-sweep). The takes can be this much more than the level that the plan adds before the segment. */
  readonly take: readonly Rational[];
  /** The right side of the charge of each segment: the most that it can be, plus the level that the plan adds before it. */
  readonly fill: readonly Rational[];
  /** True if the higher draws of the sweep give the rest. Then two more rows keep the takes and the charges of the higher draws possible after the last cell. */
  readonly higher: boolean;
}

/**
 * The rest of a store with a capacity that the higher draws of the sweep of `enduranceOf` leave in a span of days (M2-solar-charge-sweep).
 * The takes of a lower draw in the span can be `take` more than the level that the lower draw adds before the span.
 * The charge of a lower draw in the span can be `fill` less that level.
 */
export interface ChargeRest {
  readonly from: number;
  readonly to: number;
  /** The level at the start of the span, less the takes of the higher draws in the span. */
  readonly take: Rational;
  /** The capacity, less the level at the start of the span and the charges of the higher draws in the span. */
  readonly fill: Rational;
}

/** This function gives the least of a list of rationals, or `none` for an empty list. */
function leastOf(values: readonly Rational[], none: Rational): Rational {
  let low: Rational | undefined;
  for (const value of values) if (low === undefined || sign(sub(value, low)) < 0) low = value;
  return low ?? none;
}

/**
 * This function gives the capacity of each resource whose stores have a capacity (M2-solar-charge). A store whose part is
 * in `stoppedParts` has no capacity. A store with a due date has no charge: the gate refuses a capacity with a due date.
 */
export function storeCapacities(layer: EnduranceLayer, stoppedParts: ReadonlySet<string>): Map<string, number> {
  const out = new Map<string, number>();
  for (const store of layer.stores) {
    if (store.capacity === undefined || store.due !== undefined) continue;
    if (store.part !== undefined && stoppedParts.has(store.part)) continue;
    out.set(store.resource, (out.get(store.resource) ?? 0) + store.capacity);
  }
  return out;
}

/**
 * This function gives the parts of the programs of a case with a season. `parts` are the parts of the case with the
 * stock after the sowings (`seasonSupply`).
 *
 * @param rests - The rest of each store with a capacity that the higher draws of the sweep leave (M2-solar-charge-sweep).
 *   A segment gets the least rest of the spans that it touches. This is the safe side.
 */
export function seasonPlan(
  supply: SeasonSupply,
  parts: CaseParts,
  caseCuts: CaseCuts,
  draws: readonly Draw[],
  devices: ReadonlyMap<string, number>,
  capacities: ReadonlyMap<string, number> = new Map(),
  rests: ReadonlyMap<string, readonly ChargeRest[]> = new Map(),
): SeasonPlan {
  const total = new Map(supply.stock);
  const harvests = supply.lots.map((lot, origin) => ({ ...lot, origin })).filter((lot) => parts.resources.has(lot.resource));
  for (const lot of harvests) total.set(lot.resource, (total.get(lot.resource) ?? 0) + lot.amount);
  const found = partsOf(total, parts.direct, parts.cooks, parts.makers);
  // A store with a capacity that a source charges has a lot, also when it is empty (M2-solar-charge).
  const sourcesOf = (resource: string): Converter[] => found.makers.filter((maker) => isSource(maker) && giftResource(maker) === resource);
  const charged = [...capacities.keys()].filter((resource) => found.resources.has(resource) && sourcesOf(resource).length > 0).sort();
  const all: CaseParts = { ...found, stocked: [...new Set([...found.stocked, ...charged])].sort() };
  const storeLot = (resource: string): PlanLot => ({ resource, day: 0, spoils: Infinity, amount: exact(supply.stock.get(resource) ?? 0) });
  const lots: PlanLot[] = [
    ...all.stocked.filter((resource) => (supply.stock.get(resource) ?? 0) > 0 || charged.includes(resource)).map(storeLot),
    ...harvests.map((lot) => ({ resource: lot.resource, day: Math.max(0, lot.day), spoils: lot.spoils, amount: exact(lot.amount), origin: lot.origin })),
  ];
  const inside = (day: number): boolean => day > 0 && day < supply.horizon;
  const shares = monthlyShares([...all.cooks, ...all.makers]);
  const months = shares.size === 0 ? [] : monthEdges(supply.start, supply.horizon);
  const edges = [...new Set([0, supply.horizon, ...months, ...lots.flatMap((lot) => [lot.day, lot.spoils]).filter(inside)])].sort((a, b) => a - b);
  const charges = charged.map((resource): PlanCharge => {
    const lot = lots.find((item) => item.resource === resource && item.origin === undefined) as PlanLot;
    // The gate keeps the amount within the capacity. The largest of the two keeps the program feasible when it does not.
    const capacity = exact(Math.max(capacities.get(resource) ?? 0, toNumber(lot.amount)));
    const rest = rests.get(resource) ?? [];
    const spans = edges.slice(0, -1).map((from, index) => rest.filter((item) => item.from < (edges[index + 1] ?? Infinity) && item.to > from));
    const take = spans.map((list) => leastOf(list.map((item) => item.take), lot.amount));
    const fill = spans.map((list) => leastOf(list.map((item) => item.fill), sub(capacity, lot.amount)));
    return { resource, capacity, lot, sources: sourcesOf(resource), take, fill, higher: rest.length > 0 };
  });
  const monthOfSegment = edges.slice(0, -1).map((edge) => (shares.size === 0 ? 0 : monthOf(supply.start, edge)));
  return { parts: all, caseCuts, draws, devices, lots, edges, shares, months: monthOfSegment, charges };
}

/** The first stop of a draw whose days are fixed. */
export interface FixedStop {
  /** The days to the first stop. */
  readonly stop: Rational;
  /** The index of the segment of the stop. */
  readonly segment: number;
  /** The device-days of each day that the draw keeps in each segment to its stop. The keys are the index of the segment, then the key of the device. */
  readonly keep: ReadonlyMap<number, ReadonlyMap<string, Rational>>;
  readonly atHorizon: boolean;
  readonly capped: readonly string[];
}

/** The columns of one draw in one segment. */
interface Cell {
  readonly draw: Draw;
  readonly segment: number;
  readonly block: DrawBlock;
  /** The fed days of the cell in its segment: a constant, or the index of a column. */
  readonly fed: Rational | number;
  /** The column of the take of each lot that the cell can take. */
  readonly takes: ReadonlyMap<PlanLot, number>;
}

/** The device-days of the open cells of one segment for one device. */
interface Shared {
  readonly row: Row;
  readonly room: Rational;
  readonly converters: readonly Converter[];
}

/** A program of one step, with the indexes of its parts. */
interface Step {
  readonly program: Program;
  /** The column of the common days of the open draws to their first stop. */
  readonly t: number;
  readonly cells: readonly Cell[];
  /** The row `fed - (t - edge) >= 0` of each open draw in the segment of the stop, by the code of its need. */
  readonly floors: ReadonlyMap<string, number>;
  /** The device-days of the open cells of each segment to the stop, by the index of the segment, then the key of the device. */
  readonly shared: ReadonlyMap<number, ReadonlyMap<string, Shared>>;
  /** The index of the segment of the stop. */
  readonly segment: number;
  /** The charge columns of the step (M2-solar-charge). */
  readonly charges: Charges;
}

const edgeOf = (plan: SeasonPlan, index: number): Rational => exact(plan.edges[index] ?? 0);
const lengthOf = (plan: SeasonPlan, index: number): Rational => sub(edgeOf(plan, index + 1), edgeOf(plan, index));
const segmentsOf = (plan: SeasonPlan): number => plan.edges.length - 1;

/** This function gives the fed days of a fixed draw in a segment. It is all of a segment before the stop, the part to the stop, then 0. */
function fixedFed(plan: SeasonPlan, fix: FixedStop, segment: number): Rational {
  if (segment < fix.segment) return lengthOf(plan, segment);
  if (segment === fix.segment) return sub(fix.stop, edgeOf(plan, segment));
  return ZERO;
}

/**
 * This function adds the columns of one draw in one segment. The gifts of the need are not less than the demand times the fed days.
 * The share of each stock is the sum of the takes of the lots that are ready and not spoiled in the whole segment.
 */
function addCell(program: Program, plan: SeasonPlan, draw: Draw, segment: number, fed: Rational | number): Cell {
  const block = drawBlock(program, plan.parts, draw);
  const demand = exact(drawDemand(draw, plan.caseCuts));
  const need: Row = new Map(block.gifts);
  if (typeof fed === "number") {
    addTo(need, fed, neg(demand));
    program.push(need, ">=", ZERO);
  } else program.push(need, ">=", mul(demand, fed));
  const from = plan.edges[segment] ?? 0;
  const to = plan.edges[segment + 1] ?? Infinity;
  const takes = new Map<PlanLot, number>();
  for (const [resource, share] of block.shares) {
    const row: Row = new Map([[share, ONE]]);
    for (const lot of plan.lots) {
      if (lot.resource !== resource || lot.day > from || lot.spoils < to) continue;
      const column = program.next();
      takes.set(lot, column);
      addTo(row, column, neg(ONE));
    }
    program.push(row, "=", ZERO);
  }
  return { draw, segment, block, fed, takes };
}

/** This function adds the row of each lot: the takes of all the cells are not more than its amount. The rows of `addCharges` cover the lot of a charge. */
function lotRows(program: Program, plan: SeasonPlan, cells: readonly Cell[]): void {
  const charged = new Set(plan.charges.map((charge) => charge.lot));
  for (const lot of plan.lots) {
    if (charged.has(lot)) continue;
    const row: Row = new Map();
    for (const cell of cells) {
      const column = cell.takes.get(lot);
      if (column !== undefined) addTo(row, column, ONE);
    }
    if (row.size > 0) program.push(row, "<=", lot.amount);
  }
}

/** The charge columns of a program (M2-solar-charge). */
interface Charges {
  /** The pairs of a source and its charge column in each segment, for the rows of the device-days. */
  readonly pairs: ReadonlyMap<number, readonly (readonly [Converter, number])[]>;
  /** The gift of all the charges of each resource, as a row. */
  readonly gifts: ReadonlyMap<string, Row>;
  /** The gift of the charge of each resource in each segment before `through`, as a row (M2-solar-charge-sweep). */
  readonly segments: ReadonlyMap<string, readonly Row[]>;
}

/**
 * This function adds the charge of each store with a capacity in the segments before `through` (M2-solar-charge).
 * Each source has one charge column in each segment before the last one: no take of the program uses the charge of the last one.
 * The level at the start of a segment is the amount of the lot plus the charges of the segments before it, less their takes.
 * - The takes of a segment are not more than the level at its start.
 * - The level at the start of a segment plus its charge is not more than the capacity.
 * Thus each order of the takes and the charges in a segment is a plan. The caller adds the charge columns to the rows of the device-days.
 *
 * With no higher draws, the right side of the takes is the amount of the lot. The right side of the charge is the capacity less that amount.
 * With higher draws (M2-solar-charge-sweep), the right sides are the rest that they leave (`PlanCharge.take` and `fill`).
 * Then each segment has the row of its charge, and two more rows keep the level after `through` in the rest of the later segments.
 */
function addCharges(program: Program, plan: SeasonPlan, cells: readonly Cell[], through: number): Charges {
  const pairs = new Map<number, [Converter, number][]>();
  const gifts = new Map<string, Row>();
  const segments = new Map<string, Row[]>();
  for (const charge of plan.charges) {
    // The level at the start of the segment that the draws of the plan add.
    const level: Row = new Map();
    const given: Row = new Map();
    const each: Row[] = [];
    gifts.set(charge.resource, given);
    segments.set(charge.resource, each);
    for (let segment = 0; segment < through; segment += 1) {
      const takes: Row = new Map();
      for (const cell of cells) {
        const column = cell.segment === segment ? cell.takes.get(charge.lot) : undefined;
        if (column !== undefined) addTo(takes, column, ONE);
      }
      const most: Row = new Map(takes);
      for (const [column, value] of level) addTo(most, column, neg(value));
      program.push(most, "<=", charge.take[segment] ?? charge.lot.amount);
      const full: Row = new Map(level);
      const own: Row = new Map();
      each.push(own);
      if (segment + 1 < through) {
        for (const source of charge.sources) {
          const column = program.next();
          pairs.set(segment, [...(pairs.get(segment) ?? []), [source, column]]);
          const amount = exact(source.gives.amount);
          addTo(full, column, amount);
          addTo(level, column, amount);
          addTo(given, column, amount);
          addTo(own, column, amount);
        }
        program.push(full, "<=", charge.fill[segment] ?? sub(charge.capacity, charge.lot.amount));
      } else if (charge.higher) program.push(full, "<=", charge.fill[segment] ?? ZERO);
      for (const [column, value] of takes) addTo(level, column, neg(value));
    }
    if (charge.higher && through < segmentsOf(plan)) {
      // After `through`, the plan has no takes and no charge. Its level must keep the takes and the charges of the higher draws possible.
      const less: Row = new Map();
      for (const [column, value] of level) addTo(less, column, neg(value));
      program.push(less, "<=", leastOf(charge.take.slice(through), ZERO));
      program.push(new Map(level), "<=", leastOf(charge.fill.slice(through), ZERO));
    }
  }
  return { pairs, gifts, segments };
}

/**
 * This function gives the most charge, the earliest first, as an objective (M2-solar-charge-sweep). The weight of the charge of
 * a segment is the days from its start to the horizon. Thus the store keeps the highest level that it can for the lower draws.
 */
function mostCharge(plan: SeasonPlan, charges: Charges, count: number): Objective {
  const most: Row = new Map();
  const horizon = edgeOf(plan, segmentsOf(plan));
  for (const rows of charges.segments.values()) {
    rows.forEach((row, segment) => {
      for (const [column, value] of row) addTo(most, column, mul(value, sub(horizon, edgeOf(plan, segment))));
    });
  }
  return { sense: "max", coefficients: dense(most, count) };
}

/**
 * This function gives the rest of each store with a capacity in each segment (M2-solar-charge-sweep). It is the rest that the
 * draws of a plan and the higher draws leave. The takes and the charges of the plan come out of the rest that the plan got.
 */
function restsOf(plan: SeasonPlan, cells: readonly Cell[], x: readonly Rational[], charges: Charges): Map<string, ChargeRest[]> {
  const out = new Map<string, ChargeRest[]>();
  for (const charge of plan.charges) {
    const rows = charges.segments.get(charge.resource) ?? [];
    // The level that the draws of the plan add before the segment.
    let added = ZERO;
    const list: ChargeRest[] = [];
    for (let segment = 0; segment < segmentsOf(plan); segment += 1) {
      let taken = ZERO;
      for (const cell of cells) if (cell.segment === segment) taken = add(taken, x[cell.takes.get(charge.lot) ?? -1] ?? ZERO);
      const row = rows[segment];
      const given = row === undefined ? ZERO : valueAt(row, x);
      const take = add(sub(charge.take[segment] ?? charge.lot.amount, taken), added);
      const fill = sub(sub(charge.fill[segment] ?? ZERO, given), added);
      list.push({ from: plan.edges[segment] ?? 0, to: plan.edges[segment + 1] ?? 0, take, fill });
      added = add(added, sub(given, taken));
    }
    out.set(charge.resource, list);
  }
  return out;
}

/**
 * This function gives the most device-days of one day that the charges of a plan use, by the key of the device (M2-solar-charge-sweep).
 * The value comes before the shares `monthly`. The charge of a segment can come in equal parts on each of its days.
 */
function chargeDaysOf(plan: SeasonPlan, charges: Charges, x: readonly Rational[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const [segment, list] of charges.pairs) {
    const length = toNumber(lengthOf(plan, segment));
    if (!(length > 0)) continue;
    for (const [key, limit] of deviceUse(list).limits) {
      const share = shareIn(plan, segment, key);
      if (share > 0) out.set(key, Math.max(out.get(key) ?? 0, toNumber(valueAt(limit.row, x)) / length / share));
    }
  }
  return out;
}

/**
 * This function adds the cells of the fixed draws. Each one is fed to its first stop, and its runs use the device-days of each day
 * that it keeps. It gives the device-days of each day that the fixed draws keep, by the index of the segment, then the key.
 */
function addFixed(program: Program, plan: SeasonPlan, fixed: ReadonlyMap<string, FixedStop>, cells: Cell[]): Map<number, Map<string, Rational>> {
  const kept = new Map<number, Map<string, Rational>>();
  for (const draw of plan.draws) {
    const fix = fixed.get(draw.need);
    if (fix === undefined) continue;
    for (let segment = 0; segment <= fix.segment; segment += 1) {
      const fed = fixedFed(plan, fix, segment);
      const keep = fix.keep.get(segment) ?? new Map<string, Rational>();
      // The draw keeps its device-days of each day for the whole segment. This is the safe side, as in `bestEndurance`.
      const into = kept.get(segment) ?? new Map<string, Rational>();
      kept.set(segment, into);
      for (const [key, value] of keep) into.set(key, add(into.get(key) ?? ZERO, value));
      if (sign(fed) <= 0) continue;
      const cell = addCell(program, plan, draw, segment, fed);
      cells.push(cell);
      const { limits, stopped } = deviceUse(cell.block.runs);
      for (const index of stopped) program.push(new Map([[index, ONE]]), "<=", ZERO);
      for (const [key, limit] of limits) program.push(limit.row, "<=", mul(keep.get(key) ?? ZERO, fed));
    }
  }
  return kept;
}

/** The share of the device-days of a key in a segment (M2-solar): its share `monthly` in the month of the segment, or 1. */
function shareIn(plan: SeasonPlan, segment: number, key: string): number {
  return shareOf(plan.shares, key, plan.months[segment] ?? 0);
}

/** This function gives the device-days of each day that the fixed draws leave in a segment: the devices times the share, less the kept device-days. */
function roomOf(plan: SeasonPlan, kept: ReadonlyMap<number, ReadonlyMap<string, Rational>>, segment: number, key: string, devices: number): Rational {
  const left = sub(mul(exact(plan.devices.get(key) ?? devices), exact(shareIn(plan, segment, key))), kept.get(segment)?.get(key) ?? ZERO);
  return sign(left) > 0 ? left : ZERO;
}

/**
 * This function gives the program of one step with the stop of the open draws in segment `segment`. The open draws are fed in
 * each segment before it. In it, each one is fed for `t - edge` days or more, and their runs share the device-days that
 * the fixed draws leave, for `t - edge` days. This is the safe side, as in `bestEndurance`.
 */
function buildStep(plan: SeasonPlan, fixed: ReadonlyMap<string, FixedStop>, open: readonly Draw[], segment: number): Step {
  const program = new Program();
  const t = program.next();
  program.push(new Map([[t, ONE]]), "<=", edgeOf(plan, segment + 1));
  const cells: Cell[] = [];
  const kept = addFixed(program, plan, fixed, cells);
  const opened = new Set(open.map((draw) => draw.need));
  const floors = new Map<string, number>();
  for (const draw of plan.draws) {
    if (!opened.has(draw.need)) continue;
    for (let index = 0; index < segment; index += 1) cells.push(addCell(program, plan, draw, index, lengthOf(plan, index)));
    const fed = program.next();
    program.push(new Map([[fed, ONE]]), "<=", lengthOf(plan, segment));
    floors.set(draw.need, program.push(new Map([[fed, ONE], [t, neg(ONE)]]), ">=", neg(edgeOf(plan, segment))));
    cells.push(addCell(program, plan, draw, segment, fed));
  }
  const charges = addCharges(program, plan, cells, segment + 1);
  const shared = new Map<number, Map<string, Shared>>();
  for (let index = 0; index <= segment; index += 1) {
    const runs = cells.filter((cell) => cell.segment === index && opened.has(cell.draw.need)).flatMap((cell) => [...cell.block.runs]);
    const { limits, stopped } = deviceUse([...runs, ...(charges.pairs.get(index) ?? [])]);
    for (const column of stopped) program.push(new Map([[column, ONE]]), "<=", ZERO);
    const bySegment = new Map<string, Shared>();
    shared.set(index, bySegment);
    for (const [key, limit] of limits) {
      const room = roomOf(plan, kept, index, key, limit.devices);
      bySegment.set(key, { row: limit.row, room, converters: limit.converters });
      const row: Row = new Map(limit.row);
      if (index < segment) program.push(row, "<=", mul(room, lengthOf(plan, index)));
      else {
        addTo(row, t, neg(room));
        program.push(row, "<=", neg(mul(room, edgeOf(plan, segment))));
      }
    }
  }
  lotRows(program, plan, cells);
  return { program, t, cells, floors, shared, segment, charges };
}

/** The first stop of a set of open draws: the step, its solution and the days. */
export interface Stop {
  readonly step: Step;
  readonly x: readonly Rational[];
  /** The dual value of each row of the first objective. */
  readonly dual: readonly Rational[];
  readonly days: Rational;
  readonly atHorizon: boolean;
}

/**
 * This function gives the largest common first stop of the open draws, with the fixed draws at their stops. The days to
 * a first stop are not a linear function of the takes, so the function tries the segments in order. When the days reach
 * the end of a segment, it tries the next segment. The days of the last step are exact.
 * After the largest days, the step takes the objectives of `tail`.
 */
export function firstStop(plan: SeasonPlan, fixed: ReadonlyMap<string, FixedStop>, open: readonly Draw[], tail: (step: Step) => Objective[] = () => []): Stop {
  const segments = segmentsOf(plan);
  for (let segment = 0; segment < segments; segment += 1) {
    const step = buildStep(plan, fixed, open, segment);
    const most: Objective = { sense: "max", coefficients: dense(new Map([[step.t, ONE]]), step.program.count) };
    const solved = solveLexicographic(step.program.constraints(), [most]);
    if (solved.status !== "optimal") throw new Error("The step of a season has no optimum. The point of the stop of the last segment is a point of it.");
    const days = solved.values[0] ?? ZERO;
    const end = edgeOf(plan, segment + 1);
    if (segment + 1 < segments && equals(days, end)) continue;
    // The later objectives keep the days of the first objective as a row. This is the row that solveLexicographic adds, thus
    // the program does not solve the first objective again (M2-sweep-speed).
    // With two later objectives, the second one starts from the optimal basis of the first one (M2-linear-warm-start).
    const later = tail(step);
    const full = later.length === 0 ? solved : solveLexicographic([...step.program.constraints(), { coefficients: most.coefficients, relation: "=", rhs: days }], later, { warm: true });
    if (full.status !== "optimal") throw new Error("The step of a season has no optimum for its later objectives.");
    const first = solved.stages[0]?.result;
    return { step, x: full.x, dual: first?.status === "optimal" ? first.dual : [], days, atHorizon: segment + 1 === segments && equals(days, end) };
  }
  throw new Error("A season plan has no segment.");
}

/** This function gives the fewest device-days of the runs of the open cells of a step, as an objective. */
export function fewestOpen(step: Step, open: ReadonlySet<string>): Objective {
  return { sense: "min", coefficients: dense(fewestRow(step.cells.filter((cell) => open.has(cell.draw.need)).flatMap((cell) => [...cell.block.runs])), step.program.count) };
}

/** This function gives the smallest sum of the shares of the stocks, each over the total of its lots, as an objective. */
export function leastShares(plan: SeasonPlan, cells: readonly Cell[], count: number): Objective {
  const least: Row = new Map();
  // The stock of an empty store with a charge is 0 (M2-solar-charge). Its weight is 1.
  const weight = (resource: string): Rational => div(ONE, exact((plan.parts.stock.get(resource) ?? 0) > 0 ? (plan.parts.stock.get(resource) as number) : 1));
  for (const cell of cells) for (const [resource, index] of cell.block.shares) addTo(least, index, weight(resource));
  return { sense: "min", coefficients: dense(least, count) };
}

/** This function fixes the open draws of `done` at the stop: the device-days of each day that they keep, and their capped converters. */
export function fixStops(plan: SeasonPlan, stop: Stop, done: readonly Draw[], fixed: Map<string, FixedStop>): void {
  const { step, x, days } = stop;
  const fedIn = (segment: number): Rational => (segment < step.segment ? lengthOf(plan, segment) : sub(days, edgeOf(plan, step.segment)));
  const full = new Set<string>();
  for (const [segment, bySegment] of step.shared) {
    for (const [key, limit] of bySegment) if (equals(valueAt(limit.row, x), mul(limit.room, fedIn(segment)))) full.add(`${String(segment)}\u0000${key}`);
  }
  for (const draw of done) {
    const keep = new Map<number, Map<string, Rational>>();
    const used = new Set<Converter>();
    for (const cell of step.cells) {
      if (cell.draw.need !== draw.need) continue;
      const fed = fedIn(cell.segment);
      const bySegment = new Map<string, Rational>();
      keep.set(cell.segment, bySegment);
      for (const [key, limit] of deviceUse(cell.block.runs).limits) {
        bySegment.set(key, sign(fed) > 0 ? div(valueAt(limit.row, x), fed) : ZERO);
        if (full.has(`${String(cell.segment)}\u0000${key}`)) for (const converter of limit.converters) used.add(converter);
      }
    }
    const { reach } = reachOf(plan.parts, new Set([draw.need]));
    const capped = sign(days) > 0 && !stop.atHorizon
      ? [...reach].filter((converter) => converter.perDay !== undefined && (!(converter.perDay > 0) || used.has(converter))).map((converter) => converter.id).sort()
      : [];
    fixed.set(draw.need, { stop: days, segment: step.segment, keep, atHorizon: stop.atHorizon, capped });
  }
}

/** This function gives the sum of the take of each resource of the cells of one need, more than 0 only. */
function takesOf(cells: readonly Cell[], need: string, x: readonly Rational[]): Record<string, number> {
  const sums = new Map<string, Rational>();
  for (const cell of cells) {
    if (cell.draw.need !== need) continue;
    for (const [resource, index] of cell.block.shares) sums.set(resource, add(sums.get(resource) ?? ZERO, x[index] ?? ZERO));
  }
  const out: Record<string, number> = {};
  for (const [resource, value] of [...sums].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) if (sign(value) > 0) out[resource] = toNumber(value);
  return out;
}

/** This function gives the resources of `closure` with a store in the layer whose lots are used up at `x`. They are in the order of their codes. */
export function usedUp(plan: SeasonPlan, cells: readonly Cell[], x: readonly Rational[], closure: ReadonlySet<string>, stored: ReadonlySet<string>, charges?: Charges): string[] {
  return [...closure]
    .filter((resource) => stored.has(resource))
    .filter((resource) => {
      let taken = ZERO;
      // The charges of a store with a capacity add to its lots (M2-solar-charge).
      const given = charges?.gifts.get(resource);
      let amount = given === undefined ? ZERO : valueAt(given, x);
      for (const lot of plan.lots) {
        if (lot.resource !== resource) continue;
        amount = add(amount, lot.amount);
        for (const cell of cells) taken = add(taken, x[cell.takes.get(lot) ?? -1] ?? ZERO);
      }
      return equals(taken, amount);
    })
    .sort();
}

/** This function tells if the cells of two draws or more of `cells` can use the limited device `key`. */
function sharedKey(cells: readonly Cell[], key: string): boolean {
  return new Set(cells.filter((cell) => deviceUse(cell.block.runs).limits.has(key)).map((cell) => cell.draw.need)).size > 1;
}

/** The result of the last program of the best endurance with a season. */
export interface SeasonBest {
  readonly needs: Record<string, DrawEndurance>;
  /** The take of each lot by all the draws. */
  readonly taken: ReadonlyMap<PlanLot, number>;
  /** The most device-days of one day that each draw uses while it is fed, by the code of its need, then the key of the device. */
  readonly perDay: ReadonlyMap<string, ReadonlyMap<string, number>>;
  /** With `fill`, the rest of each store with a capacity that the plan leaves in each segment (M2-solar-charge-sweep). */
  readonly rests?: ReadonlyMap<string, readonly ChargeRest[]> | undefined;
  /** With `fill`, the most device-days of one day that the charges use, by the key of the device, before the shares `monthly`. */
  readonly chargeDays?: ReadonlyMap<string, number> | undefined;
}

/**
 * This function gives the last program of the best endurance with a season. Each draw keeps its first stop. After it, a later
 * harvest can feed the draw again (`again`). The objectives come in this order:
 * - the most fed days after the stops for each level, in the order of the levels.
 * - the earliest fed days.
 * - the smallest sum of the shares of the stocks.
 * - the fewest device-days.
 *
 * In a segment after the stops, the cells of two draws or more that can use one limited device take turns. Their fed days
 * together are not more than the segment, and each one has the device-days of each day that the stops leave. This is the
 * safe side: the cells do not use one device at the same time. Each other cell starts at the start of the segment.
 *
 * @param fill - True for the sweep of `enduranceOf` (M2-solar-charge-sweep). Then the last objective is the most charge, the
 *   earliest first, and the result gives the rest of each store with a capacity. A store with a capacity is binding if the
 *   takes of the segment of the stop use all the level at its start.
 */
export function seasonBest(plan: SeasonPlan, fixed: ReadonlyMap<string, FixedStop>, levels: readonly (readonly Draw[])[], stored: ReadonlySet<string>, fill = false): SeasonBest {
  const program = new Program();
  const cells: Cell[] = [];
  const kept = addFixed(program, plan, fixed, cells);
  const segments = segmentsOf(plan);
  const again = new Map<Cell, number>();
  // The cells that take turns in their segment.
  const taking = new Set<Cell>();
  for (const draw of plan.draws) {
    const fix = fixed.get(draw.need) as FixedStop;
    for (let segment = fix.segment + 1; segment < segments; segment += 1) {
      const fed = program.next();
      program.push(new Map([[fed, ONE]]), "<=", lengthOf(plan, segment));
      const cell = addCell(program, plan, draw, segment, fed);
      cells.push(cell);
      again.set(cell, fed);
    }
  }
  for (let segment = 0; segment < segments; segment += 1) {
    const later = [...again.keys()].filter((cell) => cell.segment === segment);
    const { limits, stopped } = deviceUse(later.flatMap((cell) => [...cell.block.runs]));
    for (const column of stopped) program.push(new Map([[column, ONE]]), "<=", ZERO);
    const turns = new Set(later.filter((cell) => [...deviceUse(cell.block.runs).limits.keys()].some((key) => sharedKey(later, key))));
    if (turns.size > 0) {
      const row: Row = new Map();
      for (const cell of turns) addTo(row, again.get(cell) as number, ONE);
      program.push(row, "<=", lengthOf(plan, segment));
      for (const cell of turns) taking.add(cell);
    }
    for (const [key, limit] of limits) {
      const room = roomOf(plan, kept, segment, key, limit.devices);
      for (const cell of later) {
        const own = deviceUse(cell.block.runs).limits.get(key);
        if (own === undefined) continue;
        const row: Row = new Map(own.row);
        addTo(row, again.get(cell) as number, neg(room));
        program.push(row, "<=", ZERO);
      }
    }
  }
  // The charge of each segment uses the device-days that the cells after the stops leave (M2-solar-charge).
  const charges = addCharges(program, plan, cells, segments);
  for (const [segment, list] of charges.pairs) {
    const later = [...again.keys()].filter((cell) => cell.segment === segment);
    const { limits } = deviceUse([...later.flatMap((cell) => [...cell.block.runs]), ...list]);
    const keys = new Set(list.map(([source]) => deviceKey(source)));
    for (const [key, limit] of limits) if (keys.has(key)) program.push(limit.row, "<=", mul(roomOf(plan, kept, segment, key, limit.devices), lengthOf(plan, segment)));
  }
  lotRows(program, plan, cells);
  const objectives: Objective[] = levels.map((level) => {
    const needs = new Set(level.map((draw) => draw.need));
    const row: Row = new Map();
    for (const [cell, fed] of again) if (needs.has(cell.draw.need)) addTo(row, fed, ONE);
    return { sense: "max", coefficients: dense(row, program.count) };
  });
  // After the fed days of each level, the fed days come as early as they can: the weight of a segment is the days from its start to the horizon.
  const early: Row = new Map();
  const horizon = edgeOf(plan, segments);
  for (const [cell, fed] of again) addTo(early, fed, sub(horizon, edgeOf(plan, cell.segment)));
  objectives.push({ sense: "max", coefficients: dense(early, program.count) });
  objectives.push(leastShares(plan, cells, program.count));
  objectives.push({ sense: "min", coefficients: dense(fewestRow(cells.flatMap((cell) => [...cell.block.runs])), program.count) });
  if (fill) objectives.push(mostCharge(plan, charges, program.count));
  // Each later stage starts from the optimal basis of the stage before it (M2-linear-warm-start). This program has the most stages.
  const solved = solveLexicographic(program.constraints(), objectives, { warm: true });
  if (solved.status !== "optimal") throw new Error("The last program of the best endurance with a season has no optimum. The point of the last step is a point of it.");
  const x = solved.x;
  const rests = fill ? restsOf(plan, cells, x, charges) : undefined;
  // In the sweep, a store with a capacity is binding if the takes of the segment of the stop use all the level at its start.
  const charged = new Set(plan.charges.map((charge) => charge.resource));
  const bound = (closure: ReadonlySet<string>, segment: number): string[] => {
    const used = usedUp(plan, cells, x, closure, stored, charges);
    if (rests === undefined) return used;
    const empty = [...charged].filter((resource) => closure.has(resource) && stored.has(resource) && sign(rests.get(resource)?.[segment]?.take ?? ONE) <= 0);
    return [...used.filter((resource) => !charged.has(resource)), ...empty].sort();
  };
  // The start of the turn of each cell that takes turns: after the turns of the cells of the draws before it.
  const turn = new Map<Cell, Rational>();
  const offset = new Map<number, Rational>();
  for (const cell of [...taking].sort((a, b) => plan.draws.indexOf(a.draw) - plan.draws.indexOf(b.draw))) {
    const start = offset.get(cell.segment) ?? ZERO;
    turn.set(cell, start);
    offset.set(cell.segment, add(start, x[again.get(cell) as number] ?? ZERO));
  }
  const needs: Record<string, DrawEndurance> = {};
  for (const draw of plan.draws) {
    const fix = fixed.get(draw.need) as FixedStop;
    const spans: { from: number; to: number }[] = [];
    for (const [cell, fed] of again) {
      if (cell.draw.need !== draw.need) continue;
      const value = x[fed] ?? ZERO;
      if (sign(value) <= 0) continue;
      const start = add(edgeOf(plan, cell.segment), taking.has(cell) ? (turn.get(cell) ?? ZERO) : ZERO);
      const from = toNumber(start);
      const to = toNumber(add(start, value));
      const last = spans[spans.length - 1];
      if (last !== undefined && last.to === from) last.to = to;
      else spans.push({ from, to });
    }
    const { closure } = reachOf(plan.parts, new Set([draw.need]));
    needs[draw.need] = {
      days: toNumber(fix.stop),
      binding: fix.atHorizon ? [] : bound(closure, fix.segment),
      takes: takesOf(cells, draw.need, x),
      ...(fix.capped.length === 0 ? {} : { capped: fix.capped }),
      ...(fix.atHorizon ? { atHorizon: true as const } : {}),
      ...(spans.length === 0 ? {} : { again: spans }),
    };
  }
  const taken = new Map<PlanLot, number>();
  for (const lot of plan.lots) {
    let sum = ZERO;
    for (const cell of cells) sum = add(sum, x[cell.takes.get(lot) ?? -1] ?? ZERO);
    taken.set(lot, toNumber(sum));
  }
  const perDay = new Map<string, Map<string, number>>();
  for (const cell of cells) {
    const fed = typeof cell.fed === "number" ? (x[cell.fed] ?? ZERO) : cell.fed;
    if (sign(fed) <= 0) continue;
    const into = perDay.get(cell.draw.need) ?? new Map<string, number>();
    perDay.set(cell.draw.need, into);
    // The use of a segment counts as its part of the share of the segment, as in `enduranceOf` (M2-solar).
    for (const [key, limit] of deviceUse(cell.block.runs).limits) {
      const share = shareIn(plan, cell.segment, key);
      if (share > 0) into.set(key, Math.max(into.get(key) ?? 0, toNumber(div(valueAt(limit.row, x), fed)) / share));
    }
  }
  return { needs, taken, perDay, rests, chargeDays: fill ? chargeDaysOf(plan, charges, x) : undefined };
}

/** The joint days of a set of draws with a season, before the change to the record of `jointDays`. */
export interface SeasonJoint {
  readonly days: number;
  readonly atHorizon: boolean;
  readonly takes: Record<string, Record<string, number>>;
  readonly binding: string[];
  readonly runs: Record<string, number>;
  readonly capped: string[];
}

/**
 * This function gives the joint days of the draws of a plan with a season. The objectives come in this order:
 * - the largest common first stop.
 * - the smallest sum of the shares of the stocks.
 * - the fewest device-days.
 */
export function seasonJoint(plan: SeasonPlan, stored: ReadonlySet<string>): SeasonJoint {
  const open = new Set(plan.draws.map((draw) => draw.need));
  const stop = firstStop(plan, new Map(), plan.draws, (step) => [leastShares(plan, step.cells, step.program.count), fewestOpen(step, open)]);
  const { step, x } = stop;
  const takes: Record<string, Record<string, number>> = {};
  for (const draw of plan.draws) takes[draw.need] = takesOf(step.cells, draw.need, x);
  const total = new Map<Converter, Rational>();
  for (const cell of step.cells) for (const [converter, index] of cell.block.runs) total.set(converter, add(total.get(converter) ?? ZERO, x[index] ?? ZERO));
  const runs: Record<string, number> = {};
  for (const [converter, value] of [...total].sort(([a], [b]) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) if (sign(value) > 0) runs[converter.id] = toNumber(value);
  const fixed = new Map<string, FixedStop>();
  fixStops(plan, stop, plan.draws, fixed);
  const capped = [...new Set([...fixed.values()].flatMap((fix) => fix.capped))].sort();
  return { days: toNumber(stop.days), atHorizon: stop.atHorizon, takes, binding: usedUp(plan, step.cells, x, reachOf(plan.parts, open).closure, stored, step.charges), runs, capped };
}

/** The endurance of one draw with a season and a shared device, and the supply that it leaves to the lower draws. */
export interface SeasonDraw {
  readonly need: DrawEndurance;
  /** The stocks that the draw leaves, by the code of the resource. */
  readonly stock: Map<string, number>;
  /** The rest of each harvest lot of the input, in the same order. */
  readonly lots: number[];
  /** The most device-days of one day that the draw uses while it is fed, by the key of the device. With a charge, it includes the device-days of the charge. */
  readonly perDay: ReadonlyMap<string, number>;
  /** The rest of each store with a capacity that the draw and the higher draws leave (M2-solar-charge-sweep). */
  readonly rests: ReadonlyMap<string, readonly ChargeRest[]>;
}

/**
 * This function gives the endurance of one draw of `enduranceOf` that reaches two limited converters of one device in a layer
 * with a season (M2-grow-share-sweep). The take order cannot give the share of the device-days.
 * Thus the programs of `bestEndurance` give it for this one draw: the first stop, then the most fed days after it (`again`).
 *
 * The function also gives the endurance of a draw that can take a store with a capacity that a source charges (M2-solar-charge-sweep).
 * - The takes of the store come from the rest that the higher draws leave (`rests`). Thus the takes and the charges of the higher draws stay possible.
 * - The first stop takes the fewest stocks, thus the draw keeps the most runs of a source and the most level for the lower draws.
 * - The last program charges the store as much as it can, the earliest first. The draw gives the rest that it leaves to the lower draws.
 * - The device-days of the charge are a part of the device-days of the draw (`perDay`). Thus a lower draw cannot use them.
 *
 * @param stock - The stocks that the higher draws leave. The stock of a store with a charge is its amount on day 0, because the rest gives the takes of the higher draws.
 * @param lots - The rest of each harvest lot that the higher draws leave.
 * @param room - The device-days of each day that the higher draws leave, by the key of the device, before the shares `monthly`.
 * @param start - The first day of the event, for the months of the shares.
 * @param capacities - The capacity of each resource whose stores have a capacity (`storeCapacities`).
 * @param rests - The rest of each store with a capacity that the higher draws leave. With no rest, the store has its amount and its capacity.
 */
export function seasonDraw(
  layer: EnduranceLayer,
  stoppedParts: ReadonlySet<string>,
  caseCuts: CaseCuts,
  draw: Draw,
  stock: ReadonlyMap<string, number>,
  lots: readonly HarvestLot[],
  horizon: number,
  room: ReadonlyMap<string, number>,
  start: IsoDate,
  capacities: ReadonlyMap<string, number> = new Map(),
  rests: ReadonlyMap<string, readonly ChargeRest[]> = new Map(),
): SeasonDraw {
  const supply: SeasonSupply = { stock: new Map(stock), harvests: [], lots, horizon, start };
  const plan = seasonPlan(supply, caseParts(layer, stoppedParts, supply.stock, new Set([draw.need])), caseCuts, [draw], room, capacities, rests);
  const fixed = new Map<string, FixedStop>();
  const open = new Set([draw.need]);
  const filled = plan.charges.length > 0;
  const tail = (step: Step): Objective[] => (filled ? [leastShares(plan, step.cells, step.program.count), fewestOpen(step, open)] : [fewestOpen(step, open)]);
  fixStops(plan, firstStop(plan, fixed, [draw], tail), [draw], fixed);
  const best = seasonBest(plan, fixed, [[draw]], new Set(layer.stores.map((store) => store.resource)), filled);
  const left = new Map(stock);
  const rest = lots.map((lot) => lot.amount);
  // The rest gives the level of a store with a charge to the lower draws, thus its stock does not change.
  const chargedLots = new Set(plan.charges.map((charge) => charge.lot));
  for (const [lot, amount] of best.taken) {
    if (chargedLots.has(lot)) continue;
    if (lot.origin === undefined) left.set(lot.resource, Math.max(0, (left.get(lot.resource) ?? 0) - amount));
    else rest[lot.origin] = Math.max(0, (rest[lot.origin] ?? 0) - amount);
  }
  const perDay = new Map<string, number>(best.perDay.get(draw.need) ?? []);
  for (const [key, each] of best.chargeDays ?? new Map<string, number>()) perDay.set(key, (perDay.get(key) ?? 0) + each);
  return { need: best.needs[draw.need] as DrawEndurance, stock: left, lots: rest, perDay, rests: best.rests ?? new Map<string, readonly ChargeRest[]>() };
}
