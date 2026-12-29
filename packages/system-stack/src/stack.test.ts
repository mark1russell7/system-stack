import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { neededParts, needsIndex, STACK_SCHEMA, type Need, type Part, type Stack } from "./stack.ts";

const part = (id: string, ...needs: Need[]): Part => ({ id, kind: "part", needs });
const stack = (...parts: Part[]): Stack => ({ schema: STACK_SCHEMA, parts });

describe("neededParts", () => {
  const needs = stack(part("a", "b", { any: ["c", { all: ["d"] }] }), part("b", "e"), part("c"), part("d"), part("e", "a"), part("f", "a"));

  it("gives each part that a part needs, directly or through other parts", () => {
    expect([...neededParts(needs, "f")].sort()).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("does not give the part itself, also in a cycle of needs", () => {
    expect([...neededParts(needs, "a")].sort()).toEqual(["b", "c", "d", "e"]);
  });

  it("gives a need that names no part of the stack", () => {
    expect([...neededParts(stack(part("a", "missing")), "a")]).toEqual(["missing"]);
    expect([...neededParts(stack(part("a", "b"), part("b", "missing")), "a")].sort()).toEqual(["b", "missing"]);
  });

  it("gives no part for a part with no needs, and for no part of the stack", () => {
    expect(neededParts(needs, "c").size).toBe(0);
    expect(neededParts(needs, "missing").size).toBe(0);
  });

  it("uses the needs of the first part of an id that two parts have", () => {
    expect([...neededParts(stack(part("a", "b"), part("a", "c"), part("b"), part("c")), "a")]).toEqual(["b"]);
  });

  it("gives a part that is a need of itself as no need", () => {
    expect(neededParts(stack(part("a", "a")), "a").size).toBe(0);
  });
});

describe("needsIndex", () => {
  /** Stacks with cycles, two parts of one id and needs that name no part. */
  const ids = ["a", "b", "c", "d", "e", "missing"];
  const need = fc.oneof(fc.constantFrom(...ids), fc.record({ any: fc.array(fc.constantFrom(...ids), { maxLength: 3 }) }), fc.record({ all: fc.array(fc.constantFrom(...ids), { maxLength: 3 }) }));
  const stacks = fc.array(fc.tuple(fc.constantFrom(...ids.slice(0, -1)), fc.array(need, { maxLength: 3 })), { maxLength: 8 }).map((parts) => stack(...parts.map(([id, needs]) => part(id, ...needs))));

  it("gives the same parts as neededParts, in the same order", async () => {
    await fc.assert(
      fc.property(stacks, (each) => {
        const index = needsIndex(each);
        for (const id of [...ids, "no-part"]) expect([...index.neededParts(id)]).toEqual([...neededParts(each, id)]);
      }),
      { seed: 20261223, numRuns: 300 },
    );
  });

  it("gives one index for one stack object, and another index for a copy with other parts", () => {
    const first = stack(part("a", "b"), part("b"));
    expect(needsIndex(first)).toBe(needsIndex(first));
    expect(needsIndex(first).neededParts("a")).toBe(needsIndex(first).neededParts("a"));
    expect([...needsIndex({ ...first, parts: [part("a", "c")] }).neededParts("a")]).toEqual(["c"]);
    expect([...needsIndex(first).neededParts("a")]).toEqual(["b"]);
  });

  it("is not changed by a change of the set of neededParts", () => {
    const first = stack(part("a", "b"), part("b"));
    needsIndex(first);
    neededParts(first, "a").clear();
    expect([...needsIndex(first).neededParts("a")]).toEqual(["b"]);
  });
});
