import { formErrors } from "@mark1russell7/system-stack/schema";
import { z } from "zod";
import { HOST_SYSTEMS, PACKAGE_MANAGERS, SERVICE_STATES, SETUP_SCHEMA, type SetupLayer } from "./layer.ts";

// The zod schema of a setup layer and the read of its JSON. This module is the entry `/schema` of the package.
// The root entry has no zod, so a host that only generates a script gets no schema library.

const id = z.string().min(1);
const description = z.string().optional();

const variableRead = z.strictObject({ $var: id });
const text = z.union([z.string(), variableRead, z.array(z.union([z.string(), variableRead])).readonly()]);

/** A read of a parameter in a template, and a text with such reads. */
const parameterRead = z.strictObject({ $param: id });
const parameterText = z.strictObject({ $text: z.array(z.union([z.string(), parameterRead])).readonly() });

const variable = z.strictObject({
  name: id,
  sensitive: z.boolean().optional(),
  description,
});

/**
 * This function gives the schema of a step for one form of its strings. A profile has plain strings, and a template also has parameters.
 *
 * @param value - The schema of a string with one character or more.
 * @param line - The schema of a string that can be empty.
 * @param text - The schema of a text of a step.
 */
function stepSchema<Value extends z.ZodType, Line extends z.ZodType, Text extends z.ZodType>(value: Value, line: Line, text: Text) {
  const packageStep = z.strictObject({
    kind: z.literal("package"),
    id,
    description,
    manager: z.enum(PACKAGE_MANAGERS),
    names: z.array(value).readonly(),
  });

  const userStep = z.strictObject({
    kind: z.literal("user"),
    id,
    description,
    name: value,
    groups: z.array(value).readonly().optional(),
    shell: value.optional(),
    keys: z.array(line).readonly().optional(),
  });

  const fileStep = z.strictObject({
    kind: z.literal("file"),
    id,
    description,
    path: value,
    text,
    mode: value.optional(),
    owner: value.optional(),
    group: value.optional(),
  });

  const downloadStep = z.strictObject({
    kind: z.literal("download"),
    id,
    description,
    url: value,
    sha256: value,
    path: value,
    mode: value.optional(),
  });

  const swapStep = z.strictObject({
    kind: z.literal("swap"),
    id,
    description,
    path: value,
    mib: z.number(),
  });

  const serviceStep = z.strictObject({
    kind: z.literal("service"),
    id,
    description,
    name: value,
    unit: text.optional(),
    state: z.enum(SERVICE_STATES).optional(),
    reloadOn: z.array(line).readonly().optional(),
  });

  const archiveStep = z.strictObject({
    kind: z.literal("archive"),
    id,
    description,
    url: value,
    sha256: value,
    into: value,
    strip: z.number().optional(),
    mark: z.strictObject({ path: value, sha256: value }),
  });

  const commandStep = z.strictObject({
    kind: z.literal("command"),
    id,
    description,
    run: z.array(text).readonly(),
    check: z.array(text).readonly(),
    as: value.optional(),
    input: text.optional(),
  });

  const uciSection = z.strictObject({
    name: value,
    type: value,
    options: z.record(z.string(), text).optional(),
    lists: z.record(z.string(), z.array(text).readonly()).optional(),
  });

  const uciStep = z.strictObject({
    kind: z.literal("uci"),
    id,
    description,
    config: value,
    sections: z.array(uciSection).readonly(),
    reload: z.array(value).readonly().optional(),
    whole: z.boolean().optional(),
  });

  const wingetStep = z.strictObject({
    kind: z.literal("winget"),
    id,
    description,
    packages: z.array(z.strictObject({ id: value, version: value.optional() })).readonly(),
  });

  const vscodeStep = z.strictObject({
    kind: z.literal("vscode"),
    id,
    description,
    extensions: z.array(z.strictObject({ name: value, version: value.optional() })).readonly(),
  });

  const nodeStep = z.strictObject({
    kind: z.literal("node"),
    id,
    description,
    versions: z.array(value).readonly(),
    default: value.optional(),
  });

  const npmStep = z.strictObject({
    kind: z.literal("npm"),
    id,
    description,
    packages: z.array(z.strictObject({ name: value, version: value.optional() })).readonly(),
    node: value.optional(),
  });

  const gitStep = z.strictObject({
    kind: z.literal("git"),
    id,
    description,
    settings: z.record(z.string(), line),
  });

  return z.discriminatedUnion("kind", [
    packageStep,
    userStep,
    fileStep,
    downloadStep,
    archiveStep,
    swapStep,
    serviceStep,
    commandStep,
    uciStep,
    wingetStep,
    vscodeStep,
    nodeStep,
    npmStep,
    gitStep,
  ]);
}

