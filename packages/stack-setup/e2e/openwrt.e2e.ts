// The check of the setup script on a real OpenWrt system. A unit test cannot tell if `uci` reads the values of the script, or if a second run changes nothing.
// This file starts `docker` and `shellcheck`, so it is not in the unit tests: the job `setup-openwrt` of the CI workflow starts it on a runner of CI.
// The variable OPENWRT_IMAGE names the image of the root file system of OpenWrt, pinned by its digest.
// Each name and each value of this file is an example: no value is a secret.
import assert from "node:assert/strict";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { STACK_SCHEMA, type Stack } from "@mark1russell7/system-stack";
import { SETUP_EXIT, SETUP_SCHEMA, setupScript, type SetupLayer } from "../src/index.ts";

const IMAGE = process.env["OPENWRT_IMAGE"] ?? "";
const HOST = "ci-router";
const CONTAINER = `stack-setup-openwrt-${String(process.pid)}`;
/** The fake service. Its init script writes one line to the file of the reloads for each reload. */
const SERVICE = "stack-setup-e2e";
const RELOADS = "/tmp/stack-setup-e2e.reloads";
const CONFIG = "stack_e2e";
const SECRET_CONFIG = "stack_e2e_secret";

/** A literal text with each character that the quotes of the shell and of uci change. */
const LITERAL = "it's $HOME, `ticks` and \"quotes\"";
/** The values of the two variables. They are examples. */
const GREETING = "a greeting with 'quotes' and $dollars";
const KEY = "an-example-of-a-key";

const STACK: Stack = { schema: STACK_SCHEMA, parts: [{ id: HOST, kind: "host" }] };

const LAYER: SetupLayer = {
  schema: SETUP_SCHEMA,
  variables: [{ name: "GREETING" }, { name: "KEY", sensitive: true }],
  systems: [{ host: HOST, system: "openwrt" }],
  profiles: [
    {
      name: "net",
      part: HOST,
      hosts: [HOST],
      steps: [
        { kind: "command", id: "data", run: ["mkdir", "-p", "/srv/stack-setup-e2e"], check: ["test", "-d", "/srv/stack-setup-e2e"] },
        {
          kind: "uci",
          id: "main",
          config: CONFIG,
          sections: [
            { name: "main", type: "settings", options: { literal: LITERAL, greeting: { $var: "GREETING" }, mixed: ["hello, ", { $var: "GREETING" }] }, lists: { server: ["192.0.2.1", "a b"] } },
            { name: "other", type: "settings-two" },
          ],
          reload: [SERVICE],
        },
        { kind: "uci", id: "secret", config: SECRET_CONFIG, sections: [{ name: "wifi", type: "wifi-iface", options: { key: { $var: "KEY" } } }] },
      ],
    },
  ],
};

let folder = "";
let script = "";

/** This function starts a program, and gives its exit code and its output. */
function start(program: string, args: readonly string[]): SpawnSyncReturns<string> {
  return spawnSync(program, args, { encoding: "utf8", timeout: 300_000 });
}

/** This function gives the output of a command in the container, and fails when the command fails. */
function inside(args: readonly string[]): string {
  const run = start("docker", ["exec", CONTAINER, ...args]);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  return run.stdout;
}

/** This function starts the setup script in the container, with the values of the variables. */
function setup(mode: string, values: Readonly<Record<string, string>> = { GREETING, KEY }): SpawnSyncReturns<string> {
  const env = Object.entries(values).flatMap(([name, value]) => ["-e", `${name}=${value}`]);
  return start("docker", ["exec", ...env, CONTAINER, "sh", "/root/setup.sh", mode]);
}

/** This function gives the count of the changes in the last line of the output of a script. */
function changes(output: string): number {
  const match = /^changes: (\d+)$/m.exec(output);
  assert.ok(match, output);
  return Number(match[1]);
}

/** This function gives the mode of a file as `ls -l` writes it. The BusyBox of OpenWrt has no `stat`. */
function mode(path: string): string {
  return inside(["ls", "-ln", path]).slice(0, 10);
}

/** This function gives each line of `uci show` that is not of a config of the test. */
function others(): string {
  const ours = [`${CONFIG}.`, `${SECRET_CONFIG}.`];
  return inside(["uci", "show"])
    .split("\n")
    .filter((line) => !ours.some((prefix) => line.startsWith(prefix)))
    .join("\n");
}

/** This function gives the count of the reloads of the fake service. */
function reloads(): number {
  return inside(["sh", "-c", `cat ${RELOADS} 2>/dev/null || true`]).split("\n").filter((line) => line === "reload").length;
}

before(() => {
  assert.match(IMAGE, /@sha256:[0-9a-f]{64}$/, "OPENWRT_IMAGE names an image with its digest");
  folder = mkdtempSync(join(tmpdir(), "stack-setup-openwrt-"));
  script = join(folder, "setup.sh");
  const result = setupScript(LAYER, STACK, HOST);
  if (!result.ok) throw new Error(`The gate has faults: ${JSON.stringify(result.faults)}`);
  writeFileSync(script, result.script);
  // The container runs no init, so no service of OpenWrt starts. The steps need only uci and the tools of BusyBox.
  const run = start("docker", ["run", "-d", "--rm", "--name", CONTAINER, IMAGE, "sleep", "3600"]);
  assert.equal(run.status, 0, run.stderr);
  const copy = start("docker", ["cp", script, `${CONTAINER}:/root/setup.sh`]);
  assert.equal(copy.status, 0, copy.stderr);
  const init = `#!/bin/sh\n[ "$1" = reload ] && echo reload >>${RELOADS}\nexit 0\n`;
  inside(["sh", "-c", `printf '%s' '${init}' >/etc/init.d/${SERVICE} && chmod 755 /etc/init.d/${SERVICE}`]);
  process.stdout.write(`# ${inside(["sh", "-c", ". /etc/openwrt_release && echo \"$DISTRIB_DESCRIPTION\""])}`);
});

