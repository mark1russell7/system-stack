import { STACK_SCHEMA, type Stack } from "@mark1russell7/system-stack";
import { describe, expect, it } from "vitest";
import { checkSetup, type SetupFault } from "./check.ts";
import { expandSetup } from "./expand.ts";
import { joinSetup } from "./join.ts";
import { SETUP_SCHEMA, type Instance, type Profile, type SetupLayer, type Template } from "./layer.ts";
import { hostProfiles, setupHosts } from "./order.ts";
import { SAMPLE_VMS_SETUP, SAMPLE_VMS_STACK } from "./sample.ts";
import { parseSetup } from "./schema.ts";
import { setupScript } from "./script.ts";

const STACK: Stack = {
  schema: STACK_SCHEMA,
  parts: [
    { id: "node-a", kind: "host" },
    { id: "node-b", kind: "host" },
    { id: "vm", kind: "service" },
    { id: "backup", kind: "service", needs: ["vm"] },
    { id: "special", kind: "service" },
  ],
};

const VM: Template = {
  name: "vm",
  part: "vm",
  parameters: [{ name: "vmid" }, { name: "name" }],
  steps: [
    { kind: "file", id: "vendor", path: { $text: ["/var/lib/vz/snippets/", { $param: "name" }, ".yml"] }, text: ["name: ", { $param: "name" }, "\n"] },
    { kind: "command", id: "create", run: ["qm", "create", { $param: "vmid" }, "--name", { $param: "name" }], check: ["qm", "status", { $param: "vmid" }] },
  ],
};
const BACKUP: Template = {
  name: "backup",
  part: "backup",
  parameters: [{ name: "vmid" }],
  steps: [{ kind: "command", id: "job", run: ["pvesh", "create", "/cluster/backup", "--id", { $text: ["vm", { $param: "vmid" }, "-nightly"] }], check: ["test", "-e", "/etc/pve/jobs.cfg"] }],
};
const one: Instance = { name: "one", templates: ["vm", "backup"], hosts: ["node-a"], values: { vmid: "100", name: "agents" } };
const two: Instance = { name: "two", templates: ["vm", "backup"], hosts: ["node-b"], values: { vmid: "101", name: "agents-2" } };
const layerOf = (instances: readonly Instance[], templates: readonly Template[] = [VM, BACKUP], more: Partial<SetupLayer> = {}): SetupLayer => ({ schema: SETUP_SCHEMA, profiles: [], templates, instances, ...more });
const short = (faults: readonly SetupFault[]): string[] => faults.map((fault) => `${fault.level} ${fault.code} ${fault.at}`);
const scriptOf = (layer: SetupLayer, host: string, stack: Stack = STACK): string => {
  const result = setupScript(layer, stack, host);
  if (!result.ok) throw new Error(short(result.faults).join("\n"));
  return result.script;
};

describe("expandSetup", () => {
  it("gives a profile for each template of each instance, with the values in place of the parameters", () => {
    const plain = expandSetup(layerOf([one, two]));
    expect(plain).not.toHaveProperty("templates");
    expect(plain).not.toHaveProperty("instances");
    expect(plain.profiles.map((profile) => [profile.name, profile.part, profile.hosts])).toEqual([
      ["vm-one", "vm", ["node-a"]],
      ["backup-one", "backup", ["node-a"]],
      ["vm-two", "vm", ["node-b"]],
      ["backup-two", "backup", ["node-b"]],
    ]);
    expect(plain.profiles[2]?.steps).toEqual([
      { kind: "file", id: "vendor", path: "/var/lib/vz/snippets/agents-2.yml", text: ["name: ", "agents-2", "\n"] },
      { kind: "command", id: "create", run: ["qm", "create", "101", "--name", "agents-2"], check: ["qm", "status", "101"] },
    ]);
    expect(plain.profiles[3]?.steps[0]).toMatchObject({ run: ["pvesh", "create", "/cluster/backup", "--id", "vm101-nightly"] });
  });

  it("gives the same layer when it has no template and no instance", () => {
    const layer: SetupLayer = { schema: SETUP_SCHEMA, profiles: [] };
    expect(expandSetup(layer)).toBe(layer);
    const plain = expandSetup(layerOf([one]));
    expect(expandSetup(plain)).toBe(plain);
  });

  it("puts the profiles of the instances after the profiles of the layer, with the part of the instance", () => {
    const base: Profile = { name: "base", part: "node-a", hosts: ["node-a"], steps: [] };
    const plain = expandSetup(layerOf([{ ...one, templates: ["vm"], part: "special" }], [VM], { profiles: [base], variables: [{ name: "A" }] }));
    expect(plain.profiles.map((profile) => [profile.name, profile.part])).toEqual([
      ["base", "node-a"],
      ["vm-one", "special"],
    ]);
    expect(plain.variables).toEqual([{ name: "A" }]);
  });
});

