import type { Fault, FaultLevel } from "./check.ts";
import { needsIndex, partsById, type Stack } from "./stack.ts";

// The reach check: each part of a kind names the layers below it. A risk query sees only the parts that the records have.
// Thus a host with no record of its power or its site has no single point of failure at those layers, also when it has one.
// The rules are data. The core names no layer: a host gives the rules, or the catalog of the entry `/catalog`.

/** The format of a list of reach rules. */
export const REACH_SCHEMA = "reach/1";

/**
 * A rule of the reach check. Each part of the kind `kind` must need a part of each layer of `reaches`, directly or
 * through other parts. A layer is one kind, or a list of kinds. A part of one kind of the list satisfies the layer.
 */
export interface ReachRule {
  /** The kind of the parts that the rule examines. */
  readonly kind: string;
  /** The layers that each part of the kind needs. Each layer is a kind, or a list of kinds of which one is sufficient. */
  readonly reaches: readonly (string | readonly string[])[];
  /** The level of a fault of the rule. The default is `error`. */
  readonly level?: FaultLevel | undefined;
  /** The risk that a missing layer hides, in plain words. The message of a fault ends with it. */
  readonly reason?: string | undefined;
}

/** A list of reach rules, for example the rules of one owner. */
export interface ReachRules {
  readonly schema: typeof REACH_SCHEMA;
  readonly rules: readonly ReachRule[];
}

/** These are the codes of the faults of the reach check. */
export const REACH_CODES: readonly ["reach-missing"] = ["reach-missing"];

/** A code of `REACH_CODES`. */
export type ReachCode = (typeof REACH_CODES)[number];

/**
 * A fault of the reach check: a part needs no part of a layer of its rule.
 * The field `other` is the name of the layer: its kind, or its kinds joined by `|`. Thus a `known/1` entry can hold one layer of one part.
 */
export interface ReachFault extends Fault {
  readonly code: ReachCode;
  readonly other: string;
}

/** This function gives the name of a layer of a rule: its kind, or its kinds joined by `|`. */
export function layerName(layer: string | readonly string[]): string {
  return typeof layer === "string" ? layer : layer.join("|");
}

/**
 * This function gives a fault for each layer that a part does not reach.
 *
 * - A part reaches a layer when it needs a part of a kind of the layer, directly or through other parts.
 * - A need through an `any` list counts: the check examines the records, not the chance that they work.
 * - A need that names no part of the stack reaches nothing. `checkStack` gives its fault.
 * - Two rules of one kind both apply. A layer of two rules of one kind gives one fault, with the first rule.
 *
 * The faults are in the order of the parts, then in the order of the layers. The function is pure.
 *
 * @param stack - The stack.
 * @param rules - The rules, for example the field `rules` of a `reach/1` list.
 * @returns The faults. An empty list tells that each part reaches each layer of its rules.
 */
export function checkReach(stack: Stack, rules: readonly ReachRule[]): ReachFault[] {
  const byKind = new Map<string, ReachRule[]>();
  for (const rule of rules) byKind.set(rule.kind, [...(byKind.get(rule.kind) ?? []), rule]);
  const parts = partsById(stack);
  const needs = needsIndex(stack);
  const faults: ReachFault[] = [];
  for (const [id, part] of parts) {
    const kindRules = byKind.get(part.kind);
    if (kindRules === undefined) continue;
    const kinds = new Set<string>();
    for (const needed of needs.neededParts(id)) {
      const kind = parts.get(needed)?.kind;
      if (kind !== undefined) kinds.add(kind);
    }
    const seen = new Set<string>();
    for (const rule of kindRules) {
      for (const layer of rule.reaches) {
        const name = layerName(layer);
        if (seen.has(name)) continue;
        seen.add(name);
        const options = typeof layer === "string" ? [layer] : layer;
        if (options.some((kind) => kinds.has(kind))) continue;
        const reason = rule.reason === undefined ? "" : ` ${rule.reason}`;
        faults.push({
          level: rule.level ?? "error",
          code: "reach-missing",
          at: id,
          other: name,
          message: `The ${part.kind} "${id}" needs no part of the layer "${name}".${reason}`,
        });
      }
    }
  }
  return faults;
}
