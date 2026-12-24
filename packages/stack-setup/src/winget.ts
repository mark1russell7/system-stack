import type { Stack } from "@mark1russell7/system-stack";
import type { SetupFault } from "./check.ts";
import { gateHost } from "./gate.ts";
import { stepAddress, type GitStep, type NodeStep, type NpmStep, type SetupLayer, type Step, type VscodeStep, type WingetStep } from "./layer.ts";
import { profilesBefore } from "./order.ts";

// The writer of the configuration file of WinGet, for a host with the system `windows`. The file is YAML in the format 0.2.0:
// each resource tests the host before it changes it, so a second `winget configure` changes nothing.
// The packages and the extensions use the DSC resources of Microsoft. No resource of them sets a version of Node.js, an exact version
// of a global npm package or each setting of Git. These steps use the resource `PSDscResources/Script`, which holds PowerShell code.

/** The version of the format of a WinGet configuration file. */
export const WINGET_CONFIGURATION_VERSION = "0.2.0";

/** The name that WinGet gives to a configuration file. A repository keeps it in its folder `.config`. */
export const WINGET_FILE = "configuration.winget";

/** The name of the server process of WinGet. The resource `WinGetPackage` finds and installs its packages through this process. */
export const WINGET_SERVER = "WindowsPackageManagerServer";

/**
 * The oldest WinGet that can install the packages of a configuration file. WinGet downloads the newest module of its DSC resources.
 * From this version, the module and WinGet speak through a local RPC port. An older WinGet has a named pipe, so the module does not find its server process.
 */
export const WINGET_LEAST_VERSION = "1.29.380";

/** The first line of a unit in the output of WinGet: the name of its resource, and its `id` in brackets. */
const UNIT_LINE = /^\S+ \[([^\]]+)\]\s*$/;

/** The error `0x800706BA` of Windows, "The RPC server is unavailable", in the three forms of its number. */
const NO_SERVER = /(?<![\w-])(?:-2147023174|2147944122|0x800706ba)(?!\w)/i;

/**
 * This function reads the output of `winget configure`. It gives each resource that failed because the server process of WinGet did not answer.
 *
 * - This fault is not a fault of the records. Its usual cause is a WinGet older than {@link WINGET_LEAST_VERSION}. Then each new try fails too, and only
 *   {@link wingetUpdateScript} repairs it.
 * - With a new WinGet, a new try can repair it after the server process stops, because WinGet then starts a new one.
 * - The function reads the number of the error and not its words, because WinGet writes the words in the language of the host.
 * - A resource that did not start because it needs a failed resource is not in the result.
 *
 * @param output - The text that `winget configure` or `winget configure test` wrote.
 * @returns The `id` of each resource with this fault, in the order of the output.
 */
export function wingetServerFaults(output: string): string[] {
  const ids = new Set<string>();
  let unit: string | undefined;
  // The progress mark of WinGet ends with a carriage return only.
  for (const line of output.split(/\r\n|\r|\n/)) {
    unit = UNIT_LINE.exec(line)?.[1] ?? unit;
    if (unit !== undefined && NO_SERVER.test(line)) ids.add(unit);
  }
  return [...ids];
}

/**
 * This function gives the PowerShell script that updates WinGet. Start it on a Windows host before `winget configure`.
 *
 * - A new Windows can have a WinGet that is older than {@link WINGET_LEAST_VERSION}. The configuration file cannot repair that, because the old WinGet reads the file.
 * - The script changes nothing when WinGet is new enough.
 * - It installs the module `Microsoft.WinGet.Client` of Microsoft for the user, and the module installs the newest WinGet.
 * - It reads the version again after the update, and an old version stops it with a fault.
 * - It works in Windows PowerShell 5.1, because a new Windows has no other PowerShell.
 */