describe("an instance costs one record", () => {
  it("adds a third machine with one record and no new step", () => {
    const three: Instance = { name: "three", templates: ["vm", "backup"], hosts: ["node-b"], values: { vmid: "102", name: "agents-3" } };
    const layer = layerOf([one, two, three]);
    expect(checkSetup(layer, STACK)).toEqual([]);
    // Two machines on one host: each has its own steps.
    const script = scriptOf(layer, "node-b");
    expect([...script.matchAll(/^# The step (\S+)$/gmu)].map((match) => match[1])).toEqual(["vm-two.vendor", "vm-two.create", "vm-three.vendor", "vm-three.create", "backup-two.job", "backup-three.job"]);
    expect(script).toContain("env qm create 102 --name agents-3");
    expect(script).not.toMatch(/\$param|vmid/u);
    // The script of the other host does not change.
    expect(scriptOf(layer, "node-a")).toBe(scriptOf(layerOf([one]), "node-a"));
  });

  it("has the hosts and the profiles of the instances in the order functions", () => {
    const layer = layerOf([one, two]);
    expect(setupHosts(layer)).toEqual(["node-a", "node-b"]);
    expect(hostProfiles(layer, "node-b").map((profile) => profile.name)).toEqual(["vm-two", "backup-two"]);
  });

  it("reads a variable whose name is a value, so each instance can have its own secret", () => {
    const login: Template = { name: "login", part: "vm", parameters: [{ name: "token" }], steps: [{ kind: "file", id: "token", path: "/etc/app/token", mode: "600", text: { $var: { $param: "token" } } }] };
    const instance = (name: string, host: string, token: string): Instance => ({ name, templates: ["login"], hosts: [host], values: { token } });
    const layer = layerOf([instance("one", "node-a", "TOKEN_A"), instance("two", "node-b", "TOKEN_B")], [login], { variables: [{ name: "TOKEN_A", sensitive: true }, { name: "TOKEN_B", sensitive: true }] });
    expect(checkSetup(layer, STACK)).toEqual([]);
    expect(scriptOf(layer, "node-b")).toContain('"$TOKEN_B"');
    expect(scriptOf(layer, "node-b")).not.toContain("TOKEN_A");
    // The gate knows that the variable is a secret, also through the parameter.
    const open = { ...login, steps: login.steps.map((step) => ({ ...step, mode: "644" })) };
    expect(short(checkSetup({ ...layer, templates: [open as Template] }, STACK))).toContain("error setup-secret-exposed login-one.token");
  });
});

describe("the gate of the templates and the instances", () => {
  it("refuses an instance with no value for a parameter, and names the parameter", () => {
    const faults = checkSetup(layerOf([{ ...one, values: { vmid: "100" } }]), STACK);
    expect(short(faults)).toEqual(["error setup-parameter instance.one"]);
    expect(faults[0]?.message).toContain('"name" of the template "vm"');
    expect(setupScript(layerOf([{ ...one, values: { vmid: "100" } }]), STACK, "node-a").ok).toBe(false);
  });

  it("reads only the own fields of the values", () => {
    const template: Template = { ...BACKUP, parameters: [{ name: "constructor" }], steps: [{ kind: "command", id: "job", run: ["echo", { $param: "constructor" }], check: ["true"] }] };
    expect(short(checkSetup(layerOf([{ ...one, templates: ["backup"], values: {} }], [template]), STACK))).toEqual(["error setup-parameter instance.one"]);
  });

  it("refuses a value that no template has, and does not repeat the value", () => {
    const faults = checkSetup(layerOf([{ ...one, values: { ...one.values, vmdi: "s3cret" } }]), STACK);
    expect(short(faults)).toEqual(["error setup-parameter instance.one"]);
    expect(JSON.stringify(faults)).not.toContain("s3cret");
  });

  it("refuses a parameter that the template does not have, or that it has two times, and warns of one that no step reads", () => {
    const template: Template = { ...BACKUP, parameters: [{ name: "spare" }, { name: "spare" }] };
    expect(short(checkSetup(layerOf([{ ...one, templates: ["backup"], values: { spare: "x" } }], [template]), STACK))).toEqual([
      "error setup-parameter template.backup",
      "error setup-parameter template.backup.job",
      "warning setup-parameter-unused template.backup",
    ]);
  });

  it("refuses an unknown template, two templates and two instances with one name, and names with a wrong form", () => {
    expect(short(checkSetup(layerOf([{ ...one, templates: ["vm", "vn"] }], [VM]), STACK))).toEqual(["error setup-template instance.one"]);
    expect(short(checkSetup(layerOf([{ ...one, templates: ["vm"] }], [VM, VM]), STACK))).toEqual(["error setup-template-twice template.vm"]);
    expect(short(checkSetup(layerOf([one, { ...two, name: "one" }]), STACK))).toContain("error setup-instance-twice instance.one");
    const names = short(checkSetup(layerOf([{ ...one, name: "o ne", templates: ["v m"], values: { "a b": "x" } }], [{ ...BACKUP, name: "v m", parameters: [{ name: "a b" }], steps: [] }]), STACK));
    expect(names.filter((line) => line.startsWith("error setup-name"))).toEqual(["error setup-name template.v m", "error setup-name template.v m", "error setup-name instance.o ne", "error setup-name v m-o ne"]);
  });

  it("warns of a template with no instance, and of an instance with no template", () => {
    expect(short(checkSetup(layerOf([{ ...one, templates: [], values: {} }], [VM]), STACK))).toEqual(["warning setup-empty template.vm", "warning setup-empty instance.one"]);
  });

  it("examines the profile of each instance: its host, its paths and the form of each value", () => {
    expect(short(checkSetup(layerOf([{ ...one, hosts: [] }], [VM, BACKUP]), STACK))).toEqual(["error setup-host vm-one", "error setup-host backup-one"]);
    // Two machines with one name on one host write one file.
    expect(short(checkSetup(layerOf([one, { ...two, hosts: ["node-a"], values: { vmid: "101", name: "agents" } }]), STACK))).toEqual(["error setup-path-twice vm-two.vendor"]);
    expect(short(checkSetup(layerOf([{ ...one, values: { vmid: "100", name: "../../etc/x" } }]), STACK))).toEqual(["error setup-path vm-one.vendor"]);
    // A profile of the layer cannot have the name of the profile of an instance.
    expect(short(checkSetup(layerOf([one], [VM, BACKUP], { profiles: [{ name: "vm-one", part: "vm", hosts: ["node-b"], steps: [{ kind: "command", id: "x", run: ["true"], check: ["true"] }] }] }), STACK))).toEqual(["error setup-profile-twice vm-one"]);
  });
});

describe("the format and the join", () => {
  it("reads the JSON of templates and instances", () => {
    const layer = layerOf([one, two]);
    expect(parseSetup(JSON.parse(JSON.stringify(layer)))).toEqual({ ok: true, layer });
  });

  it("refuses a parameter in a profile, in the id of a step and in a number, and a value that is not a text", () => {
    const step = { kind: "command", id: "x", run: ["echo", { $param: "a" }], check: ["true"] };
    expect(parseSetup({ schema: SETUP_SCHEMA, profiles: [{ name: "p", part: "vm", hosts: ["node-a"], steps: [step] }] }).ok).toBe(false);
    const template = (item: unknown): boolean => parseSetup({ schema: SETUP_SCHEMA, profiles: [], templates: [{ name: "t", part: "vm", parameters: [{ name: "a" }], steps: [item] }] }).ok;
    expect(template(step)).toBe(true);
    expect(template({ ...step, id: { $param: "a" } })).toBe(false);
    expect(template({ kind: "swap", id: "s", path: "/s", mib: { $param: "a" } })).toBe(false);
    expect(template({ ...step, run: ["echo", { $param: "a", default: "b" }] })).toBe(false);
    expect(parseSetup({ schema: SETUP_SCHEMA, profiles: [], instances: [{ name: "i", templates: ["t"], hosts: ["node-a"], values: { a: 5 } }] }).ok).toBe(false);
  });

  it("joins the templates of one fragment and the instances of a different fragment, and refuses one name two times", () => {
    const templates: SetupLayer = { schema: SETUP_SCHEMA, profiles: [], templates: [VM, BACKUP] };
    const instances = (...items: readonly Instance[]): SetupLayer => ({ schema: SETUP_SCHEMA, profiles: [], instances: items });
    expect(
      joinSetup([
        { from: "kinds", layer: templates },
        { from: "a", layer: instances(one) },
        { from: "b", layer: instances(two) },
      ]),
    ).toEqual({ ok: true, layer: layerOf([one, two]) });
    const twice = joinSetup([
      { from: "a", layer: { ...templates, instances: [one] } },
      { from: "b", layer: { ...templates, instances: [one] } },
    ]);
    expect(twice.ok ? [] : twice.errors).toHaveLength(3);
  });
});

describe("the sample of two virtual machines", () => {
  it("passes the gate with no fault, and its two scripts differ only in the values", () => {
    expect(checkSetup(SAMPLE_VMS_SETUP, SAMPLE_VMS_STACK)).toEqual([]);
    const [first, second] = ["node-1", "node-2"].map((host) => scriptOf(SAMPLE_VMS_SETUP, host, SAMPLE_VMS_STACK));
    expect(second).toBe(first?.replaceAll("node-1", "node-2").replaceAll("vm-build-1", "vm-build-2").replaceAll("build-1", "build-2").replaceAll("100", "101"));
  });
});
