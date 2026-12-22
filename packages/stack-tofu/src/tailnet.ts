/**
 * The access rules of a Tailscale network (a tailnet) from the records of a stack.
 *
 * - A record gives a tag to each host, and names each flow between two parts: the port that a part opens to a different part.
 * - The grant of a flow goes to the hosts that its parts need. Thus a service that moves to a different host takes its grants with it.
 * - Each flow gives an `accept` line in the block `tests` of the policy, and each refused access gives a `deny` line. Tailscale refuses a policy whose test fails.
 * - `tailnetPolicy` examines the same lines before the policy exists. It gives no policy when a line fails.
 *
 * Each function is pure: no clock, no network and no file.
 *
 * @packageDocumentation
 */

import { partNeeds, partsById, type Fault, type Stack } from "@mark1russell7/system-stack";
import type { Resource } from "./layer.ts";

/** The protocol of a flow. */
export type TailnetProtocol = "tcp" | "udp";

/** The tag of a host in the tailnet. */
export interface TailnetTag {
  /** The `id` of the part of the stack: a host. */
  readonly part: string;
  /** The tag, for example `tag:worker`. Two hosts can have one tag. */
  readonly tag: string;
}

/** An access from a part to a port of a different part. */
export interface TailnetFlow {
  /** The `id` of the part that starts the connection. */
  readonly from: string;
  /** The `id` of the part that has the port. */
  readonly to: string;
  /** The port, from 1 to 65535. */
  readonly port: number;
  /** The protocol. The default is `tcp`. */
  readonly proto?: TailnetProtocol | undefined;
}

/** The access records of a tailnet. */
export interface TailnetAccess {
  /** The owners of each tag, for example `autogroup:admin`. An owner can give the tag to a device. */
  readonly owners: readonly string[];
  readonly tags: readonly TailnetTag[];
  /** The flows that the policy gives. */
  readonly flows: readonly TailnetFlow[];
  /** The accesses that the policy must refuse, for example the SSH port. They hold the policy narrow. */
  readonly refused?: readonly TailnetFlow[] | undefined;
}

/** A grant of a policy. The other fields of a grant stay as they are. */
export interface TailnetGrant {
  readonly src: readonly string[];
  readonly dst: readonly string[];
  readonly ip?: readonly string[] | undefined;
  readonly [field: string]: unknown;
}

/** A test of a policy: the accesses that a source must have, and the accesses that it must not have. */
export interface TailnetTest {
  readonly src: string;
  readonly proto?: string | undefined;
  readonly accept?: readonly string[] | undefined;
  readonly deny?: readonly string[] | undefined;
  readonly [field: string]: unknown;
}

/** The policy of a tailnet, as JSON. The fields that the package does not know stay as they are. */
export interface TailnetPolicy {
  readonly tagOwners?: Readonly<Record<string, readonly string[]>> | undefined;
  readonly grants?: readonly TailnetGrant[] | undefined;
  readonly tests?: readonly TailnetTest[] | undefined;
  readonly [field: string]: unknown;
}

/** These are the codes of the faults of the access records. */
export const TAILNET_CODES: readonly ["tailnet-part", "tailnet-tag", "tailnet-twice", "tailnet-port", "tailnet-accept", "tailnet-open", "tailnet-unknown", "tailnet-no-refused"] = [
  "tailnet-part",
  "tailnet-tag",
  "tailnet-twice",
  "tailnet-port",
  "tailnet-accept",
  "tailnet-open",
  "tailnet-unknown",
  "tailnet-no-refused",
];

/** A code of a fault of the access records. */
export type TailnetCode = (typeof TAILNET_CODES)[number];

/** A fault of the access records. Its field `at` is the `id` of the part, or the flow as `from>to:port`. */
export interface TailnetFault extends Fault {
  readonly code: TailnetCode;
}

