
// The records of the setup add-on. They are one layer of a stack, with the key `setup/1` in `Stack.layers`.
// Each record tells a step of the setup inside a host: a package, a user, a file, a download, an archive, a swap file, a service,
// a command, the sections of a UCI config of OpenWrt, or the tools of a Windows host.
// The add-on knows no provider and no cloud. The host is a part of the stack, and the steps are data.

/** The name of the format of a setup layer. It is the key of the layer in `Stack.layers`. */
export const SETUP_SCHEMA = "setup/1";

/** A value that the script reads from its environment at its start, for example a key. No record holds its value. */
export interface VariableRead {
  /** The name of a variable of the layer. */
  readonly $var: string;
}

/**
 * A text of a step.
 *
 * - A string is literal. The script quotes it, so the shell expands nothing in it.
 * - `{ "$var": "NAME" }` is the value of a variable of the layer, from the environment when the script runs.
 * - A list joins its parts into one text, for example `["token=", { "$var": "TOKEN" }, "\n"]`.
 */
export type SetupText = string | VariableRead | readonly (string | VariableRead)[];

/** A variable of the layer. A person or a program gives its value in the environment of the script. A variable has no default. */
export interface Variable {
  /** The name: capital letters, digits and `_`, with a letter first. The script itself uses only lowercase names. */
  readonly name: string;
  /**
   * `true`: the value is a secret. The gate refuses it in a file that each user can read, in a unit of a service and in the
   * arguments of a command. The input of a command can hold it.
   */
  readonly sensitive?: boolean | undefined;
  readonly description?: string | undefined;
}

/** The fields of each step. */
interface StepBase {
  /** The name of the step in its profile. The address of a step is the name of the profile, a point and this name. */
  readonly id: string;
  readonly description?: string | undefined;
}

/** Packages of the system package manager. The step installs each package that is not installed. */
export interface PackageStep extends StepBase {
  readonly kind: "package";
  /**
   * The package manager.
   *
   * - `apt`: the packages of Debian. Only a host with the system `debian` can have it.
   * - `openwrt`: the packages of OpenWrt. Only a host with the system `openwrt` can have it. The script uses `apk` when the host
   *   has it (OpenWrt 25.12 and later), and `opkg` on each other host (OpenWrt 24.10 and before).
   */
  readonly manager: PackageManager;
  /** The names of the packages. */
  readonly names: readonly string[];
}

/** The package managers of a package step. */
export const PACKAGE_MANAGERS: readonly ["apt", "openwrt"] = ["apt", "openwrt"];

/** A package manager of a package step. */
export type PackageManager = (typeof PACKAGE_MANAGERS)[number];

/** The system of the host of each package manager. */
export const MANAGER_SYSTEMS: { readonly [M in PackageManager]: HostSystem } = { apt: "debian", openwrt: "openwrt" };

/**
 * A user account of the host.
 *
 * - On `debian`, the step uses `useradd` and `usermod`.
 * - On `openwrt`, which has no such program, the step writes `/etc/passwd`, `/etc/group` and `/etc/shadow`. The new user has no password.
 */
export interface UserStep extends StepBase {
  readonly kind: "user";
  /** The login name. */
  readonly name: string;
  /** The extra groups of the user. Each group exists before the step. The step adds the user to each group, and removes none. */
  readonly groups?: readonly string[] | undefined;
  /** The login shell. The default is `/bin/bash` on `debian`, and `/bin/ash` on `openwrt`. */
  readonly shell?: string | undefined;
  /**
   * The public SSH keys, each one a line of `authorized_keys`. The step writes the file with these keys only.
   * With no field, the step does not change the file. On `openwrt`, the user `root` cannot have this field: its keys are in `/etc/dropbear`.
   */
  readonly keys?: readonly string[] | undefined;
}

