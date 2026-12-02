import { quantity } from "@mark1russell7/quantity";
import { cmp, equals, fromFloat, fromNumber, sub, toNumber, ZERO } from "@mark1russell7/rational";
import { describe, expect, it } from "vitest";
import { capitalPlan, capitalProblems, loanBalance, loanPayment, loanProblems, optionCosts, optionProblems, type LoanTerms, type SpendOption } from "./capital.ts";

/**
 * The fixed-rate loan of the sample Loan Estimate H-24(B) of Regulation Z (12 CFR 1026, appendix H), a work of the
 * US government in the public domain: files.consumerfinance.gov/f/201403_cfpb_loan-estimate_fixed-rate-loan-sample-H24B.pdf,
 * SHA-256 243551dbce6362e616328924eaf5b1818b734883d43ec91a73c160e5da52b385. Page 2 gives the loan amount $162,000, the
 * interest rate 3.875 % and the monthly principal and interest $761.78. Page 4 gives $15,773 of principal paid off in 5 years.
 */
const H24B: LoanTerms = { principal: quantity(162000, "USD"), rate: 0.03875, months: 360 };

/** This function rounds a number to the cent. */
const cents = (value: number): number => Math.round(value * 100) / 100;

describe("the payment of a loan", () => {
  it("gives the monthly payment of the published sample H-24(B) to the cent", () => {
    const loan = loanPayment(H24B);
    expect(loan.payment.unit).toBe("USD/mo");
    expect(cents(loan.payment.value)).toBe(761.78);
  });

  it("gives the principal paid off in 5 years of the published sample H-24(B) to the dollar", () => {
    const paid = sub(fromNumber(162000), loanBalance(H24B, 60));
    expect(Math.round(toNumber(paid))).toBe(15773);
  });

  it("gives a balance of exactly 0 after the last payment, and the principal before the first", () => {
    expect(equals(loanBalance(H24B, 360), ZERO)).toBe(true);
    expect(equals(loanBalance(H24B, 0), fromNumber(162000))).toBe(true);
    expect(cmp(loanBalance(H24B, 180), loanBalance(H24B, 179))).toBe(-1);
  });

  it("gives the sum of the payments and the interest", () => {
    const loan = loanPayment(H24B);
    expect(loan.total.unit).toBe("USD");
    expect(loan.total.value).toBeCloseTo(loan.payment.value * 360, 6);
    expect(loan.interest.value).toBeCloseTo(loan.total.value - 162000, 6);
  });

  it("gives the principal divided by the count of months for a rate of 0", () => {
    const loan = loanPayment({ principal: quantity(1200, "USD"), rate: 0, months: 12 });
    expect(equals(loan.exact, fromNumber(100))).toBe(true);
    expect(loan.interest.value).toBe(0);
    expect(equals(loanBalance({ principal: quantity(1200, "USD"), rate: 0, months: 12 }, 5), fromNumber(700))).toBe(true);
  });

  it("refuses terms that are not valid", () => {
    expect(loanProblems({ principal: quantity(0, "USD"), rate: -0.1, months: 1.5 })).toEqual([
      "The principal is 0. It must be a finite amount more than 0.",
      "The rate is -0.1. It must be a finite fraction of 0 or more.",
      "The count of months is 1.5. It must be a whole number of 1 or more.",
    ]);
    expect(() => loanPayment({ principal: quantity(100, "USD"), rate: 0.05, months: 0 })).toThrow(RangeError);
    expect(loanProblems({ principal: quantity(100, "USD/mo"), rate: 0.05, months: 12 })).toEqual(["The principal is in USD/mo. It must be an amount of money, for example in USD."]);
    expect(() => loanBalance(H24B, 361)).toThrow(RangeError);
  });
});

/** The unit of the risk of the samples: the deaths of an area in one year. */
const RISK = "{death}/yr";

/** Two sample options with no place and no person: a generator bought with cash, and a battery bought with a loan. */
const GENERATOR: SpendOption = {
  id: "generator",
  title: "A portable generator",
  price: { low: quantity(900, "USD"), high: quantity(1300, "USD") },
  running: { low: quantity(10, "USD/mo"), high: quantity(25, "USD/mo") },
  removed: { kind: "unread", note: "The sample has no read." },
};
const BATTERY: SpendOption = {
  id: "battery",
  title: "A home battery",
  price: { low: quantity(12000, "USD"), high: quantity(15000, "USD") },
  loan: { principal: quantity(10000, "USD"), rate: 0.08, months: 120 },
  removed: { kind: "derived", value: quantity(0.5, RISK), source: "A sample value." },
  max: 1,
};

