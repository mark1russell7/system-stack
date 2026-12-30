import * as layers from "@mark1russell7/coeval/layers";
import { describe, expect, it } from "vitest";
import * as catalog from "./catalog.ts";
import * as entry from "./index.ts";
import * as schema from "./schema.ts";

// The rules of `.dependency-cruiser.ts` hold the imports of the entries: only the entry `/schema` imports zod, and the
// root entry does not get to it.

describe("the root entry", () => {
  it("has the format, the question of what works, the check and the sample", () => {
    expect(entry.STACK_SCHEMA).toBe("stack/1");
    for (const name of ["needParts", "partNeeds", "partsById", "neededParts", "needsIndex", "layerParts", "needHolds", "working", "works", "stopped", "checkStack"] as const) {
      expect(entry[name]).toBeTypeOf("function");
    }
    expect(entry.SAMPLE_STACK.schema).toBe(entry.STACK_SCHEMA);
  });

  it("has the join of stacks, with the tools for the join of a layer", () => {
    for (const name of ["joinStacks", "joinRecords", "joinSetting"] as const) expect(entry[name]).toBeTypeOf("function");
    expect(entry.STACK_JOIN_CODES).toEqual(["fragment-name", "part-twice"]);
    // The tools are the functions of the layer contract, not a second copy.
    expect(entry.joinRecords).toBe(layers.joinRecords);
    expect(entry.joinSetting).toBe(layers.joinSetting);
  });

  it("has the hold of known faults", () => {
    expect(entry.KNOWN_SCHEMA).toBe("known/1");
    expect(entry.holdKnown).toBeTypeOf("function");
    expect(entry.KNOWN_CODES).toEqual(["known-date", "known-twice", "known-old", "known-unused"]);
  });

  it("has the reach check, with no layer of its own", () => {
    expect(entry.REACH_SCHEMA).toBe("reach/1");
    expect(entry.REACH_CODES).toEqual(["reach-missing"]);
    for (const name of ["checkReach", "layerName"] as const) expect(entry[name]).toBeTypeOf("function");
    for (const name of ["NETWORK_LAYERS", "SYSTEM_LAYERS", "SYSTEM_REACH"]) expect(entry).not.toHaveProperty(name);
  });

  it("has the shared functions for the records of a layer", () => {
    for (const name of ["firstRecords", "definedFields"] as const) expect(entry[name]).toBeTypeOf("function");
  });

  it("has no schema", () => {
    for (const name of ["stackSchema", "parseStack", "recordReader", "formErrors", "knownListSchema", "parseKnown", "reachRulesSchema", "parseReach"]) expect(entry).not.toHaveProperty(name);
  });
});

describe("the entry /schema", () => {
  it("has the schemas and the reads of a stack, of a list of known faults and of a list of reach rules", () => {
    expect(Object.keys(schema).sort()).toEqual([
      "formErrors",
      "knownFaultSchema",
      "knownListSchema",
      "needSchema",
      "parseKnown",
      "parseReach",
      "parseStack",
      "partSchema",
      "reachRuleSchema",
      "reachRulesSchema",
      "recordReader",
      "stackSchema",
    ]);
  });
});

describe("the entry /catalog", () => {
  it("has the layers of a computer system and their reach rules, and nothing more", () => {
    expect(Object.keys(catalog).sort()).toEqual(["NETWORK_LAYERS", "SYSTEM_LAYERS", "SYSTEM_REACH"]);
    expect(catalog.SYSTEM_REACH.schema).toBe(entry.REACH_SCHEMA);
  });
});