export function wingetUpdateScript(): string {
  return `${[
    "# This script updates WinGet when it is too old for a configuration file. Do not change this file by hand.",
    "$ErrorActionPreference = 'Stop'",
    // The progress bar of Windows PowerShell makes a download many times slower.
    "$ProgressPreference = 'SilentlyContinue'",
    `$least = [version]${q(WINGET_LEAST_VERSION)}`,
    "function Get-WinGetNumber {",
    "  if (-not (Get-Command winget -ErrorAction Ignore)) { return [version]'0.0' }",
    "  if ((winget --version | Out-String) -notmatch '\\d+\\.\\d+\\.\\d+') { return [version]'0.0' }",
    "  return [version]$Matches[0]",
    "}",
    "$found = Get-WinGetNumber",
    "if ($found -ge $least) { Write-Output \"WinGet $found is new enough.\"; exit 0 }",
    "Write-Output \"WinGet $found is older than $least.\"",
    "if ($PSVersionTable.PSVersion.Major -lt 6) {",
    "  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12",
    "  Install-PackageProvider -Name NuGet -MinimumVersion 2.8.5.201 -Scope CurrentUser -Force | Out-Null",
    "}",
    "Install-Module -Name Microsoft.WinGet.Client -Repository PSGallery -Scope CurrentUser -Force",
    "Repair-WinGetPackageManager -Latest -Force",
    "$found = Get-WinGetNumber",
    "if ($found -lt $least) { throw \"WinGet is $found after the update, and the setup needs $least or later.\" }",
    "Write-Output \"WinGet is now $found.\"",
  ].join("\n")}\n`;
}

/** The result of the writer: the text of the configuration file, or the faults of the gate. */
export type WingetConfiguration = { readonly ok: true; readonly configuration: string } | { readonly ok: false; readonly faults: readonly SetupFault[] };

/** The settings of a resource. A text with a line break is code, and the file has it as a block. */
type Settings = Readonly<Record<string, string>>;

/** One resource of the file, with no `id` and no needs. */
interface Resource {
  /** The module and the name of the DSC resource. */
  readonly resource: string;
  /** The text that WinGet shows for the resource. */
  readonly description: string;
  /** `true`: PowerShell Gallery has only a prerelease of the module. */
  readonly prerelease?: boolean;
  /** `true`: the resource comes after the other resources of its step. */
  readonly after?: boolean;
  readonly settings: Settings;
}

/**
 * This function gives a literal text of PowerShell in single quotes, so PowerShell expands nothing in it.
 * PowerShell reads four other quotation marks as a single quote, and each of them is written two times too.
 */
function powerShellText(text: string): string {
  return `'${text.replace(/['\u2018\u2019\u201a\u201b]/g, "$&$&")}'`;
}

const q = powerShellText;

/**
 * The first lines of each code block. WinGet reads its environment one time at its start. Thus the code reads the `PATH` of the machine and
 * of the user again, and it finds a program that a resource before it installed. PowerShell gives each argument to a program with no change.
 */
const PRELUDE: readonly string[] = [
  "$PSNativeCommandArgumentPassing = 'Standard'",
  "$env:Path = @([Environment]::GetEnvironmentVariable('Path', 'Machine'), [Environment]::GetEnvironmentVariable('Path', 'User')) -join ';'",
];

/** This function gives the line that ends a test with `$false` when the host does not have a program. */
const needs = (program: string): string => `if (-not (Get-Command ${program} -ErrorAction Ignore)) { return $false }`;

/** This function gives the line that stops a change when its last program failed. */
const stopOnFault = (command: string): string => `if ($LASTEXITCODE -ne 0) { throw ${q(`${command} failed with the exit code `)} + $LASTEXITCODE }`;

/**
 * This function gives the lines that start a program which writes its progress to the error stream, as `fnm` and `npm` do.
 * WinGet reads each text in that stream as a fault of the resource, also when the exit code is 0. Thus the lines keep the text, and only a
 * fault shows it.
 */
const quiet = (command: string, name: string): string[] => [
  `$text = ${command} 2>&1 | Out-String`,
  `if ($LASTEXITCODE -ne 0) { throw ${q(`${name} failed with the exit code `)} + $LASTEXITCODE + ': ' + $text }`,
];

