import { readLayer } from "@mark1russell7/system-stack";
import { createProcedure, defineModule, PURE_EFFECTS, type AnyProcedure, type ProcedureContext, type ProcedureModule } from "@procedures/client";
import { defineCliTool } from "@procedures/shell/cli";
import shellModule from "@procedures/shell/module";
import { healthAddOn } from "./add-on.ts";
import { admitHost, healthyHosts, LOG_WINDOW_HOURS, type HealthOptions } from "./health/gate.ts";
import { withHostHealth, type HealthLayer, type HostHealth } from "./health/layer.ts";
import { countKernelLog } from "./health/log.ts";
import { HEALTH_ATTRIBUTES, observedHealth } from "./health/telemetry.ts";
import {
  hostAdmitInputSchema,
  hostAdmitOutputSchema,
  hostHealthSchema,
  hostHealthyInputSchema,
  hostHealthyOutputSchema,
  hostProbeInputSchema,
  type HostAdmitInput,
  type HostAdmitOutput,
  type HostHealthyInput,
  type HostHealthyOutput,
  type HostLimitsInput,
  type HostProbeInput,
} from "./schema.ts";

// The entry `/health-procedures`: the probe and the gate of the health of a host as procedures. An import registers nothing.
// The peer packages of this entry are optional, so a page that reads only the records does not install them.

export { HEALTH_ATTRIBUTES, HEALTH_DURATION, HEALTH_SCOPE } from "./health/telemetry.ts";

/**
 * The arguments of `journalctl` for the kernel log of the last 24 hours.
 *
 * The match `_TRANSPORT=kernel` reads each boot. The option `-k` reads only the current boot, so a start of the host again
 * hides its crashes. The default output format stays, because other formats do not tell that the user cannot read the log.
 */
const JOURNAL_ARGS: readonly string[] = ["_TRANSPORT=kernel", `--since=-${String(LOG_WINDOW_HOURS)}h`, "--no-pager"];

/** The error of a probe that has no result. The probe gives no record then, so a host with no read does not pass the gate. */
export class HostProbeError extends Error {
  override readonly name: string = "HostProbeError";
  readonly code: "HOST_PROBE_FAILED" = "HOST_PROBE_FAILED";
}

/** The settings of the program for the procedures. */
export interface HostHealthOptions {
  /** The clock. The default is the clock of the computer. */
  readonly now?: (() => Date) | undefined;
}

const journal = defineCliTool({ name: "journalctl", operation: () => "kernel-log" });
const ssh = defineCliTool({ name: "ssh", operation: () => "kernel-log" });

/** This function reads the kernel log of a host. A read that is not complete is an error. */
async function readKernelLog(input: HostProbeInput, ctx: ProcedureContext): Promise<string> {
  const options = { timeout: input.timeout ?? 60_000 };
  // SSH gives the words to a shell of the host. Each word is a constant of this file, so no value of the caller gets there.
  const result =
    input.ssh === undefined
      ? await journal.call(JOURNAL_ARGS, options, ctx)
      : await ssh.call(["-o", "BatchMode=yes", "-o", "LogLevel=ERROR", "--", input.ssh, "journalctl", ...JOURNAL_ARGS], options, ctx);
  const told = result.stderr.trim();
  if (!result.success) throw new HostProbeError(`The probe of the host "${input.host}" failed with the exit code ${String(result.exitCode)}: ${told}`);
  // journalctl exits with 0 when the user cannot read the log of the system. It tells this only on its standard error.
  if (told !== "") throw new HostProbeError(`The probe of the host "${input.host}" has no complete log: ${told}`);
  if (/\n\[output truncated at \d+ bytes\]$/.test(result.stdout)) throw new HostProbeError(`The kernel log of the host "${input.host}" is too long for one read.`);
  return result.stdout;
}

/** This function gives the health layer of a stack. A stack with no layer has no record. */
function layerOf(stack: HostAdmitInput["stack"], options: HealthOptions): HealthLayer | undefined {
  const read = readLayer(stack, healthAddOn(options));
  if (read === undefined) return undefined;
  if (!read.ok) throw Object.assign(new Error(read.errors.join(" ")), { code: "VALIDATION_ERROR" });
  return read.layer;
}

