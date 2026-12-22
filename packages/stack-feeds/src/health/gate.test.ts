import { checkStackLayers, joinStacks, SAMPLE_STACK } from "@mark1russell7/system-stack";
import { describe, expect, it } from "vitest";
import { healthAddOn } from "../add-on.ts";
import { parseHealth } from "../schema.ts";
import { admitHost, checkHealth, healthyHosts, hostFaults, HostRefusedError, type HealthOptions } from "./gate.ts";
import { HEALTH_SCHEMA, SAMPLE_HEALTH, SAMPLE_HEALTH_NOW, withHealthLayer, withHostHealth, type HealthLayer, type HostHealth, type KernelLogRead } from "./layer.ts";

const options: HealthOptions = { now: SAMPLE_HEALTH_NOW };
const LOG: KernelLogRead = { at: "2026-11-16T11:55:00Z", hours: 24, lines: 96, segfaults: 0, machineChecks: 0, edac: 0 };
const GOOD: HostHealth = { host: "cloud-host", memoryTest: { date: "2026-11-02", result: "pass" }, kernelLog: LOG };
const layerOf = (...hosts: HostHealth[]): HealthLayer => ({ schema: HEALTH_SCHEMA, hosts });
const codes = (record: HostHealth, more: Partial<HealthOptions> = {}): string[] => hostFaults(SAMPLE_STACK, layerOf(record), "cloud-host", { ...options, ...more }).map((fault) => fault.code);

describe("hostFaults", () => {
  it("passes a host with a memory test pass and a clean log", () => {
    expect(codes(GOOD)).toEqual([]);
  });

  it.each<[string, HostHealth]>([
    ["memory-none", { host: "cloud-host", kernelLog: LOG }],
    ["memory-fail", { ...GOOD, memoryTest: { date: "2026-11-02", result: "fail" } }],
    ["memory-date", { ...GOOD, memoryTest: { date: "2026-02-30", result: "pass" } }],
    ["memory-date", { ...GOOD, memoryTest: { date: "2026-11-18", result: "pass" } }],
    ["log-none", { host: "cloud-host", memoryTest: { date: "2026-11-02", result: "pass" } }],
    ["log-time", { ...GOOD, kernelLog: { ...LOG, at: "yesterday" } }],
    ["log-time", { ...GOOD, kernelLog: { ...LOG, at: "2026-11-16T12:06:00Z" } }],
    ["log-counts", { ...GOOD, kernelLog: { ...LOG, segfaults: Number.NaN } }],
    ["log-old", { ...GOOD, kernelLog: { ...LOG, at: "2026-11-16T10:59:00Z" } }],
    ["log-window", { ...GOOD, kernelLog: { ...LOG, hours: 23 } }],
    ["log-window", { ...GOOD, kernelLog: { ...LOG, hours: Number.NaN } }],
    ["log-segfault", { ...GOOD, kernelLog: { ...LOG, segfaults: 1 } }],
    ["log-machine-check", { ...GOOD, kernelLog: { ...LOG, machineChecks: 1 } }],
    ["log-edac", { ...GOOD, kernelLog: { ...LOG, edac: 1 } }],
  ])("refuses a host with the fault %s", (code, record) => {
    expect(codes(record)).toEqual([code]);
  });

  it("refuses a host with no record, with two records, or with no part", () => {
    const find = (layer: HealthLayer | undefined, host: string): string[] => hostFaults(SAMPLE_STACK, layer, host, options).map((fault) => fault.code);
    expect(find(undefined, "cloud-host")).toEqual(["health-none"]);
    expect(find(layerOf(GOOD, GOOD), "cloud-host")).toEqual(["health-twice"]);
    expect(find(layerOf({ ...GOOD, host: "phone" }), "phone")).toEqual(["health-host"]);
    expect(find(layerOf({ ...GOOD, host: "gone" }), "gone")).toEqual(["health-host"]);
  });

  it("uses the limits of the caller", () => {
    expect(codes(GOOD, { memoryDays: 13 })).toEqual(["memory-old"]);
    expect(codes(GOOD, { memoryDays: 14 })).toEqual([]);
    expect(codes(GOOD, { logMinutes: 4 })).toEqual(["log-old"]);
    expect(() => codes(GOOD, { logMinutes: -1 })).toThrow(RangeError);
    expect(() => codes(GOOD, { now: "now" })).toThrow(RangeError);
  });
});

describe("the queries and the gate", () => {
  it("gives only the hosts that pass", () => {
    expect(healthyHosts(SAMPLE_STACK, SAMPLE_HEALTH, options)).toEqual(["cloud-host"]);
    expect(healthyHosts(SAMPLE_STACK, undefined, options)).toEqual([]);
  });

  it("refuses a copy to the host that crashes programs, with the reason", () => {
    expect(() => admitHost(SAMPLE_STACK, SAMPLE_HEALTH, "cloud-host", "copy", options)).not.toThrow();
    const refuse = (): void => admitHost(SAMPLE_STACK, SAMPLE_HEALTH, "home-host", "copy", options);
    expect(refuse).toThrow(HostRefusedError);
    expect(refuse).toThrow('The host "home-host" gets no copy. The host "home-host" has 4 segmentation fault lines in 24 hours of its kernel log.');
  });

  it("keeps the memory test when a probe gives a new read", () => {
    const layer = withHostHealth(SAMPLE_HEALTH, { host: "home-host", kernelLog: LOG });
    expect(layer.hosts[0]).toEqual({ ...SAMPLE_HEALTH.hosts[0], kernelLog: LOG });
    expect(healthyHosts(SAMPLE_STACK, layer, options)).toEqual(["home-host", "cloud-host"]);
    expect(withHostHealth(undefined, GOOD)).toEqual(layerOf(GOOD));
  });
});

describe("healthAddOn", () => {
  it("gives a warning for a refused host, and an error for a wrong record", () => {
    const findings = checkStackLayers(withHealthLayer(SAMPLE_STACK, SAMPLE_HEALTH), [healthAddOn(options)]);
    expect(findings.map(({ layer, level, code, at }) => [layer, level, code, at])).toEqual([["health/1", "warning", "log-segfault", "home-host"]]);
    expect(checkHealth(layerOf({ ...GOOD, host: "gone" }, GOOD, GOOD), SAMPLE_STACK, options).map(({ level, code }) => [level, code])).toEqual([
      ["error", "health-host"],
      ["error", "health-twice"],
    ]);
  });

  it("reads the form of a layer", () => {
    expect(parseHealth(SAMPLE_HEALTH)).toEqual({ ok: true, layer: SAMPLE_HEALTH });
    expect(parseHealth(layerOf({ ...GOOD, kernelLog: { ...LOG, edac: -1 } }))).toMatchObject({ ok: false });
    expect(parseHealth({ ...SAMPLE_HEALTH, more: 1 })).toMatchObject({ ok: false });
  });

  it("joins the records of two owners, and refuses one host in two fragments", () => {
    const [home, cloud] = SAMPLE_HEALTH.hosts as readonly [HostHealth, HostHealth];
    const join = (second: HostHealth) =>
      joinStacks(
        [
          { name: "a", stack: withHealthLayer(SAMPLE_STACK, layerOf(home)) },
          { name: "b", stack: withHealthLayer({ schema: "stack/1", parts: [] }, layerOf(second)) },
        ],
        [healthAddOn(options)],
      );
    expect(join(cloud)).toMatchObject({ ok: true, stack: { layers: { "health/1": SAMPLE_HEALTH } } });
    expect(join(home)).toMatchObject({ ok: false });
  });
});
