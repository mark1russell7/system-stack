import type { Stack } from "@mark1russell7/system-stack";
import { escapeShell } from "@mark1russell7/text/shell";
import type { SetupFault } from "./check.ts";
import { lsMode, statMode } from "@mark1russell7/files/mode";
import { DEFAULT_MODE, DEFAULT_SHELLS } from "./forms.ts";
import {
  changesAptSources,
  changesOpenWrtSources,
  hostSystem,
  initPath,
  reloadMarkPath,
  stepAddress,
  stepTexts,
  textParts,
  textVariables,
  uciPath,
  unitPath,
  SETUP_SCHEMA,
  type ArchiveStep,
  type CommandStep,
  type DownloadStep,
  type FileStep,
  type HostSystem,
  type PackageStep,
  type Profile,
  type ServiceStep,
  type SetupLayer,
  type SetupText,
  type Step,
  type SwapStep,
  type UciSection,
  type UciStep,
  type UserStep,
} from "./layer.ts";
import { gateHost } from "./gate.ts";

// The generator of the setup script of one host. The script is POSIX `sh`, and each step checks before it changes:
// a step with a passing check changes nothing. A second run of the script thus shows no change.
// The script holds no value of a variable. It reads each value from its environment when it runs.

/** The exit codes of a setup script. */
export const SETUP_EXIT: { readonly ok: 0; readonly failed: 1; readonly changes: 2; readonly usage: 64 } = { ok: 0, failed: 1, changes: 2, usage: 64 };

/** The modes of a setup script, its first argument. `apply` is the default. */
export const SETUP_MODES: readonly ["apply", "check"] = ["apply", "check"];

/** The result of the generator: the script, or the faults of the gate. */
export type SetupScript = { readonly ok: true; readonly script: string } | { readonly ok: false; readonly faults: readonly SetupFault[] };

/** The shell functions that the steps use. The script has only the functions that its steps use. */
type Helper =
  | "installed"
  | "apt_install"
  | "pkg_installed"
  | "pkg_install"
  | "in_group"
  | "login_shell"
  | "user_home"
  | "file_is"
  | "group_id"
  | "file_is_ls"
  | "swap_on"
  | "in_fstab"
  | "service_down"
  | "root_folder"
  | "uci_word"
  | "file_mode"
  | "uci_sections"
  | "passwd_field"
  | "folder_is_ls"
  | "table_put"
  | "table_add"
  | "free_id";

