// The check of the steps of a router network on a real OpenWrt system: the whole configs replace the configs of the image.
// This file starts `docker` and `shellcheck`, so it is not in the unit tests: the job `setup-openwrt` of the CI workflow starts it on a runner of CI.
// The variable OPENWRT_IMAGE names the image of the root file system of OpenWrt, pinned by its digest.
// Each name and each value of this file is an example: the addresses are documentation addresses, and no value is a secret.
import assert from "node:assert/strict";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { STACK_SCHEMA, type Stack } from "@mark1russell7/system-stack";
import { routerFaults, routerSteps, SETUP_EXIT, SETUP_SCHEMA, setupScript, type RouterNetwork, type SetupLayer, type UciStep } from "../src/index.ts";

const IMAGE = process.env["OPENWRT_IMAGE"] ?? "";
const HOST = "ci-router";
const CONTAINER = `stack-setup-router-${String(process.pid)}`;
/** The services of the steps. The container runs no init, so each init script is a stub that writes one line for each reload. */
const SERVICES = ["network", "dnsmasq", "odhcpd", "firewall"];
const RELOADS = "/tmp/stack-setup-router.reloads";
const CONFIGS = ["network", "dhcp", "firewall", "wireless"];
/** The Wi-Fi key. It is an example. */
const KEY = "an-example-of-a-wifi-key";

const ROUTER: RouterNetwork = {
  bridges: [
    { name: "br-lan", ports: ["lan1", "lan2"] },
    { name: "br-guest", ports: ["lan3"] },
  ],
  interfaces: [
    { name: "lan", device: "br-lan", proto: "static", ipaddr: "192.0.2.1", netmask: "255.255.255.0", ip6assign: 60 },
    { name: "guest", device: "br-guest", proto: "static", ipaddr: "198.51.100.1", netmask: "255.255.255.0" },
    { name: "wan", device: "wan", proto: "dhcp" },
  ],
  dhcp: [
    { network: "lan", start: 100, limit: 150 },
    { network: "guest", start: 10, limit: 50, leasetime: "1h" },
  ],
  hosts: [
    { name: "nas", network: "lan", ipaddr: "192.0.2.20", mac: ["00:00:5e:00:53:01", "00:00:5e:00:53:02"] },
    { name: "node-1", network: "lan", ipaddr: "192.0.2.11" },
  ],
  ulaPrefix: "fd00:db8::/48",
  zones: [
    { name: "lan", networks: ["lan"], input: "ACCEPT", output: "ACCEPT", forward: "ACCEPT" },
    { name: "guest", networks: ["guest"], input: "REJECT", output: "ACCEPT", forward: "REJECT" },
    { name: "wan", networks: ["wan"], input: "REJECT", output: "ACCEPT", forward: "REJECT", masquerade: true, behind: ["203.0.113.0/24"] },
  ],
  forwardings: [
    { from: "lan", to: "wan", private: true },
    { from: "guest", to: "wan" },
  ],
  radios: [{ name: "radio0", band: "5g", channel: 36, country: "US", htmode: "HE80" }],
  wifi: [
    { name: "home", radio: "radio0", network: "lan", ssid: "home", encryption: "sae", key: { $var: "WIFI_KEY" } },
    { name: "visitors", radio: "radio0", network: "guest", ssid: "visitors", encryption: "owe" },
  ],
};

