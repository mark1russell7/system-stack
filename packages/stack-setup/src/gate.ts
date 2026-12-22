import type { Stack } from "@mark1russell7/system-stack";
import { checkSetup, hasSetupError, type SetupFault } from "./check.ts";
import { hostSystem, type HostSystem, type Profile, type SetupLayer } from "./layer.ts";
import { profileOrder } from "./order.ts";

// The gate that each writer starts first: the script and the configuration file of WinGet. The root entry does not export this module.

/** The result of the gate for one host: its profiles in the order of the setup, or the faults. */
export type HostGate = { readonly ok: true; readonly profiles: readonly Profile[] } | { readonly ok: false; readonly faults: readonly SetupFault[] };

/**
 * This function gives the profiles of a host in the order of the setup, or the faults that stop a writer.
 * The faults are the faults of `checkSetup`, a host with no profile, and a host whose system the writer does not know.
 *
 * @param systems - The systems that the writer knows.
 * @param hint - The sentence that names the correct writer, for the fault of a system that the writer does not know.
 */
export function gateHost(layer: SetupLayer, stack: Stack, host: string, systems: readonly HostSystem[], hint: string): HostGate {
  const faults = checkSetup(layer, stack);
  if (hasSetupError(faults)) return { ok: false, faults };
  const stop = (code: "setup-host" | "setup-system", message: string): HostGate => ({ ok: false, faults: [...faults, { level: "error", code, at: host, message, host }] });
  const { profiles } = profileOrder(layer, stack, host);
  if (profiles.length === 0) return stop("setup-host", `No profile of the layer names the host "${host}".`);
  const system = hostSystem(layer, host);
  if (!systems.includes(system)) return stop("setup-system", `The host "${host}" has the system "${system}". ${hint}`);
  return { ok: true, profiles };
}
