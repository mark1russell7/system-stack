import { pathSets, type Part, type Stack } from "@mark1russell7/system-stack";
import { worksChance, type WorksChance } from "./chance.ts";
import { inTimeChance, pathFault, type Chance, type DeliveryPath, type RiskLayer } from "./layer.ts";

// The order of the paths of a message: which path is first, and which path is next when no confirmation came.
// Nobody keeps the order by hand. It is a query over the records of the paths, the stack and the parts that are down.

/** The options of `deliveryOrder`. */
export interface DeliveryOptions {
  /** The `id` of each part that does not work at this time, from the monitors of the system. */
  readonly down?: Iterable<string> | undefined;
  /** The limit of time in seconds for the full message, from 0. A path that starts at the limit or after it is not used. Without it, there is no limit. */
  readonly within?: number | undefined;
  /** The size of the message in bytes, from 0. A path with a smaller `capacity` is not used. Without it, each path can take the message. */
  readonly bytes?: number | undefined;
  /** The largest count of sets in one step of the search of the paths. The default is the default of the core, 4096. */
  readonly maxSets?: number | undefined;
  /** The largest count of steps of the calculation of a chance. The default is 1000000. */
  readonly maxSteps?: number | undefined;
}

/** One try of a message on one path. */
export interface DeliveryStep {
  /** The `id` of the path. */
  readonly path: string;
  /** The start of the try in seconds from the event: the sum of the time-outs of the tries before it. */
  readonly start: number;
  /** The time in seconds to wait for a confirmation. After it, the next path starts. It ends at the limit of time of the message or before it. */
  readonly timeout: number;
  /** The chance that the path delivers in its time-out, when nothing is known of the other paths. */
  readonly alone: number;
  /**
   * The chance that the path delivers in its time-out when each path before it did not. A path that shares parts with
   * them has a smaller value than `alone`: their failure tells that a shared part is possibly down.
   */
  readonly given: number;
  /** The chance that this path or a path before it delivers. */
  readonly after: number;
}

/**
 * The reason why a path has no step.
 *
 * - `capacity`: the message is larger than the path can take.
 * - `down`: the path does not work with the parts that are down.
 * - `late`: the path cannot deliver in the time that is left.
 * - `covered`: the path adds no chance. When it works, a path before it delivered.
 */
export type LeftOut = "capacity" | "down" | "late" | "covered";

/**
 * The result of `deliveryOrder`.
 *
 * - `exact`: `steps` has the tries in their order, and `left` the paths with no try, in the sequence of the records.
 *
 *   `chance` is the chance that one of the steps delivers, and `low` and `high` are the ends of its interval.
 *   `assumed` has the parts with no chance record, as in `worksChance`.
 *
 *   `cost` is the expected cost of one message: the cost of each path, times the chance that the message gets to it.
 *   It is `undefined` when a path of the steps has no cost.
 * - `budget`: a search or a calculation passed its limit, so there is no order.
 */
export type DeliveryOrder =
  | {
      readonly kind: "exact";
      readonly steps: readonly DeliveryStep[];
      readonly left: readonly { readonly path: string; readonly why: LeftOut }[];
      readonly chance: number;
      readonly low: number;
      readonly high: number;
      readonly cost: number | undefined;
      readonly assumed: readonly string[];
    }
  | { readonly kind: "budget" };

/** The start of the `id` of each part that this module adds to a stack for a calculation. The character U+0000 keeps it apart from the parts of a person. */
const ADDED = "\u0000";

/** Two chances with a smaller difference are equal: the difference is an error of the last digits. */
const EQUAL = 1e-12;

/** This function gives the time in seconds that a path waits for its confirmation. It is the time-out, or else the time of the last delay point, or else 0. */
export function pathTimeout(path: DeliveryPath): number {
  return path.timeout ?? path.delay?.at(-1)?.within ?? 0;
}

/** This function gives the paths of one function of a layer, in the sequence of the records. Of two paths with one `id`, the first is used. */
export function pathsFor(layer: RiskLayer, part: string): DeliveryPath[] {
  const seen = new Set<string>();
  return (layer.paths ?? []).filter((path) => {
    if (path.for !== part || seen.has(path.id)) return false;
    seen.add(path.id);
    return true;
  });
}

/** This function gives a stack with one more part for each path. The part works when each need of the path holds. */
export function withPaths(stack: Stack, paths: readonly DeliveryPath[]): { readonly stack: Stack; readonly partOf: (path: DeliveryPath) => string } {
  const partOf = (path: DeliveryPath): string => `${ADDED}path ${path.id}`;
  return { stack: { ...stack, parts: [...stack.parts, ...paths.map((path): Part => ({ id: partOf(path), kind: `${ADDED}path`, needs: path.needs }))] }, partOf };
}

/** A path with its time-out in one try, and the chance that its delay ends in that time. */
interface Try {
  readonly path: DeliveryPath;
  readonly timeout: number;
  readonly inTime: number;
}

