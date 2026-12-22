// The check of the package, user, file and service steps on a real OpenWrt system: apk or opkg, the tools of BusyBox and the init scripts of procd.
// This file starts `docker` and `shellcheck`, so it is not in the unit tests: the job `setup-openwrt` of the CI workflow starts it on a runner of CI.
// The variable OPENWRT_IMAGE names the image of the root file system of OpenWrt, pinned by its digest. The package step needs the network.
// Each name and each value of this file is an example: no value is a secret.
import assert from "node:assert/strict";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { STACK_SCHEMA, type Stack } from "@mark1russell7/system-stack";
import { reloadMarkPath, SETUP_EXIT, SETUP_SCHEMA, setupScript, type SetupLayer } from "../src/index.ts";

const IMAGE = process.env["OPENWRT_IMAGE"] ?? "";
const HOST = "ci-router";
const CONTAINER = `stack-setup-openwrt-steps-${String(process.pid)}`;
/** A small package that the image does not have. `uci` is a package of each image. */
const PACKAGE = "ethtool";
const CONF = "/etc/stack-setup-e2e/app.conf";
const SERVICE = "stack-setup-e2e";
const INIT = `/etc/init.d/${SERVICE}`;
/** The file where the init script writes `start`, `stop` and `reload`, and the file that tells that the service runs. */
const LOG = "/tmp/stack-setup-e2e.log";
const RUNNING = "/tmp/stack-setup-e2e.running";
const USER = "setup-e2e";
const SSH_KEY = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAnExampleKeyOfTheEndToEndTestOfTheSetup stack-setup-e2e";
/** The value of the variable. It is an example. */
const KEY = "an-example-of-a-key";

/**
 * The init script of the service. The container runs no procd, so the script keeps its state in files. `rc.common` of the image
 * gives `enable`, `disable`, `enabled` and `restart`. `running` is an extra command, as procd gives it to each procd service.
 */
const UNIT = [
  "#!/bin/sh /etc/rc.common",
  "START=95",
  'EXTRA_COMMANDS="running"',
  "start() {",
  `  echo start >>${LOG}`,
  `  touch ${RUNNING}`,
  "}",
  "stop() {",
  `  echo stop >>${LOG}`,
  `  rm -f ${RUNNING}`,
  "}",
  "reload() {",
  `  echo reload >>${LOG}`,
  "}",
  "running() {",
  `  [ -f ${RUNNING} ]`,
  "}",
  "",
].join("\n");

const STACK: Stack = { schema: STACK_SCHEMA, parts: [{ id: HOST, kind: "host" }] };

const LAYER: SetupLayer = {
  schema: SETUP_SCHEMA,
  variables: [{ name: "KEY", sensitive: true }],
  systems: [{ host: HOST, system: "openwrt" }],
  profiles: [
    {
      name: "net",
      part: HOST,
      hosts: [HOST],
      steps: [
        { kind: "package", id: "tools", manager: "openwrt", names: ["uci", PACKAGE] },
        { kind: "user", id: "user", name: USER, groups: ["users"], keys: [SSH_KEY] },
        { kind: "file", id: "conf", path: CONF, text: ["key=", { $var: "KEY" }, "\n"], mode: "640", owner: "nobody", group: "nogroup" },
        { kind: "service", id: "svc", name: SERVICE, unit: UNIT, reloadOn: ["conf"] },
      ],
    },
  ],
};

/** A layer that stops the service. The step has no unit, as for a service of a package. */
const STOPPED: SetupLayer = {
  schema: SETUP_SCHEMA,
  systems: [{ host: HOST, system: "openwrt" }],
  profiles: [{ name: "net", part: HOST, hosts: [HOST], steps: [{ kind: "service", id: "svc", name: SERVICE, state: "stopped" }] }],
};

let folder = "";
let script = "";
let stopped = "";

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

/** This function gives the exit code of a command in the container. */
function status(args: readonly string[]): number | null {
  return start("docker", ["exec", CONTAINER, ...args]).status;
}

/** This function starts the setup script in the container, with the value of the variable. */
function setup(mode: string, file = "setup.sh"): SpawnSyncReturns<string> {
  return start("docker", ["exec", "-e", `KEY=${KEY}`, CONTAINER, "sh", `/root/${file}`, mode]);
}

/** This function gives the count of the changes in the last line of the output of a script. */
function changes(output: string): number {
  const match = /^changes: (\d+)$/m.exec(output);
  assert.ok(match, output);
  return Number(match[1]);
}

/** This function gives the mode, the owner and the group of a file as `ls -ln` writes them. The BusyBox of OpenWrt has no `stat`. */
function owned(path: string): string {
  return inside(["ls", "-ln", path]).trim().split(/\s+/).filter((_, index) => [0, 2, 3].includes(index)).join(" ");
}

