import { STACK_SCHEMA, type Stack } from "@mark1russell7/system-stack";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { checkSetup } from "./check.ts";
import { SETUP_SCHEMA, type SetupLayer, type UciSection, type UciStep } from "./layer.ts";
import { routerFaults, routerSteps, ROUTER_CODES, type RouterCode, type RouterHost, type RouterNetwork } from "./network.ts";
import { setupScript } from "./script.ts";

// The network of a router as data: its faults, its UCI steps, and the gate and the script of a layer with them.

/** A router with a LAN bridge, a WAN port, a guest network, one radio and two Wi-Fi networks. The addresses are documentation addresses. */
const ROUTER: RouterNetwork = {
  bridges: [{ name: "br-lan", ports: ["lan1", "lan2"] }],
  interfaces: [
    { name: "lan", device: "br-lan", proto: "static", ipaddr: "192.0.2.1", netmask: "255.255.255.0", ip6assign: 60 },
    { name: "guest", device: "br-guest", proto: "static", ipaddr: "198.51.100.1", netmask: "255.255.255.0" },
    { name: "wan", device: "wan", proto: "dhcp" },
  ],
  dhcp: [
    { network: "lan", start: 100, limit: 150 },
    { network: "guest", start: 10, limit: 50, leasetime: "1h" },
  ],
  zones: [
    { name: "lan", networks: ["lan"], input: "ACCEPT", output: "ACCEPT", forward: "ACCEPT" },
    { name: "guest", networks: ["guest"], input: "REJECT", output: "ACCEPT", forward: "REJECT" },
    { name: "wan", networks: ["wan"], input: "REJECT", output: "ACCEPT", forward: "REJECT", masquerade: true },
  ],
  forwardings: [
    { from: "lan", to: "wan" },
    { from: "guest", to: "wan" },
  ],
  radios: [{ name: "radio0", band: "5g", channel: 36, country: "US", htmode: "HE80" }],
  wifi: [
    { name: "home", radio: "radio0", network: "lan", ssid: "home", encryption: "sae", key: { $var: "WIFI_KEY" } },
    { name: "visitors", radio: "radio0", network: "guest", ssid: "visitors", encryption: "owe" },
  ],
};

// The bridge of the guest network is in the record, so the reference check sees it.
const GOOD: RouterNetwork = { ...ROUTER, bridges: [...(ROUTER.bridges ?? []), { name: "br-guest", ports: ["lan3"] }] };

const codes = (router: RouterNetwork): RouterCode[] => routerFaults(router).map((fault) => fault.code);

const stepOf = (steps: readonly UciStep[], config: string): UciStep => {
  const found = steps.find((step) => step.config === config);
  if (found === undefined) throw new Error(`no step of ${config}`);
  return found;
};

const sectionOf = (step: UciStep, name: string): UciSection | undefined => step.sections.find((item) => item.name === name);

describe("a router behind a different router", () => {
  // The home LAN is on the WAN side of this router. The guest zone goes to the internet, and not to the home LAN.
  const behind = ["203.0.113.0/24", "2001:db8:1::/64"];
  const INNER: RouterNetwork = { ...GOOD, zones: GOOD.zones.map((zone) => (zone.name === "wan" ? { ...zone, behind } : zone)), forwardings: [{ from: "lan", to: "wan", private: true }, { from: "guest", to: "wan" }] };
  const rulesOf = (router: RouterNetwork): UciSection[] => stepOf(routerSteps(router), "firewall").sections.filter((item) => item.options?.["target"] === "REJECT");

  it("refuses the private networks to each forwarding that does not name them", () => {
    expect(routerFaults(INNER)).toEqual([]);
    expect(rulesOf(INNER)).toEqual([
      { name: "refuse_guest_wan_ipv4", type: "rule", options: { name: "Refuse-guest-wan-ipv4", src: "guest", dest: "wan", proto: "all", family: "ipv4", target: "REJECT" }, lists: { dest_ip: ["203.0.113.0/24"] } },
      { name: "refuse_guest_wan_ipv6", type: "rule", options: { name: "Refuse-guest-wan-ipv6", src: "guest", dest: "wan", proto: "all", family: "ipv6", target: "REJECT" }, lists: { dest_ip: ["2001:db8:1::/64"] } },
    ]);
  });

  it("puts the refusal before each rule that accepts a packet", () => {
    const targets = stepOf(routerSteps(INNER), "firewall").sections.filter((item) => item.type === "rule").map((item) => item.options?.["target"]);
    expect(targets.lastIndexOf("REJECT")).toBeLessThan(targets.indexOf("ACCEPT"));
  });

  it("adds no rule to a router with no network behind a zone", () => {
    expect(rulesOf(GOOD)).toEqual([]);
  });

  it("refuses a network that the firewall cannot read, because the firewall then ignores the rule", () => {
    for (const network of ["203.0.113.0", "203.0.113.0/33", "203.0.113/24", "203.0.113.0./24", "256.0.0.0/8", "home", "2001:db8::", "2001:db8::/129", ""]) {
      expect(codes({ ...INNER, zones: INNER.zones.map((zone) => (zone.name === "wan" ? { ...zone, behind: [network] } : zone)) }), network).toEqual(["router-address"]);
    }
    for (const network of ["10.0.0.0/8", "0.0.0.0/0", "::/0", "fd00::/8", "2001:db8:1:2:3:4:5:6/128"]) {
      expect(codes({ ...INNER, zones: INNER.zones.map((zone) => (zone.name === "wan" ? { ...zone, behind: [network] } : zone)) }), network).toEqual([]);
    }
  });
});

