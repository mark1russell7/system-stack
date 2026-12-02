// The records of the OE-417 annual summaries of DOE. This module is a leaf: oe417.ts and oe417-events.ts import it, so they do not import each other.

/** The annual summary of one year: its id at DOE, its format, its address and the archived copy that was read. */
export interface Oe417File {
  readonly id: number;
  readonly format: string;
  readonly url: string;
  /** The address of the archived copy that was read. The host of DOE did not answer the read. */
  readonly archive: string;
}

/** One event of an annual summary, as the summary prints it. */
export interface Oe417Event {
  /** The year of the summary. */
  readonly year: number;
  /** The local time at which the event began, as `YYYY-MM-DDTHH:MM`, or `null` when the summary gives no time. */
  readonly began: string | null;
  /** The local time of the restoration, as `YYYY-MM-DDTHH:MM`, or `null` when the summary gives no time. */
  readonly restored: string | null;
  readonly area: string;
  /** The type of the event, as the summary prints it. */
  readonly type: string;
  /** The count of the customers, as the summary prints it. */
  readonly customers: string;
  /** The loss of load in megawatts, as the summary prints it. */
  readonly megawatts: string;
}

/** The counts of the events of one annual summary. */
export interface Oe417Year {
  /** The count of the events that the summary prints. A second row of an event is not in this count. */
  readonly rows: number;
  /** The count of the second rows: rows equal to an earlier row of the summary, but with no start. */
  readonly copies: number;
  /** The count of the events whose type `oe417IsAttack` accepts. */
  readonly attacks: number;
  /** The count of the events of an attack with a loss of customers or load: the events of `OE417_ATTACK_EVENTS`. */
  readonly kept: number;
  /** The count of the events whose type matches `OE417_CYBER_TERMS`. */
  readonly cyber: number;
  /** The count of the cyber events with a loss of customers or load. */
  readonly cyberLoss: number;
  /** The count of the events whose type matches `OE417_SPACE_WEATHER_TERMS`. */
  readonly spaceWeather: number;
}
