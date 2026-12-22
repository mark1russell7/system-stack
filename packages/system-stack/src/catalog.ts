import { REACH_SCHEMA, type ReachRules } from "./reach.ts";

// The catalog of the layers of a computer system, and its reach rules. This module is the entry `/catalog` of the package.
// It is a default dataset: a host can give its own rules to `checkReach`. The root entry names no layer.

/** A layer of a computer system: the kinds of its parts, from the ground up. */
export interface SystemLayer {
  /** The name of the layer, as one word. */
  readonly id: string;
  /** The kinds of the parts of the layer. */
  readonly kinds: readonly string[];
  /** The layer in plain words. */
  readonly about: string;
}

/** The layers of a computer system, from the ground up. Each kind is in one layer. */
export const SYSTEM_LAYERS: readonly SystemLayer[] = [
  { id: "country", kinds: ["country"], about: "A country: its law, its grid and its carriers." },
  { id: "region", kinds: ["region"], about: "A cloud region or a metro area: one storm or one grid fault cuts it." },
  { id: "site", kinds: ["site"], about: "A building, or a zone of a data center." },
  { id: "power", kinds: ["power"], about: "A power feed, a battery or a generator." },
  { id: "machine", kinds: ["machine"], about: "The hardware of a host: a computer, or the server under a virtual machine." },
  { id: "host", kinds: ["host"], about: "An operating system that a program runs on." },
  { id: "network", kinds: ["network"], about: "A link, a router, a mobile network or the line of an internet provider." },
  { id: "resolver", kinds: ["resolver"], about: "The DNS resolver that a host or a device asks for each name." },
  { id: "endpoint", kinds: ["endpoint"], about: "A name of a service of another party, for example the host name of an API." },
  { id: "dns-zone", kinds: ["dns-zone"], about: "The authoritative DNS servers of a domain name." },
  { id: "registrar", kinds: ["registrar"], about: "The registrar of a domain name: the name stops when it expires there." },
  { id: "ca", kinds: ["ca"], about: "The certificate authority of the TLS certificate of a name." },
  { id: "provider", kinds: ["provider"], about: "A company that runs a service, a cloud or a network." },
  { id: "account", kinds: ["account"], about: "An account at a provider." },
  { id: "payment", kinds: ["card"], about: "A payment card or a bank account that pays an account." },
  { id: "person", kinds: ["person"], about: "A person who reads, answers or repairs." },
  { id: "device", kinds: ["device"], about: "A device of a person, for example a phone." },
];

/** A layer of the network path from a program to a service: a diagnosis of the network names the layer of a fault. */
export interface NetworkLayer {
  /** The name of the layer, as one word. A fact and a fault of `@mark1russell7/netdiag` have the same names. */
  readonly id: string;
  /** The kinds of the parts that a fault of the layer can be in. Each one is a kind of a layer of `SYSTEM_LAYERS`. */
  readonly kinds: readonly string[];
  /** The layer in plain words. */
  readonly about: string;
}

/**
 * The layers of a network, from the link to the request.
 *
 * - A diagnosis tells the layer of a fault, and `layerParts` gives the parts of a stack that the fault can be in.
 * - The physical layers are `power`, `site` and `region` of `SYSTEM_LAYERS`. No probe of the network examines them. A
 *   network part names them in its needs, thus `neededParts` gives them for each part that a fault touches.
 */
export const NETWORK_LAYERS: readonly NetworkLayer[] = [
  { id: "link", kinds: ["machine", "device", "network"], about: "The network interface and its cable, or the port of a switch." },
  { id: "wifi", kinds: ["device", "host", "network"], about: "The Wi-Fi link: its signal, its channel and its access point." },
  { id: "ip", kinds: ["host", "device", "network"], about: "The addresses of the interfaces, and the server that gives them." },
  { id: "route", kinds: ["host", "device", "network"], about: "The routes of the computer, and its gateway." },
  { id: "path", kinds: ["network", "provider"], about: "The networks of the providers between the gateway and the remote host." },
  { id: "dns", kinds: ["resolver", "dns-zone", "registrar"], about: "The resolver of the computer, and the servers of the domain name." },
  { id: "tcp", kinds: ["endpoint", "host", "network"], about: "The connection to a port: the server, or a firewall before it." },
  { id: "tls", kinds: ["ca", "endpoint", "network"], about: "The handshake and the certificate, or a proxy that examines the traffic." },
  { id: "http", kinds: ["endpoint", "provider"], about: "The request and the response of the service." },
];

/**
 * The reach rules of a computer system. Each rule tells the layers below a kind that a record must name.
 * A gap that the owner accepts goes to a `known/1` list, with the code `reach-missing` and the layer in `other`.
 */
export const SYSTEM_REACH: ReachRules = {
  schema: REACH_SCHEMA,
  rules: [
    {
      kind: "host",
      reaches: ["machine", "site", "power", "network", "resolver"],
      reason: "A host stops with its hardware, its building, its power, its network or its DNS resolver.",
    },
    { kind: "machine", reaches: ["site", "power"], reason: "A machine stops with its building or its power." },
    { kind: "site", reaches: ["region"], reason: "One storm or one grid fault cuts all the sites of a region." },
    { kind: "region", reaches: ["country"], reason: "A country can cut all its regions: a law, a grid or a carrier." },
    { kind: "network", reaches: ["power"], reason: "A router and a line stop with their power." },
    { kind: "device", reaches: ["power", "network"], reason: "A device stops with its battery or its network." },
    {
      kind: "endpoint",
      reaches: ["dns-zone", "ca"],
      reason: "A name stops with its DNS zone or its certificate.",
    },
    { kind: "dns-zone", reaches: ["registrar", "provider"], reason: "A zone stops with its registrar or its DNS provider." },
  ],
};