describe("the hosts of a router", () => {
  const nas: RouterHost = { name: "nas", network: "lan", ipaddr: "192.0.2.20", mac: ["00:00:5E:00:53:01", "00:00:5e:00:53:02"] };
  const node: RouterHost = { name: "node-1", network: "lan", ipaddr: "192.0.2.11" };
  const withHosts = (...hosts: readonly RouterHost[]): RouterNetwork => ({ ...GOOD, hosts });

  it("gives a fixed lease with its DNS name to a host with a MAC address, and only a DNS name to a host with none", () => {
    expect(routerFaults(withHosts(nas, node))).toEqual([]);
    const dhcp = stepOf(routerSteps(withHosts(nas, node)), "dhcp");
    expect(dhcp.sections.slice(-2)).toEqual([
      { name: "host_nas", type: "host", options: { name: "nas", ip: "192.0.2.20", dns: "1" }, lists: { mac: ["00:00:5e:00:53:01", "00:00:5e:00:53:02"] } },
      { name: "host_node_1", type: "domain", options: { name: "node-1", ip: "192.0.2.11" } },
    ]);
  });

  it("changes no step of a router with no host", () => {
    expect(routerSteps(withHosts())).toEqual(routerSteps(GOOD));
  });

  it("refuses a name that is not a DNS label, and a name that gives the section of an interface", () => {
    for (const name of ["Nas", "nas.lan", "nas_1", "-nas", "nas-", "", "a".repeat(64)]) expect(codes(withHosts({ ...node, name })), name).toEqual(["router-name"]);
    for (const name of ["a", "1", "a".repeat(63)]) expect(codes(withHosts({ ...node, name })), name).toEqual([]);
    const taken: RouterNetwork = {
      ...withHosts(nas),
      interfaces: [...GOOD.interfaces, { name: "host_nas", device: "lan4", proto: "none" }],
      zones: GOOD.zones.map((zone) => (zone.name === "lan" ? { ...zone, networks: ["lan", "host_nas"] } : zone)),
    };
    expect(codes(taken)).toEqual(["router-name"]);
  });

  it("refuses two hosts with one name, one address or one MAC address, and the address of the router", () => {
    expect(codes(withHosts(node, { ...node, ipaddr: "192.0.2.12" }))).toEqual(["router-twice"]);
    expect(codes(withHosts(node, { ...node, name: "node-2" }))).toEqual(["router-twice"]);
    expect(codes(withHosts(node, { ...node, name: "node-2", ipaddr: "192.0.2.1" }))).toEqual(["router-twice"]);
    expect(codes(withHosts(nas, { ...nas, name: "nas-2", ipaddr: "192.0.2.21", mac: ["00:00:5e:00:53:01"] }))).toEqual(["router-twice"]);
  });

  it("refuses an address or a MAC address with no form, because dnsmasq then does not start", () => {
    for (const ipaddr of ["192.0.2", "192.0.2.256", "192.0.2.11/24", "2001:db8::1", ""]) expect(codes(withHosts({ ...node, ipaddr })), ipaddr).toEqual(["router-address"]);
    for (const mac of ["00:00:5e:00:53", "00-00-5e-00-53-01", "00:00:5e:00:53:0g", ""]) expect(codes(withHosts({ ...nas, mac: [mac] })), mac).toEqual(["router-address"]);
    expect(codes(withHosts({ ...nas, mac: [] }))).toEqual(["router-address"]);
  });

  it("refuses an interface that is not there or is not static, and a fixed lease with no pool", () => {
    expect(codes(withHosts({ ...node, network: "dmz" }))).toEqual(["router-reference"]);
    expect(codes(withHosts({ ...node, network: "wan" }))).toEqual(["router-address"]);
    const noPool = { ...withHosts(nas, node), dhcp: [] };
    expect(routerFaults(noPool)).toMatchObject([{ code: "router-reference", at: "host.nas" }]);
  });

  it("gives each section of the config its own name, for each set of hosts with no fault", async () => {
    const label = fc.stringMatching(/^[a-z0-9](?:[a-z0-9-]{0,6}[a-z0-9])?$/);
    await fc.assert(
      fc.property(fc.uniqueArray(label, { maxLength: 20 }), (names) => {
        const router = withHosts(...names.map((name, at): RouterHost => ({ name, network: "lan", ipaddr: `192.0.2.${String(at + 2)}` })));
        expect(routerFaults(router)).toEqual([]);
        const sections = stepOf(routerSteps(router), "dhcp").sections.map((item) => item.name);
        expect(new Set(sections).size).toBe(sections.length);
      }),
      { seed: 122, numRuns: 100 },
    );
  });
});

