import { isPath } from "./forms.ts";
import type { SetupLayer, VariableRead } from "./layer.ts";

// The install of the system of a host, before its setup: an answer file of an installer that asks no question.
// A record tells the install of one host. The writer gives the text of the answer file from the record and the value of each variable.
// The answer file holds the hash of the root password. It is a secret file: keep it out of each repository.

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

/** The address of an install record in a fault: `install.` and the `id` of its host. */
export function installAddress(install: Install): string {
  return `install.${install.host}`;
}

/** The keyboard code of the installer of Proxmox VE for each XKB layout that has one. */
export const PROXMOX_KEYBOARDS: Readonly<Record<string, string>> = {
  be: "fr-be",
  br: "pt-br",
  de: "de",
  dk: "dk",
  es: "es",
  fi: "fi",
  fr: "fr",
  gb: "en-gb",
  hu: "hu",
  is: "is",
  it: "it",
  jp: "jp",
  lt: "lt",
  mk: "mk",
  nl: "nl",
  no: "no",
  pl: "pl",
  pt: "pt",
  se: "se",
  si: "si",
  tr: "tr",
  us: "en-us",
};

/** The form of a label of a host name or of a domain (RFC 1123), in lowercase. */
const LABEL_FORM: RegExp = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** The form of a name of the IANA time zone database. */
const TIMEZONE_FORM: RegExp = /^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+)*$/;

/** The form of an XKB layout with no variant. */
const KEYBOARD_FORM: RegExp = /^[a-z]{2,8}$/;

/** The form of a country: two lowercase letters. */
const COUNTRY_FORM: RegExp = /^[a-z]{2}$/;

/** The form of a locale, for example `en_US.UTF-8`. */
const LOCALE_FORM: RegExp = /^[a-z]{2,3}_[A-Z]{2}\.UTF-8$/;

/** The form of a mail address. */
const MAIL_FORM: RegExp = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+$/;

/** The form of a kernel name of a disk, for example `sda` or `nvme0n1`. */
const DISK_NAME_FORM: RegExp = /^[a-z][a-z0-9]*$/;

/** The form of the name of a udev property, for example `ID_PATH`. */
const UDEV_NAME_FORM: RegExp = /^[A-Z][A-Z0-9_]*$/;

/** The form of the value of a udev filter: printable ASCII with no quote and no backslash. The installer reads `*`, `?` and `[...]` as a pattern. */
const UDEV_VALUE_FORM: RegExp = /^[\x20\x21\x23-\x26\x28-\x5b\x5d-\x7e]+$/;

/**
 * The form of a public SSH key: a type, the key in base64 and an optional comment. The comment has no quote and no backslash,
 * so the key is one literal of each answer file with no escape.
 */
const SSH_KEY_FORM: RegExp = /^(?:ssh-|ecdsa-|sk-)[A-Za-z0-9@.-]+ [A-Za-z0-9+/]+={0,3}(?: [\x20\x21\x23-\x26\x28-\x5b\x5d-\x7e]*)?$/;

/** The form of a crypt(3) hash: `$`, the id of the method, `$` and the salt and hash in the alphabet of crypt. */
const PASSWORD_HASH_FORM: RegExp = /^\$[0-9a-z]+\$[./0-9A-Za-z$=,]+$/;

/** The longest full name of a host (RFC 1035). */
const FQDN_LENGTH = 253;

// The address forms below are a minimal check of the form, not an address library. They move to the planned home of network addresses when it is on npm.

/** This function tells if a text is an IPv4 address. */
function isIpv4(text: string): boolean {
  const parts = text.split(".");
  return parts.length === 4 && parts.every((part) => /^(?:0|[1-9][0-9]{0,2})$/.test(part) && Number(part) <= 255);
}

/** This function tells if a text has the form of an IPv6 address: hexadecimal groups and colons, with one `::` or none. */
function isIpv6(text: string): boolean {
  if (!/^[0-9a-fA-F:]+$/.test(text) || !text.includes(":") || text.split("::").length > 2) return false;
  const groups = text.split(":").filter((group) => group !== "");
  return groups.length <= 8 && groups.every((group) => group.length <= 4) && (text.includes("::") || groups.length === 8);
}

