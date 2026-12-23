// The record of the time from a fresh machine to a working machine. The functions have no clock and start no program,
// so the unit tests examine them on each system. The test windows-machine.e2e.ts makes the record on a runner of CI.

/** The format of the record. */
export const SETUP_TIME_SCHEMA = "setup-time/1";

/** One phase of the setup, with the time of its start and its end in milliseconds of one monotonic clock. */
export interface Phase {
  readonly name: string;
  readonly start: number;
  readonly end: number;
}

/** The facts of the run that are not a time. */
export interface SetupTimeFacts {
  /** The start of the run, as an ISO time. */
  readonly at: string;
  /** The image of the runner and its version, for example `win25 20261201.1`. */
  readonly image: string;
  /** The version of WinGet. */
  readonly winget: string;
  /** The programs of the records that the machine had before the setup. With one or more, the time is a low limit of the time of an empty machine. */
  readonly before: readonly string[];
  /** The count of the resources of the configuration file. */
  readonly resources: number;
  /** The count of the new tries after the server process of WinGet did not answer. Their time is in the phases. */
  readonly retries: number;
  /** The largest time that passes, in seconds. */
  readonly limitSeconds: number;
}

/** The record of one run: its facts, the time of each phase and the full time. */
export interface SetupTime extends SetupTimeFacts {
  readonly schema: typeof SETUP_TIME_SCHEMA;
  readonly phases: readonly { readonly name: string; readonly seconds: number }[];
  /** The time from the start of the first phase to the end of the last phase. The time between two phases is in it. */
  readonly seconds: number;
  /** `true` when the time is not more than the limit. */
  readonly inLimit: boolean;
}

const seconds = (milliseconds: number): number => Math.round(milliseconds / 100) / 10;

/** This function gives the record of a run. It refuses a run with no phase, and phases that are not in the order of the time. */
export function setupTime(facts: SetupTimeFacts, phases: readonly Phase[]): SetupTime {
  const [first] = phases;
  const last = phases.at(-1);
  if (first === undefined || last === undefined) throw new RangeError("The run has no phase, so it has no time.");
  if (!(Number.isFinite(facts.limitSeconds) && facts.limitSeconds > 0)) throw new RangeError(`The limit ${String(facts.limitSeconds)} is not a count of seconds above 0.`);
  let end = first.start;
  for (const phase of phases) {
    if (!(phase.start >= end && phase.end >= phase.start)) throw new RangeError(`The phase "${phase.name}" does not come after the phase before it.`);
    end = phase.end;
  }
  const total = last.end - first.start;
  return {
    schema: SETUP_TIME_SCHEMA,
    ...facts,
    phases: phases.map((phase) => ({ name: phase.name, seconds: seconds(phase.end - phase.start) })),
    seconds: seconds(total),
    // The limit compares the exact time, so a time just above the limit does not pass by its rounding.
    inLimit: total <= facts.limitSeconds * 1000,
  };
}

/** This function gives the record as Markdown, for the summary of a job. */
export function setupTimeSummary(record: SetupTime): string {
  return [
    "## The time to a working machine",
    "",
    `**${String(record.seconds)} s** for ${String(record.resources)} resources. The limit is ${String(record.limitSeconds)} s: ${record.inLimit ? "in the limit" : "ABOVE THE LIMIT"}.`,
    "",
    "| Phase | Seconds |",
    "| --- | --- |",
    ...record.phases.map((phase) => `| ${phase.name} | ${String(phase.seconds)} |`),
    "",
    `The runner image is ${record.image}, with WinGet ${record.winget}.`,
    record.before.length === 0
      ? "The machine had no program of the records before the setup."
      : `The machine had these programs before the setup: ${record.before.join(", ")}. Thus an empty machine needs more time.`,
    ...(record.retries === 0 ? [] : [`The server process of WinGet did not answer. The time includes the new tries: ${String(record.retries)}.`]),
    "",
  ].join("\n");
}
