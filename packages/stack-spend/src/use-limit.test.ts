import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { checkUseBefore, useForecastsBefore, useStatesBefore } from "../test/use-before.ts";
import { LIMIT_KINDS, SPEND_SCHEMA, type Limit, type Service, type SpendLayer } from "./layer.ts";
import { GAP_KINDS, USE_SOURCES, type UseOptions, type UseRead, type UseSource } from "./reads.ts";
import { evaluateService } from "./states.ts";
import { checkUse, type UseFault } from "./use-check.ts";
import { useForecasts } from "./use-forecast.ts";
import { USE_COUNTED, USE_OVER, useSpace, useStates, type UseState } from "./use.ts";

const today = "2026-12-29";
const layer = (...services: Service[]): SpendLayer => ({ schema: SPEND_SCHEMA, currency: "USD", kinds: [], proofDays: 90, services });
const metered = (...limits: Limit[]): Service => ({ part: "meter", billing: "metered", limits });
const day = (number: number): string => `2026-12-${String(number).padStart(2, "0")}`;
const on = (number: number, amount: number, source: UseSource = "provider"): UseRead => ({ part: "meter", source, amount, date: day(number) });
const faultsOf = (service: Service, reads: readonly UseRead[], options: Partial<UseOptions> = {}): UseFault[] => checkUse(layer(service), reads, { today, ...options });
const codesOf = (...args: Parameters<typeof faultsOf>): string[] => faultsOf(...args).map((fault) => `${fault.level} ${fault.code}`);
const stateOf = (service: Service, reads: readonly UseRead[]): UseState | undefined => useStates(layer(service), reads, { today })[0];

/** The record of a provider limit that changed from 55 to 0 on the 28th day of the month. */
const changed = metered({ kind: "provider", amount: 55 }, { kind: "provider", amount: 0, from: "2026-12-28" });
/** The same limit with no record of the limit before it. */
const stopped = metered({ kind: "provider", amount: 0, from: "2026-12-28" });

describe("a limit of 0 from the 28th day of a month with a use of 46.52 before it", () => {
  it("passes when the use does not grow from that day", () => {
    for (const service of [changed, stopped]) {
      expect(faultsOf(service, [on(27, 46.52), on(28, 46.52), on(29, 46.52)])).toEqual([]);
      expect(stateOf(service, [on(27, 46.52), on(29, 46.52)])).toEqual({ part: "meter", billing: "metered", provider: 46.52, used: 46.52, limit: 0, from: "2026-12-28", counted: 0, over: false, age: 0 });
    }
  });

  it("fails with 1 cent of use after that day", () => {
    for (const service of [changed, stopped]) {
      expect(faultsOf(service, [on(27, 46.52), on(28, 46.52), on(29, 46.53)])).toEqual([
        { level: "error", code: "use-over", at: "meter", message: 'The used amount of "meter" from 2026-12-28, the first day of its hard limit, is 0.01 USD. Its hard limit is 0 USD, so the limit did not hold.' },
      ]);
    }
  });

  it("fails with 1 cent of use on that day", () => {
    expect(codesOf(changed, [on(27, 46.52), on(28, 46.53)])).toEqual(["error use-over"]);
  });

  it("fails with no first day in the record, as before", () => {
    expect(codesOf(metered({ kind: "provider", amount: 0 }), [on(27, 46.52), on(28, 46.52)])).toEqual(["error use-over"]);
  });

  it("counts the whole month in the next month", () => {
    const january = { today: "2027-01-02" };
    const read = (amount: number): UseRead => ({ part: "meter", source: "provider", amount, date: "2027-01-02" });
    expect(codesOf(changed, [on(27, 46.52), on(31, 46.52), read(0)], january)).toEqual([]);
    expect(faultsOf(changed, [on(27, 46.52), on(31, 46.52), read(0.01)], january).map((fault) => fault.message)).toEqual(['The used amount of "meter" in the month 2027-01 is 0.01 USD. Its hard limit is 0 USD, so the limit did not hold.']);
  });

  it("uses the limit before it until the 27th day", () => {
    const before = { today: "2026-12-27" };
    expect(codesOf(changed, [on(27, 46.52)], before)).toEqual(["warning use-level"]);
    expect(codesOf(changed, [on(27, 55.01)], before)).toEqual(["error use-over"]);
    expect(codesOf(stopped, [on(27, 46.52)], before)).toEqual([]);
  });

  it("does not examine the limit before it from the 28th day", () => {
    // The check of each day before the change told this break. A break told after the change can come from a later first day alone.
    expect(codesOf(changed, [on(27, 60)], { today: "2026-12-27" })).toEqual(["error use-over"]);
    expect(codesOf(changed, [on(27, 60), on(28, 60)])).toEqual([]);
  });

  it("counts the whole month when the first day is the first day of the month", () => {
    expect(codesOf(metered({ kind: "provider", amount: 0, from: "2026-12-01" }), [on(1, 0.01)])).toEqual(["error use-over"]);
    expect(codesOf(metered({ kind: "provider", amount: 0, from: "2026-12-01" }), [on(1, 0)])).toEqual([]);
  });
});

