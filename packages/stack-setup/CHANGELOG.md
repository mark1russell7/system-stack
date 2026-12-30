# @mark1russell7/stack-setup

## 0.6.7

### Patch Changes

- f66a600: `parseSetup` comes from `recordReader` of `@mark1russell7/system-stack/schema`. `routerSteps` uses `definedFields` of the core. The results and the texts of the faults are the same.
- Updated dependencies [f66a600]
  - @mark1russell7/system-stack@0.1.28

## 0.6.6

### Patch Changes

- 865cfcc: A router network can name its hosts (`hosts` of `RouterNetwork`, the type `RouterHost`). A host with MAC addresses gets a fixed DHCP lease and a DNS name. A host with none gets only a DNS name. `routerFaults` refuses a name, an address or a MAC address that is wrong or that comes two times.
- Updated dependencies [865cfcc]
  - @mark1russell7/system-stack@0.1.27

## 0.6.5

### Patch Changes

- f882c89: The range of each package of this repository in `dependencies` is a caret range (`^`), and not one exact version. An app that installs two packages of this repository can then get one copy of a shared package.

## 0.6.4

### Patch Changes

- db3ed2d: The gate refuses a record that holds a token or a private key. `checkSetup` examines each text of a layer with the token shapes of `@mark1russell7/text`, and it gives `setup-secret-exposed` with the address of the record. The fault does not repeat the token. The gate also refuses a Git setting with an API key, and a credential helper or an alias with a literal password.
  
  The rule: PATCH, because it is a fix. The documents of a layer already tell that no value is a secret, and a layer with no secret gives the same files.

## 0.6.3

### Patch Changes

- d85669c: `wingetUpdateScript` gives a PowerShell script that updates WinGet when it is older than `WINGET_LEAST_VERSION` (1.29.380). With an older WinGet, each package of the configuration file failed with `0x800706BA`, because the newest module of the resources cannot speak to its server process.

## 0.6.2

### Patch Changes

- ed95523: `needsIndex` of system-stack gives one index of the needs for each stack object. `stack-setup` reads it for the order of the profiles, the gate, the check of a vote and the WinGet file. Thus the setup files of all the hosts read the needs of each part one time. The files do not change.
- ed95523: The configuration file of WinGet keeps the progress text of `fnm` and `npm` out of the error stream. WinGet read that text as a fault: the unit failed, although Node.js was installed, and the units after it did not start. A real fault now shows the text of the program with its exit code.
- ed95523: `wingetServerFaults` reads the output of `winget configure`. It gives each resource that failed because the server process of WinGet did not answer (`0x800706BA`). A new try can repair this fault after the process `WINGET_SERVER` stops.
- Updated dependencies [ed95523]
  - @mark1russell7/system-stack@0.1.26

## 0.6.1

### Patch Changes

- 776c58c: The package comes from a build with newer versions of the build tools. Its API does not change.
- Updated dependencies [776c58c]
  - @mark1russell7/system-stack@0.1.25

## 0.6.0

### Minor Changes

- c6ff0e9: A service step has a state, and its unit is optional. `state` is `running`, `stopped` or `unchanged`. The state `stopped` disables and stops the service on `systemd` and on `procd`. A step with no `unit` operates on a service that is on the host, for example the service of a package. The gate has the new code `setup-service-twice`.
  
  MINOR, a breaking change before 1.0.0: `state` replaces `enable`. Write `state: "unchanged"` in place of `enable: false`, and remove `enable: true`. `ServiceStep.unit` can be `undefined`, so a reader of the field needs a check. A step with no `enable` gives the same script.
- c6ff0e9: A `service` step can reload its service after a change of its config: the new field `reloadOn` names the `file` and `download` steps that write the config. A run that stops before the reload does not lose it. The gate has the new code `setup-reload`.
  
  The rule: MINOR before 1.0.0, because `SetupCode` has a new member. A `switch` over each code that has no default does not compile until it knows the member.
- c6ff0e9: Templates with parameters. A template is a profile with parameters, and an instance gives the values and the hosts. Thus two machines of one kind need no copy of the steps, and a third machine needs one record. `expandSetup` gives the plain profiles. The gate has the new codes `setup-template`, `setup-template-twice`, `setup-instance-twice`, `setup-parameter` and `setup-parameter-unused`. `joinSetup` joins the templates and the instances of the fragments.
  
  MINOR: the fields `templates` and `instances` of a layer are optional, and a layer with no template gives the same script. The union `SetupCode` has new members.

### Patch Changes

- c6ff0e9: The vote of a host outside a Proxmox VE cluster. `voteNeed` gives the need of the cluster for the stack, `voteFaults` gives the faults of the record, and `voteProfiles` gives the setup of the vote host and of the nodes.
- c6ff0e9: A router can be behind a different router. The field `behind` of a zone names the private networks on its other side, and the steps refuse them to each forwarding. A forwarding with `private: true` can reach them.
- c6ff0e9: A `user` step operates on a host with the system `openwrt`. It writes the tables of the users with the tools of BusyBox, and its default shell is `/bin/ash`. The gate refuses the keys of `root` there, because the SSH server reads them from `/etc/dropbear/authorized_keys`.
  
  The rule: PATCH before 1.0.0, because it is a new feature and each layer that passes today gives the same script.

## 0.5.0

### Minor Changes

- fd7498a: A Windows target. `wingetConfiguration` gives the WinGet configuration file of a host with the system `windows`. The new steps are `winget`, `vscode`, `node`, `npm` and `git`: packages with versions, extensions of VS Code, versions of Node.js, global npm packages and Git settings. `setupScript` refuses a Windows host. The gate has the new codes `setup-tool` and `setup-tool-twice`. `joinSetup` keeps the system records of the fragments.
  
  MINOR: the unions `Step`, `HostSystem` and `SetupCode` have new members, so a `switch` over each kind needs new cases. A layer with the older steps gives the same script.

### Patch Changes

- Updated dependencies [8a522ae]
  - @mark1russell7/system-stack@0.1.24
