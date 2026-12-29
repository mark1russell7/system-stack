import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { SYSTEM_LAYERS, SYSTEM_REACH } from "./catalog.ts";
import { holdKnown, KNOWN_SCHEMA } from "./known.ts";
import { checkReach, layerName, REACH_SCHEMA, type ReachRule } from "./reach.ts";
import { SAMPLE_STACK } from "./sample.ts";
import { parseReach } from "./schema.ts";
import { STACK_SCHEMA, type Part, type Stack } from "./stack.ts";

const stack = (parts: readonly Part[]): Stack => ({ schema: STACK_SCHEMA, parts });
const gaps = (value: Stack, rules: readonly ReachRule[]): string[] => checkReach(value, rules).map((fault) => `${fault.level} ${fault.at} ${fault.other}`);
const hostRule: ReachRule = { kind: "host", reaches: ["power", "site"] };

describe("checkReach", () => {
  it("gives a fault for each layer that a part does not reach", () => {
    const value = stack([{ id: "h", kind: "host" }]);
    expect(checkReach(value, [hostRule])).toEqual([
      { level: "error", code: "reach-missing", at: "h", other: "power", message: 'The host "h" needs no part of the layer "power".' },
      { level: "error", code: "reach-missing", at: "h", other: "site", message: 'The host "h" needs no part of the layer "site".' },
    ]);
  });

  it("finds a layer through other parts", () => {
    const value = stack([
      { id: "site-a", kind: "site" },
      { id: "power-a", kind: "power", needs: ["site-a"] },
      { id: "m", kind: "machine", needs: ["power-a"] },
      { id: "h", kind: "host", needs: ["m"] },
    ]);
    expect(gaps(value, [hostRule])).toEqual([]);
  });

  it("counts a need of an any list, because it examines the records and not the chances", () => {
    const value = stack([
      { id: "p1", kind: "power" },
      { id: "s1", kind: "site" },
      { id: "h", kind: "host", needs: [{ any: ["p1", "x"] }, { all: ["s1"] }] },
    ]);
    expect(gaps(value, [hostRule])).toEqual([]);
  });

  it("accepts one kind of a layer with a list of kinds", () => {
    const value = stack([
      { id: "ups", kind: "battery" },
      { id: "h", kind: "host", needs: ["ups"] },
    ]);
    expect(gaps(value, [{ kind: "host", reaches: [["power", "battery"], "site"] }])).toEqual(["error h site"]);
  });

  it("names a layer of a list by its kinds joined with a bar", () => {
    expect(layerName(["power", "battery"])).toBe("power|battery");
    expect(layerName("power")).toBe("power");
    const value = stack([{ id: "h", kind: "host" }]);
    expect(gaps(value, [{ kind: "host", reaches: [["power", "battery"]] }])).toEqual(["error h power|battery"]);
  });

  it("gives the level and the reason of the rule", () => {
    const value = stack([{ id: "h", kind: "host" }]);
    const [fault] = checkReach(value, [{ kind: "host", reaches: ["power"], level: "warning", reason: "A host stops with its power." }]);
    expect(fault).toEqual({
      level: "warning",
      code: "reach-missing",
      at: "h",
      other: "power",
      message: 'The host "h" needs no part of the layer "power". A host stops with its power.',
    });
  });

  it("gives one fault for a layer of two rules of one kind, with the first rule", () => {
    const value = stack([{ id: "h", kind: "host" }]);
    const rules: ReachRule[] = [
      { kind: "host", reaches: ["power"], level: "warning" },
      { kind: "host", reaches: ["power", "site"] },
    ];
    expect(gaps(value, rules)).toEqual(["warning h power", "error h site"]);
  });

  it("does not count the part itself, a need with no part, or a part of a different kind", () => {
    const value = stack([
      { id: "n", kind: "network" },
      { id: "h", kind: "host", needs: ["n", "ghost"] },
    ]);
    expect(gaps(value, [{ kind: "host", reaches: ["host", "power"] }])).toEqual(["error h host", "error h power"]);
  });

  it("does not stop on a cycle of needs", () => {
    const value = stack([
      { id: "a", kind: "host", needs: ["b"] },
      { id: "b", kind: "power", needs: ["a"] },
    ]);
    expect(gaps(value, [{ kind: "host", reaches: ["power"] }])).toEqual([]);
  });

  it("examines only the parts of the kinds of the rules, in the order of the parts", () => {
    const value = stack([
      { id: "h2", kind: "host" },
      { id: "x", kind: "service" },
      { id: "h1", kind: "host" },
    ]);
    expect(gaps(value, [{ kind: "host", reaches: ["power"] }])).toEqual(["error h2 power", "error h1 power"]);
  });

  it("removes the fault of a layer when a needed part of that layer comes, and adds no other fault", async () => {
    const kinds = ["power", "site", "network", "resolver"];
    await fc.assert(
      fc.property(fc.subarray(kinds), fc.constantFrom(...kinds), (present, added) => {
        const parts: Part[] = present.map((kind) => ({ id: `p-${kind}`, kind }));
        const rules = [{ kind: "host", reaches: kinds }];
        const before = gaps(stack([...parts, { id: "h", kind: "host", needs: parts.map((part) => part.id) }]), rules);
        const after = gaps(stack([...parts, { id: "q", kind: added }, { id: "h", kind: "host", needs: [...parts.map((part) => part.id), "q"] }]), rules);
        expect(after).toEqual(before.filter((fault) => fault !== `error h ${added}`));
      }),
    );
  });

  it("reads the needs of each part one time, for each count of parts", () => {
    let reads = 0;
    const parts = Array.from({ length: 40 }, (_, at): Part => ({
      id: `h-${String(at)}`,
      kind: "host",
      get needs() {
        reads += 1;
        return at === 0 ? [] : [`h-${String(at - 1)}`];
      },
    }));
    expect(checkReach(stack(parts), [hostRule])).toHaveLength(80);
    expect(reads).toBe(parts.length);
  });

  it("lets a known/1 entry hold one layer of one part", () => {
    const value = stack([{ id: "h", kind: "host" }]);
    const known = [{ code: "reach-missing", at: "h", other: "site", reason: "The site is not recorded yet.", until: "2026-12-13" }];
    const held = holdKnown(checkReach(value, [hostRule]), known, { today: "2026-12-01" });
    expect(held.map((fault) => `${fault.level} ${fault.other ?? ""}`)).toEqual(["error power", "warning site"]);
    expect(KNOWN_SCHEMA).toBe("known/1");
  });
});

