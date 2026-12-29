import { dayNumber, STACK_SCHEMA, type Stack } from "@mark1russell7/system-stack";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { checkSpend } from "./check.ts";
import { SPEND_SCHEMA, type Limit, type Service, type SpendLayer } from "./layer.ts";
import { limitsOn } from "./limit-days.ts";
import { parseSpend } from "./schema.ts";
import { monthTotal, serviceStates, spendSpace } from "./states.ts";

const today = "2026-12-29";
const proof = { date: "2026-12-28", by: "The owner" };
const stack: Stack = { schema: STACK_SCHEMA, parts: [{ id: "a", kind: "account" }, { id: "x", kind: "program" }, { id: "y", kind: "program" }] };
const layer = (...services: Service[]): SpendLayer => ({ schema: SPEND_SCHEMA, currency: "USD", kinds: [], proofDays: 90, services });
const metered = (...limits: Limit[]): Service => ({ part: "a", billing: "metered", limits, proof });
const provider = (amount: number, from?: string): Limit => ({ kind: "provider", amount, ...(from === undefined ? {} : { from }) });
const on = (limits: readonly Limit[], date?: string): number[] => limitsOn(limits, date === undefined ? undefined : dayNumber(date)).map((limit) => limit.amount);
const faults = (service: Service, date: string = today): string[] => checkSpend(layer(service), stack, { today: date }).map((fault) => `${fault.level} ${fault.code}: ${fault.message}`);

describe("the limits in force on a day", () => {
  const law = [provider(0, "2026-12-28"), provider(55), provider(20, "2026-12-10")];

  it("are the limits with the newest first day until that day", () => {
    expect(["2026-12-09", "2026-12-10", "2026-12-27", "2026-12-28", "2027-03-01"].map((date) => on(law, date))).toEqual([[55], [20], [20], [0], [0]]);
  });

  it("are one law for each kind, and for each part that stops the use", () => {
    const limits: Limit[] = [provider(55), { kind: "code", amount: 30, stop: "x" }, { kind: "code", amount: 40, stop: "y", from: "2026-12-20" }, { kind: "alert", amount: 5 }, provider(9, "2026-12-20")];
    expect(on(limits, "2026-12-19")).toEqual([55, 30, 5]);
    expect(on(limits, "2026-12-20")).toEqual([30, 40, 5, 9]);
  });

  it("are all the limits of a record with no first day", () => {
    const limits = [provider(55), provider(20), provider(20)];
    expect(on(limits, today)).toEqual([55, 20, 20]);
    expect(on(limits)).toEqual([55, 20, 20]);
  });

  it("do not include a limit whose first day is not a date", () => {
    expect(on([provider(55), provider(0, "2026-02-30")], today)).toEqual([55]);
    expect(on([provider(0, "soon")], today)).toEqual([]);
  });

  it("give the limit that permits the most use when there is no date", () => {
    expect(on(law)).toEqual([55]);
    expect(on([provider(0), provider(55, "2026-12-28")])).toEqual([55]);
    expect(on([provider(0, "2026-12-28")])).toEqual([]);
    expect(limitsOn([{ kind: "prepaid", amount: 20 }, { kind: "prepaid", amount: 10, recharge: true, from: "2026-12-28" }], undefined)).toEqual([{ kind: "prepaid", amount: 10, recharge: true, from: "2026-12-28" }]);
  });

  it("are exactly one on each day, for a law with different first days and a limit before them", async () => {
    await fc.assert(
      fc.property(fc.uniqueArray(fc.integer({ min: 1, max: 31 }), { maxLength: 6 }), fc.integer({ min: 1, max: 31 }), (starts, day) => {
        const date = (number: number): string => `2026-12-${String(number).padStart(2, "0")}`;
        // The amount of each limit is its first day, and the limit with no first day has the amount 0.
        const limits = [...starts.map((start) => provider(start, date(start))), provider(0)];
        expect(on(limits, date(day))).toEqual([Math.max(0, ...starts.filter((start) => start <= day))]);
      }),
      { seed: 20261228, numRuns: 200 },
    );
  });
});

