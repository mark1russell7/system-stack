/**
 * The capital of a plan: spend options with their costs and the risk that each removes, and the payment of a loan.
 *
 * A spend option is a record. It has a price interval, a running cost interval for each month, and optionally the terms
 * of a loan. A loan is a plan with a monthly cost. It moves a part of the price from the money at the start to the money
 * of each month. The caller gives the removed risk as an amount with its kind: cited, derived or unread.
 * The unit of the amount holds its scale, for example `micromort/(yr·{person})` or `{death}/yr`. A plan refuses two scales.
 *
 * The entry gives facts and costs only. It gives no advice.
 * @packageDocumentation
 */
import { convertible, kindOf, quantity, valueIn, whyNotConvertible, type Quantity } from "@mark1russell7/quantity";
import { add, div, equals, fromFloat, fromNumber, mul, ONE, pow, sign, sub, toNumber, type Rational } from "@mark1russell7/rational";
import { interval, type Interval } from "@mark1russell7/interval";
import { greedy, type Selection } from "@mark1russell7/strategy-search";

/** The terms of a loan with a fixed rate and equal monthly payments. The terms are input facts. */
export interface LoanTerms {
  /** The amount of the loan, in a currency, for example `{ value: 162000, unit: "USD" }`. */
  readonly principal: Quantity;
  /** The annual rate as a fraction, for example 0.03875 for 3.875 %. The rate of each month is a twelfth of it. */
  readonly rate: number;
  /** The count of monthly payments, a whole number of 1 or more. */
  readonly months: number;
}

/** The payment of a loan, with the exact value and the totals. */
export interface LoanPayment {
  /** The exact payment of each month in the currency of the principal, a rational. */
  readonly exact: Rational;
  /** The payment of each month, in the currency of the principal for each month (for example `USD/mo`). */
  readonly payment: Quantity;
  /** The sum of the payments: the exact payment times the count of months. */
  readonly total: Quantity;
  /** The interest: the sum of the payments less the principal. */
  readonly interest: Quantity;
}

/** The kinds of a removed risk. A cited value has a source, a derived value comes from cited inputs, and an unread value has no number. */
export type RemovedKind = "cited" | "derived" | "unread";

/**
 * The risk that one unit of an option removes, as an amount of `@mark1russell7/quantity`. Its unit holds its scale, for
 * example `micromort/(yr·{person})` for one person in one year, or `{death}/yr` for the deaths of an area in one year.
 */
export type RemovedRisk =
  | { readonly kind: "cited" | "derived"; readonly value: Quantity; readonly source: string; readonly note?: string }
  | { readonly kind: "unread"; readonly note: string };

/** An interval of an amount: the low end and the high end, in one unit. */
export interface AmountRange {
  readonly low: Quantity;
  readonly high: Quantity;
}

/** One spend option: a thing to buy, its costs, a loan for it, and the risk that it removes. */
export interface SpendOption {
  readonly id: string;
  readonly title: string;
  /** The price of one unit, in a currency. */
  readonly price: AmountRange;
  /** The running cost of one unit, in a currency for each time, for example `USD/mo`. */
  readonly running?: AmountRange;
  /** The terms of a loan for one unit. The principal is a part of the price, so it is at most the low end of the price. */
  readonly loan?: LoanTerms;
  readonly removed: RemovedRisk;
  /** The largest count of units. The default is 1. */
  readonly max?: number;
}

/** The costs of one unit of an option in one currency. Each cost is an interval that holds the exact value. */
export interface OptionCosts {
  /** The money at the start: the price less the principal of the loan. */
  readonly start: Interval;
  /** The money of each month: the running cost and the payment of the loan. */
  readonly month: Interval;
  /** The payment of the loan, if the option has a loan. */
  readonly loan?: LoanPayment;
}

/** This function gives the currency of a money quantity: the unit, for example `USD`. */
function currencyOf(amount: Quantity): string {
  return amount.unit;
}

