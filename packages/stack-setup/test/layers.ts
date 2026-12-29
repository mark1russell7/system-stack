// The generators of the property tests: a stack with parts and needs, a setup layer for it with no error, and faults that break such a layer.
// Each generator gives plain data, so a failed property shows the smallest stack and layer that break it.
import { STACK_SCHEMA, type Need, type Stack } from "@mark1russell7/system-stack";
import * as fc from "fast-check";
import { SETUP_SCHEMA, type Instance, type Profile, type SetupCode, type SetupLayer, type SetupText, type Step, type Template } from "../src/index.ts";

/** A stack and a setup layer for it. */
export interface Setup {
  readonly stack: Stack;
  readonly layer: SetupLayer;
}

/** The hosts of each generated stack. */
export const HOSTS: readonly string[] = ["host-a", "host-b"];

/** The variables of each generated layer. */
export const VARIABLES: readonly string[] = ["FIRST", "SECOND", "SECRET"];
const PLAIN = VARIABLES.slice(0, 2);

/** The characters that have a meaning in a shell, in `printf` or in a regular expression, next to letters and other scripts. */
const CHARACTERS = ["a", "b", " ", "'", '"', "$", "`", "\\", "%", "s", "\n", "\t", "#", "!", "*", "~", "&", "|", ";", "(", ")", "{", "}", "=", "-", "é", "日", "😀"];

/** A literal text with each character that a shell can expand. It has no NUL, because the gate refuses it. */
export const literal: fc.Arbitrary<string> = fc.string({ unit: fc.constantFrom(...CHARACTERS), maxLength: 12 });

/** A text of a step with literals and reads of the variables of a list. */
const setupTextOf = (names: readonly string[]): fc.Arbitrary<SetupText> => {
  const read = fc.constantFrom(...names).map(($var) => ({ $var }));
  return fc.oneof(literal, read, fc.array(fc.oneof(literal, read), { maxLength: 4 }));
};

const sha256 = fc.string({ unit: fc.constantFrom(..."0123456789abcdef"), minLength: 64, maxLength: 64 });
const word = fc.string({ unit: fc.constantFrom(..."abcxyz019"), minLength: 1, maxLength: 5 }).map((text) => `n${text}`);

/** Where the steps write, and who owns their files. */
export interface Place {
  /** The folder of each path. */
  readonly root: string;
  readonly owner: string;
  readonly group: string;
}

/** A maker of a step from its number in the layer. The number makes its `id`, its path and its user different from the other steps. */
type StepMaker = (number: number) => Step;

/**
 * The steps that a test can start with no root: each one writes only in the folder of the place, or in the state of a false host
 * (`fake-host.ts`). Thus they have no service, no swap, no download and no archive. The end-to-end test in `e2e` starts those.
 */
function safeSteps(place: Place): fc.Arbitrary<StepMaker>[] {
  const file = fc.record({ text: setupTextOf(PLAIN), mode: fc.constantFrom("644", "600", "0640", "755") }).map(
    (item): StepMaker =>
      (n) => ({ kind: "file", id: `s${String(n)}`, path: `${place.root}/d${String(n)}/file`, owner: place.owner, group: place.group, ...item }),
  );
  const secret = setupTextOf(VARIABLES).map(
    (text): StepMaker =>
      (n) => ({ kind: "file", id: `s${String(n)}`, path: `${place.root}/secret${String(n)}`, owner: place.owner, group: place.group, mode: "600", text }),
  );
  const packages = fc.uniqueArray(word, { minLength: 1, maxLength: 3 }).map(
    (names): StepMaker =>
      (n) => ({ kind: "package", id: `s${String(n)}`, manager: "apt", names }),
  );
  const user = fc.record({ groups: fc.uniqueArray(fc.constantFrom("adm", "docker", "sudo"), { maxLength: 2 }), shell: fc.constantFrom("/bin/sh", "/usr/sbin/nologin") }).map(
    (item): StepMaker =>
      (n) => ({ kind: "user", id: `s${String(n)}`, name: `user${String(n)}`, ...item }),
  );
  const command = fc.constant<StepMaker>((n) => ({
    kind: "command",
    id: `s${String(n)}`,
    run: ["mkdir", `${place.root}/made${String(n)}`],
    check: ["test", "-d", `${place.root}/made${String(n)}`],
  }));
  const input = setupTextOf(VARIABLES).map(
    (text): StepMaker =>
      (n) => ({
        kind: "command",
        id: `s${String(n)}`,
        run: ["dd", `of=${place.root}/input${String(n)}`, "status=none"],
        check: ["test", "-f", `${place.root}/input${String(n)}`],
        input: text,
      }),
  );
  return [file, secret, packages, user, command, input];
}