describe("a use from the first day that is not known", () => {
  const messages = (service: Service, reads: readonly UseRead[]): string[] => faultsOf(service, reads).map((fault) => `${fault.level} ${fault.code}: ${fault.message}`);

  it("has the name of the missing read before the first day", () => {
    expect(GAP_KINDS).toEqual(["read", "before", "less"]);
    expect(messages(changed, [on(29, 46.52)])).toEqual([
      'warning use-none: No read gives the used amount of "meter" on 2026-12-27, and its limit has no field usedBefore. Thus the use below the hard limit of 0 USD from 2026-12-28 is not known.',
    ]);
    expect(stateOf(changed, [on(29, 46.52)])).toEqual({ part: "meter", billing: "metered", provider: 46.52, used: 46.52, age: 0, gaps: [{ limit: 0, from: "2026-12-28", missing: "before" }] });
    // The use of the days 26 and 27 is not known, so a read of day 25 is not the use before the first day.
    expect(stateOf(changed, [on(25, 40), on(29, 46.52)])?.gaps).toEqual([{ limit: 0, from: "2026-12-28", missing: "before" }]);
  });

  it("has the name of the missing read from the first day", () => {
    expect(messages(changed, [on(27, 46.52)])).toEqual([
      'warning use-none: No read gives the used amount of "meter" on 2026-12-28 or after it. Thus the use below the hard limit of 0 USD from 2026-12-28 is not known.',
    ]);
  });

  it("is known with the field usedBefore of the limit", () => {
    const service = metered({ kind: "provider", amount: 0, from: "2026-12-28", usedBefore: 46.52 });
    expect(messages(service, [on(29, 46.52)])).toEqual([]);
    expect(codesOf(service, [on(29, 46.53)])).toEqual(["error use-over"]);
    // The read of the day before came in the morning, so the field has the larger amount.
    expect(codesOf(service, [on(27, 46), on(29, 46.52)])).toEqual([]);
  });

  it("is not known when usedBefore is more than the reads show", () => {
    const service = metered({ kind: "provider", amount: 0, from: "2026-12-28", usedBefore: 50 });
    expect(messages(service, [on(29, 46.52)])).toEqual([
      'warning use-none: The field usedBefore of a limit of "meter" is more than the reads show. Thus the use below the hard limit of 0 USD from 2026-12-28 is not known.',
    ]);
  });

  it("gives only the fault of the month when the month has no read", () => {
    expect(messages(changed, [])).toEqual(['warning use-none: No read gives the used amount of "meter" in the month 2026-12.']);
  });

  it("does not hide a different limit that did not hold", () => {
    const service = metered({ kind: "provider", amount: 0, from: "2026-12-28" }, { kind: "code", amount: 40, stop: "x" });
    expect(codesOf(service, [on(29, 46.52)])).toEqual(["warning use-none", "error use-over"]);
  });
});

describe("the two sources of the use from the first day", () => {
  const limited = metered({ kind: "provider", amount: 5, from: "2026-12-28" });

  it("have their own differences, and the larger one counts", () => {
    expect(stateOf(limited, [on(27, 3, "count"), on(29, 4, "count"), on(27, 40), on(29, 43)])).toMatchObject({ used: 43, counted: 3 });
    expect(stateOf(limited, [on(27, 3, "count"), on(29, 9, "count"), on(27, 40), on(29, 43)])).toMatchObject({ used: 43, counted: 6, over: true });
  });

  it("do not give a difference of the amounts of two sources", () => {
    // The count before the first day is 3, and the provider shows 46.52 after it. The provider has no read before the first day.
    const state = stateOf(limited, [on(27, 3, "count"), on(29, 46.52)]);
    expect(state?.gaps).toEqual([{ limit: 5, from: "2026-12-28", missing: "before" }]);
    expect(state).not.toHaveProperty("over");
  });

  it("have a gap when the source with the larger amount has no known use from the first day", () => {
    const state = stateOf(limited, [on(27, 3, "count"), on(29, 4, "count"), on(29, 46.52)]);
    // The count alone cannot tell that the limit holds. It can tell that the limit broke.
    expect(state).toMatchObject({ gaps: [{ limit: 5, from: "2026-12-28", missing: "before" }] });
    for (const field of ["limit", "counted", "share", "over"]) expect(state).not.toHaveProperty(field);
    expect(codesOf(limited, [on(27, 3, "count"), on(29, 4, "count"), on(29, 46.52)])).toEqual(["warning use-none", "warning use-count"]);
    const broken = stateOf(limited, [on(27, 3, "count"), on(29, 9, "count"), on(29, 46.52)]);
    expect(broken).toMatchObject({ counted: 6, over: true });
    expect(broken).not.toHaveProperty("gaps");
    expect(stateOf(limited, [on(29, 4, "count"), on(27, 46), on(29, 46.52)])).not.toHaveProperty("gaps");
  });
});

