# @mark1russell7/stack-setup

The setup inside a host, from the records of a system stack. The package has typed steps, their order from the needs, a gate and a generator of a shell script. For a Windows host, it writes a configuration file of WinGet.

It is the setup add-on of [`@mark1russell7/system-stack`](../system-stack/README.md). The core knows only parts and needs. This package tells how a host gets its packages, users, files, programs, swap and services.

Nobody writes the script by hand. The script is a result of a query over the records, so it changes when the stack changes.

Each function is a plain function with no clock, no network and no file. Only the script makes changes, on the host that starts it.

## The rule

Each step checks before it changes. A step whose check passes changes nothing. Thus a second run of the script shows no change.

After a change, the check of the step must pass. If it does not pass, the script stops with a fault. The fault gives the number of the condition that fails, and no value.

The script holds no secret. A text reads a variable with `{ $var: "NAME" }`, and the script reads the value from its environment.

The generator starts with the gate. A layer with an error gives no script.

## The entries

| Entry | What it has |
| --- | --- |
| `@mark1russell7/stack-setup` | The records of a layer, the order of the profiles, the gate, the generator of the script, the writer of the WinGet configuration file, the writer of the answer files of the installers and a sample. |
| `@mark1russell7/stack-setup/schema` | `setupSchema`, the zod schema of a layer, with `parseSetup`. |
| `@mark1russell7/stack-setup/add-on` | `setupAddOn`, the add-on in the form of the layer contract of the core. |

The root entry has no schema library. Thus a page that only shows a script gets no zod.

## Install

```sh
npm install @mark1russell7/stack-setup @mark1russell7/system-stack
```

## A layer

A setup layer has variables and profiles. Its format has the name `setup/1`. A stack keeps it in `Stack.layers`, with the key `setup/1`.

A profile sets up one part of the stack on one or more hosts. It has a list of steps.

```ts
import type { SetupLayer } from "@mark1russell7/stack-setup";

const layer: SetupLayer = {
  schema: "setup/1",
  variables: [{ name: "APP_TOKEN", sensitive: true, description: "The token of the program" }],
  profiles: [
    {
      name: "app",
      part: "app",
      hosts: ["host-a"],
      steps: [
        { kind: "user", id: "user", name: "app", shell: "/usr/sbin/nologin" },
        { kind: "file", id: "env", path: "/etc/app/env", text: ["APP_TOKEN=", { $var: "APP_TOKEN" }, "\n"], mode: "600" },
      ],
    },
  ],
};
```

## A template and its instances

Two machines of one kind have the same steps, with different values: a number, a name and a host. A template has these steps one time, with parameters. An instance gives the values and the hosts. Thus a third machine needs one record, not a copy of each profile.

```ts
import type { SetupLayer } from "@mark1russell7/stack-setup";

const layer: SetupLayer = {
  schema: "setup/1",
  profiles: [],
  templates: [
    {
      name: "vm",
      part: "build-machines",
      parameters: [{ name: "vmid" }, { name: "name" }],
      steps: [
        { kind: "file", id: "vendor", path: { $text: ["/var/lib/vz/snippets/", { $param: "name" }, ".yml"] }, text: "#cloud-config\n" },
        { kind: "command", id: "create", run: ["qm", "create", { $param: "vmid" }, "--name", { $param: "name" }], check: ["qm", "status", { $param: "vmid" }] },
      ],
    },
  ],
  instances: [
    { name: "build-1", templates: ["vm"], hosts: ["node-1"], values: { vmid: "100", name: "build-1" } },
    { name: "build-2", templates: ["vm"], hosts: ["node-2"], values: { vmid: "101", name: "build-2" } },
  ],
};
```

- `{ $param: "vmid" }` is the value of a parameter. It can take the place of each string of a step. The `id`, the `kind`, the package manager and the `state` of a service cannot have one. A number and a flag have no parameter.
- `{ $text: ["vm", { $param: "vmid" }, "-nightly"] }` makes one string from its parts.
- One instance can use more than one template, for example the machine and its backup.
- The profile of an instance has the name of the template, `-` and the name of the instance, for example `vm-build-2`. The address of its step is `vm-build-2.create`.
- An instance can name a different part with the field `part`.

`expandSetup` gives the layer with a plain profile for each instance. The gate and the writers do this themselves. Thus the gate examines each value in its place, for example the form of a path.

A value is not a secret, because the script holds it. For a secret, a step reads a variable. The value can be the name of the variable, as `{ $var: { $param: "token" } }`. Thus each instance can have a secret of its own.

