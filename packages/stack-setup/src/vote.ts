import { needsIndex, partsById, type AnyOf, type Fault, type Stack } from "@mark1russell7/system-stack";
import type { Profile } from "./layer.ts";

// The vote of a host outside a Proxmox VE cluster. A cluster operates only when more than half of its votes are there.
// With two nodes, the stop of one node stops the cluster. A small host outside gives the third vote.

/** The vote of one host outside a cluster of Proxmox VE. The host is the "QDevice" of the cluster. */
export interface ClusterVote {
  /** The `id` of the part of the cluster. */
  readonly cluster: string;
  /** The `id` of the part of each node. The count is even. */
  readonly nodes: readonly string[];
  /** The `id` of the part of the host that gives the vote. It is not a node, and it needs no node. */
  readonly host: string;
  /** The IP address or the name of the vote host from the nodes, for example its address in a Tailscale network. */
  readonly address: string;
}

/** The TCP port of the vote host. Each node must reach it. The setup of the vote also needs SSH. */
export const VOTE_PORT = 5403;

/** These are the codes of the faults of a cluster vote. */
export const VOTE_CODES: readonly ["vote-part", "vote-twice", "vote-count", "vote-inside", "vote-need", "vote-address"] = ["vote-part", "vote-twice", "vote-count", "vote-inside", "vote-need", "vote-address"];

/** A code of a fault of a cluster vote. */
export type VoteCode = (typeof VOTE_CODES)[number];

/** A fault of a cluster vote. Its field `at` is the `id` of a part. */
export interface VoteFault extends Fault {
  readonly code: VoteCode;
}

/** The form of an address: an IPv4 address, an IPv6 address or a DNS name. It does not start with `-`, so it is no option. */
const ADDRESS_FORM = /^[0-9A-Za-z:][0-9A-Za-z.:-]*$/;

/**
 * This function gives the need of a cluster with a vote host: more than half of the votes.
 * Put it in the `needs` of the part of the cluster. Then the risk queries count the vote.
 */
export function voteNeed(vote: Pick<ClusterVote, "nodes" | "host">): AnyOf {
  const any = [...vote.nodes, vote.host];
  return { any, count: Math.floor(any.length / 2) + 1 };
}

/**
 * This function gives the faults of a cluster vote for a stack. An empty list tells that the vote is good.
 *
 * - `vote-part`: the cluster, a node or the vote host is not a part of the stack.
 * - `vote-twice`: the record names a node two times.
 * - `vote-count`: the count of the nodes is odd or 0. Proxmox VE advises against a vote host for such a cluster.
 * - `vote-inside`: the vote host is a node, or it needs a node or the cluster. Then its vote stops with them.
 * - `vote-need`: the part of the cluster does not have the need of `voteNeed`. Then the risk queries do not count the vote.
 * - `vote-address`: the address does not have the form of an IP address or a name.
 *
 * The function does not find a shared cause, for example one power feed. A goal of the risk layer finds it.
 */
export function voteFaults(vote: ClusterVote, stack: Stack): VoteFault[] {
  const faults: VoteFault[] = [];
  const error = (code: VoteCode, at: string, message: string): void => void faults.push({ level: "error", code, at, message });
  const parts = partsById(stack);
  for (const id of new Set([vote.cluster, ...vote.nodes, vote.host])) if (!parts.has(id)) error("vote-part", id, `The stack has no part "${id}".`);
  for (const id of new Set(vote.nodes.filter((node, at) => vote.nodes.indexOf(node) !== at))) error("vote-twice", id, `The vote names the node "${id}" two times.`);
  if (vote.nodes.length === 0 || vote.nodes.length % 2 === 1) error("vote-count", vote.cluster, `The cluster has ${String(vote.nodes.length)} nodes. A vote host is for an even count of nodes.`);
  const inside = [...new Set([vote.cluster, ...vote.nodes])];
  const needed = needsIndex(stack).neededParts(vote.host);
  for (const id of inside) if (id === vote.host || needed.has(id)) error("vote-inside", vote.host, `The vote host "${vote.host}" stops with "${id}", so its vote does not help.`);
  const want = voteNeed(vote);
  const same = (need: AnyOf): boolean => need.count === want.count && need.any.length === want.any.length && want.any.every((id) => need.any.includes(id));
  const cluster = parts.get(vote.cluster);
  if (cluster !== undefined && !(cluster.needs ?? []).some((need) => typeof need !== "string" && "any" in need && same(need))) {
    error("vote-need", vote.cluster, `The part "${vote.cluster}" does not need ${String(want.count)} of [${want.any.map((id) => `"${id}"`).join(", ")}].`);
  }
  if (!ADDRESS_FORM.test(vote.address)) error("vote-address", vote.host, `The address "${vote.address}" is not an IP address or a name.`);
  return faults;
}

/**
 * This function gives the setup profiles of a cluster vote, for a layer with the hosts of the vote.
 *
 * - `vote-host` installs `corosync-qnetd` on the vote host and starts its service.
 * - `vote-nodes` installs `corosync-qdevice` on each node.
 * - `vote-join` adds the vote to the cluster from the last node. Its check reads the config of the cluster.
 *
 * Start the script of the vote host first, and the script of the last node last. Each node must be in operation.
 * The join goes to `root` of the vote host over SSH. The profiles add no SSH key, because a `user` step replaces the full key list.
 * Give the function only a vote with no fault.
 */
export function voteProfiles(vote: ClusterVote): Profile[] {
  return [
    {
      name: "vote-host",
      part: vote.host,
      hosts: [vote.host],
      steps: [
        { kind: "package", id: "packages", manager: "apt", names: ["corosync-qnetd"] },
        { kind: "command", id: "service", run: ["systemctl", "enable", "--now", "corosync-qnetd"], check: ["systemctl", "is-active", "--quiet", "corosync-qnetd"] },
      ],
    },
    { name: "vote-nodes", part: vote.cluster, hosts: [...vote.nodes], steps: [{ kind: "package", id: "packages", manager: "apt", names: ["corosync-qdevice"] }] },
    {
      name: "vote-join",
      part: vote.cluster,
      hosts: vote.nodes.slice(-1),
      steps: [{ kind: "command", id: "join", run: ["pvecm", "qdevice", "setup", vote.address], check: ["grep", "-qwF", `host: ${vote.address}`, "/etc/pve/corosync.conf"] }],
    },
  ];
}
