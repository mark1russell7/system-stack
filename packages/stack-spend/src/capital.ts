/**
 * The capital of a plan: spend options with their costs and the risk that each removes, and the payment of a loan.
 *
 * A spend option is a record. It has a price interval, a running cost interval for each month, and optionally the terms
 * of a loan. A loan is a plan with a monthly cost. It moves a part of the price from the money at the start to the money
 * of each month. The caller gives the removed risk as a value with its kind: cited, derived or unread.
 *
 * The entry gives facts and costs only. It gives no advice.
 * @packageDocumentation
 */
import { kindOf, quantity, valueIn, type Quantity } from "@mark1russell7/quantity";
import { add, div, equals, fromFloat, fromNumber, mul, ONE, pow, sign, sub, toNumber, type Rational } from "@mark1russell7/rational";
import { interval, type Interval } from "@mark1russell7/interval";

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

/** The risk that one unit of an option removes, in a unit of the caller, for example expected deaths in each year. */
export type RemovedRisk =
  | { readonly kind: "cited" | "derived"; readonly value: number; readonly source: string; readonly note?: string }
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
  if (option.removed.kind !== "unread" && !(Number.isFinite(option.removed.value) && option.removed.value >= 0)) {
    problems.push(`${name}: the removed risk is ${String(option.removed.value)}. It must be a finite number of 0 or more.`);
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
