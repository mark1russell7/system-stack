# @mark1russell7/stack-setup

## 0.5.0

### Minor Changes

- fd7498a: A Windows target. `wingetConfiguration` gives the WinGet configuration file of a host with the system `windows`. The new steps are `winget`, `vscode`, `node`, `npm` and `git`: packages with versions, extensions of VS Code, versions of Node.js, global npm packages and Git settings. `setupScript` refuses a Windows host. The gate has the new codes `setup-tool` and `setup-tool-twice`. `joinSetup` keeps the system records of the fragments.
  
  MINOR: the unions `Step`, `HostSystem` and `SetupCode` have new members, so a `switch` over each kind needs new cases. A layer with the older steps gives the same script.

### Patch Changes

- Updated dependencies [8a522ae]
  - @mark1russell7/system-stack@0.1.24