const HELPERS: readonly (readonly [Helper, readonly string[]])[] = [
  [
    "installed",
    [
      "# This function tells if the package $1 is installed.",
      "installed() {",
      `  [ "$(dpkg-query -W -f='\${Status}' "$1" 2>/dev/null || true)" = "install ok installed" ]`,
      "}",
    ],
  ],
  [
    "apt_install",
    [
      "# This function installs the packages. The first call reads the lists of the packages.",
      "apt_install() {",
      '  if [ "$apt_updated" -eq 0 ]; then',
      "    apt-get update -q || return 1",
      "    apt_updated=1",
      "  fi",
      '  DEBIAN_FRONTEND=noninteractive apt-get install -y -q --no-install-recommends "$@"',
      "}",
    ],
  ],
  [
    "pkg_installed",
    [
      "# This function tells if the package $1 of OpenWrt is installed. OpenWrt 25.12 has apk, and each release before it has opkg.",
      "pkg_installed() {",
      "  if command -v apk >/dev/null 2>&1; then",
      '    apk info -e "$1" >/dev/null 2>&1',
      "  else",
      `    opkg list-installed "$1" 2>/dev/null | awk -v name="$1" '$1 == name { found = 1 } END { exit !found }'`,
      "  fi",
      "}",
    ],
  ],
  [
    "pkg_install",
    [
      "# This function installs the packages of OpenWrt with apk or opkg. The first call reads the lists of the packages.",
      "pkg_install() {",
      "  if command -v apk >/dev/null 2>&1; then",
      '    if [ "$pkg_updated" -eq 0 ]; then',
      "      apk update || return 1",
      "      pkg_updated=1",
      "    fi",
      '    apk add "$@"',
      "  else",
      '    if [ "$pkg_updated" -eq 0 ]; then',
      "      opkg update || return 1",
      "      pkg_updated=1",
      "    fi",
      '    opkg install "$@"',
      "  fi",
      "}",
    ],
  ],
  [
    "in_group",
    [
      "# This function tells if the user $1 is in the group $2.",
      "in_group() {",
      `  id -nG "$1" 2>/dev/null | tr ' ' '\\n' | grep -qxF "$2"`,
      "}",
    ],
  ],
  ["login_shell", ["# This function gives the login shell of the user $1.", "login_shell() {", '  getent passwd "$1" | cut -d: -f7', "}"]],
  ["user_home", ["# This function gives the home folder of the user $1.", "user_home() {", '  getent passwd "$1" | cut -d: -f6', "}"]],
  [
    "file_is",
    [
      "# This function tells if the file $1 has the text of the temporary file, the mode $2, the owner $3 and the group $4.",
      "file_is() {",
      `  [ -f "$1" ] && cmp -s "$tmp" "$1" && [ "$(stat -c '%a %U %G' "$1")" = "$2 $3 $4" ]`,
      "}",
    ],
  ],
  ["group_id", ["# This function gives the number of the group $1.", "group_id() {", `  awk -F: -v name="$1" '$1 == name { print $3; exit }' /etc/group`, "}"]],
  [
    "file_is_ls",
    [
      "# This function tells if the file $1 has the text of the temporary file, the mode $2 as ls -l writes it, the owner $3 and the group $4.",
      "# The BusyBox of OpenWrt has no stat, so the function compares the numbers of the owner and the group from ls -ln.",
      "file_is_ls() {",
      "  # The path of each step has only safe characters, so ls gives it with no change.",
      "  # shellcheck disable=SC2012",
      `  [ -f "$1" ] && cmp -s "$tmp" "$1" && [ "$(ls -ln "$1" | awk '{ print $1, $3, $4 }')" = "$2 $(id -u "$3") $(group_id "$4")" ]`,
      "}",
    ],
  ],
  [
    "service_down",
    [
      "# This function tells if the service $1 of systemd does not operate. A service that restarts has the state activating.",
      "service_down() {",
      '  case "$(systemctl is-active "$1")" in',
      "    inactive | failed) return 0 ;;",
      "    *) return 1 ;;",
      "  esac",
      "}",
    ],
  ],
  ["swap_on", ["# This function tells if the swap file $1 is on.", "swap_on() {", '  swapon --show=NAME --noheadings 2>/dev/null | grep -qxF "$1"', "}"]],
  [
    "in_fstab",
    [
      "# This function tells if /etc/fstab has the swap file $1.",
      "in_fstab() {",
      `  awk -v path="$1" '$1 == path && $3 == "swap" { found = 1 } END { exit !found }' /etc/fstab`,
      "}",
    ],
  ],
  [
    "root_folder",
    [
      "# This function tells if only root can change the folder $1: root owns it, it is not a link, and its group and other users cannot write in it.",
      "root_folder() {",
      '  [ -d "$1" ] && [ ! -L "$1" ] && [ -z "$(find "$1" -maxdepth 0 \\( ! -user root -o -perm /022 \\) -print)" ]',
      "}",
    ],
  ],
  [
    "uci_word",
    [
      "# This function gives the text $1 in the quotes of uci, with each ' as '\\''. This is the form of the values of uci show and the input of uci batch.",
      "# It fails for a text with a line break, because uci batch reads one command on each line. printf is a builtin, so the text is in no argument of a process.",
      "uci_word() {",
      `  if [ "$(printf '%s' "$1" | wc -l)" -ne 0 ]; then`,
      '    echo "setup: a text of uci has a line break" >&2',
      "    return 1",
      "  fi",
      String.raw`  printf "'%s'" "$(printf '%s' "$1" | sed "s/'/'\\\\''/g")"`,
      "}",
    ],
  ],
  [
    "uci_sections",
    [
      "# This function gives the names of the sections of the config $1 in the order of the bytes, each with a space after it.",
      "# The option -X gives the inner name of a section with no name, for example cfg01e63d.",
      "uci_sections() {",
      String.raw`  uci -q -X show "$1" | sed -n "s/^$1\.\([^.=]*\)=.*/\1/p" | LC_ALL=C sort | tr '\n' ' '`,
      "}",
    ],
  ],
  [
    "file_mode",
    [
      "# This function gives the mode of the file $1 as ls -l writes it, for example -rw-------. The BusyBox of OpenWrt has no stat.",
      "file_mode() {",
      "  # The path of each step has only safe characters, so ls gives it with no change.",
      "  # shellcheck disable=SC2012",
      '  ls -ln "$1" | cut -c1-10',
      "}",
    ],
  ],
  [
    "passwd_field",
    ["# This function gives the field $2 of the user $1 in /etc/passwd.", "passwd_field() {", `  awk -F: -v name="$1" -v field="$2" '$1 == name { print $field; exit }' /etc/passwd`, "}"],
  ],
  [
    "folder_is_ls",
    [
      "# This function tells if $1 is a folder that only the user $2 can read and change.",
      "folder_is_ls() {",
      "  # shellcheck disable=SC2012",
      `  [ -d "$1" ] && [ "$(ls -ldn "$1" | awk '{ print $1, $3 }')" = "drwx------ $(id -u "$2")" ]`,
      "}",
    ],
  ],
  [
    "table_put",
    [
      "# This function puts the temporary file in the place of the user table $1, with the mode $2. A step removes no line of a table,",
      "# so a new table with fewer lines is a fault. The rename keeps the old table or the full new table.",
      "table_put() {",
      '  if [ "$(wc -l <"$tmp")" -lt "$(wc -l <"$1")" ]; then',
      '    echo "setup: the new table $1 has fewer lines than the old table" >&2',
      "    return 1",
      "  fi",
      '  rm -f "$1.setup-new" || return 1',
      '  cp "$tmp" "$1.setup-new" || return 1',
      '  chown root:root "$1.setup-new" || return 1',
      '  chmod "$2" "$1.setup-new" || return 1',
      '  cmp -s "$tmp" "$1.setup-new" || return 1',
      '  mv -f "$1.setup-new" "$1"',
      "}",
    ],
  ],
  [
    "table_add",
    [
      "# This function adds the line $3 to the user table $1, which gets the mode $2.",
      "table_add() {",
      `  awk -v line="$3" '{ print } END { print line }' "$1" >"$tmp" || return 1`,
      '  table_put "$1" "$2"',
      "}",
    ],
  ],
  [
    "free_id",
    [
      "# This function gives the first number from 1000 that no user and no group has.",
      "free_id() {",
      "  awk -F: '{ used[$3] = 1 } END { id = 1000; while (id in used) id++; print id }' /etc/passwd /etc/group",
      "}",
    ],
  ],
];

/** The shell functions that report a step. */
const REPORTS: readonly string[] = [
  "# These functions report a step.",
  "ok() {",
  '  echo "ok: $1"',
  "}",
  "change() {",
  "  changes=$((changes + 1))",
  '  echo "change: $1"',
  // The line on the standard error names the condition that fails. The line on the standard output keeps its form.
  '  echo "check: $1: the condition $2 of the check fails" >&2',
  "}",
  "changed() {",
  "  changes=$((changes + 1))",
  '  echo "changed: $1"',
  "}",
  "fail() {",
  '  echo "failed: $1: $2" >&2',
  `  exit ${String(SETUP_EXIT.failed)}`,
  "}",
];

/** The code of one step: its check, its change and the shell functions that they use. */
interface StepCode {
  readonly helpers: readonly Helper[];
  /** The conditions of the check. The check passes when each condition passes. */
  readonly check: readonly string[];
  /** The lines of the change. Each command line ends with `|| return 1`. */
  readonly apply: readonly string[];
  /** `true`: the step uses the temporary file. */
  readonly tmp: boolean;
}

/**
 * This function gives one word of the shell for a text. A literal part is quoted with `escapeShell` of `@mark1russell7/text/shell`.
 * A variable part is `"$NAME"`. Thus the shell expands only the variables of the text.
 */
export function shellWord(text: SetupText): string {
  // Two literal parts next to each other become one literal, so a quoted part is next to a variable or at an end.
  const parts: (string | { readonly $var: string })[] = [];
  for (const part of textParts(text)) {
    const last = parts.at(-1);
    if (typeof part === "string" && typeof last === "string") parts[parts.length - 1] = last + part;
    else parts.push(part);
  }
  const word = parts.map((part) => (typeof part === "string" ? escapeShell(part) : `"$${part.$var}"`)).join("");
  return word === "" ? "''" : word;
}

const q = escapeShell;

/** This function gives the line that writes a text to the temporary file. */
function writeTmp(text: SetupText): string {
  return `printf '%s' ${shellWord(text)} >"$tmp"`;
}

function packageCode(step: PackageStep): StepCode {
  if (step.names.length === 0) return { helpers: [], check: ["true"], apply: [":"], tmp: false };
  if (step.manager === "openwrt") return openWrtPackageCode(step);
  return {
    helpers: ["installed", "apt_install"],
    check: step.names.map((name) => `installed ${q(name)}`),
    apply: [`apt_install ${step.names.map(q).join(" ")} || return 1`],
    tmp: false,
  };
}