The sample `SAMPLE_VMS_SETUP` has the two machines, with its stack `SAMPLE_VMS_STACK`.

## The steps

| Kind | The change | The check |
| --- | --- | --- |
| `package` | It installs the packages with `apt-get`. On OpenWrt, it installs them with `apk` or `opkg`. | Each package is installed. |
| `user` | It makes a user with a home folder. It sets the login shell, the groups and the SSH keys. | The user has the shell, each group and the keys. |
| `file` | It writes a file with its text, its mode, its owner and its group. | The file has the text, the mode, the owner and the group. |
| `download` | It downloads a file over HTTPS, and it compares the SHA-256. After a transient error, it tries again 4 times in 120 seconds or less. | The file has the SHA-256 and the mode. |
| `archive` | It downloads an archive over HTTPS, and it compares the SHA-256. It extracts the archive into a new folder that only root can change, and puts this folder in the place of the old folder. | The mark file has its SHA-256. Root owns each file of the folder, and only root can change it and each folder above it. |
| `swap` | It makes a swap file of a size in MiB. It turns it on and adds it to `/etc/fstab`. | The file has the size, the swap is on, and `/etc/fstab` has it. |
| `service` | It writes the unit of a `systemd` service when the step has one, and it sets the state of the service. After a change of its config, it reloads the service. On OpenWrt, the unit is the init script of a `procd` service. | The unit has the text, and the service has the state, and no reload waits. |
| `command` | It starts a program with its arguments, as root or as a user. It can give a text on the standard input of the program. | Its own check command passes. |
| `uci` | It writes the named sections of one UCI config of OpenWrt, commits the config and reloads the services. | Each section has its type, and only its options and lists. |
| `winget` | On Windows, it installs packages of WinGet, each with an optional version. | Each package is installed with its version. |
| `vscode` | On Windows, it installs extensions of VS Code, each with an optional version. | Each extension is installed with its version. |
| `node` | On Windows, it installs exact versions of Node.js with `fnm`, and sets the default version. | Each version starts, and the default is the version of the step. |
| `npm` | On Windows, it installs global packages of npm, for one version of Node.js or for the npm of the `PATH`. | Each package is in the global list with its version. |
| `git` | On Windows, it sets global settings of Git. | Each setting has its value only. |

A `command` step starts its program through `env` or `runuser`. Thus no function or builtin of the shell is the program.

A `service` step has a `state`. The default is `running`.

| State | The service after the step |
| --- | --- |
| `running` | It is enabled, so it starts at each boot. It also operates after the step. |
| `stopped` | It is disabled, and it does not operate. |
| `unchanged` | The step does not change the state. It only writes the unit. |

A `service` step with no `unit` writes no file. Use it for a service that a package installs, for example `{ kind: "service", id: "mail", name: "exim4", state: "stopped" }`.

- The script fails when the host does not have the service. Put the `package` step before the `service` step.
- A `systemd` unit with no `[Install]` section has no enabled state, so the state `stopped` fails for it.
- Two steps of one host cannot set one service to different states.

The `input` of a `command` step goes to the program through the builtin `printf`. Other users cannot read the input of a process. Thus the input can hold a sensitive variable, for example a key to join a network.

The output of each change goes to the standard error, and thus to the log of the run. A program that prints its input puts the value in the log. Do not start the script with `sh -x`: the trace shows the `printf` line with the value.

The folder of an `archive` step is the folder of an app: `/opt/<name>`, `/srv/<name>` or `/usr/local/<name>`, or a folder in it. The FHS does not keep the name, so `/opt/lib` and `/usr/local/bin` are refused. The gate refuses each other folder, because the step replaces the whole folder.

Before the download, the step makes sure that only root can change each folder above the folder. Root owns each of these folders, and its group and other users cannot write in it. Thus no other user can put a link in the path between two commands. The step makes a folder above that is not there, with the mode `755`.

On some hosts, a group can write in `/opt` or `/usr/local`. For example, `/usr/local` of an old Debian host is `root:staff` with the mode `2775`. The step fails on such a host. To repair the host, start `chown root /usr/local` and `chmod go-w /usr/local` as root. Then the members of the group cannot write in the folder.

The step removes the write of the group and of other users, and the set-user-ID and set-group-ID bits, from each file of the archive. No other step of the host writes a path in the folder.

An `archive` step keeps a program of the old folder that operates. The old folder moves away before the new folder takes its place. The host needs `tar` and the program of the compression, for example `xz-utils` for a `.tar.xz` file.

