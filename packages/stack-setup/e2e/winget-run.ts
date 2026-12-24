// The start of `winget configure` with new tries. The server process of WinGet can stop to answer, and each package of the file then fails.
// This file starts no program and has no clock: its caller gives them, so the unit tests examine it on each system.
import { WINGET_SERVER, wingetServerFaults } from "../src/index.ts";

/** The largest count of new tries after the first try. */
export const NEW_TRIES = 2;

/** The largest time that a new try waits for the end of the server process, in milliseconds. */
export const SERVER_LIMIT = 300_000;

/** The time between two looks at the server process, in milliseconds. */
export const SERVER_LOOK = 5_000;

/** The result of one start of WinGet. */
export interface WingetRun {
  readonly status: number | null;
  /** The standard output and the standard error. */
  readonly output: string;
}

/** The programs and the clock of the host. */
export interface WingetHost {
  /** This function starts `winget configure` one time. */
  readonly start: () => WingetRun;
  /** This function tells if the server process of WinGet runs. */
  readonly serverRuns: () => boolean;
  /** This function gives the time of a monotonic clock, in milliseconds. */
  readonly now: () => number;
  readonly sleep: (milliseconds: number) => Promise<void>;
  /** This function gets one line for each try, and one line for each wait. */
  readonly report: (line: string) => void;
}

/** The last run, and the count of the new tries before it. */
export interface WingetResult {
  readonly run: WingetRun;
  readonly retries: number;
}

const seconds = (milliseconds: number): string => `${String(Math.round(milliseconds / 1000))} s`;

/** This function waits for the end of the server process. It gives `false` when the process runs after the limit. */
async function serverEnds(host: WingetHost): Promise<boolean> {
  const begin = host.now();
  while (host.serverRuns()) {
    const waited = host.now() - begin;
    if (waited >= SERVER_LIMIT) {
      host.report(`${WINGET_SERVER} runs after ${seconds(waited)}, so there is no new try`);
      return false;
    }
    await host.sleep(SERVER_LOOK);
  }
  host.report(`${WINGET_SERVER} does not run after ${seconds(host.now() - begin)}`);
  return true;
}

/**
 * This function starts WinGet, and starts it again when the server process of WinGet did not answer.
 * A new try comes only after the end of the server process. Each other fault is the result at once.
 */
export async function runWinget(name: string, host: WingetHost): Promise<WingetResult> {
  for (let retries = 0; ; retries += 1) {
    const run = host.start();
    const faults = run.status === 0 ? [] : wingetServerFaults(run.output);
    const cause = faults.length === 0 ? "" : `, and the server process did not answer for ${faults.join(", ")}`;
    host.report(`${name}, try ${String(retries + 1)} of ${String(NEW_TRIES + 1)}: the exit code ${String(run.status)}${cause}`);
    if (faults.length === 0 || retries === NEW_TRIES || !(await serverEnds(host))) return { run, retries };
  }
}