/**
 * This function gives the payment of a loan with equal monthly payments: `P r (1 + r)^n / ((1 + r)^n - 1)`.
 * The rate of each month `r` is a twelfth of the annual rate. With a rate of 0, the payment is `P / n`.
 * The arithmetic is exact over rationals. Each input is the rational of its shortest decimal text, so 0.1 is exactly 1/10.
 * Only the last conversion to a number rounds.
 */
export function loanPayment(terms: LoanTerms): LoanPayment {
  const problems = loanProblems(terms);
  if (problems.length > 0) throw new RangeError(problems.join(" "));
  const currency = currencyOf(terms.principal);
  const principal = fromNumber(terms.principal.value);
  const monthly = div(fromNumber(terms.rate), fromNumber(12));
  let exact: Rational;
  if (sign(monthly) === 0) {
    exact = div(principal, fromNumber(terms.months));
  } else {
    const growth = pow(add(ONE, monthly), terms.months);
    exact = div(mul(mul(principal, monthly), growth), sub(growth, ONE));
  }
  const total = mul(exact, fromNumber(terms.months));
  return {
    exact,
    payment: quantity(toNumber(exact), `${currency}/mo`),
    total: quantity(toNumber(total), currency),
    interest: quantity(toNumber(sub(total, principal)), currency),
  };
}

/**
 * This function gives the exact balance of a loan after `paid` monthly payments of the exact payment.
 * The balance is `P (1 + r)^k - A ((1 + r)^k - 1) / r`, and with a rate of 0 it is `P - A k`. After the last payment it is 0.
 */
export function loanBalance(terms: LoanTerms, paid: number): Rational {
  if (!(Number.isInteger(paid) && paid >= 0 && paid <= terms.months)) throw new RangeError(`The count of payments is ${String(paid)}. It must be a whole number from 0 to ${String(terms.months)}.`);
  const { exact } = loanPayment(terms);
  const principal = fromNumber(terms.principal.value);
  const monthly = div(fromNumber(terms.rate), fromNumber(12));
  if (sign(monthly) === 0) return sub(principal, mul(exact, fromNumber(paid)));
  const growth = pow(add(ONE, monthly), paid);
  return sub(mul(principal, growth), div(mul(exact, sub(growth, ONE)), monthly));
}

/** This function gives the problems of the terms of a loan. An empty list means that the terms are valid. */
export function loanProblems(terms: LoanTerms): string[] {
  const problems: string[] = [];
  if (kindOf(terms.principal.unit) !== "money") problems.push(`The principal is in ${terms.principal.unit}. It must be an amount of money, for example in USD.`);
  if (!(Number.isFinite(terms.principal.value) && terms.principal.value > 0)) problems.push(`The principal is ${String(terms.principal.value)}. It must be a finite amount more than 0.`);
  if (!(Number.isFinite(terms.rate) && terms.rate >= 0)) problems.push(`The rate is ${String(terms.rate)}. It must be a finite fraction of 0 or more.`);
  if (!(Number.isInteger(terms.months) && terms.months >= 1)) problems.push(`The count of months is ${String(terms.months)}. It must be a whole number of 1 or more.`);
  return problems;
}