/** A file with a text. The step writes the file when its text, its mode or its owner is different. */
export interface FileStep extends StepBase {
  readonly kind: "file";
  /** The absolute path. */
  readonly path: string;
  /** The text of the file. */
  readonly text: SetupText;
  /** The mode in octal, for example `644`. The default is `644`. */
  readonly mode?: string | undefined;
  /** The user that owns the file. The default is `root`. */
  readonly owner?: string | undefined;
  /** The group that owns the file. The default is `root`. */
  readonly group?: string | undefined;
}

/** A file from an HTTPS address, with its checksum. The step keeps a file only when its SHA-256 agrees. */
export interface DownloadStep extends StepBase {
  readonly kind: "download";
  /** The HTTPS address of the file. */
  readonly url: string;
  /** The SHA-256 of the file, as 64 lowercase hexadecimal digits. */
  readonly sha256: string;
  /** The absolute path. */
  readonly path: string;
  /** The mode in octal. The default is `644`. */
  readonly mode?: string | undefined;
}

/** A file of an archive that tells which archive is in the folder. */
export interface ArchiveMark {
  /** The absolute path of the file, in the folder of the archive. */
  readonly path: string;
  /** The SHA-256 of the file in the archive, as 64 lowercase hexadecimal digits. */
  readonly sha256: string;
}

/**
 * An archive from an HTTPS address, with its checksum, in a folder that root owns. The step extracts the archive into a new
 * folder. Then it puts the new folder in the place of the old folder. A process that runs a program of the old folder keeps it.
 */
export interface ArchiveStep extends StepBase {
  readonly kind: "archive";
  /** The HTTPS address of the archive, for example a `.tar.xz` file. `tar` reads the compression from the file. */
  readonly url: string;
  /** The SHA-256 of the archive, as 64 lowercase hexadecimal digits. */
  readonly sha256: string;
  /** The absolute path of the folder, two or more segments deep, for example `/opt/node`. It is not a folder of the system. */
  readonly into: string;
  /** The count of the first folders of each path in the archive that the step removes, from 0 to 16. The default is 0. */
  readonly strip?: number | undefined;
  /** The file whose SHA-256 tells that the folder has the archive. The step does not keep the archive itself. */
  readonly mark: ArchiveMark;
}

/** A swap file. The step makes the file, turns it on and adds it to `/etc/fstab`. */
export interface SwapStep extends StepBase {
  readonly kind: "swap";
  /** The absolute path. */
  readonly path: string;
  /** The size in MiB, from 1 to 65536. */
  readonly mib: number;
}

/**
 * The states of a service step.
 *
 * - `running`: the service is enabled, so it starts at each boot. It also operates after the step.
 * - `stopped`: the service is disabled, and it does not operate.
 * - `unchanged`: the step does not change the state. It only writes the unit.
 */
export const SERVICE_STATES: readonly ["running", "stopped", "unchanged"] = ["running", "stopped", "unchanged"];

/** A state of a service step. */
export type ServiceState = (typeof SERVICE_STATES)[number];

/**
 * A service. The step writes its unit when the step has one. Then it sets the state of the service.
 *
 * - On `debian`, it is a service of systemd, with its unit in `/etc/systemd/system`.
 * - On `openwrt`, it is a service of procd, with its init script in `/etc/init.d`.
 *
 * A step with no unit operates on a service that is on the host, for example the service of a package.
 * The script fails when the host does not have the service.
 */
export interface ServiceStep extends StepBase {
  readonly kind: "service";
  /** The name of the unit with no `.service`, for example `example-runtime`. On `openwrt`, it is the name of the init script. */
  readonly name: string;
  /**
   * The text of the unit file. On `openwrt`, it is the text of the init script, which has the mode 755.
   * Each user can read a unit, so it reads no secret. With no unit, the step writes no file.
   */
  readonly unit?: SetupText | undefined;
  /** The state of the service after the step. The default is `running`. */
  readonly state?: ServiceState | undefined;
  /**
   * The `id` of each `file` or `download` step that writes a config of the service. The steps are in the same profile, before this step.
   * After a change of one of these files, the step reloads the service. A new unit restarts the service, so it needs no reload.
   *
   * - On `debian`, the reload is `systemctl reload-or-restart`. Thus a unit with no `ExecReload` restarts.
   * - On `openwrt`, the reload is the command `reload` of the init script.
   */
  readonly reloadOn?: readonly string[] | undefined;
}

