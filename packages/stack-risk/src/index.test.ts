import { describe, expect, it } from "vitest";
import * as entry from "./index.ts";
import * as schema from "./schema.ts";

describe("the root entry", () => {
  it("has the format, the states, the chance, the gate and the sample", () => {
    expect(entry.RISK_SCHEMA).toBe("risk/1");
    for (const name of ["firstGoals", "chancesByPart", "isChance", "goalStates", "worksChance", "checkRisk", "joinRisk", "measuredFaults", "measuredChance", "withMeasured"] as const) {
      expect(entry[name]).toBeTypeOf("function");
    }
    expect(entry.RISK_CODES).toContain("no-read");
    expect(entry.SAMPLE_RISK.schema).toBe(entry.RISK_SCHEMA);
    expect(entry.SAMPLE_TODAY).toBe("2026-11-16");
    expect(entry.CHANCES_READ_SCHEMA).toBe("chances-read/1");
  });

  it("has no schema", () => {
    for (const name of ["riskSchema", "parseRisk", "chancesReadSchema", "parseChancesRead"]) expect(entry).not.toHaveProperty(name);
  });
});

describe("the entry /schema", () => {
  it("has the schemas and the reads of a risk layer and of measured chances", () => {
    expect(Object.keys(schema).sort()).toEqual(["chancesReadSchema", "parseChancesRead", "parseRisk", "riskSchema"]);
  });
});
