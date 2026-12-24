// The records of a system stack. A stack is one JSON document: a list of parts, and the layers of the add-ons.
// The core names no topic. A cost, a chance of failure and a cloud resource are records of an add-on layer.
import { createNode, getAncestors, type DAGNode } from "@mark1russell7/collections/dag";

/** The name of the format of a stack document. */
export const STACK_SCHEMA = "stack/1";

/** A need that holds when each need of its list holds. An empty list holds. */
export interface AllOf {
  readonly all: readonly Need[];
}

/**
 * A need that holds when `count` needs of its list hold, or more.
 * Thus 2 of 3 copies is `{ any: ["a", "b", "c"], count: 2 }`.
 */
export interface AnyOf {
  readonly any: readonly Need[];
  /** The smallest count of the needs of the list that hold. The default is 1. */
  readonly count?: number | undefined;
}

/**
 * A need of a part. A text is the `id` of a part: the need holds when that part works.
 * A need can also be a list with `all`, or a list with `any` and a count.
 */
export type Need = string | AllOf | AnyOf;

/**
 * A part of a system: anything that a function of the system needs.
 *
 * - A service, a host, a network, a power feed, a person and a secret are parts.
 * - A shared cause of failure is also a part: a provider, a region, an account, a payment card or a building.
 * - A function of the system is a part too, for example "an alert gets to its reader".
 */
export interface Part {
  readonly id: string;
  /** The kind of the part, as one word. The core keeps no list of kinds: an add-on or a query selects parts by kind. */
  readonly kind: string;
  /** The name of the part for a person. */
  readonly name?: string | undefined;
  /** The needs of the part. The part works when each one holds. A part with no needs works. */
  readonly needs?: readonly Need[] | undefined;
  /** The `id` of the part that owns this part, for example a person or a team. */
  readonly owner?: string | undefined;
}

/** A stack document: the parts of a system, and the layers of the add-ons. */
export interface Stack {
  readonly schema: typeof STACK_SCHEMA;
  readonly parts: readonly Part[];
  /** The layers of the add-ons. The key of a layer is the name of its format, for example `spend/1`. */
  readonly layers?: Readonly<Record<string, unknown>> | undefined;
}

/** This function tells if a need is a list with `all`. */
export function isAllOf(need: Need): need is AllOf {
  return typeof need !== "string" && "all" in need;
}

/** This function gives the smallest count of an `any` need that holds: its field `count`, or 1. */
export function anyCount(need: AnyOf): number {
  return need.count ?? 1;
}

/** This function gives the `id` of each part that a need names, in the order of the need. An `id` can come two times. */
export function needParts(need: Need): string[] {
  if (typeof need === "string") return [need];
  return (isAllOf(need) ? need.all : need.any).flatMap(needParts);
}

/** This function gives the `id` of each part that the needs of a part name. Each `id` comes one time. */
export function partNeeds(part: Part): string[] {
  return [...new Set((part.needs ?? []).flatMap(needParts))];
}

/** This function gives the parts of a stack by their `id`. For an `id` that two parts have, it keeps the first part. */
export function partsById(stack: Stack): Map<string, Part> {
  const parts = new Map<string, Part>();
  for (const part of stack.parts) if (!parts.has(part.id)) parts.set(part.id, part);
  return parts;
}

/**
 * This function gives the `id` of each part that a part needs, directly or through other parts.
 *
 * - The part itself is not in the result, also when a cycle of needs comes back to it.
 * - A need that names no part of the stack is in the result.
 * - For an `id` that two parts have, the needs of the first part count.
 *
 * The reachability comes from `getAncestors` of `@mark1russell7/collections/dag`. An add-on uses this function to put its records in the order of the needs.
 *
 * @param stack - The stack.
 * @param part - The `id` of the part. An `id` that no part has gives an empty set.
 * @returns The `id` of each needed part.
 */
export function neededParts(stack: Stack, part: string): Set<string> {
  return needsOf(needsGraph(stack), part);
}

/** This function gives the graph of the needs of a stack. It reads the needs of each part one time. */
function needsGraph(stack: Stack): Map<string, DAGNode> {
  const graph = new Map<string, DAGNode>();
  for (const [id, record] of partsById(stack)) graph.set(id, createNode(id, partNeeds(record)));
  for (const node of [...graph.values()]) {
    for (const id of node.dependencies) if (!graph.has(id)) graph.set(id, createNode(id));
  }
  return graph;
}

/** This function gives the `id` of each part that a part of the graph needs, and not the part itself. */
function needsOf(graph: Map<string, DAGNode>, part: string): Set<string> {
  const found = getAncestors(graph, part);
  found.delete(part);
  return found;
}

/** The needs of each part of one stack, from one read of its records. */
export interface NeedsIndex {
  /** This function gives the same parts as the function `neededParts`, in the same order. A second call for a part gives the same set. */
  readonly neededParts: (part: string) => ReadonlySet<string>;
}

/** The index of each stack object. An entry goes away with its stack. */
const INDEXES = new WeakMap<Stack, NeedsIndex>();

/**
 * This function gives the index of the needs of a stack. Use it when a query asks for the needs of more than one part.
 * The function `neededParts` reads the needs of all the parts at each call. The index reads them one time.
 *
 * - One stack object has one index: a second call with the same object gives the same index.
 * - The index does not see a change in place of the stack object. The fields of a stack are read-only, so make a new object for a change.
 *
 * @param stack - The stack.
 * @returns The index.
 */
export function needsIndex(stack: Stack): NeedsIndex {
  const known = INDEXES.get(stack);
  if (known !== undefined) return known;
  const graph = needsGraph(stack);
  const found = new Map<string, ReadonlySet<string>>();
  const index: NeedsIndex = {
    neededParts: (part) => {
      const parts = found.get(part) ?? needsOf(graph, part);
      found.set(part, parts);
      return parts;
    },
  };
  INDEXES.set(stack, index);
  return index;
}

/**
 * This function gives the parts that a fault of a layer can be in. It reads the part itself and each part that it needs,
 * and it keeps the kinds of the layer.
 *
 * - The layer is data, for example a layer of the entry `/catalog`. The core names no layer.
 * - A need through an `any` list counts, because the fault can be in each copy.
 * - An empty list tells that the records name no part of the layer. It does not tell that the fault touches nothing.
 *
 * @param stack - The stack.
 * @param part - The `id` of the part with the fault, for example the service that a diagnosis examined.
 * @param layer - The kinds of the parts of the layer.
 * @returns The parts in the order of the stack.
 */
export function layerParts(stack: Stack, part: string, layer: { readonly kinds: readonly string[] }): Part[] {
  const needed = neededParts(stack, part);
  return [...partsById(stack).values()].filter((each) => (each.id === part || needed.has(each.id)) && layer.kinds.includes(each.kind));
}
