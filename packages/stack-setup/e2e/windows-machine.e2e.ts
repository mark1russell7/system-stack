// The measure of the time to a working machine: a fresh Windows machine becomes the machine of runner-machine.ts, and each program starts.
// This file installs programs with WinGet, so start it only on a machine that you can discard. The workflow windows-machine.yml starts it.
// SETUP_TIME_OUT names the file of the record. SETUP_LIMIT_SECONDS is the largest time that passes.
import assert from "node:assert/strict";
import { spawnSync, type SpawnSyncOptions } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { WINGET_FILE, WINGET_SERVER, wingetConfiguration, wingetUpdateScript } from "../src/index.ts";
import { RUNNER_EXTENSION, RUNNER_HOST, RUNNER_NODE, RUNNER_PNPM, RUNNER_SETUP, RUNNER_STACK } from "./runner-machine.ts";
import { setupTime, setupTimeSummary, type Phase } from "./setup-time.ts";
import { runWinget, type WingetResult } from "./winget-run.ts";

const OUT = process.env["SETUP_TIME_OUT"] ?? join(tmpdir(), "setup-time.json");
const LIMIT = Number(process.env["SETUP_LIMIT_SECONDS"] ?? "1800");

interface Run {
  readonly status: number | null;
  readonly stdout: string;
  readonly output: string;
}

