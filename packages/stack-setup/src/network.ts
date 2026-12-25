/**
 * The network of an OpenWrt router as data, and the UCI steps that make it.
 *
 * - A record of the router names its bridges, its interfaces, its DHCP pools, its hosts, its firewall zones and its Wi-Fi.
 * - `routerSteps` gives one whole UCI step for each config: `network`, `dhcp`, `firewall` and, with a radio, `wireless`.
 *   A whole step removes each other section, so the sections of the image go away.
 * - `routerFaults` gives the faults of a record before the steps exist.
 * - The record has the forms of UCI for the addresses. The function does not examine an address.
 *
 * @packageDocumentation
 */

import type { FaultLevel } from "@mark1russell7/system-stack";
import type { SetupText, UciSection, UciStep, VariableRead } from "./layer.ts";

/** The action of the firewall for a packet. */
export type FirewallTarget = "ACCEPT" | "REJECT" | "DROP";

/** A bridge of ports, for example `br-lan` with the ports `lan1` and `lan2`. */
export interface RouterBridge {
  /** The name of the device of the bridge. */
  readonly name: string;
  /** The ports of the bridge, in order. */
  readonly ports: readonly string[];
}

/** A logical interface of the router, for example `lan` or `wan`. */
export interface RouterInterface {
  /** The name: letters, digits and `_`. It is also the name of its UCI section. */
  readonly name: string;
  /** The device of the interface: a bridge of the record or a port, for example `wan`. */
  readonly device: string;
  /** `static` has a fixed address. `dhcp` and `dhcpv6` get an address from the link. `none` has no address. */
  readonly proto: "static" | "dhcp" | "dhcpv6" | "none";
  /** The IPv4 address of a static interface, in the form of UCI, for example `192.168.1.1`. */
  readonly ipaddr?: string | undefined;
  /** The netmask of a static interface, for example `255.255.255.0`. */
  readonly netmask?: string | undefined;
  /** The length of the IPv6 prefix that the interface gets from the ULA prefix, for example `60`. */
  readonly ip6assign?: number | undefined;
}

/** A DHCP pool on a static interface. */
export interface RouterDhcp {
  /** The name of the interface. */
  readonly network: string;
  /** The first address of the pool, as the offset from the address of the network. */
  readonly start: number;
  /** The count of the addresses of the pool. */
  readonly limit: number;
  /** The time of a lease, in the form of UCI. The default is `12h`. */
  readonly leasetime?: string | undefined;
}

/** A host on a static interface of the router, with its address and its DNS name. */
export interface RouterHost {
  /** The name of the host in the local domain: a DNS label of small letters, digits and `-`. */
  readonly name: string;
  /** The name of the static interface of the host. */
  readonly network: string;
  /** The IPv4 address of the host, for example `192.0.2.11`. */
  readonly ipaddr: string;
  /**
   * The MAC addresses of the host, for example `00:00:5e:00:53:01`. DHCP then always gives the address to the host.
   * A host with no MAC address sets its address itself, and the router gives only its DNS name.
   */
  readonly mac?: readonly string[] | undefined;
}

/** A zone of the firewall. */
export interface RouterZone {
  /** The name: letters, digits and `_`, at most 11 characters. */
  readonly name: string;
  /** The interfaces of the zone. */
  readonly networks: readonly string[];
  readonly input: FirewallTarget;
  readonly output: FirewallTarget;
  readonly forward: FirewallTarget;
  /**
   * `true` for a zone to the internet: the router changes the source address of the packets that go out (masquerade).
   * The steps also add the rules of OpenWrt for such a zone: DHCP renew, DHCPv6, ping, IGMP, MLD and ICMPv6.
   */
  readonly masquerade?: boolean | undefined;
  /**
   * The private networks on the other side of the zone, for example the home LAN of a main router: `192.0.2.0/24` or an IPv6 prefix.
   * A forwarding to the zone does not reach them, because the steps add a rule that refuses them.
   */
  readonly behind?: readonly string[] | undefined;
}