/** The steps that need root or the network. A test only writes their script. */
function rootSteps(place: Place): fc.Arbitrary<StepMaker>[] {
  const download = sha256.map(
    (sha): StepMaker =>
      (n) => ({ kind: "download", id: `s${String(n)}`, url: `https://example.org/${String(n)}`, sha256: sha, path: `${place.root}/download${String(n)}` }),
  );
  const archive = fc.record({ sha256, strip: fc.integer({ min: 0, max: 16 }) }).map(
    (item): StepMaker =>
      (n) => ({ kind: "archive", id: `s${String(n)}`, url: "https://example.org/a.tar.xz", into: `/opt/app${String(n)}`, mark: { path: `/opt/app${String(n)}/mark`, sha256: item.sha256 }, ...item }),
  );
  const swap = fc.integer({ min: 1, max: 65536 }).map(
    (mib): StepMaker =>
      (n) => ({ kind: "swap", id: `s${String(n)}`, path: `${place.root}/swap${String(n)}`, mib }),
  );
  const service = fc.record({ unit: setupTextOf(PLAIN), state: fc.constantFrom("running", "stopped", "unchanged") }).map(
    (item): StepMaker =>
      (n) => ({ kind: "service", id: `s${String(n)}`, name: `service${String(n)}`, ...item }),
  );
  return [download, archive, swap, service];
}

/** A need on some parts of a list: one part, or a list of parts with `all` or `any`. */
function needOn(ids: readonly string[]): fc.Arbitrary<Need> {
  const id = fc.constantFrom(...ids);
  const list = fc.uniqueArray(id, { minLength: 1, maxLength: 3 });
  return fc.oneof(id, list.map((all) => ({ all })), list.map((any) => ({ any })));
}

/** The part number `at` of each generated stack, after its hosts. */
const partId = (at: number): string => `part-${String(at)}`;

/**
 * A stack with the two hosts and some services.
 *
 * With `cycles`, a service can need each other service. With no `cycles`, a service needs only the services after it in the list.
 * Thus the sequence of the list is not the sequence of the setup.
 */
function stackOf(cycles: boolean): fc.Arbitrary<Stack> {
  return fc.integer({ min: 1, max: cycles ? 4 : 6 }).chain((count) => {
    const ids = Array.from({ length: count }, (_, at) => partId(at));
    const part = (id: string, at: number) => {
      const others = [...HOSTS, ...ids.filter((_, other) => (cycles ? other !== at : other > at))];
      return fc.array(needOn(others), { minLength: cycles ? 1 : 0, maxLength: 2 }).map((needs) => ({ id, kind: "service", needs }));
    };
    return fc.tuple(...ids.map(part)).map((services): Stack => ({ schema: STACK_SCHEMA, parts: [...HOSTS.map((id) => ({ id, kind: "host" })), ...services] }));
  });
}

/** The options of `setups`. */
export interface SetupOptions {
  readonly place: Place;
  /** `true`: the needs of the parts can have a cycle. The default is `false`. */
  readonly cycles?: boolean;
  /** `true`: each step can start on a false host, with no root. The default is `false`. */
  readonly safe?: boolean;
}

