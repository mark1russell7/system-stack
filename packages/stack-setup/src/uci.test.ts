import { STACK_SCHEMA, type Stack } from "@mark1russell7/system-stack";
import { describe, expect, it } from "vitest";
import { checkSetup, type SetupCode } from "./check.ts";
import { hostSystem, stepTexts, uciPath, HOST_SYSTEMS, SETUP_SCHEMA, STEP_KINDS, STEP_SYSTEMS, type SetupLayer, type Step, type SystemRecord, type UciStep, type Variable } from "./layer.ts";
import { parseSetup } from "./schema.ts";
import { setupScript } from "./script.ts";

// The steps of an OpenWrt host: the UCI step, the system record of a host and the gate of the steps on each system.

const STACK: Stack = {
  schema: STACK_SCHEMA,
  parts: [
    { id: "router", kind: "host" },
    { id: "server", kind: "host" },
  ],
};

const OPENWRT: readonly SystemRecord[] = [{ host: "router", system: "openwrt" }];

/** This function gives a layer with one profile of the steps on the host `router`, which runs OpenWrt. */
function routerLayer(steps: readonly Step[], more: Partial<SetupLayer> = {}): SetupLayer {
  return { schema: SETUP_SCHEMA, systems: OPENWRT, profiles: [{ name: "net", part: "router", hosts: ["router"], steps }], ...more };
}

// A step that each system can run, for a profile that needs one step.
const NOOP: Step = { kind: "command", id: "noop", run: ["true"], check: ["true"] };

const codes = (layer: SetupLayer): SetupCode[] => checkSetup(layer, STACK).map((fault) => fault.code);

const uci = (more: Partial<UciStep> = {}): UciStep => ({
  kind: "uci",
  id: "lan",
  config: "network",
  sections: [{ name: "lan", type: "interface", options: { proto: "static", ipaddr: "192.0.2.1" }, lists: { dns: ["192.0.2.53", "198.51.100.53"] } }],
  reload: ["network"],
  ...more,
});

/** This function gives the script of the host `router`, or fails the test. */
function routerScript(steps: readonly Step[], variables?: readonly Variable[]): string {
  const result = setupScript(routerLayer(steps, variables === undefined ? {} : { variables }), STACK, "router");
  if (!result.ok) throw new Error(JSON.stringify(result.faults));
  return result.script;
}

describe("the systems of a host", () => {
  it("gives debian to a host with no system record, and the system of its record to each other host", () => {
    expect(HOST_SYSTEMS).toEqual(["debian", "openwrt"]);
    expect(hostSystem(routerLayer([]), "router")).toBe("openwrt");
    expect(hostSystem(routerLayer([]), "server")).toBe("debian");
    expect(hostSystem({ schema: SETUP_SCHEMA, profiles: [] }, "router")).toBe("debian");
  });

  it("names the systems of each kind of a step", () => {
    expect(Object.keys(STEP_SYSTEMS).sort()).toEqual([...STEP_KINDS].sort());
    expect(STEP_SYSTEMS.uci).toEqual(["openwrt"]);
    expect(STEP_SYSTEMS.command).toEqual(["debian", "openwrt"]);
    for (const kind of STEP_KINDS) expect(STEP_SYSTEMS[kind].length, kind).toBeGreaterThan(0);
  });

  it("refuses a step that cannot run on the system of its host", () => {
    expect(codes(routerLayer([{ kind: "package", id: "p", manager: "apt", names: ["jq"] }]))).toEqual(["setup-system"]);
    const server: SetupLayer = { schema: SETUP_SCHEMA, profiles: [{ name: "net", part: "server", hosts: ["server"], steps: [uci()] }] };
    expect(checkSetup(server, STACK)).toEqual([
      expect.objectContaining({ code: "setup-system", at: "net.lan", host: "server", message: 'A step of the kind "uci" cannot run on the host "server" with the system "debian".' }),
    ]);
  });

  it("lets a command run as root only on OpenWrt, which has no runuser", () => {
    const command = (as?: string): Step => ({ kind: "command", id: "c", run: ["true"], check: ["true"], ...(as === undefined ? {} : { as }) });
    expect(codes(routerLayer([command()]))).toEqual([]);
    expect(codes(routerLayer([command("root")]))).toEqual([]);
    expect(codes(routerLayer([command("app")]))).toEqual(["setup-system"]);
  });

  it("refuses two system records of one host, a host that the stack does not have, and an install record of a host that runs OpenWrt", () => {
    expect(codes(routerLayer([NOOP], { systems: [...OPENWRT, { host: "router", system: "debian" }] }))).toEqual(["setup-system-twice"]);
    expect(codes(routerLayer([NOOP], { systems: [...OPENWRT, { host: "ghost", system: "openwrt" }] }))).toEqual(["setup-host"]);
    const install = {
      system: "debian",
      host: "router",
      hostname: "router",
      domain: "home.arpa",
      timezone: "UTC",
      keyboard: "us",
      country: "us",
      rootPasswordHash: { $var: "ROOT_HASH" },
      network: { source: "dhcp" },
      disk: "/dev/sda",
      partitioning: "regular",
      locale: "en_US.UTF-8",
    } as const;
    const variables = [{ name: "ROOT_HASH", sensitive: true }];
    expect(codes(routerLayer([NOOP], { installs: [install], variables }))).toContain("setup-system");
    expect(codes(routerLayer([NOOP], { installs: [install], variables, systems: [{ host: "router", system: "debian" }] }))).not.toContain("setup-system");
  });
});

