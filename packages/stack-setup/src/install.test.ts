import { STACK_SCHEMA, type Stack } from "@mark1russell7/system-stack";
import { describe, expect, it } from "vitest";
import { checkSetup } from "./check.ts";
import { installAnswer, installFormFaults } from "./install.ts";
import { joinSetup } from "./join.ts";
import { SETUP_SCHEMA, type DebianInstall, type Install, type ProxmoxInstall, type SetupLayer } from "./layer.ts";
import { parseSetup } from "./schema.ts";

// Each name, address, key and hash of these tests is an example.

const KEY = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIExampleKeyExampleKeyExampleKeyExampleKey00 owner";
const HASH = "$y$j9T$examplesalt$exampleHashExampleHashExampleHash0123456789.";
const VALUES = { ROOT_HASH: HASH };

const STACK: Stack = {
  schema: STACK_SCHEMA,
  parts: [
    { id: "host-a", kind: "host" },
    { id: "host-b", kind: "host" },
  ],
};

const PROXMOX: ProxmoxInstall = {
  system: "proxmox-ve",
  host: "host-a",
  hostname: "pve-a",
  domain: "example.test",
  timezone: "America/New_York",
  keyboard: "us",
  country: "us",
  rootPasswordHash: { $var: "ROOT_HASH" },
  keys: [KEY],
  network: { source: "dhcp" },
  disks: { names: ["nvme0n1"] },
  filesystem: "ext4",
  mailto: "root@localhost",
};

const DEBIAN: DebianInstall = {
  system: "debian",
  host: "host-b",
  hostname: "deb-b",
  domain: "example.test",
  timezone: "UTC",
  keyboard: "us",
  country: "us",
  rootPasswordHash: { $var: "ROOT_HASH" },
  keys: [KEY],
  network: { source: "static", cidr: "192.0.2.10/24", gateway: "192.0.2.1", dns: "192.0.2.1" },
  disk: "/dev/nvme0n1",
  partitioning: "regular",
  locale: "en_US.UTF-8",
};

function layer(installs: readonly Install[], sensitive = true): SetupLayer {
  return { schema: SETUP_SCHEMA, variables: [{ name: "ROOT_HASH", sensitive }], profiles: [], installs };
}

describe("installAnswer", () => {
  it("gives answer.toml of Proxmox VE, with kebab-case keys and the disks to erase", () => {
    const answer = installAnswer(layer([PROXMOX]), "host-a", VALUES);
    if (!answer.ok) expect.fail(answer.errors.join("\n"));
    expect(answer.file).toBe("answer.toml");
    expect(answer.text).toBe(
      [
        "[global]",
        'keyboard = "en-us"',
        'country = "us"',
        'fqdn = "pve-a.example.test"',
        'mailto = "root@localhost"',
        'timezone = "America/New_York"',
        `root-password-hashed = "${HASH}"`,
        `root-ssh-keys = ["${KEY}"]`,
        "",
        "[network]",
        'source = "from-dhcp"',
        "",
        "[disk-setup]",
        'filesystem = "ext4"',
        'disk-list = ["nvme0n1"]',
        "",
      ].join("\n"),
    );
  });

  it("gives a static network, a udev filter of the disks and the options of zfs", () => {
    const install: ProxmoxInstall = {
      ...PROXMOX,
      network: { source: "static", cidr: "192.0.2.20/24", gateway: "192.0.2.1", dns: "192.0.2.1", nic: { ID_NET_NAME_PATH: "enp5s0" } },
      disks: { filter: { ID_PATH: "pci-0000:41:00.0-nvme-1" }, match: "all" },
      filesystem: "zfs",
      raid: "raid0",
      hdsize: 400,
    };
    const answer = installAnswer(layer([install]), "host-a", VALUES);
    if (!answer.ok) expect.fail(answer.errors.join("\n"));
    expect(answer.text).toContain('source = "from-answer"\ncidr = "192.0.2.20/24"\ndns = "192.0.2.1"\ngateway = "192.0.2.1"\nfilter.ID_NET_NAME_PATH = "enp5s0"\n');
    expect(answer.text).toContain('filter.ID_PATH = "pci-0000:41:00.0-nvme-1"\nfilter-match = "all"\nzfs.raid = "raid0"\nzfs.hdsize = 400\n');
  });

  it("gives preseed.cfg of Debian, with root keys and a static IPv4 address", () => {
    const answer = installAnswer(layer([DEBIAN]), "host-b", VALUES);
    if (!answer.ok) expect.fail(answer.errors.join("\n"));
    expect(answer.file).toBe("preseed.cfg");
    const lines = answer.text.split("\n");
    for (const line of [
      "d-i debian-installer/language string en",
      "d-i localechooser/languagelist select en",
      "d-i debian-installer/locale string en_US.UTF-8",
      "d-i netcfg/get_ipaddress string 192.0.2.10",
      "d-i netcfg/get_netmask string 255.255.255.0",
      "d-i netcfg/get_hostname string deb-b",
      "d-i passwd/make-user boolean false",
      `d-i passwd/root-password-crypted password ${HASH}`,
      "d-i time/zone string UTC",
      "d-i partman-auto/disk string /dev/nvme0n1",
      "d-i partman-auto/method string regular",
      "d-i grub-installer/bootdev string /dev/nvme0n1",
      "tasksel tasksel/first multiselect standard, ssh-server",
      `d-i preseed/late_command string mkdir -p -m 700 /target/root/.ssh; printf '%s\\n' '${KEY}' > /target/root/.ssh/authorized_keys; chmod 600 /target/root/.ssh/authorized_keys`,
    ]) {
      expect(lines, line).toContain(line);
    }
    expect(answer.text.endsWith("d-i finish-install/reboot_in_progress note\n")).toBe(true);
  });

  it("gives no answer for a host with no record, a variable with no value, or a value that is not a hash", () => {
    expect(installAnswer(layer([PROXMOX]), "host-b", VALUES)).toEqual({ ok: false, errors: ['The layer has no install record for the host "host-b".'] });
    expect(installAnswer(layer([PROXMOX]), "host-a", {})).toEqual({ ok: false, errors: ['The variable "ROOT_HASH" has no value.'] });
    const bad = installAnswer(layer([PROXMOX]), "host-a", { ROOT_HASH: 'plain"text\n' });
    expect(bad.ok).toBe(false);
    // The error does not repeat the value.
    if (!bad.ok) expect(bad.errors.join("\n")).not.toContain("plain");
  });
});

