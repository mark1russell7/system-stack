import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

// A false host for a run of a setup script in a unit test, with no root. The folders of the host are in a temporary folder, and the
// tools that need root are stubs. The shell, awk, cmp, cp and mv are real. The end-to-end tests examine the script on a real system.

/** The result of one run of a script. */
interface FalseRun {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

/** A false host. */
export interface FalseHost {
  /** The text of an init script that writes each call to the log. */
  readonly initScript: string;
  /** This function starts a script in a mode, with the paths of the host in place of the real paths. */
  run(script: string, mode: string): FalseRun;
  /** This function gives the calls of the service manager after the last call of this function. */
  calls(): string[];
  /** This function makes the reload of a service fail, or pass again. */
  failReload(fails: boolean): void;
  has(path: string): boolean;
  read(path: string): string;
  /** This function writes a file of the host. */
  write(path: string, text: string): void;
  /** This function gives the mode of a file, for example `644`. */
  mode(path: string): string;
  /** This function gives the calls of `chown`: the owner, the group and the path. */
  owners(): string[];
  /** This function removes a folder of the host. */
  drop(path: string): void;
  /** This function makes a link to a folder of the host. */
  link(to: string, path: string): void;
  /** This function puts a shell script in the place of a program. */
  stub(name: string, lines: readonly string[]): void;
  /** This function removes the host. */
  remove(): void;
}

/** The folders of a script that the false host has. */
const FOLDERS = /\/(etc|home|var\/run)(?=\/|\b)/g;

/** This function makes a false host. Its files are in a new temporary folder. */
export function falseHost(): FalseHost {
  const root = mkdtempSync(join(tmpdir(), "stack-setup-host-"));
  const bin = join(root, "bin");
  const log = join(root, "log");
  const broken = join(root, "broken");
  const state = join(root, "state");
  const uid = String(process.getuid?.() ?? 0);
  const gid = String(process.getgid?.() ?? 0);
  const at = (path: string): string => join(root, path);
  const write = (path: string, text: string): void => {
    mkdirSync(dirname(at(path)), { recursive: true });
    writeFileSync(at(path), text);
  };
  const stub = (name: string, lines: readonly string[]): void => {
    write(`bin/${name}`, ["#!/bin/sh", ...lines, ""].join("\n"));
    chmodSync(join(bin, name), 0o755);
  };
  mkdirSync(state, { recursive: true });
  // The owner of each file is the user of the test, so root and each new user of the host have the number of that user in `id`.
  write("etc/passwd", "root:x:0:0:root:/root:/bin/ash\n");
  write("etc/group", `root:x:${gid}:\n`);
  stub("id", [
    'case "$*" in',
    "  -u) echo 0 ;;",
    `  "-u "*) awk -F: -v name="$2" -v id=${uid} '$1 == name { print id; found = 1 } END { exit !found }' ${at("etc/passwd")} ;;`,
    // Each file has the group of the user of the test, which is the group `root` of the host.
    `  "-gn "*) echo root ;;`,
    `  "-nG "*) awk -F: -v name="$2" 'FNR == NR { if ($1 == name) gid = $4; next } $3 == gid || index("," $4 ",", "," name ",") { printf "%s ", $1 } END { print "" }' ${at("etc/passwd")} ${at("etc/group")} ;;`,
    "esac",
  ]);
  stub("chown", [`echo "$*" >>${join(root, "owners")}`]);
  stub("stat", [`[ "$1 $2" = "-c %a %U %G" ] || exit 1`, 'echo "$(/usr/bin/stat -c %a "$3") root root"']);
  stub("install", ['[ "$1 $2 $4 $5 $6 $7" = "-D -m -o root -g root" ] || exit 1', '/usr/bin/install -D -m "$3" "$8" "$9"']);
  const manager = [
    `echo "$*" >>${log}`,
    'case "$1" in',
    `  is-enabled) [ -e ${state}/enabled ] ;;`,
    `  is-active) [ -e ${state}/running ] ;;`,
    `  enable) touch ${state}/enabled ;;`,
    `  start | restart) touch ${state}/running ;;`,
    `  reload-or-restart) [ ! -e ${broken} ] && touch ${state}/running ;;`,
    "esac",
  ];
  stub("systemctl", manager);
  const initScript = [
    "#!/bin/sh",
    'case "$1" in',
    `  enabled) [ -e ${state}/enabled ]; exit ;;`,
    `  running) [ -e ${state}/running ]; exit ;;`,
    "esac",
    `echo "$1" >>${log}`,
    'case "$1" in',
    `  enable) touch ${state}/enabled ;;`,
    `  start | restart) touch ${state}/running ;;`,
    `  reload) [ ! -e ${broken} ] ;;`,
    "esac",
    "",
  ].join("\n");
  return {
    initScript,
    run(script, mode) {
      // The folder of the test has the user of the test as its owner, and no path of a script starts in it.
      const file = join(root, "setup.sh");
      writeFileSync(file, script.replaceAll(FOLDERS, (path) => root + path));
      const run = spawnSync("sh", [file, mode], { encoding: "utf8", timeout: 20_000, env: { ...process.env, PATH: `${bin}:${process.env["PATH"] ?? "/usr/bin:/bin"}` } });
      return { status: run.status, stdout: run.stdout, stderr: run.stderr };
    },
    calls() {
      if (!existsSync(log)) return [];
      const lines = readFileSync(log, "utf8").split("\n").filter((line) => line !== "" && !line.startsWith("is-"));
      rmSync(log);
      return lines;
    },
    failReload(fails) {
      if (fails) writeFileSync(broken, "");
      else rmSync(broken, { force: true });
    },
    has: (path) => existsSync(at(path)),
    // A table of the users has the real path of a home folder, and a test has the path of the host.
    read: (path) => readFileSync(at(path), "utf8").replaceAll(root, ""),
    write: (path, text) => write(path, text.replaceAll(":/home/", `:${root}/home/`)),
    mode: (path) => (lstatSync(at(path)).mode & 0o7777).toString(8),
    owners: () => readFileSync(join(root, "owners"), "utf8").replaceAll(root, "").trim().split("\n"),
    drop: (path) => rmSync(at(path), { recursive: true }),
    link(to, path) {
      mkdirSync(dirname(at(path)), { recursive: true });
      symlinkSync(at(to), at(path));
    },
    stub,
    remove: () => rmSync(root, { recursive: true, force: true }),
  };
}