describe("the gate of a UCI step", () => {
  it("passes a UCI step with options, lists and a reload", () => {
    expect(checkSetup(routerLayer([uci()]), STACK)).toEqual([]);
    expect(uciPath("network")).toBe("/etc/config/network");
  });

  it("refuses the names of a config, a section, a type, an option and a service that do not have their form", () => {
    const bad = uci({ config: "net work", sections: [{ name: "lan-1", type: "inter face", options: { "pro.to": "static" } }], reload: ["net work"] });
    expect(codes(routerLayer([bad]))).toEqual(["setup-uci", "setup-uci", "setup-uci", "setup-uci", "setup-name"]);
    expect(codes(routerLayer([uci({ sections: [{ name: "w", type: "wifi-iface", options: { ssid: "home" } }] })]))).toEqual([]);
  });

  it("refuses two sections with one name, an option that is also a list, and an empty list", () => {
    const twice = uci({ sections: [{ name: "lan", type: "interface" }, { name: "lan", type: "interface" }] });
    expect(codes(routerLayer([twice]))).toEqual(["setup-uci"]);
    expect(codes(routerLayer([uci({ sections: [{ name: "lan", type: "interface", options: { dns: "a" }, lists: { dns: ["b"] } }] })]))).toEqual(["setup-uci"]);
    expect(codes(routerLayer([uci({ sections: [{ name: "lan", type: "interface", lists: { dns: [] } }] })]))).toEqual(["setup-uci"]);
  });

  it("refuses a line break in a literal text, and warns for a step with no section", () => {
    expect(codes(routerLayer([uci({ sections: [{ name: "lan", type: "interface", options: { a: "x\ny" } }] })]))).toEqual(["setup-uci"]);
    expect(codes(routerLayer([uci({ sections: [{ name: "lan", type: "interface", lists: { a: ["x\r"] } }] })]))).toEqual(["setup-uci"]);
    expect(checkSetup(routerLayer([uci({ sections: [] })]), STACK)).toEqual([expect.objectContaining({ level: "warning", code: "setup-empty", at: "net.lan" })]);
  });

  it("refuses two UCI steps of one host that set one section, and a file step that writes the file of a UCI config", () => {
    const second = uci({ id: "lan2" });
    expect(checkSetup(routerLayer([uci(), second]), STACK)).toEqual([expect.objectContaining({ code: "setup-uci-twice", at: "net.lan2", other: "net.lan", host: "router" })]);
    expect(codes(routerLayer([uci(), uci({ id: "wan", sections: [{ name: "wan", type: "interface" }] })]))).toEqual([]);
    const file: Step = { kind: "file", id: "f", path: "/etc/config/network", text: "" };
    const layer: SetupLayer = {
      schema: SETUP_SCHEMA,
      profiles: [
        { name: "net", part: "router", hosts: ["router"], steps: [uci()] },
        { name: "files", part: "server", hosts: ["router"], steps: [file] },
      ],
    };
    // A host with no system record runs debian, so the UCI step gives a fault of its system too.
    expect(codes({ ...layer, systems: OPENWRT })).toEqual(["setup-system", "setup-path-twice"]);
  });

  it("lets a UCI step read a sensitive variable, and walks its variables", () => {
    const key = uci({ id: "wifi", config: "wireless", sections: [{ name: "home", type: "wifi-iface", options: { key: { $var: "WIFI_KEY" } }, lists: { list: [["a", { $var: "B" }]] } }] });
    expect(stepTexts(key)).toEqual([{ $var: "WIFI_KEY" }, ["a", { $var: "B" }]]);
    expect(codes(routerLayer([key], { variables: [{ name: "WIFI_KEY", sensitive: true }, { name: "B" }] }))).toEqual([]);
    expect(codes(routerLayer([key], { variables: [{ name: "WIFI_KEY", sensitive: true }] }))).toEqual(["setup-variable"]);
  });
});

