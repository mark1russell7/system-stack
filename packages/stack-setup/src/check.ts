import { isFileMode } from "@mark1russell7/files/mode";
import { partsById, type Fault, type FaultLevel, type Stack } from "@mark1russell7/system-stack";
import {
  DEFAULT_MODE,
  isHttpsUrl,
  isOpenMode,
  isPath,
  isServiceName,
  isUserName,
  isVariableName,
  literalText,
  NAME_FORM,
  PACKAGE_FORM,
  PROGRAM_FORM,
  SHA256_FORM,
  SWAP_MIB_LIMIT,
  UCI_NAME_FORM,
  UCI_TYPE_FORM,
  EXTENSION_FORM,
  GIT_SETTING_FORM,
  GIT_VALUE_FORM,
  gitSettingName,
  isSecretSetting,
  NODE_VERSION_FORM,
  NPM_NAME_FORM,
  NPM_NAME_LENGTH,
  TOOL_ADDRESS_LENGTH,
  VERSION_FORM,
  WINGET_ID_FORM,
  WINGET_VERSION_FORM,
} from "./forms.ts";
import { installAddress, installFormFaults } from "./install.ts";
import {
  hostSystem,
  stepAddress,
  stepPaths,
  stepTexts,
  textParts,
  uciPath,
  writesConfig,
  MANAGER_SYSTEMS,
  STEP_SYSTEMS,
  type Install,
  type Profile,
  type ServiceState,
  type ServiceStep,
  type SetupLayer,
  type SetupText,
  type Step,
  type UciStep,
  type Variable,
} from "./layer.ts";
import { expandSetup, instanceProfileName, parametersOf, valueOf } from "./expand.ts";
import { hostProfiles, profileOrder, profilesBefore, setupHosts } from "./order.ts";
import { tokenRecords } from "./tokens.ts";

// The gate of the setup layer. A gate with no error tells that the script of each host is safe to write:
// each record has its form, each variable is known, no secret is in a place that each user can read, and the needs have no cycle.

/** These are the codes of the faults of a setup layer. */
export const SETUP_CODES: readonly [
  "setup-name",
  "setup-variable-twice",
  "setup-profile-twice",
  "setup-step-twice",
  "setup-part",
  "setup-host",
  "setup-variable",
  "setup-variable-unused",
  "setup-secret-exposed",
  "setup-text",
  "setup-path",
  "setup-path-twice",
  "setup-user-twice",
  "setup-mode",
  "setup-url",
  "setup-sha256",
  "setup-swap-size",
  "setup-archive",
  "setup-program",
  "setup-empty",
  "setup-cycle",
  "setup-install",
  "setup-install-twice",
  "setup-system",
  "setup-system-twice",
  "setup-uci",
  "setup-uci-twice",
  "setup-tool",
  "setup-tool-twice",
  "setup-service-twice",
  "setup-reload",
  "setup-template",
  "setup-template-twice",
  "setup-instance-twice",
  "setup-parameter",
  "setup-parameter-unused",
] = [
  "setup-name",
  "setup-variable-twice",
  "setup-profile-twice",
  "setup-step-twice",
  "setup-part",
  "setup-host",
  "setup-variable",
  "setup-variable-unused",
  "setup-secret-exposed",
  "setup-text",
  "setup-path",
  "setup-path-twice",
  "setup-user-twice",
  "setup-mode",
  "setup-url",
  "setup-sha256",
  "setup-swap-size",
  "setup-archive",
  "setup-program",
  "setup-empty",
  "setup-cycle",
  "setup-install",
  "setup-install-twice",
  "setup-system",
  "setup-system-twice",
  "setup-uci",
  "setup-uci-twice",
  "setup-tool",
  "setup-tool-twice",
  "setup-service-twice",
  "setup-reload",
  "setup-template",
  "setup-template-twice",
  "setup-instance-twice",
  "setup-parameter",
  "setup-parameter-unused",
];

/** A code of a fault of a setup layer. */
export type SetupCode = (typeof SETUP_CODES)[number];

/**
 * A fault of a setup layer. Its field `at` is the place of the fault.
 *
 * - For a step, `at` is the address of the step: the name of its profile, a point and its `id`.
 * - For a profile, `at` is the name of the profile.
 * - For a variable, `at` is `var.` and its name.
 * - For a host with no profile, `at` is the `id` of the host.
 * - For a template, `at` is `template.` and its name. For a step of it, a point and the `id` of the step come after.
 * - For an instance, `at` is `instance.` and its name. A step of its profile has the address of a step.
 */
export interface SetupFault extends Fault {
  readonly code: SetupCode;
  /** The `id` of the host, for a fault of the steps of one host. */
  readonly host?: string | undefined;
}

/** This function gives a list of names for a message, for example `"a", "b"`. */
function names(items: readonly string[]): string {
  return items.map((item) => `"${item}"`).join(", ");
}

/** The writer of the faults of one gate. */
interface Faults {
  readonly list: SetupFault[];
  add(level: FaultLevel, code: SetupCode, at: string, message: string, more?: { readonly other?: string; readonly host?: string }): void;
  error(code: SetupCode, at: string, message: string, more?: { readonly other?: string; readonly host?: string }): void;
}

