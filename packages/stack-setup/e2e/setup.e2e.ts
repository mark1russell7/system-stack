// The check of the setup script on a real host. A unit test cannot tell if a shell runs the script, or if a second run changes nothing.
// This file starts `sudo`, `apt`, `systemd` and `shellcheck`, so it is not in the unit tests: the job `setup` of the CI workflow starts it
// on a runner of CI, which is a new machine for each job. Each name and each value of this file is an example: no value is a secret.
import assert from "node:assert/strict";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { STACK_SCHEMA, type Stack } from "@mark1russell7/system-stack";
import {reloadMarkPath, SETUP_EXIT, SETUP_SCHEMA, setupScript, type SetupLayer } from "../src/index.ts";

const HOST = "ci-host";
const USER = "stack-setup-e2e";
const FOLDER = "/etc/stack-setup-e2e";
const SWAP = "/var/lib/stack-setup-e2e.swap";
const DOWNLOAD = "/opt/stack-setup-e2e/LICENSE";
const ARCHIVE = "/opt/stack-setup-e2e-node";
const INPUT = "/srv/stack-setup-e2e/input";
/** A folder that a user owns. The archive step refuses a folder in it. */
const OWNED = "/opt/stack-setup-e2e-owned";

/** The values of the two variables. They are examples. */
const TOKEN = "an-example-of-a-token";
const GREETING = "a greeting with 'quotes', $dollars and `ticks`";
const INPUT_TOKEN = "an-example-of-an-input";

/** The license of this repository at a commit of its main branch, and the SHA-256 of that file. */
const LICENSE_URL = "https://raw.githubusercontent.com/mark1russell7/system-stack/eef7f9f3a56e95c93944b3d0efb2d0b68c1d37a0/LICENSE";
const LICENSE_SHA256 = "f5ac83ec2855d37f186d28771ce2abd671ff029dee51dc7c0c9cfb8a3109f9fc";

/** The archive of Node.js 24.21.0 for Linux x64, and its SHA-256 in the file SHASUMS256.txt of the release. */
const NODE_URL = "https://nodejs.org/dist/v24.21.0/node-v24.21.0-linux-x64.tar.xz";
const NODE_SHA256 = "fd8e59d5a511510f6a298afb548f18c7d2b1be404d8b4a27d94fbe49f56cb2d6";
/** A header file of the archive, and its SHA-256. The archive step reads the version in the folder from this file. */
const NODE_MARK = `${ARCHIVE}/include/node/node_version.h`;
const NODE_MARK_SHA256 = "bd056729fddf4bfa58687036219f07417c334c4ecfcb513ac256fa254451bfc9";

/** An example of a public key. No private key belongs to it. */
const KEY = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAnExampleKeyOfTheEndToEndTestOfTheSetup stack-setup-e2e";

const STACK: Stack = {
  schema: STACK_SCHEMA,
  parts: [
    { id: HOST, kind: "host" },
    { id: "e2e-app", kind: "service", needs: [HOST] },
  ],
};

/** The unit writes this file at each reload. */
const RELOADED = "/run/stack-setup-e2e.reloaded";
const UNIT = ["[Unit]", "Description=The service of the end-to-end test of the setup", "", "[Service]", "ExecStart=/bin/sleep infinity", `ExecReload=/usr/bin/touch ${RELOADED}`, "", "[Install]", "WantedBy=multi-user.target", ""].join("\n");