/** This function gives the lines that the init script wrote: `start`, `stop` and `reload`. */
function log(): string[] {
  return inside(["sh", "-c", `cat ${LOG} 2>/dev/null || true`]).split("\n").filter((line) => line !== "");
}

before(() => {
  assert.match(IMAGE, /@sha256:[0-9a-f]{64}$/, "OPENWRT_IMAGE names an image with its digest");
  folder = mkdtempSync(join(tmpdir(), "stack-setup-openwrt-steps-"));
  script = join(folder, "setup.sh");
  const result = setupScript(LAYER, STACK, HOST);
  if (!result.ok) throw new Error(`The gate has faults: ${JSON.stringify(result.faults)}`);
  writeFileSync(script, result.script);
  stopped = join(folder, "stopped.sh");
  const stop = setupScript(STOPPED, STACK, HOST);
  if (!stop.ok) throw new Error(`The gate has faults: ${JSON.stringify(stop.faults)}`);
  writeFileSync(stopped, stop.script);
  const run = start("docker", ["run", "-d", "--rm", "--name", CONTAINER, IMAGE, "sleep", "3600"]);
  assert.equal(run.status, 0, run.stderr);
  const copy = start("docker", ["cp", script, `${CONTAINER}:/root/setup.sh`]);
  assert.equal(copy.status, 0, copy.stderr);
  const copyStopped = start("docker", ["cp", stopped, `${CONTAINER}:/root/stopped.sh`]);
  assert.equal(copyStopped.status, 0, copyStopped.stderr);
  // The boot of OpenWrt makes /var/lock, where opkg keeps its lock. The container has no boot.
  inside(["mkdir", "-p", "/var/lock"]);
  process.stdout.write(`# ${inside(["sh", "-c", ". /etc/openwrt_release && echo \"$DISTRIB_DESCRIPTION\""])}`);
  process.stdout.write(`# the package manager: ${status(["sh", "-c", "command -v apk"]) === 0 ? "apk" : "opkg"}\n`);
});

after(() => {
  start("docker", ["rm", "-f", CONTAINER]);
  rmSync(folder, { recursive: true, force: true });
});

test("shellcheck finds nothing in the script", () => {
  const run = start("shellcheck", ["-s", "sh", script, stopped]);
  assert.equal(run.status, 0, run.stdout + run.stderr);
});

test("the mode check finds the missing package, the user, the file and the service, and makes no change", () => {
  const run = setup("check");
  assert.equal(run.status, SETUP_EXIT.changes, run.stdout + run.stderr);
  assert.equal(changes(run.stdout), 4);
  assert.notEqual(status(["id", "-u", USER]), 0, "the user is not there");
  // The condition 1 is the package uci, which the image has. The condition 2 is the missing package.
  assert.match(run.stderr, /^check: net\.tools: the condition 2 of the check fails$/m);
  assert.equal(status(["test", "-e", CONF]), 1);
  assert.equal(status(["test", "-e", INIT]), 1);
});

test("the first apply installs the package, writes the file, and enables and starts the service", () => {
  const run = setup("apply");
  assert.equal(run.status, SETUP_EXIT.ok, run.stdout + run.stderr);
  assert.equal(changes(run.stdout), 4);
  assert.equal(status([PACKAGE, "--version"]), 0, `the program ${PACKAGE} runs`);
  assert.equal(inside(["cat", CONF]), `key=${KEY}\n`);
  assert.equal(owned(CONF), "-rw-r----- 65534 65534");
  assert.equal(owned(INIT), "-rwxr-xr-x 0 0");
  assert.equal(status(["test", "-L", `/etc/rc.d/S95${SERVICE}`]), 0, "rc.common enabled the service");
  assert.equal(status(["test", "-f", RUNNING]), 0, "the service runs");
  assert.deepEqual(log(), ["stop", "start"], "a new init script restarts the service");
  assert.equal(status(["test", "-e", `${CONF}.setup-new`]), 1, "no new file stays");
});

test("the first apply makes the user with its group, its home folder and its key", () => {
  const id = inside(["id", "-u", USER]).trim();
  const group = inside(["id", "-g", USER]).trim();
  assert.ok(Number(id) >= 1000);
  assert.equal(inside(["grep", `^${USER}:`, "/etc/passwd"]), `${USER}:x:${id}:${group}:${USER}:/home/${USER}:/bin/ash\n`);
  assert.deepEqual(inside(["id", "-nG", USER]).trim().split(" ").toSorted(), [USER, "users"]);
  assert.equal(inside(["grep", "-c", "^root:", "/etc/passwd"]).trim(), "1", "each other user stays");
  assert.deepEqual([owned("/etc/passwd"), owned("/etc/group"), owned("/etc/shadow")], ["-rw-r--r-- 0 0", "-rw-r--r-- 0 0", "-rw------- 0 0"]);
  assert.equal(inside(["cat", `/home/${USER}/.ssh/authorized_keys`]), `${SSH_KEY}\n`);
  assert.equal(owned(`/home/${USER}/.ssh/authorized_keys`), `-rw------- ${id} ${group}`);
  assert.equal(inside(["ls", "-ldn", `/home/${USER}/.ssh`]).split(/\s+/)[0], "drwx------");
});