/** The result of `tailnetPolicy`: the policy and its warnings, or the faults with one error or more. */
export type TailnetResult = { readonly ok: true; readonly policy: TailnetPolicy; readonly faults: readonly TailnetFault[] } | { readonly ok: false; readonly faults: readonly TailnetFault[] };

const TAG_FORM = /^tag:[A-Za-z][A-Za-z0-9-]*$/;

/** An access between two tags. */
interface Pair {
  readonly from: string;
  readonly to: string;
  readonly proto: TailnetProtocol;
  readonly port: number;
}

const flowText = (flow: TailnetFlow): string => `${flow.from}>${flow.to}:${String(flow.port)}`;

/**
 * This function gives the tags of a part. A part with no tag gets the tags of the nearest hosts that it needs.
 * Thus a flow can name a service, and the stack tells its host.
 */
export function tailnetTagsOf(access: TailnetAccess, stack: Stack, part: string): string[] {
  const parts = partsById(stack);
  const tagOf = new Map(access.tags.map((item) => [item.part, item.tag]));
  const seen = new Set<string>([part]);
  const tags = new Set<string>();
  let level = [part];
  while (level.length > 0) {
    const next: string[] = [];
    for (const id of level) {
      const tag = tagOf.get(id);
      const record = parts.get(id);
      if (tag !== undefined) tags.add(tag);
      else if (record !== undefined) next.push(...partNeeds(record).filter((need) => !seen.has(need) && seen.add(need)));
    }
    level = next;
  }
  return [...tags].sort();
}

/** This function gives the accesses between tags of one flow. */
function pairsOf(access: TailnetAccess, stack: Stack, flow: TailnetFlow): Pair[] {
  const to = tailnetTagsOf(access, stack, flow.to);
  return tailnetTagsOf(access, stack, flow.from).flatMap((from) => to.map((target) => ({ from, to: target, proto: flow.proto ?? "tcp", port: flow.port })));
}

/** An answer: `true`, `false`, or `undefined` when the records do not tell it. */
type Answer = boolean | undefined;

/** This function tells if a selector of a policy has the devices of a tag. A device with a tag has no user, so a selector of users does not have it. */
function selects(selector: string, tag: string): Answer {
  if (selector === "*" || selector === tag || selector === "autogroup:tagged") return true;
  if (/^(tag|group):/.test(selector) || selector.includes("@") || /^autogroup:(member|admin|owner|it-admin|network-admin|billing-admin|auditor|self|internet|shared)$/.test(selector)) return false;
  // An address, a name of the block `hosts`, an ipset or a service can be a device of the tag.
  return undefined;
}

/** This function tells if a list of the field `ip` has a port. The forms are `*`, `443`, `80-90`, `tcp:443` and `tcp:*`. */
function hasPort(list: readonly string[], proto: TailnetProtocol, port: number): Answer {
  let answer: Answer = false;
  for (const item of list) {
    const match = /^(?:([a-z0-9-]+):)?(\*|\d+(?:-\d+)?)$/.exec(item);
    if (match === null) {
      answer = undefined;
      continue;
    }
    const [, itemProto, range = "*"] = match;
    if (itemProto !== undefined && itemProto !== proto) {
      // A protocol can be a number, and 6 is TCP.
      if (itemProto !== "tcp" && itemProto !== "udp") answer = undefined;
      continue;
    }
    const [low, high = low] = range === "*" ? [1, 65_535] : range.split("-").map(Number);
    if (low !== undefined && high !== undefined && port >= low && port <= high) return true;
  }
  return answer;
}

/** This function joins answers with `and`: one `false` is sure, and one `undefined` is not. */
const all = (...answers: readonly Answer[]): Answer => (answers.includes(false) ? false : answers.includes(undefined) ? undefined : true);

/** This function joins answers with `or`: one `true` is sure, and one `undefined` is not. */
const some = (answers: readonly Answer[]): Answer => (answers.includes(true) ? true : answers.includes(undefined) ? undefined : false);

