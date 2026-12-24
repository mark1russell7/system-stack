import { neededParts, SAMPLE_STACK, type Part, type Stack } from "@mark1russell7/system-stack";
import { describe, expect, it } from "vitest";
import { benchLayer, benchStack } from "../bench/input.ts";
import { checkSetup } from "./check.ts";
import type { SetupLayer } from "./layer.ts";
import { profileOrder, profilesBefore, setupHosts } from "./order.ts";
import { SAMPLE_SETUP, SAMPLE_WINDOWS_SETUP, SAMPLE_WINDOWS_STACK } from "./sample.ts";
import { setupScript } from "./script.ts";
import { voteFaults, voteNeed, type ClusterVote } from "./vote.ts";
import { wingetConfiguration } from "./winget.ts";

// The gate on the cost of the needs. It counts how many times the package reads the needs of each part, and it has no clock.

/** A stack that counts the reads of the field `needs` of each part. */
function counted(stack: Stack): { readonly stack: Stack; readonly reads: ReadonlyMap<string, number> } {
  const reads = new Map(stack.parts.map((part) => [part.id, 0]));
  const parts = stack.parts.map(
    ({ needs, ...part }): Part => ({
      ...part,
      get needs() {
        reads.set(part.id, (reads.get(part.id) ?? 0) + 1);
        return needs;
      },
    }),
  );
  return { stack: { ...stack, parts }, reads };
}

/** Each part with a count of reads that is not `wanted`. */
const others = (reads: ReadonlyMap<string, number>, wanted: number): [string, number][] => [...reads].filter(([, count]) => count !== wanted);

/** This function starts the gate, the order and the two writers for each host. */
function useAll(layer: SetupLayer, stack: Stack): void {
  checkSetup(layer, stack);
  for (const host of setupHosts(layer)) {
    profileOrder(layer, stack, host);
    setupScript(layer, stack, host);
    wingetConfiguration(layer, stack, host);
  }
}

describe("the reads of the needs", () => {
  it.each<[string, SetupLayer, Stack]>([
    ["the sample", SAMPLE_SETUP, SAMPLE_STACK],
    ["the Windows sample", SAMPLE_WINDOWS_SETUP, SAMPLE_WINDOWS_STACK],
    ["a stack of 300 parts and 6 hosts", benchLayer(), benchStack()],
  ])("are 1 for each part of %s, for the gate, the order and the files of all the hosts", (_, layer, plain) => {
    const { stack, reads } = counted(plain);
    useAll(layer, stack);
    expect(others(reads, 1)).toEqual([]);
  });

  it("are 1 for each part with the check of a vote, and 1 more for the needs of the cluster that the check compares", () => {
    const vote: ClusterVote = { cluster: "cluster", nodes: ["host-0", "host-1"], host: "host-2", address: "192.0.2.9" };
    const plain = benchStack();
    const { stack, reads } = counted({ ...plain, parts: [...plain.parts, { id: "cluster", kind: "service", needs: [voteNeed(vote)] }] });
    useAll(benchLayer(), stack);
    expect(voteFaults(vote, stack)).toEqual([]);
    expect(others(reads, 1)).toEqual([["cluster", 2]]);
  });

  it("are more than 1 without the index, so the count can fail", () => {
    const { stack, reads } = counted(SAMPLE_STACK);
    for (const profile of SAMPLE_SETUP.profiles) neededParts(stack, profile.part);
    expect(others(reads, SAMPLE_SETUP.profiles.length)).toEqual([]);
    expect(SAMPLE_SETUP.profiles.length).toBeGreaterThan(1);
  });

  it("see the needs of a new stack object", () => {
    const [first, second] = [{ name: "first", part: "a", hosts: ["h"], steps: [] }, { name: "second", part: "b", hosts: ["h"], steps: [] }];
    const stack = (...needs: string[]): Stack => ({ ...SAMPLE_STACK, parts: [{ id: "a", kind: "service", needs }, { id: "b", kind: "service" }] });
    const old = stack();
    expect(profilesBefore([first, second], old)).toEqual([[], []]);
    expect(profilesBefore([first, second], { ...old, parts: stack("b").parts })).toEqual([[1], []]);
  });
});
