import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { STACK_SCHEMA, type Stack } from "@mark1russell7/system-stack";
import { describe, expect, it, onTestFinished } from "vitest";
import { checkSetup, type SetupFault } from "./check.ts";
import { SERVICE_STATES, SETUP_SCHEMA, stepPaths, stepTexts, type HostSystem, type ServiceState, type ServiceStep, type SetupLayer } from "./layer.ts";
import { parseSetup } from "./schema.ts";
import { SETUP_EXIT, setupScript } from "./script.ts";

// The states of a service step, and a service step with no unit. The last tests start the script in a true shell, with a false
// `systemctl` or a false init script that keeps the state of the service in files.

const STACK: Stack = { schema: STACK_SCHEMA, parts: [{ id: "host", kind: "host" }] };
const SYSTEMS: readonly HostSystem[] = ["debian", "openwrt"];

/** This function gives a service step of the service `app` with no unit. */
function service(fields: Partial<ServiceStep> = {}): ServiceStep {
  return { kind: "service", id: "svc", name: "app", ...fields };
}

function layerOf(steps: readonly ServiceStep[], system: HostSystem): SetupLayer {
  return { schema: SETUP_SCHEMA, systems: [{ host: "host", system }], profiles: [{ name: "net", part: "host", hosts: ["host"], steps }] };
}

function scriptOf(step: ServiceStep, system: HostSystem): string {
  const result = setupScript(layerOf([step], system), STACK, "host");
  if (!result.ok) throw new Error(JSON.stringify(result.faults));
  return result.script;
}

const faultsOf = (steps: readonly ServiceStep[], system: HostSystem = "debian"): readonly SetupFault[] => checkSetup(layerOf(steps, system), STACK);

describe("the record of a service step", () => {
  it("has no text and no path when it has no unit", () => {
    expect(stepTexts(service())).toEqual([]);
    for (const system of SYSTEMS) {
      expect(stepPaths(service(), system)).toEqual([]);
      expect(stepPaths(service({ unit: "x" }), system)).toHaveLength(1);
    }
  });

  it("reads each state and a step with no unit from JSON, and refuses another state and the old field enable", () => {
    const parse = (step: object): boolean => parseSetup(JSON.parse(JSON.stringify(layerOf([step as ServiceStep], "debian")))).ok;
    expect(parse(service())).toBe(true);
    for (const state of SERVICE_STATES) expect(parse(service({ state }))).toBe(true);
    expect(parse({ ...service(), state: "paused" })).toBe(false);
    expect(parse({ ...service({ unit: "x" }), enable: false })).toBe(false);
  });
});

describe("the gate of a service step", () => {
  it("accepts a step with no unit in the states running and stopped, and warns when the step does nothing", () => {
    expect(faultsOf([service()])).toEqual([]);
    expect(faultsOf([service({ state: "stopped" })])).toEqual([]);
    expect(faultsOf([service({ state: "unchanged" })])).toEqual([expect.objectContaining({ level: "warning", code: "setup-empty", at: "net.svc" })]);
    expect(faultsOf([service({ unit: "[Unit]\n", state: "unchanged" })])).toEqual([]);
  });

  it("refuses two steps of one host that set one service to different states", () => {
    const second = service({ id: "off", state: "stopped" });
    expect(faultsOf([service(), second])).toEqual([expect.objectContaining({ level: "error", code: "setup-service-twice", at: "net.off", other: "net.svc", host: "host" })]);
  });

  it("accepts two steps with one state, with different services, or with one step that changes no state", () => {
    expect(faultsOf([service(), service({ id: "again" })])).toEqual([]);
    expect(faultsOf([service(), service({ id: "other", name: "web", state: "stopped" })])).toEqual([]);
    expect(faultsOf([service({ id: "unit", unit: "[Unit]\n", state: "unchanged" }), service({ state: "stopped" })])).toEqual([]);
  });
});

