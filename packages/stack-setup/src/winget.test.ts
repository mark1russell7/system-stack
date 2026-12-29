import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { needParts, STACK_SCHEMA, type Stack } from "@mark1russell7/system-stack";
import { seedOf } from "@mark1russell7/rigor-generators";
import * as fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { checkSetup, type SetupCode } from "./check.ts";
import { SETUP_SCHEMA, type GitStep, type Profile, type SetupLayer, type Step } from "./layer.ts";
import { profileOrder } from "./order.ts";
import { SAMPLE_SETUP, SAMPLE_WINDOWS_SETUP, SAMPLE_WINDOWS_STACK } from "./sample.ts";
import { parseSetup } from "./schema.ts";
import { setupScript } from "./script.ts";
import { WINGET_LEAST_VERSION, wingetConfiguration, wingetUpdateScript } from "./winget.ts";

/** A resource of a configuration file, after the read of the YAML. */
interface ReadResource {
  readonly resource: string;
  readonly id: string;
  readonly dependsOn?: readonly string[];
  readonly directives: { readonly description: string; readonly allowPrerelease?: boolean };
  readonly settings: Readonly<Record<string, string>>;
}

const HOST = "workstation";
const STACK = SAMPLE_WINDOWS_STACK;

/** A layer for the Windows host with some profiles. */
const layerOf = (...profiles: readonly Profile[]): SetupLayer => ({ schema: SETUP_SCHEMA, systems: [{ host: HOST, system: "windows" }], profiles });
const layerWith = (...steps: readonly Step[]): SetupLayer => layerOf({ name: "tools", part: HOST, hosts: [HOST], steps });

/** This function writes the file of a layer and reads its resources with a YAML parser. */
function resources(layer: SetupLayer, stack: Stack = STACK): ReadResource[] {
  const result = wingetConfiguration(layer, stack, HOST);
  if (!result.ok) throw new Error(JSON.stringify(result.faults));
  // Version 1.1 of YAML ends a line at more characters than version 1.2, so the two must read the same file.
  const read = parse(result.configuration, { version: "1.2" }) as { properties: { configurationVersion: string; resources: ReadResource[] } };
  expect(parse(result.configuration, { version: "1.1" })).toEqual(read);
  expect(read.properties.configurationVersion).toBe("0.2.0");
  return read.properties.resources;
}

const errors = (layer: SetupLayer): SetupCode[] => checkSetup(layer, STACK).filter((fault) => fault.level === "error").map((fault) => fault.code);