/**
 * A command with its check. The step starts `run` only when `check` fails, and then `check` must pass.
 * Each command is a list of arguments, with no shell. The first argument is a literal program.
 */
export interface CommandStep extends StepBase {
  readonly kind: "command";
  /** The command that makes the change. */
  readonly run: readonly SetupText[];
  /** The command that tells if the change is there: exit code 0 tells that it is. */
  readonly check: readonly SetupText[];
  /** The user of the two commands. The default is `root`. */
  readonly as?: string | undefined;
  /**
   * The text that the command `run` reads on its standard input. The check gets no input. A sensitive variable can be in this
   * text, because other users cannot read the input of a process.
   */
  readonly input?: SetupText | undefined;
}

/**
 * A section of a UCI config, with a name. The step makes the section exactly this record: its type, its options and its lists.
 * The step removes each other option of the section. It does not change the other sections of the config.
 */
export interface UciSection {
  /** The name of the section: letters, digits and `_`. The step finds the section by its name, so a section with no name is not a record. */
  readonly name: string;
  /** The type of the section, for example `interface` or `wifi-iface`. */
  readonly type: string;
  /** The options with one text each, by name. A name has letters, digits and `_`. */
  readonly options?: Readonly<Record<string, SetupText>> | undefined;
  /** The options with a list of texts, by name. Each list has one item or more, in order. */
  readonly lists?: Readonly<Record<string, readonly SetupText[]>> | undefined;
}

/**
 * The sections of one UCI config of OpenWrt, in the file `/etc/config/<config>`. The step changes only the sections that are
 * different. Then it commits the config and reloads each service of `reload`. A text of the step can read a sensitive
 * variable. The step writes it through the input of `uci batch`, and it keeps the config at the mode 600.
 *
 * The check reads each option with `uci show`. It does not tell a list of one item from an option with the same text.
 */
export interface UciStep extends StepBase {
  readonly kind: "uci";
  /** The name of the config, for example `network`: letters, digits, `_` and `-`. */
  readonly config: string;
  /** The sections, each with its own name. */
  readonly sections: readonly UciSection[];
  /** The services in `/etc/init.d` that the step reloads after a change, for example `network`. */
  readonly reload?: readonly string[] | undefined;
  /**
   * When it is `true`, the config has only the sections of the step. The step removes each other section, also a section with no name.
   * Thus the step replaces the sections of the image, for example the zones of the firewall. The default is `false`.
   */
  readonly whole?: boolean | undefined;
}

/** A package of the WinGet source `winget`. */
export interface WingetPackage {
  /** The identifier of the package, for example `Git.Git`. */
  readonly id: string;
  /**
   * The version. With no field, each installed version is correct. WinGet replaces an installed version that is different, also a newer one.
   * Thus give no version to a program that updates itself.
   */
  readonly version?: string | undefined;
}

/** Packages of WinGet on a Windows host. The step installs each package that is not installed. */
export interface WingetStep extends StepBase {
  readonly kind: "winget";
  readonly packages: readonly WingetPackage[];
}

/** An extension of VS Code. */
export interface VscodeExtension {
  /** The identifier of the extension: its publisher, a point and its name, for example `ms-python.python`. */
  readonly name: string;
  /** The version. With no field, each installed version is correct. */
  readonly version?: string | undefined;
}

/** Extensions of VS Code on a Windows host. VS Code must be there before the step, for example from a `winget` step. */
export interface VscodeStep extends StepBase {
  readonly kind: "vscode";
  readonly extensions: readonly VscodeExtension[];
}

/** Versions of Node.js on a Windows host. The step installs them with `fnm`, which must be there before the step: the WinGet package `Schniz.fnm`. */
export interface NodeStep extends StepBase {
  readonly kind: "node";
  /** The exact versions, for example `24.21.0`. */
  readonly versions: readonly string[];
  /** The default version of `fnm`, one of the versions of the step. With no field, the step does not change the default. */
  readonly default?: string | undefined;
}