function faultList(): Faults {
  const list: SetupFault[] = [];
  const add: Faults["add"] = (level, code, at, message, more = {}) => {
    list.push({ level, code, at, message, ...more });
  };
  return { list, add, error: (code, at, message, more) => add("error", code, at, message, more) };
}

/** This function examines the first argument of a command: a literal program. */
function checkProgram(faults: Faults, at: string, label: string, command: readonly SetupText[]): void {
  const first = command[0];
  if (first === undefined) {
    faults.error("setup-program", at, `The ${label} command has no argument.`);
    return;
  }
  const program = literalText(first);
  if (program === undefined || !PROGRAM_FORM.test(program)) {
    faults.error("setup-program", at, `The first argument of the ${label} command is not the name or the path of a program. It is a literal with no "=", and it does not start with "-".`);
  }
}

/** The largest count of the folders that an archive step removes from each path. */
const STRIP_LIMIT = 16;

/** The names in `/opt` that the FHS keeps for the administrator of the host. */
const OPT_NAMES: ReadonlySet<string> = new Set(["bin", "doc", "include", "info", "lib", "man"]);

/** The names in `/usr/local` that the FHS keeps for the programs of the host. */
const LOCAL_NAMES: ReadonlySet<string> = new Set(["bin", "etc", "games", "include", "lib", "lib32", "lib64", "libexec", "libx32", "man", "sbin", "share", "src"]);

/**
 * This function tells if an archive step can replace a folder. The folder is the folder of an app, or a folder in it:
 * `/opt/<name>`, `/srv/<name>` or `/usr/local/<name>`, where the FHS does not keep the name. The function refuses each
 * other folder. A new folder in the place of a folder of the system breaks the host. A gate that cannot read a case does not pass it.
 */
export function isArchiveFolder(path: string): boolean {
  if (!isPath(path)) return false;
  const [first, second, third] = path.split("/").slice(1);
  if (first === "opt") return second !== undefined && !OPT_NAMES.has(second);
  if (first === "srv") return second !== undefined;
  if (first === "usr" && second === "local") return third !== undefined && !LOCAL_NAMES.has(third);
  return false;
}

/** This function examines the names of a UCI step, its sections and the line breaks of its literal texts. */
function checkUci(faults: Faults, at: string, step: UciStep): void {
  if (!UCI_TYPE_FORM.test(step.config)) faults.error("setup-uci", at, `The name of the config "${step.config}" does not have its form: letters, digits, "_" and "-".`);
  if (step.sections.length === 0) faults.add("warning", "setup-empty", at, "The step names no section.");
  const sections = new Set<string>();
  for (const section of step.sections) {
    if (!UCI_NAME_FORM.test(section.name)) faults.error("setup-uci", at, `The name of the section "${section.name}" does not have its form: letters, digits and "_".`);
    if (sections.has(section.name)) faults.error("setup-uci", at, `The step has two sections with the name "${section.name}".`);
    sections.add(section.name);
    if (!UCI_TYPE_FORM.test(section.type)) faults.error("setup-uci", at, `The type "${section.type}" of the section "${section.name}" does not have its form: letters, digits, "_" and "-".`);
    const options = Object.keys(section.options ?? {});
    for (const [name, items] of [...options.map((name) => [name, undefined] as const), ...Object.entries(section.lists ?? {})]) {
      if (!UCI_NAME_FORM.test(name)) faults.error("setup-uci", at, `The name of the option "${name}" of the section "${section.name}" does not have its form: letters, digits and "_".`);
      if (items === undefined) continue;
      if (options.includes(name)) faults.error("setup-uci", at, `The section "${section.name}" has "${name}" as an option and as a list.`);
      if (items.length === 0) faults.error("setup-uci", at, `The list "${name}" of the section "${section.name}" has no item. Remove the list, and the step removes the option.`);
    }
  }
  for (const name of step.reload ?? []) if (!isServiceName(name)) faults.error("setup-name", at, `The name "${name}" does not have the form of the name of a service in /etc/init.d.`);
  const lineBreak = stepTexts(step).some((text) => textParts(text).some((part) => typeof part === "string" && /[\r\n]/.test(part)));
  if (lineBreak) faults.error("setup-uci", at, "A text of the step has a line break. The input of `uci batch` has one command on each line.");
}

/** A step that sets up the tools of a Windows host. */
type ToolStep = Extract<Step, { readonly kind: "winget" | "vscode" | "node" | "npm" | "git" }>;

/** This function tells if a step sets up the tools of a Windows host. */
function isToolStep(step: Step): step is ToolStep {
  return step.kind === "winget" || step.kind === "vscode" || step.kind === "node" || step.kind === "npm" || step.kind === "git";
}

/** One item of a tool step: its name for a message, and its key. Two items of one host with one key set up the same thing. */
interface ToolItem {
  readonly name: string;
  readonly key: string;
}