describe("installFormFaults", () => {
  it("passes the two sample records", () => {
    expect(installFormFaults(PROXMOX)).toEqual([]);
    expect(installFormFaults(DEBIAN)).toEqual([]);
  });

  it("refuses each field that does not have its form", () => {
    const proxmox: ProxmoxInstall = {
      ...PROXMOX,
      hostname: "Bad_Name",
      domain: "example..test",
      timezone: "New York",
      keyboard: "ch",
      country: "USA",
      keys: ['ssh-ed25519 AAAA "quoted"'],
      network: { source: "static", cidr: "192.0.2.300/24", gateway: "gw", dns: "::1", nic: { bad: "x" } },
      disks: { names: ["/dev/sda"] },
      filesystem: "ext4",
      raid: "raid1",
      hdsize: 0,
      mailto: "root",
    };
    expect(installFormFaults(proxmox)).toHaveLength(13);
    const debian: DebianInstall = { ...DEBIAN, disk: "nvme0n1", locale: "en_US", network: { source: "static", cidr: "2001:db8::10/64", gateway: "2001:db8::1", dns: "2001:db8::1" } };
    expect(installFormFaults(debian)).toEqual([
      'The disk "nvme0n1" is not a path in "/dev/".',
      'The locale "en_US" does not have the form "en_US.UTF-8".',
      "The preseed file gives only a static IPv4 address. Use an IPv4 address, or DHCP.",
    ]);
    expect(installFormFaults({ ...DEBIAN, disk: "/dev/disk/by-path/pci-0000:41:00.0-nvme-1" })).toEqual([]);
    expect(installFormFaults({ ...DEBIAN, disk: "/dev/../etc/passwd" })).toEqual(['The disk "/dev/../etc/passwd" is not a path in "/dev/".']);
    expect(installFormFaults({ ...DEBIAN, disk: "/dev/" })).toEqual(['The disk "/dev/" is not a path in "/dev/".']);
    expect(installFormFaults({ ...PROXMOX, disks: { filter: {} } })).toEqual(["The filter of the disks is empty."]);
    expect(installFormFaults({ ...PROXMOX, disks: { names: [] } })).toEqual(["The list of the disks is empty."]);
  });
});

describe("the gate, the schema and the join of the install records", () => {
  it("passes a layer with an install record for each host", () => {
    expect(checkSetup(layer([PROXMOX, DEBIAN]), STACK)).toEqual([]);
  });

  it("refuses a host twice, a host that is not a part, a field with no form, an unknown variable and a variable that is not sensitive", () => {
    const codes = (value: SetupLayer): string[] => checkSetup(value, STACK).map((fault) => fault.code);
    expect(codes(layer([PROXMOX, PROXMOX]))).toEqual(["setup-install-twice"]);
    expect(codes(layer([{ ...PROXMOX, host: "host-z" }]))).toEqual(["setup-host"]);
    expect(codes(layer([{ ...PROXMOX, country: "USA" }]))).toEqual(["setup-install"]);
    expect(codes(layer([{ ...PROXMOX, rootPasswordHash: { $var: "OTHER" } }]))).toEqual(["setup-variable", "setup-variable-unused"]);
    expect(codes(layer([PROXMOX], false))).toEqual(["setup-secret-exposed"]);
  });

  it("reads an install record from JSON, and refuses a field that the format does not have", () => {
    const json: unknown = JSON.parse(JSON.stringify(layer([PROXMOX, DEBIAN])));
    expect(parseSetup(json)).toEqual({ ok: true, layer: layer([PROXMOX, DEBIAN]) });
    const extra = parseSetup({ ...layer([]), installs: [{ ...DEBIAN, note: "x" }] });
    expect(extra.ok).toBe(false);
  });

  it("joins the install records of the fragments, and refuses a host in two fragments", () => {
    const a = { from: "a", layer: layer([PROXMOX]) };
    const b = { from: "b", layer: { schema: SETUP_SCHEMA, profiles: [], installs: [DEBIAN] } satisfies SetupLayer };
    const joined = joinSetup([a, b]);
    if (!joined.ok) expect.fail(joined.errors.join("\n"));
    expect(joined.layer.installs?.map((install) => install.host)).toEqual(["host-a", "host-b"]);
    expect(joinSetup([a, { from: "c", layer: layer([PROXMOX]) }]).ok).toBe(false);
  });
});
