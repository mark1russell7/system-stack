// A false host for the setup script: a folder for its files, and small programs in place of the programs that need root.
// The script itself runs with the real `sh`, so its checks, its changes and its exit codes are the real ones.
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import type { Step } from "../src/index.ts";
import type { Place } from "./layers.ts";

/**
 * The programs of the false host. Each one keeps its state in the folder `$FAKE`: one file for each package and for each user.
 * `id` gives 0 for the caller, so the script starts. `id` for a name reads the state only.
 */
const PROGRAMS: Readonly<Record<string, string>> = {
  id: `case "$1 $#" in
  "-u 1") echo 0 ;;
  "-u 2") [ -f "$FAKE/users/$2" ] && echo 1500 ;;
  "-nG 2") [ -f "$FAKE/users/$2" ] && tr '\\n' ' ' <"$FAKE/groups/$2" ;;
  *) exit 9 ;;
esac`,
  "dpkg-query": `[ -f "$FAKE/packages/$3" ] && printf 'install ok installed'`,
  "apt-get": `[ "$1" = install ] || exit 0
shift
for name in "$@"; do case "$name" in -*) ;; *) : >"$FAKE/packages/$name" ;; esac; done`,
  getent: `[ -f "$FAKE/users/$2" ] && printf '%s:x:1500:1500::/home/%s:%s\\n' "$2" "$2" "$(cat "$FAKE/users/$2")"`,
  useradd: `printf '%s' "$3" >"$FAKE/users/$4"
: >"$FAKE/groups/$4"`,
  usermod: `case "$1" in
  --shell) printf '%s' "$2" >"$FAKE/users/$3" ;;
  -aG) printf '%s\\n' "$2" | tr ',' '\\n' >>"$FAKE/groups/$3" ;;
  *) exit 9 ;;
esac`,
};

/** The result of one start of a script. */
export interface Run {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

/** A false host. */
export interface FakeHost {
  /** The place that the generated steps write in. */
  readonly place: Place;
  /** This function starts a script with a mode and the values of the variables. */
  run(script: string, mode: "apply" | "check", variables: Readonly<Record<string, string>>): Run;
  /** This function gives each path of the host with its mode, its time of change and its text. */
  state(): Record<string, string>;
  /** This function changes what a step made: the mode of its file, the shell of its user or its packages. It gives `false` for an other step. */
  spoil(step: Step): boolean;
  /** This function removes all the files and the state of the host. */
  clear(): void;
  /** This function removes the host. */
  remove(): void;
}

/** This function makes a false host in the temporary folder of the system. */
export function fakeHost(): FakeHost {
  // The gate permits only safe characters in a path, and the real path has no link.
  const base = realpathSync(mkdtempSync(join(tmpdir(), "setup-")));
  const bin = join(base, "bin");
  const state = join(base, "state");
  const root = join(state, "root");
  mkdirSync(bin);
  for (const [name, code] of Object.entries(PROGRAMS)) {
    writeFileSync(join(bin, name), `#!/bin/sh\n${code}\n`);
    chmodSync(join(bin, name), 0o755);
  }
  const clear = (): void => {
    rmSync(state, { recursive: true, force: true });
    for (const folder of [root, ...["packages", "users", "groups"].map((name) => join(state, name))]) mkdirSync(folder, { recursive: true });
  };
  clear();
  const group = execFileSync("stat", ["-c", "%G", root], { encoding: "utf8" }).trim();
  return {
    place: { root, owner: userInfo().username, group },
    run(script, mode, variables) {
      const path = join(base, "setup.sh");
      writeFileSync(path, script);
      const env = { PATH: `${bin}:${process.env["PATH"] ?? "/usr/bin:/bin"}`, FAKE: state, TMPDIR: base, LC_ALL: "C", ...variables };
      const { status, stdout, stderr } = spawnSync("sh", [path, mode], { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
      return { status, stdout, stderr };
    },
    state() {
      const entries = readdirSync(state, { recursive: true, encoding: "utf8" }).sort();
      return Object.fromEntries(
        entries.map((name) => {
          const at = join(state, name);
          const info = statSync(at, { bigint: true });
          return [name, `${info.mode.toString(8)} ${String(info.ctimeNs)} ${info.isFile() ? readFileSync(at, "utf8") : ""}`];
        }),
      );
    },
    spoil(step) {
      if (step.kind === "file") chmodSync(step.path, 0o700);
      else if (step.kind === "user") writeFileSync(join(state, "users", step.name), "/bin/false");
      else if (step.kind === "package") for (const name of step.names) rmSync(join(state, "packages", name), { force: true });
      else return false;
      return true;
    },
    clear,
    remove: () => {
      rmSync(base, { recursive: true, force: true });
    },
  };
}