/** This function tells if a text is an address and the length of its prefix, for IPv4 or IPv6. */
function isCidr(text: string): boolean {
  const [address, prefix, more] = text.split("/");
  if (address === undefined || prefix === undefined || more !== undefined || !/^(?:0|[1-9][0-9]{0,2})$/.test(prefix)) return false;
  const length = Number(prefix);
  return (isIpv4(address) && length <= 32) || (isIpv6(address) && length <= 128);
}

/** This function gives the IPv4 net mask of a prefix length, for example `255.255.255.0` for 24. */
function ipv4Mask(prefix: number): string {
  const bits = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return [24, 16, 8, 0].map((shift) => String((bits >>> shift) & 255)).join(".");
}

/** This function gives the full name of the host of an install record. */
export function installFqdn(install: Install): string {
  return `${install.hostname}.${install.domain}`;
}

/** This function gives the faults of the form of an install record, each one as a message. The gate `checkSetup` gives them as faults. */
export function installFormFaults(install: Install): string[] {
  const faults: string[] = [];
  if (!LABEL_FORM.test(install.hostname)) faults.push(`The host name "${install.hostname}" is not one label of RFC 1123 in lowercase.`);
  if (!install.domain.split(".").every((label) => LABEL_FORM.test(label))) faults.push(`The domain "${install.domain}" is not labels of RFC 1123 in lowercase, with a point between two labels.`);
  if (installFqdn(install).length > FQDN_LENGTH) faults.push(`The full name of the host has more than ${String(FQDN_LENGTH)} characters.`);
  if (!TIMEZONE_FORM.test(install.timezone)) faults.push(`The time zone "${install.timezone}" does not have the form of a name of the IANA database.`);
  if (!KEYBOARD_FORM.test(install.keyboard)) faults.push(`The keyboard "${install.keyboard}" is not an XKB layout of 2 to 8 lowercase letters.`);
  if (!COUNTRY_FORM.test(install.country)) faults.push(`The country "${install.country}" is not two lowercase letters.`);
  for (const key of install.keys ?? []) {
    if (!SSH_KEY_FORM.test(key)) faults.push("A key is not a public SSH key on one line: a type, the key in base64, and a comment with no quote and no backslash.");
  }
  const network = install.network;
  if (network.source === "static") {
    if (!isCidr(network.cidr)) faults.push(`The address "${network.cidr}" is not an address with the length of its prefix.`);
    for (const [label, value] of [
      ["gateway", network.gateway],
      ["DNS server", network.dns],
    ] as const) {
      if (!isIpv4(value) && !isIpv6(value)) faults.push(`The address of the ${label} "${value}" is not an IPv4 or IPv6 address.`);
    }
    for (const [name, value] of Object.entries(network.nic ?? {})) {
      if (!UDEV_NAME_FORM.test(name) || !UDEV_VALUE_FORM.test(value)) faults.push(`The filter of the interface "${name}" does not have the form of a udev property and its value.`);
    }
  }
  if (install.system === "proxmox-ve") {
    if (PROXMOX_KEYBOARDS[install.keyboard] === undefined) faults.push(`The installer of Proxmox VE has no code for the keyboard "${install.keyboard}".`);
    if (!MAIL_FORM.test(install.mailto)) faults.push(`The address "${install.mailto}" is not a mail address.`);
    if ("names" in install.disks) {
      if (install.disks.names.length === 0) faults.push("The list of the disks is empty.");
      for (const name of install.disks.names) if (!DISK_NAME_FORM.test(name)) faults.push(`The disk "${name}" is not a kernel name of a disk, for example "nvme0n1", with no "/dev/".`);
    } else {
      const entries = Object.entries(install.disks.filter);
      if (entries.length === 0) faults.push("The filter of the disks is empty.");
      for (const [name, value] of entries) if (!UDEV_NAME_FORM.test(name) || !UDEV_VALUE_FORM.test(value)) faults.push(`The filter of the disks "${name}" does not have the form of a udev property and its value.`);
    }
    if (install.raid !== undefined) {
      const levels = install.filesystem === "zfs" ? ["raid0", "raid1", "raid10", "raidz-1", "raidz-2", "raidz-3"] : install.filesystem === "btrfs" ? ["raid0", "raid1", "raid10"] : [];
      if (!levels.includes(install.raid)) faults.push(`The file system "${install.filesystem}" has no RAID level "${install.raid}".`);
    }
    if (install.hdsize !== undefined && !(Number.isFinite(install.hdsize) && install.hdsize > 0)) faults.push(`The size ${String(install.hdsize)} GiB is not a number above 0.`);
  } else {
    if (!isPath(install.disk) || !install.disk.startsWith("/dev/")) faults.push(`The disk "${install.disk}" is not a path in "/dev/".`);
    if (!LOCALE_FORM.test(install.locale)) faults.push(`The locale "${install.locale}" does not have the form "en_US.UTF-8".`);
    if (network.source === "static" && !network.cidr.includes(".")) faults.push("The preseed file gives only a static IPv4 address. Use an IPv4 address, or DHCP.");
  }
  return faults;
}