/** A stack and a layer with no error, but for the cycles that the option permits. Each host of the stack has one profile or more. */
export function setups(options: SetupOptions): fc.Arbitrary<Setup> {
  const { place, cycles = false, safe = false } = options;
  const steps = fc.array(fc.oneof(...safeSteps(place), ...(safe ? [] : rootSteps(place))), { maxLength: 3 });
  return stackOf(cycles).chain((stack) => {
    const part = fc.constantFrom(...stack.parts.filter((item) => !cycles || item.kind !== "host").map((item) => item.id));
    const profile = fc.record({ part, hosts: fc.subarray([...HOSTS], { minLength: 1 }), steps });
    return fc.array(profile, { minLength: 1, maxLength: 6 }).map((items) => {
      let number = 0;
      const profiles = items.map(
        (item, at): Profile => ({ name: `profile-${String(at)}`, part: item.part, hosts: at === 0 ? HOSTS : item.hosts, steps: item.steps.map((make) => make(number++)) }),
      );
      const variables = VARIABLES.map((name) => ({ name, sensitive: !PLAIN.includes(name) }));
      return { stack, layer: { schema: SETUP_SCHEMA, variables, profiles } };
    });
  });
}

/**
 * This function gives the same layer with a template and an instance in place of each profile. Each string of a step is a parameter, but for
 * the `id`, the `kind`, the package manager and the `state` of a service. Each profile `name` becomes the template `name` with the instance `i`, a number.
 */
export function asTemplates(layer: SetupLayer): SetupLayer {
  const templates: Template[] = [];
  const instances: Instance[] = [];
  for (const [at, profile] of layer.profiles.entries()) {
    const values: Record<string, string> = {};
    const lift = (value: unknown, key = ""): unknown => {
      if (typeof value === "string") {
        if (key === "id" || key === "kind" || key === "manager" || key === "state") return value;
        const name = `p${String(Object.keys(values).length)}`;
        values[name] = value;
        return { $param: name };
      }
      if (Array.isArray(value)) return value.map((item) => lift(item));
      if (typeof value !== "object" || value === null) return value;
      return Object.fromEntries(Object.entries(value).map(([field, item]) => [field, lift(item, field)]));
    };
    const steps = lift(profile.steps) as Template["steps"];
    templates.push({ name: profile.name, part: profile.part, parameters: Object.keys(values).map((name) => ({ name })), steps });
    instances.push({ name: `i${String(at)}`, templates: [profile.name], hosts: profile.hosts, values });
  }
  return { ...layer, profiles: [], templates, instances };
}

/** A change that breaks a layer, and the code of the fault that the gate must give for it. */
export interface Break {
  readonly code: SetupCode;
  readonly change: (setup: Setup) => Setup;
}

/** This function gives a break that adds one profile with one step to the layer. */
const withStep = (code: SetupCode, step: Step): Break => withProfile(code, { name: "broken", part: "host-a", hosts: ["host-a"], steps: [step] });

function withProfile(code: SetupCode, ...profiles: readonly Profile[]): Break {
  return { code, change: ({ stack, layer }) => ({ stack, layer: { ...layer, profiles: [...layer.profiles, ...profiles] } }) };
}

/** This function gives a break that adds a template with one parameter, one time or more, and one instance of it. */
function withInstance(code: SetupCode, change: Partial<Instance>, times = 1): Break {
  const template: Template = { name: "broken", part: "host-a", parameters: [{ name: "name" }], steps: [{ kind: "file", id: "x", path: { $text: ["/etc/", { $param: "name" }] }, text: "text" }] };
  const instance: Instance = { name: "one", templates: ["broken"], hosts: ["host-a"], values: { name: "x" }, ...change };
  return { code, change: ({ stack, layer }) => ({ stack, layer: { ...layer, templates: Array.from({ length: times }, () => template), instances: [instance] } }) };
}

const text = "text";