describe("the script of a UCI step", () => {
  const script = routerScript([uci()]);

  it("checks the type, the count of the lines and each value of each section", () => {
    expect(script).toContain(
      [
        "check_1() {",
        "  [ -f /etc/config/network ] || return 1",
        '  [ "$(uci -q get network.lan)" = interface ] || return 2',
        "  [ \"$(uci -q show network.lan | grep -c '')\" = 4 ] || return 3",
        '  [ "$(uci -q show network.lan.proto)" = "network.lan.proto=$(uci_word static)" ] || return 4',
        '  [ "$(uci -q show network.lan.ipaddr)" = "network.lan.ipaddr=$(uci_word 192.0.2.1)" ] || return 5',
        '  [ "$(uci -q show network.lan.dns)" = "network.lan.dns=$(uci_word 192.0.2.53) $(uci_word 198.51.100.53)" ] || return 6',
        "}",
      ].join("\n"),
    );
  });

  it("writes a section that is different through uci batch, then commits the config and reloads its services", () => {
    expect(script).toContain("  if [ -n \"$(uci -q changes network)\" ]; then");
    expect(script).toContain("  : >\"$tmp\" || return 1");
    expect(script).toContain("    printf '%s\\n' 'delete network.lan' >>\"$tmp\" || return 1");
    expect(script).toContain("  printf '%s\\n' 'set network.lan=interface' >>\"$tmp\" || return 1");
    expect(script).toContain("  printf 'add_list network.lan.dns=%s\\n' \"$word\" >>\"$tmp\" || return 1");
    expect(script).toContain('  if ! uci batch <"$tmp" >/dev/null; then\n    uci revert network\n    return 1\n  fi');
    expect(script).toContain("  uci commit network || return 1\n  /etc/init.d/network reload || return 1\n}");
    expect(script).toContain("uci_word() {");
    expect(script).toContain("tmp=$(mktemp)");
    // A step with no sensitive variable does not change the mode of the config.
    expect(script).not.toContain("chmod");
  });

  it("puts a sensitive value in no argument of a process, and keeps its config at the mode 600", () => {
    const wifi = routerScript([uci({ id: "wifi", config: "wireless", sections: [{ name: "home", type: "wifi-iface", options: { key: { $var: "WIFI_KEY" } } }], reload: [] })], [{ name: "WIFI_KEY", sensitive: true }]);
    expect(wifi).toContain('word=$(uci_word "$WIFI_KEY") || return 1');
    expect(wifi).toContain("  [ \"$(file_mode /etc/config/wireless)\" = '-rw-------' ] || return 5");
    expect(wifi).toContain("  uci commit wireless || return 1\n  chmod 600 /etc/config/wireless || return 1\n}");
    expect(wifi).not.toContain("reload");
    // Each use of the value is a builtin of the shell or a read of the input.
    for (const line of wifi.split("\n").filter((text) => text.includes("WIFI_KEY"))) expect(line, line).toMatch(/uci_word "\$WIFI_KEY"|the variable WIFI_KEY|\$\{WIFI_KEY-\}/);
  });

  it("quotes a literal text for the shell, and uci_word quotes it for uci", () => {
    const quoted = routerScript([uci({ sections: [{ name: "lan", type: "interface", options: { hostname: "it's $home" } }], reload: [] })]);
    expect(quoted).toContain(`word=$(uci_word 'it'\\''s $home') || return 1`);
    expect(quoted).toContain(String.raw`printf "'%s'" "$(printf '%s' "$1" | sed "s/'/'\\\\''/g")"`);
  });
});