After a `file` or `download` step changes a file in `/etc/apt/` or `/usr/share/keyrings/`, the next `package` step reads the lists of `apt` again. Thus the `package` step must come after the source step. Put it later in the same profile, or in a profile whose part needs the part of the source step.

### The reload of a service

A service reads its config when it starts. The field `reloadOn` of a `service` step names the `file` and `download` steps that write this config.

```ts
import type { Step } from "@mark1russell7/stack-setup";

const steps: Step[] = [
  { kind: "file", id: "config", path: "/etc/proxy/proxy.conf", text: "listen 8080\n" },
  { kind: "service", id: "service", name: "proxy", unit: "[Service]\nExecStart=/usr/bin/proxy\n", reloadOn: ["config"] },
];
```

- Each step of `reloadOn` is in the same profile, before the `service` step. The gate gives the fault `setup-reload` for each other name.
- On Debian, the reload is `systemctl reload-or-restart`. A unit with no `ExecReload` restarts.
- On OpenWrt, the reload is the command `reload` of the init script. A `procd` service sees a new config only when its init script names the file with `procd_set_param file`, or has a function `reload_service`.
- A new unit restarts the service, and a restart reads the config. Thus the step does not also reload the service.
- The config step makes the file `/var/run/stack-setup-<name>.reload` before it changes the config. The `service` step removes this file after the reload.
- Thus a run that stops between the two steps loses no reload: the next run does it. A boot empties the folder, and it reads the new config.
- When a reload fails, the step fails and the file stays.
- The mode `check` reports the `service` step as a change when it finds a change of the config.

## The systems of the hosts

The field `systems` of a layer gives the system of a host. A host with no record has the system `debian`.

| System | The steps | The tools |
| --- | --- | --- |
| `debian` | `package`, `user`, `file`, `download`, `archive`, `swap`, `service` and `command` | `apt-get`, `systemd` and the GNU tools |
| `openwrt` | `package`, `user`, `file`, `service`, `command` and `uci` | `uci`, `apk` or `opkg`, `procd` and the tools of BusyBox |
| `windows` | `winget`, `vscode`, `node`, `npm` and `git` | WinGet 1.29.380 or later, and its DSC resources. It has no script. |

On `openwrt`, a `command` step operates as root, because OpenWrt has no `runuser`.

```ts
const layer: SetupLayer = {
  schema: "setup/1",
  variables: [{ name: "WIFI_KEY", sensitive: true }],
  systems: [{ host: "router", system: "openwrt" }],
  profiles: [
    {
      name: "net",
      part: "router",
      hosts: ["router"],
      steps: [
        {
          kind: "uci",
          id: "wifi",
          config: "wireless",
          sections: [{ name: "home", type: "wifi-iface", options: { ssid: "home", key: { $var: "WIFI_KEY" } } }],
          reload: ["network"],
        },
      ],
    },
  ],
};
```

A `uci` step owns each section that it names. The check compares each section with `uci show`. A section with a different type, a different value or an extra option is a change.

- The change removes each section that is different, and writes it again. It does not change the other sections of the config.
- The change writes the commands to a temporary file that only root can read. One `uci batch` reads the file. Thus no value is in the arguments of a process.
- If a value fails, the change makes no change to the config. A config with changes that are not committed stops the step, because `uci commit` commits them too.
- A step that reads a sensitive variable keeps the file of its config at the mode `600`.
- A text cannot have a line break, because `uci batch` reads one command on each line.
- The step names each section. It does not change an anonymous section, for example `@wifi-iface[0]`. Give the section a name first.
- A step with `whole: true` holds the whole config. The change removes each other section, also each anonymous section. Thus a step can replace the config of an image.
- The check of a whole step also compares the names of the sections of the config with the names of the step.
- The check does not tell a list of one item from an option with the same text.

### The packages, files and services of a router

A package step of a router has the manager `openwrt`. The gate refuses the manager `apt` on OpenWrt, and the manager `openwrt` on Debian.

- The script finds the tool when it starts. It uses `apk` when the host has it, and `opkg` on each other host.
- OpenWrt 25.12 replaced `opkg` with `apk`, and the names of the packages did not change. Thus one layer serves a router before and after an upgrade.
- The check asks `apk info -e` or `opkg list-installed` for each package.
- The change installs only the packages that are not installed. Before the first install of a run, it reads the lists of the packages with `apk update` or `opkg update`.
- A step that installs nothing does not read the lists. Thus a run with no change needs no network.
- After a file step changes a file in `/etc/opkg/` or `/etc/apk/`, the next package step reads the lists again.