// The profile of the program comes first in the layer. Its part needs the host, so the script has the profile base first.
const LAYER: SetupLayer = {
  schema: SETUP_SCHEMA,
  variables: [{ name: "TOKEN", sensitive: true }, { name: "GREETING" }, { name: "INPUT_TOKEN", sensitive: true }],
  profiles: [
    {
      name: "app",
      part: "e2e-app",
      hosts: [HOST],
      steps: [
        { kind: "file", id: "env", path: `${FOLDER}/env`, text: ["TOKEN=", { $var: "TOKEN" }, "\n"], mode: "600" },
        { kind: "file", id: "greeting", path: `${FOLDER}/greeting`, text: [{ $var: "GREETING" }, "\n"] },
        { kind: "download", id: "license", url: LICENSE_URL, sha256: LICENSE_SHA256, path: DOWNLOAD },
        { kind: "archive", id: "node", url: NODE_URL, sha256: NODE_SHA256, into: ARCHIVE, strip: 1, mark: { path: NODE_MARK, sha256: NODE_MARK_SHA256 } },
        { kind: "service", id: "service", name: USER, unit: UNIT, reloadOn: ["greeting"] },
        { kind: "command", id: "data", run: ["install", "-d", "-m", "755", "/srv/stack-setup-e2e"], check: ["test", "-d", "/srv/stack-setup-e2e"] },
        // The command reads the sensitive variable on its standard input, so no argument of a process holds it.
        { kind: "command", id: "input", run: ["dd", `of=${INPUT}`, "status=none"], check: ["test", "-s", INPUT], input: { $var: "INPUT_TOKEN" } },
        { kind: "command", id: "home-data", run: ["mkdir", "-p", `/home/${USER}/data`], check: ["test", "-d", `/home/${USER}/data`], as: USER },
      ],
    },
    {
      name: "base",
      part: HOST,
      hosts: [HOST],
      steps: [
        { kind: "package", id: "packages", manager: "apt", names: ["units", "pv"] },
        { kind: "user", id: "user", name: USER, groups: ["adm"], shell: "/bin/sh", keys: [KEY] },
        { kind: "swap", id: "swap", path: SWAP, mib: 16 },
      ],
    },
  ],
};

/** A layer with a command whose check fails also after the change. */
const FAILING: SetupLayer = {
  schema: SETUP_SCHEMA,
  profiles: [{ name: "fail", part: HOST, hosts: [HOST], steps: [{ kind: "command", id: "never", run: ["true"], check: ["false"] }] }],
};

/** A layer that stops the service of the end-to-end test. The step has no unit, as for a service of a package. */
const STOPPED: SetupLayer = {
  schema: SETUP_SCHEMA,
  profiles: [{ name: "stop", part: HOST, hosts: [HOST], steps: [{ kind: "service", id: "service", name: USER, state: "stopped" }] }],
};

/** A layer that stops a service that the host does not have. */
const MISSING: SetupLayer = {
  schema: SETUP_SCHEMA,
  profiles: [{ name: "stop", part: HOST, hosts: [HOST], steps: [{ kind: "service", id: "service", name: `${USER}-missing`, state: "stopped" }] }],
};

/** A layer with an archive in a folder that a user can change. */
const REFUSED: SetupLayer = {
  schema: SETUP_SCHEMA,
  profiles: [
    {
      name: "refused",
      part: HOST,
      hosts: [HOST],
      steps: [{ kind: "archive", id: "node", url: NODE_URL, sha256: NODE_SHA256, into: `${OWNED}/node`, strip: 1, mark: { path: `${OWNED}/node/m`, sha256: NODE_MARK_SHA256 } }],
    },
  ],
};

let folder = "";
let script = "";
let failing = "";
let refused = "";
let stopped = "";
let missing = "";

/** This function gives the text of a script, or stops the test with the faults of the gate. */
function scriptText(layer: SetupLayer): string {
  const result = setupScript(layer, STACK, HOST);
  if (!result.ok) throw new Error(`The gate has faults: ${JSON.stringify(result.faults)}`);
  return result.script;
}

/** This function starts a program, and gives its exit code and its output. */
function start(program: string, args: readonly string[]): SpawnSyncReturns<string> {
  return spawnSync(program, args, { encoding: "utf8", timeout: 300_000 });
}

/** This function starts the setup script as root, with the values of the variables. */
function setup(file: string, mode: string, values: Readonly<Record<string, string>> = { TOKEN, GREETING, INPUT_TOKEN }): SpawnSyncReturns<string> {
  return start("sudo", ["env", ...Object.entries(values).map(([name, value]) => `${name}=${value}`), "sh", file, mode]);
}

/** This function gives the output of a command as root. */
function asRoot(args: readonly string[]): string {
  const run = start("sudo", args);
  assert.equal(run.status, 0, run.stderr);
  return run.stdout;
}

