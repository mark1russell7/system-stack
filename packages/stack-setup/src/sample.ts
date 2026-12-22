import { STACK_SCHEMA, type Stack } from "@mark1russell7/system-stack";
import { SETUP_SCHEMA, type SetupLayer } from "./layer.ts";

/** The unit of the sample service. Each name in it is an example. */
const SAMPLE_UNIT = [
  "[Unit]",
  "Description=The alert program",
  "After=network-online.target",
  "Wants=network-online.target",
  "",
  "[Service]",
  "User=alerts",
  "EnvironmentFile=/etc/alerts/env",
  "ExecStart=/opt/alerts/alerts",
  "Restart=on-failure",
  "",
  "[Install]",
  "WantedBy=multi-user.target",
  "",
].join("\n");

/**
 * A sample setup layer for `SAMPLE_STACK` of the core. Each name, address and checksum is an example: the file at the address does not exist.
 *
 * - The profile `program` sets up the part `program-cloud` on the host `cloud-host`: the program, its environment file and its service.
 * - The profile `base` sets up the host itself: the packages, a swap file and the user of the program.
 *
 * The layer has `program` first. The part `program-cloud` needs `cloud-host`, so the order of the setup has `base` first.
 */
export const SAMPLE_SETUP: SetupLayer = {
  schema: SETUP_SCHEMA,
  variables: [{ name: "ALERTS_TOKEN", sensitive: true, description: "The token of the push service" }],
  profiles: [
    {
      name: "program",
      part: "program-cloud",
      hosts: ["cloud-host"],
      steps: [
        {
          kind: "download",
          id: "binary",
          url: "https://example.org/alerts/1.4.0/alerts",
          sha256: "0000000000000000000000000000000000000000000000000000000000000000",
          path: "/opt/alerts/alerts",
          mode: "755",
        },
        { kind: "file", id: "env", path: "/etc/alerts/env", text: ["ALERTS_TOKEN=", { $var: "ALERTS_TOKEN" }, "\n"], mode: "600" },
        { kind: "command", id: "data", run: ["install", "-d", "-o", "alerts", "-g", "alerts", "/var/lib/alerts"], check: ["test", "-d", "/var/lib/alerts"] },
        { kind: "service", id: "service", name: "alerts", unit: SAMPLE_UNIT },
      ],
    },
    {
      name: "base",
      part: "cloud-host",
      hosts: ["cloud-host"],
      steps: [
        { kind: "package", id: "packages", manager: "apt", names: ["ca-certificates", "curl"] },
        { kind: "swap", id: "swap", path: "/swapfile", mib: 1024 },
        { kind: "user", id: "user", name: "alerts", groups: ["systemd-journal"], shell: "/usr/sbin/nologin" },
      ],
    },
  ],
};

/** A sample stack with two hypervisors and the virtual machines on them, for `SAMPLE_VMS_SETUP`. Each name is an example. */
export const SAMPLE_VMS_STACK: Stack = {
  schema: STACK_SCHEMA,
  parts: [
    { id: "node-1", kind: "host", name: "The first hypervisor" },
    { id: "node-2", kind: "host", name: "The second hypervisor" },
    { id: "build-machines", kind: "service", name: "The virtual machines for builds", needs: [{ any: ["node-1", "node-2"] }] },
  ],
};

/**
 * A sample setup layer with a template of a virtual machine and two instances of it. A third machine needs only one more instance.
 * Each instance gives the name and the number of its machine.
 */
export const SAMPLE_VMS_SETUP: SetupLayer = {
  schema: SETUP_SCHEMA,
  profiles: [],
  templates: [
    {
      name: "vm",
      part: "build-machines",
      parameters: [
        { name: "vmid", description: "The number of the machine" },
        { name: "name", description: "The host name of the machine" },
      ],
      steps: [
        { kind: "file", id: "vendor", path: { $text: ["/var/lib/vz/snippets/", { $param: "name" }, ".yml"] }, text: ["#cloud-config\nhostname: ", { $param: "name" }, "\n"] },
        { kind: "command", id: "create", run: ["qm", "create", { $param: "vmid" }, "--name", { $param: "name" }, "--memory", "4096"], check: ["qm", "status", { $param: "vmid" }] },
      ],
    },
  ],
  instances: [
    { name: "build-1", templates: ["vm"], hosts: ["node-1"], values: { vmid: "100", name: "build-1" } },
    { name: "build-2", templates: ["vm"], hosts: ["node-2"], values: { vmid: "101", name: "build-2" } },
  ],
};

/** A sample stack with one Windows host, for `SAMPLE_WINDOWS_SETUP`. Each name is an example. */
export const SAMPLE_WINDOWS_STACK: Stack = {
  schema: STACK_SCHEMA,
  parts: [
    { id: "workstation", kind: "host", name: "A Windows computer of a developer" },
    { id: "runtime", kind: "service", name: "Node.js and its tools", needs: ["workstation"] },
    { id: "editor", kind: "service", name: "The editor", needs: ["workstation"] },
  ],
};

/**
 * A sample setup layer for a Windows host. `wingetConfiguration` gives its configuration file of WinGet.
 *
 * - The profile `runtime` installs a version of Node.js with `fnm`, and two global packages of npm for it.
 * - The profile `editor` installs the extensions of VS Code.
 * - The profile `base` installs the programs and sets Git. The two other parts need the host, so it comes first.
 */
export const SAMPLE_WINDOWS_SETUP: SetupLayer = {
  schema: SETUP_SCHEMA,
  systems: [{ host: "workstation", system: "windows" }],
  profiles: [
    {
      name: "runtime",
      part: "runtime",
      hosts: ["workstation"],
      steps: [
        { kind: "node", id: "node", versions: ["22.14.0", "24.21.0"], default: "24.21.0" },
        { kind: "npm", id: "packages", node: "24.21.0", packages: [{ name: "pnpm", version: "10.12.1" }, { name: "@example/tool" }] },
      ],
    },
    {
      name: "editor",
      part: "editor",
      hosts: ["workstation"],
      steps: [{ kind: "vscode", id: "extensions", extensions: [{ name: "ms-python.python" }, { name: "dbaeumer.vscode-eslint", version: "3.0.10" }] }],
    },
    {
      name: "base",
      part: "workstation",
      hosts: ["workstation"],
      steps: [
        { kind: "winget", id: "programs", packages: [{ id: "Git.Git", version: "2.47.1" }, { id: "Schniz.fnm" }, { id: "Microsoft.VisualStudioCode" }] },
        { kind: "git", id: "git", settings: { "init.defaultBranch": "main", "core.autocrlf": "input", "alias.last": "log -1 --format='%h %s'" } },
      ],
    },
  ],
};
