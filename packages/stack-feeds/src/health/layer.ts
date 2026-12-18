import type { LayerParse, LayerPiece, Stack } from "@mark1russell7/system-stack";
import { joinRecords } from "@mark1russell7/system-stack";

// The records of the health of each host. They are one layer of a stack, with the key `health/1` in `Stack.layers`.
// The gate reads them before a host gets a copy of data or a program of work.

/** The name of the format of a health layer. It is the key of the layer in `Stack.layers`. */
export const HEALTH_SCHEMA = "health/1";

/** The last memory test of a host. A person or a program records it after the test. */
export interface MemoryTest {
  /** The date of the end of the test, as `YYYY-MM-DD`. */
  readonly date: string;
  readonly result: "pass" | "fail";
  /** The name of the test program, for example `memtest86+`. */
  readonly tool?: string | undefined;
}

/** A read of the kernel log of a host: the counts of the lines that tell about a hardware fault. */
export interface KernelLogRead {
  /** The time of the read, as an ISO time with its offset. */
  readonly at: string;
  /** The length of the window before `at`, in hours. */
  readonly hours: number;
  /** The count of all the lines of the window. */
  readonly lines: number;
  /** The count of the lines of a segmentation fault. */
  readonly segfaults: number;
  /** The count of the lines of a machine check or of a hardware error. */
  readonly machineChecks: number;
  /** The count of the lines of a memory error of the EDAC drivers. */
  readonly edac: number;
}

/** The health record of one host. A field with no value is no proof, so the gate refuses the host. */
export interface HostHealth {
  /** The `id` of the part of the host. */
  readonly host: string;
  readonly memoryTest?: MemoryTest | undefined;
  readonly kernelLog?: KernelLogRead | undefined;
}

/** A health layer: one record for each host. */
export interface HealthLayer {
  readonly schema: typeof HEALTH_SCHEMA;
  readonly hosts: readonly HostHealth[];
}

/**
 * This function puts a new record of a host into a health layer, for example the result of a probe.
 * A field that the new record does not have stays as it was. Thus a probe keeps the memory test.
 * The function is pure, and it changes no layer.
 */
export function withHostHealth(layer: HealthLayer | undefined, record: HostHealth): HealthLayer {
  const hosts = layer?.hosts ?? [];
  const merge = (old: HostHealth): HostHealth => {
    const memoryTest = record.memoryTest ?? old.memoryTest;
    const kernelLog = record.kernelLog ?? old.kernelLog;
    return { host: old.host, ...(memoryTest === undefined ? {} : { memoryTest }), ...(kernelLog === undefined ? {} : { kernelLog }) };
  };
  const known = hosts.some((host) => host.host === record.host);
  return { schema: HEALTH_SCHEMA, hosts: known ? hosts.map((host) => (host.host === record.host ? merge(host) : host)) : [...hosts, record] };
}

/**
 * This function joins the health layers of the fragments of a stack into one layer.
 * A host with a record in two or more fragments is a fault, also when the records are equal.
 */
export function joinHealth(pieces: readonly LayerPiece<HealthLayer>[]): LayerParse<HealthLayer> {
  const hosts = joinRecords(
    pieces,
    (layer) => layer.hosts,
    (host) => host.host,
    "health record of the host",
  );
  return hosts.errors.length > 0 ? { ok: false, errors: hosts.errors } : { ok: true, layer: { schema: HEALTH_SCHEMA, hosts: hosts.items } };
}

/** The date and time of the check of the sample. */
export const SAMPLE_HEALTH_NOW = "2026-11-16T12:00:00Z";

/** A sample health layer for `SAMPLE_STACK` of the core. The host at home fails the gate, because programs crash on it. */
export const SAMPLE_HEALTH: HealthLayer = {
  schema: HEALTH_SCHEMA,
  hosts: [
    {
      host: "home-host",
      memoryTest: { date: "2026-11-01", result: "pass", tool: "memtest86+" },
      kernelLog: { at: "2026-11-16T11:50:00Z", hours: 24, lines: 812, segfaults: 4, machineChecks: 0, edac: 0 },
    },
    {
      host: "cloud-host",
      memoryTest: { date: "2026-11-02", result: "pass", tool: "memtest86+" },
      kernelLog: { at: "2026-11-16T11:55:00Z", hours: 24, lines: 96, segfaults: 0, machineChecks: 0, edac: 0 },
    },
  ],
};

/** This function gives a stack with a health layer in place of the health layer that it had. */
export function withHealthLayer(stack: Stack, layer: HealthLayer): Stack {
  return { ...stack, layers: { ...stack.layers, [HEALTH_SCHEMA]: layer } };
}