/** A forwarding of the firewall: packets can go from a zone to a zone. */
export interface RouterForwarding {
  readonly from: string;
  readonly to: string;
  /** `true`: the packets can also go to the networks in the field `behind` of the zone `to`. The default is `false`. */
  readonly private?: boolean | undefined;
}

/** A radio of the router. */
export interface RouterRadio {
  /** The name of the radio, for example `radio0`. */
  readonly name: string;
  readonly band: "2g" | "5g" | "6g";
  /** The channel, or `auto`. */
  readonly channel: number | "auto";
  /** The code of the country, for example `US`. */
  readonly country: string;
  /** The path of the radio on the board, from the image of the router. */
  readonly path?: string | undefined;
  /** The width of the channel, for example `HE80`. */
  readonly htmode?: string | undefined;
}

/** A Wi-Fi network on a radio. */
export interface RouterWifi {
  /** The name: letters, digits and `_`. It is also the name of its UCI section. */
  readonly name: string;
  readonly radio: string;
  /** The interface of the Wi-Fi network. */
  readonly network: string;
  readonly ssid: SetupText;
  /** `sae` is WPA3, `psk2` is WPA2, and `sae-mixed` is both. `owe` encrypts with no key. `none` is open. */
  readonly encryption: "sae" | "sae-mixed" | "psk2" | "owe" | "none";
  /** The key. It reads a variable, because a record holds no secret. `owe` and `none` have no key. */
  readonly key?: SetupText | undefined;
  /** `true`: the router does not send the SSID. */
  readonly hidden?: boolean | undefined;
}

/** The network of one OpenWrt router. */
export interface RouterNetwork {
  readonly bridges?: readonly RouterBridge[] | undefined;
  readonly interfaces: readonly RouterInterface[];
  readonly dhcp?: readonly RouterDhcp[] | undefined;
  /** The hosts with a fixed address. The router gives the address of each name in the local domain. */
  readonly hosts?: readonly RouterHost[] | undefined;
  /** The local domain of DNS. The default is `lan`. */
  readonly domain?: string | undefined;
  /** The DNS servers that the router asks. With no server, it asks the servers of the link. */
  readonly upstream?: readonly string[] | undefined;
  /** The IPv6 ULA prefix of the router, for example `fd12:3456:789a::/48`. */
  readonly ulaPrefix?: string | undefined;
  readonly zones: readonly RouterZone[];
  readonly forwardings?: readonly RouterForwarding[] | undefined;
  readonly radios?: readonly RouterRadio[] | undefined;
  readonly wifi?: readonly RouterWifi[] | undefined;
}

/** These are the codes of the faults of a router network. */
export const ROUTER_CODES: readonly ["router-name", "router-twice", "router-reference", "router-address", "router-zone", "router-key"] = [
  "router-name",
  "router-twice",
  "router-reference",
  "router-address",
  "router-zone",
  "router-key",
];

/** The code of a fault of a router network. */
export type RouterCode = (typeof ROUTER_CODES)[number];

/**
 * A fault of a router network. `at` is the kind and the name of the record, for example `zone.lan`.
 *
 * - `router-name`: a name does not have its form.
 * - `router-twice`: two records of one kind have one name. Or two hosts have one address or one MAC address, or a host has the address of the router.
 * - `router-reference`: a record names a bridge, an interface, a zone or a radio that the network does not have. Or a host with a MAC address is on an interface with no DHCP pool.
 * - `router-address`: a static interface has no address or netmask, a DHCP pool is not on a static interface, or a number is not valid.
 *   Or a network behind a zone does not have the form of a network with its prefix length.
 *   Or a host is not on a static interface, or its address or its MAC address does not have its form.
 * - `router-zone`: an interface is in two zones, or in no zone.
 * - `router-key`: a Wi-Fi network with a key has no key, a key does not read a variable, or an open network has a key.
 */
export interface RouterFault {
  readonly level: FaultLevel;
  readonly code: RouterCode;
  readonly at: string;
  readonly message: string;
}