after(() => {
  start("docker", ["rm", "-f", CONTAINER]);
  rmSync(folder, { recursive: true, force: true });
});

test("shellcheck finds nothing in the script", () => {
  const run = start("shellcheck", ["-s", "sh", script]);
  assert.equal(run.status, 0, run.stdout + run.stderr);
});

test("the mode check finds the changes and makes none", () => {
  const run = setup("check");
  assert.equal(run.status, SETUP_EXIT.changes, run.stdout + run.stderr);
  assert.equal(changes(run.stdout), 3);
  assert.equal(start("docker", ["exec", CONTAINER, "test", "-e", `/etc/config/${CONFIG}`]).status, 1, "the config is not there");
});

test("the first apply makes the changes and reloads the service once", () => {
  const run = setup("apply");
  assert.equal(run.status, SETUP_EXIT.ok, run.stdout + run.stderr);
  assert.equal(changes(run.stdout), 3);
  assert.equal(reloads(), 1);
});

test("uci reads each value of the layer, with each quote and dollar", () => {
  assert.equal(inside(["uci", "get", `${CONFIG}.main.literal`]), `${LITERAL}\n`);
  assert.equal(inside(["uci", "get", `${CONFIG}.main.greeting`]), `${GREETING}\n`);
  assert.equal(inside(["uci", "get", `${CONFIG}.main.mixed`]), `hello, ${GREETING}\n`);
  assert.equal(inside(["uci", "show", `${CONFIG}.main.server`]), `${CONFIG}.main.server='192.0.2.1' 'a b'\n`);
  assert.equal(inside(["uci", "get", `${CONFIG}.other`]), "settings-two\n");
  assert.equal(inside(["uci", "get", `${SECRET_CONFIG}.wifi.key`]), `${KEY}\n`);
  assert.equal(inside(["uci", "changes"]), "", "the script committed each change");
});

test("the config of a sensitive variable has the mode 600, and the script holds no value", () => {
  assert.equal(mode(`/etc/config/${SECRET_CONFIG}`), "-rw-------");
  const text = start("cat", [script]).stdout;
  assert.ok(!text.includes(KEY));
  assert.ok(!text.includes("a greeting"));
});

test("the second apply changes nothing and does not reload, and the mode check passes", () => {
  const apply = setup("apply");
  assert.equal(apply.status, SETUP_EXIT.ok, apply.stdout + apply.stderr);
  assert.equal(changes(apply.stdout), 0);
  assert.equal(reloads(), 1);
  const check = setup("check");
  assert.equal(check.status, SETUP_EXIT.ok, check.stdout + check.stderr);
});

test("the script removes an option that is not in the layer, and keeps each other config", () => {
  inside(["sh", "-c", `uci set ${CONFIG}.main.extra=x && uci commit ${CONFIG}`]);
  const kept = others();
  const check = setup("check");
  assert.equal(check.status, SETUP_EXIT.changes, check.stdout + check.stderr);
  assert.match(check.stdout, /^change: net\.main$/m);
  const apply = setup("apply");
  assert.equal(apply.status, SETUP_EXIT.ok, apply.stdout + apply.stderr);
  assert.equal(changes(apply.stdout), 1);
  assert.equal(start("docker", ["exec", CONTAINER, "uci", "-q", "get", `${CONFIG}.main.extra`]).status, 1);
  assert.equal(others(), kept);
  assert.equal(reloads(), 2);
});

test("the script repairs the mode of the config of a sensitive variable", () => {
  inside(["chmod", "644", `/etc/config/${SECRET_CONFIG}`]);
  const apply = setup("apply");
  assert.equal(apply.status, SETUP_EXIT.ok, apply.stdout + apply.stderr);
  assert.equal(changes(apply.stdout), 1);
  assert.equal(mode(`/etc/config/${SECRET_CONFIG}`), "-rw-------");
});

test("a value with a line break stops the script, and changes nothing", () => {
  const kept = inside(["uci", "show", CONFIG]);
  const run = setup("apply", { GREETING: "two\nlines", KEY });
  assert.equal(run.status, SETUP_EXIT.failed, run.stdout + run.stderr);
  assert.ok(run.stderr.includes("setup: a text of uci has a line break"), run.stderr);
  assert.match(run.stderr, /^failed: net\.main: the change failed$/m);
  assert.equal(inside(["uci", "show", CONFIG]), kept);
  assert.equal(inside(["uci", "changes"]), "", "the script left no change for a later commit");
});

test("the script refuses a config with changes that are not committed", () => {
  inside(["uci", "set", `${CONFIG}.main.extra=x`]);
  try {
    const run = setup("apply");
    assert.equal(run.status, SETUP_EXIT.failed, run.stdout + run.stderr);
    assert.ok(run.stderr.includes(`setup: the config ${CONFIG} has changes that are not committed`), run.stderr);
  } finally {
    inside(["uci", "revert", CONFIG]);
  }
});