describe("a whole UCI step", () => {
  it("compares the names of all the sections, and removes each other section before it writes", () => {
    const zones = [
      { name: "zone_wan", type: "zone", options: { name: "wan" } },
      { name: "defaults", type: "defaults", options: { input: "REJECT" } },
    ];
    const script = routerScript([uci({ id: "fw", config: "firewall", sections: zones, reload: [], whole: true })]);
    expect(script).toContain("uci_sections() {");
    expect(script).toContain("  [ \"$(uci_sections firewall)\" = 'defaults zone_wan ' ] || return");
    expect(script).toContain(["  keep=' defaults zone_wan '", "  for name in $(uci_sections firewall); do", "    case \"$keep\" in", '      *" $name "*) ;;'].join("\n"));
    expect(script).toContain(`      *) printf '%s\\n' "delete firewall.$name" >>"$tmp" || return 1 ;;`);
    // The deletes come before the writes of the sections, in one batch.
    expect(script.indexOf("uci_sections firewall); do")).toBeLessThan(script.indexOf("set firewall.zone_wan=zone"));
  });

  it("has no names check and no helper with no whole step", () => {
    const script = routerScript([uci({ reload: [] })]);
    expect(script).not.toContain("uci_sections");
  });

  it("refuses another UCI step of the config of a whole step on one host", () => {
    const other = uci({ id: "wan", sections: [{ name: "wan", type: "interface", options: { proto: "dhcp" } }] });
    expect(codes(routerLayer([uci({ whole: true }), other]))).toEqual(["setup-uci-twice"]);
    expect(codes(routerLayer([uci({ whole: true }), { ...other, config: "dhcp" }]))).toEqual([]);
    expect(codes(routerLayer([uci(), other]))).toEqual([]);
  });
});

describe("the schema of a UCI step and of a system record", () => {
  it("reads a UCI step with whole", () => {
    const layer = routerLayer([uci({ whole: true })]);
    expect(parseSetup(JSON.parse(JSON.stringify(layer)))).toEqual({ ok: true, layer });
    expect(parseSetup(routerLayer([{ ...uci(), whole: "yes" } as unknown as Step])).ok).toBe(false);
  });

  it("reads a UCI step and a system record", () => {
    const layer = routerLayer([uci({ sections: [{ name: "w", type: "wifi-iface", options: { key: { $var: "K" } }, lists: { a: ["x", ["y", { $var: "K" }]] } }] })]);
    expect(parseSetup(JSON.parse(JSON.stringify(layer)))).toEqual({ ok: true, layer });
  });

  it("refuses a system that is not known, and a field that a section does not have", () => {
    expect(parseSetup({ ...routerLayer([]), systems: [{ host: "router", system: "alpine" }] }).ok).toBe(false);
    expect(parseSetup(routerLayer([{ ...uci(), sections: [{ name: "lan", type: "interface", anonymous: true }] } as unknown as Step])).ok).toBe(false);
  });
});