describe("the costs of an option", () => {
  it("gives the price at the start and the running cost of each month for an option with no loan", () => {
    expect(optionCosts(GENERATOR)).toEqual({ start: [900, 1300], month: [10, 25] });
  });

  it("moves the principal of a loan from the start to the payments of each month", () => {
    const costs = optionCosts(BATTERY);
    expect(costs.start).toEqual([2000, 5000]);
    const month = costs.month;
    expect(month).not.toBeNull();
    const exact = costs.loan?.exact ?? ZERO;
    // The interval holds the exact payment.
    expect(cmp(fromFloat(month?.[0] ?? Infinity), exact)).toBeLessThanOrEqual(0);
    expect(cmp(fromFloat(month?.[1] ?? -Infinity), exact)).toBeGreaterThanOrEqual(0);
    expect(cents(month?.[0] ?? 0)).toBe(121.33);
  });

  it("converts a cost in another unit of time to each month", () => {
    const yearly: SpendOption = { ...GENERATOR, running: { low: quantity(120, "USD/yr"), high: quantity(120, "USD/yr") } };
    const month = optionCosts(yearly).month;
    expect(month?.[0]).toBeCloseTo(10, 9);
    expect(month?.[1]).toBeCloseTo(10, 9);
    // The conversion rounds, so the interval holds the exact value 10 with a width of one unit in the last place or more.
    expect(cmp(fromFloat(month?.[0] ?? Infinity), fromNumber(10))).toBeLessThanOrEqual(0);
    expect(cmp(fromFloat(month?.[1] ?? -Infinity), fromNumber(10))).toBeGreaterThanOrEqual(0);
  });

  it("refuses an option that is not valid", () => {
    expect(optionProblems({ ...GENERATOR, price: { low: quantity(5, "EUR"), high: quantity(6, "EUR") } }, "USD")).toEqual([
      "The option generator: the price is in EUR, and it does not convert to USD.",
    ]);
    expect(optionProblems({ ...GENERATOR, price: { low: quantity(9, "USD"), high: quantity(8, "USD") } }, "USD")).toEqual([
      "The option generator: the low end of the price is more than its high end.",
    ]);
    // A fault of the price does not hide a fault of the running cost.
    expect(
      optionProblems({ ...GENERATOR, price: { low: quantity(-1, "USD"), high: quantity(5, "USD") }, running: { low: quantity(9, "USD/mo"), high: quantity(8, "USD/mo") } }, "USD"),
    ).toEqual(["The option generator: the price has the amount -1. It must be finite and 0 or more.", "The option generator: the low end of the running cost is more than its high end."]);
    expect(optionProblems({ ...BATTERY, loan: { principal: quantity(13000, "USD"), rate: 0.08, months: 120 } }, "USD")).toEqual([
      "The option battery: the principal of the loan is more than the low end of the price.",
    ]);
    expect(optionProblems({ ...BATTERY, removed: { kind: "cited", value: quantity(-1, RISK), source: "x" }, max: 0 }, "USD")).toEqual([
      "The option battery: the removed risk is -1. It must be a finite amount of 0 or more.",
      "The option battery: the largest count of units is 0. It must be a whole number of 1 or more.",
    ]);
    expect(() => optionCosts({ ...GENERATOR, price: { low: quantity(5, "EUR"), high: quantity(6, "EUR") } })).toThrow(RangeError);
  });
});

/** More sample options with no place and no person: a filter, a free kit, and an option that costs more than the limit. */
const FILTER: SpendOption = { id: "filter", title: "A water filter", price: { low: quantity(40, "USD"), high: quantity(60, "USD") }, removed: { kind: "derived", value: quantity(2, RISK), source: "A sample value." }, max: 3 };
const KIT: SpendOption = { id: "kit", title: "A free kit", price: { low: quantity(0, "USD"), high: quantity(0, "USD") }, removed: { kind: "cited", value: quantity(1, RISK), source: "A sample value." }, max: 2 };
const SHED: SpendOption = { id: "shed", title: "A shed", price: { low: quantity(9000, "USD"), high: quantity(9500, "USD") }, removed: { kind: "cited", value: quantity(5, RISK), source: "A sample value." } };