/**
 * The code of a package step of OpenWrt. The check tells if each package is installed, with `apk` or `opkg`.
 * The change installs only the packages that are not installed. It reads the lists of the packages only when a package is missing.
 */
function openWrtPackageCode(step: PackageStep): StepCode {
  // A name of a package has only the characters [a-z0-9+.-], so the list needs no quotes, and the shell splits it at the spaces only.
  const missing = step.names.flatMap((name) => [`if ! pkg_installed ${q(name)}; then`, `  missing="$missing ${name}"`, "fi"]);
  return {
    helpers: ["pkg_installed", "pkg_install"],
    check: step.names.map((name) => `pkg_installed ${q(name)}`),
    apply: ["missing=''", ...missing, 'if [ -n "$missing" ]; then', "  # shellcheck disable=SC2086", "  pkg_install $missing || return 1", "fi"],
    tmp: false,
  };
}

/** This function gives the command that writes the keys of a user to the temporary file, one key on each line. */
function writeKeys(keys: readonly string[]): string {
  // An empty list of keys gives an empty file. A printf with no argument writes one line break.
  return keys.length === 0 ? ': >"$tmp"' : `printf '%s\\n' ${keys.map(q).join(" ")} >"$tmp"`;
}

function userCode(step: UserStep, system: HostSystem): StepCode {
  if (system === "openwrt") return openWrtUserCode(step);
  const name = q(step.name);
  const shell = q(step.shell ?? DEFAULT_SHELLS.debian);
  const groups = step.groups ?? [];
  const helpers: Helper[] = ["login_shell"];
  const check = [`id -u ${name} >/dev/null 2>&1`, `[ "$(login_shell ${name})" = ${shell} ]`];
  const apply = [
    `if ! id -u ${name} >/dev/null 2>&1; then`,
    `  useradd --create-home --shell ${shell} ${name} || return 1`,
    "fi",
    `if [ "$(login_shell ${name})" != ${shell} ]; then`,
    `  usermod --shell ${shell} ${name} || return 1`,
    "fi",
  ];
  if (groups.length > 0) {
    helpers.push("in_group");
    const tests = groups.map((group) => `in_group ${name} ${q(group)}`);
    check.push(...tests);
    apply.push(`if ! { ${tests.join(" && ")}; }; then`, `  usermod -aG ${q(groups.join(","))} ${name} || return 1`, "fi");
  }
  const keys = step.keys;
  if (keys === undefined) return { helpers, check, apply, tmp: false };
  helpers.push("user_home", "file_is");
  const write = writeKeys(keys);
  check.push(write, `home=$(user_home ${name})`, '[ -n "$home" ]', `[ "$(stat -c '%a %U' "$home/.ssh")" = ${q(`700 ${step.name}`)} ]`, `file_is "$home/.ssh/authorized_keys" 600 ${name} "$(id -gn ${name})"`);
  // The group is explicit: `chown user:` with no group does not set the login group with each `chown`, for example the Rust coreutils.
  apply.push(
    `home=$(user_home ${name}) || return 1`,
    '[ -n "$home" ] || return 1',
    `group=$(id -gn ${name}) || return 1`,
    'mkdir -p "$home/.ssh" || return 1',
    'chmod 700 "$home/.ssh" || return 1',
    `chown ${name}:"$group" "$home/.ssh" || return 1`,
    `${write} || return 1`,
    `install -m 600 -o ${name} -g "$group" "$tmp" "$home/.ssh/authorized_keys" || return 1`,
  );
  return { helpers, check, apply, tmp: true };
}

/**
 * The code of a user step on OpenWrt, which has no `useradd`, `usermod` or `getent`. The step reads and writes the tables of the users with `awk`.
 *
 * A new user gets its group and its line in `/etc/shadow` first, because no check reads them. Thus a run that stops between them does the
 * rest at the next start. The password `*` lets nobody log in with a password. An upgrade of the firmware keeps the tables and removes the
 * folder `/home`, so the check also examines the home folder.
 */
function openWrtUserCode(step: UserStep): StepCode {
  const name = q(step.name);
  const shell = q(step.shell ?? DEFAULT_SHELLS.openwrt);
  const find = `home=$(passwd_field ${name} 6)`;
  const helpers: Helper[] = ["passwd_field", "group_id", "table_put", "table_add", "free_id"];
  const check = [`[ -n "$(passwd_field ${name} 3)" ]`, `[ "$(passwd_field ${name} 7)" = ${shell} ]`, find, '[ -d "$home" ]'];
  // The name of a user has only the characters [a-z0-9_$-], and a `$` is only at its end. Thus `q` keeps it a literal, and awk finds no escape in it.
  const apply = [
    `if [ -z "$(passwd_field ${name} 3)" ]; then`,
    "  number=$(free_id) || return 1",
    `  group=$(group_id ${name}) || return 1`,
    '  if [ -z "$group" ]; then',
    "    group=$number",
    `    table_add /etc/group 644 ${q(`${step.name}:x:`)}"$group": || return 1`,
    "  fi",
    `  if [ -z "$(awk -F: -v name=${name} '$1 == name { print 1; exit }' /etc/shadow)" ]; then`,
    `    table_add /etc/shadow 600 ${q(`${step.name}:*:0:0:99999:7:::`)} || return 1`,
    "  fi",
    `  table_add /etc/passwd 644 ${q(`${step.name}:x:`)}"$number:$group"${q(`:${step.name}:/home/${step.name}:${step.shell ?? DEFAULT_SHELLS.openwrt}`)} || return 1`,
    "fi",
    `if [ "$(passwd_field ${name} 7)" != ${shell} ]; then`,
    `  awk -F: -v OFS=: -v name=${name} -v shell=${shell} '$1 == name { $7 = shell } { print }' /etc/passwd >"$tmp" || return 1`,
    "  table_put /etc/passwd 644 || return 1",
    "fi",
    `${find} || return 1`,
    '[ -n "$home" ] || return 1',
    'if [ ! -d "$home" ]; then',
    '  mkdir -p "$home" || return 1',
    `  chown "$(passwd_field ${name} 3):$(passwd_field ${name} 4)" "$home" || return 1`,
    '  chmod 755 "$home" || return 1',
    "fi",
  ];
  if ((step.groups ?? []).length > 0) helpers.push("in_group");
  for (const group of step.groups ?? []) {
    const test = `in_group ${name} ${q(group)}`;
    check.push(test);
    apply.push(
      `if ! ${test}; then`,
      `  if [ -z "$(group_id ${q(group)})" ]; then`,
      `    echo ${q(`setup: the group ${group} is not there`)} >&2`,
      "    return 1",
      "  fi",
      `  awk -F: -v OFS=: -v name=${name} -v group=${q(group)} '$1 == group { $4 = ($4 == "" ? name : $4 "," name) } { print }' /etc/group >"$tmp" || return 1`,
      "  table_put /etc/group 644 || return 1",
      "fi",
    );
  }
  if (step.keys === undefined) return { helpers, check, apply, tmp: true };
  helpers.push("folder_is_ls", "file_is_ls");
  const write = writeKeys(step.keys);
  check.push(write, `folder_is_ls "$home/.ssh" ${name}`, `file_is_ls "$home/.ssh/authorized_keys" ${q(lsMode("600"))} ${name} "$(id -gn ${name})"`);
  apply.push(
    `group=$(id -gn ${name}) || return 1`,
    // The user can change its home folder. A link in the place of the folder would give the user another folder of the host.
    'if [ -L "$home/.ssh" ]; then',
    '  echo "setup: $home/.ssh is a link" >&2',
    "  return 1",
    "fi",
    'mkdir -p "$home/.ssh" || return 1',
    `chown ${name}:"$group" "$home/.ssh" || return 1`,
    'chmod 700 "$home/.ssh" || return 1',
    `${write} || return 1`,
    // The new file is next to the home folder, where only root can write. Thus the user cannot put a link in its place.
    ...busyBoxCopy('"$home.setup-keys"', '"$home/.ssh/authorized_keys"', "600", name, '"$group"'),
  );
  return { helpers, check, apply, tmp: true };
}

