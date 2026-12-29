import { SAMPLE_STACK, STACK_SCHEMA, type Stack } from "@mark1russell7/system-stack";
import * as fc from "fast-check";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkRisk } from "./check.ts";
import { deliveryOrder, pathsFor, type DeliveryOptions, type DeliveryOrder } from "./delivery.ts";
import { joinRisk } from "./join.ts";
import { RISK_SCHEMA, type DeliveryPath, type RiskLayer } from "./layer.ts";
import { SAMPLE_RISK, SAMPLE_TODAY } from "./sample.ts";
import { parseRisk } from "./schema.ts";

type Exact = Extract<DeliveryOrder, { kind: "exact" }>;

/** A stack with the function "message" and one part for each chance. */
function flat(works: Readonly<Record<string, number>>, paths: readonly DeliveryPath[]): { layer: RiskLayer; stack: Stack } {
  const ids = Object.keys(works);
  return {
    stack: { schema: STACK_SCHEMA, parts: [...ids.map((id) => ({ id, kind: "service" })), { id: "message", kind: "function" }] },
    layer: { schema: RISK_SCHEMA, goals: [], chances: ids.map((id) => ({ part: id, works: works[id] ?? 1 })), paths },
  };
}

function order(layer: RiskLayer, stack: Stack, options: DeliveryOptions = {}, part = "message"): Exact {
  const result = deliveryOrder(layer, stack, part, options);
  if (result.kind !== "exact") throw new Error("The order has no result.");
  return result;
}

const names = (result: Exact): string[] => result.steps.map((step) => step.path);
const path = (id: string, needs: readonly string[], more: Partial<DeliveryPath> = {}): DeliveryPath => ({ id, for: "message", needs, ...more });