describe("the states of a layer with a limit that has a first day", () => {
  const record = layer(metered(provider(55), provider(0, "2026-12-28")));

  it("use the limit in force on the date", () => {
    expect(serviceStates(record, { today: "2026-12-27" })[0]).toMatchObject({ hardLimit: 55, monthMax: 55 });
    expect(serviceStates(record, { today })[0]).toMatchObject({ hardLimit: 0, monthMax: 0 });
    expect(monthTotal(record, { today })).toEqual({ bounded: 0, open: [] });
  });

  it("give a bound for each day when there is no date", () => {
    expect(monthTotal(record)).toEqual({ bounded: 55, open: [] });
    expect(monthTotal(layer(metered(provider(0, "2026-12-28"))))).toEqual({ bounded: 0, open: ["a"] });
  });

  it("use the date together with the parts that do not work", () => {
    const code = layer(metered(provider(55), { kind: "code", amount: 10, stop: "x", from: "2026-12-28" }));
    expect(monthTotal(code, { today, stack, down: [] })).toEqual({ bounded: 10, open: [] });
    expect(monthTotal(code, { today, stack, down: ["x"] })).toEqual({ bounded: 55, open: [] });
  });

  it("refuse a date that is not a date", () => {
    for (const run of [serviceStates, monthTotal, spendSpace]) expect(() => run(record, { today: "2026-12-32" })).toThrow(new RangeError('The date "2026-12-32" is not a date of the form YYYY-MM-DD.'));
  });

  it("use the first day of the next plan for the limits after an end", () => {
    const ending = (from: string): Service => ({ part: "a", billing: "free", ends: { date: "2027-01-31", next: { billing: "metered", limits: [provider(5, from)] } }, proof });
    expect(serviceStates(layer(ending("2027-02-01")), { today })[0]).toMatchObject({ nextLimit: 5 });
    expect(faults(ending("2027-02-01"))).toEqual([]);
    expect(faults(ending("2027-02-02"))).toEqual(['error end-open: The plan of "a" ends on 2027-01-31. After the end, the cost grows with the use, and it has no hard limit.']);
  });
});

describe("the gate of a limit with a first day", () => {
  it("passes for a limit that replaces a limit of the same kind", () => {
    expect(faults(metered(provider(55), provider(0, "2026-12-28")))).toEqual([]);
    expect(faults(metered(provider(55, "2026-10-01"), provider(0, "2026-12-28")))).toEqual([]);
  });

  it("refuses two limits of one kind with the same first day", () => {
    expect(faults(metered(provider(55, "2026-12-28"), provider(0, "2026-12-28")))).toEqual(['error limit-duplicate: Two limits of the kind "provider" of "a" have the same first day, 2026-12-28. The limit in force is not clear.']);
    expect(faults(metered(provider(55), provider(40), provider(0, "2026-12-28")))).toEqual([
      'error limit-duplicate: Two limits of the kind "provider" of "a" have no first day, and a different limit of the kind has one. The limit in force is not clear.',
    ]);
  });

  it("does not refuse two limits of one kind in a record with no first day, or two stops by code with different parts", () => {
    expect(faults(metered(provider(55), provider(40)))).toEqual([]);
    expect(faults(metered({ kind: "code", amount: 5, stop: "x", from: "2026-12-28" }, { kind: "code", amount: 6, stop: "y", from: "2026-12-28" }))).toEqual([]);
  });

  it("refuses a first day that is not a date, and a used amount that has no meaning", () => {
    expect(faults(metered(provider(55), provider(0, "2026-12-32")))).toEqual(['error limit-date: The first day "2026-12-32" of a limit of "a" is not a date of the form YYYY-MM-DD.']);
    expect(faults(metered({ ...provider(55), usedBefore: 4 }))).toEqual(['error limit-date: A limit of "a" has a used amount before its first day, and it has no first day.']);
    expect(faults(metered({ ...provider(0, "2026-12-28"), usedBefore: -1 }))).toEqual(['error amount: The used amount -1 before the first day of a limit of "a" is less than 0 or not finite.']);
  });

  it("tells that no limit is in force before the first day", () => {
    expect(faults(metered(provider(0, "2026-12-30")))).toEqual(['error limit-none: The cost of "a" grows with the use, and no limit of its record is in force on 2026-12-29.']);
    expect(faults(metered(provider(0, "2026-12-30")), "2026-12-30")).toEqual([]);
  });

  it("examines the recharge of the balance in force", () => {
    const law: Limit[] = [{ kind: "prepaid", amount: 20, recharge: true }, { kind: "prepaid", amount: 20, from: "2026-12-28" }];
    expect(faults(metered(...law))).toEqual([]);
    expect(faults({ ...metered(...law), proof: { ...proof, date: "2026-12-20" } }, "2026-12-27")).toEqual(['error limit-recharge: The prepaid balance of "a" gets money automatically, so it does not limit the cost.']);
  });
});

describe("the JSON of a limit with a first day", () => {
  it("has the fields from and usedBefore", () => {
    const record = layer(metered(provider(55), { ...provider(0, "2026-12-28"), usedBefore: 46.52 }));
    expect(parseSpend(JSON.parse(JSON.stringify(record)))).toEqual({ ok: true, layer: record });
    for (const wrong of [{ from: 28 }, { usedBefore: "46.52" }, { since: "2026-12-28" }]) expect(parseSpend(layer(metered({ ...provider(0), ...wrong } as Limit))).ok).toBe(false);
  });
});