/** This function gives the items of a tool step. WinGet and VS Code compare an identifier with no case. */
function toolItems(step: ToolStep): ToolItem[] {
  switch (step.kind) {
    case "winget":
      return step.packages.map(({ id }) => ({ name: id, key: `winget ${id.toLowerCase()}` }));
    case "vscode":
      return step.extensions.map(({ name }) => ({ name, key: `vscode ${name.toLowerCase()}` }));
    case "node":
      return step.versions.map((version) => ({ name: version, key: `node ${version}` }));
    case "npm":
      return step.packages.map(({ name }) => ({ name, key: `npm ${step.node ?? "PATH"} ${name}` }));
    case "git":
      return Object.keys(step.settings).map((name) => ({ name, key: `git ${gitSettingName(name)}` }));
  }
}

/** This function examines the names and the versions of a tool step. */
function checkTools(faults: Faults, at: string, step: ToolStep): void {
  const form = (label: string, value: string | undefined, matches: boolean): void => {
    if (value !== undefined && !matches) faults.error("setup-tool", at, `The ${label} ${JSON.stringify(value)} does not have its form.`);
  };
  if (toolItems(step).length === 0) faults.add("warning", "setup-empty", at, "The step names nothing to set up.");
  if (at.length > TOOL_ADDRESS_LENGTH) faults.error("setup-tool", at, `The address of the step has more than ${String(TOOL_ADDRESS_LENGTH)} characters. WinGet limits the id of a resource.`);
  switch (step.kind) {
    case "winget":
      for (const { id, version } of step.packages) {
        form("identifier of the WinGet package", id, WINGET_ID_FORM.test(id));
        form("version of the WinGet package", version, WINGET_VERSION_FORM.test(version ?? ""));
      }
      return;
    case "vscode":
      for (const { name, version } of step.extensions) {
        form("identifier of the extension", name, EXTENSION_FORM.test(name));
        form("version of the extension", version, VERSION_FORM.test(version ?? ""));
      }
      return;
    case "node":
      for (const version of step.versions) form("exact version of Node.js", version, NODE_VERSION_FORM.test(version));
      if (step.default !== undefined && !step.versions.includes(step.default)) faults.error("setup-tool", at, `The default version ${JSON.stringify(step.default)} is not a version of the step.`);
      return;
    case "npm":
      form("exact version of Node.js", step.node, NODE_VERSION_FORM.test(step.node ?? ""));
      for (const { name, version } of step.packages) {
        form("name of the npm package", name, NPM_NAME_FORM.test(name) && name.length <= NPM_NAME_LENGTH);
        form("exact version of the npm package", version, VERSION_FORM.test(version ?? ""));
      }
      return;
    case "git":
      for (const [name, value] of Object.entries(step.settings)) {
        // The messages do not repeat the value, because a value that is refused can be a secret.
        if (isSecretSetting(name, value)) {
          faults.error("setup-secret-exposed", at, "A Git setting of the step can hold a secret: an extra header, a password, a token, an address with a password or a command with one of them. Each user of the file can read it.");
          continue;
        }
        form("name of the Git setting", name, GIT_SETTING_FORM.test(name));
        if (!GIT_VALUE_FORM.test(value)) faults.error("setup-tool", at, `The value of the Git setting ${JSON.stringify(name)} is not one line with no control character.`);
      }
      return;
  }
}

/**
 * This function examines the tool steps of one host together. Two steps cannot set up one thing, and two node steps cannot both set the default version.
 * A `node` step before an `npm` step installs the version of Node.js that the `npm` step names.
 * The `node` step is in the same profile, or in a profile that the setup has before.
 */
function checkHostTools(faults: Faults, layer: SetupLayer, stack: Stack, host: string): void {
  const profiles = hostProfiles(layer, host);
  const before = profilesBefore(profiles, stack);
  const first = new Map<string, string>();
  const claim = (item: ToolItem, at: string): void => {
    const other = first.get(item.key);
    if (other === undefined) first.set(item.key, at);
    else if (other === at) faults.error("setup-tool-twice", at, `The step sets up ${JSON.stringify(item.name)} two times.`, { host });
    else faults.error("setup-tool-twice", at, `The steps "${other}" and "${at}" both set up ${JSON.stringify(item.name)} on the host "${host}".`, { other, host });
  };
  const installs = (steps: readonly Step[], version: string): boolean => steps.some((step) => step.kind === "node" && step.versions.includes(version));
  profiles.forEach((profile, position) => {
    profile.steps.forEach((step, index) => {
      if (!isToolStep(step)) return;
      const at = stepAddress(profile, step);
      for (const item of toolItems(step)) claim(item, at);
      if (step.kind === "node" && step.default !== undefined) claim({ name: "the default version of Node.js", key: "node default" }, at);
      if (step.kind !== "npm" || step.node === undefined) return;
      const node = step.node;
      if (installs(profile.steps.slice(0, index), node) || (before[position] ?? []).some((other) => installs(profiles[other]?.steps ?? [], node))) return;
      faults.error("setup-tool", at, `No node step before this step installs the version "${node}" on the host "${host}". Put it before in the profile, or in a profile whose part this part needs.`, { host });
    });
  });
}