describe("the script of a service step", () => {
  it("writes no file and uses no temporary file with no unit", () => {
    for (const system of SYSTEMS) {
      for (const state of SERVICE_STATES) {
        const script = scriptOf(service({ state }), system);
        expect(script).not.toContain("$tmp");
        expect(script).not.toContain("file_is");
        expect(script).not.toContain("daemon-reload");
        expect(script).not.toContain("restart ");
      }
    }
  });

  it("writes the unit before it stops the service, and starts nothing", () => {
    const debian = scriptOf(service({ unit: "[Unit]\n", state: "stopped" }), "debian");
    expect(debian.indexOf("systemctl daemon-reload")).toBeGreaterThan(0);
    expect(debian.indexOf("systemctl disable --quiet app || return 1")).toBeGreaterThan(debian.indexOf("systemctl daemon-reload"));
    expect(debian).not.toContain("systemctl enable");
    expect(debian).not.toContain("systemctl start");
    const router = scriptOf(service({ unit: "#!/bin/sh /etc/rc.common\n", state: "stopped" }), "openwrt");
    expect(router).toContain("  file_is_ls /etc/init.d/app -rwxr-xr-x root root || return 2\n  ! /etc/init.d/app enabled || return 3\n  ! /etc/init.d/app running || return 4\n}");
    expect(router).not.toContain("app enable |");
    expect(router).not.toContain("app start");
  });

  it("gives the same script for no state and for the state running", () => {
    for (const system of SYSTEMS) for (const unit of [undefined, "x\n"]) expect(scriptOf(service({ unit }), system)).toBe(scriptOf(service({ unit, state: "running" }), system));
  });
});

/** The state of the false service: `enabled` and `active` are true or false. */
interface FalseService {
  readonly enabled: boolean;
  readonly active: string;
}

/**
 * The false `systemctl`. `$S` is the folder of its state. As the true program, `is-active` prints the state, and it gives the word
 * `inactive` and the exit code 0 of `is-active` only for the state `active`. A command for a service that is not there fails.
 */
const SYSTEMCTL = `#!/bin/sh
for name; do :; done
case "$1" in enable | disable | start | stop) echo "$1" >>"$S/log" ;; esac
if [ ! -e "$S/unit" ]; then [ "$1" = is-active ] && echo inactive; exit 1; fi
case "$1" in
  cat) ;;
  is-enabled) [ -e "$S/enabled" ] ;;
  is-active) state=$(cat "$S/active"); [ "$2" = --quiet ] || echo "$state"; [ "$state" = active ] ;;
  enable) touch "$S/enabled" ;;
  disable) rm -f "$S/enabled" ;;
  start) echo active >"$S/active" ;;
  stop) echo inactive >"$S/active" ;;
  *) exit 64 ;;
esac
`;

/** The false init script. After \`stop\`, the service operates for one more question, as procd stops a process after the command ends. */
const INIT = `#!/bin/sh
case "$1" in
  enabled) [ -e "$S/enabled" ] ;;
  running)
    if [ -e "$S/stops" ]; then rm "$S/stops"; echo inactive >"$S/active"; exit 0; fi
    [ "$(cat "$S/active")" = active ] ;;
  enable) echo enable >>"$S/log"; touch "$S/enabled" ;;
  disable) echo disable >>"$S/log"; rm -f "$S/enabled" ;;
  start) echo start >>"$S/log"; echo active >"$S/active" ;;
  stop) echo stop >>"$S/log"; touch "$S/stops" ;;
  *) exit 64 ;;
esac
`;