A file step of a router uses only the tools of BusyBox. BusyBox on OpenWrt has no `stat` and no `install`.

- The check compares the text with `cmp`. It reads the mode, the owner and the group with `ls -ln`, as numbers.
- `id -u` gives the number of the owner. `/etc/group` gives the number of the group.
- The change copies the text to a new file next to the path, with the mode 600. Then it sets the owner, the group and the mode, and renames the new file to the path.
- Thus the path has the old file or the full new file.

A service step of a router writes the init script `/etc/init.d/<name>` with the mode 755. The field `unit` holds the text of the init script.

- The check asks the init script with `enabled` and `running`. Each `procd` service has these commands.
- The change starts `enable` when the service is not enabled. After a new init script, it starts `restart`. Else it starts `start` when the service does not operate.
- For the state `stopped`, the change starts `disable` and `stop`. Then it waits 10 seconds or less, because `procd` stops a process after the command ends.
- A service of a package has its own init script. Use a step with no `unit` for it.
- An init script that does not use `procd` has no true answer for `running`. Use a `command` step for it, for example `["/etc/init.d/app", "enable"]` with the check `["/etc/init.d/app", "enabled"]`.

### The users of a router

OpenWrt has no `useradd`, `usermod` and `getent`. A user step of a router reads and writes `/etc/passwd`, `/etc/group` and `/etc/shadow` with `awk`.

- A new user gets the first number from 1000 that no user and no group has, its own group and the home folder `/home/<name>`.
- The user has no password. It logs in only with a key. The default shell is `/bin/ash`.
- The change writes a new table next to the old table, and renames it. A new table with fewer lines than the old table stops the step.
- The group and the line in `/etc/shadow` come before the line in `/etc/passwd`. Thus the next run completes a run that stopped.
- Each group of the step is in `/etc/group` before the step. A group that is not there stops the step.
- The SSH server of OpenWrt reads the keys of `root` from `/etc/dropbear/authorized_keys`. The gate refuses `keys` for `root`: write that file with a `file` step.
- An upgrade of the firmware keeps only the files of its list. The list has the three tables, and it does not have `/home`. Start the script again after an upgrade, and it makes the home folder and the keys again. Or add `/home` to `/etc/sysupgrade.conf`.

### The network of a router

A `RouterNetwork` record gives the network of one OpenWrt router: its bridges, interfaces, DHCP pools, hosts, firewall zones, forwardings, radios and Wi-Fi networks.

- `routerSteps(router)` gives one whole `uci` step for each of the configs `network`, `dhcp` and `firewall`. A network with a radio also gets a step for `wireless`.
- Each step reloads its services. The options of the record start from the defaults of OpenWrt 24.10.
- A zone with `masquerade: true` goes to the internet. Its step also adds the rules of OpenWrt for such a zone: DHCP renew, ping, IGMP, DHCPv6, MLD and ICMPv6.
- The field `behind` of a zone names the private networks on its other side, for example the home LAN of a main router. Each forwarding to the zone then gets a rule that refuses them.
- A forwarding with `private: true` can also reach those networks. Thus a network of virtual machines goes to the internet and not to the home LAN.
- `hosts` gives a fixed address and a DNS name to each host. A host with MAC addresses gets its address from DHCP (a `host` section). A host with none sets its address itself, and the router gives only its name (a `domain` section).
- `routerFaults(router)` gives the faults of a record before the steps exist. Give the steps only a record with no fault.

| Code | Meaning |
| --- | --- |
| `router-name` | A name does not have its form, or a section of the steps has the name. |
| `router-twice` | Two records of one kind have one name. Or two hosts have one address or one MAC address, or a host has the address of the router. |
| `router-reference` | A record names a bridge, an interface, a zone or a radio that the network does not have. Or a host with a MAC address is on an interface with no DHCP pool. |
| `router-address` | A static interface has no address, a DHCP pool is not on a static interface, or a number is not valid. Or a network in `behind`, the address of a host or its MAC address does not have its form. |
| `router-zone` | An interface is in two zones, or in no zone. |
| `router-key` | A Wi-Fi key does not read a variable, a Wi-Fi network with encryption has no key, or an open network has a key. |

The record has the addresses in the forms of UCI, for example `192.0.2.1` and `255.255.255.0`. The function examines only the form of the networks in `behind` and of the hosts. Thus it does not find two subnets that overlap, or a host outside its subnet.

### The vote of a cluster

A cluster of Proxmox VE operates when more than half of its votes are there. With two nodes, the stop of one node stops the cluster. A small host outside the cluster gives a third vote.

