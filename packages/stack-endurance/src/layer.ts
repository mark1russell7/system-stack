// The records of the endurance add-on. They are one layer of a stack, with the key `endurance/1` in `Stack.layers`.
// A store holds an amount of a resource. A draw takes a need each day. A converter changes resources into a need.
// A case cuts some parts for a time. The queries give the days that each draw holds, and the days that it does not get its need.
// The add-on names no topic: the resources, the needs and the levels are data. The unit of time is the day.

import type { CaseCuts, Prior } from "@mark1russell7/system-stack";

/** The name of the format of an endurance layer. It is the key of the layer in `Stack.layers`. */
export const ENDURANCE_SCHEMA = "endurance/1";

/** A date as `YYYY-MM-DD`. */
export type IsoDate = string;

/** A resource of a store, with its unit, for example `L`, `kg` or `Wh`. */
export interface Resource {
  readonly code: string;
  readonly unit: string;
}

/** A store: an amount of one resource. */
export interface Store {
  readonly id: string;
  /** The `code` of the resource. */
  readonly resource: string;
  /** The amount, in the unit of the resource. */
  readonly amount: number;
  /** The due date. On this date and after it, the store gives nothing. A store with no due date does not expire. */
  readonly due?: IsoDate | undefined;
  /** The `id` of the part of the stack that holds the store. When the part stops, the store gives nothing. */
  readonly part?: string | undefined;
  /**
   * The most amount that the store holds, more than 0 and not less than `amount` (M2-solar-charge, since 0.8.21).
   * A store with a capacity takes a charge: the runs of a source that give its resource and that no draw takes on their day.
   * Example: a battery of 6000 Wh takes the energy of a sunny day that the load does not use.
   *
   * - The linear programs of `bestEndurance` and `jointDays` give the charge in each segment of the days. In a segment,
   *   the takes of the store are not more than its level at the start of the segment. Also the level at the start plus
   *   the charge of the segment is not more than the capacity. Thus each order of the takes and the charges in the
   *   segment is a plan: this is the safe side.
   * - The sweep of `enduranceOf` gives the charge with the same programs, one draw at a time (M2-solar-charge-sweep, since 0.8.23).
   *   A lower draw takes only the level that the higher draws leave.
   * - A source is a converter with a limit `perDay` and no inputs. A maker with inputs gives no charge, because its
   *   inputs keep to the day of the take.
   * - The stores of one resource all have a capacity, or none has one. A store with a capacity has no due date.
   */
  readonly capacity?: number | undefined;
}

/**
 * A draw: a need that a load takes each day from its supply.
 * Examples are the power of a rack and the drinking water of a building.
 * When the supply part stops, the draw takes the need from the stores.
 */
export interface Draw {
  /** The code of the need. One draw has each code. */
  readonly need: string;
  /** The level of the draw. It is one of the `levels` of the layer. */
  readonly level: string;
  /** The amount of the need for each day. */
  readonly perDay: number;
  /** The count of the users of the draw, for example the persons or the machines. The shortfall counts each user. The default is 1. */
  readonly users?: number | undefined;
  /** The `id` of the part of the stack that supplies the need when no case stops it. */
  readonly supply: string;
}

/** The direct use of a resource for a need: 1 unit of the resource gives `amount` of the need. */
export interface DirectUse {
  readonly resource: string;
  readonly need: string;
  readonly amount: number;
}

/** The gift of one run of a converter: an amount of a need, or an amount of a resource, in its unit. */
export type Gift = { readonly need: string; readonly resource?: never; readonly amount: number } | { readonly resource: string; readonly need?: never; readonly amount: number };

/** A day of each year as `MM-DD`, for example `04-15`. */
export type MonthDay = string;