/** This function gives the problems of an option in a currency. An empty list means that the option is valid. */
export function optionProblems(option: SpendOption, currency: string): string[] {
  const problems: string[] = [];
  const name = `The option ${option.id}`;
  const range = (label: string, amount: AmountRange, unit: string): void => {
    const faults = problems.length;
    for (const end of [amount.low, amount.high]) {
      let value: number;
      try {
        value = valueIn(end, unit);
      } catch {
        problems.push(`${name}: the ${label} is in ${end.unit}, and it does not convert to ${unit}.`);
        return;
      }
      if (!(Number.isFinite(value) && value >= 0)) problems.push(`${name}: the ${label} has the amount ${String(value)}. It must be finite and 0 or more.`);
    }
    if (problems.length === faults && valueIn(amount.low, unit) > valueIn(amount.high, unit)) problems.push(`${name}: the low end of the ${label} is more than its high end.`);
  };
  range("price", option.price, currency);
  if (option.running !== undefined) range("running cost", option.running, `${currency}/mo`);
  if (option.loan !== undefined) {
    problems.push(...loanProblems(option.loan).map((problem) => `${name}: ${problem}`));
    if (option.loan.principal.unit !== currency) problems.push(`${name}: the principal of the loan is in ${option.loan.principal.unit}, not in ${currency}.`);
    else if (option.loan.principal.value > valueIn(option.price.low, currency)) problems.push(`${name}: the principal of the loan is more than the low end of the price.`);
  }
  if (option.removed.kind !== "unread" && !(Number.isFinite(option.removed.value.value) && option.removed.value.value >= 0)) {
    problems.push(`${name}: the removed risk is ${String(option.removed.value.value)}. It must be a finite amount of 0 or more.`);
  }
  if (option.max !== undefined && !(Number.isInteger(option.max) && option.max >= 1)) problems.push(`${name}: the largest count of units is ${String(option.max)}. It must be a whole number of 1 or more.`);
  return problems;
}

/**
 * This function gives the costs of one unit of an option in a currency, as intervals with outward rounding.
 * The money at the start is the price less the principal. The money of each month is the running cost plus the payment.
 */
export function optionCosts(option: SpendOption, currency = "USD"): OptionCosts {
  const problems = optionProblems(option, currency);
  if (problems.length > 0) throw new RangeError(problems.join(" "));
  // A conversion to another unit rounds to the nearest number, so the interval widens by one unit in the last place.
  const span = (amount: AmountRange, unit: string): Interval => {
    const low = valueIn(amount.low, unit);
    const high = valueIn(amount.high, unit);
    return [amount.low.unit === unit ? low : interval.nextDown(low), amount.high.unit === unit ? high : interval.nextUp(high)];
  };
  const price = span(option.price, currency);
  const running: Interval = option.running === undefined ? [0, 0] : span(option.running, `${currency}/mo`);
  if (option.loan === undefined) return { start: price, month: running };
  const loan = loanPayment(option.loan);
  const principal = option.loan.principal.value;
  // The payment is the nearest number to the exact rational. When it is not exact, the exact value is between its neighbours.
  const near = toNumber(loan.exact);
  const payment: Interval = equals(fromFloat(near), loan.exact) ? [near, near] : [interval.nextDown(near), interval.nextUp(near)];
  const start = interval.sub(price, [principal, principal]);
  // The price is at least the principal, so the low end is 0 or more. A rounding below 0 is 0.
  return { start: start === null ? null : [Math.max(0, start[0]), start[1]], month: interval.add(running, payment), loan };
}

/** The input of a capital plan: the options, the spend limit and the monthly income, in one currency. */
export interface CapitalInput {
  readonly options: readonly SpendOption[];
  /** The money at the start that the plan can spend, for example `{ value: 5000, unit: "USD" }`. */
  readonly limit: Quantity;
  /** The money of each month that the plan can spend, for example `{ value: 400, unit: "USD/mo" }`. */
  readonly income: Quantity;
  /** The currency of the plan. The default is `USD`. */
  readonly currency?: string;
  /** The unit of the removed risk of the plan. Each read option converts to it. The default is the unit of the first read option. */
  readonly risk?: string;
  /**
   * The largest risk that one unit of an option can remove, for example the death rate of all causes for one person in one year.
   * An option above it is a problem, because no option removes more risk than the risk there is.
   */
  readonly bound?: Quantity;
}

/** One unit of an option in the order of purchases, with its costs and the risk that it removes. */
export interface CapitalStep {
  readonly id: string;
  readonly start: Interval;
  readonly month: Interval;
  readonly removed: number;
}

/**
 * An option that the plan does not choose, with the reason. An `unread` option has no number. One unit of a
 * `too-costly` option does not fit a budget. A `rounding` unit takes a rounded total past a budget.
 */
export interface CapitalApart {
  readonly id: string;
  readonly reason: "unread" | "too-costly" | "rounding";
}