describe("the capital plan", () => {
  const input = { options: [FILTER, BATTERY, GENERATOR, KIT, SHED], limit: quantity(6000, "USD"), income: quantity(200, "USD/mo") };

  it("gives the order of purchases by the removed risk for each share of a budget, with free options first", () => {
    const plan = capitalPlan(input);
    expect(plan.order.map((step) => step.id)).toEqual(["kit", "kit", "filter", "filter", "filter", "battery"]);
    expect(plan.units).toEqual({ kit: 2, filter: 3, battery: 1 });
  });

  it("gives the totals as intervals, the removed risk of each kind and the money that is left", () => {
    const plan = capitalPlan(input);
    expect(plan.start).toEqual([2120, 5180]);
    expect(cents(plan.month?.[0] ?? 0)).toBe(121.33);
    expect(plan.removed).toBe(8.5);
    expect(plan.kinds).toEqual({ cited: 2, derived: 6.5 });
    expect(plan.left.start).toBe(820);
    expect(cents(plan.left.month)).toBe(78.67);
  });

  it("puts an option with an unread risk and an option that does not fit apart", () => {
    expect(capitalPlan(input).apart).toEqual([
      { id: "generator", reason: "unread" },
      { id: "shed", reason: "too-costly" },
    ]);
  });

  it("never spends more than the limit or the income at the high ends", () => {
    for (const limit of [0, 50, 130, 2100, 5100, 6000, 20000]) {
      for (const income of [0, 100, 130, 1000]) {
        const plan = capitalPlan({ ...input, limit: quantity(limit, "USD"), income: quantity(income, "USD/mo") });
        expect(plan.left.start, `limit ${String(limit)}`).toBeGreaterThanOrEqual(0);
        expect(plan.left.month, `income ${String(income)}`).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it("does not spend more than a budget when the sum of the costs rounds past it", () => {
    const cheap = (id: string, price: number): SpendOption => ({ id, title: id, price: { low: quantity(price, "USD"), high: quantity(price, "USD") }, removed: { kind: "cited", value: quantity(1, RISK), source: "A sample value." } });
    // The sum of the doubles 0.1 and 0.2 is more than the double 0.3, so the second unit does not fit.
    const plan = capitalPlan({ options: [cheap("a", 0.1), cheap("b", 0.2)], limit: quantity(0.3, "USD"), income: quantity(0, "USD/mo") });
    expect(plan.units).toEqual({ a: 1 });
    expect(plan.left.start).toBeGreaterThanOrEqual(0);
    expect(plan.apart).toEqual([{ id: "b", reason: "rounding" }]);
    for (const limit of [0.3, 0.6, 0.7, 1.1, 3.3]) {
      const many = [cheap("a", 0.1), cheap("b", 0.2), { ...cheap("c", 0.7), max: 3 }, { ...cheap("d", 1.1), max: 2 }];
      const left = capitalPlan({ options: many, limit: quantity(limit, "USD"), income: quantity(0, "USD/mo") }).left;
      expect(left.start, `limit ${String(limit)}`).toBeGreaterThanOrEqual(0);
    }
  });

  it("refuses an input that is not valid", () => {
    expect(capitalProblems({ options: [FILTER, FILTER], limit: quantity(10, "USD/mo"), income: quantity(-1, "USD/mo") })).toEqual([
      "The limit is in USD/mo, and it does not convert to USD.",
      "The income is -1. It must be finite and 0 or more.",
      "The option filter occurs more than one time.",
    ]);
    expect(() => capitalPlan({ ...input, limit: quantity(5, "EUR") })).toThrow(RangeError);
  });
});

describe("the scale of the removed risk", () => {
  const cheap = (id: string, value: number, unit: string): SpendOption => ({ id, title: id, price: { low: quantity(10, "USD"), high: quantity(10, "USD") }, removed: { kind: "cited", value: quantity(value, unit), source: "A sample value." } });
  const budget = { limit: quantity(100, "USD"), income: quantity(0, "USD/mo") };

  it("converts each risk to the unit of the plan, and gives the unit", () => {
    const plan = capitalPlan({ options: [cheap("a", 1, "{death}/mo"), cheap("b", 6, RISK)], ...budget });
    expect(plan.unit).toBe("{death}/mo");
    expect(plan.removed).toBeCloseTo(1.5, 12);
    expect(capitalPlan({ options: [cheap("a", 1, "{death}/mo")], ...budget, risk: RISK }).removed).toBeCloseTo(12, 12);
  });

  it("refuses two scales: the deaths of an area and the risk of one person do not add", () => {
    const options = [cheap("area", 1, RISK), cheap("person", 2, "{death}/(yr·{person})")];
    const problems = capitalProblems({ options, ...budget });
    expect(problems).toHaveLength(1);
    expect(problems[0]?.startsWith("The option person gives the risk in {death}/(yr·{person}), and it does not convert to {death}/yr: ")).toBe(true);
    expect(() => capitalPlan({ options, ...budget })).toThrow(RangeError);
  });

  it("refuses an option that removes more risk than the bound", () => {
    const options = [cheap("small", 0.001, "{death}/(yr·{person})"), cheap("large", 0.02, "{death}/(yr·{person})")];
    const bound = quantity(0.01, "{death}/(yr·{person})");
    expect(capitalProblems({ options, ...budget, bound })).toEqual(["The option large removes 0.02 {death}/(yr·{person}), more than the bound 0.01 {death}/(yr·{person})."]);
    expect(capitalProblems({ options: [cheap("x", 1, RISK)], ...budget, bound })[0]).toMatch(/^The bound gives the risk in /);
    expect(capitalPlan({ options: options.slice(0, 1), ...budget, bound }).units).toEqual({ small: 1 });
  });

  it("gives no unit for a plan with no read option", () => {
    const plan = capitalPlan({ options: [{ ...cheap("a", 1, RISK), removed: { kind: "unread", note: "No read." } }], ...budget });
    expect(plan.unit).toBeUndefined();
    expect(plan.removed).toBe(0);
  });
});
