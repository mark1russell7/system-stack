// The measure of the time to a working machine: a fresh Windows machine becomes the machine of runner-machine.ts, and each program starts.
// This file installs programs with WinGet, so start it only on a machine that you can discard. The workflow windows-machine.yml starts it.
// SETUP_TIME_OUT names the file of the record. SETUP_LIMIT_SECONDS is the largest time that passes.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { WINGET_FILE, wingetConfiguration } from "../src/index.ts";
import { RUNNER_EXTENSION, RUNNER_HOST, RUNNER_NODE, RUNNER_PNPM, RUNNER_SETUP, RUNNER_STACK } from "./runner-machine.ts";
import { setupTime, setupTimeSummary, type Phase } from "./setup-time.ts";

const OUT = process.env["SETUP_TIME_OUT"] ?? join(tmpdir(), "setup-time.json");
const LIMIT = Number(process.env["SETUP_LIMIT_SECONDS"] ?? "1800");

interface Run {
  readonly status: number | null;
  readonly stdout: string;
}

function start(program: string, args: readonly string[]): Run {
  const run = spawnSync(program, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  process.stdout.write(`${program} ${args.join(" ").slice(0, 200)}: the exit code ${String(run.status)}\n${run.stdout}${run.stderr}\n`);
  if (run.error !== undefined) throw run.error;
  return { status: run.status, stdout: run.stdout };
}

/** This function starts PowerShell with the `PATH` that a new terminal gets, because the setup changes the `PATH` of the machine and the user. */
function terminal(code: string): Run {
  const path = "$env:Path = @([Environment]::GetEnvironmentVariable('Path', 'Machine'), [Environment]::GetEnvironmentVariable('Path', 'User')) -join ';'";
  return start("pwsh", ["-NoProfile", "-NonInteractive", "-Command", `${path}; ${code}`]);
}

/** This function gives the programs of the records that a new terminal finds. */
const programs = (): string[] => ["git", "fnm", "node", "pnpm", "code"].filter((name) => terminal(`if (-not (Get-Command ${name} -ErrorAction Ignore)) { exit 1 }`).status === 0);

test("a fresh machine becomes the machine of the records, in the limit of the time", () => {
  const at = new Date().toISOString();
  const winget = start("winget", ["--version"]).stdout.trim();
  const before = programs();
  const phases: Phase[] = [];
  const phase = <T>(name: string, run: () => T): T => {
    const begin = performance.now();
    const value = run();
    phases.push({ name, start: begin, end: performance.now() });
    return value;
  };

  const file = join(mkdtempSync(join(tmpdir(), "machine-")), WINGET_FILE);
  const configuration = phase("write the configuration file", () => {
    const result = wingetConfiguration(RUNNER_SETUP, RUNNER_STACK, RUNNER_HOST);
    assert.ok(result.ok, "the gate refuses the records");
    writeFileSync(file, result.configuration);
    return result.configuration;
  });
  const options = ["-f", file, "--accept-configuration-agreements", "--disable-interactivity"];
  const configured = phase("configure", () => start("winget", ["configure", ...options]));
  const tested = phase("test the records", () => start("winget", ["configure", "test", ...options]));
  // WinGet tells what it installed. This phase tells that a person can work: each program starts in a new terminal.
  const used = phase("start each program", () => [
    terminal(`if ("$(fnm exec --using=${RUNNER_NODE} node --version)" -cne 'v${RUNNER_NODE}') { exit 1 }`),
    terminal(`if ("$(fnm exec --using=${RUNNER_NODE} pnpm.cmd --version)" -cne '${RUNNER_PNPM}') { exit 1 }`),
    terminal("if (\"$(git config --global --get init.defaultBranch)\" -cne 'main') { exit 1 }"),
    terminal(`if (@(code --list-extensions) -notcontains '${RUNNER_EXTENSION}') { exit 1 }`),
  ]);

  const record = setupTime(
    {
      at,
      image: `${process.env["ImageOS"] ?? "unknown"} ${process.env["ImageVersion"] ?? ""}`.trim(),
      winget,
      before,
      resources: configuration.split("\n").filter((line) => line.startsWith("    - resource: ")).length,
      limitSeconds: LIMIT,
    },
    phases,
  );
  // The checks come first: a time of a machine that does not work is not a record.
  assert.equal(configured.status, 0, "winget configure failed");
  assert.equal(tested.status, 0, "the machine does not have each record");
  assert.deepEqual(used.map((run) => run.status), [0, 0, 0, 0], "a program does not start in a new terminal");
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, `${JSON.stringify(record, null, 2)}\n`);
  const summary = process.env["GITHUB_STEP_SUMMARY"];
  if (summary !== undefined) appendFileSync(summary, setupTimeSummary(record));
  process.stdout.write(`${setupTimeSummary(record)}\n`);
  assert.ok(record.inLimit, `the setup needs ${String(record.seconds)} s, more than the limit of ${String(LIMIT)} s`);
});