/** One break or more for each error of the gate that a profile can have. */
export const BREAKS: readonly Break[] = [
  withStep("setup-name", { kind: "user", id: "x", name: "Not A User" }),
  withStep("setup-variable", { kind: "file", id: "x", path: "/etc/x", text: { $var: "UNKNOWN" } }),
  withStep("setup-secret-exposed", { kind: "file", id: "x", path: "/etc/x", text: { $var: "SECRET" } }),
  withStep("setup-secret-exposed", { kind: "service", id: "x", name: "x", unit: ["KEY=", { $var: "SECRET" }] }),
  withStep("setup-secret-exposed", { kind: "command", id: "x", run: ["login", { $var: "SECRET" }], check: ["true"] }),
  withStep("setup-text", { kind: "file", id: "x", path: "/etc/x", text: "a\0b" }),
  withStep("setup-path", { kind: "file", id: "x", path: "etc/x", text }),
  withStep("setup-path", { kind: "file", id: "x", path: "/etc/../x", text }),
  withStep("setup-mode", { kind: "file", id: "x", path: "/etc/x", text, mode: "999" }),
  withStep("setup-url", { kind: "download", id: "x", url: "http://example.org/x", sha256: "0".repeat(64), path: "/opt/x" }),
  withStep("setup-sha256", { kind: "download", id: "x", url: "https://example.org/x", sha256: "0", path: "/opt/x" }),
  withStep("setup-swap-size", { kind: "swap", id: "x", path: "/swap", mib: 0 }),
  withStep("setup-archive", { kind: "archive", id: "x", url: "https://example.org/x", sha256: "0".repeat(64), into: "/usr/bin", mark: { path: "/usr/bin/x", sha256: "0".repeat(64) } }),
  withStep("setup-program", { kind: "command", id: "x", run: [], check: ["true"] }),
  withStep("setup-system", { kind: "uci", id: "x", config: "network", sections: [{ name: "lan", type: "interface" }] }),
  withProfile("setup-part", { name: "broken", part: "no-part", hosts: ["host-a"], steps: [] }),
  withProfile("setup-host", { name: "broken", part: "host-a", hosts: [], steps: [] }),
  withProfile("setup-host", { name: "broken", part: "host-a", hosts: ["no-host"], steps: [] }),
  withProfile("setup-profile-twice", { name: "profile-0", part: "host-a", hosts: ["host-a"], steps: [] }),
  withProfile("setup-path-twice", {
    name: "broken",
    part: "host-a",
    hosts: ["host-a"],
    steps: [
      { kind: "file", id: "x", path: "/etc/x", text },
      { kind: "file", id: "y", path: "/etc/x", text },
    ],
  }),
  withProfile("setup-user-twice", {
    name: "broken",
    part: "host-a",
    hosts: ["host-a"],
    steps: [
      { kind: "user", id: "x", name: "same" },
      { kind: "user", id: "y", name: "same" },
    ],
  }),
  {
    code: "setup-cycle",
    change: ({ stack, layer }) => ({
      stack: { ...stack, parts: [...stack.parts, { id: "loop-a", kind: "service", needs: ["loop-b"] }, { id: "loop-b", kind: "service", needs: [{ any: ["loop-a", "host-a"] }] }] },
      layer: {
        ...layer,
        profiles: [...layer.profiles, { name: "loop-a", part: "loop-a", hosts: ["host-a"], steps: [] }, { name: "loop-b", part: "loop-b", hosts: ["host-a"], steps: [] }],
      },
    }),
  },
  withInstance("setup-template", { templates: ["no-template"] }),
  withInstance("setup-template-twice", {}, 2),
  withInstance("setup-parameter", { values: {} }),
  withInstance("setup-parameter", { values: { name: "x", other: "x" } }),
  withInstance("setup-name", { name: "bad name" }),
  // The gate examines a step with the values of its instance.
  withInstance("setup-path", { values: { name: "../x" } }),
  withInstance("setup-host", { hosts: ["no-host"] }),
  { code: "setup-variable-twice", change: ({ stack, layer }) => ({ stack, layer: { ...layer, variables: [...(layer.variables ?? []), { name: "FIRST" }] } }) },
  { code: "setup-system-twice", change: ({ stack, layer }) => ({ stack, layer: { ...layer, systems: HOSTS.flatMap((host) => [host, host]).map((host) => ({ host, system: "debian" as const })) } }) },
];