const NAME_FORM = /^[A-Za-z0-9_]+$/;
const DEVICE_FORM = /^[A-Za-z0-9_.@-]+$/;
/** The form of an IPv4 network, for example `192.0.2.0/24`. The firewall ignores a rule with a wrong network, and then the network is open. */
const NETWORK4_FORM = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.|(?=\/))){4}(?<!\.)\/(?:3[0-2]|[12]?\d)$/;
/** The form of an IPv6 network, for example `2001:db8::/32`. */
const NETWORK6_FORM = /^[0-9A-Fa-f]{0,4}(?::[0-9A-Fa-f]{0,4}){2,7}\/(?:12[0-8]|1[01]\d|[1-9]?\d)$/;
/** The form of a DNS label in small letters, for example `node-1`. */
const HOST_FORM = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const MAC_FORM = /^(?:[0-9a-f]{2}:){5}[0-9a-f]{2}$/;
const ZONE_NAME_MAX = 11;
/** The names of the sections that the steps make in the configs `network` and `dhcp`. */
const RESERVED: readonly string[] = ["loopback", "globals", "dnsmasq", "odhcpd"];

/** This function tells if a text reads a variable. */
function readsVariable(text: SetupText): boolean {
  const isRead = (part: string | VariableRead): boolean => typeof part !== "string";
  return typeof text === "string" ? false : Array.isArray(text) ? (text as readonly (string | VariableRead)[]).some(isRead) : true;
}

/** This function gives the name of the UCI section of a host. */
function hostSection(host: RouterHost): string {
  return sectionName("host", host.name);
}

/** This function gives the MAC addresses of a host in small letters. */
function hostMacs(host: RouterHost): string[] {
  return (host.mac ?? []).map((mac) => mac.toLowerCase());
}