/** This function gives the folder of an absolute path: `/etc/app` for `/etc/app/env`, and `/` for `/env`. */
function folderOf(path: string): string {
  return path.slice(0, path.lastIndexOf("/")) || "/";
}

/**
 * The lines that put the temporary file at a path with the tools of BusyBox, which has no `install`. The lines copy the file
 * to a new file next to the path. The copy has the mode 600 of the temporary file. Then they set the owner, the group and
 * the mode of the new file, and rename it to the path. Thus the path has the old file or the full new file.
 */
function busyBoxInstall(path: string, mode: string, owner: string, group: string): string[] {
  return [`mkdir -p ${q(folderOf(path))} || return 1`, ...busyBoxCopy(q(`${path}.setup-new`), q(path), mode, owner, group)];
}

/** The lines that copy the temporary file to a new file, and rename the new file to a path. Each argument is a word of the shell. */
function busyBoxCopy(fresh: string, path: string, mode: string, owner: string, group: string): string[] {
  return [
    `rm -f ${fresh} || return 1`,
    `cp "$tmp" ${fresh} || return 1`,
    // chown comes before chmod, because chown can remove the set-user-ID bit.
    `chown ${owner}:${group} ${fresh} || return 1`,
    `chmod ${mode} ${fresh} || return 1`,
    `mv -f ${fresh} ${path} || return 1`,
  ];
}

function fileCode(step: FileStep, system: HostSystem): StepCode {
  if (system === "openwrt") return openWrtFileCode(step);
  const path = q(step.path);
  const mode = statMode(step.mode ?? DEFAULT_MODE);
  const owner = q(step.owner ?? "root");
  const group = q(step.group ?? "root");
  const write = writeTmp(step.text);
  return {
    helpers: ["file_is"],
    check: [write, `file_is ${path} ${mode} ${owner} ${group}`],
    apply: [`${write} || return 1`, `install -D -m ${mode} -o ${owner} -g ${group} "$tmp" ${path} || return 1`],
    tmp: true,
  };
}

/** The code of a file step on OpenWrt. The check reads the mode, the owner and the group with `ls -ln`. The change uses only BusyBox. */
function openWrtFileCode(step: FileStep): StepCode {
  const mode = step.mode ?? DEFAULT_MODE;
  const owner = q(step.owner ?? "root");
  const group = q(step.group ?? "root");
  const write = writeTmp(step.text);
  return {
    helpers: ["group_id", "file_is_ls"],
    check: [write, `file_is_ls ${q(step.path)} ${q(lsMode(mode))} ${owner} ${group}`],
    apply: [`${write} || return 1`, ...busyBoxInstall(step.path, statMode(mode), owner, group)],
    tmp: true,
  };
}

/** The count of times that a download starts again after a transient error. The waits between them are 1, 2, 4 and 8 seconds, or the Retry-After of the server. */
const DOWNLOAD_RETRIES = 4;
/** The largest time in seconds of the retries of one download. */
const DOWNLOAD_RETRY_SECONDS = 120;

function downloadCode(step: DownloadStep): StepCode {
  const path = q(step.path);
  const mode = statMode(step.mode ?? DEFAULT_MODE);
  const sha = q(step.sha256);
  return {
    helpers: [],
    check: [`[ -f ${path} ]`, `[ "$(sha256sum ${path} | cut -d' ' -f1)" = ${sha} ]`, `[ "$(stat -c '%a %U %G' ${path})" = ${q(`${mode} root root`)} ]`],
    apply: [
      // curl tries again after a transient error (a time-out, or the HTTP status 408, 429, 500, 502, 503 or 504), and obeys Retry-After.
      `curl -fsSL --proto =https --proto-redir =https --tlsv1.2 --retry ${DOWNLOAD_RETRIES} --retry-max-time ${DOWNLOAD_RETRY_SECONDS} -o "$tmp" ${q(step.url)} || return 1`,
      `if [ "$(sha256sum "$tmp" | cut -d' ' -f1)" != ${sha} ]; then`,
      '  echo "setup: the SHA-256 of the download does not agree" >&2',
      "  return 1",
      "fi",
      `install -D -m ${mode} -o root -g root "$tmp" ${path} || return 1`,
    ],
    tmp: true,
  };
}

/** This function gives the folders above a path, from `/`: for `/opt/a/b`, they are `/`, `/opt` and `/opt/a`. */
function foldersAbove(path: string): string[] {
  const segments = path.split("/").slice(1, -1);
  return ["/", ...segments.map((_, index) => `/${segments.slice(0, index + 1).join("/")}`)];
}

/**
 * The code of an archive. First the change makes sure that only root can change each folder above the folder. Thus no other
 * user can put a link or a folder in the path between two commands. Then it extracts the archive into a new folder next to the
 * folder, as root, with no owner from the archive. It removes the write of the group and of other users, and the set-user-ID
 * and set-group-ID bits. Then it renames the old folder and the new folder. A process that runs a program of the old folder keeps its file.
 * The check examines that the folder is a folder and not a link. It also examines the mark, the owner and the mode of each file, and the folders above it.
 */
