// The reads of the used amount of a service. A read is live data: a program makes it, and it is no record of the layer.
// The functions of `use.ts` and of `use-check.ts` take a list of reads.

/**
 * These are the sources of a read.
 *
 * - `count`: a part of the stack counted the use, and it gives the cost of that use.
 * - `provider`: the provider of the service shows the cost of the use, for example on a usage page or in a usage API.
 */
export const USE_SOURCES: readonly ["count", "provider"] = ["count", "provider"];

/** A source of a read. */
export type UseSource = (typeof USE_SOURCES)[number];

/**
 * A read of the cost of the use of one service.
 *
 * The amount is the cost of the use from the start of a month until the read. It is the part of the cost that grows
 * with the use: the fixed price of a plan is not in it.
 */
export interface UseRead {
  /** The `id` of the part of the service. */
  readonly part: string;
  readonly source: UseSource;
  /** The cost of the use from the start of the month until the read, in the currency of the layer. */
  readonly amount: number;
  /**
   * The gross amount: the cost of the same use before the allowance of the plan, in the currency of the layer.
   * It is not less than `amount`. A read of a service with no allowance needs none.
   */
  readonly gross?: number | undefined;
  /** The date of the read, as `YYYY-MM-DD`. The month of this date is the month of the amount. */
  readonly date: string;
}

/**
 * The tolerance of the comparison of a share with a level. A share reaches a level when it is the level less this
 * tolerance, or more. Thus the rounding of a division does not hide a level: 2.4 of 3 reaches the level 0.8.
 * It is the tolerance of a difference of two amounts too, for a limit that starts in the month.
 */
export const LEVEL_TOLERANCE = 1e-9;

/**
 * These are the values that can be missing for a hard limit with a first day in the month.
 *
 * - `read`: a read of the first day, or of a day after it.
 * - `before`: the used amount before the first day, from a read of the day before it or from the field `usedBefore` of the limit.
 * - `less`: the same value. The limit has a `usedBefore`, but it is more than the reads show from the first day.
 */
export const GAP_KINDS: readonly ["read", "before", "less"] = ["read", "before", "less"];

/** A kind of value that is missing for a hard limit with a first day in the month. */
export type GapKind = (typeof GAP_KINDS)[number];

/** A hard limit whose use from its first day is not known. The gate does not tell that this limit holds, or that it broke. */
export interface UseGap {
  /** The amount of the limit for a month. */
  readonly limit: number;
  /** The first day of the limit, as `YYYY-MM-DD`. */
  readonly from: string;
  readonly missing: GapKind;
}

/** These are the default levels of the used share of a hard limit: 50, 80 and 100 percent. */
export const USE_LEVELS: readonly number[] = [0.5, 0.8, 1];

/** The default count of days of the rate of the use. The rate is the growth of the use in that many days, or more. */
export const RATE_DAYS = 7;

/** The options of the functions of the used amount. */
export interface UseOptions {
  /** The date of the check, as `YYYY-MM-DD`. Its month is the month of the used amounts. The functions have no clock. */
  readonly today: string;
  /** The levels: shares of the hard limit, each one above 0. The default is `USE_LEVELS`. */
  readonly levels?: readonly number[] | undefined;
  /** The largest age of the newest read of a service, in days. With no value, the gate examines no age. */
  readonly readDays?: number | undefined;
  /**
   * The smallest count of days between the two reads that give the rate of the use, 1 or more. The default is `RATE_DAYS`.
   * A month with no read that old gives the rate from the start of the month.
   */
  readonly rateDays?: number | undefined;
}
