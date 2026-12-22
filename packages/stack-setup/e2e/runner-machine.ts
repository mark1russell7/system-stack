// The records of the machine that windows-machine.e2e.ts makes on a runner of CI. They are sample records, and no person has this machine.
// Each package is small and public, and WinGet installs it. Thus no record has a name of an example.
import { SAMPLE_WINDOWS_STACK, SETUP_SCHEMA, type SetupLayer } from "../src/index.ts";

/** The `id` of the host. */
export const RUNNER_HOST = "workstation";

/** The version of Node.js of the machine. */
export const RUNNER_NODE = "22.14.0";

/** The version of pnpm of the machine. */
export const RUNNER_PNPM = "10.12.1";

/** The extension of VS Code of the machine. */
export const RUNNER_EXTENSION = "editorconfig.editorconfig";

/** The stack of the machine. */
export const RUNNER_STACK = SAMPLE_WINDOWS_STACK;

/** The setup of the machine. It has one step or more of each kind of a Windows step. */
export const RUNNER_SETUP: SetupLayer = {
  schema: SETUP_SCHEMA,
  systems: [{ host: RUNNER_HOST, system: "windows" }],
  profiles: [
    {
      name: "runtime",
      part: "runtime",
      hosts: [RUNNER_HOST],
      steps: [
        { kind: "node", id: "node", versions: [RUNNER_NODE], default: RUNNER_NODE },
        { kind: "npm", id: "packages", node: RUNNER_NODE, packages: [{ name: "pnpm", version: RUNNER_PNPM }] },
      ],
    },
    { name: "editor", part: "editor", hosts: [RUNNER_HOST], steps: [{ kind: "vscode", id: "extensions", extensions: [{ name: RUNNER_EXTENSION }] }] },
    {
      name: "base",
      part: "workstation",
      hosts: [RUNNER_HOST],
      steps: [
        { kind: "winget", id: "programs", packages: [{ id: "Git.Git" }, { id: "Schniz.fnm" }, { id: "Microsoft.VisualStudioCode" }] },
        { kind: "git", id: "git", settings: { "init.defaultBranch": "main" } },
      ],
    },
  ],
};