/**
 * The season of a converter that grows (M2-grow): one sowing in each year, and its harvest after a delay.
 * Example: a bed of 1 square metre of potatoes takes 0.25 kg of seed potatoes, and gives 3 kg of potatoes 100 days later.
 *
 * - The sow day of a year is the first day of the window `from` to `to` on the start of the event or after it. When
 *   the event starts in the window, the sow day is the first day of the event. A window with `from` after `to` goes
 *   across the end of the year.
 * - Each sowing takes the inputs of `runs` runs before each draw. This is the safe side for the draws: a plan sets
 *   the seed aside. A sowing takes from the stores, and from each harvest that is ready on its sow day (M2-grow-seed).
 *   Thus a sowing of year 2 can take seed from the harvest of year 1. When they give fewer runs, the sowing has fewer runs.
 * - The harvest of a sowing comes `delayDays` after its sow day. It adds the amount of the gift of each run to the
 *   stock of the resource of the gift. With `shelfDays`, the rest of the harvest spoils `shelfDays` after its day.
 * - Each sowing and each draw takes first expiring first out: first the lot that spoils first, then the lot of the
 *   earliest day. A store has no spoil day. Thus it comes after each harvest with a shelf life, and before each
 *   harvest with no shelf life.
 * - The query reads the sowings up to its horizon (`horizon` of `CaseOptions`).
 */
export interface Season {
  /** The first sow day of the window of each year. */
  readonly from: MonthDay;
  /** The last sow day of the window of each year. */
  readonly to: MonthDay;
  /** The days from the sow day to the harvest, more than 0. */
  readonly delayDays: number;
  /** The runs of each sowing, 0 or more, for example the square metres of a bed. */
  readonly runs: number;
  /**
   * The days that a harvest keeps, more than 0 (M2-grow-seed). The rest of the harvest spoils `shelfDays` after the day
   * of the harvest. With no `shelfDays`, a harvest does not spoil.
   */
  readonly shelfDays?: number | undefined;
}

/**
 * A converter: a device or an action that changes resources into a need or into a resource.
 * Example: a stove cooks 1 kg of dry rice with 2 L of water and 0.05 kg of fuel, and gives 3600 kcal.
 * Example: a generator changes 1 L of fuel into 3000 Wh of the battery. Then a direct use of the battery can take that energy.
 */
export interface Converter {
  readonly id: string;
  /** The `id` of the device in the stack. The converter stops when the device stops. */
  readonly device?: string | undefined;
  /** The resources that one run takes. A converter with a limit `perDay` more than 0 can take nothing: a source, for example a solar panel. */
  readonly takes: readonly { readonly resource: string; readonly amount: number }[];
  /** The need or the resource that one run gives, and its amount. A chain of converters cannot make a resource from itself. */
  readonly gives: Gift;
  /**
   * The most runs of one device in a day, for example the pots that one stove cooks in a day. It is a cited fact of the
   * device. With no `perDay`, the runs have no limit for each day.
   *
   * The converters of one `device` share its days. One run uses `1 / perDay` of a day of one device. Thus a stove with
   * a converter for rice and a converter for beans does not cook more pots in a day than its limits give.
   *
   * The limit is a rate, not a store. Over `T` days, the converter runs `perDay` times `devices` times `T` times or
   * less. The higher draws use the runs first. Each higher draw keeps back its runs of each day for all the days of a
   * lower draw. A draw that the limit stops gets the rest of its need from its other ways. When they cannot give it, the
   * draw falls short, also when the stores of the converter have more.
   */
  readonly perDay?: number | undefined;
  /**
   * The share of the limit `perDay` in each month, from 0 to 1, January first: 12 numbers (M2-solar). In a day of month
   * `m`, the device-days of the converter are `devices` times `monthly[m]`. Thus a solar panel gives `perDay` times
   * `monthly[m]` runs in a day of month `m`. The converters of one `device` have the same shares.
   *
   * With `monthly`, the converter needs `perDay`, and it has no season. The queries then read the days in segments that
   * also end at the start of each month. The energy of a day that no draw takes is lost: a store does not take it.
   */
  readonly monthly?: readonly number[] | undefined;
  /**
   * The count of devices of the converter, a whole number of 1 or more. The default is 1. It has an effect only with
   * `perDay`. The converters of one `device` give one count. When the part `device` stops, all the devices stop.
   */
  readonly devices?: number | undefined;
  /**
   * The season of a converter that grows (M2-grow). With a season, the converter gives a resource, and it has no
   * `perDay` and no `devices`: the gate `checkEndurance` refuses them. When the part `device` stops, the converter
   * does not sow and gives no harvest.
   */
  readonly season?: Season | undefined;
}