describe("the configuration file of the sample records", () => {
  it("parses, and has each record of the layer in the order of the needs", () => {
    const read = resources(SAMPLE_WINDOWS_SETUP);
    expect(read.map((item) => [item.id, item.resource.split("/")[1], item.directives.description])).toEqual([
      ["base.programs.1", "WinGetPackage", "The package Git.Git, version 2.47.1"],
      ["base.programs.2", "WinGetPackage", "The package Schniz.fnm"],
      ["base.programs.3", "WinGetPackage", "The package Microsoft.VisualStudioCode"],
      ["base.git.1", "Script", "The Git setting init.defaultBranch"],
      ["base.git.2", "Script", "The Git setting core.autocrlf"],
      ["base.git.3", "Script", "The Git setting alias.last"],
      ["runtime.node.1", "Script", "Node.js 22.14.0"],
      ["runtime.node.2", "Script", "Node.js 24.21.0"],
      ["runtime.node.3", "Script", "Node.js 24.21.0 as the default version"],
      ["runtime.packages.1", "Script", "The npm package pnpm, version 10.12.1 for Node.js 24.21.0"],
      ["runtime.packages.2", "Script", "The npm package @example/tool for Node.js 24.21.0"],
      ["editor.extensions.1", "VSCodeExtension", "The VS Code extension ms-python.python"],
      ["editor.extensions.2", "VSCodeExtension", "The VS Code extension dbaeumer.vscode-eslint, version 3.0.10"],
    ]);
    expect(read[0]?.settings).toEqual({ id: "Git.Git", source: "winget", version: "2.47.1" });
    expect(read[1]?.settings).toEqual({ id: "Schniz.fnm", source: "winget" });
    expect(read.at(-1)?.settings).toEqual({ name: "dbaeumer.vscode-eslint", version: "3.0.10" });
    // PowerShell Gallery has only a prerelease of the module of VS Code.
    expect(read.filter((item) => item.directives.allowPrerelease === true).map((item) => item.id)).toEqual(["editor.extensions.1", "editor.extensions.2"]);
  });

  it("passes the gate with no fault, and its JSON is a layer", () => {
    expect(checkSetup(SAMPLE_WINDOWS_SETUP, STACK)).toEqual([]);
    expect(parseSetup(JSON.parse(JSON.stringify(SAMPLE_WINDOWS_SETUP)))).toEqual({ ok: true, layer: SAMPLE_WINDOWS_SETUP });
  });

  it("names the resources that come before each resource", () => {
    const needs = new Map(resources(SAMPLE_WINDOWS_SETUP).map((item) => [item.id, item.dependsOn]));
    expect(needs.get("base.programs.1")).toBeUndefined();
    expect(needs.get("base.git.1")).toEqual(["base.programs.1", "base.programs.2", "base.programs.3"]);
    // The default version comes after the versions of its own step.
    expect(needs.get("runtime.node.3")).toEqual(["base.git.1", "base.git.2", "base.git.3", "runtime.node.1", "runtime.node.2"]);
    // The editor needs the host only. A fault of Node.js does not stop it.
    expect(needs.get("editor.extensions.1")).toEqual(["base.git.1", "base.git.2", "base.git.3"]);
  });

  it("has the code that tests and changes a Git setting", () => {
    const setting = resources(layerWith({ kind: "git", id: "git", settings: { "user.name": "it's" } }))[0]?.settings;
    expect(setting?.["TestScript"]?.split("\n").slice(2)).toEqual([
      "if (-not (Get-Command git -ErrorAction Ignore)) { return $false }",
      "if (@(git config --global --get-all 'user.name').Count -ne 1) { return $false }",
      "git config --global --fixed-value --get 'user.name' 'it''s' | Out-Null",
      "return $LASTEXITCODE -eq 0",
    ]);
    expect(setting?.["SetScript"]?.split("\n").slice(2)).toEqual([
      "$ErrorActionPreference = 'Stop'",
      "git config --global --replace-all 'user.name' 'it''s'",
      "if ($LASTEXITCODE -ne 0) { throw 'git config failed with the exit code ' + $LASTEXITCODE }",
    ]);
  });

  it("uses the npm of the PATH for a step with no version of Node.js", () => {
    const code = resources(layerWith({ kind: "npm", id: "npm", packages: [{ name: "pnpm" }] }))[0]?.settings;
    expect(JSON.stringify(code)).not.toContain("fnm");
    expect(code?.["SetScript"]).toContain("$text = npm.cmd install --global 'pnpm' 2>&1 | Out-String");
  });

  it("does not let the progress text of fnm or npm fail a unit, and gives that text with a real fault", () => {
    const steps: Step[] = [
      { kind: "node", id: "node", versions: ["22.14.0"], default: "22.14.0" },
      { kind: "npm", id: "npm", node: "22.14.0", packages: [{ name: "pnpm", version: "10.12.1" }] },
    ];
    const changes = resources(layerWith(...steps)).map((item) => item.settings["SetScript"]?.split("\n") ?? []);
    expect(changes).toHaveLength(3);
    for (const lines of changes) {
      // WinGet reads each line of the error stream as a fault of the unit. Thus no program writes to that stream.
      const starts = lines.filter((line) => /(?:^|= |\()(?:fnm|npm\.cmd) /.test(line));
      expect(starts.length).toBeGreaterThan(0);
      for (const line of starts) expect(line).toMatch(/ 2>(?:&1 \||\$null\))/);
      expect(lines.at(-1)).toMatch(/^if \(\$LASTEXITCODE -ne 0\) \{ throw '.* failed with the exit code ' \+ \$LASTEXITCODE \+ ': ' \+ \$text \}$/);
    }
  });

  it("gives a file with no resource for a host with no step", () => {
    expect(resources(layerWith())).toEqual([]);
  });
});