/** The result of the writer: the name and the text of the answer file, or the errors. */
export type InstallAnswer = { readonly ok: true; readonly file: "answer.toml" | "preseed.cfg"; readonly text: string } | { readonly ok: false; readonly errors: readonly string[] };

/** This function gives a TOML basic string. The JSON form of a string is a TOML basic string: TOML has each escape that JSON uses. */
function toml(text: string): string {
  return JSON.stringify(text);
}

/** This function gives a TOML list of strings. */
function tomlList(items: readonly string[]): string {
  return `[${items.map(toml).join(", ")}]`;
}

/** This function gives the TOML lines of a filter of udev properties, in the order of the names. */
function tomlFilter(filter: Readonly<Record<string, string>>): string[] {
  return Object.keys(filter)
    .sort()
    .map((name) => `filter.${name} = ${toml(filter[name] ?? "")}`);
}

/** This function gives `answer.toml` of the automatic installer of Proxmox VE (8.4 or later: the keys are in kebab case). */
function proxmoxAnswer(install: ProxmoxInstall, hash: string): string {
  const network = install.network;
  const lines = [
    "[global]",
    `keyboard = ${toml(PROXMOX_KEYBOARDS[install.keyboard] ?? install.keyboard)}`,
    `country = ${toml(install.country)}`,
    `fqdn = ${toml(installFqdn(install))}`,
    `mailto = ${toml(install.mailto)}`,
    `timezone = ${toml(install.timezone)}`,
    `root-password-hashed = ${toml(hash)}`,
    ...(install.keys === undefined || install.keys.length === 0 ? [] : [`root-ssh-keys = ${tomlList(install.keys)}`]),
    "",
    "[network]",
    ...(network.source === "dhcp"
      ? ['source = "from-dhcp"']
      : ['source = "from-answer"', `cidr = ${toml(network.cidr)}`, `dns = ${toml(network.dns)}`, `gateway = ${toml(network.gateway)}`, ...tomlFilter(network.nic ?? {})]),
    "",
    "[disk-setup]",
    `filesystem = ${toml(install.filesystem)}`,
    ...("names" in install.disks ? [`disk-list = ${tomlList(install.disks.names)}`] : [...tomlFilter(install.disks.filter), ...(install.disks.match === undefined ? [] : [`filter-match = ${toml(install.disks.match)}`])]),
  ];
  const table = install.filesystem === "zfs" ? "zfs" : install.filesystem === "btrfs" ? "btrfs" : "lvm";
  if (install.raid !== undefined) lines.push(`${table}.raid = ${toml(install.raid)}`);
  if (install.hdsize !== undefined) lines.push(`${table}.hdsize = ${String(install.hdsize)}`);
  return `${lines.join("\n")}\n`;
}