describe("routerFaults", () => {
  it("gives no fault for a valid network", () => {
    expect(routerFaults(GOOD)).toEqual([]);
  });

  it("names a bridge that the network does not have", () => {
    expect(routerFaults(ROUTER)).toMatchObject([{ code: "router-reference", at: "interface.guest" }]);
  });

  it("refuses a name with no form, a reserved name and two records with one name", () => {
    expect(codes({ ...GOOD, zones: [...GOOD.zones, { ...GOOD.zones[0]!, name: "a-b", networks: [] }] })).toEqual(["router-name"]);
    expect(codes({ ...GOOD, zones: [...GOOD.zones, { ...GOOD.zones[0]!, name: "averylongzone", networks: [] }] })).toEqual(["router-name"]);
    expect(codes({ ...GOOD, interfaces: [...GOOD.interfaces, { name: "loopback", device: "lo", proto: "none" }], zones: GOOD.zones.map((zone) => (zone.name === "lan" ? { ...zone, networks: ["lan", "loopback"] } : zone)) })).toEqual(["router-name"]);
    expect(codes({ ...GOOD, wifi: [...(GOOD.wifi ?? []), { ...GOOD.wifi![1]!, name: "radio0" }] })).toEqual(["router-twice"]);
    expect(codes({ ...GOOD, dhcp: [...(GOOD.dhcp ?? []), { network: "lan", start: 5, limit: 5 }] })).toEqual(["router-twice"]);
  });

  it("refuses a static interface with no address, an address on a DHCP interface and a pool that is not on a static interface", () => {
    expect(codes({ ...GOOD, interfaces: GOOD.interfaces.map((item) => (item.name === "lan" ? { ...item, netmask: undefined } : item)) })).toEqual(["router-address"]);
    expect(codes({ ...GOOD, interfaces: GOOD.interfaces.map((item) => (item.name === "wan" ? { ...item, ipaddr: "192.0.2.9" } : item)) })).toEqual(["router-address"]);
    expect(codes({ ...GOOD, dhcp: [...(GOOD.dhcp ?? []), { network: "wan", start: 1, limit: 1 }] })).toEqual(["router-address"]);
    expect(codes({ ...GOOD, dhcp: [{ network: "lan", start: 0, limit: 1.5 }] })).toEqual(["router-address", "router-address"]);
    expect(codes({ ...GOOD, interfaces: GOOD.interfaces.map((item) => (item.name === "lan" ? { ...item, ip6assign: 70 } : item)) })).toEqual(["router-address"]);
  });

  it("refuses an interface in two zones or in no zone, and a reference to a zone or a radio that is not there", () => {
    expect(codes({ ...GOOD, zones: GOOD.zones.map((zone) => (zone.name === "guest" ? { ...zone, networks: ["guest", "lan"] } : zone)) })).toEqual(["router-zone"]);
    expect(codes({ ...GOOD, zones: GOOD.zones.filter((zone) => zone.name !== "guest"), forwardings: [{ from: "lan", to: "wan" }] })).toEqual(["router-zone"]);
    expect(codes({ ...GOOD, forwardings: [{ from: "lan", to: "dmz" }] })).toEqual(["router-reference"]);
    expect(codes({ ...GOOD, wifi: [{ ...GOOD.wifi![0]!, radio: "radio1" }] })).toEqual(["router-reference"]);
    expect(codes({ ...GOOD, radios: [{ ...GOOD.radios![0]!, country: "us", channel: 0 }] })).toEqual(["router-name", "router-address"]);
  });

  it("refuses a key in clear text, a network with encryption and no key, and an open network with a key", () => {
    const home = GOOD.wifi![0]!;
    expect(codes({ ...GOOD, wifi: [{ ...home, key: "hunter22" }] })).toEqual(["router-key"]);
    expect(codes({ ...GOOD, wifi: [{ ...home, key: ["prefix-", { $var: "WIFI_KEY" }] }] })).toEqual([]);
    expect(codes({ ...GOOD, wifi: [{ ...home, key: undefined }] })).toEqual(["router-key"]);
    expect(codes({ ...GOOD, wifi: [{ ...home, encryption: "none" }] })).toEqual(["router-key"]);
  });

  it("names each code in the list of the codes", () => {
    expect(ROUTER_CODES).toEqual(["router-name", "router-twice", "router-reference", "router-address", "router-zone", "router-key"]);
  });
});