/** This function gives the faults of a router network. A network with no fault gives steps that UCI accepts. The function is pure. */
export function routerFaults(router: RouterNetwork): RouterFault[] {
  const faults: RouterFault[] = [];
  const error = (code: RouterCode, at: string, message: string): void => {
    faults.push({ level: "error", code, at, message });
  };
  const unique = <Item extends { readonly name: string }>(kind: string, items: readonly Item[], form: RegExp): Set<string> => {
    const seen = new Set<string>();
    for (const item of items) {
      if (!form.test(item.name)) error("router-name", `${kind}.${item.name}`, `The name "${item.name}" of the ${kind} does not have its form.`);
      if (seen.has(item.name)) error("router-twice", `${kind}.${item.name}`, `Two records of the kind ${kind} have the name "${item.name}".`);
      seen.add(item.name);
    }
    return seen;
  };
  const bridges = unique("bridge", router.bridges ?? [], DEVICE_FORM);
  const interfaces = unique("interface", router.interfaces, NAME_FORM);
  const zones = unique("zone", router.zones, NAME_FORM);
  const radios = unique("radio", router.radios ?? [], NAME_FORM);
  unique("wifi", router.wifi ?? [], NAME_FORM);
  // The steps make these sections, and the sections of a config have names that differ.
  for (const name of interfaces) {
    if (RESERVED.includes(name) || name.startsWith("device_")) error("router-name", `interface.${name}`, `The steps make a section "${name}", so an interface cannot have that name.`);
  }
  for (const wifi of router.wifi ?? []) {
    if (radios.has(wifi.name)) error("router-twice", `wifi.${wifi.name}`, `The Wi-Fi network and a radio have the name "${wifi.name}".`);
  }

  for (const bridge of router.bridges ?? []) {
    if (bridge.ports.length === 0) error("router-reference", `bridge.${bridge.name}`, `The bridge "${bridge.name}" has no port.`);
    for (const port of bridge.ports) if (!DEVICE_FORM.test(port)) error("router-name", `bridge.${bridge.name}`, `The port "${port}" does not have its form.`);
  }
  const statics = new Set<string>();
  for (const item of router.interfaces) {
    const at = `interface.${item.name}`;
    if (!DEVICE_FORM.test(item.device)) error("router-name", at, `The device "${item.device}" does not have its form.`);
    if (item.device.startsWith("br-") && !bridges.has(item.device)) error("router-reference", at, `The device "${item.device}" is not a bridge of the network.`);
    if (item.proto === "static") {
      statics.add(item.name);
      if (item.ipaddr === undefined || item.netmask === undefined) error("router-address", at, `The static interface "${item.name}" has no address or no netmask.`);
    } else if (item.ipaddr !== undefined || item.netmask !== undefined) {
      error("router-address", at, `The interface "${item.name}" has the protocol "${item.proto}", so it has no address of its own.`);
    }
    if (item.ip6assign !== undefined && !(Number.isInteger(item.ip6assign) && item.ip6assign >= 48 && item.ip6assign <= 64)) {
      error("router-address", at, `The prefix length ${String(item.ip6assign)} of the interface "${item.name}" is not an integer from 48 to 64.`);
    }
  }
  const pools = new Set<string>();
  for (const pool of router.dhcp ?? []) {
    const at = `dhcp.${pool.network}`;
    if (!interfaces.has(pool.network)) error("router-reference", at, `The DHCP pool is on "${pool.network}", and the network has no such interface.`);
    else if (!statics.has(pool.network)) error("router-address", at, `The DHCP pool is on "${pool.network}", and that interface is not static.`);
    if (pools.has(pool.network)) error("router-twice", at, `The interface "${pool.network}" has two DHCP pools.`);
    pools.add(pool.network);
    if (!(Number.isInteger(pool.start) && pool.start >= 1)) error("router-address", at, `The start ${String(pool.start)} is not an integer of 1 or more.`);
    if (!(Number.isInteger(pool.limit) && pool.limit >= 1)) error("router-address", at, `The limit ${String(pool.limit)} is not an integer of 1 or more.`);
  }
  unique("host", router.hosts ?? [], HOST_FORM);
  // The owner of each address and of each MAC address: dnsmasq gives one address to one host.
  const owners = new Map(router.interfaces.flatMap((item): [string, string][] => (item.ipaddr === undefined ? [] : [[item.ipaddr, `The interface "${item.name}"`]])));
  for (const host of router.hosts ?? []) {
    const at = `host.${host.name}`;
    const own = (value: string, what: string): void => {
      const owner = owners.get(value);
      if (owner !== undefined) error("router-twice", at, `${owner} and the host "${host.name}" have the ${what} "${value}".`);
      else owners.set(value, `The host "${host.name}"`);
    };
    if (interfaces.has(hostSection(host))) error("router-name", at, `The steps make a section "${hostSection(host)}" for the host, and an interface has that name.`);
    if (!interfaces.has(host.network)) error("router-reference", at, `The host "${host.name}" is on "${host.network}", and the network has no such interface.`);
    else if (!statics.has(host.network)) error("router-address", at, `The host "${host.name}" is on "${host.network}", and that interface is not static.`);
    else if (host.mac !== undefined && !pools.has(host.network)) error("router-reference", at, `The host "${host.name}" has a MAC address, and its interface "${host.network}" has no DHCP pool.`);
    if (NETWORK4_FORM.test(`${host.ipaddr}/32`)) own(host.ipaddr, "address");
    else error("router-address", at, `The address "${host.ipaddr}" of the host "${host.name}" does not have the form of an IPv4 address.`);
    if (host.mac?.length === 0) error("router-address", at, `The list of the MAC addresses of the host "${host.name}" is empty.`);
    for (const mac of hostMacs(host)) {
      if (MAC_FORM.test(mac)) own(mac, "MAC address");
      else error("router-address", at, `The MAC address "${mac}" of the host "${host.name}" does not have its form, for example "00:00:5e:00:53:01".`);
    }
  }
  const zoneOf = new Map<string, string>();
  for (const zone of router.zones) {
    const at = `zone.${zone.name}`;
    if (zone.name.length > ZONE_NAME_MAX) error("router-name", at, `The name of the zone "${zone.name}" has more than ${String(ZONE_NAME_MAX)} characters.`);
    for (const network of zone.behind ?? []) {
      if (!NETWORK4_FORM.test(network) && !NETWORK6_FORM.test(network)) error("router-address", at, `The network "${network}" behind the zone "${zone.name}" does not have the form of a network, for example "192.0.2.0/24".`);
    }
    for (const network of zone.networks) {
      if (!interfaces.has(network)) error("router-reference", at, `The zone "${zone.name}" has the interface "${network}", and the network has no such interface.`);
      const first = zoneOf.get(network);
      if (first !== undefined) error("router-zone", at, `The interface "${network}" is in the zones "${first}" and "${zone.name}".`);
      else zoneOf.set(network, zone.name);
    }
  }
  for (const item of router.interfaces) {
    if (!zoneOf.has(item.name)) error("router-zone", `interface.${item.name}`, `The interface "${item.name}" is in no zone of the firewall.`);
  }
  for (const forwarding of router.forwardings ?? []) {
    const at = `forwarding.${forwarding.from}.${forwarding.to}`;
    for (const zone of [forwarding.from, forwarding.to]) {
      if (!zones.has(zone)) error("router-reference", at, `The forwarding names the zone "${zone}", and the network has no such zone.`);
    }
  }
  for (const radio of router.radios ?? []) {
    if (!/^[A-Z]{2}$/.test(radio.country)) error("router-name", `radio.${radio.name}`, `The country "${radio.country}" is not a code of two capital letters.`);
    if (radio.channel !== "auto" && !(Number.isInteger(radio.channel) && radio.channel >= 1)) {
      error("router-address", `radio.${radio.name}`, `The channel ${String(radio.channel)} is not "auto" or an integer of 1 or more.`);
    }
  }
  for (const wifi of router.wifi ?? []) {
    const at = `wifi.${wifi.name}`;
    if (!radios.has(wifi.radio)) error("router-reference", at, `The Wi-Fi network is on the radio "${wifi.radio}", and the network has no such radio.`);
    if (!interfaces.has(wifi.network)) error("router-reference", at, `The Wi-Fi network is on "${wifi.network}", and the network has no such interface.`);
    const open = wifi.encryption === "none" || wifi.encryption === "owe";
    if (open && wifi.key !== undefined) error("router-key", at, `The Wi-Fi network "${wifi.name}" has the encryption "${wifi.encryption}", so it has no key.`);
    if (!open && wifi.key === undefined) error("router-key", at, `The Wi-Fi network "${wifi.name}" has the encryption "${wifi.encryption}" and no key.`);
    if (wifi.key !== undefined && !readsVariable(wifi.key)) error("router-key", at, `The key of the Wi-Fi network "${wifi.name}" does not read a variable, so the record holds a secret.`);
  }
  return faults;
}