- `voteNeed(vote)` gives the need of the cluster: 2 of the two nodes and the vote host. Put it in the stack, so that the risk queries count the vote.
- `voteFaults(vote, stack)` gives the faults of the record. It refuses a vote host that is a node or needs a node.
- `voteProfiles(vote)` gives the setup profiles: `corosync-qnetd` on the vote host, `corosync-qdevice` on each node, and the join from the last node.

```ts
const vote = { cluster: "cluster", nodes: ["node-a", "node-b"], host: "vote", address: "192.0.2.9" };
const layer = { schema: SETUP_SCHEMA, profiles: voteProfiles(vote) };
```

Before the join, do these steps:

1. Let each node reach the TCP port 5403 (`VOTE_PORT`) of the vote host.
2. Let the last node reach SSH of the vote host. Add the public key of its `root` to `root` of the vote host.
3. Examine the SSH host key of the vote host, and accept it on the last node.
4. Start the script of the vote host first, and the script of the last node last.

After the join, `pvecm status` shows the vote. The check of the setup reads only the config of the cluster.

## The order

`profileOrder` gives the profiles of a host in the order of the needs. A profile comes after each profile of the host whose part its part needs.

Two profiles whose parts need each other make a cycle. The gate gives the fault `setup-cycle` for it.

The needs come from `needsIndex` of the core. The order, the gate, the check of a vote and the two writers read one index. Thus the package reads the needs of each part one time for each stack object, also for the files of many hosts. Give the same stack object to each call, and make a new object for a change.

The test `src/needs-reads.test.ts` counts the reads. It fails when a function reads the needs again.

The record `bench/needs-index.json` has the time before and after this index, for the scripts of 6 hosts. The stack has 300 parts, and the layer has 120 profiles.

| Code | Median of 12 processes | 10th to 90th percentile |
| --- | --- | --- |
| Before the index | 105.6 ms | 99.0 to 116.3 ms |
| With the index | 1.63 ms | 1.57 to 1.69 ms |
| With the index, a second time | 1.60 ms | 1.51 to 1.67 ms |

The run is of 2026-12-23, on a shared virtual machine with a Ryzen 9 9950X. Read the ratio of the rows, and not the times. The record is no gate. This command makes a new record from two checkouts:

```sh
pnpm --filter @mark1russell7/stack-setup run bench --before <checkout> --after <checkout> --out <file>
```

## The gate

`checkSetup` gives each fault of a layer for a stack. A list with no error tells that the gate passes.

| Code | Level | The fault |
| --- | --- | --- |
| `setup-name` | error | A name does not have its form: the name of a profile, a variable, a user, a group, a service or a package, or the `id` of a step. |
| `setup-variable-twice` | error | The layer has two variables with one name. |
| `setup-profile-twice` | error | The layer has two profiles with one name. |
| `setup-step-twice` | error | A profile has two steps with one `id`. |
| `setup-part` | error | The part of a profile is not a part of the stack. |
| `setup-host` | error | A profile names no host. Or a profile or an install record names a host that is not a part of the stack. |
| `setup-variable` | error | A text reads a variable that the layer does not have. |
| `setup-secret-exposed` | error | A sensitive variable is in a unit, in the arguments of a command or in a file that each user can read. Or a record holds a token or a private key. Or a Git setting can hold a secret. Or the variable of a root password hash is not sensitive. |
| `setup-text` | error | A text has the character NUL, or a key is not one line. |
| `setup-path` | error | A path is not an absolute path of the safe characters. |
| `setup-path-twice` | error | Two steps of one host write one path. Or a step writes a path in the folder of an `archive` step, or the file of a UCI config. |
| `setup-user-twice` | error | Two steps of one host set up one user. |
| `setup-mode` | error | A mode is not a mode in octal. |
| `setup-url` | error | An address is not an HTTPS address with a host name. An address with a user or a password is a fault. |
| `setup-sha256` | error | A SHA-256 is not 64 lowercase hexadecimal digits. |
| `setup-swap-size` | error | The size of a swap file is not a whole number of MiB from 1 to 65536. |
| `setup-archive` | error | The folder of an archive is not the folder of an app in `/opt`, `/srv` or `/usr/local`. Or its mark is not in the folder, or its count to strip is not 0 to 16. |
| `setup-program` | error | A command is empty, or its first argument is not a literal program. |
| `setup-cycle` | error | The parts of the profiles of one host need each other. |
| `setup-install` | error | A field of an install record does not have its form. |
| `setup-install-twice` | error | The layer has two install records for one host. |
| `setup-system` | error | A step, a package manager or the keys of `root` cannot operate on the system of its host. Or a host with an install record has a system that is not `debian`. |
| `setup-system-twice` | error | The layer has two system records for one host. |
| `setup-uci` | error | A name of a `uci` step does not have its form, a list has no item, or a literal text has a line break. |
| `setup-uci-twice` | error | Two `uci` steps of one host set one section. Or a step holds a whole config, and another step of the host writes the same config. |
| `setup-tool` | error | A name or a version of a step of Windows does not have its form. Or no `node` step before an `npm` step installs its version of Node.js. |
| `setup-tool-twice` | error | Two items of the steps of one Windows host set up the same thing. |
| `setup-service-twice` | error | Two `service` steps of one host set one service to different states. |
| `setup-reload` | error | A `service` step reloads on a step that is not a `file` or `download` step before it in the profile. Or the state of the step is not `running`. |
| `setup-template` | error | An instance names a template that the layer does not have. |
| `setup-template-twice` | error | The layer has two templates with one name. |
| `setup-instance-twice` | error | The layer has two instances with one name. |
| `setup-parameter` | error | A step reads a parameter that its template does not have, or a template has one parameter two times. Or an instance has no value for a parameter, or a value for no parameter. |
| `setup-variable-unused` | warning | No step reads a variable. |
| `setup-parameter-unused` | warning | No step of a template reads a parameter. |
| `setup-empty` | warning | A profile has no step, a package step names no package, a `uci` step names no section, or a step of Windows names nothing. Or a template has no instance, or an instance names no template. Or a `service` step has no unit and the state `unchanged`. |

