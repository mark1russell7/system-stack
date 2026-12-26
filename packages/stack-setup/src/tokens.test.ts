import { SECRET_SHAPES } from "@mark1russell7/text/redact";
import { SAMPLE_STACK, type Stack } from "@mark1russell7/system-stack";
import { describe, expect, it } from "vitest";
import { benchLayer, benchStack } from "../bench/input.ts";
import { checkSetup, hasSetupError } from "./check.ts";
import { isSecretSetting } from "./forms.ts";
import { SETUP_SCHEMA, type SetupLayer, type Step } from "./layer.ts";
import { setupHosts } from "./order.ts";
import { SAMPLE_SETUP, SAMPLE_WINDOWS_SETUP, SAMPLE_WINDOWS_STACK } from "./sample.ts";
import { setupScript } from "./script.ts";
import { tokenRecords } from "./tokens.ts";
import { wingetConfiguration } from "./winget.ts";

// The gate on a secret in a record. The test makes each token from parts, so no file of the repository has the form of a token.

const LONG = "a1B2c3D4".repeat(12);

/** One false token of each shape that the package `text` knows. */
const TOKENS: Readonly<Record<string, string>> = {
  "github-fine-grained": `github_${"pat"}_${LONG}`,
  "github-classic": `gh${"p"}_${LONG}`,
  "github-oauth": `gh${"o"}_${LONG}`,
  "github-app-user": `gh${"u"}_${LONG}`,
  "github-app-installation": `gh${"s"}_${LONG}`,
  "github-app-refresh": `gh${"r"}_${LONG}`,
  npm: `np${"m"}_${LONG}`,
  anthropic: `sk-${"ant"}-${LONG}`,
  "aws-access-key": `AK${"IA"}${"A1B2".repeat(4)}`,
  slack: `xox${"b"}-${LONG}`,
  bearer: `Bear${"er"} ${LONG}`,
  "private-key": `-----BEGIN ${"PRIVATE"} KEY-----\n${LONG}\n-----END ${"PRIVATE"} KEY-----`,
};

/** A layer with one record or more of each kind, so each kind of an address is in the test. */
const FULL: SetupLayer = {
  ...SAMPLE_SETUP,
  variables: [...(SAMPLE_SETUP.variables ?? []), { name: "EXTRA", description: "A value" }],
  templates: [{ name: "vm", part: "home-host", parameters: [{ name: "size" }], steps: [{ kind: "file", id: "conf", path: "/etc/vm", text: ["size=", { $param: "size" }, "\n"] }] }],
  instances: [{ name: "one", templates: ["vm"], hosts: ["home-host"], values: { size: "2" } }],
  systems: [{ host: "home-host", system: "debian" }],
};

type Path = readonly (string | number)[];

/** This function gives the path of each text of a value. */
function textPaths(value: unknown, path: Path = []): Path[] {
  if (typeof value === "string") return [path];
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([key, item]) => textPaths(item, [...path, Array.isArray(value) ? Number(key) : key]));
}

/** This function gives a copy of a layer with a different text at one path. */
function withText(layer: SetupLayer, path: Path, change: (text: string) => string): SetupLayer {
  const copy = structuredClone(layer) as unknown;
  let place = copy as Record<string | number, unknown>;
  for (const key of path.slice(0, -1)) place = place[key] as Record<string | number, unknown>;
  const last = path.at(-1) ?? "";
  place[last] = change(place[last] as string);
  return copy as SetupLayer;
}