function start(program: string, args: readonly string[], options: Pick<SpawnSyncOptions, "cwd" | "env"> = {}): Run {
  const run = spawnSync(program, args, { ...options, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  process.stdout.write(`${program} ${args.join(" ").slice(0, 200)}: the exit code ${String(run.status)}\n${run.stdout}${run.stderr}\n`);
  if (run.error !== undefined) throw run.error;
  return { status: run.status, stdout: run.stdout, output: `${run.stdout}\n${run.stderr}` };
}

/**
 * This function starts PowerShell with the `PATH` that a new terminal gets, because the setup changes the `PATH` of the machine and the user.
 * It starts in the home folder, as a new terminal does. In the folder of this repository, pnpm starts the version of its `packageManager`
 * field and not the version of the machine.
 */
function terminal(code: string): Run {
  const path = "$env:Path = @([Environment]::GetEnvironmentVariable('Path', 'Machine'), [Environment]::GetEnvironmentVariable('Path', 'User')) -join ';'";
  return start("pwsh", ["-NoProfile", "-NonInteractive", "-Command", `${path}; ${code}`], { cwd: homedir() });
}

/**
 * This function starts a script with Windows PowerShell, the only PowerShell of a new Windows. The job starts this test from PowerShell 7, and
 * Windows PowerShell cannot read the modules of that version. Thus the script does not get its `PSModulePath`.
 */
function windowsPowerShell(file: string): Run {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toLowerCase() !== "psmodulepath"));
  return start("powershell", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", file], { env });
}

/** This function gives the code that compares the output of a command with a text. The log shows an output that is different. */
const gives = (command: string, text: string): string => `$text = "$(${command})"; if ($text -cne '${text}') { Write-Output "The output is '$text', and not '${text}'."; exit 1 }`;

/** This function gives the programs of the records that a new terminal finds. */
const programs = (): string[] => ["git", "fnm", "node", "pnpm", "code"].filter((name) => terminal(`if (-not (Get-Command ${name} -ErrorAction Ignore)) { exit 1 }`).status === 0);

/** This function tells if the server process of WinGet runs. A look that fails is an error, because it does not tell that the process stopped. */
function serverRuns(): boolean {
  const look = spawnSync("tasklist", ["/FI", `IMAGENAME eq ${WINGET_SERVER}.exe`, "/FO", "CSV", "/NH"], { encoding: "utf8" });
  if (look.error !== undefined) throw look.error;
  if (look.status !== 0) throw new Error(`tasklist failed with the exit code ${String(look.status)}: ${look.stderr}`);
  // The table of tasklist cuts a long name, and its CSV form does not.
  return look.stdout.toLowerCase().includes(`"${WINGET_SERVER.toLowerCase()}.exe"`);
}

/** This function writes a line to the log and to the summary of the job. Thus the summary has each try, also when the test fails. */
function report(line: string): void {
  process.stdout.write(`${line}\n`);
  const summary = process.env["GITHUB_STEP_SUMMARY"];
  if (summary !== undefined) appendFileSync(summary, `- ${line}\n`);
}

const winget = (name: string, args: readonly string[]): Promise<WingetResult> =>
  runWinget(name, { start: () => start("winget", args), serverRuns, now: () => performance.now(), sleep: (milliseconds) => sleep(milliseconds), report });

test("a fresh machine becomes the machine of the records, in the limit of the time", async () => {
  const at = new Date().toISOString();
  report(`WinGet of the image: ${start("winget", ["--version"]).stdout.trim()}`);
  const before = programs();
  const phases: Phase[] = [];
  const phase = async <T>(name: string, run: () => T | Promise<T>): Promise<T> => {
    const begin = performance.now();
    const value = await run();
    phases.push({ name, start: begin, end: performance.now() });
    return value;
  };

  const folder = mkdtempSync(join(tmpdir(), "machine-"));
  const file = join(folder, WINGET_FILE);
  const configuration = await phase("write the configuration file", () => {
    const result = wingetConfiguration(RUNNER_SETUP, RUNNER_STACK, RUNNER_HOST);
    assert.ok(result.ok, "the gate refuses the records");
    writeFileSync(file, result.configuration);
    return result.configuration;
  });
  const updated = await phase("update WinGet", () => {
    const script = join(folder, "update-winget.ps1");
    writeFileSync(script, wingetUpdateScript());
    return windowsPowerShell(script);
  });
  assert.equal(updated.status, 0, "the update of WinGet failed");
  const version = start("winget", ["--version"]).stdout.trim();
  report(`WinGet of the setup: ${version}`);
  const options = ["-f", file, "--accept-configuration-agreements", "--disable-interactivity"];
  const configured = await phase("configure", () => winget("winget configure", ["configure", ...options]));
  const tested = await phase("test the records", () => winget("winget configure test", ["configure", "test", ...options]));
  // WinGet tells what it installed. This phase tells that a person can work: each program starts in a new terminal.
  const used = await phase("start each program", () => [
    terminal(gives(`fnm exec --using=${RUNNER_NODE} node --version`, `v${RUNNER_NODE}`)),
    terminal(gives(`fnm exec --using=${RUNNER_NODE} pnpm.cmd --version`, RUNNER_PNPM)),
    terminal(gives("git config --global --get init.defaultBranch", "main")),
    terminal(`if (@(code --list-extensions) -notcontains '${RUNNER_EXTENSION}') { exit 1 }`),
  ]);

  const record = setupTime(
    {
      at,
      image: `${process.env["ImageOS"] ?? "unknown"} ${process.env["ImageVersion"] ?? ""}`.trim(),
      winget: version,
      before,
      resources: configuration.split("\n").filter((line) => line.startsWith("    - resource: ")).length,
      retries: configured.retries + tested.retries,
      limitSeconds: LIMIT,
    },
    phases,
  );
  // The checks come first: a time of a machine that does not work is not a record.
  assert.equal(configured.run.status, 0, "winget configure failed");
  assert.equal(tested.run.status, 0, "the machine does not have each record");
  assert.deepEqual(used.map((run) => run.status), [0, 0, 0, 0], "a program does not start in a new terminal");
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, `${JSON.stringify(record, null, 2)}\n`);
  const summary = process.env["GITHUB_STEP_SUMMARY"];
  if (summary !== undefined) appendFileSync(summary, `\n${setupTimeSummary(record)}`);
  process.stdout.write(`${setupTimeSummary(record)}\n`);
  assert.ok(record.inLimit, `the setup needs ${String(record.seconds)} s, more than the limit of ${String(LIMIT)} s`);
});
