import { wilson, Z95 } from "@mark1russell7/rigor-statistics";
import { dayNumber, layerParts, works, type Fault, type Stack } from "@mark1russell7/system-stack";
import { worksChance } from "./chance.ts";
import { firstGoals, type Chance, type KindChance, type RiskLayer } from "./layer.ts";

// The lab cells of the goals: a lab cuts one part and measures if a function survives, and after which time it works again.
// The records tell what each cell must give. Thus a lab run is a check of the records, not only of the software.
// Each function is pure. A program that runs the labs makes the read, and the entry `/schema` reads its JSON.

/** The schema of a read of lab runs. */
export const LAB_READ_SCHEMA = "lab-read/1";

/** The default largest age of a read with one or more runs, in days. An older read gives the fault `lab-read-old`. */
export const LAB_READ_DAYS = 35;

/** A layer of the parts: a name and the kinds of its parts, for example a layer of the entry `/catalog` of the core. */
export interface CutLayer {
  /** The name of the layer. */
  readonly id: string;
  /** The kinds of the parts of the layer. */
  readonly kinds: readonly string[];
}

/** A lab cell: one goal, one cut part, and the result that the records tell. */
export interface LabCell {
  /** The `id` of the part with the goal. */
  readonly part: string;
  /** The `id` of the layer of the cut part. */
  readonly layer: string;
  /** The `id` of the cut part. */
  readonly cut: string;
  /** True when the part with the goal works while the cut part is down, by the records. */
  readonly works: boolean;
}

/** The runs of one lab cell. */
export interface LabRun {
  /** The `id` of the part with the goal. */
  readonly part: string;
  /** The `id` of the cut part. */
  readonly cut: string;
  /**
   * One value for each run: the time in seconds from the cut to the first moment that the part works again, while the cut
   * stays. It is 0 when the part did not stop, and `null` when it did not work again before the end of the run.
   */
  readonly times: readonly (number | null)[];
  /** The lab and its run in plain words, or a public URL. It holds no private value. */
  readonly source: string;
}

/** A read of lab runs. Each cell has one record or none. */
export interface LabRead {
  readonly schema: typeof LAB_READ_SCHEMA;
  /** The local date of the read, as `YYYY-MM-DD`. */
  readonly date: string;
  /** The program or the command that made the read. */
  readonly reader: string;
  readonly runs: readonly LabRun[];
}

/** The options of `labFaults`. */
export interface LabFaultOptions {
  /** The largest age of a read with one or more runs, in days. The default is `LAB_READ_DAYS`. */
  readonly maxDays?: number | undefined;
  /** The place of the read in the faults. The default is `lab-read`. */
  readonly at?: string | undefined;
}

/**
 * This function gives the lab cells of a risk layer: one cell for each goal and each part of a layer that the goal needs.
 *
 * - A need through an `any` list counts, because the lab must also cut each copy.
 * - The cells do not include a cut of the part with the goal itself: no record can tell that it survives.
 * - A part in two layers gives one cell for each layer.
 * - The cells are in the sequence of the goals, then of the layers, then of the stack.
 *
 * The function is pure.
 */
export function labCells(risk: RiskLayer, stack: Stack, layers: readonly CutLayer[]): LabCell[] {
  return firstGoals(risk).flatMap(({ part }) =>
    layers.flatMap((layer) =>
      layerParts(stack, part, layer)
        .filter((cut) => cut.id !== part)
        .map((cut): LabCell => ({ part, layer: layer.id, cut: cut.id, works: works(stack, part, [cut.id]) })),
    ),
  );
}

/** This function gives a chance record that always works. It keeps the wait and the delay. */
function always<R extends Chance | KindChance>(record: R): R {
  return { ...record, works: 1, low: 1, high: 1 };
}

/**
 * This function gives the chance that the part of a goal works again within `within` seconds after a cut. It uses only the
 * waits and the delays of the records. A lab cuts one part and keeps each other part up, so each other part has the chance 1.
 * It gives `undefined` when the calculation passes its limit.
 *
 * @throws RangeError as `worksChance`
 */
export function cutChance(risk: RiskLayer, stack: Stack, cell: { readonly part: string; readonly cut: string }, within: number): number | undefined {
  const up: RiskLayer = { ...risk, chances: risk.chances?.map(always), kinds: risk.kinds?.map(always) };
  const chance = worksChance(up, stack, cell.part, { down: [cell.cut], within });
  return chance.kind === "exact" ? chance.value : undefined;
}

/** This function gives the day number of a date of the check. */
function dayOf(date: string): number {
  const day = dayNumber(date);
  if (day === undefined) throw new RangeError(`The text ${JSON.stringify(date)} is not a date YYYY-MM-DD.`);
  return day;
}

