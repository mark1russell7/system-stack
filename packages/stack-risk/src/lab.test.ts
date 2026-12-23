import { SAMPLE_STACK, STACK_SCHEMA, type Stack } from "@mark1russell7/system-stack";
import { SYSTEM_LAYERS } from "@mark1russell7/system-stack/catalog";
import { wilson, Z95 } from "@mark1russell7/rigor-statistics";
import { describe, expect, it } from "vitest";
import { cutChance, LAB_READ_DAYS, LAB_READ_SCHEMA, labCells, labFaults, type LabRead, type LabRun } from "./lab.ts";
import { RISK_SCHEMA, type RiskLayer } from "./layer.ts";
import { SAMPLE_RISK } from "./sample.ts";
import { parseLabRead } from "./schema.ts";

// Made-up parts and times. No record names a real lab.

const TODAY = "2026-11-16";

/** A site on two copies: the second copy waits for 10 seconds, and it is ready after 5 or 30 seconds more. */
const STACK: Stack = {
  schema: STACK_SCHEMA,
  parts: [
    { id: "power", kind: "power", name: "The power" },
    { id: "one", kind: "host", name: "The first copy", needs: ["power"] },
    { id: "two", kind: "host", name: "The second copy", needs: ["power"] },
    { id: "other", kind: "host", name: "A host that the site does not need" },
    { id: "site", kind: "function", name: "The site", needs: [{ any: ["one", "two"] }] },
  ],
};
const RISK: RiskLayer = {
  schema: RISK_SCHEMA,
  goals: [{ part: "site", survives: 1, within: 20 }],
  chances: [
    { part: "one", works: 0.5 },
    { part: "two", works: 0.5, low: 0.4, high: 0.6, wait: 10, delay: [{ within: 5, chance: 0.9 }, { within: 30, chance: 1 }] },
  ],
};
const HOSTS = { id: "host", kinds: ["host"] };
const POWER = { id: "power", kinds: ["power"] };
const LAYERS = [POWER, HOSTS];

const run = (cut: string, times: LabRun["times"], part = "site"): LabRun => ({ part, cut, times, source: "Run 1 of the test lab." });
const read = (...runs: LabRun[]): LabRead => ({ schema: LAB_READ_SCHEMA, date: TODAY, reader: "test", runs });
/** A read with a correct run of each layer. */
const good = [run("power", [null, null]), run("one", [12, 14, 15])];
const codes = (value: LabRead, risk = RISK) => labFaults(risk, STACK, LAYERS, value, TODAY).map((fault) => [fault.level, fault.code, fault.at]);

describe("labCells", () => {
  it("gives a cell for each part of a layer that the goal needs, with the result of the records", () => {
    expect(labCells(RISK, STACK, LAYERS)).toEqual([
      { part: "site", layer: "power", cut: "power", works: false },
      { part: "site", layer: "host", cut: "one", works: true },
      { part: "site", layer: "host", cut: "two", works: true },
    ]);
  });

  it("does not cut the part with the goal, and uses the first goal of a part", () => {
    const risk: RiskLayer = { schema: RISK_SCHEMA, goals: [{ part: "one", survives: 0 }, { part: "one", survives: 1 }] };
    expect(labCells(risk, STACK, LAYERS)).toEqual([{ part: "one", layer: "power", cut: "power", works: false }]);
  });

  it("takes the layers of the catalog", () => {
    const cells = labCells(SAMPLE_RISK, SAMPLE_STACK, SYSTEM_LAYERS);
    expect(cells.length).toBeGreaterThan(5);
    // The phone and the reader have no second copy. Each host of the program has one.
    expect(cells.find((cell) => cell.cut === "phone")?.works).toBe(false);
    expect(cells.find((cell) => cell.cut === "home-host")?.works).toBe(true);
  });
});

describe("cutChance", () => {
  it("uses the wait and the delay of the records, and not their chance to work", () => {
    expect(cutChance(RISK, STACK, { part: "site", cut: "one" }, 9)).toBe(0);
    expect(cutChance(RISK, STACK, { part: "site", cut: "one" }, 20)).toBe(0.9);
    expect(cutChance(RISK, STACK, { part: "site", cut: "one" }, 40)).toBe(1);
    // The first copy has no delay, so the cut of the second copy has no effect.
    expect(cutChance(RISK, STACK, { part: "site", cut: "two" }, 0)).toBe(1);
    expect(cutChance(RISK, STACK, { part: "site", cut: "power" }, 40)).toBe(0);
  });

  it("uses the wait of a record of a kind", () => {
    const risk: RiskLayer = { schema: RISK_SCHEMA, goals: [], kinds: [{ kind: "host", works: 0.5, wait: 30, source: "An example" }] };
    expect(cutChance(risk, STACK, { part: "site", cut: "one" }, 29)).toBe(0);
    expect(cutChance(risk, STACK, { part: "site", cut: "one" }, 30)).toBe(1);
  });
});