// The core holds the records of the cuts of a case, so that each add-on shares them. This entry gives them again.
export type { CaseCuts, Cut, CutBound, Prior, Survival } from "@mark1russell7/system-stack";

/** The days that one draw holds, and the resources that are used up at that time. */
export interface DrawEndurance {
  readonly days: number;
  /**
   * The inputs of the draw that are used up at `days`, through each chain of converters, in the order of their codes. A higher draw can use up an input first.
   * A resource that only converters make, with no store of the layer, is not in the list.
   */
  readonly binding: readonly string[];
  /** The amount of each resource that the draw takes in its days, by the code of the resource. A resource with no take is not in the record. */
  readonly takes: Readonly<Record<string, number>>;
  /**
   * The converters whose limit `perDay` stops the draw at `days`, while their inputs have more, in the order of their
   * `id`. The record has no field `capped` when no limit stops the draw.
   *
   * After `days`, such a draw can still get a part of its need at the rate of the limit. The shortfall counts each of
   * those days as a full shortfall. This is the safe side for a plan.
   */
  readonly capped?: readonly string[] | undefined;
  /**
   * True when the draw holds the horizon of the query (`horizon` of `bestEndurance`). Then `days` is the horizon, and
   * the draw can hold more days. The record has no field `atHorizon` for a draw that stops before the horizon.
   */
  readonly atHorizon?: true | undefined;
  /**
   * The spans after `days` in which a harvest feeds the draw again (M2-grow), in days from the start of the event, in
   * increasing order. Each span starts at a harvest, and the draw holds its need from `from` to `to`. A span to the
   * horizon has `to` at the horizon. The record has no field `again` when no harvest feeds the draw after `days`.
   */
  readonly again?: readonly { readonly from: number; readonly to: number }[] | undefined;
  /**
   * The amount of each resource that spoils before the draw takes it (M2-grow-seed), by the code of the resource. It is
   * the rest of each harvest with `shelfDays` on its spoil day. The higher draws take first, thus the spoil of the lowest
   * draw of a resource is the spoil of the layer. The record has no field `spoiled` when nothing spoils.
   */
  readonly spoiled?: Readonly<Record<string, number>> | undefined;
}

/** One sowing of a converter with a season, and its harvest (M2-grow). The days are from the start of the event. */
export interface Harvest {
  /** The `id` of the converter. */
  readonly converter: string;
  /** The sow day. */
  readonly sow: number;
  /** The day of the harvest: the sow day and the delay of the season. */
  readonly day: number;
  /** The runs that the stores gave to the sowing, from 0 to the runs of the season. */
  readonly runs: number;
  /** The resource of the harvest. */
  readonly resource: string;
  /** The amount of the harvest: the runs times the amount of the gift. */
  readonly amount: number;
  /** The day on which the rest of the harvest spoils: its day and `shelfDays`. The record has no field `spoils` with no `shelfDays`. */
  readonly spoils?: number | undefined;
}

/** The days that each draw holds when a case stops its supply. A draw whose supply works is not in `needs`. */
export interface Endurance {
  readonly case: string;
  readonly at: IsoDate;
  /** The result of each draw, by the code of its need. */
  readonly needs: Readonly<Record<string, DrawEndurance>>;
  /**
   * The sowings of the converters with a season, up to the horizon, in the order of their sow days (M2-grow). The record
   * has no field `harvests` when the case has no sowing.
   */
  readonly harvests?: readonly Harvest[] | undefined;
}

/** An endurance layer: the levels, the resources, the stores, the draws, the uses and the converters, the cases and their priors. */
export interface EnduranceLayer {
  readonly schema: typeof ENDURANCE_SCHEMA;
  /** The levels of the draws, the most important first, for example `["critical", "normal"]`. A higher level takes the resources first. */
  readonly levels: readonly string[];
  readonly resources: readonly Resource[];
  readonly stores: readonly Store[];
  readonly draws: readonly Draw[];
  readonly direct?: readonly DirectUse[] | undefined;
  readonly converters?: readonly Converter[] | undefined;
  readonly cases?: readonly CaseCuts[] | undefined;
  readonly priors?: readonly Prior[] | undefined;
}
