import { STACK_SCHEMA, type Stack } from "@mark1russell7/system-stack";
import { afterEach, describe, expect, it } from "vitest";
import { checkSetup } from "./check.ts";
import { falseHost, type FalseHost } from "../test/false-host.ts";
import { reloadMarkPath, SETUP_SCHEMA, type FileStep, type HostSystem, type ServiceStep, type SetupLayer, type Step } from "./layer.ts";
import { parseSetup } from "./schema.ts";
import { SETUP_EXIT, setupScript } from "./script.ts";

// The reload of a service after a change of its config: the gate, the schema, the text of the script, and a run of the script on a false host.

const STACK: Stack = { schema: STACK_SCHEMA, parts: [{ id: "host", kind: "host" }] };
const MARK = reloadMarkPath("app");

const CONFIG: FileStep = { kind: "file", id: "config", path: "/etc/app/app.conf", text: "one\n" };
const OTHER: FileStep = { kind: "file", id: "other", path: "/etc/app/other.conf", text: "x\n" };
const SERVICE: ServiceStep = { kind: "service", id: "svc", name: "app", unit: "[Service]\nExecStart=/bin/app\n", reloadOn: ["config"] };

const layerOf = (steps: readonly Step[], system: HostSystem = "debian"): SetupLayer => ({
  schema: SETUP_SCHEMA,
  systems: [{ host: "host", system }],
  profiles: [{ name: "p", part: "host", hosts: ["host"], steps }],
});

function scriptOf(steps: readonly Step[], system: HostSystem = "debian"): string {
  const result = setupScript(layerOf(steps, system), STACK, "host");
  if (!result.ok) throw new Error(JSON.stringify(result.faults));
  return result.script;
}

describe("the gate of a reload", () => {
  it("accepts a file step and a download step before the service step", () => {
    const download: Step = { kind: "download", id: "list", url: "https://example.org/list", sha256: "0".repeat(64), path: "/etc/app/list" };
    expect(checkSetup(layerOf([CONFIG, download, { ...SERVICE, reloadOn: ["config", "list"] }]), STACK)).toEqual([]);
  });

  it("refuses an id that is not there, a step after the service, the service itself, and a step of another kind", () => {
    const command: Step = { kind: "command", id: "make", run: ["true"], check: ["true"] };
    const cases: readonly (readonly Step[])[] = [[SERVICE], [SERVICE, CONFIG], [{ ...SERVICE, reloadOn: ["svc"] }], [command, { ...SERVICE, reloadOn: ["make"] }]];
    for (const steps of cases) expect(checkSetup(layerOf(steps), STACK), JSON.stringify(steps)).toEqual([expect.objectContaining({ level: "error", code: "setup-reload", at: "p.svc" })]);
  });

  it("refuses a config step of another profile", () => {
    const layer: SetupLayer = {
      schema: SETUP_SCHEMA,
      profiles: [
        { name: "a", part: "host", hosts: ["host"], steps: [CONFIG] },
        { name: "b", part: "host", hosts: ["host"], steps: [SERVICE] },
      ],
    };
    expect(checkSetup(layer, STACK).map((fault) => fault.code)).toEqual(["setup-reload"]);
  });

  it("refuses a reload of a service that the step does not start", () => {
    for (const state of ["unchanged", "stopped"] as const) expect(checkSetup(layerOf([CONFIG, { ...SERVICE, state }]), STACK).map((fault) => fault.code), state).toEqual(["setup-reload"]);
  });
});

describe("the schema and the text of a reload", () => {
  it("reads the field, and refuses a value that is not a list of texts", () => {
    const layer = layerOf([CONFIG, SERVICE]);
    expect(parseSetup(JSON.parse(JSON.stringify(layer)))).toEqual({ ok: true, layer });
    expect(parseSetup(layerOf([CONFIG, { ...SERVICE, reloadOn: "config" } as unknown as Step])).ok).toBe(false);
  });

  it("gives a script with no reload when no step has the field", () => {
    const { reloadOn: _, ...plain } = SERVICE;
    for (const system of ["debian", "openwrt"] as const) {
      const script = scriptOf([CONFIG, plain], system);
      expect(script).toBe(scriptOf([CONFIG, { ...plain, reloadOn: [] }], system));
      expect(script).not.toContain("reload_");
      expect(script).not.toContain(MARK);
    }
  });

  it("reloads a service of a package, which has no unit in the step", () => {
    const { unit: _, ...packaged } = SERVICE;
    expect(scriptOf([CONFIG, packaged])).toContain(`if [ -e ${MARK} ]; then\n    systemctl reload-or-restart app || return 1`);
    expect(scriptOf([CONFIG, packaged], "openwrt")).toContain(`elif [ -e ${MARK} ]; then\n    /etc/init.d/app reload || return 1`);
  });

  it("makes the mark before the change of the config, only in the steps of the field", () => {
    const script = scriptOf([OTHER, CONFIG, SERVICE]);
    expect(script).toContain(`apply_2() {\n  mkdir -p /var/run || return 1\n  : >${MARK} || return 1\n  printf`);
    expect(script.split(`: >${MARK}`)).toHaveLength(2);
    expect(script).toContain('  change p.config "$condition"\n  reload_3=1\n');
    expect(script.split("reload_3=1")).toHaveLength(2);
  });
});