/** This function examines the fields of one step that are not texts. */
function checkStep(faults: Faults, at: string, step: Step): void {
  const mode = (value: string | undefined): void => {
    if (value !== undefined && !isFileMode(value)) faults.error("setup-mode", at, `The mode "${value}" is not a mode in octal, for example "644".`);
  };
  const path = (value: string, label = "path"): void => {
    if (!isPath(value)) faults.error("setup-path", at, `The ${label} "${value}" is not an absolute path of letters, digits and "._@+-", with no "." or ".." segment.`);
  };
  const user = (value: string | undefined, label: string): void => {
    if (value !== undefined && !isUserName(value)) faults.error("setup-name", at, `The ${label} "${value}" does not have the form of the name of a user or of a group.`);
  };
  switch (step.kind) {
    case "package":
      if (step.names.length === 0) faults.add("warning", "setup-empty", at, "The step names no package.");
      for (const name of step.names) if (!PACKAGE_FORM.test(name)) faults.error("setup-name", at, `The name "${name}" does not have the form of the name of a package.`);
      return;
    case "user":
      user(step.name, "user");
      for (const group of step.groups ?? []) user(group, "group");
      if (step.shell !== undefined) path(step.shell, "shell");
      for (const key of step.keys ?? []) {
        if (key.trim() === "" || /[\0\r\n]/.test(key)) faults.error("setup-text", at, "A key is empty, or it has a line break or the character NUL. Each key is one line of `authorized_keys`.");
      }
      return;
    case "file":
      path(step.path);
      mode(step.mode);
      user(step.owner, "owner");
      user(step.group, "group");
      return;
    case "download":
      // The message does not repeat the address: an address with a password would put the password in a log.
      if (!isHttpsUrl(step.url)) faults.error("setup-url", at, "The address is not an HTTPS address with a host name, and with no user and no password.");
      if (!SHA256_FORM.test(step.sha256)) faults.error("setup-sha256", at, "The SHA-256 is not 64 lowercase hexadecimal digits.");
      path(step.path);
      mode(step.mode);
      return;
    case "archive":
      if (!isHttpsUrl(step.url)) faults.error("setup-url", at, "The address is not an HTTPS address with a host name, and with no user and no password.");
      if (!SHA256_FORM.test(step.sha256)) faults.error("setup-sha256", at, "The SHA-256 of the archive is not 64 lowercase hexadecimal digits.");
      if (!SHA256_FORM.test(step.mark.sha256)) faults.error("setup-sha256", at, "The SHA-256 of the mark is not 64 lowercase hexadecimal digits.");
      if (!isArchiveFolder(step.into)) {
        faults.error("setup-archive", at, `The folder "${step.into}" is not the folder of an app: /opt/<name>, /srv/<name> or /usr/local/<name>, where the FHS does not keep the name.`);
      }
      if (!isPath(step.mark.path) || !step.mark.path.startsWith(`${step.into}/`)) faults.error("setup-archive", at, `The mark "${step.mark.path}" is not a path in the folder "${step.into}".`);
      if (step.strip !== undefined && (!Number.isInteger(step.strip) || step.strip < 0 || step.strip > STRIP_LIMIT)) {
        faults.error("setup-archive", at, `The count ${String(step.strip)} of the folders to remove is not a whole number from 0 to ${String(STRIP_LIMIT)}.`);
      }
      return;
    case "swap":
      path(step.path);
      if (!Number.isInteger(step.mib) || step.mib < 1 || step.mib > SWAP_MIB_LIMIT) faults.error("setup-swap-size", at, `The size ${String(step.mib)} MiB is not a whole number from 1 to ${String(SWAP_MIB_LIMIT)}.`);
      return;
    case "service":
      if (!isServiceName(step.name)) faults.error("setup-name", at, `The name "${step.name}" does not have the form of the name of a service, with no ".service".`);
      if (step.unit === undefined && step.state === "unchanged") faults.add("warning", "setup-empty", at, "The step has no unit, and it does not change the state of the service.");
      return;
    case "command":
      checkProgram(faults, at, "run", step.run);
      checkProgram(faults, at, "check", step.check);
      user(step.as, "user");
      return;
    case "uci":
      checkUci(faults, at, step);
      return;
    case "winget":
    case "vscode":
    case "node":
    case "npm":
    case "git":
      checkTools(faults, at, step);
      return;
  }
}

/**
 * This function tells why a sensitive variable cannot be in a text of a step, or gives `undefined` when it can.
 * A secret can be only in a file that no other user can read, or in the input of a command.
 */
function secretPlace(step: Step, input: boolean): string | undefined {
  switch (step.kind) {
    case "file": {
      const mode = step.mode ?? DEFAULT_MODE;
      return isFileMode(mode) && isOpenMode(mode) ? `the mode ${mode} lets each user read the file` : undefined;
    }
    case "service":
      return "each user can read the unit of a service";
    case "command":
      return input ? undefined : "each user can read the arguments of a process";
    case "uci":
      // The script writes each value through a file that only root can read, and it keeps the config at the mode 600.
      return undefined;
    default:
      return "the step has no place for a secret";
  }
}

