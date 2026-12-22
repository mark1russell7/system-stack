import { STACK_SCHEMA, type Stack } from "@mark1russell7/system-stack";
import { describe, expect, it } from "vitest";
import { checkSetup, type SetupCode } from "./check.ts";
import {
  changesOpenWrtSources,
  initPath,
  stepPaths,
  MANAGER_SYSTEMS,
  PACKAGE_MANAGERS,
  SETUP_SCHEMA,
  STEP_SYSTEMS,
  type FileStep,
  type PackageStep,
  type ServiceStep,
  type SetupLayer,
  type Step,
  type Variable,
} from "./layer.ts";
import { parseSetup } from "./schema.ts";
import { setupScript } from "./script.ts";

// The package, file and service steps on an OpenWrt host: the gate, the schema and the script with the tools of BusyBox, apk or opkg, and procd.

const STACK: Stack = {
  schema: STACK_SCHEMA,
  parts: [
    { id: "router", kind: "host" },
    { id: "server", kind: "host" },
  ],
};

/** This function gives a layer with one profile of the steps on the host `router`, which runs OpenWrt. */
function routerLayer(steps: readonly Step[], variables?: readonly Variable[]): SetupLayer {
  return {
    schema: SETUP_SCHEMA,
    ...(variables === undefined ? {} : { variables }),
    systems: [{ host: "router", system: "openwrt" }],
    profiles: [{ name: "net", part: "router", hosts: ["router"], steps }],
  };
}

const codes = (layer: SetupLayer): SetupCode[] => checkSetup(layer, STACK).map((fault) => fault.code);

/** This function gives the script of the host `router`, or fails the test. */
function routerScript(steps: readonly Step[], variables?: readonly Variable[]): string {
  const result = setupScript(routerLayer(steps, variables), STACK, "router");
  if (!result.ok) throw new Error(JSON.stringify(result.faults));
  return result.script;
}

const PACKAGES: PackageStep = { kind: "package", id: "tools", manager: "openwrt", names: ["uci", "ethtool", "g++"] };
const FILE: FileStep = { kind: "file", id: "conf", path: "/etc/app/app.conf", text: ["token=", { $var: "TOKEN" }, "\n"], mode: "640", owner: "nobody", group: "nogroup" };
const SERVICE: ServiceStep = { kind: "service", id: "svc", name: "app", unit: "#!/bin/sh /etc/rc.common\nSTART=95\nUSE_PROCD=1\n" };

describe("the forms of OpenWrt", () => {
  it("compares the mode of a file as ls -l writes it, and gives no script for a mode that is not octal", () => {
    const file = (mode: string): Step => ({ kind: "file", id: "f", path: "/usr/bin/tool", text: "x", mode });
    expect(routerScript([file("4755")])).toContain("  file_is_ls /usr/bin/tool -rwsr-xr-x root root || return 2");
    expect(routerScript([file("0640")])).toContain("  chmod 640 /usr/bin/tool.setup-new || return 1");
    for (const mode of ["rw", "80", "75"]) {
      const result = setupScript(routerLayer([file(mode)]), STACK, "router");
      expect(result.ok ? [] : result.faults.map((fault) => fault.code), mode).toEqual(["setup-mode"]);
    }
  });

  it("gives the path of an init script, and the feeds of the packages", () => {
    expect(initPath("app")).toBe("/etc/init.d/app");
    expect(stepPaths(SERVICE)).toEqual(["/etc/systemd/system/app.service"]);
    expect(stepPaths(SERVICE, "openwrt")).toEqual(["/etc/init.d/app"]);
    expect(changesOpenWrtSources({ kind: "file", id: "f", path: "/etc/opkg/customfeeds.conf", text: "" })).toBe(true);
    expect(changesOpenWrtSources({ kind: "file", id: "f", path: "/etc/apk/repositories.d/customfeeds.list", text: "" })).toBe(true);
    expect(changesOpenWrtSources({ kind: "file", id: "f", path: "/etc/app.conf", text: "" })).toBe(false);
    expect(changesOpenWrtSources(PACKAGES)).toBe(false);
  });
});