function archiveCode(step: ArchiveStep): StepCode {
  const into = q(step.into);
  const fresh = q(`${step.into}.setup-new`);
  const old = q(`${step.into}.setup-old`);
  const mark = q(step.mark.path);
  const sha = q(step.sha256);
  const above = foldersAbove(step.into).map((folder) => q(folder));
  return {
    helpers: ["root_folder"],
    check: [
      `[ -d ${into} ]`,
      `[ ! -L ${into} ]`,
      `[ -f ${mark} ]`,
      `[ "$(sha256sum ${mark} | cut -d' ' -f1)" = ${q(step.mark.sha256)} ]`,
      `[ -z "$(find ${into} \\( ! -user root -o ! -group root \\) -print -quit)" ]`,
      `[ -z "$(find ${into} ! -type l -perm /6022 -print -quit)" ]`,
      ...above.map((folder) => `root_folder ${folder}`),
    ],
    apply: [
      // From `/` down, each folder above is a folder that only root can change. A folder that is not there gets the mode 755.
      `for above in ${above.join(" ")}; do`,
      '  if [ ! -e "$above" ] && [ ! -L "$above" ]; then',
      '    mkdir -m 755 "$above" || return 1',
      "  fi",
      '  if ! root_folder "$above"; then',
      '    echo "setup: only root can change the folder $above above the archive" >&2',
      "    return 1",
      "  fi",
      "done",
      `curl -fsSL --proto =https --proto-redir =https --tlsv1.2 --retry ${String(DOWNLOAD_RETRIES)} --retry-max-time ${String(DOWNLOAD_RETRY_SECONDS)} -o "$tmp" ${q(step.url)} || return 1`,
      `if [ "$(sha256sum "$tmp" | cut -d' ' -f1)" != ${sha} ]; then`,
      '  echo "setup: the SHA-256 of the archive does not agree" >&2',
      "  return 1",
      "fi",
      `rm -rf ${fresh} ${old} || return 1`,
      // No -p: a path that is there makes mkdir fail. The mode 700 keeps other users out until the modes are correct.
      `mkdir -m 700 ${fresh} || return 1`,
      `tar -xf "$tmp" -C ${fresh} --strip-components=${String(step.strip ?? 0)} --no-same-owner || return 1`,
      `chown -R -h root:root ${fresh} || return 1`,
      // As root, tar keeps the modes of the archive. chmod removes the write of other users and the set-ID bits, so no file gives a user the rights of root.
      `chmod -R go-w,ug-s ${fresh} || return 1`,
      `chmod 755 ${fresh} || return 1`,
      `if [ -e ${into} ]; then`,
      `  mv ${into} ${old} || return 1`,
      "fi",
      `mv ${fresh} ${into} || return 1`,
      `rm -rf ${old} || return 1`,
    ],
    tmp: true,
  };
}

function swapCode(step: SwapStep): StepCode {
  const path = q(step.path);
  const form = q(`${String(step.mib * 1048576)} 600 root`);
  return {
    helpers: ["swap_on", "in_fstab"],
    check: [`swap_on ${path}`, `[ "$(stat -c '%s %a %U' ${path})" = ${form} ]`, `in_fstab ${path}`],
    apply: [
      `if [ "$(stat -c '%s %a %U' ${path} 2>/dev/null || true)" != ${form} ]; then`,
      `  if swap_on ${path}; then`,
      `    swapoff ${path} || return 1`,
      "  fi",
      `  rm -f ${path} || return 1`,
      `  dd if=/dev/zero of=${path} bs=1M count=${String(step.mib)} status=none || return 1`,
      `  chmod 600 ${path} || return 1`,
      `  mkswap ${path} || return 1`,
      "fi",
      `if ! swap_on ${path}; then`,
      `  swapon ${path} || return 1`,
      "fi",
      `if ! in_fstab ${path}; then`,
      `  printf '%s none swap sw 0 0\\n' ${path} >>/etc/fstab || return 1`,
      "fi",
    ],
    tmp: false,
  };
}

/** The reload of a service after a change of its config. */
interface Reload {
  /** The path of the reload mark, as a word of the shell. */
  readonly mark: string;
  /** The variable of the script that is 1 when the mode `check` finds a change of a config of the service. */
  readonly variable: string;
}

/** This function gives the reload of a service step at a place in the script, or `undefined` when the step names no config. */
function reloadOf(step: Step, number: number): Reload | undefined {
  if (step.kind !== "service" || (step.reloadOn ?? []).length === 0) return undefined;
  return { mark: q(reloadMarkPath(step.name)), variable: `reload_${String(number)}` };
}

/** This function gives the conditions of a service with a reload: no config has a change, and no reload waits. */
function reloadConditions(reload: Reload | undefined): string[] {
  return reload === undefined ? [] : [`[ "$${reload.variable}" -eq 0 ]`, `[ ! -e ${reload.mark} ]`];
}

/** This function gives the end of a change with a reload: no reload waits. */
function reloadDone(reload: Reload | undefined): string[] {
  return reload === undefined ? [] : [`rm -f ${reload.mark} || return 1`];
}

/** The code of a service step that has no unit and keeps the state of its service. The gate gives a warning for it. */
const NO_SERVICE_CODE: StepCode = { helpers: [], check: ["true"], apply: [":"], tmp: false };

/**
 * The code of a service of systemd. With a unit, the step writes it and systemd reads it again. Then the step sets the state.
 * The check of the state `stopped` asks first if systemd knows the service. Else a name with a fault passes as a stopped service.
 */