## The script

`setupScript` gives the script of one host. The script is POSIX `sh`, and it passes `shellcheck -s sh`. It needs root and the tools of the system of the host.

```ts
import { SAMPLE_STACK } from "@mark1russell7/system-stack";
import { SAMPLE_SETUP, setupScript } from "@mark1russell7/stack-setup";

const result = setupScript(SAMPLE_SETUP, SAMPLE_STACK, "cloud-host");
if (result.ok) console.log(result.script);
```

The first argument of the script is the mode:

- `apply` makes each change. It is the default.
- `check` makes no change. It tells each step that has a change.

Give the value of each variable in the environment of the script. The mode `check` needs only the variables that a check reads. It does not need the `input` of a command step.

```sh
sudo env APP_TOKEN="$APP_TOKEN" sh setup.sh check
```

| Exit code | The result |
| --- | --- |
| 0 | Each step is ok. |
| 1 | A step failed. |
| 2 | The mode `check` found a change. |
| 64 | A usage fault: a mode that is not known, a start that is not root, or a variable with no value. |

Each step writes one line: `ok`, `change` or `changed`, and the address of the step. The last line gives the count of the changes.

In the mode `check`, a step with a change also writes one line on the standard error, for example `check: app.node: the condition 5 of the check fails`. The number is the code of `return` after the condition in the check function of the step.

## The configuration file of a Windows host

`wingetConfiguration` gives the configuration file of WinGet for one host with the system `windows`. The file is YAML in the format `0.2.0` of WinGet.

```ts
import { SAMPLE_WINDOWS_SETUP, SAMPLE_WINDOWS_STACK, wingetConfiguration } from "@mark1russell7/stack-setup";

const result = wingetConfiguration(SAMPLE_WINDOWS_SETUP, SAMPLE_WINDOWS_STACK, "workstation");
if (result.ok) console.log(result.configuration);
```

The setup needs WinGet 1.29.380 or later, and a new Windows can have an older version. `wingetUpdateScript` gives a PowerShell script that updates it. The script changes nothing when WinGet is new enough. In all other cases, it installs the module `Microsoft.WinGet.Client` for the user, and the module installs the newest WinGet.

Write the script to a file with the name `update-winget.ps1`, and the configuration to a file with the name `configuration.winget`. Then start them on the host:

```sh
powershell -ExecutionPolicy Bypass -File update-winget.ps1
winget configure test -f configuration.winget
winget configure -f configuration.winget
```

The first command updates WinGet. The second command tells which records the host does not have. The third command makes the changes. Each resource tests the host before it changes it, so a second start changes nothing.