describe("labFaults", () => {
  it("gives no fault for runs that agree with the records", () => {
    expect(codes(read(...good))).toEqual([]);
  });

  it("gives one warning for each layer of a goal with no run", () => {
    expect(codes(read())).toEqual([["warning", "lab-gap", "site"], ["warning", "lab-gap", "site"]]);
    const [gap, ...rest] = labFaults(RISK, STACK, LAYERS, read(run("power", [null])), TODAY);
    expect(rest).toEqual([]);
    expect(gap?.message).toContain("layer host");
    expect(gap?.message).toContain("one, two");
  });

  it("finds a run with no cell: a part that the goal does not need, or a part with no goal", () => {
    expect(codes(read(...good, run("other", [0]), run("power", [null], "one")))).toEqual([["error", "lab-unknown", "site"], ["error", "lab-unknown", "one"]]);
  });

  it("finds a function that did not work again, although the records tell that it survives", () => {
    const risk: RiskLayer = { ...RISK, goals: [{ part: "site", survives: 1 }] };
    const faults = labFaults(risk, STACK, LAYERS, read(...good, run("two", [0, 0, 0, null])), TODAY);
    expect(faults.map((fault) => fault.code)).toEqual(["lab-stops"]);
    expect(faults[0]?.message).toContain("in 1 of 4 runs");
  });

  it("finds a function that worked, although the records tell that the cut stops it", () => {
    const faults = labFaults(RISK, STACK, LAYERS, read(run("power", [null, 0]), run("one", [12])), TODAY);
    expect(faults.map((fault) => fault.code)).toEqual(["lab-works"]);
    expect(faults[0]?.message).toContain("in 1 of 2 runs");
  });

  it("finds runs that are later than the delays of the records permit", () => {
    // The model has 0.9 within 20 s. The high end of 9 of 20 is below it, and the high end of 17 of 20 is not.
    const times = (inTime: number): number[] => Array.from({ length: 20 }, (_, index) => (index < inTime ? 20 : 20.1));
    expect(wilson(9, 20, Z95).high).toBeLessThan(0.9);
    expect(wilson(17, 20, Z95).high).toBeGreaterThan(0.9);
    expect(codes(read(run("power", [null]), run("one", times(9))))).toEqual([["error", "lab-late", "site"]]);
    expect(codes(read(run("power", [null]), run("one", times(17))))).toEqual([]);
  });

  it("gives no fault for runs that are all in time, when the records give the chance 1", () => {
    expect(cutChance(RISK, STACK, { part: "site", cut: "two" }, 20)).toBe(1);
    for (let total = 1; total <= 200; total += 1) {
      expect(codes(read(...good, run("two", Array.from({ length: total }, () => 0))))).toEqual([]);
    }
  });

  it("does not examine the time of a goal with no limit of time", () => {
    const risk: RiskLayer = { ...RISK, goals: [{ part: "site", survives: 1 }] };
    expect(codes(read(run("power", [null]), run("one", Array.from({ length: 20 }, () => 5000))), risk)).toEqual([]);
  });

  it("counts a run that did not work again as late", () => {
    const times = Array.from({ length: 20 }, (_, index) => (index < 9 ? 12 : null));
    expect(codes(read(run("power", [null]), run("one", times)))).toEqual([["error", "lab-stops", "site"], ["error", "lab-late", "site"]]);
  });

  it("finds an old read and a read after today, but no old read with no runs", () => {
    const at = (date: string, value: LabRead, options = {}) => labFaults(RISK, STACK, [], { ...value, runs: value.runs, date }, TODAY, options).map((fault) => [fault.code, fault.at]).filter(([code]) => code !== "lab-unknown");
    expect(LAB_READ_DAYS).toBe(35);
    expect(at("2026-10-12", read(...good))).toEqual([]);
    expect(at("2026-10-11", read(...good))).toEqual([["lab-read-old", "lab-read"]]);
    expect(at("2026-10-11", read(...good), { maxDays: 36 })).toEqual([]);
    expect(at("2026-10-11", read())).toEqual([]);
    expect(at("2026-11-17", read(), { at: "lab.json" })).toEqual([["lab-read-date", "lab.json"]]);
    expect(() => at("2026-02-30", read())).toThrow(RangeError);
  });
});

describe("parseLabRead", () => {
  it("gives the read of a correct JSON", () => {
    const value = read(...good);
    expect(parseLabRead(JSON.parse(JSON.stringify(value)))).toEqual({ ok: true, read: value });
  });

  it("refuses an empty list of times, a negative time, two records of one cell and an unknown key", () => {
    const errors = (value: unknown): string => {
      const parsed = parseLabRead(value);
      return parsed.ok ? "" : parsed.errors.join("\n");
    };
    expect(errors(read(run("one", [])))).toContain("runs.0.times");
    expect(errors(read(run("one", [-1])))).toContain("runs.0.times.0");
    expect(errors(read(run("one", [1]), run("one", [2])))).toContain("The cut of one for site has two records.");
    expect(errors({ ...read(), extra: 1 })).toContain("extra");
  });
});
