import { readFileSync } from "node:fs";
import { captureTelemetry } from "@mark1russell7/rigor-testkit/otel";
import { SAMPLE_STACK } from "@mark1russell7/system-stack";
import { context, SpanStatusCode } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { createRegistry, invokePath, outputValue } from "@procedures/client";
import { fakeShell, type FakeShellResult } from "@procedures/shell/testing";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createHostHealthModule, HEALTH_DURATION, HEALTH_SCOPE } from "./health-procedures.ts";
import { SAMPLE_HEALTH, SAMPLE_HEALTH_NOW, withHealthLayer, type HostHealth } from "./health.ts";

const CRASHES = readFileSync(new URL("../test/fixtures/kernel-log-crashes.txt", import.meta.url), "utf8");
const STACK = withHealthLayer(SAMPLE_STACK, SAMPLE_HEALTH);

const capture = captureTelemetry();
let unregister: () => void = () => undefined;

beforeAll(() => {
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  unregister = capture.register();
});
afterEach(async () => {
  await capture.reset();
});
afterAll(async () => {
  unregister();
  await capture.shutdown();
  context.disable();
});

/** A registry with the fake shell. No program starts. */
function program(result: FakeShellResult = {}) {
  const shell = fakeShell(result);
  const registry = createRegistry(shell.module, createHostHealthModule({ now: () => new Date(SAMPLE_HEALTH_NOW) }));
  const call = async (name: "probe" | "admit" | "healthy", input: unknown): Promise<unknown> => outputValue(await invokePath(["stack", "host", name], input, { registry }));
  return { shell, call };
}

const ownSpans = async () => (await capture.spans()).filter((span) => span.instrumentationScope.name === HEALTH_SCOPE);