describe("two or more hard limits with a first day", () => {
  it("give the limit that the use reaches first", () => {
    const service = metered({ kind: "provider", amount: 10, from: "2026-12-28" }, { kind: "code", amount: 50, stop: "x" });
    // The provider limit permits 10 from a use of 46, and the stop by code permits 50 for the month.
    expect(stateOf(service, [on(27, 46), on(29, 47)])).toMatchObject({ limit: 50, share: 0.94 });
    expect(codesOf(service, [on(27, 46), on(29, 50.5)])).toEqual(["error use-over"]);
    expect(stateOf(service, [on(27, 20), on(29, 26)])).toMatchObject({ limit: 10, from: "2026-12-28", counted: 6, share: 0.6, level: 0.5 });
  });

  it("use the newest first day until the date of the check", () => {
    const law = metered({ kind: "provider", amount: 20, from: "2026-12-28" }, { kind: "provider", amount: 55 }, { kind: "provider", amount: 3, from: "2026-12-10" }, { kind: "provider", amount: 1, from: "2026-12-30" });
    const reads = [on(9, 5), on(27, 7), on(29, 12)];
    expect(stateOf(law, reads)).toMatchObject({ limit: 20, from: "2026-12-28", counted: 5 });
    expect(useStates(layer(law), reads.slice(0, 2), { today: "2026-12-27" })[0]).toMatchObject({ limit: 3, from: "2026-12-10", counted: 2 });
  });
});

describe("the level and the forecast of a limit with a first day", () => {
  const limited = metered({ kind: "provider", amount: 5, from: "2026-12-20" });

  it("use the counted use", () => {
    expect(faultsOf(limited, [on(19, 40), on(24, 42.5)], { today: "2026-12-24" }).map((fault) => fault.message)[0]).toBe(
      'The used amount of "meter" from 2026-12-20, the first day of its hard limit, is 2.5 USD: 50 percent of its hard limit of 5 USD, or more.',
    );
    expect(codesOf(limited, [on(19, 40), on(24, 42.4)], { today: "2026-12-24" })).not.toContain("warning use-level");
  });

  it("give the day on which the use from the first day reaches the limit", () => {
    // The rate is 1 for each day. The use from the first day is 3 on day 24, so it is 5 on day 26.
    expect(useForecasts(layer(limited), [on(12, 31), on(19, 40), on(24, 43)], { today: "2026-12-24" })[0]).toMatchObject({ from: 12, to: 24, rate: 1, limitDate: "2026-12-26" });
  });

  it("give no date for a limit of 0, and no share", () => {
    expect(useForecasts(layer(changed), [on(20, 40), on(27, 46.52), on(28, 46.52)], { today: "2026-12-28" })[0]).not.toHaveProperty("limitDate");
    expect(stateOf(changed, [on(27, 46.52), on(28, 46.53)])).not.toHaveProperty("share");
  });

  it("do not take the rounding of a difference as a use above the limit", () => {
    expect(0.8 - 0.7).toBeGreaterThan(0.1);
    const service = metered({ kind: "provider", amount: 0.1, from: "2026-12-28" });
    expect(stateOf(service, [on(27, 0.7), on(28, 0.8)])).toMatchObject({ counted: 0.1, level: 1, over: false });
    const tree = useSpace(layer(service), [on(27, 0.7), on(28, 0.8)], { today });
    expect(evaluateService(USE_OVER, tree, "meter")).toEqual({ ok: true, value: false });
    expect(evaluateService(USE_COUNTED, tree, "meter")).toEqual({ ok: true, value: 0.8 - 0.7 });
  });

  it("count the cost after the allowance of the plan", () => {
    const service: Service = { ...stopped, allowance: 18 };
    const free: UseRead = { ...on(27, 0), gross: 12 };
    expect(codesOf(service, [free, { ...on(28, 0), gross: 18 }])).toEqual([]);
    expect(codesOf(service, [free, on(28, 0.01)])).toEqual(["error use-over"]);
  });
});