describe("routerSteps", () => {
  const steps = routerSteps(GOOD);

  it("gives one whole step for each config, each with its service", () => {
    expect(steps.map((step) => [step.id, step.config, step.whole, step.reload])).toEqual([
      ["uci-network", "network", true, ["network"]],
      ["uci-dhcp", "dhcp", true, ["dnsmasq", "odhcpd"]],
      ["uci-firewall", "firewall", true, ["firewall"]],
      ["uci-wireless", "wireless", true, ["network"]],
    ]);
    expect(routerSteps({ ...GOOD, radios: [], wifi: [] }, { prefix: "r1" }).map((step) => step.id)).toEqual(["r1-network", "r1-dhcp", "r1-firewall"]);
  });

  it("gives the interfaces, the bridges and the loopback", () => {
    const network = stepOf(steps, "network");
    expect(network.sections.map((item) => item.name)).toEqual(["loopback", "device_br_lan", "device_br_guest", "lan", "guest", "wan"]);
    expect(sectionOf(network, "device_br_lan")).toEqual({ name: "device_br_lan", type: "device", options: { name: "br-lan", type: "bridge" }, lists: { ports: ["lan1", "lan2"] } });
    expect(sectionOf(network, "lan")?.options).toEqual({ device: "br-lan", proto: "static", ipaddr: "192.0.2.1", netmask: "255.255.255.0", ip6assign: "60" });
    expect(sectionOf(network, "wan")?.options).toEqual({ device: "wan", proto: "dhcp" });
    expect(sectionOf(stepOf(routerSteps({ ...GOOD, ulaPrefix: "fd00:db8::/48" }), "network"), "globals")?.options).toEqual({ ula_prefix: "fd00:db8::/48" });
  });

  it("gives a DHCP pool on each pool interface, and ignores DHCP on each other interface", () => {
    const dhcp = stepOf(steps, "dhcp");
    expect(dhcp.sections.map((item) => item.name)).toEqual(["dnsmasq", "odhcpd", "lan", "guest", "wan"]);
    expect(sectionOf(dhcp, "lan")?.options).toEqual({ interface: "lan", start: "100", limit: "150", leasetime: "12h", dhcpv4: "server", dhcpv6: "server", ra: "server" });
    expect(sectionOf(dhcp, "guest")?.options).toEqual({ interface: "guest", start: "10", limit: "50", leasetime: "1h", dhcpv4: "server" });
    expect(sectionOf(dhcp, "wan")?.options).toEqual({ interface: "wan", ignore: "1" });
    expect(sectionOf(dhcp, "dnsmasq")?.options).toMatchObject({ domain: "lan", local: "/lan/", resolvfile: "/tmp/resolv.conf.d/resolv.conf.auto" });
    const own = sectionOf(stepOf(routerSteps({ ...GOOD, domain: "home", upstream: ["192.0.2.53"] }), "dhcp"), "dnsmasq");
    expect(own).toMatchObject({ options: { domain: "home", local: "/home/", noresolv: "1" }, lists: { server: ["192.0.2.53"] } });
    expect(own?.options).not.toHaveProperty("resolvfile");
  });

  it("gives the zones, the forwardings and the rules of OpenWrt for the zone to the internet", () => {
    const firewall = stepOf(steps, "firewall");
    const names = firewall.sections.map((item) => item.name);
    expect(names.slice(0, 6)).toEqual(["defaults", "zone_lan", "zone_guest", "zone_wan", "forwarding_lan_wan", "forwarding_guest_wan"]);
    expect(names.slice(6)).toEqual(["Allow-DHCP-Renew", "Allow-Ping", "Allow-IGMP", "Allow-DHCPv6", "Allow-MLD", "Allow-ICMPv6-Input", "Allow-ICMPv6-Forward"].map((label) => `rule_wan_${label.replace(/-/g, "_")}`));
    expect(sectionOf(firewall, "zone_wan")).toEqual({ name: "zone_wan", type: "zone", options: { name: "wan", input: "REJECT", output: "ACCEPT", forward: "REJECT", masq: "1", mtu_fix: "1" }, lists: { network: ["wan"] } });
    expect(sectionOf(firewall, "zone_lan")?.options).not.toHaveProperty("masq");
    expect(sectionOf(firewall, "rule_wan_Allow_DHCP_Renew")?.options).toEqual({ name: "Allow-DHCP-Renew", src: "wan", proto: "udp", dest_port: "68", family: "ipv4", target: "ACCEPT" });
  });

  it("gives the radios and the Wi-Fi networks, with the key from its variable", () => {
    const wireless = stepOf(steps, "wireless");
    expect(sectionOf(wireless, "radio0")?.options).toEqual({ type: "mac80211", band: "5g", channel: "36", htmode: "HE80", country: "US" });
    expect(sectionOf(wireless, "home")?.options).toEqual({ device: "radio0", network: "lan", mode: "ap", ssid: "home", encryption: "sae", key: { $var: "WIFI_KEY" } });
    expect(sectionOf(wireless, "visitors")?.options).not.toHaveProperty("key");
  });
});

