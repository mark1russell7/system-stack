import { describe, expect, it } from "vitest";
import { RUNNER_HOST, RUNNER_SETUP, RUNNER_STACK } from "../e2e/runner-machine.ts";
import { setupTime, setupTimeSummary, type SetupTimeFacts } from "../e2e/setup-time.ts";
import { checkSetup } from "./check.ts";
import { wingetConfiguration } from "./winget.ts";

// The record of the time to a working machine, and the sample records of the measured run on a Windows runner.

const FACTS: SetupTimeFacts = { at: "2026-01-05T08:00:00.000Z", image: "win25 1", winget: "v1.10", before: [], resources: 7, retries: 0, limitSeconds: 60 };

describe("setupTime", () => {
  it("counts from the start of the first phase to the end of the last phase, with the time between them", () => {
    const record = setupTime(FACTS, [
      { name: "configure", start: 1_000, end: 31_000 },
      { name: "use", start: 41_000, end: 41_540 },
    ]);
    expect(record).toEqual({ schema: "setup-time/1", ...FACTS, phases: [{ name: "configure", seconds: 30 }, { name: "use", seconds: 0.5 }], seconds: 40.5, inLimit: true });
  });

  it("passes at the limit, and fails 1 ms above it", () => {
    expect(setupTime(FACTS, [{ name: "configure", start: 0, end: 60_000 }]).inLimit).toBe(true);
    const above = setupTime(FACTS, [{ name: "configure", start: 0, end: 60_001 }]);
    expect(above).toMatchObject({ seconds: 60, inLimit: false });
    expect(setupTimeSummary(above)).toContain("ABOVE THE LIMIT");
  });

  it("refuses a run with no phase, phases out of order and a limit that is not a count", () => {
    expect(() => setupTime(FACTS, [])).toThrow(RangeError);
    expect(() => setupTime(FACTS, [{ name: "a", start: 5, end: 9 }, { name: "b", start: 8, end: 10 }])).toThrow('The phase "b"');
    expect(() => setupTime(FACTS, [{ name: "a", start: 5, end: 4 }])).toThrow(RangeError);
    for (const limitSeconds of [0, -1, Number.NaN]) expect(() => setupTime({ ...FACTS, limitSeconds }, [{ name: "a", start: 0, end: 1 }])).toThrow("The limit");
  });

  it("tells in its summary the programs that the machine had before", () => {
    const phases = [{ name: "configure", start: 0, end: 1_000 }];
    expect(setupTimeSummary(setupTime({ ...FACTS, before: ["git", "code"] }, phases))).toContain("git, code. Thus an empty machine needs more time.");
    expect(setupTimeSummary(setupTime(FACTS, phases))).toContain("no program of the records before");
  });
});

describe("the new tries of the measured run", () => {
  it("are in the summary only when there is one or more", () => {
    const phases = [{ name: "configure", start: 0, end: 1_000 }];
    expect(setupTimeSummary(setupTime({ ...FACTS, retries: 2 }, phases))).toContain("The time includes the new tries: 2.");
    expect(setupTimeSummary(setupTime(FACTS, phases))).not.toContain("new tries");
  });
});

describe("the records of the measured run", () => {
  it("pass the gate with no fault, and name no package of an example", () => {
    expect(checkSetup(RUNNER_SETUP, RUNNER_STACK)).toEqual([]);
    const result = wingetConfiguration(RUNNER_SETUP, RUNNER_STACK, RUNNER_HOST);
    // WinGet installs these records on the runner, so each name must exist.
    expect(result.ok && result.configuration).not.toContain("@example/");
  });

  it("use each kind of a Windows step", () => {
    expect([...new Set(RUNNER_SETUP.profiles.flatMap((profile) => profile.steps.map((step) => step.kind)))].toSorted()).toEqual(["git", "node", "npm", "vscode", "winget"]);
  });
});