/** This function gives the count of the changes in the last line of the output of a script. */
function changes(output: string): number {
  const match = /^changes: (\d+)$/m.exec(output);
  assert.ok(match, output);
  return Number(match[1]);
}

/** This function gives the report of each step, for example `ok: base.packages`. */
function reports(output: string): string[] {
  return output.split("\n").filter((line) => /^(ok|change|changed): /.test(line));
}

before(() => {
  folder = mkdtempSync(join(tmpdir(), "stack-setup-"));
  script = join(folder, "setup.sh");
  failing = join(folder, "failing.sh");
  writeFileSync(script, scriptText(LAYER));
  writeFileSync(failing, scriptText(FAILING));
  refused = join(folder, "refused.sh");
  writeFileSync(refused, scriptText(REFUSED));
  stopped = join(folder, "stopped.sh");
  writeFileSync(stopped, scriptText(STOPPED));
  missing = join(folder, "missing.sh");
  writeFileSync(missing, scriptText(MISSING));
  // On the hosted runner image, root is not the only user that can change /opt, so the archive step refuses each folder in it.
  // The log keeps the owner and the mode of /opt. The runner is a new machine for each job, so the repair of the README is safe here.
  process.stdout.write(`# /opt before the test: ${asRoot(["stat", "-c", "%U:%G %a", "/opt"])}`);
  asRoot(["chown", "root:root", "/opt"]);
  asRoot(["chmod", "755", "/opt"]);
});

after(() => {
  rmSync(folder, { recursive: true, force: true });
});

test("the script holds no value of a variable", () => {
  const text = scriptText(LAYER);
  assert.ok(!text.includes(TOKEN));
  assert.ok(!text.includes(INPUT_TOKEN));
  assert.ok(!text.includes("a greeting"));
});

test("shellcheck finds nothing in the script", () => {
  const run = start("shellcheck", ["-s", "sh", script, failing, refused, stopped, missing]);
  assert.equal(run.status, 0, run.stdout + run.stderr);
});

test("the script refuses a usage fault and changes nothing", () => {
  assert.equal(start("sh", [script, "check"]).status, SETUP_EXIT.usage, "not root");
  assert.equal(setup(script, "repair").status, SETUP_EXIT.usage, "a mode that is not known");
  assert.equal(setup(script, "check", { TOKEN }).status, SETUP_EXIT.usage, "a variable with no value");
  assert.equal(setup(script, "apply", { TOKEN, GREETING }).status, SETUP_EXIT.usage, "the mode apply needs the variable of an input");
  assert.equal(start("id", [USER]).status, 1, "the user is not there");
});

test("the mode check finds the changes and makes none", () => {
  // The mode check needs no value for the input of a command, because no check reads it.
  const run = setup(script, "check", { TOKEN, GREETING });
  assert.equal(run.status, SETUP_EXIT.changes, run.stdout + run.stderr);
  assert.ok(changes(run.stdout) > 0);
  assert.equal(start("id", [USER]).status, 1, "the user is not there");
});

test("the first apply makes the changes in the order of the needs", () => {
  const run = setup(script, "apply");
  assert.equal(run.status, SETUP_EXIT.ok, run.stdout + run.stderr);
  assert.ok(changes(run.stdout) > 0);
  const steps = reports(run.stdout).map((line) => line.replace(/^\w+: /, ""));
  assert.deepEqual(steps, ["base.packages", "base.user", "base.swap", "app.env", "app.greeting", "app.license", "app.node", "app.service", "app.data", "app.input", "app.home-data"]);
});

test("the second apply changes nothing, and the mode check passes", () => {
  const apply = setup(script, "apply");
  assert.equal(apply.status, SETUP_EXIT.ok, apply.stdout + apply.stderr);
  assert.equal(changes(apply.stdout), 0);
  for (const line of reports(apply.stdout)) assert.match(line, /^ok: /);
  const check = setup(script, "check");
  assert.equal(check.status, SETUP_EXIT.ok, check.stdout + check.stderr);
  assert.equal(changes(check.stdout), 0);
});