describe("the gate of the steps of OpenWrt", () => {
  it("lets a package, a file and a service step run on OpenWrt", () => {
    expect(STEP_SYSTEMS.package).toEqual(["debian", "openwrt"]);
    expect(STEP_SYSTEMS.file).toEqual(["debian", "openwrt"]);
    expect(STEP_SYSTEMS.service).toEqual(["debian", "openwrt"]);
    expect(checkSetup(routerLayer([PACKAGES, FILE, SERVICE], [{ name: "TOKEN", sensitive: true }]), STACK)).toEqual([]);
  });

  it("refuses a package manager of another system", () => {
    expect(PACKAGE_MANAGERS).toEqual(["apt", "openwrt"]);
    expect(MANAGER_SYSTEMS).toEqual({ apt: "debian", openwrt: "openwrt" });
    expect(checkSetup(routerLayer([{ ...PACKAGES, manager: "apt" }]), STACK)).toEqual([
      expect.objectContaining({ code: "setup-system", at: "net.tools", host: "router", message: 'The package manager "apt" cannot run on the host "router" with the system "openwrt".' }),
    ]);
    const server: SetupLayer = { schema: SETUP_SCHEMA, profiles: [{ name: "base", part: "server", hosts: ["server"], steps: [PACKAGES] }] };
    expect(codes(server)).toEqual(["setup-system"]);
  });

  it("refuses a file step and a service step that write one init script", () => {
    const file: FileStep = { kind: "file", id: "init", path: "/etc/init.d/app", text: "", mode: "755" };
    expect(checkSetup(routerLayer([SERVICE, file]), STACK)).toEqual([expect.objectContaining({ code: "setup-path-twice", at: "net.init", other: "net.svc" })]);
  });

  it("keeps the other steps of Debian off OpenWrt", () => {
    expect(codes(routerLayer([{ kind: "user", id: "u", name: "app" }]))).toEqual(["setup-system"]);
    expect(codes(routerLayer([{ kind: "swap", id: "s", path: "/swapfile", mib: 64 }]))).toEqual(["setup-system"]);
  });
});

describe("the schema of a package step", () => {
  it("reads the manager openwrt, and refuses a manager that is not known", () => {
    const layer = routerLayer([PACKAGES]);
    expect(parseSetup(JSON.parse(JSON.stringify(layer)))).toEqual({ ok: true, layer });
    expect(parseSetup(routerLayer([{ ...PACKAGES, manager: "opkg" } as unknown as Step])).ok).toBe(false);
  });
});

describe("the script of a package step on OpenWrt", () => {
  const script = routerScript([PACKAGES]);

  it("checks each package with apk or opkg", () => {
    expect(script).toContain("  pkg_installed uci || return 1\n  pkg_installed ethtool || return 2\n  pkg_installed g++ || return 3\n}");
    expect(script).toContain('    apk info -e "$1" >/dev/null 2>&1');
    expect(script).toContain(`    opkg list-installed "$1" 2>/dev/null | awk -v name="$1" '$1 == name { found = 1 } END { exit !found }'`);
    expect(script).toContain("  if command -v apk >/dev/null 2>&1; then");
  });

  it("installs only the missing packages, and reads the lists once, only before an install", () => {
    expect(script).toContain(["  missing=''", "  if ! pkg_installed uci; then", '    missing="$missing uci"', "  fi"].join("\n"));
    expect(script).toContain(["  if ! pkg_installed g++; then", '    missing="$missing g++"', "  fi"].join("\n"));
    expect(script).toContain(['  if [ -n "$missing" ]; then', "    # shellcheck disable=SC2086", "    pkg_install $missing || return 1", "  fi"].join("\n"));
    expect(script).toContain("pkg_updated=0\n");
    expect(script).toContain(['    if [ "$pkg_updated" -eq 0 ]; then', "      apk update || return 1", "      pkg_updated=1", "    fi", '    apk add "$@"'].join("\n"));
    expect(script).toContain(['    if [ "$pkg_updated" -eq 0 ]; then', "      opkg update || return 1", "      pkg_updated=1", "    fi", '    opkg install "$@"'].join("\n"));
    expect(script).not.toContain("apt");
    expect(script).not.toContain("dpkg");
  });

  it("reads the lists again after a change of a feed", () => {
    const feed: FileStep = { kind: "file", id: "feed", path: "/etc/opkg/customfeeds.conf", text: "src/gz example https://example.org/packages\n" };
    const fed = routerScript([feed, PACKAGES]);
    expect(fed).toContain('  changed net.feed\n  pkg_updated=0\nfi');
    expect(fed).not.toContain("apt_updated");
  });
});