function serviceCode(step: ServiceStep, system: HostSystem, reload: Reload | undefined): StepCode {
  if (system === "openwrt") return procdCode(step, reload);
  const name = q(step.name);
  const state = step.state ?? "running";
  const start = `systemctl start ${name} || return 1`;
  // A unit with no ExecReload restarts, and a unit that does not operate starts.
  const reloadIt = `systemctl reload-or-restart ${name} || return 1`;
  if (step.unit === undefined) {
    switch (state) {
      case "unchanged":
        return NO_SERVICE_CODE;
      case "stopped":
        return { helpers: ["service_down"], ...systemdStop(name), tmp: false };
      case "running":
        return {
          helpers: [],
          check: [`systemctl is-enabled --quiet ${name}`, `systemctl is-active --quiet ${name}`, ...reloadConditions(reload)],
          apply: [`systemctl enable --quiet ${name} || return 1`, ...(reload === undefined ? [start] : [`if [ -e ${reload.mark} ]; then`, `  ${reloadIt}`, "else", `  ${start}`, "fi"]), ...reloadDone(reload)],
          tmp: false,
        };
    }
  }
  const unit = q(unitPath(step.name));
  const write = writeTmp(step.unit);
  const file = `file_is ${unit} 644 root root`;
  const install = [`  install -D -m 644 -o root -g root "$tmp" ${unit} || return 1`, "  systemctl daemon-reload || return 1"];
  switch (state) {
    case "unchanged":
      return { helpers: ["file_is"], check: [write, file], apply: [`${write} || return 1`, `if ! ${file}; then`, ...install, "fi"], tmp: true };
    case "stopped": {
      const stop = systemdStop(name);
      return {
        helpers: ["file_is", "service_down"],
        check: [write, file, ...stop.check],
        apply: [`${write} || return 1`, `if ! ${file}; then`, ...install, "fi", ...stop.apply],
        tmp: true,
      };
    }
    case "running":
      return {
        helpers: ["file_is"],
        check: [write, file, `systemctl is-enabled --quiet ${name}`, `systemctl is-active --quiet ${name}`, ...reloadConditions(reload)],
        apply: [
          "unit_new=0",
          `${write} || return 1`,
          `if ! ${file}; then`,
          ...install,
          "  unit_new=1",
          "fi",
          `systemctl enable --quiet ${name} || return 1`,
          'if [ "$unit_new" -eq 1 ]; then',
          `  systemctl restart ${name} || return 1`,
          ...(reload === undefined ? [] : [`elif [ -e ${reload.mark} ]; then`, `  ${reloadIt}`]),
          "else",
          `  ${start}`,
          "fi",
          ...reloadDone(reload),
        ],
        tmp: true,
      };
  }
}

/** This function gives the check and the change of a stopped service of systemd. `name` is a word of the shell. */
function systemdStop(name: string): Pick<StepCode, "check" | "apply"> {
  return {
    check: [`systemctl cat ${name}`, `! systemctl is-enabled --quiet ${name}`, `service_down ${name}`],
    apply: [`systemctl disable --quiet ${name} || return 1`, `systemctl stop ${name} || return 1`],
  };
}

/**
 * The code of a service of procd on OpenWrt. With a unit, the step writes the init script with the mode 755. Then the init script
 * sets the state. For `running`, it enables the service and starts it, or restarts it after a new init script.
 * For `stopped`, it disables the service and stops it. The check asks the init script with `enabled` and `running`.
 * After a change of its config, the init script reloads the service.
 */
function procdCode(step: ServiceStep, reload: Reload | undefined): StepCode {
  const path = initPath(step.name);
  const script = q(path);
  const state = step.state ?? "running";
  const reloadIt = reload === undefined ? [] : [`elif [ -e ${reload.mark} ]; then`, `  ${script} reload || return 1`];
  const enable = [`if ! ${script} enabled; then`, `  ${script} enable || return 1`, "fi"];
  if (step.unit === undefined) {
    switch (state) {
      case "unchanged":
        return NO_SERVICE_CODE;
      case "stopped":
        return { helpers: [], check: [`[ -x ${script} ]`, ...procdStop(script).check], apply: procdStop(script).apply, tmp: false };
      case "running":
        return {
          helpers: [],
          check: [`${script} enabled`, `${script} running`, ...reloadConditions(reload)],
          apply: [...enable, `if ! ${script} running; then`, `  ${script} start || return 1`, ...reloadIt, "fi", ...reloadDone(reload)],
          tmp: false,
        };
    }
  }
  const write = writeTmp(step.unit);
  const file = `file_is_ls ${script} ${q(lsMode("755"))} root root`;
  const install = busyBoxInstall(path, "755", "root", "root").map((line) => `  ${line}`);
  const helpers: readonly Helper[] = ["group_id", "file_is_ls"];
  switch (state) {
    case "unchanged":
      return { helpers, check: [write, file], apply: [`${write} || return 1`, `if ! ${file}; then`, ...install, "fi"], tmp: true };
    case "stopped": {
      const stop = procdStop(script);
      return { helpers, check: [write, file, ...stop.check], apply: [`${write} || return 1`, `if ! ${file}; then`, ...install, "fi", ...stop.apply], tmp: true };
    }
    case "running":
      return {
        helpers,
        check: [write, file, `${script} enabled`, `${script} running`, ...reloadConditions(reload)],
        apply: [
          "script_new=0",
          `${write} || return 1`,
          `if ! ${file}; then`,
          ...install,
          "  script_new=1",
          "fi",
          ...enable,
          'if [ "$script_new" -eq 1 ]; then',
          `  ${script} restart || return 1`,
          `elif ! ${script} running; then`,
          `  ${script} start || return 1`,
          ...reloadIt,
          "fi",
          ...reloadDone(reload),
        ],
        tmp: true,
      };
  }
}

/**
 * This function gives the check and the change of a stopped service of procd. `script` is the init script as a word of the shell.
 * procd stops a process after the command `stop` ends, in 5 seconds or less. Thus the change waits 10 seconds or less.
 */
function procdStop(script: string): Pick<StepCode, "check" | "apply"> {
  return {
    check: [`! ${script} enabled`, `! ${script} running`],
    apply: [
      `if ${script} enabled; then`,
      `  ${script} disable || return 1`,
      "fi",
      `if ${script} running; then`,
      `  ${script} stop || return 1`,
      "fi",
      "left=10",
      `while ${script} running; do`,
      '  [ "$left" -gt 0 ] || return 1',
      "  left=$((left - 1))",
      "  sleep 1",
      "done",
    ],
  };
}

function commandCode(step: CommandStep): StepCode {
  // `env` starts the program from the PATH, so no function, builtin or keyword of the shell is the program.
  const start = step.as === undefined || step.as === "root" ? "env" : `runuser -u ${q(step.as)} --`;
  const line = (command: readonly SetupText[]): string => [start, ...command.map(shellWord)].join(" ");
  // printf is a builtin of the shell, so the input is not in the arguments of a process.
  const run = step.input === undefined ? line(step.run) : `printf '%s' ${shellWord(step.input)} | ${line(step.run)}`;
  return { helpers: [], check: [line(step.check)], apply: [`${run} || return 1`], tmp: false };
}

/** This function gives the conditions of one UCI section: its type, the count of its lines in `uci show`, and each option and list. */
function uciConditions(key: string, section: UciSection): string[] {
  const options = Object.entries(section.options ?? {});
  const lists = Object.entries(section.lists ?? {});
  // `uci show` gives one line for the section and one line for each option or list.
  const conditions = [`[ "$(uci -q get ${key})" = ${q(section.type)} ]`, `[ "$(uci -q show ${key} | grep -c '')" = ${String(1 + options.length + lists.length)} ]`];
  // A key and a name have only the characters [A-Za-z0-9_.-], so they need no quotes in a double-quoted word.
  for (const [name, text] of options) conditions.push(`[ "$(uci -q show ${key}.${name})" = "${key}.${name}=$(uci_word ${shellWord(text)})" ]`);
  for (const [name, items] of lists) {
    const words = items.map((item) => `$(uci_word ${shellWord(item)})`).join(" ");
    conditions.push(`[ "$(uci -q show ${key}.${name})" = "${key}.${name}=${words}" ]`);
  }
  return conditions;
}