- Each resource has the address of its step and a number for its `id`, for example `base.programs.1`.
- WinGet can start two resources at the same time. Thus each resource names the resources that must come before it, from the order of the steps and the needs of the stack.
- A fault stops only the resources that need the resource with the fault.
- WinGet replaces a package whose version is different from the record. When the installed version is newer, WinGet removes the package and installs the older version. Thus give no version to a program that updates itself.
- A `vscode` step needs VS Code, a `node` step needs the package `Schniz.fnm`, and a `git` step needs Git. Put a `winget` step with these packages before them.
- The `npm` of a version of Node.js has its own global packages. The gate makes sure that a `node` step before the `npm` step installs the version.
- With a WinGet older than 1.29.380, each package fails with the error `0x800706BA`. WinGet downloads the newest module of its resources, and that module cannot speak to the old server process. A new try does not repair it. Start the update script.
- A new WinGet can also give this error, when its server process stops to answer. Wait for the end of the process `WindowsPackageManagerServer`, then start `winget configure` again. `wingetServerFaults` reads the output of WinGet and gives each resource with this fault.
- The step `node` does not change the profile of PowerShell. To get `node` in each new shell, add the line of `fnm env` to your profile.

The packages use the resource `Microsoft.WinGet.DSC/WinGetPackage`, and the extensions use `Microsoft.VSCode.Dsc/VSCodeExtension`. The PowerShell Gallery has only a prerelease of the second module, so the file permits it. No resource sets an exact version of an npm package, a version of Node.js or each Git setting. These steps use the resource `PSDscResources/Script` with PowerShell code.

The file is plain text, and each user of the file can read it. Thus a step of Windows reads no variable. The gate refuses a Git setting that can hold a secret. Such a setting is an extra header, a password, a token or an API key. An address with a password and an HTTP address with a user are also refused. A credential helper and an alias are commands, so the gate refuses a literal password in them. The command `!gh auth git-credential` reads the token from a program, so it passes.

The gate also refuses a token in each text of a layer, for each system. It knows the tokens of GitHub, npm, Anthropic, AWS and Slack, a Bearer credential and a private key. The fault gives the address of the record and not the token. The gate cannot tell a password in a plain text. Put no secret in a record.

## The install of the system

The script sets up a host that has its system. Before the script, an installer puts the system on the host with no question. The field `installs` of a layer has one install record for each host that has one.

| System | The installer | The answer file |
| --- | --- | --- |
| `proxmox-ve` | The automatic installer of Proxmox VE 8.4 or later | `answer.toml` |
| `debian` | The Debian installer with a preseed file | `preseed.cfg` |

A record has the host name, the domain, the time zone, the keyboard, the country, the network and the SSH keys of root. It also names the disks that the installer erases. Each other disk keeps its data.

```ts
import { installAnswer, type ProxmoxInstall } from "@mark1russell7/stack-setup";

const install: ProxmoxInstall = {
  system: "proxmox-ve",
  host: "host-a",
  hostname: "pve-a",
  domain: "example.test",
  timezone: "UTC",
  keyboard: "us",
  country: "us",
  rootPasswordHash: { $var: "ROOT_HASH" },
  keys: ["ssh-ed25519 AAAA... owner"],
  network: { source: "dhcp" },
  disks: { filter: { ID_PATH: "pci-0000:01:00.0-nvme-1" } },
  filesystem: "ext4",
  mailto: "root@localhost",
};
const layer = { schema: "setup/1" as const, variables: [{ name: "ROOT_HASH", sensitive: true }], profiles: [], installs: [install] };
const answer = installAnswer(layer, "host-a", { ROOT_HASH: process.env.ROOT_HASH ?? "" });
```

- The record holds no password. The field `rootPasswordHash` reads a sensitive variable, and the writer gets its value. The value is a crypt(3) hash, for example the output of `mkpasswd`.
- The answer file holds the hash. Write it to a file that only its owner can read, and keep it out of each repository.
- A kernel name, for example `nvme0n1`, can change between boots on a host with two or more disks of one kind. A filter on `ID_PATH` names the slot, and it does not change.
- Check `answer.toml` with `proxmox-auto-install-assistant validate-answer` before the install.
- The gate examines the form of each record. `installAnswer` does not start the gate: start `checkSetup` first.

### The install image of Proxmox VE

The workflow `install-image` prepares the ISO of Proxmox VE for an install with no question. The image holds no answer file and no secret, so one image serves each host. The installer reads `answer.toml` from a FAT32 partition with the label `PROXMOX-AIS`.

1. Start the workflow with `gh workflow run install-image.yml`.
2. Wait for the job `boot`. It installs the image in a virtual machine with a test answer, and it fails if the disk has no system.
3. Download the artifact `install-image`. Compare the SHA-256 sum of the ISO with its file `.sha256`.
4. Write the ISO to a USB stick in DD mode, for example with Rufus.
5. Format a second USB stick as FAT32 with the label `PROXMOX-AIS`. Copy `answer.toml` to its root folder.
6. Put the two sticks in the host, and start the host from the first stick. The installer erases the disks that the answer file names.