describe("the catalog of the layers", () => {
  it("has each kind in one layer, and each layer has a kind", () => {
    const kinds = SYSTEM_LAYERS.flatMap((layer) => layer.kinds);
    expect(new Set(kinds).size).toBe(kinds.length);
    expect(SYSTEM_LAYERS.every((layer) => layer.kinds.length > 0)).toBe(true);
    expect(new Set(SYSTEM_LAYERS.map((layer) => layer.id)).size).toBe(SYSTEM_LAYERS.length);
  });

  it("names in its rules only the kinds of its layers", () => {
    const kinds = new Set(SYSTEM_LAYERS.flatMap((layer) => layer.kinds));
    for (const rule of SYSTEM_REACH.rules) {
      expect(kinds.has(rule.kind)).toBe(true);
      for (const layer of rule.reaches) for (const kind of typeof layer === "string" ? [layer] : layer) expect(kinds.has(kind)).toBe(true);
    }
  });

  it("finds the missing layers of the hosts of the sample stack", () => {
    expect(gaps(SAMPLE_STACK, SYSTEM_REACH.rules)).toEqual([
      "error phone power",
      "error phone network",
      "error home-host machine",
      "error home-host site",
      "error home-host resolver",
      "error cloud-host machine",
      "error cloud-host site",
      "error cloud-host power",
      "error cloud-host network",
      "error cloud-host resolver",
    ]);
  });
});

describe("parseReach", () => {
  it("reads the rules of the catalog", () => {
    expect(parseReach(SYSTEM_REACH)).toEqual({ ok: true, rules: SYSTEM_REACH });
  });

  it("refuses a rule with an empty list of kinds, an unknown level or an unknown field", () => {
    const read = parseReach({
      schema: REACH_SCHEMA,
      rules: [
        { kind: "host", reaches: [[]] },
        { kind: "host", reaches: ["power"], level: "fatal" },
        { kind: "host", reaches: ["power"], extra: 1 },
      ],
    });
    expect(read.ok).toBe(false);
    if (!read.ok) expect(read.errors.length).toBe(3);
  });

  it("refuses a list of another format", () => {
    expect(parseReach({ schema: "stack/1", rules: [] }).ok).toBe(false);
  });
});
