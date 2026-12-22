import { STACK_SCHEMA, stopSets, type Need, type Stack } from "@mark1russell7/system-stack";
import { describe, expect, it } from "vitest";
import { checkSetup } from "./check.ts";
import { SETUP_SCHEMA, type SetupLayer } from "./layer.ts";
import { profileOrder, setupHosts } from "./order.ts";
import { setupScript } from "./script.ts";
import { voteFaults, voteNeed, voteProfiles, type ClusterVote } from "./vote.ts";

const VOTE: ClusterVote = { cluster: "cluster", nodes: ["node-a", "node-b"], host: "vote", address: "192.0.2.9" };
const stackOf = (needs: readonly Need[], voteNeeds: readonly Need[] = []): Stack => ({
  schema: STACK_SCHEMA,
  parts: [
    { id: "node-a", kind: "host" },
    { id: "node-b", kind: "host" },
    { id: "vote", kind: "host", needs: voteNeeds },
    { id: "cluster", kind: "service", needs },
  ],
});
const STACK = stackOf([voteNeed(VOTE)]);
const LAYER: SetupLayer = { schema: SETUP_SCHEMA, profiles: voteProfiles(VOTE) };
const codes = (vote: ClusterVote, stack: Stack = STACK): string[] => voteFaults(vote, stack).map((fault) => fault.code);

const scriptOf = (host: string): string => {
  const result = setupScript(LAYER, STACK, host);
  if (!result.ok) throw new Error(JSON.stringify(result.faults));
  return result.script;
};

describe("voteNeed", () => {
  it("needs more than half of the votes", () => {
    expect(voteNeed(VOTE)).toEqual({ any: ["node-a", "node-b", "vote"], count: 2 });
    expect(voteNeed({ nodes: ["a", "b", "c", "d"], host: "v" }).count).toBe(3);
  });

  it("lets a cluster of two nodes survive the stop of one part, and not of two", () => {
    expect(stopSets(STACK, "cluster", { size: 1, among: ["node-a", "node-b", "vote"] })).toEqual({ kind: "exact", sets: [] });
    expect(stopSets(STACK, "cluster", { size: 2, among: ["node-a", "node-b", "vote"] })).toMatchObject({ kind: "exact", sets: [["node-a", "node-b"], ["node-a", "vote"], ["node-b", "vote"]] });
  });

  it("shows that a cluster with no vote stops with one node", () => {
    const two = stackOf([{ any: ["node-a", "node-b"], count: 2 }]);
    expect(stopSets(two, "cluster", { size: 1, among: ["node-a", "node-b"] })).toMatchObject({ sets: [["node-a"], ["node-b"]] });
  });
});

describe("voteFaults", () => {
  it("passes for a good vote", () => {
    expect(voteFaults(VOTE, STACK)).toEqual([]);
    expect(codes({ ...VOTE, address: "vote.example.ts.net" })).toEqual([]);
    expect(codes({ ...VOTE, address: "2001:db8::9" })).toEqual([]);
  });

  it("gives a fault for a part that is not in the stack", () => {
    expect(codes(VOTE, { schema: STACK_SCHEMA, parts: STACK.parts.filter((part) => part.id !== "node-a") })).toEqual(["vote-part"]);
  });

  it("gives a fault for an odd count of nodes and for a node that is there two times", () => {
    const odd = { ...VOTE, nodes: ["node-a"] };
    expect(codes(odd, stackOf([voteNeed(odd)]))).toEqual(["vote-count"]);
    const twice = { ...VOTE, nodes: ["node-a", "node-a"] };
    expect(codes(twice, stackOf([voteNeed(twice)]))).toEqual(["vote-twice"]);
  });

  it("gives a fault for a vote host that stops with a node", () => {
    expect(codes(VOTE, stackOf([voteNeed(VOTE)], ["node-a"]))).toEqual(["vote-inside"]);
    const node = { ...VOTE, host: "node-a" };
    expect(codes(node, stackOf([voteNeed(node)]))).toEqual(["vote-inside"]);
  });

  it("gives a fault for a cluster whose need does not count the vote", () => {
    expect(codes(VOTE, stackOf([{ any: ["node-a", "node-b"], count: 2 }]))).toEqual(["vote-need"]);
    expect(codes(VOTE, stackOf([{ any: ["node-a", "node-b", "vote"], count: 1 }]))).toEqual(["vote-need"]);
    expect(codes(VOTE, stackOf([]))).toEqual(["vote-need"]);
  });

  it("gives a fault for an address that the command reads as an option or as two words", () => {
    for (const address of ["", "--force", "192.0.2.9 --force", "a\nb"]) expect(codes({ ...VOTE, address }), address).toEqual(["vote-address"]);
  });
});

describe("voteProfiles", () => {
  it("passes the gate of the setup, with no fault", () => {
    expect(checkSetup(LAYER, STACK)).toEqual([]);
  });

  it("sets up the vote host first and joins from the last node", () => {
    expect(setupHosts(LAYER)).toEqual(["vote", "node-a", "node-b"]);
    expect(profileOrder(LAYER, STACK, "node-a").profiles.map((profile) => profile.name)).toEqual(["vote-nodes"]);
    expect(profileOrder(LAYER, STACK, "node-b").profiles.map((profile) => profile.name)).toEqual(["vote-nodes", "vote-join"]);
  });

  it("adds the vote only when the config of the cluster does not name the vote host", () => {
    expect(scriptOf("node-b")).toContain("pvecm");
    expect(scriptOf("node-b")).toContain("host: 192.0.2.9");
    expect(scriptOf("node-a")).not.toContain("pvecm");
    expect(scriptOf("vote")).toContain("corosync-qnetd");
  });

  it("changes no user of a host, because a user step replaces the SSH keys of the user", () => {
    expect(voteProfiles(VOTE).flatMap((profile) => profile.steps).map((step) => step.kind)).toEqual(["package", "command", "package", "command"]);
  });
});