/** This function examines the texts of a step: the character NUL and the variables. */
function checkTexts(faults: Faults, at: string, step: Step, variables: ReadonlyMap<string, Variable>, used: Set<string>): void {
  let nul = false;
  const texts = stepTexts(step);
  // The input of a command is the last text of the step.
  const inputAt = step.kind === "command" && step.input !== undefined ? texts.length - 1 : -1;
  for (const [index, text] of texts.entries()) {
    for (const part of textParts(text)) {
      if (typeof part === "string") {
        nul ||= part.includes("\0");
        continue;
      }
      used.add(part.$var);
      const variable = variables.get(part.$var);
      if (variable === undefined) {
        faults.error("setup-variable", at, `The step reads the variable "${part.$var}", and the layer has no variable with that name.`);
      } else if (variable.sensitive === true) {
        const place = secretPlace(step, index === inputAt);
        if (place !== undefined) faults.error("setup-secret-exposed", at, `The step has the sensitive variable "${part.$var}", and ${place}.`);
      }
    }
  }
  if (nul) faults.error("setup-text", at, "A text of the step has the character NUL. An argument of the shell cannot hold it.");
}

/** This function examines the steps of each host together: the system, the paths, the users, the UCI sections and the order of the profiles. */
function checkHosts(faults: Faults, layer: SetupLayer, stack: Stack): void {
  for (const host of setupHosts(layer)) {
    const system = hostSystem(layer, host);
    const writers = new Map<string, string>();
    const users = new Map<string, string>();
    const sections = new Map<string, string>();
    const configs = new Map<string, string>();
    const states = new Map<string, readonly [state: ServiceState, at: string]>();
    let swap: string | undefined;
    let fstab: string | undefined;
    const archives: (readonly [folder: string, at: string])[] = [];
    const uciSteps: (readonly [config: string, at: string, whole: boolean])[] = [];
    for (const profile of layer.profiles) {
      if (!profile.hosts.includes(host)) continue;
      for (const step of profile.steps) {
        const at = stepAddress(profile, step);
        if (!STEP_SYSTEMS[step.kind].includes(system)) {
          faults.error("setup-system", at, `A step of the kind "${step.kind}" cannot run on the host "${host}" with the system "${system}".`, { host });
        }
        if (step.kind === "package" && MANAGER_SYSTEMS[step.manager] !== system) {
          faults.error("setup-system", at, `The package manager "${step.manager}" cannot run on the host "${host}" with the system "${system}".`, { host });
        }
        if (step.kind === "command" && system === "openwrt" && step.as !== undefined && step.as !== "root") {
          faults.error("setup-system", at, `The command runs as "${step.as}", and the system "openwrt" of the host "${host}" has no runuser.`, { host });
        }
        if (step.kind === "user" && system === "openwrt" && step.name === "root" && step.keys !== undefined) {
          faults.error("setup-system", at, `The SSH server of the host "${host}" with the system "openwrt" reads the keys of root from /etc/dropbear/authorized_keys. Write them with a "file" step.`, { host });
        }
        if (step.kind === "uci") {
          configs.set(uciPath(step.config), at);
          uciSteps.push([step.config, at, step.whole === true]);
          for (const section of step.sections) {
            const key = `${step.config}.${section.name}`;
            const first = sections.get(key);
            if (first === undefined) sections.set(key, at);
            else if (first !== at) faults.error("setup-uci-twice", at, `The steps "${first}" and "${at}" both set the section "${key}" on the host "${host}".`, { other: first, host });
          }
        }
        for (const path of stepPaths(step, system)) {
          const first = writers.get(path);
          if (first === undefined) writers.set(path, at);
          else faults.error("setup-path-twice", at, `The steps "${first}" and "${at}" both write "${path}" on the host "${host}".`, { other: first, host });
          if (path === "/etc/fstab") fstab ??= at;
        }
        if (step.kind === "swap") swap ??= at;
        // Two steps with different states of one service change the service at each run. A step with the state `unchanged` sets no state.
        const state = step.kind === "service" ? (step.state ?? "running") : "unchanged";
        if (step.kind === "service" && state !== "unchanged") {
          const first = states.get(step.name);
          if (first === undefined) states.set(step.name, [state, at]);
          else if (first[0] !== state) {
            faults.error("setup-service-twice", at, `The step "${first[1]}" sets the service "${step.name}" to "${first[0]}", and the step "${at}" sets it to "${state}" on the host "${host}".`, { other: first[1], host });
          }
        }
        if (step.kind === "archive") archives.push([step.into, at]);
        if (step.kind === "user") {
          const first = users.get(step.name);
          if (first === undefined) users.set(step.name, at);
          else faults.error("setup-user-twice", at, `The steps "${first}" and "${at}" both set up the user "${step.name}" on the host "${host}".`, { other: first, host });
        }
      }
    }
    // An archive step replaces its whole folder. A path of another step in that folder goes away at each change of the archive.
    for (const [folder, archive] of archives) {
      for (const [path, at] of writers) {
        if (at === archive || !path.startsWith(`${folder}/`)) continue;
        faults.error("setup-path-twice", at, `The step "${at}" writes "${path}" in the folder "${folder}" of the archive step "${archive}" on the host "${host}".`, {
          other: archive,
          host,
        });
      }
    }
    // A whole UCI step removes the sections of each other UCI step of its config.
    for (const [config, at, whole] of uciSteps) {
      if (!whole) continue;
      for (const [other, otherAt] of uciSteps) {
        if (other !== config || otherAt === at) continue;
        faults.error("setup-uci-twice", otherAt, `The UCI step "${at}" holds the whole config "${config}", so it removes the sections of the step "${otherAt}" on the host "${host}".`, {
          other: at,
          host,
        });
      }
    }
    // A step that writes the whole file of a config removes the sections of each UCI step of that config.
    for (const [path, uci] of configs) {
      const at = writers.get(path);
      if (at !== undefined) faults.error("setup-path-twice", at, `The step writes "${path}", and the UCI step "${uci}" sets sections of it on the host "${host}".`, { other: uci, host });
    }
    if (swap !== undefined && fstab !== undefined) {
      faults.error("setup-path-twice", fstab, `The step writes "/etc/fstab", and the swap step "${swap}" adds a line to it on the host "${host}".`, { other: swap, host });
    }
    checkHostTools(faults, layer, stack, host);
    for (const cycle of profileOrder(layer, stack, host).cycles) {
      faults.error("setup-cycle", cycle[0] ?? host, `On the host "${host}", the needs of the parts of the profiles ${names(cycle)} make a cycle.`, { host });
    }
  }
}