/**
 * This function tells if a policy lets the devices of a tag connect to a port of the devices of a different tag.
 *
 * It gives `undefined` when the grants do not tell it. Such a grant has an address, a host name or a posture check.
 * A policy with rules in the older block `acls` gives `undefined` too. An answer that is not known is not a `false`.
 */
export function tailnetAllows(policy: TailnetPolicy, from: string, to: string, port: number, proto: TailnetProtocol = "tcp"): boolean | undefined {
  const answers = (policy.grants ?? []).map((grant): Answer => {
    const found = all(some(grant.src.map((item) => selects(item, from))), some(grant.dst.map((item) => selects(item, to))), hasPort(grant.ip ?? [], proto, port));
    return found === true && grant["srcPosture"] !== undefined ? undefined : found;
  });
  const older = policy["acls"];
  if (Array.isArray(older) && older.length > 0) answers.push(undefined);
  return some(answers);
}

/** This function gives the faults of the form of the access records. */
function recordFaults(access: TailnetAccess, stack: Stack): TailnetFault[] {
  const faults: TailnetFault[] = [];
  const add = (level: Fault["level"], code: TailnetCode, at: string, message: string): void => {
    faults.push({ level, code, at, message });
  };
  const parts = partsById(stack);
  const seen = new Set<string>();
  for (const { part, tag } of access.tags) {
    if (!parts.has(part)) add("error", "tailnet-part", part, `A tag names "${part}", and the stack has no such part.`);
    if (!TAG_FORM.test(tag)) add("error", "tailnet-tag", part, `The tag "${tag}" of the part "${part}" does not have the form "tag:name".`);
    if (seen.has(part)) add("error", "tailnet-twice", part, `The part "${part}" has two tags.`);
    seen.add(part);
  }
  const flows = [...access.flows, ...(access.refused ?? [])];
  for (const flow of flows) {
    const at = flowText(flow);
    if (!(Number.isInteger(flow.port) && flow.port >= 1 && flow.port <= 65_535)) add("error", "tailnet-port", at, `The port ${String(flow.port)} is not an integer from 1 to 65535.`);
    for (const id of new Set([flow.from, flow.to])) {
      if (!parts.has(id)) add("error", "tailnet-part", at, `The access names "${id}", and the stack has no such part.`);
      else if (tailnetTagsOf(access, stack, id).length === 0) add("error", "tailnet-tag", at, `The part "${id}" has no tag, and it needs no host with a tag.`);
    }
  }
  for (const from of new Set(access.flows.map((flow) => flow.from))) {
    if (!(access.refused ?? []).some((flow) => flow.from === from)) {
      add("warning", "tailnet-no-refused", from, `No record tells an access that the policy refuses to "${from}". A test with no refused access does not find a grant that is too wide.`);
    }
  }
  return faults;
}

/** This function adds the items to a list that the list does not have. */
function addNew<T>(list: readonly T[], items: readonly T[]): T[] {
  const seen = new Set(list.map((item) => JSON.stringify(item)));
  return [...list, ...items.filter((item) => !seen.has(JSON.stringify(item)))];
}

/** This function gives the values of a list by a key, in sorted order of the keys. */
function groupBy<T>(items: readonly T[], key: (item: T) => string): T[][] {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  return [...groups.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, group]) => group);
}

const sortedTexts = (items: readonly string[]): string[] => [...new Set(items)].sort();

/**
 * This function gives the policy of a tailnet. The policy is the base with the owners of the tags, one grant for each pair of tags, and the tests.
 *
 * A policy has one text for the full tailnet. Thus `base` is the current policy, with the rules that no record has.
 * The function changes no rule of the base. It gives no policy in these cases:
 *
 * - A record has a fault.
 * - The policy gives an access that the records refuse, for example from a wide grant of the base (`tailnet-open`).
 * - The policy does not give a flow (`tailnet-accept`), or its rules do not tell the answer (`tailnet-unknown`).
 */