// A real `sh` runs the script. The tools of the system are stubs that write each call to a log.
describe.skipIf(process.platform !== "linux")("a run of a reload on a false host", () => {
  let host: FalseHost | undefined;
  afterEach(() => {
    host?.remove();
    host = undefined;
  });

  const SYSTEMS = [
    { system: "debian", unit: SERVICE.unit, first: ["daemon-reload", "enable --quiet app", "restart app"], reload: ["enable --quiet app", "reload-or-restart app"], changed: ["daemon-reload", "enable --quiet app", "restart app"] },
    { system: "openwrt", unit: undefined, first: ["enable", "restart"], reload: ["reload"], changed: ["restart"] },
  ] as const;

  for (const { system, unit, first, reload, changed } of SYSTEMS) {
    it(`reloads the service one time after a change of the config on ${system}`, () => {
      const at = (host = falseHost());
      const service: ServiceStep = { ...SERVICE, unit: unit ?? at.initScript };
      const run = (config: string, mode = "apply", steps: ServiceStep = service): ReturnType<FalseHost["run"]> => at.run(scriptOf([OTHER, { ...CONFIG, text: config }, steps], system), mode);

      const start = run("one\n");
      expect(start.status, start.stderr).toBe(SETUP_EXIT.ok);
      expect(at.calls(), "a new unit restarts, and does not also reload").toEqual(first);
      expect(at.has(MARK)).toBe(false);

      expect(run("one\n").stdout).toContain("changes: 0");
      expect(at.calls()).toEqual([]);

      const check = run("two\n", "check");
      expect(check.status).toBe(SETUP_EXIT.changes);
      expect(check.stdout).toBe("ok: p.other\nchange: p.config\nchange: p.svc\nchanges: 2\n");
      expect(at.has(MARK), "the mode check makes no mark").toBe(false);
      expect(at.calls()).toEqual([]);

      const change = run("two\n");
      expect(change.stdout, change.stderr).toBe("ok: p.other\nchanged: p.config\nchanged: p.svc\nchanges: 2\n");
      expect(at.calls()).toEqual(reload);
      expect(at.has(MARK)).toBe(false);
      expect(run("two\n").stdout).toContain("changes: 0");

      const both = run("three\n", "apply", { ...service, unit: `${String(service.unit)}# a new unit\n` });
      expect(both.status, both.stderr).toBe(SETUP_EXIT.ok);
      expect(at.calls(), "a restart reads the config").toEqual(changed);
      expect(at.has(MARK)).toBe(false);
    });

    it.runIf(system === "debian")("reloads a service of a package after a change of the config", () => {
      const at = (host = falseHost());
      const { unit: _, ...packaged } = SERVICE;
      const run = (config: string): ReturnType<FalseHost["run"]> => at.run(scriptOf([{ ...CONFIG, text: config }, packaged], system), "apply");
      expect(run("one\n").status).toBe(SETUP_EXIT.ok);
      expect(at.calls()).toEqual(["enable --quiet app", "reload-or-restart app"]);
      expect(run("one\n").stdout).toContain("changes: 0");
      expect(run("two\n").stdout).toContain("changes: 2");
      expect(at.calls()).toEqual(["enable --quiet app", "reload-or-restart app"]);
      expect(at.has(MARK)).toBe(false);
    });

    it(`keeps the reload for the next run when it fails on ${system}`, () => {
      const at = (host = falseHost());
      const service: ServiceStep = { ...SERVICE, unit: unit ?? at.initScript };
      const steps = (config: string): Step[] => [{ ...CONFIG, text: config }, service];
      expect(at.run(scriptOf(steps("one\n"), system), "apply").status).toBe(SETUP_EXIT.ok);
      at.calls();
      at.failReload(true);
      const failed = at.run(scriptOf(steps("two\n"), system), "apply");
      expect(failed.status).toBe(SETUP_EXIT.failed);
      expect(failed.stderr).toContain("failed: p.svc: the change failed");
      expect(at.has(MARK)).toBe(true);
      at.calls();

      at.failReload(false);
      const check = at.run(scriptOf(steps("two\n"), system), "check");
      expect(check.stdout, "the config is correct, and the reload waits").toBe("ok: p.config\nchange: p.svc\nchanges: 1\n");
      const next = at.run(scriptOf(steps("two\n"), system), "apply");
      expect(next.stdout, next.stderr).toBe("ok: p.config\nchanged: p.svc\nchanges: 1\n");
      expect(at.calls()).toEqual(reload);
      expect(at.has(MARK)).toBe(false);
    });
  }
});