/** This function gives the text of a cell in a fault. */
const nameOf = (cell: { readonly part: string; readonly cut: string }): string => `the cut of ${cell.cut} for ${cell.part}`;

/**
 * This function holds a read of lab runs against the records, at the date of today, as `YYYY-MM-DD`.
 *
 * - `lab-gap` (a warning): a goal needs parts of a layer, and no run cuts one of them. There is one for each goal and layer.
 * - `lab-unknown`: a run has no cell. Its goal is not in the layer, or the goal does not need the cut part.
 * - `lab-stops`: the records tell that the part works after the cut, but it did not work again in one run or more.
 * - `lab-works`: the records tell that the cut stops the part, but it worked in one run or more. Then the records have a
 *   need that is not real, or the lab does not cut the part.
 * - `lab-late`: the goal has a limit of time, and the part works again within it in too few runs. The high end of the 95%
 *   Wilson interval of these runs is below the chance of `cutChance`. A run that did not work again counts as late.
 * - `lab-read-old` and `lab-read-date`: the read is older than `maxDays` days, or its date is after today.
 *
 * Each fault other than `lab-gap` is an error. The form of the read is the work of `parseLabRead` of the entry `/schema`.
 * The function is pure.
 *
 * @throws RangeError as `worksChance`, or when the date of the read or of today is not a date
 */
export function labFaults(risk: RiskLayer, stack: Stack, layers: readonly CutLayer[], read: LabRead, today: string, options: LabFaultOptions = {}): Fault[] {
  const maxDays = options.maxDays ?? LAB_READ_DAYS;
  const at = options.at ?? "lab-read";
  const faults: Fault[] = [];
  const cells = labCells(risk, stack, layers);
  const within = new Map(firstGoals(risk).map((goal) => [goal.part, goal.within]));

  // Two layers can have one part, so the first cell of a part and its cut is used.
  const keyOf = (one: { readonly part: string; readonly cut: string }): string => JSON.stringify([one.part, one.cut]);
  const byKey = new Map<string, LabCell>();
  for (const cell of cells) if (!byKey.has(keyOf(cell))) byKey.set(keyOf(cell), cell);
  const ran = new Set(read.runs.map(keyOf));

  const groups = new Map<string, LabCell[]>();
  for (const cell of cells) {
    const key = JSON.stringify([cell.part, cell.layer]);
    groups.set(key, [...(groups.get(key) ?? []), cell]);
  }
  for (const group of groups.values()) {
    const [first] = group;
    if (first === undefined || group.some((cell) => ran.has(keyOf(cell)))) continue;
    faults.push({ level: "warning", code: "lab-gap", at: first.part, message: `No lab run cuts a part of the layer ${first.layer} for ${first.part}. The parts are ${group.map((cell) => cell.cut).join(", ")}.` });
  }

  for (const run of read.runs) {
    const cell = byKey.get(keyOf(run));
    if (cell === undefined) {
      faults.push({ level: "error", code: "lab-unknown", at: run.part, message: `A lab run has ${nameOf(run)}, but the records have no such cell. ${run.source}` });
      continue;
    }
    const total = run.times.length;
    const back = run.times.filter((time) => time !== null);
    if (!cell.works) {
      if (back.length > 0) faults.push({ level: "error", code: "lab-works", at: cell.part, message: `The records tell that ${nameOf(cell)} stops it, but it worked in ${back.length} of ${total} runs. ${run.source}` });
      continue;
    }
    if (back.length < total) faults.push({ level: "error", code: "lab-stops", at: cell.part, message: `The records tell that ${cell.part} survives ${nameOf(cell)}, but it did not work again in ${total - back.length} of ${total} runs. ${run.source}` });
    const limit = within.get(cell.part);
    if (limit === undefined || total === 0) continue;
    const inTime = back.filter((time) => time <= limit).length;
    // The high end for all the runs can be below 1 by the rounding, so a cell with no late run is correct at once.
    if (inTime === total) continue;
    const model = cutChance(risk, stack, cell, limit);
    const high = wilson(inTime, total, Z95).high;
    if (model !== undefined && high < model) {
      faults.push({ level: "error", code: "lab-late", at: cell.part, message: `After ${nameOf(cell)}, it worked within ${limit} s in ${inTime} of ${total} runs. The records give the chance ${model}, above the high end ${high} of the runs. ${run.source}` });
    }
  }

  const age = dayOf(today) - dayOf(read.date);
  if (age < 0) faults.push({ level: "error", code: "lab-read-date", at, message: `The read of the lab runs has the date ${read.date}, after today ${today}.` });
  if (read.runs.length > 0 && age > maxDays) faults.push({ level: "error", code: "lab-read-old", at, message: `The read of the lab runs is ${age} days old, more than ${maxDays}. Run the labs again.` });
  return faults;
}