/** A global package of npm. */
export interface NpmPackage {
  /** The name, for example `pnpm` or `@example/tool`. */
  readonly name: string;
  /** The exact version. With no field, each installed version is correct. */
  readonly version?: string | undefined;
}

/** Global packages of npm on a Windows host. */
export interface NpmStep extends StepBase {
  readonly kind: "npm";
  readonly packages: readonly NpmPackage[];
  /**
   * The exact version of Node.js that gets the packages. Each version of `fnm` has its own global packages.
   * A `node` step before this step must install the version. With no field, the step uses the npm of the `PATH`.
   */
  readonly node?: string | undefined;
}

/** Global settings of Git on a Windows host. Each setting gets one value. */
export interface GitStep extends StepBase {
  readonly kind: "git";
  /** The values, by the name of the setting, for example `{ "init.defaultBranch": "main" }`. No value is a secret. */
  readonly settings: Readonly<Record<string, string>>;
}

/** A step of the setup. */
export type Step = PackageStep | UserStep | FileStep | DownloadStep | ArchiveStep | SwapStep | ServiceStep | CommandStep | UciStep | WingetStep | VscodeStep | NodeStep | NpmStep | GitStep;

/** The kinds of a step. */
export const STEP_KINDS: readonly ["package", "user", "file", "download", "archive", "swap", "service", "command", "uci", "winget", "vscode", "node", "npm", "git"] = [
  "package",
  "user",
  "file",
  "download",
  "archive",
  "swap",
  "service",
  "command",
  "uci",
  "winget",
  "vscode",
  "node",
  "npm",
  "git",
];

/** A kind of a step. */
export type StepKind = Step["kind"];

/**
 * The systems of a host. `setupScript` writes the setup of `debian` and `openwrt`, and `wingetConfiguration` writes the setup of `windows`.
 *
 * - `debian`: Debian, Proxmox VE, Ubuntu or a system like them, with `apt`, `systemd` and the GNU tools.
 * - `openwrt`: OpenWrt, with `uci`, `procd` and the tools of BusyBox. It has no `apt`, no `systemd` and no `runuser`.
 * - `windows`: Windows 10 or 11 with WinGet. It has no script, but a configuration file of WinGet.
 */
export const HOST_SYSTEMS: readonly ["debian", "openwrt", "windows"] = ["debian", "openwrt", "windows"];

/** A system of a host. */
export type HostSystem = (typeof HOST_SYSTEMS)[number];

/** The systems that each kind of a step can operate on. A kind operates only where the host has its tools. */
export const STEP_SYSTEMS: { readonly [K in StepKind]: readonly HostSystem[] } = {
  package: ["debian", "openwrt"],
  user: ["debian", "openwrt"],
  file: ["debian", "openwrt"],
  download: ["debian"],
  archive: ["debian"],
  swap: ["debian"],
  service: ["debian", "openwrt"],
  command: ["debian", "openwrt"],
  uci: ["openwrt"],
  winget: ["windows"],
  vscode: ["windows"],
  node: ["windows"],
  npm: ["windows"],
  git: ["windows"],
};

/** The system of one host. A host with no system record has the system `debian`. */
export interface SystemRecord {
  /** The `id` of the host part of the stack. A host has one system record or none. */
  readonly host: string;
  readonly system: HostSystem;
}

/** The systems that an install record knows, each with its installer. */
export const INSTALL_SYSTEMS: readonly ["proxmox-ve", "debian"] = ["proxmox-ve", "debian"];

/** A system of an install record. */
export type InstallSystem = (typeof INSTALL_SYSTEMS)[number];

