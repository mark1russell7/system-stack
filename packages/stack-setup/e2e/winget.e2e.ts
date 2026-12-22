// The check of the WinGet configuration file on a real Windows host. A unit test cannot tell if WinGet reads the file, or if PowerShell runs its code.
// This file starts `winget` and changes the global settings of Git, so it is not in the unit tests. Start it only on a machine that you can discard.
// Each name and each value of this file is an example.
import assert from "node:assert/strict";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { Stack } from "@mark1russell7/system-stack";
import { SAMPLE_WINDOWS_SETUP, SAMPLE_WINDOWS_STACK, SETUP_SCHEMA, WINGET_FILE, wingetConfiguration, type SetupLayer } from "../src/index.ts";

const HOST = "workstation";
const SETTINGS: Readonly<Record<string, string>> = { "stacksetup.plain": "main", "stacksetup.quotes": `it's "one" value, with $dollars and \`ticks\`` };

const folder = mkdtempSync(join(tmpdir(), "winget-"));
after(() => {
  for (const name of Object.keys(SETTINGS)) spawnSync("git", ["config", "--global", "--unset-all", name]);
  rmSync(folder, { recursive: true, force: true });
});

function write(layer: SetupLayer, stack: Stack): string {
  const result = wingetConfiguration(layer, stack, HOST);
  assert.ok(result.ok, "the gate refuses the layer");
  const path = join(folder, WINGET_FILE);
  writeFileSync(path, result.configuration);
  return path;
}

function winget(...args: readonly string[]): SpawnSyncReturns<string> {
  const run = spawnSync("winget", [...args, "--disable-interactivity"], { encoding: "utf8" });
  process.stdout.write(`winget ${args.join(" ")}: the exit code ${String(run.status)}\n${run.stdout}${run.stderr}\n`);
  return run;
}

const setting = (name: string): string => spawnSync("git", ["config", "--global", "--get", name], { encoding: "utf8" }).stdout.replace(/\r?\n$/, "");

test("WinGet reads the file of the sample records", () => {
  // `show` reads the whole file and starts no resource.
  const run = winget("configure", "show", "-f", write(SAMPLE_WINDOWS_SETUP, SAMPLE_WINDOWS_STACK));
  assert.equal(run.status, 0);
});

test("the first configure sets the values, and the host then passes the test", () => {
  const layer: SetupLayer = {
    schema: SETUP_SCHEMA,
    systems: [{ host: HOST, system: "windows" }],
    profiles: [{ name: "git", part: HOST, hosts: [HOST], steps: [{ kind: "git", id: "settings", settings: SETTINGS }] }],
  };
  const path = write(layer, SAMPLE_WINDOWS_STACK);
  assert.notEqual(winget("configure", "test", "-f", path, "--accept-configuration-agreements").status, 0, "the settings are not there before the first configure");
  assert.equal(winget("configure", "-f", path, "--accept-configuration-agreements").status, 0);
  for (const [name, value] of Object.entries(SETTINGS)) assert.equal(setting(name), value);
  assert.equal(winget("configure", "test", "-f", path, "--accept-configuration-agreements").status, 0);
});
