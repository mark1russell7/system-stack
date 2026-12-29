import { readFileSync } from "node:fs";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { countKernelLog, kernelFault } from "./log.ts";

// A host with bad memory. The programs, the CPU cores, the times of the first crash of each pair and the counts are from a
// record of a real fault. The record does not keep the raw lines, so the addresses and the process numbers are examples.
const CRASHES = readFileSync(new URL("../../test/fixtures/kernel-log-crashes.txt", import.meta.url), "utf8");

describe("countKernelLog", () => {
  it("counts the 4 crashes of a host with bad memory, and not the start messages of MCE and EDAC", () => {
    expect(countKernelLog(CRASHES)).toEqual({ lines: 9, segfaults: 4, machineChecks: 0, edac: 0 });
  });

  it("counts no line that journalctl adds", () => {
    expect(countKernelLog("-- No entries --\n")).toEqual({ lines: 0, segfaults: 0, machineChecks: 0, edac: 0 });
    expect(countKernelLog("-- Boot 0f3c --\nusb 1-1: new device\r\n\n")).toEqual({ lines: 1, segfaults: 0, machineChecks: 0, edac: 0 });
  });

  it("gives each count of any mix of lines", async () => {
    const samples = {
      segfaults: "perl[8]: segfault at 10 ip 00007f sp 00007f error 4 in perl[55d000+1b8000]",
      machineChecks: "mce: [Hardware Error]: Machine check events logged",
      edac: "EDAC MC0: 1 CE memory read error on CPU_SrcID#0_Ha#0_Chan#1_DIMM#0",
      none: "eth0: link up",
    } as const;
    const kinds = Object.keys(samples) as (keyof typeof samples)[];
    await fc.assert(
      fc.property(fc.array(fc.constantFrom(...kinds)), (mix) => {
        const of = (kind: keyof typeof samples): number => mix.filter((item) => item === kind).length;
        expect(countKernelLog(mix.map((kind) => samples[kind]).join("\n"))).toEqual({ lines: mix.length, segfaults: of("segfaults"), machineChecks: of("machineChecks"), edac: of("edac") });
      }),
    );
  });
});

describe("kernelFault", () => {
  it.each([
    ["mce: [Hardware Error]: CPU 3: Machine Check: 0 Bank 5: bea0000000000108", "machine-check"],
    ["[Hardware Error]: Corrected error, no action required.", "machine-check"],
    ["Kernel panic - not syncing: Fatal machine check", "machine-check"],
    ["EDAC MC1: 2 UE on mc#1csrow#0channel#1 (csrow:0 channel:1)", "edac"],
    ["EDAC sbridge MC0: HANDLING MCE MEMORY ERROR", "edac"],
    ["MCE: In-kernel MCE decoding enabled.", undefined],
    ["mce: CPU0: Thermal monitoring enabled", undefined],
    ["Machine check injector initialized", undefined],
    ["EDAC MC: Ver: 3.0.0", undefined],
    ["EDAC amd64: Node 0: DRAM ECC disabled.", undefined],
    ["EDAC MC0: Giving out device to module amd64_edac controller F17h", undefined],
  ])("gives the class of %s", (line, fault) => {
    expect(kernelFault(line)).toBe(fault);
  });
});
