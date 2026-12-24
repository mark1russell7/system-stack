import { CONTEXT_SHAPES, findSecretShapes } from "@mark1russell7/text/redact";
import { textParts, type HostSystem, type SetupText } from "./layer.ts";

// The forms of the values of a setup layer. The gate and the script use them. The root entry does not export this module.

/** The form of the name of a profile and of the `id` of a step. */
export const NAME_FORM: RegExp = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/** The form of the name of a variable. */
export const VARIABLE_FORM: RegExp = /^[A-Z][A-Z0-9_]*$/;

/** These names belong to the shell, to the login or to `sudo`. A variable of a layer cannot have them. */
export const SHELL_NAMES: readonly string[] = [
  "BASH_ENV",
  "CDPATH",
  "DEBIAN_FRONTEND",
  "ENV",
  "HISTFILE",
  "HOME",
  "IFS",
  "LANG",
  "LANGUAGE",
  "LINENO",
  "LOGNAME",
  "MAIL",
  "MAILPATH",
  "OLDPWD",
  "OPTARG",
  "OPTIND",
  "PATH",
  "PPID",
  "PS1",
  "PS2",
  "PS4",
  "PWD",
  "SHELL",
  "TERM",
  "TMPDIR",
  "TZ",
  "USER",
];

/** These prefixes belong to the locale or to `sudo`. A variable of a layer cannot start with them. */
export const SHELL_PREFIXES: readonly string[] = ["LC_", "SUDO_"];

/** The form of the name of a user or of a group. */
export const USER_FORM: RegExp = /^[a-z_][a-z0-9_-]*\$?$/;

/** The largest length of the name of a user or of a group. */
export const USER_LENGTH = 32;

/** The form of the name of a service of systemd, with no `.service`. */
export const SERVICE_FORM: RegExp = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

/** The form of the name of an `apt` package. */
export const PACKAGE_FORM: RegExp = /^[a-z0-9][a-z0-9+.-]+$/;

/** The characters of a path. */
export const PATH_FORM: RegExp = /^\/[A-Za-z0-9._@+/-]+$/;

/** The form of the name of a UCI config, and of the type of a section. */
export const UCI_TYPE_FORM: RegExp = /^[A-Za-z0-9_-]+$/;

/** The form of the name of a UCI section, and of the name of an option. */
export const UCI_NAME_FORM: RegExp = /^[A-Za-z0-9_]+$/;

/** The form of a SHA-256. */
export const SHA256_FORM: RegExp = /^[0-9a-f]{64}$/;

/** The form of a program, the first argument of a command. It has no `=`, and it does not start with `-`. */
export const PROGRAM_FORM: RegExp = /^[A-Za-z0-9_./+][A-Za-z0-9_./+-]*$/;

/** The characters of an address: printable ASCII with no space. */
export const URL_FORM: RegExp = /^[\x21-\x7e]+$/;

/** The form of the identifier of a WinGet package, from the schema of the WinGet manifests: two to eight segments with points between them. */
export const WINGET_ID_FORM: RegExp = /^[^\s.\\/:*?"<>|\p{C}]{1,32}(?:\.[^\s.\\/:*?"<>|\p{C}]{1,32}){1,7}$/u;