### The install image of Debian

The workflow `debian-image` prepares the netinst ISO of Debian for an install with no question. The image holds no preseed answer and no secret, so one image serves each host. A loader in the image reads `preseed.cfg` from the root folder of a FAT32 USB stick.

1. Start the workflow with `gh workflow run debian-image.yml`.
2. Wait for the jobs `boot`. They install the image in a virtual machine with a test preseed file, with BIOS and with UEFI. A job fails if the disk has no system with the host name of the test file.
3. Download the artifact `debian-image`. Compare the SHA-256 sum of the ISO with its file `.sha256`.
4. Write the ISO to a USB stick in DD mode, for example with Rufus.
5. Format a second USB stick as FAT32, for example with the label `PRESEED`. Copy `preseed.cfg` to its root folder.
6. Put the two sticks in the host, and start the host from the first stick. The installer erases the disk that the preseed file names.

- The loader waits 60 seconds for the stick. With no stick, the installer asks each question, and it erases no disk without a question.
- The loader removes the carriage returns of a file that Windows wrote.

## The property tests

The tests `src/*.property.test.ts` make stacks and layers from a seed. The name of each property gives its seed, so each run has the same cases.

- A layer with no error gives a script. A layer with an error gives its faults and no script.
- A template with one instance gives the script of the plain profile, with a parameter in each string of its steps.
- The order has each profile of a host one time, after each profile whose part it needs.
- The script runs with `sh` on a false host in a temporary folder. The second start changes nothing, and the mode `check` changes nothing.

## The test on a host

A unit test cannot tell if a shell operates the script correctly. The test `e2e/setup.e2e.ts` starts a script on a CI runner, which is a new machine for each job.

The test examines `shellcheck` and the exit codes. It examines a first start with changes, and a second start with no change. It also examines the records on the host, the repair of a changed file and the reload of its service.

```sh
pnpm --filter @mark1russell7/stack-setup run test:setup
```

The test needs root through `sudo`. Start it only on a machine that you can discard.

The test `e2e/openwrt.e2e.ts` starts a script with `uci` steps in a container of OpenWrt. The CI job `setup-openwrt` starts it for each supported release, with an image pinned by its digest. It needs `docker` and `shellcheck`.

The test `e2e/router.e2e.ts` gives the steps of a router network to the same container. The steps replace the configs of the image, and a second start changes nothing.

The test `e2e/openwrt-steps.e2e.ts` gives a package step, a user step, a file step and a service step to the same container. It installs a small package from the feeds of OpenWrt, so it needs the network. The container has no `procd`, so the init script of the test keeps its state in files.

```sh
OPENWRT_IMAGE=openwrt/rootfs:x86-64-24.10.8@sha256:<digest> pnpm --filter @mark1russell7/stack-setup run test:openwrt
```

The test `e2e/winget.e2e.ts` gives the sample file to a real WinGet. Then it applies and tests two Git settings. It needs a Windows host with WinGet and Git. It changes the global settings of Git, so start it only on a machine that you can discard.

```sh
pnpm --filter @mark1russell7/stack-setup run test:winget
```

### The time to a working machine

The workflow `windows-machine.yml` measures the time from a fresh Windows machine to a working machine. It uses a new runner of CI and sample records only.

- The update script comes first, and its time is in the record. The image of the runner does not always have the same version of WinGet.
- WinGet makes the machine from the records: programs, a version of Node.js, a global npm package, an extension and a Git setting.
- `winget configure test` then passes, and each program starts in a new terminal. A machine that fails one of these checks gives no record.
- The record `setup-time.json` has the time of each phase, the image of the runner and the version of WinGet. It is an artifact of the job.
- The job fails when the time is above `SETUP_LIMIT_SECONDS`. The limit is 1800 seconds. A start by a person can give a different limit, for example 1 second to see the job fail.
- When the server process of WinGet does not answer, the test waits for the end of this process, for 5 minutes at most. Then it starts WinGet again, two times at most. The log and the summary of the job have each try. The time of the new tries is in the record.
- A runner has some programs before the setup, for example Git. The record names them. An empty machine thus needs more time.

The test installs programs, so start it only on a machine that you can discard:

```sh
pnpm --filter @mark1russell7/stack-setup run test:machine
```

## License

MIT