describe("the steps of a router in a setup layer", () => {
  const stack: Stack = { schema: STACK_SCHEMA, parts: [{ id: "router", kind: "host" }] };
  const layer: SetupLayer = {
    schema: SETUP_SCHEMA,
    systems: [{ host: "router", system: "openwrt" }],
    variables: [{ name: "WIFI_KEY", sensitive: true }],
    profiles: [{ name: "net", part: "router", hosts: ["router"], steps: routerSteps({ ...GOOD, hosts: [{ name: "node-1", network: "lan", ipaddr: "192.0.2.11", mac: ["00:00:5e:00:53:01"] }] }) }],
  };

  it("passes the gate of the layer", () => {
    expect(checkSetup(layer, stack)).toEqual([]);
  });

  it("gives a script that removes the sections of the image and keeps the wireless config at the mode 600", () => {
    const result = setupScript(layer, stack, "router");
    if (!result.ok) throw new Error(JSON.stringify(result.faults));
    expect(result.script).toContain("  [ \"$(uci_sections firewall)\" = 'defaults forwarding_guest_wan forwarding_lan_wan rule_wan_Allow_DHCP_Renew");
    expect(result.script).toContain("[ \"$(uci_sections dhcp)\" = 'dnsmasq guest host_node_1 lan odhcpd wan '");
    expect(result.script).toContain("chmod 600 /etc/config/wireless || return 1");
    expect(result.script).not.toContain("chmod 600 /etc/config/network");
  });
});