test("the script makes the home folder again after an upgrade that keeps the tables only", () => {
  const tables = inside(["cat", "/etc/passwd", "/etc/group", "/etc/shadow"]);
  inside(["rm", "-rf", "/home"]);
  const run = setup("apply");
  assert.equal(run.status, SETUP_EXIT.ok, run.stdout + run.stderr);
  assert.match(run.stdout, /^changed: net\.user$/m);
  assert.equal(changes(run.stdout), 1);
  assert.equal(inside(["cat", `/home/${USER}/.ssh/authorized_keys`]), `${SSH_KEY}\n`);
  assert.equal(inside(["cat", "/etc/passwd", "/etc/group", "/etc/shadow"]), tables);
});

test("the script holds no value of the variable", () => {
  assert.ok(!start("cat", [script]).stdout.includes(KEY));
});

test("the second apply changes nothing, and the mode check passes", () => {
  const apply = setup("apply");
  assert.equal(apply.status, SETUP_EXIT.ok, apply.stdout + apply.stderr);
  assert.equal(changes(apply.stdout), 0);
  assert.deepEqual(log(), ["stop", "start"]);
  const check = setup("check");
  assert.equal(check.status, SETUP_EXIT.ok, check.stdout + check.stderr);
});

test("the script repairs the mode, the owner and the text of the file, and reloads the service of the file", () => {
  inside(["chmod", "644", CONF]);
  const check = setup("check");
  assert.equal(check.status, SETUP_EXIT.changes, check.stdout + check.stderr);
  assert.match(check.stdout, /^change: net\.conf$/m);
  assert.match(check.stdout, /^change: net\.svc$/m);
  const mode = setup("apply");
  assert.equal(mode.status, SETUP_EXIT.ok, mode.stdout + mode.stderr);
  assert.equal(changes(mode.stdout), 2);
  assert.deepEqual(log(), ["stop", "start", "reload"]);
  assert.equal(status(["test", "-e", reloadMarkPath(SERVICE)]), 1, "no reload waits");
  assert.equal(owned(CONF), "-rw-r----- 65534 65534");
  inside(["chown", "root:root", CONF]);
  inside(["sh", "-c", `echo extra >>${CONF}`]);
  const repair = setup("apply");
  assert.equal(repair.status, SETUP_EXIT.ok, repair.stdout + repair.stderr);
  assert.equal(changes(repair.stdout), 2);
  assert.deepEqual(log(), ["stop", "start", "reload", "reload"]);
  assert.equal(inside(["cat", CONF]), `key=${KEY}\n`);
  assert.equal(owned(CONF), "-rw-r----- 65534 65534");
});

test("the script starts a stopped service, and enables a disabled service with no restart", () => {
  inside(["rm", "-f", LOG]);
  inside([INIT, "stop"]);
  const started = setup("apply");
  assert.equal(started.status, SETUP_EXIT.ok, started.stdout + started.stderr);
  assert.equal(changes(started.stdout), 1);
  assert.deepEqual(log(), ["stop", "start"]);
  inside([INIT, "disable"]);
  assert.equal(status([INIT, "enabled"]), 1);
  const enabled = setup("apply");
  assert.equal(enabled.status, SETUP_EXIT.ok, enabled.stdout + enabled.stderr);
  assert.equal(changes(enabled.stdout), 1);
  assert.equal(status([INIT, "enabled"]), 0);
  assert.deepEqual(log(), ["stop", "start"], "an enable starts nothing");
});

test("the script restarts the service after a change of its init script", () => {
  inside(["sh", "-c", `echo '# a change' >>${INIT}`]);
  const run = setup("apply");
  assert.equal(run.status, SETUP_EXIT.ok, run.stdout + run.stderr);
  assert.equal(changes(run.stdout), 1);
  assert.deepEqual(log().slice(-2), ["stop", "start"]);
  assert.equal(log().length, 4);
  assert.equal(owned(INIT), "-rwxr-xr-x 0 0");
});

test("a service step with no unit stops and disables the service, and keeps its init script", () => {
  const first = setup("apply", "stopped.sh");
  assert.equal(first.status, SETUP_EXIT.ok, first.stdout + first.stderr);
  assert.equal(changes(first.stdout), 1);
  assert.equal(status([INIT, "enabled"]), 1);
  assert.notEqual(status([INIT, "running"]), 0);
  assert.equal(log().at(-1), "stop");
  assert.equal(inside(["cat", INIT]), UNIT);
  const second = setup("apply", "stopped.sh");
  assert.equal(second.status, SETUP_EXIT.ok, second.stdout + second.stderr);
  assert.equal(changes(second.stdout), 0);
});
