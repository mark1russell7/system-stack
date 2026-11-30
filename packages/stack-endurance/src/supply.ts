import type { CaseCuts, Draw, Harvest, IsoDate } from "./layer.ts";

// The demand of a draw and the supply records of a case with a season. This module is a leaf: it imports no module of the queries.

/** This function gives the amount of a need for each day in a case: the rate of the draw times the factor of the case. */
export function drawDemand(draw: Draw, caseCuts: CaseCuts): number {
  return draw.perDay * (caseCuts.factors?.[draw.need] ?? 1);
}

/** A lot of a harvest that the draws can take: its resource, its day, its spoil day (Infinity for none) and its amount. */
export interface HarvestLot {
  readonly resource: string;
  readonly day: number;
  readonly spoils: number;
  readonly amount: number;
}

/** The supply of a case with a season: the stocks after the sowings, the sowings, and the lots of the harvests before the horizon. */
export interface SeasonSupply {
  /** The stock of each resource of the stores at `at`, less the inputs of the sowings. */
  readonly stock: Map<string, number>;
  readonly harvests: Harvest[];
  /** The rest of each harvest after the later sowings, in the order of its day. Each lot has a day before the horizon and an amount more than 0. */
  readonly lots: readonly HarvestLot[];
  /** The horizon in days (`horizon` of the options, default `SEASON_HORIZON_DAYS`). */
  readonly horizon: number;
  /** The first day of the event (`start` of the options, or `at`). The shares `monthly` read the month of each day from it (M2-solar). */
  readonly start: IsoDate;
}