describe("the script of a file step on OpenWrt", () => {
  const script = routerScript([FILE], [{ name: "TOKEN", sensitive: true }]);

  it("checks the text, the mode, the owner and the group with ls -ln, as BusyBox has no stat", () => {
    expect(script).toContain(`  printf '%s' token="$TOKEN"'\n' >"$tmp" || return 1\n  file_is_ls /etc/app/app.conf -rw-r----- nobody nogroup || return 2\n}`);
    expect(script).toContain(`  [ -f "$1" ] && cmp -s "$tmp" "$1" && [ "$(ls -ln "$1" | awk '{ print $1, $3, $4 }')" = "$2 $(id -u "$3") $(group_id "$4")" ]`);
    expect(script).toContain(`  awk -F: -v name="$1" '$1 == name { print $3; exit }' /etc/group`);
    expect(script).not.toContain("stat -c");
  });

  it("writes a new file next to the path with BusyBox, and renames it", () => {
    expect(script).toContain(
      [
        "  mkdir -p /etc/app || return 1",
        "  rm -f /etc/app/app.conf.setup-new || return 1",
        '  cp "$tmp" /etc/app/app.conf.setup-new || return 1',
        "  chown nobody:nogroup /etc/app/app.conf.setup-new || return 1",
        "  chmod 640 /etc/app/app.conf.setup-new || return 1",
        "  mv -f /etc/app/app.conf.setup-new /etc/app/app.conf || return 1",
      ].join("\n"),
    );
    expect(script).not.toContain("install -D");
  });

  it("gives the defaults of a file: the mode 644, root and root, and a file in the root folder", () => {
    const plain = routerScript([{ kind: "file", id: "f", path: "/motd", text: "hello\n" }]);
    expect(plain).toContain("  file_is_ls /motd -rw-r--r-- root root || return 2");
    expect(plain).toContain("  mkdir -p / || return 1");
    expect(plain).toContain("  chmod 644 /motd.setup-new || return 1");
  });
});

describe("the script of a service step on OpenWrt", () => {
  const script = routerScript([SERVICE]);

  it("checks the init script, and asks it if the service is enabled and running", () => {
    expect(script).toContain(
      [
        "check_1() {",
        `  printf '%s' '#!/bin/sh /etc/rc.common`,
        "START=95",
        "USE_PROCD=1",
        `' >"$tmp" || return 1`,
        "  file_is_ls /etc/init.d/app -rwxr-xr-x root root || return 2",
        "  /etc/init.d/app enabled || return 3",
        "  /etc/init.d/app running || return 4",
        "}",
      ].join("\n"),
    );
    expect(script).not.toContain("systemctl");
  });

  it("writes the init script with the mode 755, enables the service, and restarts it only after a new init script", () => {
    expect(script).toContain("    chmod 755 /etc/init.d/app.setup-new || return 1\n    mv -f /etc/init.d/app.setup-new /etc/init.d/app || return 1\n    script_new=1\n  fi");
    expect(script).toContain(
      [
        "  if ! /etc/init.d/app enabled; then",
        "    /etc/init.d/app enable || return 1",
        "  fi",
        '  if [ "$script_new" -eq 1 ]; then',
        "    /etc/init.d/app restart || return 1",
        "  elif ! /etc/init.d/app running; then",
        "    /etc/init.d/app start || return 1",
        "  fi",
      ].join("\n"),
    );
  });

  it("writes the init script only for a step with the state unchanged", () => {
    const off = routerScript([{ ...SERVICE, state: "unchanged" }]);
    expect(off).toContain("  file_is_ls /etc/init.d/app -rwxr-xr-x root root || return 2\n}");
    expect(off).not.toContain("enabled");
    expect(off).not.toContain("restart");
  });
});