/** The network of a host at its install: an address from DHCP, or a static address. */
export type InstallNetwork =
  | { readonly source: "dhcp" }
  | {
      readonly source: "static";
      /** The address and the length of its prefix, for example `192.0.2.10/24`. */
      readonly cidr: string;
      /** The address of the gateway. */
      readonly gateway: string;
      /** The address of the DNS server. */
      readonly dns: string;
      /** The udev properties of the network interface, for example `{ "ID_NET_NAME_PATH": "enp5s0" }`. Only Proxmox VE reads it. */
      readonly nic?: Readonly<Record<string, string>> | undefined;
    };

/** The fields of each install record. */
interface InstallBase {
  /** The `id` of the host part of the stack. A host has one install record or none. */
  readonly host: string;
  /** The host name: one label of RFC 1123, in lowercase. */
  readonly hostname: string;
  /** The DNS domain of the host, for example `home.arpa`. The full name is the host name, a point and the domain. */
  readonly domain: string;
  /** The time zone, a name of the IANA database, for example `America/New_York` or `UTC`. */
  readonly timezone: string;
  /** The keyboard layout, an XKB layout with no variant, for example `us` or `de`. */
  readonly keyboard: string;
  /** The country, two lowercase letters of ISO 3166-1, for example `us`. */
  readonly country: string;
  /** The crypt(3) hash of the root password, from a sensitive variable of the layer. Make it with `mkpasswd` or `openssl passwd -6`. */
  readonly rootPasswordHash: VariableRead;
  /** The public SSH keys of root, each one a line of `authorized_keys`. The setup script logs in with one of them. */
  readonly keys?: readonly string[] | undefined;
  readonly network: InstallNetwork;
}

/**
 * The disks that the installer of Proxmox VE erases: a list of kernel names, or a filter of udev properties.
 * A kernel name, for example `nvme0n1`, can change between boots on a host with two or more disks of one kind. A filter on `ID_PATH` (the slot) does not change.
 */
export type InstallDisks = { readonly names: readonly string[] } | { readonly filter: Readonly<Record<string, string>>; readonly match?: "any" | "all" | undefined };

/** The install of Proxmox VE with its automatic installer. The writer gives `answer.toml`. */
export interface ProxmoxInstall extends InstallBase {
  readonly system: "proxmox-ve";
  /** The disks that the installer erases. Each other disk keeps its data. */
  readonly disks: InstallDisks;
  /** The file system of the root disk. */
  readonly filesystem: "ext4" | "xfs" | "zfs" | "btrfs";
  /** The level of RAID, only for `zfs` and `btrfs`. */
  readonly raid?: "raid0" | "raid1" | "raid10" | "raidz-1" | "raidz-2" | "raidz-3" | undefined;
  /** The size in GiB of the part of each disk that the installer uses. With no field, it uses each disk to its end. */
  readonly hdsize?: number | undefined;
  /** The address that gets the mail of the system, for example `root@localhost`. */
  readonly mailto: string;
}

/** The install of Debian with its installer and a preseed file. The writer gives `preseed.cfg`. */
export interface DebianInstall extends InstallBase {
  readonly system: "debian";
  /** The device that the installer erases, for example `/dev/nvme0n1` or a path in `/dev/disk/by-path/`. Each other disk keeps its data. */
  readonly disk: string;
  /** The partitions: one root partition (`regular`), or a volume group of LVM (`lvm`). */
  readonly partitioning: "regular" | "lvm";
  /** The locale, for example `en_US.UTF-8`. */
  readonly locale: string;
}

/** The install of the system of one host. */
export type Install = ProxmoxInstall | DebianInstall;

/**
 * The setup of one part of the stack on its hosts, as steps in order.
 * The setup of a host has the steps of each profile of the host. A profile comes after each profile whose part its part needs.
 */
export interface Profile {
  /** The name of the profile. */
  readonly name: string;
  /** The `id` of the part of the stack that the steps set up, for example a runtime. */
  readonly part: string;
  /** The `id` of each host part that runs the steps. A host can be the part itself. */
  readonly hosts: readonly string[];
  /** The steps, in order. */
  readonly steps: readonly Step[];
}