/** This function examines the steps that a service step reloads on: each one is a `file` or `download` step before it in the profile. */
function checkReload(faults: Faults, at: string, step: ServiceStep, before: readonly Step[]): void {
  const reloadOn = step.reloadOn ?? [];
  const state = step.state ?? "running";
  if (reloadOn.length > 0 && state !== "running") faults.error("setup-reload", at, `The step has the state "${state}", so it does not reload the service. Remove "reloadOn".`);
  for (const id of reloadOn) {
    if (before.some((other) => other.id === id && writesConfig(other))) continue;
    faults.error("setup-reload", at, `The step reloads on "${id}", and no "file" or "download" step before it in the profile has that id.`);
  }
}

/** This function examines a profile and its steps. */
function checkProfile(faults: Faults, profile: Profile, parts: ReadonlyMap<string, unknown>, variables: ReadonlyMap<string, Variable>, used: Set<string>): void {
  if (!NAME_FORM.test(profile.name)) faults.error("setup-name", profile.name, `The name of the profile "${profile.name}" does not have the form of a name: letters, digits, "_" and "-".`);
  if (!parts.has(profile.part)) faults.error("setup-part", profile.name, `The part "${profile.part}" of the profile is not a part of the stack.`);
  if (profile.hosts.length === 0) faults.error("setup-host", profile.name, "The profile names no host.");
  for (const host of profile.hosts) if (!parts.has(host)) faults.error("setup-host", profile.name, `The host "${host}" of the profile is not a part of the stack.`, { host });
  if (profile.steps.length === 0) faults.add("warning", "setup-empty", profile.name, "The profile has no step.");
  const ids = new Set<string>();
  for (const [index, step] of profile.steps.entries()) {
    const at = stepAddress(profile, step);
    if (!NAME_FORM.test(step.id)) faults.error("setup-name", at, `The id of the step "${step.id}" does not have the form of a name: letters, digits, "_" and "-".`);
    if (ids.has(step.id)) faults.error("setup-step-twice", at, `The profile "${profile.name}" has two steps with the id "${step.id}".`);
    ids.add(step.id);
    checkStep(faults, at, step);
    checkTexts(faults, at, step, variables, used);
    if (step.kind === "service") checkReload(faults, at, step, profile.steps.slice(0, index));
  }
}

/** This function examines the install records: the host, the form of each field and the variable of the root password. */
function checkInstalls(faults: Faults, installs: readonly Install[], parts: ReadonlyMap<string, unknown>, variables: ReadonlyMap<string, Variable>, used: Set<string>): void {
  const hosts = new Set<string>();
  for (const install of installs) {
    const at = installAddress(install);
    if (hosts.has(install.host)) faults.error("setup-install-twice", at, `The layer has two install records for the host "${install.host}".`, { host: install.host });
    hosts.add(install.host);
    if (!parts.has(install.host)) faults.error("setup-host", at, `The host "${install.host}" of the install record is not a part of the stack.`, { host: install.host });
    for (const message of installFormFaults(install)) faults.error("setup-install", at, message, { host: install.host });
    const name = install.rootPasswordHash.$var;
    used.add(name);
    const variable = variables.get(name);
    if (variable === undefined) faults.error("setup-variable", at, `The install record reads the variable "${name}", and the layer has no variable with that name.`, { host: install.host });
    else if (variable.sensitive !== true) faults.error("setup-secret-exposed", at, `The variable "${name}" holds the hash of the root password, and it is not sensitive.`, { host: install.host });
  }
}