export function tailnetPolicy(access: TailnetAccess, stack: Stack, base: TailnetPolicy = {}): TailnetResult {
  const faults = recordFaults(access, stack);
  if (faults.some((fault) => fault.level === "error")) return { ok: false, faults };

  const given = access.flows.flatMap((flow) => pairsOf(access, stack, flow));
  const refused = (access.refused ?? []).flatMap((flow) => pairsOf(access, stack, flow));
  const grants = groupBy(given, (pair) => `${pair.from} ${pair.to}`).map(([first, ...rest]) => ({
    src: [first!.from],
    dst: [first!.to],
    ip: sortedTexts([first!, ...rest].map((pair) => `${pair.proto}:${String(pair.port)}`)),
  }));
  const lines = (pairs: readonly Pair[], first: Pair): string[] =>
    sortedTexts(pairs.filter((pair) => pair.from === first.from && pair.proto === first.proto).map((pair) => `${pair.to}:${String(pair.port)}`));
  const tests = groupBy([...given, ...refused], (pair) => `${pair.from} ${pair.proto}`).map(([first]): TailnetTest => {
    const accept = lines(given, first!);
    const deny = lines(refused, first!);
    return { src: first!.from, proto: first!.proto, ...(accept.length > 0 ? { accept } : {}), ...(deny.length > 0 ? { deny } : {}) };
  });
  const owners = Object.fromEntries(sortedTexts(access.tags.map((item) => item.tag)).map((tag) => [tag, access.owners]));
  const policy: TailnetPolicy = { ...base, tagOwners: { ...owners, ...base.tagOwners }, grants: addNew(base.grants ?? [], grants), tests: addNew(base.tests ?? [], tests) };

  const examine = (flows: readonly TailnetFlow[], wanted: boolean): void => {
    for (const flow of flows) {
      const at = flowText(flow);
      for (const pair of pairsOf(access, stack, flow)) {
        const answer = tailnetAllows(policy, pair.from, pair.to, pair.port, pair.proto);
        const words = `from "${pair.from}" to "${pair.to}" on ${pair.proto}:${String(pair.port)}`;
        if (answer === undefined) faults.push({ level: "error", code: "tailnet-unknown", at, message: `The rules of the policy do not tell the access ${words}. A rule has an address, a name, a posture check or the older form of the block "acls".` });
        else if (answer && !wanted) faults.push({ level: "error", code: "tailnet-open", at, message: `The policy gives the access ${words}, and a record refuses it.` });
        else if (!answer && wanted) faults.push({ level: "error", code: "tailnet-accept", at, message: `The policy does not give the access ${words}.` });
      }
    }
  };
  examine(access.flows, true);
  examine(access.refused ?? [], false);
  return faults.some((fault) => fault.level === "error") ? { ok: false, faults } : { ok: true, policy, faults };
}

/**
 * This function gives the policy as a resource of an OpenTofu layer, for the provider `tailscale/tailscale`.
 *
 * - The resource imports the policy that the tailnet has, because each tailnet has one policy.
 * - It has `keep`, so no plan destroys the policy.
 *
 * @param part - The `id` of the part of the stack that is the account of the tailnet.
 * @param policy - The policy of `tailnetPolicy`.
 */
export function tailnetResource(part: string, policy: TailnetPolicy): Resource {
  return { part, type: "tailscale_acl", values: { acl: JSON.stringify(policy, null, 2) }, cost: 0, keep: true, import: "acl" };
}

/**
 * Sample access records for `SAMPLE_STACK` of the core. Each name is an example.
 * The alert program at home sends its telemetry to a program on the cloud server. It cannot open an SSH session there.
 */
export const SAMPLE_TAILNET: TailnetAccess = {
  owners: ["autogroup:admin"],
  tags: [
    { part: "home-host", tag: "tag:home" },
    { part: "cloud-host", tag: "tag:cloud" },
  ],
  flows: [{ from: "program-home", to: "program-cloud", port: 4318 }],
  refused: [
    { from: "program-home", to: "cloud-host", port: 22 },
    { from: "program-cloud", to: "home-host", port: 22 },
  ],
};