const STEPS: UciStep[] = routerSteps(ROUTER);
const STACK: Stack = { schema: STACK_SCHEMA, parts: [{ id: HOST, kind: "host" }] };
const LAYER: SetupLayer = {
  schema: SETUP_SCHEMA,
  variables: [{ name: "WIFI_KEY", sensitive: true }],
  systems: [{ host: HOST, system: "openwrt" }],
  profiles: [{ name: "net", part: HOST, hosts: [HOST], steps: STEPS }],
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

/** This function starts the setup script in the container, with the Wi-Fi key. */
function setup(mode: string): SpawnSyncReturns<string> {
  return start("docker", ["exec", "-e", `WIFI_KEY=${KEY}`, CONTAINER, "sh", "/root/setup.sh", mode]);
}

/** This function gives the count of the changes in the last line of the output of a script. */
function changes(output: string): number {
  const match = /^changes: (\d+)$/m.exec(output);
  assert.ok(match, output);
  return Number(match[1]);
}

/** This function gives the names of the sections of a config, in the order of the file. An unnamed section has a name `cfg` and a hash. */
function sections(config: string): string[] {
  const run = start("docker", ["exec", CONTAINER, "uci", "-q", "-X", "show", config]);
  return run.stdout
    .split("\n")
    .map((line) => new RegExp(`^${config}\\.([^.=]+)=`).exec(line)?.[1])
    .filter((name): name is string => name !== undefined);
}

/** This function gives the count of the reloads of each service. */
function reloads(): Record<string, number> {
  const lines = inside(["sh", "-c", `cat ${RELOADS} 2>/dev/null || true`]).split("\n").filter((line) => line !== "");
  return Object.fromEntries(SERVICES.map((name) => [name, lines.filter((line) => line === name).length]));
}

/** This function gives each line of `uci show` of the configs that the steps do not hold. */
function others(): string {
  return inside(["uci", "show"])
    .split("\n")
    .filter((line) => !CONFIGS.some((config) => line.startsWith(`${config}.`)))
    .join("\n");
}

let kept = "";

before(() => {
  assert.match(IMAGE, /@sha256:[0-9a-f]{64}$/, "OPENWRT_IMAGE names an image with its digest");
  assert.deepEqual(routerFaults(ROUTER), []);
  folder = mkdtempSync(join(tmpdir(), "stack-setup-router-"));
  script = join(folder, "setup.sh");
  const result = setupScript(LAYER, STACK, HOST);
  if (!result.ok) throw new Error(`The gate has faults: ${JSON.stringify(result.faults)}`);
  writeFileSync(script, result.script);
  const run = start("docker", ["run", "-d", "--rm", "--name", CONTAINER, IMAGE, "sleep", "3600"]);
  assert.equal(run.status, 0, run.stderr);
  const copy = start("docker", ["cp", script, `${CONTAINER}:/root/setup.sh`]);
  assert.equal(copy.status, 0, copy.stderr);
  for (const name of SERVICES) {
    const init = `#!/bin/sh\n[ "$1" = reload ] && echo ${name} >>${RELOADS}\nexit 0\n`;
    inside(["sh", "-c", `printf '%s' '${init}' >/etc/init.d/${name} && chmod 755 /etc/init.d/${name}`]);
  }
  kept = others();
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

test("the image has unnamed sections in its firewall config, so a whole step has work to do", () => {
  assert.ok(
    sections("firewall").some((name) => name.startsWith("cfg")),
    sections("firewall").join(" "),
  );
});

test("the mode check finds a change in each config, and makes none", () => {
  const before = sections("firewall");
  const run = setup("check");
  assert.equal(run.status, SETUP_EXIT.changes, run.stdout + run.stderr);
  assert.equal(changes(run.stdout), STEPS.length);
  assert.deepEqual(sections("firewall"), before);
});

test("the first apply makes each config hold only the sections of the steps, and reloads each service", () => {
  const run = setup("apply");
  assert.equal(run.status, SETUP_EXIT.ok, run.stdout + run.stderr);
  assert.equal(changes(run.stdout), STEPS.length);
  for (const step of STEPS) {
    assert.deepEqual(sections(step.config).toSorted(), step.sections.map((item) => item.name).toSorted(), step.config);
  }
  assert.deepEqual(reloads(), { network: 2, dnsmasq: 1, odhcpd: 1, firewall: 1 });
  assert.equal(inside(["uci", "changes"]), "", "the script committed each change");
});

test("uci reads the values of the record", () => {
  assert.equal(inside(["uci", "get", "network.lan.ipaddr"]), "192.0.2.1\n");
  assert.equal(inside(["uci", "show", "network.device_br_lan.ports"]), "network.device_br_lan.ports='lan1' 'lan2'\n");
  assert.equal(inside(["uci", "get", "network.globals.ula_prefix"]), "fd00:db8::/48\n");
  assert.equal(inside(["uci", "get", "dhcp.guest.leasetime"]), "1h\n");
  assert.equal(inside(["uci", "get", "dhcp.wan.ignore"]), "1\n");
  assert.equal(inside(["uci", "get", "dhcp.host_nas"]), "host\n");
  assert.equal(inside(["uci", "show", "dhcp.host_nas.mac"]), "dhcp.host_nas.mac='00:00:5e:00:53:01' '00:00:5e:00:53:02'\n");
  assert.equal(inside(["uci", "get", "dhcp.host_node_1"]), "domain\n");
  assert.equal(inside(["uci", "get", "dhcp.host_node_1.ip"]), "192.0.2.11\n");
  assert.equal(inside(["uci", "get", "firewall.zone_wan.masq"]), "1\n");
  assert.equal(inside(["uci", "get", "firewall.forwarding_guest_wan.dest"]), "wan\n");
  assert.equal(inside(["uci", "get", "firewall.refuse_guest_wan_ipv4.dest_ip"]), "203.0.113.0/24\n");
  assert.equal(inside(["uci", "get", "firewall.refuse_guest_wan_ipv4.target"]), "REJECT\n");
  assert.equal(inside(["uci", "get", "wireless.home.key"]), `${KEY}\n`);
  assert.equal(inside(["uci", "get", "wireless.radio0.channel"]), "36\n");
});

test("the wireless config has the mode 600, and the script holds no key", () => {
  assert.equal(inside(["ls", "-ln", "/etc/config/wireless"]).slice(0, 10), "-rw-------");
  assert.ok(!start("cat", [script]).stdout.includes(KEY));
});

test("the steps keep each other config", () => {
  assert.equal(others(), kept);
});

test("the second apply changes nothing and does not reload, and the mode check passes", () => {
  const apply = setup("apply");
  assert.equal(apply.status, SETUP_EXIT.ok, apply.stdout + apply.stderr);
  assert.equal(changes(apply.stdout), 0);
  assert.deepEqual(reloads(), { network: 2, dnsmasq: 1, odhcpd: 1, firewall: 1 });
  const check = setup("check");
  assert.equal(check.status, SETUP_EXIT.ok, check.stdout + check.stderr);
});

test("the script removes a section that is not in the record, named or unnamed", () => {
  inside(["sh", "-c", "uci add firewall rule >/dev/null && uci set firewall.extra=rule && uci commit firewall"]);
  const check = setup("check");
  assert.equal(check.status, SETUP_EXIT.changes, check.stdout + check.stderr);
  assert.match(check.stdout, /^change: net\.uci-firewall$/m);
  const apply = setup("apply");
  assert.equal(apply.status, SETUP_EXIT.ok, apply.stdout + apply.stderr);
  assert.equal(changes(apply.stdout), 1);
  assert.deepEqual(sections("firewall").toSorted(), STEPS.find((step) => step.config === "firewall")?.sections.map((item) => item.name).toSorted());
  assert.equal(reloads()["firewall"], 2);
});