describe("stack.host.probe", () => {
  it("gives the counts as a health record, with one span and one duration point for each run", async () => {
    const { shell, call } = program({ stdout: CRASHES });
    expect(await call("probe", { host: "home-host" })).toEqual({
      host: "home-host",
      kernelLog: { at: "2026-11-16T12:00:00.000Z", hours: 24, lines: 9, segfaults: 4, machineChecks: 0, edac: 0 },
    });
    expect(shell.calls).toHaveLength(1);
    expect(shell.calls[0]).toMatchObject({ command: "journalctl", args: ["_TRANSPORT=kernel", "--since=-24h", "--no-pager"], timeout: 60_000 });

    await call("probe", { host: "home-host" });
    const spans = await ownSpans();
    expect(spans.map((span) => span.name)).toEqual(["stack.host.probe", "stack.host.probe"]);
    expect(spans[0]?.attributes).toMatchObject({ "rpc.method": "stack.host.probe", "stack.host.outcome": "ok", "stack.host.id": "home-host", "stack.host.log.segfaults": 4 });
    const command = (await capture.spans()).find((span) => span.name === "journalctl kernel-log");
    expect(command?.parentSpanContext?.spanId).toBe(spans[0]?.spanContext().spanId);

    const { resourceMetrics } = await capture.metricReader.collect();
    const points = resourceMetrics.scopeMetrics.flatMap((scope) => scope.metrics.filter((metric) => metric.descriptor.name === HEALTH_DURATION).flatMap((metric) => [...metric.dataPoints]));
    expect(points.map((point) => [point.attributes, (point.value as { count: number }).count])).toEqual([[{ "rpc.method": "stack.host.probe", "stack.host.outcome": "ok" }, 2]]);
  });

  it("reads a different host through ssh, and refuses a destination that is an option", async () => {
    const { shell, call } = program({ stdout: "-- No entries --\n" });
    await call("probe", { host: "cloud-host", ssh: "reader@host-a" });
    expect(shell.calls[0]).toMatchObject({ command: "ssh", args: ["-o", "BatchMode=yes", "-o", "LogLevel=ERROR", "--", "reader@host-a", "journalctl", "_TRANSPORT=kernel", "--since=-24h", "--no-pager"] });
    for (const ssh of ["-oProxyCommand=x", "host a", "host;x", ""]) await expect(call("probe", { host: "cloud-host", ssh })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(shell.calls).toHaveLength(1);
  });

  it.each<[string, FakeShellResult]>([
    ["the exit code is not 0", { exitCode: 255, stderr: "ssh: connect to host host-a port 22: Connection timed out" }],
    ["the user cannot read the log of the system", { stdout: "-- No entries --\n", stderr: "Hint: You are currently not seeing messages from other users and the system.\n" }],
    ["the computer has no log", { stderr: "No journal files were found.\n" }],
    ["the shell cut the output", { stdout: "eth0: link up\n[output truncated at 67108864 bytes]" }],
    ["the command stops with no text", { exitCode: 1, stdout: "eth0: link up\n" }],
  ])("gives no record when %s", async (_name, result) => {
    await expect(program(result).call("probe", { host: "home-host" })).rejects.toMatchObject({ code: "HOST_PROBE_FAILED" });
    const [span] = await ownSpans();
    expect(span?.status.code).toBe(SpanStatusCode.ERROR);
    expect(span?.attributes).toMatchObject({ "stack.host.outcome": "error", "error.type": "HOST_PROBE_FAILED" });
  });
});

describe("stack.host.admit", () => {
  it.each(["copy", "work"] as const)("refuses %s on a host with crashes, with an error record in the trace of the call", async (use) => {
    await expect(program().call("admit", { stack: STACK, host: "home-host", use })).rejects.toMatchObject({
      code: "HOST_REFUSED",
      use,
      faults: [{ code: "log-segfault", at: "home-host" }],
    });
    const [span] = await ownSpans();
    expect(span?.status.code).toBe(SpanStatusCode.ERROR);
    expect(span?.attributes).toMatchObject({ "stack.host.outcome": "refused", "error.type": "HOST_REFUSED", "stack.host.fault.codes": ["log-segfault"] });
    const records = await capture.logRecords();
    expect(records).toHaveLength(1);
    expect(records[0]?.severityText).toBe("ERROR");
    // The span, the point and the log record give one type for one failure, with each version of otel-ts.
    expect(records[0]?.attributes["error.type"]).toBe("HOST_REFUSED");
    expect(records[0]?.attributes["exception.message"]).toContain("4 segmentation fault lines");
    expect(records[0]?.spanContext?.spanId).toBe(span?.spanContext().spanId);
  });

  it("admits a host that passes, and gives its record", async () => {
    expect(await program().call("admit", { stack: STACK, host: "cloud-host", use: "copy" })).toEqual({ host: "cloud-host", use: "copy", record: SAMPLE_HEALTH.hosts[1] });
    expect(await capture.logRecords()).toEqual([]);
  });

  it("uses a new read in place of the read of the layer", async () => {
    const { call } = program({ stdout: CRASHES });
    const { kernelLog } = (await call("probe", { host: "cloud-host" })) as HostHealth;
    await expect(call("admit", { stack: STACK, host: "cloud-host", use: "work", kernelLog })).rejects.toMatchObject({ code: "HOST_REFUSED" });
  });

  it("refuses a stack with no health layer, and a layer with a wrong form", async () => {
    await expect(program().call("admit", { stack: SAMPLE_STACK, host: "cloud-host", use: "copy" })).rejects.toMatchObject({ faults: [{ code: "health-none" }] });
    const wrong = { ...SAMPLE_STACK, layers: { "health/1": { schema: "health/1", hosts: [{ host: "cloud-host", ok: true }] } } };
    await expect(program().call("admit", { stack: wrong, host: "cloud-host", use: "copy" })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });
});

describe("stack.host.healthy", () => {
  it("gives the hosts that pass", async () => {
    expect(await program().call("healthy", { stack: STACK })).toEqual({ hosts: ["cloud-host"] });
  });
});

describe("the peer range of otel-ts", () => {
  it("accepts each version from 0.16.9 to 0.21", () => {
    const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { peerDependencies: Record<string, string> };
    // An update of the versions can narrow the range to one minor version. Then a program with another one gets an unmet peer.
    expect(manifest.peerDependencies["@mark1russell7/otel-ts"]).toBe(">=0.16.9 <0.22.0");
  });
});
