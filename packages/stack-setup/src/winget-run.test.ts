import { describe, expect, it } from "vitest";
import { NEW_TRIES, runWinget, SERVER_LIMIT, SERVER_LOOK, type WingetHost, type WingetRun } from "../e2e/winget-run.ts";
import { wingetServerFaults } from "./winget.ts";

// The output of WinGet 1.11.510 on a fresh Windows runner of CI, where the server process of WinGet did not answer.
// The text has the records of e2e/runner-machine.ts. Most of the progress marks are not in it.
const BLANK = `${" ".repeat(120)}\r`;
const SPINNER = `\r   - \r   \\ \r   | \r${BLANK}`;
const lines = (...text: readonly string[]): string => `${text.join("\r\n")}\r\n`;
const listed = (id: string, name: string): string =>
  lines(`WinGetPackage [${id}]`, `  The package ${name}`, "  Module: Microsoft.WinGet.DSC by Microsoft Corporation [PSGallery]", "  Settings:", `    id: ${name}`, "    source: winget");
const failed = (id: string, message: string): string =>
  `WinGetPackage [${id}]\r\n${SPINNER}${lines("  The configuration unit failed while attempting to test the current system state.", message, "<See the log file for additional details>")}`;
const LIST = listed("base.programs.1", "Git.Git") + listed("base.programs.2", "Schniz.fnm") + listed("base.programs.3", "Microsoft.VisualStudioCode");
const NOT_RUN = lines("Script [base.git.1]", "  This configuration unit was not run because a dependency failed or was not run.", "VSCodeExtension [editor.extensions.1]", "  This configuration unit was not run because a dependency failed or was not run.", "Some of the configuration was not applied successfully.");
const PROGRAMS = ["base.programs.1", "base.programs.2", "base.programs.3"];
const NO_SERVER = LIST + PROGRAMS.map((id) => failed(id, "Failed to create instance: -2147023174")).join("") + NOT_RUN;
const OTHER_FAULT = LIST + failed("base.programs.2", "No package matches the input: -1978335212") + NOT_RUN;

const FAULT: WingetRun = { status: 2_316_681_221, output: NO_SERVER };
const GOOD: WingetRun = { status: 0, output: LIST };

describe("wingetServerFaults", () => {
  it("gives each resource that the server process did not answer, and no resource that did not start", () => {
    expect(wingetServerFaults(NO_SERVER)).toEqual(PROGRAMS);
  });

  it("reads each form of the number", () => {
    for (const code of ["-2147023174", "2147944122", "0x800706BA", "0x800706ba"]) expect(wingetServerFaults(failed("a.b.1", `Error (${code}).`)), code).toEqual(["a.b.1"]);
  });

  it("gives nothing for a different fault, a longer number, a good run and a text with no resource", () => {
    expect(wingetServerFaults(OTHER_FAULT)).toEqual([]);
    for (const code of ["-21470231740", "12147944122", "0x800706BAF"]) expect(wingetServerFaults(failed("a.b.1", code)), code).toEqual([]);
    expect(wingetServerFaults(LIST)).toEqual([]);
    expect(wingetServerFaults("Failed to create instance: -2147023174")).toEqual([]);
  });
});

/** A host with a false clock. Each start takes the next run, and the server process ends `serverTime` milliseconds after a start. */
function falseHost(runs: readonly WingetRun[], serverTime: number): { readonly host: WingetHost; readonly events: string[]; readonly reports: string[]; readonly clock: () => number } {
  let time = 0;
  let end = 0;
  let next = 0;
  const events: string[] = [];
  const reports: string[] = [];
  const host: WingetHost = {
    start: () => {
      events.push(time < end ? "start with the old server" : "start");
      end = time + serverTime;
      const run = runs[next];
      if (run === undefined) throw new Error("a start with no run");
      next += 1;
      return run;
    },
    serverRuns: () => time < end,
    now: () => time,
    sleep: (milliseconds) => {
      time += milliseconds;
      return Promise.resolve();
    },
    report: (line) => reports.push(line),
  };
  return { host, events, reports, clock: () => time };
}

describe("runWinget", () => {
  it("starts again after the end of the server process, and reports each try", async () => {
    const { host, events, reports } = falseHost([FAULT, GOOD], 12_000);
    expect(await runWinget("configure", host)).toEqual({ run: GOOD, retries: 1 });
    expect(events).toEqual(["start", "start"]);
    expect(reports).toEqual([
      "configure, try 1 of 3: the exit code 2316681221, and the server process did not answer for base.programs.1, base.programs.2, base.programs.3",
      "WindowsPackageManagerServer does not run after 15 s",
      "configure, try 2 of 3: the exit code 0",
    ]);
  });

  it("makes two new tries at most, and then gives the fault", async () => {
    const { host, events, reports } = falseHost([FAULT, FAULT, FAULT, GOOD], 0);
    expect(await runWinget("configure", host)).toEqual({ run: FAULT, retries: NEW_TRIES });
    expect(events).toHaveLength(3);
    expect(reports.filter((line) => line.startsWith("configure, try "))).toHaveLength(3);
  });

  it("makes no new try for a different fault", async () => {
    const other: WingetRun = { status: 2_316_681_221, output: OTHER_FAULT };
    const { host, events } = falseHost([other, GOOD], 0);
    expect(await runWinget("configure", host)).toEqual({ run: other, retries: 0 });
    expect(events).toHaveLength(1);
  });

  it("makes no new try while the server process runs, and reports it", async () => {
    const { host, events, reports, clock } = falseHost([FAULT, GOOD], Number.POSITIVE_INFINITY);
    expect(await runWinget("configure", host)).toEqual({ run: FAULT, retries: 0 });
    expect(events).toHaveLength(1);
    expect(reports.at(-1)).toBe("WindowsPackageManagerServer runs after 300 s, so there is no new try");
    expect(clock()).toBeLessThan(SERVER_LIMIT + SERVER_LOOK);
  });
});