describe("the two writers", () => {
  it("each refuse the hosts of the other", () => {
    expect(setupScript(SAMPLE_WINDOWS_SETUP, STACK, HOST)).toMatchObject({ ok: false, faults: [{ code: "setup-system", at: HOST, host: HOST }] });
    const debian: SetupLayer = { schema: SETUP_SCHEMA, profiles: [{ name: "base", part: HOST, hosts: [HOST], steps: [{ kind: "package", id: "git", manager: "apt", names: ["git"] }] }] };
    expect(wingetConfiguration(debian, STACK, HOST)).toMatchObject({ ok: false, faults: [{ code: "setup-system", at: HOST, host: HOST }] });
    expect(wingetConfiguration(SAMPLE_WINDOWS_SETUP, STACK, "editor")).toMatchObject({ ok: false, faults: [{ code: "setup-host", at: "editor" }] });
  });

  it("give the faults of the gate and no file", () => {
    const result = wingetConfiguration(SAMPLE_SETUP, STACK, HOST);
    expect(result).toEqual({ ok: false, faults: checkSetup(SAMPLE_SETUP, STACK) });
  });
});

describe("the gate of a Windows host", () => {
  const refused: readonly (readonly [string, SetupCode, readonly Step[]])[] = [
    ["a WinGet id with one segment", "setup-tool", [{ kind: "winget", id: "x", packages: [{ id: "Git" }] }]],
    ["a WinGet id with a space", "setup-tool", [{ kind: "winget", id: "x", packages: [{ id: "Git.Git --force" }] }]],
    ["a WinGet version with a line break", "setup-tool", [{ kind: "winget", id: "x", packages: [{ id: "Git.Git", version: "1\n2" }] }]],
    ["an extension with no publisher", "setup-tool", [{ kind: "vscode", id: "x", extensions: [{ name: "python" }] }]],
    ["an extension that is a path", "setup-tool", [{ kind: "vscode", id: "x", extensions: [{ name: "C:\\a.vsix" }] }]],
    ["a range of versions of an extension", "setup-tool", [{ kind: "vscode", id: "x", extensions: [{ name: "a.b", version: "^1.0.0" }] }]],
    ["a version of Node.js that is not exact", "setup-tool", [{ kind: "node", id: "x", versions: ["24"] }]],
    ["a default that the step does not install", "setup-tool", [{ kind: "node", id: "x", versions: ["24.21.0"], default: "22.14.0" }]],
    ["an npm name with a version in it", "setup-tool", [{ kind: "npm", id: "x", packages: [{ name: "pnpm@10" }] }]],
    ["an npm name that is an option", "setup-tool", [{ kind: "npm", id: "x", packages: [{ name: "--force" }] }]],
    ["an npm tag for a version", "setup-tool", [{ kind: "npm", id: "x", packages: [{ name: "pnpm", version: "latest" }] }]],
    ["an npm step whose Node.js no step installs", "setup-tool", [{ kind: "npm", id: "x", node: "24.21.0", packages: [{ name: "pnpm" }] }]],
    ["a node step after its npm step", "setup-tool", [{ kind: "npm", id: "x", node: "24.21.0", packages: [{ name: "pnpm" }] }, { kind: "node", id: "y", versions: ["24.21.0"] }]],
    ["a Git setting with no section", "setup-tool", [{ kind: "git", id: "x", settings: { name: "a" } }]],
    ["a Git setting that is an option", "setup-tool", [{ kind: "git", id: "x", settings: { "--system.x y": "a" } }]],
    ["a Git value with two lines", "setup-tool", [{ kind: "git", id: "x", settings: { "user.name": "a\nb" } }]],
    ["a Git value with a line separator", "setup-tool", [{ kind: "git", id: "x", settings: { "user.name": "a\u2028b" } }]],
    ["an extra header of Git", "setup-secret-exposed", [{ kind: "git", id: "x", settings: { "http.https://example.org/.extraHeader": "Authorization: x" } }]],
    ["a password of a mail server", "setup-secret-exposed", [{ kind: "git", id: "x", settings: { "sendemail.smtpPass": "x" } }]],
    ["an address with a password", "setup-secret-exposed", [{ kind: "git", id: "x", settings: { "http.proxy": "socks5://user:word@example.org" } }]],
    ["an address with a token", "setup-secret-exposed", [{ kind: "git", id: "x", settings: { "url.https://token@example.org/.insteadOf": "https://example.org/" } }]],
    ["one package in two steps", "setup-tool-twice", [{ kind: "winget", id: "x", packages: [{ id: "Git.Git" }] }, { kind: "winget", id: "y", packages: [{ id: "git.git" }] }]],
    ["one Git setting two times in a step", "setup-tool-twice", [{ kind: "git", id: "x", settings: { "user.name": "a", "User.Name": "b" } }]],
    ["two default versions of Node.js", "setup-tool-twice", [{ kind: "node", id: "x", versions: ["24.21.0"], default: "24.21.0" }, { kind: "node", id: "y", versions: ["22.14.0"], default: "22.14.0" }]],
    ["an address that is too long", "setup-tool", [{ kind: "winget", id: "x".repeat(120), packages: [{ id: "Git.Git" }] }]],
    ["a file step", "setup-system", [{ kind: "file", id: "x", path: "/etc/x", text: "" }]],
  ];
  it.each(refused)("refuses %s", (_, code, steps) => {
    expect(new Set(errors(layerWith(...steps)))).toEqual(new Set([code]));
  });

  it("does not repeat a value that can be a secret", () => {
    const faults = checkSetup(layerWith({ kind: "git", id: "x", settings: { "http.proxy": "https://user:hidden-word@example.org" } }), STACK);
    expect(faults).toHaveLength(1);
    expect(JSON.stringify(faults)).not.toContain("hidden-word");
  });

  it("permits settings that hold no secret", () => {
    const settings = { "core.askPass": "C:/tools/ask.exe", "url.ssh://git@example.org/.insteadOf": "https://example.org/", "branch.Main.x-y": "", "branch.main.x-y": "-a" };
    expect(errors(layerWith({ kind: "git", id: "x", settings }))).toEqual([]);
  });

  it("permits one npm package for two versions of Node.js, and a node step of a needed profile", () => {
    const layer = layerOf(
      { name: "npm", part: "runtime", hosts: [HOST], steps: ["24.21.0", "22.14.0"].map((node, at) => ({ kind: "npm", id: `n${String(at)}`, node, packages: [{ name: "pnpm" }] })) },
      { name: "node", part: HOST, hosts: [HOST], steps: [{ kind: "node", id: "node", versions: ["24.21.0", "22.14.0"] }] },
    );
    expect(errors(layer)).toEqual([]);
  });

  it("refuses the steps of Windows on a Debian host, and warns for an empty step", () => {
    const debian: SetupLayer = { ...layerWith({ kind: "winget", id: "x", packages: [{ id: "Git.Git" }] }), systems: [] };
    expect(errors(debian)).toEqual(["setup-system"]);
    const empty = layerWith({ kind: "winget", id: "a", packages: [] }, { kind: "vscode", id: "b", extensions: [] }, { kind: "node", id: "c", versions: [] }, { kind: "npm", id: "d", packages: [] }, { kind: "git", id: "e", settings: {} });
    expect(checkSetup(empty, STACK).map((fault) => `${fault.level} ${fault.code}`)).toEqual(Array.from({ length: 5 }, () => "warning setup-empty"));
    expect(resources(empty)).toEqual([]);
  });
});