/** This function examines the system records: the host, a second record of one host, and the install record of the host. */
function checkSystems(faults: Faults, layer: SetupLayer, parts: ReadonlyMap<string, unknown>): void {
  const hosts = new Set<string>();
  for (const record of layer.systems ?? []) {
    const at = `system.${record.host}`;
    if (hosts.has(record.host)) faults.error("setup-system-twice", at, `The layer has two system records for the host "${record.host}".`, { host: record.host });
    hosts.add(record.host);
    if (!parts.has(record.host)) faults.error("setup-host", at, `The host "${record.host}" of the system record is not a part of the stack.`, { host: record.host });
    const install = layer.installs?.find((item) => item.host === record.host);
    // Each installer of an install record gives a system like Debian.
    if (install !== undefined && record.system !== "debian") {
      faults.error("setup-system", at, `The host "${record.host}" has an install record of "${install.system}", and its system record is "${record.system}".`, { host: record.host });
    }
  }
}

/** This function examines the templates: their names, their parameters, and the parameters that the steps read. */
function checkTemplates(faults: Faults, layer: SetupLayer): void {
  const templates = new Set<string>();
  const inUse = new Set((layer.instances ?? []).flatMap((instance) => instance.templates));
  for (const template of layer.templates ?? []) {
    const at = `template.${template.name}`;
    if (!NAME_FORM.test(template.name)) faults.error("setup-name", at, `The name of the template "${template.name}" does not have the form of a name: letters, digits, "_" and "-".`);
    if (templates.has(template.name)) faults.error("setup-template-twice", at, `The layer has two templates with the name "${template.name}".`);
    templates.add(template.name);
    const parameters = new Set<string>();
    for (const { name } of template.parameters) {
      if (!NAME_FORM.test(name)) faults.error("setup-name", at, `The name of the parameter "${name}" does not have the form of a name: letters, digits, "_" and "-".`);
      if (parameters.has(name)) faults.error("setup-parameter", at, `The template has two parameters with the name "${name}".`);
      parameters.add(name);
    }
    for (const step of template.steps) {
      for (const name of parametersOf(step)) {
        if (!parameters.has(name)) faults.error("setup-parameter", `${at}.${step.id}`, `The step reads the parameter "${name}", and the template has no parameter with that name.`);
      }
    }
    const read = new Set(parametersOf(template.steps));
    for (const name of parameters) if (!read.has(name)) faults.add("warning", "setup-parameter-unused", at, `No step of the template reads the parameter "${name}".`);
    if (!inUse.has(template.name)) faults.add("warning", "setup-empty", at, "No instance has the template, so the gate does not examine its steps.");
  }
}

/** This function examines the instances: their names, their templates and their values. The gate then examines the profile of each instance. */
function checkInstances(faults: Faults, layer: SetupLayer): void {
  const instances = new Set<string>();
  for (const instance of layer.instances ?? []) {
    const at = `instance.${instance.name}`;
    if (!NAME_FORM.test(instance.name)) faults.error("setup-name", at, `The name of the instance "${instance.name}" does not have the form of a name: letters, digits, "_" and "-".`);
    if (instances.has(instance.name)) faults.error("setup-instance-twice", at, `The layer has two instances with the name "${instance.name}".`);
    instances.add(instance.name);
    if (instance.templates.length === 0) faults.add("warning", "setup-empty", at, "The instance names no template.");
    const wanted = new Set<string>();
    let known = true;
    for (const name of new Set(instance.templates)) {
      const template = layer.templates?.find((item) => item.name === name);
      if (template === undefined) {
        known = false;
        faults.error("setup-template", at, `The instance names the template "${name}", and the layer has no template with that name.`);
        continue;
      }
      for (const parameter of template.parameters) {
        wanted.add(parameter.name);
        if (valueOf(instance, parameter.name) !== undefined) continue;
        faults.error("setup-parameter", at, `The instance has no value for the parameter "${parameter.name}" of the template "${name}", so the profile "${instanceProfileName(template, instance)}" is not there.`);
      }
    }
    // With a template that the layer does not have, a value can be for a parameter of that template.
    if (!known) continue;
    // The message does not repeat the value.
    for (const name of Object.keys(instance.values)) if (!wanted.has(name)) faults.error("setup-parameter", at, `The instance has a value for "${name}", and no template of it has a parameter with that name.`);
  }
}