describe("the rules for generated amounts", () => {
  const cents = fc.integer({ min: 0, max: 6000 }).map((value) => value / 100);

  /** Each rule and its old form. Each pair has its own test, so that one test does not have the time of the three. */
  const pairs = [
    { name: "states", now: useStates, before: useStatesBefore },
    { name: "forecasts", now: useForecasts, before: useForecastsBefore },
    { name: "findings", now: checkUse, before: checkUseBefore },
  ];

  it.each(pairs)("give the $name of the old rules for a layer with no first day", async ({ now, before }) => {
    const limit = fc.record({ kind: fc.constantFrom(...LIMIT_KINDS), amount: fc.oneof(cents, fc.constant(0)), recharge: fc.option(fc.boolean(), { nil: undefined }), stop: fc.constantFrom(undefined, "x", "y") });
    const service = fc.record({ part: fc.constantFrom("a", "b", "c"), billing: fc.constantFrom("free", "fixed", "metered", "metered", "metered"), limits: fc.array(limit, { maxLength: 4 }), allowance: fc.option(cents, { nil: undefined }) });
    const read = fc.record({
      part: fc.constantFrom("a", "b", "c", "none"),
      source: fc.constantFrom(...USE_SOURCES),
      amount: fc.oneof(cents, fc.double({ min: 0, max: 80, noNaN: true }), fc.constantFrom(-1, Number.NaN, 0)),
      gross: fc.option(cents, { nil: undefined }),
      date: fc.oneof(fc.integer({ min: 1, max: 31 }).map(day), fc.constantFrom("2026-11-30", "2025-12-28", "2026-02-30", "no date")),
    });
    const options = fc.record({ today: fc.integer({ min: 1, max: 31 }).map(day), readDays: fc.option(fc.integer({ min: 0, max: 5 }), { nil: undefined }), rateDays: fc.integer({ min: 1, max: 9 }) });
    await fc.assert(
      fc.property(fc.array(service, { maxLength: 4 }), fc.array(read, { maxLength: 12 }), options, (services, reads, one) => {
        const record = layer(...(services as Service[]));
        expect(now(record, reads, one)).toEqual(before(record, reads, one));
      }),
      { seed: 20261228, numRuns: 400 },
    );
  });

  /** The cost of each day of the month, in cents. A read of each day gives the sum until that day. */
  const days = fc.array(fc.oneof(fc.constant(0), fc.integer({ min: 0, max: 400 })), { minLength: 31, maxLength: 31 });
  const sum = (values: readonly number[], from: number, to: number): number => values.slice(from - 1, to).reduce((total, value) => total + value, 0);
  const month = (values: readonly number[], until: number): UseRead[] => values.slice(0, until).map((_, index) => on(index + 1, sum(values, 1, index + 1) / 100));
  const number = fc.integer({ min: 1, max: 31 });

  it("compare only the use from the first day with the limit", async () => {
    await fc.assert(
      fc.property(days, number, number, fc.integer({ min: 0, max: 3000 }), (values, start, until, amount) => {
        const service = metered({ kind: "provider", amount: amount / 100, from: day(start) });
        const state = useStates(layer(service), month(values, until), { today: day(until) })[0];
        if (start > until) return state?.limit === undefined && state?.gaps === undefined;
        const over = sum(values, start, until) > amount;
        const codes = checkUse(layer(service), month(values, until), { today: day(until) }).map((fault) => fault.code);
        return state?.over === over && codes.includes("use-over") === over && (start === 1 || Math.abs((state.counted ?? -1) * 100 - sum(values, start, until)) < 1e-6);
      }),
      { seed: 20261228, numRuns: 300 },
    );
  });

  it("add no error and count no more use when the first day moves to a later day", async () => {
    await fc.assert(
      fc.property(days, number, fc.integer({ min: 0, max: 30 }), number, fc.integer({ min: 0, max: 3000 }), (values, start, more, until, amount) => {
        const later = Math.min(31, start + more);
        const run = (first: number): { errors: number; counted: number; share: number } => {
          const record = layer(metered({ kind: "provider", amount: amount / 100, from: day(first) }));
          const reads = month(values, until);
          const state = useStates(record, reads, { today: day(until) })[0];
          const errors = checkUse(record, reads, { today: day(until) }).filter((fault) => fault.level === "error").length;
          return { errors, counted: state?.limit === undefined ? 0 : (state.counted ?? state.used ?? 0), share: state?.share ?? 0 };
        };
        const [first, second] = [run(start), run(later)];
        return second.errors <= first.errors && second.counted <= first.counted + 1e-9 && second.share <= first.share + 1e-9;
      }),
      { seed: 20261228, numRuns: 300 },
    );
  });

  it("give no answer without the use before the first day", async () => {
    await fc.assert(
      fc.property(days, fc.integer({ min: 2, max: 31 }), fc.integer({ min: 0, max: 3000 }), (values, start, amount) => {
        const service = metered({ kind: "provider", amount: amount / 100, from: day(start) });
        const reads = month(values, 31).filter((read) => read.date !== day(start - 1));
        expect(checkUse(layer(service), reads, { today: day(31) }).map((fault) => `${fault.level} ${fault.code}`)).toEqual(["warning use-none"]);
      }),
      { seed: 20261228, numRuns: 100 },
    );
  });
});