// The generated layers. Each value has the characters that PowerShell, YAML or a shell reads as more than text.
const VALUE_CHARACTERS = ["a", "b", " ", "'", "\u2018", "\u2019", "\u201a", "\u201b", '"', "$", "`", "\\", "%", "#", ":", "-", "{", "}", "[", "]", ",", "&", "*", "!", "|", ">", "@", "é", "日", "😀"];
const value = fc.string({ unit: fc.constantFrom(...VALUE_CHARACTERS), maxLength: 12 });
const word = fc.string({ unit: fc.constantFrom(..."abcdef"), minLength: 1, maxLength: 4 });
const version = fc.tuple(fc.nat(30), fc.nat(30), fc.nat(30)).map((parts) => parts.join("."));
const settings = fc.dictionary(fc.tuple(word, value, word).map(([section, middle, key]) => (middle === "" ? `${section}.${key}` : `${section}.${middle}.${key}`)), value, { maxKeys: 3 });
const optionalVersion = fc.option(version, { nil: undefined }).map((item) => (item === undefined ? {} : { version: item }));

/** The steps of one generated profile. The number makes each name different from the names of the other profiles. */
const stepsOf = (at: number): fc.Arbitrary<Step[]> => {
  const name = (text: string): string => `${text}${String(at)}`;
  const packages = fc.uniqueArray(word, { maxLength: 3 }).chain((words) => fc.tuple(...words.map((text) => optionalVersion.map((more) => ({ text: name(text), ...more })))));
  const rename = (key: "id" | "name", form: (text: string) => string) => packages.map((items) => items.map(({ text, ...more }) => ({ [key]: form(text), ...more })));
  const node = `${String(at + 1)}.0.0`;
  return fc
    .tuple(
      rename("id", (text) => `${text}.app`).map((items): Step => ({ kind: "winget", id: "winget", packages: items as never })),
      rename("name", (text) => `${text}.tool`).map((items): Step => ({ kind: "vscode", id: "vscode", extensions: items as never })),
      fc.boolean().map((first): Step => ({ kind: "node", id: "node", versions: [node], ...(first && at === 0 ? { default: node } : {}) })),
      rename("name", (text) => text).map((items): Step => ({ kind: "npm", id: "npm", node, packages: items as never })),
      settings.map((all): Step => ({ kind: "git", id: "git", settings: Object.fromEntries(Object.entries(all).map(([key, item]) => [`${name("s")}${key}`, item])) })),
    )
    .chain(([winget, vscode, nodeStep, npm, git]) =>
      // The npm step comes after its node step. The other steps come in each order, and some of them do not come.
      fc.tuple(fc.subarray([winget, vscode, git]), fc.boolean()).chain(([others, tools]) => fc.shuffledSubarray(others, { minLength: others.length }).map((steps) => (tools ? [nodeStep, ...steps, npm] : steps))),
    );
};