test("the host has each record of the layer", () => {
  assert.equal(asRoot(["stat", "-c", "%a %U %G", `${FOLDER}/env`]), "600 root root\n");
  assert.equal(asRoot(["cat", `${FOLDER}/env`]), `TOKEN=${TOKEN}\n`);
  assert.equal(asRoot(["stat", "-c", "%a %U %G", `${FOLDER}/greeting`]), "644 root root\n");
  assert.equal(asRoot(["cat", `${FOLDER}/greeting`]), `${GREETING}\n`);
  assert.equal(asRoot(["sha256sum", DOWNLOAD]).split(" ")[0], LICENSE_SHA256);
  assert.equal(asRoot(["sha256sum", NODE_MARK]).split(" ")[0], NODE_MARK_SHA256);
  assert.equal(start(`${ARCHIVE}/bin/node`, ["--version"]).stdout, "v24.21.0\n");
  assert.equal(asRoot(["find", ARCHIVE, "(", "!", "-user", "root", "-o", "!", "-group", "root", ")", "-print"]), "");
  assert.equal(asRoot(["find", ARCHIVE, "!", "-type", "l", "-perm", "/6022", "-print"]), "", "no file is writable by other users or has a set-ID bit");
  assert.equal(asRoot(["stat", "-c", "%a %U", ARCHIVE]), "755 root\n");
  assert.equal(start("test", ["-e", `${ARCHIVE}.setup-new`]).status, 1, "no new folder is left");
  assert.equal(start("test", ["-e", `${ARCHIVE}.setup-old`]).status, 1, "no old folder is left");
  assert.equal(asRoot(["cat", INPUT]), INPUT_TOKEN);
  assert.equal(start("systemctl", ["is-active", USER]).stdout, "active\n");
  assert.equal(start("systemctl", ["is-enabled", USER]).stdout, "enabled\n");
  assert.ok(start("id", ["-nG", USER]).stdout.split(" ").map((group) => group.trim()).includes("adm"));
  assert.equal(start("getent", ["passwd", USER]).stdout.trim().split(":")[6], "/bin/sh");
  assert.equal(asRoot(["cat", `/home/${USER}/.ssh/authorized_keys`]), `${KEY}\n`);
  assert.equal(asRoot(["stat", "-c", "%a %U", `/home/${USER}/.ssh`, `/home/${USER}/.ssh/authorized_keys`]), `700 ${USER}\n600 ${USER}\n`);
  assert.equal(asRoot(["stat", "-c", "%U", `/home/${USER}/data`]), `${USER}\n`);
  assert.ok(asRoot(["swapon", "--show=NAME", "--noheadings"]).split("\n").includes(SWAP));
  assert.ok(asRoot(["cat", "/etc/fstab"]).split("\n").includes(`${SWAP} none swap sw 0 0`));
});

test("the script repairs a file that changed, and only that file, and reloads the service of the file", () => {
  assert.equal(start("test", ["-e", RELOADED]).status, 1, "a new unit starts, and does not reload");
  const pid = start("systemctl", ["show", "--property=MainPID", USER]).stdout;
  asRoot(["sh", "-c", `printf 'changed\\n' > ${FOLDER}/greeting`]);
  const check = setup(script, "check");
  assert.equal(check.status, SETUP_EXIT.changes, check.stdout + check.stderr);
  assert.deepEqual(
    reports(check.stdout).filter((line) => !line.startsWith("ok: ")),
    ["change: app.greeting", "change: app.service"],
  );
  assert.match(check.stderr, /^check: app\.greeting: the condition 2 of the check fails$/m);
  const apply = setup(script, "apply");
  assert.equal(apply.status, SETUP_EXIT.ok, apply.stdout + apply.stderr);
  assert.equal(changes(apply.stdout), 2);
  assert.equal(asRoot(["cat", `${FOLDER}/greeting`]), `${GREETING}\n`);
  assert.equal(start("test", ["-e", RELOADED]).status, 0, "the service reloads");
  assert.equal(start("systemctl", ["show", "--property=MainPID", USER]).stdout, pid, "the service does not restart");
  assert.equal(start("test", ["-e", reloadMarkPath(USER)]).status, 1, "no reload waits");
  assert.equal(changes(setup(script, "apply").stdout), 0);
});