/** The form of the version of a WinGet package. It does not start or end with a space. */
export const WINGET_VERSION_FORM: RegExp = /^(?! )[^\\/:*?"<>|\p{C}\p{Zl}\p{Zp}]{1,128}(?<! )$/u;

/** The form of the identifier of an extension of VS Code: its publisher, a point and its name. */
export const EXTENSION_FORM: RegExp = /^[A-Za-z0-9][A-Za-z0-9-]*\.[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** The form of an exact version of SemVer, for a package of npm and an extension of VS Code. */
export const VERSION_FORM: RegExp = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

/** The form of an exact version of Node.js. */
export const NODE_VERSION_FORM: RegExp = /^\d+\.\d+\.\d+$/;

/** The form of the name of a package of npm, with an optional scope. It does not start with `-`, because npm reads such a word as an option. */
export const NPM_NAME_FORM: RegExp = /^(?:@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~][a-z0-9._~-]*$/;

/** The largest length of the address of a step of Windows. The `id` of a WinGet resource has 128 characters or fewer: the address, a point and a number. */
export const TOOL_ADDRESS_LENGTH = 120;

/** The largest length of the name of a package of npm. */
export const NPM_NAME_LENGTH = 214;

/** The form of the name of a Git setting: a section, an optional subsection and a key. The subsection can have most characters. */
export const GIT_SETTING_FORM: RegExp = /^[A-Za-z0-9-]+\.(?:[^\p{C}\p{Zl}\p{Zp}]+\.)?[A-Za-z][A-Za-z0-9-]*$/u;

/** The form of the value of a Git setting: one line with no control character. */
export const GIT_VALUE_FORM: RegExp = /^[^\p{C}\p{Zl}\p{Zp}]*$/u;

/** The mode of a file and of a download when a step has none. */
export const DEFAULT_MODE = "644";

/** The login shell of a user when a step has none, for each system that a user step can run on. OpenWrt has the shell of BusyBox, and no `bash`. */
export const DEFAULT_SHELLS: { readonly [S in Exclude<HostSystem, "windows">]: string } = { debian: "/bin/bash", openwrt: "/bin/ash" };

/** The largest size of a swap file in MiB. */
export const SWAP_MIB_LIMIT = 65536;

/** This function tells if a text is the name of a variable that a layer can have. */
export function isVariableName(name: string): boolean {
  return VARIABLE_FORM.test(name) && !SHELL_NAMES.includes(name) && !SHELL_PREFIXES.some((prefix) => name.startsWith(prefix));
}

/** This function tells if a text is the name of a user or of a group. */
export function isUserName(name: string): boolean {
  return name.length <= USER_LENGTH && USER_FORM.test(name);
}

/** This function tells if a text is the name of a service. The name has no `.service` at its end. */
export function isServiceName(name: string): boolean {
  return SERVICE_FORM.test(name) && !name.endsWith(".service");
}

/** This function tells if a text is an absolute path with no `.` or `..` segment, no `//` and no `/` at its end. */
export function isPath(path: string): boolean {
  if (!PATH_FORM.test(path) || path.endsWith("/") || path.includes("//")) return false;
  return path
    .split("/")
    .slice(1)
    .every((segment) => segment !== "." && segment !== "..");
}

/** The form of the host of an address, with an optional port. It has no user and no password. */
export const HOST_FORM: RegExp = /^[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?(?::[0-9]{1,5})?$/;

/**
 * This function tells if a text is an HTTPS address: `https://`, a host name with an optional port, and an optional path.
 * An address with a user or a password is not an HTTPS address of a layer, because the script shows each address.
 */
export function isHttpsUrl(url: string): boolean {
  if (!URL_FORM.test(url) || !url.startsWith("https://")) return false;
  const rest = url.slice("https://".length);
  const end = rest.search(/[/?#]/);
  return HOST_FORM.test(end === -1 ? rest : rest.slice(0, end));
}

/** This function tells if a mode lets each user of the host read the file. The mode is 3 or 4 octal digits. */
export function isOpenMode(mode: string): boolean {
  // The last octal digit is the access of the other users.
  return Number.parseInt(mode, 8) % 8 !== 0;
}

/** This function gives the text of a literal: the joined parts, or `undefined` when a part is a variable. */
export function literalText(text: SetupText): string | undefined {
  let literal = "";
  for (const part of textParts(text)) {
    if (typeof part !== "string") return undefined;
    literal += part;
  }
  return literal;
}

/** This function gives the one form of the name of a Git setting. Git compares the section and the key with no case, and the subsection with its case. */
export function gitSettingName(name: string): string {
  const first = name.indexOf(".");
  const last = name.lastIndexOf(".");
  return `${name.slice(0, first).toLowerCase()}${name.slice(first, last)}${name.slice(last).toLowerCase()}`;
}

/** The start of a value that the shell reads from a different place: a variable or the output of a command. */
const SHELL_READ = /^[$`%]/;

/** The end of a text whose next word is the name of a method, for example `--auth oauth`, and not a secret. */
const METHOD_NAME = /auth["']?\s*[:=]?\s*["']?$/i;

/**
 * This function tells if a command holds a literal secret, for example `--token abc` or `echo password=abc`.
 * A command that reads the secret from a variable or from a program holds none.
 */
function hasCommandSecret(command: string): boolean {
  return findSecretShapes(command, CONTEXT_SHAPES).some(({ start, end }) => !SHELL_READ.test(command.slice(start, end)) && !METHOD_NAME.test(command.slice(0, start)));
}

/**
 * This function tells if a Git setting can hold a secret.
 * Such a setting is an extra HTTP header, a password, a token or an API key. An address with a user of HTTP or with a password is also one.
 * A credential helper or an alias is a command, and a literal password or token in that command is a secret.
 * A configuration file of WinGet is plain text, so a layer cannot have such a setting.
 */
export function isSecretSetting(name: string, value: string): boolean {
  const key = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  // core.askPass names a program that asks for a password. It holds none.
  if (key !== "askpass" && /(?:extraheader|pass|passwd|password|passphrase|token|secret|(?:api|access|secret)-?key)$/.test(key)) return true;
  // A token can be the user of an address of HTTP. The user of an address of SSH is only a name.
  if ([name, value].some((text) => /https?:\/\/[^/\s]*@|:\/\/[^/\s]*:[^/\s]*@/i.test(text))) return true;
  // Git starts a helper as a command. A value that starts with "!" is a command of the shell.
  return (key === "helper" || value.startsWith("!")) && hasCommandSecret(value);
}