const windowsSetup = fc.integer({ min: 1, max: 4 }).chain((count) => {
  const ids = Array.from({ length: count }, (_, at) => `part-${String(at)}`);
  const parts = fc.tuple(...ids.map((id, at) => fc.subarray([HOST, ...ids.slice(at + 1)]).map((needs) => ({ id, kind: "service", needs }))));
  return fc.tuple(parts, fc.tuple(...ids.map((_, at) => stepsOf(at)))).map(([services, steps]): { readonly stack: Stack; readonly layer: SetupLayer } => ({
    stack: { schema: STACK_SCHEMA, parts: [{ id: HOST, kind: "host" }, ...services] },
    layer: layerOf(...steps.map((list, at) => ({ name: `profile-${String(at)}`, part: `part-${String(at)}`, hosts: [HOST], steps: list }))),
  }));
});

/** This function reads the words of one line of PowerShell: plain words, and texts in single quotes. It fails for each other form. */
function words(line: string): string[] {
  const list: string[] = [];
  let rest = line;
  while (rest !== "") {
    const match = /^(?:'((?:[^'\u2018\u2019\u201a\u201b]|(['\u2018\u2019\u201a\u201b])\2)*)'|([A-Za-z-]+))(?: |$)/.exec(rest);
    if (match === null) throw new Error(`no word at ${rest}`);
    list.push(match[3] ?? (match[1] ?? "").replace(/(['\u2018\u2019\u201a\u201b])\1/g, "$1"));
    rest = rest.slice(match[0].length);
  }
  return list;
}

describe("the configuration file of a generated layer", () => {
  it("gives each record one time, and each need names a resource before it", async () => {
    await fc.assert(
      fc.property(windowsSetup, ({ stack, layer }) => {
        expect(errors({ ...layer, profiles: layer.profiles.map((profile) => ({ ...profile, part: HOST })) })).toEqual([]);
        const read = resources(layer, stack);
        const steps = profileOrder(layer, stack, HOST).profiles.flatMap((profile) => profile.steps.map((step) => ({ step, at: `${profile.name}.${step.id}` })));
        const count = (step: Step): number => {
          if (step.kind === "winget" || step.kind === "npm") return step.packages.length;
          if (step.kind === "vscode") return step.extensions.length;
          if (step.kind === "node") return step.versions.length + (step.default === undefined ? 0 : 1);
          return Object.keys((step as GitStep).settings).length;
        };
        expect(read.map((item) => item.id)).toEqual(steps.flatMap(({ step, at }) => Array.from({ length: count(step) }, (_, index) => `${at}.${String(index + 1)}`)));
        const seen = new Set<string>();
        for (const { id, dependsOn = [] } of read) {
          for (const need of dependsOn) expect(seen, `${id} needs ${need}`).toContain(need);
          expect(new Set(dependsOn).size).toBe(dependsOn.length);
          seen.add(id);
        }
      }),
      { seed: seedOf("stack-setup/winget"), numRuns: 200 },
    );
  });

  it("holds the needs of the parts: each resource comes after all the resources of a needed profile", async () => {
    await fc.assert(
      fc.property(windowsSetup, ({ stack, layer }) => {
        const read = resources(layer, stack);
        const needs = new Map(read.map((item) => [item.id, item.dependsOn ?? []]));
        const reach = (id: string, seen = new Set<string>()): Set<string> => {
          for (const need of needs.get(id) ?? []) if (!seen.has(need)) reach(need, seen.add(need));
          return seen;
        };
        const direct = new Map(stack.parts.map((part) => [part.id.replace("part", "profile"), (part.needs ?? []).flatMap(needParts).map((id) => id.replace("part", "profile"))]));
        for (const { id } of read) {
          const before = reach(id);
          for (const { id: other } of read) {
            if ((direct.get(id.split(".")[0] ?? "") ?? []).includes(other.split(".")[0] ?? "")) expect(before, `${id} after ${other}`).toContain(other);
          }
        }
      }),
      { seed: seedOf("stack-setup/winget-needs"), numRuns: 100 },
    );
  });
});

describe("the Git commands of the file, with a real Git", () => {
  let home: string;
  const git = (args: readonly string[]) => spawnSync("git", args, { env: { PATH: process.env["PATH"], HOME: home, GIT_CONFIG_NOSYSTEM: "1" }, encoding: "utf8" });
  beforeAll(() => {
    home = mkdtempSync(join(tmpdir(), "git-"));
    execFileSync("git", ["--version"]);
  });
  afterAll(() => {
    rmSync(home, { recursive: true, force: true });
  });

  it("set the value of the record, and then the test passes", { timeout: 60_000 }, async () => {
    await fc.assert(
      fc.property(fc.tuple(word, fc.option(value.filter((text) => text !== ""), { nil: undefined }), word), value, value, ([section, middle, key], text, old) => {
        const name = middle === undefined ? `${section}.${key}` : `${section}.${middle}.${key}`;
        const code = resources(layerWith({ kind: "git", id: "git", settings: { [name]: text } }))[0]?.settings;
        const line = (script: string | undefined, start: string): string[] => words(script?.split("\n").find((item) => item.startsWith(start))?.slice("git ".length).replace(" | Out-Null", "") ?? "");
        const change = line(code?.["SetScript"], "git config --global --replace-all");
        const test = line(code?.["TestScript"], "git config --global --fixed-value");
        // The host has two old values. The change replaces the two.
        writeFileSync(join(home, ".gitconfig"), "");
        for (const item of [`${old}x`, `${old}y`]) expect(git(["config", "--global", "--add", name, item]).status).toBe(0);
        const all = () => git(["config", "--global", "--null", "--get-all", name]).stdout;
        const equal = `${old}x` === text || `${old}y` === text;
        expect(git(test).status === 0).toBe(equal);
        const run = git(change);
        expect(run.status, run.stderr).toBe(0);
        expect(all()).toBe(`${text}\0`);
        expect(git(test).status).toBe(0);
      }),
      { seed: seedOf("stack-setup/winget-git"), numRuns: 60 },
    );
  });
});

describe("the script that updates WinGet", () => {
  const lines = wingetUpdateScript().split("\n");
  const at = (text: string): number => {
    const found = lines.flatMap((line, index) => (line.includes(text) ? [index] : []));
    expect(found, text).toHaveLength(1);
    return found[0] ?? -1;
  };

  it("needs the version from which the module of the DSC resources finds the server process", () => {
    expect(WINGET_LEAST_VERSION).toBe("1.29.380");
    expect(lines).toContain("$least = [version]'1.29.380'");
  });

  it("ends before each change when WinGet is new enough", () => {
    const end = at("if ($found -ge $least)");
    expect(lines[end]).toMatch(/exit 0 \}$/);
    for (const change of ["Install-PackageProvider", "Install-Module", "Repair-WinGetPackageManager"]) expect(at(change), change).toBeGreaterThan(end);
  });

  it("reads the version again after the update, and stops with a fault when it is still old", () => {
    const reads = lines.flatMap((line, index) => (line === "$found = Get-WinGetNumber" ? [index] : []));
    expect(reads).toHaveLength(2);
    expect(reads[1]).toBeGreaterThan(at("Repair-WinGetPackageManager"));
    expect(at("if ($found -lt $least) { throw ")).toBeGreaterThan(reads[1] ?? Infinity);
    expect(at("$ErrorActionPreference = 'Stop'")).toBeLessThan(at("$least = "));
  });

  it("has only ASCII characters, because Windows PowerShell reads a file with no mark in the encoding of the host", () => {
    expect(wingetUpdateScript()).toMatch(/^[\x20-\x7e\n]+\n$/);
  });
});