/**
 * This function gives the order of the paths of a message to one function of the system, for example "a message gets to its reader".
 *
 * - The first path has the largest chance of delivery. Each next path has the largest chance when all the paths before it
 *   failed. Thus the failure of one path moves the paths that share its parts to a later place.
 * - The chance of the paths together is exact: `worksChance` counts a shared part one time.
 * - A path starts at the end of the time-out of the path before it. It delivers only when its delay ends in its own time-out.
 *   A confirmation that comes later is not in the chance, so the chance is a lower bound.
 * - Of two paths with one chance, the path with the lower cost is first. Then the path with the shorter time-out, then the
 *   `id`. A path with no cost comes after a path with a cost.
 * - The delay is of the full path. The `wait` and the `delay` of the chance records of the parts have no effect.
 * - The state is of one moment: a part that is down stays down for each try. Call the function again when a part changes.
 * - With `within`, the function takes the best path at each step. A different order can have a larger chance when a path
 *   with a long time-out uses the time of two short ones. Without `within`, no order has a larger chance.
 *
 * The function is pure.
 *
 * @throws RangeError when a path of the function or an option is not valid, or a chance is not valid, as in `worksChance`
 */
export function deliveryOrder(layer: RiskLayer, stack: Stack, part: string, options: DeliveryOptions = {}): DeliveryOrder {
  const { within, bytes, maxSets, maxSteps } = options;
  if (within !== undefined && !(within >= 0)) throw new RangeError(`The limit of time ${String(within)} is not a time of 0 or more.`);
  if (bytes !== undefined && !(bytes >= 0)) throw new RangeError(`The size ${String(bytes)} is not a size of 0 or more.`);
  const paths = pathsFor(layer, part);
  for (const path of paths) {
    const fault = pathFault(path);
    if (fault !== undefined) throw new RangeError(fault);
  }
  const limits = { down: [...(options.down ?? [])], ...(maxSets === undefined ? {} : { maxSets }), ...(maxSteps === undefined ? {} : { maxSteps }) };
  const joined = withPaths(stack, paths);
  const { partOf } = joined;
  const any = `${ADDED}any`;
  /** This function gives the chance that one or more of the tries deliver. */
  const together = (tries: readonly Try[]): WorksChance =>
    worksChance(
      { ...layer, chances: [...tries.map(({ path, inTime }): Chance => ({ part: partOf(path), works: inTime })), ...(layer.chances ?? [])] },
      { ...joined.stack, parts: [...joined.stack.parts, { id: any, kind: any, needs: [{ any: tries.map(({ path }) => partOf(path)) }] }] },
      any,
      limits,
    );

  const why = new Map<string, LeftOut>();
  let open: DeliveryPath[] = [];
  for (const path of paths) {
    if (bytes !== undefined && path.capacity !== undefined && path.capacity < bytes) {
      why.set(path.id, "capacity");
      continue;
    }
    const sets = pathSets(joined.stack, partOf(path), limits);
    if (sets.kind === "budget") return { kind: "budget" };
    if (sets.sets.length === 0) why.set(path.id, "down");
    else open.push(path);
  }

  const steps: DeliveryStep[] = [];
  const tries: Try[] = [];
  let best: Extract<WorksChance, { kind: "exact" }> = { kind: "exact", value: 0, low: 0, high: 0, importance: [], assumed: [] };
  let start = 0;
  let cost: number | undefined = 0;
  while (open.length > 0) {
    let found: { readonly next: Try; readonly chance: typeof best } | undefined;
    for (const path of open) {
      const left = within === undefined ? Infinity : within - start;
      const timeout = Math.min(pathTimeout(path), left);
      // The first try can start at the limit 0. A later try that starts at the limit has no time.
      const inTime = left === 0 && start > 0 ? 0 : inTimeChance({ part: path.id, works: 1, delay: path.delay }, timeout);
      why.set(path.id, inTime === 0 ? "late" : "covered");
      if (inTime === 0) continue;
      const next: Try = { path, timeout, inTime };
      const chance = together([...tries, next]);
      if (chance.kind === "budget") return { kind: "budget" };
      if (chance.value - best.value <= EQUAL) continue;
      if (found === undefined || before(next, chance.value, found.next, found.chance.value)) found = { next, chance };
    }
    if (found === undefined) break;
    const { next, chance } = found;
    const { path } = next;
    const alone = together([next]);
    if (alone.kind === "budget") return { kind: "budget" };
    steps.push({ path: path.id, start, timeout: next.timeout, alone: alone.value, given: Math.min(1, (chance.value - best.value) / (1 - best.value)), after: chance.value });
    cost = cost === undefined || path.cost === undefined ? undefined : cost + path.cost * (1 - best.value);
    tries.push(next);
    why.delete(path.id);
    start += next.timeout;
    best = chance;
    open = open.filter((entry) => entry !== path);
  }
  const left = paths.flatMap((path) => {
    const reason = why.get(path.id);
    return reason === undefined ? [] : [{ path: path.id, why: reason }];
  });
  return { kind: "exact", steps, left, chance: best.value, low: best.low, high: best.high, cost, assumed: best.assumed };
}

/** This function tells if a try comes before a different try: the larger chance, then the lower cost, the shorter time-out and the `id`. */
function before(a: Try, chanceA: number, b: Try, chanceB: number): boolean {
  if (Math.abs(chanceA - chanceB) > EQUAL) return chanceA > chanceB;
  const costA = a.path.cost ?? Infinity;
  const costB = b.path.cost ?? Infinity;
  if (costA !== costB) return costA < costB;
  if (a.timeout !== b.timeout) return a.timeout < b.timeout;
  return a.path.id < b.path.id;
}
