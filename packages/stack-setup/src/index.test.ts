import { describe, expect, it } from "vitest";
import * as addOn from "./add-on.ts";
import * as entry from "./index.ts";
import * as schema from "./schema.ts";

describe("the root entry", () => {
  it("has the format, the order, the gate, the join, the generator and the sample", () => {
    expect(entry.SETUP_SCHEMA).toBe("setup/1");
    for (const name of ["stepAddress", "isVariableRead", "textParts", "textVariables", "stepTexts", "stepPaths", "unitPath", "uciPath", "hostSystem", "setupHosts", "hostProfiles", "profilesBefore", "profileOrder", "checkSetup", "hasSetupError", "expandSetup", "joinSetup", "shellWord", "setupScript", "wingetConfiguration", "wingetServerFaults", "installAnswer", "installFormFaults", "installAddress", "installFqdn"] as const) {
      expect(entry[name], name).toBeTypeOf("function");
    }
    expect(entry.STEP_KINDS).toEqual(["package", "user", "file", "download", "archive", "swap", "service", "command", "uci", "winget", "vscode", "node", "npm", "git"]);
    expect(entry.HOST_SYSTEMS).toEqual(["debian", "openwrt", "windows"]);
    expect(entry.WINGET_FILE).toBe("configuration.winget");
    expect(entry.WINGET_SERVER).toBe("WindowsPackageManagerServer");
    expect(entry.SETUP_CODES).toContain("setup-tool");
    expect(entry.SETUP_CODES).toContain("setup-parameter");
    expect(entry.SETUP_CODES).toContain("setup-uci");
    expect(entry.SETUP_CODES).toContain("setup-service-twice");
    expect(entry.SERVICE_STATES).toEqual(["running", "stopped", "unchanged"]);
    expect(entry.SETUP_CODES).toContain("setup-system");
    expect(entry.SETUP_CODES).toContain("setup-archive");
    expect(entry.SETUP_CODES).toContain("setup-secret-exposed");
    expect(entry.SETUP_CODES).toContain("setup-install");
    expect(entry.INSTALL_SYSTEMS).toEqual(["proxmox-ve", "debian"]);
    expect(entry.SETUP_EXIT).toEqual({ ok: 0, failed: 1, changes: 2, usage: 64 });
    expect(entry.SAMPLE_SETUP.schema).toBe(entry.SETUP_SCHEMA);
  });

  it("has no schema and no forms", () => {
    for (const name of ["setupSchema", "parseSetup", "setupAddOn", "NAME_FORM", "isPath", "gateHost", "parametersOf"]) expect(entry).not.toHaveProperty(name);
  });
});

describe("the entries /schema and /add-on", () => {
  it("have the schema, the read of a layer and the add-on", () => {
    expect(Object.keys(schema).sort()).toEqual(["parseSetup", "setupSchema"]);
    expect(Object.keys(addOn)).toEqual(["setupAddOn"]);
  });
});