/** A capital plan: the order of purchases, the totals and the money that is left. The plan gives facts and costs only. */
export interface CapitalPlan {
  /** The units in the order of purchase. A free option comes first. */
  readonly order: readonly CapitalStep[];
  /** The count of units of each chosen option. */
  readonly units: Readonly<Record<string, number>>;
  /** The total money at the start, as an interval. */
  readonly start: Interval;
  /** The total money of each month, as an interval. */
  readonly month: Interval;
  /** The unit of the removed risk of the plan, of the order and of the kinds. */
  readonly unit: string | undefined;
  /** The total removed risk of the chosen units, in the unit of the plan. */
  readonly removed: number;
  /** The removed risk of each kind: the part from cited values and the part from derived values. */
  readonly kinds: Readonly<Record<"cited" | "derived", number>>;
  /** The limit and the income less the high ends of the totals. */
  readonly left: Readonly<Record<"start" | "month", number>>;
  /** The options that the plan does not choose: an unread risk, or one unit that does not fit. */
  readonly apart: readonly CapitalApart[];
}

/** This function gives the problems of the input of a capital plan. An empty list means that the input is valid. */
export function capitalProblems(input: CapitalInput): string[] {
  const currency = input.currency ?? "USD";
  const problems: string[] = [];
  const amount = (label: string, value: Quantity, unit: string): void => {
    let number: number;
    try {
      number = valueIn(value, unit);
    } catch {
      problems.push(`The ${label} is in ${value.unit}, and it does not convert to ${unit}.`);
      return;
    }
    if (!(Number.isFinite(number) && number >= 0)) problems.push(`The ${label} is ${String(number)}. It must be finite and 0 or more.`);
  };
  amount("limit", input.limit, currency);
  amount("income", input.income, `${currency}/mo`);
  const seen = new Set<string>();
  for (const option of input.options) {
    if (seen.has(option.id)) problems.push(`The option ${option.id} occurs more than one time.`);
    seen.add(option.id);
    problems.push(...optionProblems(option, currency));
  }
  const unit = riskUnit(input);
  if (unit === undefined) return problems;
  const bound = input.bound === undefined ? undefined : riskIn(input.bound, unit, "The bound", problems);
  for (const option of input.options) {
    if (option.removed.kind === "unread") continue;
    const value = riskIn(option.removed.value, unit, `The option ${option.id}`, problems);
    if (value !== undefined && bound !== undefined && value > bound) {
      problems.push(`The option ${option.id} removes ${String(value)} ${unit}, more than the bound ${String(bound)} ${unit}.`);
    }
  }
  return problems;
}

/** This function gives the unit of the removed risk of a plan: the unit of the input, or the unit of the first read option. */
function riskUnit(input: CapitalInput): string | undefined {
  return input.risk ?? input.options.flatMap((option) => (option.removed.kind === "unread" ? [] : [option.removed.value.unit]))[0];
}

/** This function gives a risk in the unit of the plan, or adds a problem when its scale is not the scale of the plan. */
function riskIn(amount: Quantity, unit: string, label: string, problems: string[]): number | undefined {
  if (!convertible(amount.unit, unit)) {
    problems.push(`${label} gives the risk in ${amount.unit}, and it does not convert to ${unit}: ${whyNotConvertible(amount.unit, unit) ?? "the scales differ"}.`);
    return undefined;
  }
  return valueIn(amount, unit);
}

/**
 * This function gives a greedy plan in a spend limit and a monthly income: the order by removed risk for each share of a budget.
 * It uses the budgeted greedy choice of `@mark1russell7/strategy-search` with two budgets: the start and each month.
 * The choice has no proven bound to the best plan. A gate of `@mark1russell7/strategy-search` measures the ratio of its value to the best value.
 * On 200 seeded instances with two budgets, the mean ratio is 0.978 (95 % interval 0.971 to 0.984), and the worst ratio is 0.70.
 * Each cost is the high end of its interval.
 * The totals have outward rounding, and a unit that takes a total past a budget is not in the plan.
 * An option with an unread risk is apart, because it has no number.
 * Each read risk converts to the unit of the plan. A risk in another scale, or above the bound, is a problem, and the plan throws.
 * The plan gives facts and costs only. It gives no advice.
 */