/** A read of a parameter in a template. The value of the instance takes its place, before the script exists. */
export interface ParameterRead {
  /** The name of a parameter of the template. */
  readonly $param: string;
}

/** Some parts that make one string in a template, for example `{ "$text": ["vm", { "$param": "vmid" }, "-nightly"] }`. */
export interface ParameterText {
  readonly $text: readonly (string | ParameterRead)[];
}

/** A field of a step in a template. Each string of the field can also be a read of a parameter, or a text with such reads. */
export type Parametric<T> = T extends string
  ? string extends T
    ? T | ParameterRead | ParameterText
    : T
  : T extends readonly (infer Item)[]
    ? readonly Parametric<Item>[]
    : T extends object
      ? { readonly [Key in keyof T]: Parametric<T[Key]> }
      : T;

/** A step of a template. Its `id` is a plain string, so each instance has the same step names. A number and a flag have no parameter. */
export type TemplateStep<S extends Step = Step> = S extends Step ? { readonly [Key in keyof S]: Key extends "id" | "kind" | "description" ? S[Key] : Parametric<S[Key]> } : never;

/** A parameter of a template. Each instance of the template gives its value. A parameter has no default. */
export interface Parameter {
  /** The name: letters, digits, `_` and `-`. */
  readonly name: string;
  readonly description?: string | undefined;
}

/**
 * A profile with parameters and with no host. Each instance of the template makes one profile, so two machines of one kind need no copy
 * of the steps.
 */
export interface Template {
  /** The name of the template. The name of the profile of an instance is this name, `-` and the name of the instance. */
  readonly name: string;
  /** The `id` of the part of the stack that the steps set up. An instance can name a different part. */
  readonly part: string;
  readonly parameters: readonly Parameter[];
  /** The steps, in order. */
  readonly steps: readonly TemplateStep[];
}

/**
 * One use of one or more templates: the hosts that run the steps, and the values of the parameters. Two instances can have the same host,
 * for example two virtual machines on one hypervisor.
 */
export interface Instance {
  /** The name of the instance. */
  readonly name: string;
  /** The names of the templates. Where the needs give no order, the profiles of the instance have this order. */
  readonly templates: readonly string[];
  /** The `id` of each host part that runs the steps. */
  readonly hosts: readonly string[];
  /** The part that the profiles of the instance set up, in place of the part of each template. */
  readonly part?: string | undefined;
  /**
   * The value of each parameter of the templates, by its name. A value is a literal that the script holds, so it is not a secret.
   * For a secret, a template reads a variable. The value of a parameter can be the name of that variable.
   */
  readonly values: Readonly<Record<string, string>>;
}

/** The setup layer of a stack. */
export interface SetupLayer {
  readonly schema: typeof SETUP_SCHEMA;
  readonly variables?: readonly Variable[] | undefined;
  readonly profiles: readonly Profile[];
  /** The install of the system of each host, before its setup. A host has one install record or none. */
  readonly installs?: readonly Install[] | undefined;
  /** The system of each host that does not have the system `debian`. A host has one system record or none. */
  readonly systems?: readonly SystemRecord[] | undefined;
  /** The profiles with parameters. Only an instance puts the steps of a template on a host. */
  readonly templates?: readonly Template[] | undefined;
  /** The instances of the templates. `expandSetup` makes their profiles. */
  readonly instances?: readonly Instance[] | undefined;
}

/** This function gives the system of a host: the system of its first system record, or `debian`. */
export function hostSystem(layer: SetupLayer, host: string): HostSystem {
  return layer.systems?.find((record) => record.host === host)?.system ?? "debian";
}

/** This function gives the address of a step: the name of its profile, a point and its `id`. */
export function stepAddress(profile: Profile, step: Step): string {
  return `${profile.name}.${step.id}`;
}

/** This function tells if a value is a variable read: an object with a text field `$var` that is not a list. */
export function isVariableRead(value: unknown): value is VariableRead {
  return typeof value === "object" && value !== null && !Array.isArray(value) && typeof (value as { readonly $var?: unknown }).$var === "string";
}