/** The step ids and the reloads of the steps of a router. */
export interface RouterStepOptions {
  /** The start of the id of each step. The default is `uci`, so the ids are `uci-network`, `uci-dhcp`, `uci-firewall` and `uci-wireless`. */
  readonly prefix?: string | undefined;
}

/** This function gives a name of a UCI section from a text: each character that is not a letter, a digit or `_` becomes `_`. */
function sectionName(...parts: readonly string[]): string {
  return parts.join("_").replace(/[^A-Za-z0-9_]/g, "_");
}

/** This function gives a UCI section with only the options and the lists that have a value. */
function section(name: string, type: string, options: Readonly<Record<string, SetupText | undefined>>, lists: Readonly<Record<string, readonly SetupText[] | undefined>> = {}): UciSection {
  const set = Object.fromEntries(Object.entries(options).filter((entry): entry is [string, SetupText] => entry[1] !== undefined));
  const listed = Object.fromEntries(Object.entries(lists).filter((entry): entry is [string, readonly SetupText[]] => entry[1] !== undefined && entry[1].length > 0));
  return { name, type, ...(Object.keys(set).length > 0 ? { options: set } : {}), ...(Object.keys(listed).length > 0 ? { lists: listed } : {}) };
}

/** The rules of OpenWrt for a zone to the internet, from its default config of the firewall. */
function internetRules(zone: string): UciSection[] {
  const icmp6 = ["echo-request", "echo-reply", "destination-unreachable", "packet-too-big", "time-exceeded", "bad-header", "unknown-header-type"];
  const rule = (label: string, options: Readonly<Record<string, string>>, lists: Readonly<Record<string, readonly string[]>> = {}): UciSection =>
    section(sectionName("rule", zone, label), "rule", { name: label, src: zone, ...options, target: "ACCEPT" }, lists);
  return [
    rule("Allow-DHCP-Renew", { proto: "udp", dest_port: "68", family: "ipv4" }),
    rule("Allow-Ping", { proto: "icmp", icmp_type: "echo-request", family: "ipv4" }),
    rule("Allow-IGMP", { proto: "igmp", family: "ipv4" }),
    rule("Allow-DHCPv6", { proto: "udp", dest_port: "546", family: "ipv6" }),
    rule("Allow-MLD", { proto: "icmp", src_ip: "fe80::/10", family: "ipv6" }, { icmp_type: ["130/0", "131/0", "132/0", "143/0"] }),
    rule(
      "Allow-ICMPv6-Input",
      { proto: "icmp", limit: "1000/sec", family: "ipv6" },
      { icmp_type: [...icmp6, "router-solicitation", "neighbour-solicitation", "router-advertisement", "neighbour-advertisement"] },
    ),
    rule("Allow-ICMPv6-Forward", { dest: "*", proto: "icmp", limit: "1000/sec", family: "ipv6" }, { icmp_type: icmp6 }),
  ];
}