export function capitalPlan(input: CapitalInput): CapitalPlan {
  const problems = capitalProblems(input);
  if (problems.length > 0) throw new RangeError(problems.join(" "));
  const currency = input.currency ?? "USD";
  const budget = { start: valueIn(input.limit, currency), month: valueIn(input.income, `${currency}/mo`) };
  const apart: CapitalApart[] = [];
  const costs = new Map<string, OptionCosts>();
  const unit = riskUnit(input);
  const worth = new Map<string, { readonly kind: "cited" | "derived"; readonly value: number }>();
  const free: Record<string, number> = {};
  const items: { id: string; cost: Readonly<Record<"start" | "month", number>>; max: number }[] = [];
  for (const option of input.options) {
    if (option.removed.kind === "unread") {
      apart.push({ id: option.id, reason: "unread" });
      continue;
    }
    const cost = optionCosts(option, currency);
    const high = { start: cost.start?.[1] ?? Infinity, month: cost.month?.[1] ?? Infinity };
    costs.set(option.id, cost);
    worth.set(option.id, { kind: option.removed.kind, value: unit === undefined ? 0 : valueIn(option.removed.value, unit) });
    if (high.start > budget.start || high.month > budget.month) apart.push({ id: option.id, reason: "too-costly" });
    else if (high.start === 0 && high.month === 0) free[option.id] = option.max ?? 1;
    else items.push({ id: option.id, cost: high, max: option.max ?? 1 });
  }
  const removedOf = (selection: Selection): number =>
    Object.entries(selection).reduce((total, [id, units]) => total + units * (worth.get(id)?.value ?? 0), 0);
  const spentOf = (selection: Selection, key: "start" | "month"): number =>
    Object.entries(selection).reduce((total, [id, units]) => total + units * (costs.get(id)?.[key]?.[1] ?? 0), 0);
  // The value: the removed risk first, then the smaller money at the start, then the smaller money of each month.
  const value = (selection: Selection): number[] => [removedOf(selection), -spentOf(selection, "start"), -spentOf(selection, "month")];
  const run = items.length === 0 ? undefined : greedy({ items, budget, value, start: free });
  const ids = [...Object.entries(free).flatMap(([id, units]) => Array.from({ length: units }, () => id)), ...(run?.picks.map((pick) => pick.id) ?? [])];
  const steps = ids.map((id): CapitalStep => {
    const cost = costs.get(id);
    return { id, start: cost?.start ?? null, month: cost?.month ?? null, removed: worth.get(id)?.value ?? 0 };
  });
  const order: CapitalStep[] = [];
  const units: Record<string, number> = {};
  const kinds = { cited: 0, derived: 0 };
  let start: Interval = [0, 0];
  let month: Interval = [0, 0];
  for (const step of steps) {
    // The greedy choice compares floats with a tolerance. The rounded totals decide, so the money left is 0 or more.
    const nextStart = interval.add(start, step.start);
    const nextMonth = interval.add(month, step.month);
    if (nextStart === null || nextMonth === null || nextStart[1] > budget.start || nextMonth[1] > budget.month) {
      if (!apart.some((part) => part.id === step.id)) apart.push({ id: step.id, reason: "rounding" });
      continue;
    }
    order.push(step);
    units[step.id] = (units[step.id] ?? 0) + 1;
    const kind = worth.get(step.id)?.kind;
    if (kind !== undefined) kinds[kind] += step.removed;
    start = nextStart;
    month = nextMonth;
  }
  return {
    order,
    units,
    unit,
    start,
    month,
    removed: kinds.cited + kinds.derived,
    kinds,
    left: { start: budget.start - (start?.[1] ?? Infinity), month: budget.month - (month?.[1] ?? Infinity) },
    apart,
  };
}