/** This function gives the lines that add the commands of one UCI section to the temporary file, for `uci batch`. */
function uciWrites(key: string, section: UciSection): string[] {
  const lines = [`printf '%s\\n' ${q(`set ${key}=${section.type}`)} >>"$tmp" || return 1`];
  const write = (command: string, name: string, text: SetupText): void => {
    lines.push(`word=$(uci_word ${shellWord(text)}) || return 1`, `printf ${q(`${command} ${key}.${name}=%s\\n`)} "$word" >>"$tmp" || return 1`);
  };
  for (const [name, text] of Object.entries(section.options ?? {})) write("set", name, text);
  for (const [name, items] of Object.entries(section.lists ?? {})) for (const item of items) write("add_list", name, item);
  return lines;
}

/**
 * The code of a UCI step. The check reads the type, the count of the lines and each value of each section.
 * A step that reads a sensitive variable keeps the file of the config at the mode 600.
 *
 * The change refuses a config with changes that are not committed, because `uci commit` commits them too.
 * It writes the commands for each section that is different to the temporary file: it removes the section and writes it again.
 * Then one `uci batch` reads the file, so no value is in the arguments of a process, and a value that fails changes nothing.
 * If the batch fails, the change reverts the config. Then it commits the config and reloads each service.
 */
function uciCode(step: UciStep, secret: boolean): StepCode {
  const file = q(uciPath(step.config));
  const config = q(step.config);
  const check = [`[ -f ${file} ]`];
  // A whole step compares the names of all the sections, in the order of the bytes, each with a space after it.
  const names = step.sections.map((section) => `${section.name} `).toSorted().join("");
  if (step.whole === true) check.push(`[ "$(uci_sections ${config})" = ${q(names)} ]`);
  const apply = [
    `if [ ! -f ${file} ]; then`,
    `  : >${file} || return 1`,
    "fi",
    `if [ -n "$(uci -q changes ${config})" ]; then`,
    `  echo ${q(`setup: the config ${step.config} has changes that are not committed`)} >&2`,
    "  return 1",
    "fi",
  ];
  const mode = `chmod 600 ${file} || return 1`;
  if (secret) apply.push(mode);
  apply.push(': >"$tmp" || return 1');
  if (step.whole === true) {
    // A name of a section has only the characters [A-Za-z0-9_], so it needs no quotes.
    // The names are in a variable, because shellcheck refuses a constant word after case (SC2194).
    apply.push(
      `keep=${q(` ${names}`)}`,
      `for name in $(uci_sections ${config}); do`,
      `  case "$keep" in`,
      `    *" $name "*) ;;`,
      `    *) printf '%s\\n' "delete ${step.config}.$name" >>"$tmp" || return 1 ;;`,
      "  esac",
      "done",
    );
  }
  for (const section of step.sections) {
    const key = `${step.config}.${section.name}`;
    const conditions = uciConditions(key, section);
    check.push(...conditions);
    apply.push(
      `if ! { ${conditions.join(" && ")}; }; then`,
      `  if uci -q get ${key} >/dev/null; then`,
      `    printf '%s\\n' ${q(`delete ${key}`)} >>"$tmp" || return 1`,
      "  fi",
      ...uciWrites(key, section).map((line) => `  ${line}`),
      "fi",
    );
  }
  apply.push(`if ! uci batch <"$tmp" >/dev/null; then`, `  uci revert ${config}`, "  return 1", "fi", `uci commit ${config} || return 1`);
  if (secret) {
    check.push(`[ "$(file_mode ${file})" = '-rw-------' ]`);
    apply.push(mode);
  }
  for (const name of step.reload ?? []) apply.push(`${q(`/etc/init.d/${name}`)} reload || return 1`);
  const helpers: Helper[] = ["uci_word"];
  if (secret) helpers.push("file_mode");
  if (step.whole === true) helpers.push("uci_sections");
  return { helpers, check, apply, tmp: true };
}

/**
 * This function gives the texts that the check of a step reads. The `run` and the `input` of a command step are parts
 * of the change, not of the check. Thus the mode `check` needs no value for a variable of them only.
 */
function checkTexts(step: Step): readonly SetupText[] {
  return step.kind === "command" ? step.check : stepTexts(step);
}

/** This function gives the code of a step on a system. `secret` tells if a text of the step reads a sensitive variable. */
function stepCode(step: Step, secret: boolean, system: HostSystem, reload: Reload | undefined): StepCode {
  switch (step.kind) {
    case "package":
      return packageCode(step);
    case "user":
      return userCode(step, system);
    case "file":
      return fileCode(step, system);
    case "download":
      return downloadCode(step);
    case "archive":
      return archiveCode(step);
    case "swap":
      return swapCode(step);
    case "service":
      return serviceCode(step, system, reload);
    case "command":
      return commandCode(step);
    case "uci":
      return uciCode(step, secret);
    default:
      // The gate refuses a step of Windows on each host that has a script.
      throw new Error(`stack-setup: the step kind "${step.kind}" has no shell code`);
  }
}

/**
 * This function gives the lines of one step: its two functions and the report.
 * The exit code of the check is the number of its first condition that fails. Thus a change in the mode `check` and a fault after the change name the condition.
 * They print no value.
 *
 * `reloads` has the reload of each service that reads the file of the step. The change makes each reload mark first. Thus the mark is there
 * before the file is different. The mode `check` makes no mark, so it sets the variable of the reload.
 */
function stepLines(number: number, address: string, code: StepCode, sources: string | undefined, reloads: readonly Reload[]): string[] {
  const check = `check_${String(number)}`;
  const apply = `apply_${String(number)}`;
  const at = q(address);
  const conditions = code.check.map((condition, index) => `  ${condition} || return ${String(index + 1)}`);
  return [
    `# The step ${address}`,
    `${check}() {`,
    ...conditions,
    "}",
    `${apply}() {`,
    ...reloads.flatMap(({ mark }) => [`  mkdir -p ${q(folderOf(reloadMarkPath("")))} || return 1`, `  : >${mark} || return 1`]),
    ...code.apply.map((line) => `  ${line}`),
    "}",
    // `||` keeps a failing check from a stop of `set -e`, and it keeps the exit code of the check.
    "condition=0",
    `${check} >/dev/null 2>&1 || condition=$?`,
    'if [ "$condition" -eq 0 ]; then',
    `  ok ${at}`,
    'elif [ "$mode" = check ]; then',
    `  change ${at} "$condition"`,
    ...reloads.map(({ variable }) => `  ${variable}=1`),
    "else",
    `  ${apply} >&2 || fail ${at} "the change failed"`,
    `  ${check} >/dev/null 2>&1 || fail ${at} "the condition $? of the check fails after the change"`,
    `  changed ${at}`,
    // A new source or key of the packages needs new lists, so the next package step reads them again.
    ...(sources === undefined ? [] : [`  ${sources}=0`]),
    "fi",
  ];
}