test("the script extracts the archive again when a file of its folder has an owner that is not root", () => {
  asRoot(["chown", USER, `${ARCHIVE}/bin/node`]);
  const check = setup(script, "check");
  assert.equal(check.status, SETUP_EXIT.changes, check.stdout + check.stderr);
  assert.deepEqual(
    reports(check.stdout).filter((line) => !line.startsWith("ok: ")),
    ["change: app.node"],
  );
  assert.match(check.stderr, /^check: app\.node: the condition 5 of the check fails$/m);
  const apply = setup(script, "apply");
  assert.equal(apply.status, SETUP_EXIT.ok, apply.stdout + apply.stderr);
  assert.equal(changes(apply.stdout), 1);
  assert.equal(asRoot(["stat", "-c", "%U %G", `${ARCHIVE}/bin/node`]), "root root\n");
});

test("the script extracts the archive again when other users can write a file of its folder", () => {
  asRoot(["chmod", "o+w", `${ARCHIVE}/bin/node`]);
  const check = setup(script, "check");
  assert.equal(check.status, SETUP_EXIT.changes, check.stdout + check.stderr);
  assert.deepEqual(
    reports(check.stdout).filter((line) => !line.startsWith("ok: ")),
    ["change: app.node"],
  );
  assert.match(check.stderr, /^check: app\.node: the condition 6 of the check fails$/m);
  const apply = setup(script, "apply");
  assert.equal(apply.status, SETUP_EXIT.ok, apply.stdout + apply.stderr);
  assert.equal(changes(apply.stdout), 1);
  assert.equal(asRoot(["find", ARCHIVE, "!", "-type", "l", "-perm", "/6022", "-print"]), "");
});

test("the script refuses an archive in a folder that a user can change, before the download", () => {
  asRoot(["install", "-d", "-o", USER, "-m", "755", OWNED]);
  try {
    const run = setup(refused, "apply", {});
    assert.equal(run.status, SETUP_EXIT.failed, run.stdout + run.stderr);
    assert.ok(run.stderr.includes(`setup: only root can change the folder ${OWNED} above the archive`), run.stderr);
    assert.match(run.stderr, /^failed: refused\.node: the change failed$/m);
    assert.equal(start("test", ["-e", `${OWNED}/node.setup-new`]).status, 1, "no new folder");
    assert.equal(start("test", ["-e", `${OWNED}/node`]).status, 1, "no folder");
  } finally {
    asRoot(["rm", "-rf", OWNED]);
  }
});

test("a step whose check fails after the change stops the script", () => {
  const run = setup(failing, "apply", {});
  assert.equal(run.status, SETUP_EXIT.failed, run.stdout + run.stderr);
  assert.match(run.stderr, /^failed: fail\.never: the condition 1 of the check fails after the change$/m);
});

test("a service step with no unit stops and disables the service, and keeps its unit", () => {
  const check = setup(stopped, "check", {});
  assert.equal(check.status, SETUP_EXIT.changes, check.stdout + check.stderr);
  assert.equal(start("systemctl", ["is-active", USER]).stdout, "active\n", "the mode check stops nothing");
  const first = setup(stopped, "apply", {});
  assert.equal(first.status, SETUP_EXIT.ok, first.stdout + first.stderr);
  assert.equal(changes(first.stdout), 1);
  assert.equal(start("systemctl", ["is-active", USER]).stdout, "inactive\n");
  assert.equal(start("systemctl", ["is-enabled", USER]).stdout, "disabled\n");
  assert.equal(asRoot(["cat", `/etc/systemd/system/${USER}.service`]), UNIT);
  const second = setup(stopped, "apply", {});
  assert.equal(second.status, SETUP_EXIT.ok, second.stdout + second.stderr);
  assert.equal(changes(second.stdout), 0);
});

test("the script fails for a stopped service that the host does not have", () => {
  const run = setup(missing, "apply", {});
  assert.equal(run.status, SETUP_EXIT.failed, run.stdout + run.stderr);
});