describe("a token in a record", () => {
  it("has a false token of each shape", () => {
    expect(Object.keys(TOKENS).toSorted()).toEqual(SECRET_SHAPES.map(({ id }) => id).toSorted());
  });

  // One check for each text and each shape of a token: a busy runner needs more than the default limit of 5 seconds.
  it.each<[string, SetupLayer, Stack]>([
    ["a layer with each kind of a record", FULL, SAMPLE_STACK],
    ["the Windows sample", SAMPLE_WINDOWS_SETUP, SAMPLE_WINDOWS_STACK],
  ])("is a fault in each text of %s, and no fault repeats it", (_, layer, stack) => {
    expect(tokenRecords(layer)).toEqual([]);
    expect(hasSetupError(checkSetup(layer, stack))).toBe(false);
    const paths = textPaths(layer);
    expect(paths.length).toBeGreaterThan(20);
    for (const path of paths) {
      for (const [shape, token] of Object.entries(TOKENS)) {
        const faults = checkSetup(withText(layer, path, (text) => `${text} ${token}`), stack);
        const place = `${shape} at ${path.join(".")}`;
        expect(new Set(faults.map(({ level, code }) => `${level} ${code}`)), place).toEqual(new Set(["error setup-secret-exposed"]));
        expect(JSON.stringify(faults), place).not.toContain(shape === "aws-access-key" ? token : LONG);
      }
    }
  }, 30_000);

  it("stops the two writers", () => {
    const [host = ""] = setupHosts(SAMPLE_SETUP);
    const add = (text: string): string => `${text} ${TOKENS["npm"] ?? ""}`;
    const debian = withText(SAMPLE_SETUP, ["profiles", 0, "name"], add);
    const windows = withText(SAMPLE_WINDOWS_SETUP, ["profiles", 0, "name"], add);
    expect(setupScript(debian, SAMPLE_STACK, host)).toMatchObject({ ok: false, faults: [{ code: "setup-secret-exposed" }] });
    expect(wingetConfiguration(windows, SAMPLE_WINDOWS_STACK, "workstation")).toMatchObject({ ok: false, faults: [{ code: "setup-secret-exposed" }] });
  });

  it("can be in the name of a Git setting, and the fault has the address of the step and the words for the token", () => {
    const step: Step = { kind: "git", id: "git", settings: { [`corp.${TOKENS["npm"] ?? ""}.x`]: "a" } };
    const layer: SetupLayer = { schema: SETUP_SCHEMA, systems: [{ host: "workstation", system: "windows" }], profiles: [{ name: "tools", part: "workstation", hosts: ["workstation"], steps: [step] }] };
    const [fault, ...others] = checkSetup(layer, SAMPLE_WINDOWS_STACK);
    expect(others).toEqual([]);
    expect(fault).toMatchObject({ code: "setup-secret-exposed", at: "tools.git" });
    expect(fault?.message).toContain("an access token of npm");
  });
});

describe("a secret in a Git setting", () => {
  it.each([
    ["credential.helper", "!f() { echo username=a; echo password=hidden; }; f"],
    ["credential.https://example.org.helper", "corp --token hidden"],
    ["alias.call", "!curl -H 'Authorization: Basic hidden' https://example.org"],
    ["alias.call", "!curl --user name:hidden https://example.org"],
    ["corp.apiKey", "hidden"],
    ["corp.access-key", "hidden"],
    ["corp.passphrase", "hidden"],
  ])("is refused: %s = %s", (name, value) => {
    expect(isSecretSetting(name, value)).toBe(true);
  });

  it.each([
    ["credential.helper", "manager"],
    ["credential.helper", "cache --timeout=3600"],
    ["credential.helper", "!gh auth git-credential"],
    ["credential.helper", "!aws codecommit credential-helper $@"],
    ["credential.helper", '!f() { echo "password=$TOKEN"; }; f'],
    ["credential.helper", '!f() { echo "password=$(op read op://vault/git/password)"; }; f'],
    ["credential.helper", "corp --auth oauth"],
    ["alias.last", "log -1 --format=%H"],
    ["user.signingKey", "0123456789ABCDEF"],
    ["sendemail.smtpAuth", "PLAIN LOGIN"],
    // A plain setting is not a command, so words about a password are not a secret.
    ["init.templateDir", "C:/password=folder"],
  ])("is not there: %s = %s", (name, value) => {
    expect(isSecretSetting(name, value)).toBe(false);
  });
});

describe("the cost of the search", () => {
  it("is one read of each text for the files of all the hosts", () => {
    const reads = [0, 0, 0, 0, 0];
    const layer: SetupLayer = {
      ...benchLayer(),
      // Only the search reads the description of a variable.
      variables: reads.map((_, at) => ({
        name: `VALUE_${String(at)}`,
        get description() {
          reads[at] = (reads[at] ?? 0) + 1;
          return "A value";
        },
      })),
    };
    expect(setupHosts(layer).length).toBeGreaterThan(1);
    for (const host of setupHosts(layer)) expect(setupScript(layer, benchStack(), host).ok).toBe(true);
    expect(reads).toEqual([1, 1, 1, 1, 1]);
  });
});