/**
 * This function gives the setup script of one host. The gate `checkSetup` comes first: a layer with an error gives no script.
 * A host with the system `windows` has no script. `wingetConfiguration` writes its configuration file.
 *
 * The script:
 * - It is POSIX `sh`, and it passes `shellcheck -s sh`. It needs root and the tools of the system of the host (`hostSystem`).
 *   On `debian`, they are `apt`, `systemd` and the GNU tools. On `openwrt`, they are `uci`, `apk` or `opkg`, `procd` and the tools of BusyBox.
 * - Its first argument is the mode. `apply` makes each change. `check` makes no change, and it exits with 2 when a step has a change.
 * - It exits with 64 for a usage fault. A usage fault is a mode that is not known, a start that is not root, or a variable with no value.
 * - Each step starts its check first. Only a step with a failing check makes its change, and then its check must pass.
 * - It reads the value of each variable from its environment. It names the variables of the steps of this host only.
 * - The mode `check` needs the value of a variable only when a check reads it. The `input` of a command step is not a check.
 * - It holds no description of a record. Only names, paths and the texts of the steps are in it.
 *
 * The steps come in the order of `profileOrder`: a profile comes after each profile of the host whose part its part needs.
 *
 * @param layer - The setup layer.
 * @param stack - The stack.
 * @param host - The `id` of the host.
 * @returns The script, or the faults of the gate.
 */
export function setupScript(layer: SetupLayer, stack: Stack, host: string): SetupScript {
  const gate = gateHost(layer, stack, host, ["debian", "openwrt"], "wingetConfiguration writes its setup.");
  if (!gate.ok) return gate;
  const { profiles } = gate;
  const sensitive = new Set((layer.variables ?? []).filter((variable) => variable.sensitive === true).map((variable) => variable.name));
  const secret = (step: Step): boolean => stepTexts(step).some((text) => textVariables(text).some((name) => sensitive.has(name)));
  const system = hostSystem(layer, host);
  const placed = profiles.flatMap((profile) => profile.steps.map((step) => ({ profile, step })));
  const steps = placed.map(({ profile, step }, index) => {
    const reload = reloadOf(step, index + 1);
    return { profile, step, address: stepAddress(profile, step), reload, code: stepCode(step, secret(step), system, reload) };
  });
  /** This function gives the reload of each service of a profile that reads the file of a step. */
  const reloadsOn = (profile: Profile, step: Step): Reload[] =>
    steps.flatMap((other) => (other.profile === profile && other.step.kind === "service" && other.reload !== undefined && other.step.reloadOn?.includes(step.id) === true ? [other.reload] : []));
  const variables: string[] = [];
  for (const { step } of steps) for (const text of stepTexts(step)) for (const name of textVariables(text)) if (!variables.includes(name)) variables.push(name);
  const checked = new Set(steps.flatMap(({ step }) => checkTexts(step).flatMap((text) => textVariables(text))));
  const helpers = new Set(steps.flatMap(({ code }) => code.helpers));
  const tmp = steps.some(({ code }) => code.tmp);
  const lines: string[] = [
    "#!/bin/sh",
    // A directive next to the shebang holds for the whole file. Each literal text is in single quotes on purpose, so the shell expands no "$" in it.
    "# shellcheck disable=SC2016",
    `# The setup of the host ${JSON.stringify(host)}, from a layer ${SETUP_SCHEMA} of a system stack.`,
    "# Each literal text is in single quotes, so the shell expands nothing in it. The shell expands only the variables of the layer.",
    "# Start it as root with the mode apply or check. The mode check makes no change.",
    "# The exit codes: 0 when each step is ok, 1 when a step fails, 2 when the mode check finds a change, 64 for a usage fault.",
    "set -eu",
    "",
    "mode=${1:-apply}",
    "case $mode in",
    `  ${SETUP_MODES.join(" | ")}) ;;`,
    "  *)",
    `    echo "usage: $0 [${SETUP_MODES.join("|")}]" >&2`,
    `    exit ${String(SETUP_EXIT.usage)}`,
    "    ;;",
    "esac",
    'if [ "$(id -u)" -ne 0 ]; then',
    '  echo "setup: start the script as root" >&2',
    `  exit ${String(SETUP_EXIT.usage)}`,
    "fi",
  ];
  for (const name of variables) {
    const test = `[ -z "\${${name}-}" ]`;
    lines.push(`if ${checked.has(name) ? test : `[ "$mode" = apply ] && ${test}`}; then`, `  echo "setup: the variable ${name} has no value" >&2`, `  exit ${String(SETUP_EXIT.usage)}`, "fi");
  }
  lines.push("");
  if (tmp) lines.push('tmp=$(mktemp)', `trap 'rm -f "$tmp"' EXIT`, `trap 'exit ${String(SETUP_EXIT.failed)}' INT TERM HUP`);
  lines.push("changes=0");
  if (helpers.has("apt_install")) lines.push("apt_updated=0");
  if (helpers.has("pkg_install")) lines.push("pkg_updated=0");
  for (const { reload } of steps) if (reload !== undefined) lines.push(`${reload.variable}=0`);
  for (const [name, text] of HELPERS) if (helpers.has(name)) lines.push("", ...text);
  if (steps.length > 0) lines.push("", ...REPORTS);
  const sources = (step: Step): string | undefined => {
    if (helpers.has("apt_install") && changesAptSources(step)) return "apt_updated";
    if (helpers.has("pkg_install") && changesOpenWrtSources(step)) return "pkg_updated";
    return undefined;
  };
  steps.forEach(({ profile, address, step, code }, index) => lines.push("", ...stepLines(index + 1, address, code, sources(step), reloadsOn(profile, step))));
  lines.push(
    "",
    'echo "changes: $changes"',
    'if [ "$mode" = check ] && [ "$changes" -gt 0 ]; then',
    `  exit ${String(SETUP_EXIT.changes)}`,
    "fi",
    "",
  );
  return { ok: true, script: lines.join("\n") };
}