/** This function gives `preseed.cfg` of the installer of Debian. Root logs in with its keys, and the installer makes no other user. */
function debianPreseed(install: DebianInstall, hash: string): string {
  const network = install.network;
  const keys = install.keys ?? [];
  const lines = [
    `d-i debian-installer/locale string ${install.locale}`,
    `d-i debian-installer/country string ${install.country.toUpperCase()}`,
    `d-i keyboard-configuration/xkb-keymap select ${install.keyboard}`,
    "d-i netcfg/choose_interface select auto",
    ...(network.source === "dhcp"
      ? []
      : [
          "d-i netcfg/disable_autoconfig boolean true",
          `d-i netcfg/get_ipaddress string ${network.cidr.split("/")[0] ?? ""}`,
          `d-i netcfg/get_netmask string ${ipv4Mask(Number(network.cidr.split("/")[1]))}`,
          `d-i netcfg/get_gateway string ${network.gateway}`,
          `d-i netcfg/get_nameservers string ${network.dns}`,
          "d-i netcfg/confirm_static boolean true",
        ]),
    `d-i netcfg/get_hostname string ${install.hostname}`,
    `d-i netcfg/get_domain string ${install.domain}`,
    `d-i netcfg/hostname string ${install.hostname}`,
    "d-i mirror/country string manual",
    "d-i mirror/http/hostname string deb.debian.org",
    "d-i mirror/http/directory string /debian",
    "d-i mirror/http/proxy string",
    "d-i passwd/make-user boolean false",
    `d-i passwd/root-password-crypted password ${hash}`,
    "d-i clock-setup/utc boolean true",
    `d-i time/zone string ${install.timezone}`,
    "d-i clock-setup/ntp boolean true",
    `d-i partman-auto/disk string ${install.disk}`,
    `d-i partman-auto/method string ${install.partitioning}`,
    "d-i partman-auto/choose_recipe select atomic",
    "d-i partman-auto-lvm/guided_size string max",
    "d-i partman-lvm/device_remove_lvm boolean true",
    "d-i partman-md/device_remove_md boolean true",
    "d-i partman-lvm/confirm boolean true",
    "d-i partman-lvm/confirm_nooverwrite boolean true",
    "d-i partman-partitioning/confirm_write_new_label boolean true",
    "d-i partman/choose_partition select finish",
    "d-i partman/confirm boolean true",
    "d-i partman/confirm_nooverwrite boolean true",
    "d-i apt-setup/cdrom/set-first boolean false",
    "tasksel tasksel/first multiselect standard, ssh-server",
    "popularity-contest popularity-contest/participate boolean false",
    "d-i grub-installer/only_debian boolean true",
    `d-i grub-installer/bootdev string ${install.disk}`,
    ...(keys.length === 0
      ? []
      : [
          `d-i preseed/late_command string mkdir -p -m 700 /target/root/.ssh; printf '%s\\n' ${keys.map((key) => `'${key}'`).join(" ")} > /target/root/.ssh/authorized_keys; chmod 600 /target/root/.ssh/authorized_keys`,
        ]),
    "d-i finish-install/reboot_in_progress note",
  ];
  return `${lines.join("\n")}\n`;
}

/**
 * This function gives the answer file of the install of a host: `answer.toml` for Proxmox VE, or `preseed.cfg` for Debian.
 *
 * - The layer has the install record of the host. Start the gate `checkSetup` first. This function examines only the form of the record.
 * - `values` has the value of each variable that the record reads. The hash of the root password has the form of a crypt(3) hash.
 *
 * The text holds the hash of the root password. Write it to a file that only its owner can read, and keep it out of each repository.
 * The function is pure.
 */
export function installAnswer(layer: SetupLayer, host: string, values: Readonly<Record<string, string>>): InstallAnswer {
  const install = (layer.installs ?? []).find((item) => item.host === host);
  if (install === undefined) return { ok: false, errors: [`The layer has no install record for the host "${host}".`] };
  const errors = installFormFaults(install);
  const name = install.rootPasswordHash.$var;
  const hash = values[name];
  if (hash === undefined) errors.push(`The variable "${name}" has no value.`);
  // The message does not repeat the value: it is a secret.
  else if (!PASSWORD_HASH_FORM.test(hash)) errors.push(`The value of the variable "${name}" is not a crypt(3) hash, for example the output of "mkpasswd".`);
  if (errors.length > 0 || hash === undefined) return { ok: false, errors };
  return install.system === "proxmox-ve" ? { ok: true, file: "answer.toml", text: proxmoxAnswer(install, hash) } : { ok: true, file: "preseed.cfg", text: debianPreseed(install, hash) };
}