/**
 * This function gives the rules that keep a forwarding away from the private networks behind its zone, one rule for each IP version.
 * The firewall reads a rule before each forwarding, so the rule wins.
 */
function privateRules(forwarding: RouterForwarding, zones: ReadonlyMap<string, RouterZone>): UciSection[] {
  const behind = forwarding.private === true ? [] : (zones.get(forwarding.to)?.behind ?? []);
  return [
    { family: "ipv4", networks: behind.filter((network) => !network.includes(":")) },
    { family: "ipv6", networks: behind.filter((network) => network.includes(":")) },
  ]
    .filter((item) => item.networks.length > 0)
    .map(({ family, networks }) =>
      section(
        sectionName("refuse", forwarding.from, forwarding.to, family),
        "rule",
        { name: `Refuse-${forwarding.from}-${forwarding.to}-${family}`, src: forwarding.from, dest: forwarding.to, proto: "all", family, target: "REJECT" },
        { dest_ip: networks },
      ),
    );
}

/**
 * This function gives the UCI steps of a router network. Each step holds one whole config: `network`, `dhcp` and `firewall`.
 * A network with a radio also gets a step for `wireless`. Each step reloads its service.
 * Give only a network with no fault of `routerFaults`. The function is pure.
 */
export function routerSteps(router: RouterNetwork, options: RouterStepOptions = {}): UciStep[] {
  const prefix = options.prefix ?? "uci";
  const network: UciSection[] = [
    section("loopback", "interface", { device: "lo", proto: "static", ipaddr: "127.0.0.1", netmask: "255.0.0.0" }),
    ...(router.ulaPrefix === undefined ? [] : [section("globals", "globals", { ula_prefix: router.ulaPrefix })]),
    ...(router.bridges ?? []).map((bridge) => section(sectionName("device", bridge.name), "device", { name: bridge.name, type: "bridge" }, { ports: bridge.ports })),
    ...router.interfaces.map((item) =>
      section(item.name, "interface", {
        device: item.device,
        proto: item.proto,
        ipaddr: item.ipaddr,
        netmask: item.netmask,
        ip6assign: item.ip6assign === undefined ? undefined : String(item.ip6assign),
      }),
    ),
  ];
  const domain = router.domain ?? "lan";
  const pools = new Map((router.dhcp ?? []).map((pool) => [pool.network, pool] as const));
  const dhcp: UciSection[] = [
    section(
      "dnsmasq",
      "dnsmasq",
      {
        domainneeded: "1",
        boguspriv: "1",
        localise_queries: "1",
        rebind_protection: "1",
        rebind_localhost: "1",
        local: `/${domain}/`,
        domain,
        expandhosts: "1",
        cachesize: "1000",
        authoritative: "1",
        readethers: "1",
        leasefile: "/tmp/dhcp.leases",
        resolvfile: router.upstream === undefined ? "/tmp/resolv.conf.d/resolv.conf.auto" : undefined,
        noresolv: router.upstream === undefined ? undefined : "1",
        nonwildcard: "1",
        localservice: "1",
        ednspacket_max: "1232",
      },
      { server: router.upstream },
    ),
    section("odhcpd", "odhcpd", { maindhcp: "0", leasefile: "/tmp/hosts/odhcpd", leasetrigger: "/usr/sbin/odhcpd-update", loglevel: "4" }),
    ...router.interfaces.map((item) => {
      const pool = pools.get(item.name);
      if (pool === undefined) return section(item.name, "dhcp", { interface: item.name, ignore: "1" });
      const v6 = item.ip6assign === undefined ? undefined : "server";
      return section(item.name, "dhcp", {
        interface: item.name,
        start: String(pool.start),
        limit: String(pool.limit),
        leasetime: pool.leasetime ?? "12h",
        dhcpv4: "server",
        dhcpv6: v6,
        ra: v6,
      });
    }),
    // A `host` section is a fixed lease, and `dns` adds its name. A `domain` section is only a name with its address.
    ...(router.hosts ?? []).map((host) =>
      host.mac === undefined
        ? section(hostSection(host), "domain", { name: host.name, ip: host.ipaddr })
        : section(hostSection(host), "host", { name: host.name, ip: host.ipaddr, dns: "1" }, { mac: hostMacs(host) }),
    ),
  ];
  const zones = new Map(router.zones.map((zone) => [zone.name, zone] as const));
  const firewall: UciSection[] = [
    section("defaults", "defaults", { syn_flood: "1", input: "REJECT", output: "ACCEPT", forward: "REJECT" }),
    ...router.zones.map((zone) =>
      section(
        sectionName("zone", zone.name),
        "zone",
        { name: zone.name, input: zone.input, output: zone.output, forward: zone.forward, masq: zone.masquerade === true ? "1" : undefined, mtu_fix: zone.masquerade === true ? "1" : undefined },
        { network: zone.networks },
      ),
    ),
    ...(router.forwardings ?? []).map((forwarding) => section(sectionName("forwarding", forwarding.from, forwarding.to), "forwarding", { src: forwarding.from, dest: forwarding.to })),
    ...(router.forwardings ?? []).flatMap((forwarding) => privateRules(forwarding, zones)),
    ...router.zones.filter((zone) => zone.masquerade === true).flatMap((zone) => internetRules(zone.name)),
  ];
  const steps: UciStep[] = [
    { kind: "uci", id: `${prefix}-network`, config: "network", sections: network, reload: ["network"], whole: true },
    { kind: "uci", id: `${prefix}-dhcp`, config: "dhcp", sections: dhcp, reload: ["dnsmasq", "odhcpd"], whole: true },
    { kind: "uci", id: `${prefix}-firewall`, config: "firewall", sections: firewall, reload: ["firewall"], whole: true },
  ];
  const radios = router.radios ?? [];
  if (radios.length > 0) {
    const wireless: UciSection[] = [
      ...radios.map((radio) =>
        section(radio.name, "wifi-device", {
          type: "mac80211",
          path: radio.path,
          band: radio.band,
          channel: String(radio.channel),
          htmode: radio.htmode,
          country: radio.country,
        }),
      ),
      ...(router.wifi ?? []).map((wifi) =>
        section(wifi.name, "wifi-iface", {
          device: wifi.radio,
          network: wifi.network,
          mode: "ap",
          ssid: wifi.ssid,
          encryption: wifi.encryption,
          key: wifi.key,
          hidden: wifi.hidden === true ? "1" : undefined,
        }),
      ),
    ];
    steps.push({ kind: "uci", id: `${prefix}-wireless`, config: "wireless", sections: wireless, reload: ["network"], whole: true });
  }
  return steps;
}