/**
 * This function gives each fault of a setup layer for a stack. A list with no error tells that the gate passes.
 *
 * The errors:
 * - `setup-name`: the name of a profile, a variable, a user, a group, a service or a package does not have its form. Or the `id` of a step does not have its form.
 * - `setup-variable-twice`, `setup-profile-twice`, `setup-step-twice`: two records have one name.
 * - `setup-part`: the part of a profile is not a part of the stack.
 * - `setup-host`: a profile names no host, or a profile or an install record names a host that is not a part of the stack.
 * - `setup-variable`: a text reads a variable that the layer does not have.
 * - `setup-secret-exposed`: a sensitive variable is in a unit, in the arguments of a command, or in a file that each user can read. Or a record holds a token or a private key. Or a Git setting can hold a secret. Or the variable of a root password hash is not sensitive.
 * - `setup-text`: a text has the character NUL, or a key is not one line.
 * - `setup-path`: a path is not an absolute path of the safe characters.
 * - `setup-path-twice`: two steps of one host write one path, or a step writes a path in the folder of an archive step.
 * - `setup-user-twice`: two steps of one host set up one user.
 * - `setup-mode`, `setup-url`, `setup-sha256`, `setup-swap-size`: a mode, an address, a SHA-256 or a size does not have its form.
 * - `setup-archive`: the folder of an archive is not the folder of an app, or its mark or its count to strip is not correct.
 * - `setup-program`: a command is empty, or its first argument is not a literal program.
 * - `setup-cycle`: the needs of the parts of the profiles of one host make a cycle.
 * - `setup-install`: a field of an install record does not have its form.
 * - `setup-install-twice`: the layer has two install records for one host.
 * - `setup-system`: a step, a package manager or the keys of root cannot operate on the system of its host. Or the system record of a host does not agree with its install record.
 * - `setup-system-twice`: the layer has two system records for one host.
 * - `setup-uci`: a name of a UCI step does not have its form, a list has no item, or a literal text has a line break.
 * - `setup-uci-twice`: two UCI steps of one host set one section, or a whole UCI step and another UCI step have one config.
 * - `setup-tool`: a name or a version of a tool step does not have its form. Or no `node` step before an `npm` step installs its version of Node.js.
 * - `setup-tool-twice`: two items of the tool steps of one host set up the same thing.
 * - `setup-service-twice`: two service steps of one host set one service to different states.
 * - `setup-reload`: a service step reloads on a step that is not a `file` or `download` step before it, or its state is not `running`.
 * - `setup-template`: an instance names a template that the layer does not have.
 * - `setup-template-twice`, `setup-instance-twice`: two templates or two instances have one name.
 * - `setup-parameter`: a step reads a parameter that its template does not have, or a template has one parameter two times. Or an instance has no value for a parameter, or a value that no template of it reads.
 *
 * A record with a token stops the gate at once. The result then has only the faults `setup-secret-exposed` of these records, because the message of a different fault can repeat a text of the record.
 *
 * The gate examines the profile of each instance as each other profile. Thus a value that breaks a form is a fault at the address of the step.
 *
 * The warnings:
 * - `setup-variable-unused`: no step reads a variable.
 * - `setup-parameter-unused`: no step of a template reads a parameter.
 * - `setup-empty`: a profile has no step, a package step names no package, a UCI step names no section, or a tool step names nothing. Or a template has no instance, or an instance names no template. Or a service step has no unit and the state `unchanged`.
 *
 * @param layer - The setup layer.
 * @param stack - The stack. Its parts and their needs give the hosts and the order.
 * @returns The faults.
 */
export function checkSetup(layer: SetupLayer, stack: Stack): SetupFault[] {
  const faults = faultList();
  for (const { at, labels } of tokenRecords(layer)) {
    faults.error("setup-secret-exposed", at, `The record holds ${labels.join(" and ")}. The files of the setup are plain text. Remove the secret from the record. If the record was in a repository, make a new secret.`);
  }
  if (faults.list.length > 0) return faults.list;
  checkTemplates(faults, layer);
  checkInstances(faults, layer);
  checkPlain(faults, expandSetup(layer), stack);
  return faults.list;
}

/** This function examines a layer with no template and no instance. */
function checkPlain(faults: Faults, layer: SetupLayer, stack: Stack): void {
  const parts = partsById(stack);
  const variables = new Map<string, Variable>();
  for (const variable of layer.variables ?? []) {
    const at = `var.${variable.name}`;
    if (!isVariableName(variable.name)) faults.error("setup-name", at, `The name "${variable.name}" does not have the form of a variable: capital letters, digits and "_", with a letter first, and not a name of the shell.`);
    if (variables.has(variable.name)) faults.error("setup-variable-twice", at, `The layer has two variables with the name "${variable.name}".`);
    else variables.set(variable.name, variable);
  }
  const used = new Set<string>();
  const profiles = new Set<string>();
  for (const profile of layer.profiles) {
    if (profiles.has(profile.name)) faults.error("setup-profile-twice", profile.name, `The layer has two profiles with the name "${profile.name}".`);
    profiles.add(profile.name);
    checkProfile(faults, profile, parts, variables, used);
  }
  checkInstalls(faults, layer.installs ?? [], parts, variables, used);
  checkSystems(faults, layer, parts);
  for (const variable of variables.values()) {
    if (!used.has(variable.name)) faults.add("warning", "setup-variable-unused", `var.${variable.name}`, `No step reads the variable "${variable.name}".`);
  }
  checkHosts(faults, layer, stack);
}

/** This function tells if a list of faults has an error. */
export function hasSetupError(faults: readonly SetupFault[]): boolean {
  return faults.some((fault) => fault.level === "error");
}