/**
 * This function gives the procedures of the health of a host.
 *
 * - `stack.host.probe` reads the kernel log of the last 24 hours of a host, and gives its counts as a health record.
 * - `stack.host.admit` is the gate before a copy or a start of work. It fails with `HOST_REFUSED` for a host that does not pass.
 * - `stack.host.healthy` gives the hosts that pass the gate.
 */
export function createHostHealthProcedures(settings: HostHealthOptions = {}): AnyProcedure[] {
  const clock = settings.now ?? (() => new Date());
  const gateOptions = (input: HostLimitsInput): HealthOptions => ({ now: clock().toISOString(), logMinutes: input.logMinutes, memoryDays: input.memoryDays });

  const probe = createProcedure()
    .path(["stack", "host", "probe"])
    .input(hostProbeInputSchema)
    .output(hostHealthSchema)
    .meta({
      description: "Count the segfault, machine check and EDAC error lines of the kernel log of a host over 24 hours",
      args: ["host"],
      shorts: { timeout: "t" },
      output: "json",
      calls: ["shell.run"],
      effects: { reads: ["process", "network"], writes: ["process"] },
    })
    .handler(async (input: HostProbeInput, ctx: ProcedureContext): Promise<HostHealth> =>
      observedHealth(
        {
          method: "stack.host.probe",
          spanAttributes: { [HEALTH_ATTRIBUTES.host]: input.host },
          done: ({ kernelLog }: HostHealth) => ({
            [HEALTH_ATTRIBUTES.lines]: kernelLog?.lines,
            [HEALTH_ATTRIBUTES.segfaults]: kernelLog?.segfaults,
            [HEALTH_ATTRIBUTES.machineChecks]: kernelLog?.machineChecks,
            [HEALTH_ATTRIBUTES.edac]: kernelLog?.edac,
          }),
        },
        async () => {
          // The time is from before the read, so a line during the read is not lost from the next window.
          const at = clock().toISOString();
          return { host: input.host, kernelLog: { at, hours: LOG_WINDOW_HOURS, ...countKernelLog(await readKernelLog(input, ctx)) } };
        },
      ),
    )
    .build();

  const admit = createProcedure()
    .path(["stack", "host", "admit"])
    .input(hostAdmitInputSchema)
    .output(hostAdmitOutputSchema)
    .meta({
      description: "Admit a host for a copy of data or for work. It fails for a host with no memory test pass or with a fault in its kernel log",
      args: ["host"],
      shorts: {},
      output: "json",
      effects: PURE_EFFECTS,
    })
    .handler(async (input: HostAdmitInput): Promise<HostAdmitOutput> =>
      observedHealth(
        { method: "stack.host.admit", attributes: { [HEALTH_ATTRIBUTES.use]: input.use }, spanAttributes: { [HEALTH_ATTRIBUTES.host]: input.host } },
        () => {
          const options = gateOptions(input);
          const kept = layerOf(input.stack, options);
          const layer = input.kernelLog === undefined ? kept : withHostHealth(kept, { host: input.host, kernelLog: input.kernelLog });
          admitHost(input.stack, layer, input.host, input.use, options);
          const record = layer?.hosts.find((item) => item.host === input.host) ?? { host: input.host };
          return { host: input.host, use: input.use, record };
        },
      ),
    )
    .build();

  const healthy = createProcedure()
    .path(["stack", "host", "healthy"])
    .input(hostHealthyInputSchema)
    .output(hostHealthyOutputSchema)
    .meta({ description: "List the hosts of a stack that pass the health gate", args: [], shorts: {}, output: "json", effects: PURE_EFFECTS })
    .handler(async (input: HostHealthyInput): Promise<HostHealthyOutput> =>
      observedHealth({ method: "stack.host.healthy" }, () => {
        const options = gateOptions(input);
        return { hosts: healthyHosts(input.stack, layerOf(input.stack, options), options) };
      }),
    )
    .build();

  return [probe, admit, healthy];
}

/** This function gives the module of the procedures, for `createRegistry()`. The module of `@procedures/shell` is in it as a dependency. */
export function createHostHealthModule(settings: HostHealthOptions = {}): ProcedureModule {
  return defineModule("@mark1russell7/stack-feeds/health", createHostHealthProcedures(settings), [shellModule]);
}