/** This function gives a resource that tests and changes the host with PowerShell code. A command of the change that does not start stops the change. */
function scriptResource(description: string, test: readonly string[], change: readonly string[]): Resource {
  const code = (lines: readonly string[]): string => [...PRELUDE, ...lines].join("\n");
  return {
    resource: "PSDscResources/Script",
    description,
    settings: { GetScript: "@{ Result = '' }", TestScript: code(test), SetScript: code(["$ErrorActionPreference = 'Stop'", ...change]) },
  };
}

/** This function gives the words `, version 1.2.3` for a description, or no word. */
const versionWords = (version: string | undefined): string => (version === undefined ? "" : `, version ${version}`);

function wingetResources(step: WingetStep): Resource[] {
  return step.packages.map(({ id, version }) => ({
    resource: "Microsoft.WinGet.DSC/WinGetPackage",
    description: `The package ${id}${versionWords(version)}`,
    settings: { id, source: "winget", ...(version === undefined ? {} : { version }) },
  }));
}

function vscodeResources(step: VscodeStep): Resource[] {
  return step.extensions.map(({ name, version }) => ({
    resource: "Microsoft.VSCode.Dsc/VSCodeExtension",
    description: `The VS Code extension ${name}${versionWords(version)}`,
    prerelease: true,
    settings: { name, ...(version === undefined ? {} : { version }) },
  }));
}

function nodeResources(step: NodeStep): Resource[] {
  // `fnm exec` fails for a version that is not installed. Thus one command tests a version and the default.
  const isVersion = (name: string, version: string): string[] => [needs("fnm"), `return "$(fnm exec ${q(`--using=${name}`)} node --version 2>$null)" -ceq ${q(`v${version}`)}`];
  const resources = step.versions.map((version) => scriptResource(`Node.js ${version}`, isVersion(version, version), quiet(`fnm install ${q(version)}`, "fnm install")));
  if (step.default === undefined) return resources;
  const change = quiet(`fnm default ${q(step.default)}`, "fnm default");
  return [...resources, { ...scriptResource(`Node.js ${step.default} as the default version`, isVersion("default", step.default), change), after: true }];
}

function npmResources(step: NpmStep): Resource[] {
  // Each version of fnm has its own folder with node.exe, npm.cmd and the global packages. The folder comes first in the PATH.
  const folder = step.node === undefined ? [] : [`$node = "$(fnm exec ${q(`--using=${step.node}`)} node -p process.execPath 2>$null)"`];
  const first = "$env:Path = (Split-Path -Parent $node) + ';' + $env:Path";
  const test = step.node === undefined ? [] : [needs("fnm"), ...folder, "if (-not $node) { return $false }", first];
  const change = step.node === undefined ? [] : [...folder, stopOnFault("fnm exec"), first];
  return step.packages.map(({ name, version }) =>
    scriptResource(
      `The npm package ${name}${versionWords(version)}${step.node === undefined ? "" : ` for Node.js ${step.node}`}`,
      [
        ...test,
        needs("npm.cmd"),
        "$list = npm.cmd ls --global --depth=0 --json 2>$null | Out-String | ConvertFrom-Json -AsHashtable",
        "if ($null -eq $list -or $null -eq $list['dependencies']) { return $false }",
        `$found = $list['dependencies'][${q(name)}]`,
        version === undefined ? "return $null -ne $found" : `return $null -ne $found -and $found['version'] -ceq ${q(version)}`,
      ],
      [...change, ...quiet(`npm.cmd install --global ${q(version === undefined ? name : `${name}@${version}`)}`, "npm install")],
    ),
  );
}

function gitResources(step: GitStep): Resource[] {
  return Object.entries(step.settings).map(([name, value]) =>
    scriptResource(
      `The Git setting ${name}`,
      [
        needs("git"),
        `if (@(git config --global --get-all ${q(name)}).Count -ne 1) { return $false }`,
        // Git compares the value, so the test does not read a text in the encoding of the console.
        `git config --global --fixed-value --get ${q(name)} ${q(value)} | Out-Null`,
        "return $LASTEXITCODE -eq 0",
      ],
      [`git config --global --replace-all ${q(name)} ${q(value)}`, stopOnFault("git config")],
    ),
  );
}