const step = stepSchema(id, z.string(), text);

const templateValue = z.union([id, parameterRead, parameterText]);
const templateLine = z.union([z.string(), parameterRead, parameterText]);
const templateVariable = z.strictObject({ $var: templateValue });
const templateText = z.union([templateLine, templateVariable, z.array(z.union([templateLine, templateVariable])).readonly()]);
const templateStep = stepSchema(templateValue, templateLine, templateText);

const template = z.strictObject({
  name: id,
  part: id,
  parameters: z.array(z.strictObject({ name: id, description })).readonly(),
  steps: z.array(templateStep).readonly(),
});

const instance = z.strictObject({
  name: id,
  templates: z.array(id).readonly(),
  hosts: z.array(id).readonly(),
  part: id.optional(),
  values: z.record(z.string(), z.string()),
});

const profile = z.strictObject({
  name: id,
  part: id,
  hosts: z.array(id).readonly(),
  steps: z.array(step).readonly(),
});

const udevFilter = z.record(z.string(), z.string());

const network = z.discriminatedUnion("source", [
  z.strictObject({ source: z.literal("dhcp") }),
  z.strictObject({ source: z.literal("static"), cidr: id, gateway: id, dns: id, nic: udevFilter.optional() }),
]);

const installBase = {
  host: id,
  hostname: id,
  domain: id,
  timezone: id,
  keyboard: id,
  country: id,
  rootPasswordHash: variableRead,
  keys: z.array(z.string()).readonly().optional(),
  network,
};

const proxmoxInstall = z.strictObject({
  system: z.literal("proxmox-ve"),
  ...installBase,
  disks: z.union([z.strictObject({ names: z.array(id).readonly() }), z.strictObject({ filter: udevFilter, match: z.enum(["any", "all"]).optional() })]),
  filesystem: z.enum(["ext4", "xfs", "zfs", "btrfs"]),
  raid: z.enum(["raid0", "raid1", "raid10", "raidz-1", "raidz-2", "raidz-3"]).optional(),
  hdsize: z.number().optional(),
  mailto: id,
});

const debianInstall = z.strictObject({
  system: z.literal("debian"),
  ...installBase,
  disk: id,
  partitioning: z.enum(["regular", "lvm"]),
  locale: id,
});

const install = z.discriminatedUnion("system", [proxmoxInstall, debianInstall]);

const systemRecord = z.strictObject({ host: id, system: z.enum(HOST_SYSTEMS) });

/**
 * The schema of a setup layer. It examines the form of the record: the fields and their types.
 * It refuses a field that the format does not have. `checkSetup` examines the meaning of a layer with a correct form.
 */
export const setupSchema: z.ZodType<SetupLayer> = z.strictObject({
  schema: z.literal(SETUP_SCHEMA),
  variables: z.array(variable).readonly().optional(),
  profiles: z.array(profile).readonly(),
  installs: z.array(install).readonly().optional(),
  systems: z.array(systemRecord).readonly().optional(),
  templates: z.array(template).readonly().optional(),
  instances: z.array(instance).readonly().optional(),
});

/** The result of the read of a setup layer: the layer, or the faults of its form. */
export type SetupParse = { readonly ok: true; readonly layer: SetupLayer } | { readonly ok: false; readonly errors: readonly string[] };

/**
 * This function reads the JSON of a setup layer. It gives the layer, or the faults of its form.
 * Each fault names its place in the record, for example `profiles.0.steps.1.kind`.
 */
export function parseSetup(input: unknown): SetupParse {
  const read = setupSchema.safeParse(input);
  if (read.success) return { ok: true, layer: read.data };
  return { ok: false, errors: formErrors(SETUP_SCHEMA, read.error.issues) };
}