/** A host with the false service, and the runs of the script of a step on it. */
function falseHost(system: HostSystem, state: ServiceState | undefined, start: FalseService | undefined) {
  const folder = mkdtempSync(join(tmpdir(), "stack-setup-service-"));
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
  const bin = join(folder, "bin");
  mkdirSync(bin);
  const program = (path: string, text: string): void => {
    writeFileSync(path, text);
    chmodSync(path, 0o755);
  };
  // The script asks `id -u` for root. The test does not start as root.
  program(join(bin, "id"), "#!/bin/sh\necho 0\n");
  program(join(bin, "sleep"), "#!/bin/sh\n");
  if (system === "debian") program(join(bin, "systemctl"), SYSTEMCTL);
  if (start !== undefined) {
    writeFileSync(join(folder, "unit"), "");
    writeFileSync(join(folder, "active"), `${start.active}\n`);
    if (start.enabled) writeFileSync(join(folder, "enabled"), "");
    if (system === "openwrt") program(join(folder, "app"), INIT);
  }
  const script = join(folder, "setup.sh");
  writeFileSync(script, scriptOf(service({ state }), system).replaceAll("/etc/init.d/app", join(folder, "app")));
  const read = (name: string): string => (existsSync(join(folder, name)) ? readFileSync(join(folder, name), "utf8") : "");
  return {
    run: (mode: "apply" | "check"): number | null => spawnSync("sh", [script, mode], { env: { PATH: `${bin}:/usr/bin:/bin`, S: folder }, encoding: "utf8", timeout: 20_000 }).status,
    log: (): string[] => read("log").split("\n").filter((line) => line !== ""),
    state: (): FalseService => ({ enabled: existsSync(join(folder, "enabled")), active: read("active").trim() }),
  };
}

const ON: FalseService = { enabled: true, active: "active" };
const OFF: FalseService = { enabled: false, active: "inactive" };

describe.skipIf(process.platform === "win32")("a run of the script of a service step with no unit", () => {
  for (const system of SYSTEMS) {
    it(`stops and disables a service on ${system}, and the next run changes nothing`, () => {
      const host = falseHost(system, "stopped", ON);
      expect(host.run("check")).toBe(SETUP_EXIT.changes);
      expect(host.state()).toEqual(ON);
      expect(host.run("apply")).toBe(SETUP_EXIT.ok);
      expect(host.state()).toEqual(OFF);
      expect(host.log()).toEqual(["disable", "stop"]);
      expect(host.run("check")).toBe(SETUP_EXIT.ok);
      expect(host.run("apply")).toBe(SETUP_EXIT.ok);
      expect(host.log()).toEqual(["disable", "stop"]);
    });

    it(`enables and starts a service on ${system}, and the next run changes nothing`, () => {
      const host = falseHost(system, undefined, OFF);
      expect(host.run("apply")).toBe(SETUP_EXIT.ok);
      expect(host.state()).toEqual(ON);
      expect(host.log()).toEqual(["enable", "start"]);
      expect(host.run("apply")).toBe(SETUP_EXIT.ok);
      expect(host.log()).toEqual(["enable", "start"]);
    });

    it(`fails on ${system} when the host does not have the service, for both states`, () => {
      for (const state of ["running", "stopped"] as const) {
        const host = falseHost(system, state, undefined);
        expect(host.run("check")).toBe(SETUP_EXIT.changes);
        expect(host.run("apply")).toBe(SETUP_EXIT.failed);
      }
    });

    it(`changes nothing on ${system} for the state unchanged`, () => {
      const host = falseHost(system, "unchanged", ON);
      expect(host.run("apply")).toBe(SETUP_EXIT.ok);
      expect(host.log()).toEqual([]);
    });
  }

  it("stops a disabled service of systemd that starts again and again, and leaves a failed service alone", () => {
    const loop = falseHost("debian", "stopped", { enabled: false, active: "activating" });
    expect(loop.run("apply")).toBe(SETUP_EXIT.ok);
    expect(loop.log()).toEqual(["disable", "stop"]);
    const failed = falseHost("debian", "stopped", { enabled: false, active: "failed" });
    expect(failed.run("check")).toBe(SETUP_EXIT.ok);
  });
});