/** This function gives the resources of a step. The gate lets only the steps of Windows come here. */
function stepResources(step: Step): Resource[] {
  switch (step.kind) {
    case "winget":
      return wingetResources(step);
    case "vscode":
      return vscodeResources(step);
    case "node":
      return nodeResources(step);
    case "npm":
      return npmResources(step);
    case "git":
      return gitResources(step);
    default:
      throw new Error(`stack-setup: the step kind "${step.kind}" has no WinGet resource`);
  }
}

/** This function gives a text of YAML in double quotes. The gate refuses control characters, so a string of JSON is the same string of YAML. */
const yamlText = (text: string): string => JSON.stringify(text);

/** This function gives the lines of one resource. */
function resourceLines(resource: Resource, id: string, dependsOn: readonly string[]): string[] {
  const settings = Object.entries(resource.settings).flatMap(([name, value]) =>
    value.includes("\n") ? [`        ${name}: |-`, ...value.split("\n").map((line) => `          ${line}`)] : [`        ${name}: ${yamlText(value)}`],
  );
  return [
    `    - resource: ${resource.resource}`,
    `      id: ${yamlText(id)}`,
    ...(dependsOn.length === 0 ? [] : [`      dependsOn: [${dependsOn.map(yamlText).join(", ")}]`]),
    "      directives:",
    `        description: ${yamlText(resource.description)}`,
    ...(resource.prerelease === true ? ["        allowPrerelease: true"] : []),
    "      settings:",
    ...settings,
  ];
}

/**
 * This function gives the configuration file of WinGet for one Windows host. The gate `checkSetup` comes first: a layer with an error gives no file.
 *
 * - WinGet has the version {@link WINGET_LEAST_VERSION} or later. The script of {@link wingetUpdateScript} updates an older one.
 * - `winget configure test -f <file>` tells if the host has each record. `winget configure -f <file>` makes the changes.
 * - The `id` of a resource is the address of its step, a point and its number in the step.
 * - WinGet can start two resources at the same time. Thus each resource names the resources that come before it.
 * - They are the resources of the step before it in the profile. For the first step, they are the last resources of each profile that its part needs.
 * - The file holds no secret. A step of Windows reads no variable, and the gate refuses a Git setting that can hold a secret.
 *
 * @param layer - The setup layer.
 * @param stack - The stack.
 * @param host - The `id` of the host. Its system record has the system `windows`.
 * @returns The text of the file, or the faults of the gate.
 */
export function wingetConfiguration(layer: SetupLayer, stack: Stack, host: string): WingetConfiguration {
  const gate = gateHost(layer, stack, host, ["windows"], "setupScript writes its setup.");
  if (!gate.ok) return gate;
  const before = profilesBefore(gate.profiles, stack);
  /** The ids of the last resources of each profile, by its position. */
  const last: (readonly string[])[] = [];
  const lines: string[] = [];
  gate.profiles.forEach((profile, position) => {
    let needed: readonly string[] = (before[position] ?? []).flatMap((other) => last[other] ?? []);
    let ids: readonly string[] = [];
    for (const step of profile.steps) {
      const resources = stepResources(step);
      if (resources.length === 0) continue;
      ids = resources.map((_, index) => `${stepAddress(profile, step)}.${String(index + 1)}`);
      resources.forEach((resource, index) => {
        lines.push(...resourceLines(resource, ids[index] ?? "", resource.after === true ? [...needed, ...ids.slice(0, index)] : needed));
      });
      needed = ids;
    }
    last[position] = ids;
  });
  // A line break of the older YAML, for example U+2028, would end the comment.
  const comment = JSON.stringify(host).replace(/[^\x20-\x7e]/g, "?");
  return {
    ok: true,
    configuration: `${[
      "# yaml-language-server: $schema=https://aka.ms/configuration-dsc-schema/0.2",
      `# The setup of the host ${comment}, from a layer ${layer.schema} of a system stack. Do not change this file by hand.`,
      "properties:",
      `  configurationVersion: ${WINGET_CONFIGURATION_VERSION}`,
      ...(lines.length === 0 ? ["  resources: []"] : ["  resources:", ...lines]),
    ].join("\n")}\n`,
  };
}