describe("the text of the paths in the README", () => {
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  const section = /^## The order of the paths of a message\n(.*?)^## /msu.exec(readme)?.[1] ?? "";

  it("names no part of one application, so each application can use it", () => {
    expect(section).toContain("deliveryOrder(layer, stack");
    expect(section.match(/alert\w*/giu)).toBeNull();
  });

  it("shows the order that the function gives for the records of the example", () => {
    const needs = [{ any: ["program-home", "program-cloud"] }, { any: ["push", "call"] }, "phone", "reader"];
    const stack: Stack = { ...SAMPLE_STACK, parts: [...SAMPLE_STACK.parts, { id: "message", kind: "function", needs }] };
    const paths = [
      path("push-cloud", ["program-cloud", "push", "phone", "reader"], { cost: 0 }),
      path("push-home", ["program-home", "push", "phone", "reader"], { cost: 0 }),
      path("call-home", ["program-home", "call", "phone", "reader"], { cost: 0.02 }),
    ];
    const result = order({ ...SAMPLE_RISK, paths }, stack);
    const shown = [...section.matchAll(/\{ path: "([^"]+)", start: 0, timeout: 0, alone: ([\d.]+), given: ([\d.]+), after: ([\d.]+) \}/gu)];
    expect(shown.map((match) => match.slice(1))).toEqual(result.steps.map((step) => [step.path, String(step.alone), String(step.given), String(step.after)]));
    expect(section).toContain(`chance: ${String(result.chance)}, low: ${String(result.low)}, high: ${String(result.high)}, cost: ${String(result.cost)}`);
    for (const record of paths) expect(section).toContain(`{ id: "${record.id}", for: "message", needs: ${JSON.stringify(record.needs).replaceAll(",", ", ")}, cost: ${String(record.cost)} }`);
  });
});

describe("the order of the paths", () => {
  it("puts a path with no shared part before a better path that shares its parts with the first path", () => {
    // Alone, the second path of the home network (0.891) is better than the radio (0.8). After a failure of the first path,
    // the home network is possibly down, so the radio is the better next try.
    const { layer, stack } = flat({ net: 0.9, push: 0.999, mail: 0.99, radio: 0.8 }, [path("push", ["net", "push"]), path("mail", ["net", "mail"]), path("radio", ["radio"])]);
    const result = order(layer, stack);
    expect(names(result)).toEqual(["push", "radio", "mail"]);
    const [push, radio, mail] = result.steps;
    expect(push?.alone).toBeCloseTo(0.8991, 12);
    expect(push?.given).toBeCloseTo(0.8991, 12);
    expect(radio?.given).toBeCloseTo(0.8, 12);
    expect(mail?.alone).toBeCloseTo(0.891, 12);
    // The mail helps only when the network works and the push service does not: 0.9 * 0.001 * 0.99 of the failures of push.
    expect(mail?.given).toBeCloseTo((0.9 * 0.001 * 0.99) / (1 - 0.8991), 9);
    expect(result.chance).toBeCloseTo(1 - (1 - 0.9 * (1 - 0.001 * 0.01)) * 0.2, 12);
  });

  it("changes with the parts that are down at this time, and names each path that is down", () => {
    const { layer, stack } = flat({ net: 0.9, push: 0.999, mail: 0.99, radio: 0.8 }, [path("push", ["net", "push"]), path("mail", ["net", "mail"]), path("radio", ["radio"])]);
    expect(names(order(layer, stack, { down: ["push"] }))).toEqual(["mail", "radio"]);
    const dark = order(layer, stack, { down: ["net"] });
    expect(names(dark)).toEqual(["radio"]);
    expect(dark.left).toEqual([{ path: "push", why: "down" }, { path: "mail", why: "down" }]);
    expect(order(layer, stack, { down: ["net", "radio"] })).toMatchObject({ steps: [], chance: 0, low: 0, high: 0, cost: 0 });
  });

  it("leaves out a path that is too small for the message", () => {
    const { layer, stack } = flat({ radio: 0.9, net: 0.5 }, [path("radio", ["radio"], { capacity: 200 }), path("net", ["net"])]);
    expect(names(order(layer, stack, { bytes: 200 }))).toEqual(["radio", "net"]);
    expect(order(layer, stack, { bytes: 201 })).toMatchObject({ steps: [{ path: "net" }], left: [{ path: "radio", why: "capacity" }] });
  });

  it("leaves out a path that adds no chance", () => {
    const { layer, stack } = flat({ net: 0.9, push: 0.9 }, [path("a", ["net"]), path("b", ["net", "push"])]);
    expect(order(layer, stack)).toMatchObject({ steps: [{ path: "a" }], left: [{ path: "b", why: "covered" }] });
  });

  it("puts the cheaper path, the faster path and then the smaller id first when the chances are equal", () => {
    const works = { a: 0.9, b: 0.9, c: 0.9, d: 0.9 };
    const { layer, stack } = flat(works, [path("d", ["d"]), path("c", ["c"], { cost: 2 }), path("b", ["b"], { cost: 1, delay: [{ within: 9, chance: 1 }] }), path("a", ["a"], { cost: 1, delay: [{ within: 5, chance: 1 }] })]);
    expect(names(order(layer, stack))).toEqual(["a", "b", "c", "d"]);
    const same = flat({ a: 0.9, b: 0.9 }, [path("b", ["b"]), path("a", ["a"])]);
    expect(names(order(same.layer, same.stack))).toEqual(["a", "b"]);
  });

  it("starts each path after the time-out of the path before it, and stops at the limit of time", () => {
    const { layer, stack } = flat({ a: 0.9, b: 0.8, c: 0.7 }, [
      path("a", ["a"], { delay: [{ within: 5, chance: 0.9 }, { within: 60, chance: 1 }], timeout: 30 }),
      path("b", ["b"], { delay: [{ within: 10, chance: 0.5 }, { within: 40, chance: 1 }] }),
      path("c", ["c"], { delay: [{ within: 100, chance: 1 }] }),
    ]);
    const free = order(layer, stack);
    // The path "a" delivers in its time-out of 30 seconds with 0.9 * 0.9. The path "b" waits for its last delay point.
    expect(free.steps.map(({ path: id, start, timeout }) => [id, start, timeout])).toEqual([["a", 0, 30], ["b", 30, 40], ["c", 70, 100]]);
    expect(free.steps[0]?.alone).toBeCloseTo(0.81, 12);
    const short = order(layer, stack, { within: 45 });
    expect(short.steps.map(({ path: id, start, timeout }) => [id, start, timeout])).toEqual([["a", 0, 30], ["b", 30, 15]]);
    expect(short.steps[1]?.alone).toBeCloseTo(0.4, 12);
    expect(short.left).toEqual([{ path: "c", why: "late" }]);
    expect(order(layer, stack, { within: 0 })).toMatchObject({ steps: [], chance: 0 });
  });

  it("gives the expected cost: a path costs money only when the message gets to it", () => {
    const { layer, stack } = flat({ a: 0.9, b: 0.8 }, [path("a", ["a"], { cost: 0 }), path("b", ["b"], { cost: 0.5 })]);
    expect(order(layer, stack).cost).toBeCloseTo(0.05, 12);
    const open = flat({ a: 0.9, b: 0.8 }, [path("a", ["a"], { cost: 0 }), path("b", ["b"])]);
    expect(order(open.layer, open.stack).cost).toBeUndefined();
  });

  it("gives the low end 0 and the name of each part with no chance record", () => {
    const { layer, stack } = flat({ a: 0.9 }, [path("a", ["a", "x"])]);
    expect(order(layer, { ...stack, parts: [...stack.parts, { id: "x", kind: "service" }] })).toMatchObject({ chance: 0.9, low: 0, high: 0.9, assumed: ["x"] });
  });

  it("gives no order when a search or a calculation passes its limit", () => {
    const { layer, stack } = flat({ a: 0.9, b: 0.8, c: 0.7 }, [path("p", ["a", "b"]), path("q", ["b", "c"]), path("r", ["a", "c"])]);
    expect(deliveryOrder(layer, stack, "message", { maxSets: 1 })).toEqual({ kind: "budget" });
    expect(deliveryOrder(layer, stack, "message", { maxSteps: 1 })).toEqual({ kind: "budget" });
  });

  it("refuses a value that is not valid", () => {
    const { layer, stack } = flat({ a: 0.9 }, [path("a", ["a"])]);
    expect(() => deliveryOrder(layer, stack, "message", { within: -1 })).toThrow(RangeError);
    expect(() => deliveryOrder(layer, stack, "message", { bytes: Number.NaN })).toThrow(RangeError);
    for (const bad of [{ cost: -1 }, { capacity: Number.NaN }, { timeout: Infinity }, { delay: [{ within: 2, chance: 1 }, { within: 1, chance: 1 }] }]) {
      expect(() => deliveryOrder({ ...layer, paths: [path("a", ["a"], bad)] }, stack, "message")).toThrow(RangeError);
    }
  });
});

describe("the laws of the order", () => {
  const PARTS = ["a", "b", "c", "d", "e"];
  const chance = fc.integer({ min: 1, max: 19 }).map((value) => value / 20);
  const arbitrary = fc.record({
    works: fc.tuple(chance, chance, chance, chance, chance),
    paths: fc.array(fc.record({ needs: fc.subarray(PARTS, { minLength: 1 }), inTime: chance, seconds: fc.integer({ min: 1, max: 9 }) }), { minLength: 1, maxLength: 4 }),
    down: fc.subarray(PARTS, { maxLength: 2 }),
  });

  /** The chance that one or more of the paths deliver, by a count over each state of each part. It uses no code of the package. */
  function counted(works: readonly number[], down: readonly string[], paths: readonly { needs: readonly string[]; inTime: number }[]): number {
    let sum = 0;
    for (let state = 0; state < 2 ** PARTS.length; state += 1) {
      const up = (id: string): boolean => (state & (1 << PARTS.indexOf(id))) !== 0 && !down.includes(id);
      const weight = PARTS.reduce((product, _, at) => product * ((state & (1 << at)) !== 0 ? (works[at] ?? 0) : 1 - (works[at] ?? 0)), 1);
      sum += weight * (1 - paths.reduce((miss, entry) => miss * (entry.needs.every(up) ? 1 - entry.inTime : 1), 1));
    }
    return sum;
  }

  it("takes the path with the largest chance given the failure of the paths before it, equal to a count of each state", async () => {
    await fc.assert(
      fc.property(arbitrary, ({ works, paths, down }) => {
        const { layer, stack } = flat(
          Object.fromEntries(PARTS.map((id, at) => [id, works[at] ?? 1])),
          paths.map((entry, at) => path(`p${String(at)}`, entry.needs, { delay: [{ within: entry.seconds, chance: entry.inTime }] })),
        );
        const result = order(layer, stack, { down });
        const tried: (typeof paths)[number][] = [];
        let last = 0;
        for (const step of result.steps) {
          const open = paths.filter((entry) => !tried.includes(entry));
          const best = Math.max(...open.map((entry) => counted(works, down, [...tried, entry])));
          const taken = paths[Number(step.path.slice(1))];
          if (taken === undefined) throw new Error("The step names no path.");
          expect(step.alone).toBeCloseTo(counted(works, down, [taken]), 9);
          tried.push(taken);
          expect(step.after).toBeCloseTo(best, 9);
          expect(step.after).toBeCloseTo(counted(works, down, tried), 9);
          expect(step.given).toBeCloseTo((step.after - last) / (1 - last), 9);
          last = step.after;
        }
        // With no limit of time, no path with a chance is lost: the order has the chance of all the paths together.
        expect(result.chance).toBeCloseTo(counted(works, down, paths), 9);
        expect(result.steps.length + result.left.length).toBe(paths.length);
      }),
      { numRuns: 150 },
    );
  });

  it("does not change with the sequence of the records", async () => {
    await fc.assert(
      fc.property(arbitrary, ({ works, paths, down }) => {
        const { layer, stack } = flat(Object.fromEntries(PARTS.map((id, at) => [id, works[at] ?? 1])), paths.map((entry, at) => path(`p${String(at)}`, entry.needs, { delay: [{ within: entry.seconds, chance: entry.inTime }] })));
        const turned = { ...layer, paths: [...(layer.paths ?? [])].reverse() };
        expect(order(turned, { ...stack, parts: [...stack.parts].reverse() }, { down }).steps).toEqual(order(layer, stack, { down }).steps);
      }),
      { numRuns: 60 },
    );
  });
});

describe("the paths of a layer", () => {
  const PATHS: readonly DeliveryPath[] = [
    { id: "push-cloud", for: "alert", needs: ["program-cloud", "push", "phone", "reader"], cost: 0 },
    { id: "push-home", for: "alert", needs: ["program-home", "push", "phone", "reader"], cost: 0 },
    { id: "call-home", for: "alert", needs: ["program-home", "call", "phone", "reader"], cost: 0.02 },
  ];
  const layer: RiskLayer = { ...SAMPLE_RISK, paths: PATHS };
  const codes = (paths: readonly DeliveryPath[]): string[] =>
    checkRisk({ ...layer, paths }, SAMPLE_STACK, { today: SAMPLE_TODAY }).filter((fault) => !["stop-set", "chance-low"].includes(fault.code)).map((fault) => `${fault.code} ${fault.at}`);

  it("orders the paths of the sample as the README tells", () => {
    const result = order(layer, SAMPLE_STACK, {}, "alert");
    // Alone, the push message from home is better than the call from home. After a failure of the first path, the call is
    // better: it shares neither the push service nor the program in the cloud with that path.
    expect(names(result)).toEqual(["push-cloud", "call-home", "push-home"]);
    expect(result.steps[2]?.alone).toBeGreaterThan(result.steps[1]?.alone ?? 1);
    expect(names(order(layer, SAMPLE_STACK, { down: ["push"] }, "alert"))).toEqual(["call-home"]);
    // The reader and the phone are in each path, so a second path helps much less than its chance alone tells.
    expect(result.steps[1]?.alone).toBeGreaterThan(0.9);
    expect(result.steps[1]?.given).toBeLessThan(0.3);
  });

  it("gives the paths of one function, each id one time", () => {
    const more = [...PATHS, { id: "other", for: "report", needs: ["push"] }, { id: "push-home", for: "alert", needs: [] }];
    expect(pathsFor({ ...layer, paths: more }, "alert")).toEqual(PATHS);
    expect(pathsFor(SAMPLE_RISK, "alert")).toEqual([]);
    expect(order(SAMPLE_RISK, SAMPLE_STACK, {}, "alert")).toMatchObject({ steps: [], left: [], chance: 0 });
  });

  it("passes the gate, and each wrong record is a fault", () => {
    expect(codes(PATHS)).toEqual([]);
    expect(codes([...PATHS, ...PATHS.slice(0, 1)])).toEqual(["path-duplicate alert"]);
    expect(codes([{ id: "x", for: "alert", needs: ["radio"] }])).toEqual(["path-part alert"]);
    expect(codes([{ id: "x", for: "nothing", needs: ["push"] }])).toEqual(["path-part nothing"]);
    expect(codes([{ id: "x", for: "alert", needs: ["program-home", "push", "phone", "reader"], cost: -1 }])).toEqual(["path-range alert"]);
    expect(codes([{ id: "x", for: "alert", needs: ["program-home", "push", "reader"] }])).toEqual(["path-short alert"]);
    // One of the two choices of the need is not sufficient.
    expect(codes([{ id: "x", for: "alert", needs: ["program-home", { any: ["push", "card"] }, "phone", "reader"] }])).toEqual(["path-short alert"]);
  });

  it("gives no-read when the search of a path passes the limit of the gate", () => {
    const wide = { id: "x", for: "alert", needs: [{ any: ["push", "call"] }, { any: ["program-home", "program-cloud"] }, "phone", "reader"] };
    const faults = checkRisk({ ...layer, goals: [], accepted: [], paths: [wide] }, SAMPLE_STACK, { today: SAMPLE_TODAY, maxSets: 1 });
    expect(faults.map((fault) => fault.code)).toEqual(["no-read"]);
  });

  it("reads the paths from JSON, and refuses a field that the format does not have", () => {
    expect(parseRisk(JSON.parse(JSON.stringify(layer)))).toEqual({ ok: true, layer });
    expect(parseRisk({ ...layer, paths: [{ ...PATHS[0], health: 1 }] }).ok).toBe(false);
    expect(parseRisk({ ...layer, paths: [{ id: "x", needs: [] }] }).ok).toBe(false);
  });

  it("joins the paths of the fragments, and one id in two fragments is a fault", () => {
    const part = (paths: readonly DeliveryPath[]): RiskLayer => ({ schema: RISK_SCHEMA, goals: [], paths });
    expect(joinRisk([{ from: "a", layer: part(PATHS.slice(0, 1)) }, { from: "b", layer: part(PATHS.slice(1)) }])).toEqual({ ok: true, layer: part(PATHS) });
    expect(joinRisk([{ from: "a", layer: part(PATHS) }, { from: "b", layer: part(PATHS.slice(1, 2)) }])).toEqual({ ok: false, errors: ['The fragments "a", "b" each have the path "push-home".'] });
  });
});