/** This function gives the parts of a text: each string and each variable read, in order. */
export function textParts(text: SetupText): readonly (string | VariableRead)[] {
  if (typeof text === "string" || isVariableRead(text)) return [text];
  return text;
}

/** This function gives the names of the variables that a text reads, in order, with no repeat. */
export function textVariables(text: SetupText): string[] {
  const names: string[] = [];
  for (const part of textParts(text)) if (typeof part !== "string" && !names.includes(part.$var)) names.push(part.$var);
  return names;
}

/** This function gives each text of a step, for a walk over its variables. The input of a command is the last text. */
export function stepTexts(step: Step): readonly SetupText[] {
  switch (step.kind) {
    case "file":
      return [step.text];
    case "service":
      return step.unit === undefined ? [] : [step.unit];
    case "command":
      return step.input === undefined ? [...step.run, ...step.check] : [...step.run, ...step.check, step.input];
    case "uci":
      return step.sections.flatMap((section) => [...Object.values(section.options ?? {}), ...Object.values(section.lists ?? {}).flat()]);
    default:
      return [];
  }
}

/**
 * This function gives the paths that a step writes. Two steps of one host cannot write one path. A UCI step writes only some sections of its config, so it has no path.
 * The path of the unit of a service comes from the system of the host. The default system is `debian`. A service step with no unit writes no path.
 */
export function stepPaths(step: Step, system: HostSystem = "debian"): string[] {
  switch (step.kind) {
    case "file":
    case "download":
    case "swap":
      return [step.path];
    case "archive":
      return [step.into];
    case "service":
      if (step.unit === undefined) return [];
      return [system === "openwrt" ? initPath(step.name) : unitPath(step.name)];
    default:
      return [];
  }
}

/** This function tells if a service step can reload on a step: the step writes one file. */
export function writesConfig(step: Step): step is FileStep | DownloadStep {
  return step.kind === "file" || step.kind === "download";
}

/** The folders of the sources and the keys of `apt`. A change of a file in them makes the next package step read the lists again. */
export const APT_SOURCE_FOLDERS: readonly ["/etc/apt/", "/usr/share/keyrings/"] = ["/etc/apt/", "/usr/share/keyrings/"];

/** This function tells if a step changes a source or a key of `apt`: a file or a download in a folder of `APT_SOURCE_FOLDERS`. */
export function changesAptSources(step: Step): boolean {
  if (!writesConfig(step)) return false;
  return APT_SOURCE_FOLDERS.some((folder) => step.path.startsWith(folder));
}

/** The folders of the feeds and the keys of `opkg` and `apk` on OpenWrt. A change of a file in them makes the next package step read the lists again. */
export const OPENWRT_SOURCE_FOLDERS: readonly ["/etc/opkg/", "/etc/apk/"] = ["/etc/opkg/", "/etc/apk/"];

/** This function tells if a step changes a feed or a key of OpenWrt: a file step in a folder of `OPENWRT_SOURCE_FOLDERS`. */
export function changesOpenWrtSources(step: Step): boolean {
  return step.kind === "file" && OPENWRT_SOURCE_FOLDERS.some((folder) => step.path.startsWith(folder));
}

/** This function gives the path of the file of a UCI config. */
export function uciPath(config: string): string {
  return `/etc/config/${config}`;
}

/** This function gives the path of the unit file of a service. */
export function unitPath(name: string): string {
  return `/etc/systemd/system/${name}.service`;
}

/**
 * This function gives the path of the reload mark of a service. The step of a config makes the mark before it changes the file, and the
 * service step removes it after the reload. Thus a run that stops between the two steps does not lose the reload. The folder is
 * empty after a boot, and a boot reads the new config.
 */
export function reloadMarkPath(name: string): string {
  return `/var/run/stack-setup-${name}.reload`;
}

/** This function gives the path of the init script of a service of OpenWrt. */
export function initPath(name: string): string {
  return `/etc/init.d/${name}`;
}
