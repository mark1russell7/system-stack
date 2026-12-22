import { STACK_SCHEMA, type Stack } from "@mark1russell7/system-stack";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkSetup } from "./check.ts";
import { falseHost, type FalseHost } from "../test/false-host.ts";
import { SETUP_SCHEMA, STEP_SYSTEMS, type SetupLayer, type Step, type UserStep } from "./layer.ts";
import { SETUP_EXIT, setupScript } from "./script.ts";

// The user step on an OpenWrt host: the gate, the text of the script, and a run of the script on a false host.

const STACK: Stack = { schema: STACK_SCHEMA, parts: [{ id: "router", kind: "host" }] };
const KEYS = ["ssh-ed25519 AAAAexample one", "ssh-ed25519 AAAAexample it's two"];

const layerOf = (steps: readonly Step[]): SetupLayer => ({
  schema: SETUP_SCHEMA,
  systems: [{ host: "router", system: "openwrt" }],
  profiles: [{ name: "p", part: "router", hosts: ["router"], steps }],
});

function scriptOf(...users: readonly Omit<UserStep, "kind" | "id">[]): string {
  const result = setupScript(layerOf(users.map((user) => ({ kind: "user", id: user.name, ...user }))), STACK, "router");
  if (!result.ok) throw new Error(JSON.stringify(result.faults));
  return result.script;
}

describe("the gate of a user step on OpenWrt", () => {
  it("lets a user step run on OpenWrt, also for root with no keys", () => {
    expect(STEP_SYSTEMS.user).toEqual(["debian", "openwrt"]);
    expect(checkSetup(layerOf([{ kind: "user", id: "u", name: "example", keys: KEYS }, { kind: "user", id: "r", name: "root", shell: "/bin/ash" }]), STACK)).toEqual([]);
  });

  it("refuses the keys of root, which the SSH server reads from another file", () => {
    const layer = layerOf([{ kind: "user", id: "r", name: "root", keys: KEYS }]);
    expect(checkSetup(layer, STACK)).toEqual([expect.objectContaining({ level: "error", code: "setup-system", at: "p.r", host: "router", message: expect.stringContaining("/etc/dropbear/authorized_keys") as unknown })]);
    expect(checkSetup({ ...layer, systems: [] }, STACK), "Debian has the keys of root in its home folder").toEqual([]);
  });
});

describe("the text of a user step on OpenWrt", () => {
  it("uses no program that OpenWrt does not have", () => {
    const script = scriptOf({ name: "example", groups: ["dialout"], keys: KEYS });
    for (const program of ["useradd", "usermod", "getent", "stat -c", "install -", "runuser", "/bin/bash"]) expect(script, program).not.toContain(program);
    expect(script).toContain('[ "$(passwd_field example 7)" = /bin/ash ] || return 2');
  });
});

describe.skipIf(process.platform !== "linux")("a run of a user step on a false host", () => {
  let host: FalseHost;
  // The names of the users are placeholders: the conventions refuse the home folder of a different name.
  const HOME = "/home/example";
  const PASSWD = "root:x:0:0:root:/root:/bin/ash\ndaemon:*:1:1:daemon:/var:/bin/false\nuser:x:1000:1000:user:/home/user:/bin/ash";
  const GROUP = "daemon:x:1:\ndialout:x:20:\ntty:x:5:user\nuser:x:1000:\npublic:x:1001:\n";
  const SHADOW = "root:$1$salt$hash:19000:0:99999:7:::\nuser:*:0:0:99999:7:::\n";
  beforeEach(() => {
    host = falseHost();
    // The last line of the table has no line break.
    host.write("/etc/passwd", PASSWD);
    host.write("/etc/group", GROUP + host.read("/etc/group"));
    host.write("/etc/shadow", SHADOW);
  });
  afterEach(() => host.remove());
  const table = (name: string): string[] => host.read(`/etc/${name}`).split("\n").filter((line) => line !== "");

  it("makes a user with its group, its home folder and its keys, and keeps each other line", () => {
    const script = scriptOf({ name: "example", groups: ["dialout", "tty"], keys: KEYS });
    const check = host.run(script, "check");
    expect(check.status, check.stderr).toBe(SETUP_EXIT.changes);
    expect(host.read("/etc/passwd"), "the mode check changes nothing").toBe(PASSWD);

    const run = host.run(script, "apply");
    expect(run.status, run.stderr).toBe(SETUP_EXIT.ok);
    expect(run.stdout).toBe("changed: p.example\nchanges: 1\n");
    expect(table("passwd")).toEqual([...PASSWD.split("\n"), "example:x:1002:1002:example:/home/example:/bin/ash"]);
    expect(table("shadow")).toEqual([...SHADOW.trim().split("\n"), "example:*:0:0:99999:7:::"]);
    expect(table("group")).toEqual(["daemon:x:1:", "dialout:x:20:example", "tty:x:5:user,example", "user:x:1000:", "public:x:1001:", expect.stringMatching(/^root:/), "example:x:1002:"]);
    expect([host.mode("/etc/passwd"), host.mode("/etc/group"), host.mode("/etc/shadow")]).toEqual(["644", "644", "600"]);
    expect(host.read("/home/example/.ssh/authorized_keys")).toBe(`${KEYS.join("\n")}\n`);
    expect([host.mode("/home/example"), host.mode("/home/example/.ssh"), host.mode("/home/example/.ssh/authorized_keys")]).toEqual(["755", "700", "600"]);
    expect(host.owners()).toEqual(expect.arrayContaining(["1002:1002 /home/example", "example:root /home/example/.ssh", `example:root ${HOME}.setup-keys`]));
    for (const left of ["/etc/passwd.setup-new", "/etc/group.setup-new", "/etc/shadow.setup-new", `${HOME}.setup-keys`]) expect(host.has(left), left).toBe(false);

    expect(host.run(script, "apply").stdout).toBe("ok: p.example\nchanges: 0\n");
  });

  it("uses a group with the name of the user, and a line in /etc/shadow that is there", () => {
    host.write("/etc/shadow", `${SHADOW}public:*:1:0:99999:7:::\n`);
    expect(host.run(scriptOf({ name: "public" }), "apply").status).toBe(SETUP_EXIT.ok);
    expect(table("passwd").at(-1)).toBe("public:x:1002:1001:public:/home/public:/bin/ash");
    expect(table("group").filter((line) => line.startsWith("public:"))).toEqual(["public:x:1001:"]);
    expect(table("shadow").filter((line) => line.startsWith("public:"))).toEqual(["public:*:1:0:99999:7:::"]);
    expect(host.has("/home/public/.ssh"), "a step with no keys makes no .ssh").toBe(false);
  });

  it("changes only the shell of a user, and keeps its password", () => {
    host.write("/home/user/file", "");
    expect(host.run(scriptOf({ name: "user", shell: "/bin/false" }), "apply").stdout).toBe("changed: p.user\nchanges: 1\n");
    expect(table("passwd")).toEqual([...PASSWD.split("\n").slice(0, 2), "user:x:1000:1000:user:/home/user:/bin/false"]);
    expect(host.read("/etc/shadow")).toBe(SHADOW);
  });

  it("makes the home folder and the keys again after an upgrade that keeps the tables only", () => {
    const script = scriptOf({ name: "user", keys: KEYS });
    expect(host.run(script, "apply").status).toBe(SETUP_EXIT.ok);
    host.drop("/home");
    const tables = ["passwd", "group", "shadow"].map((name) => host.read(`/etc/${name}`));
    expect(host.run(script, "apply").stdout).toBe("changed: p.user\nchanges: 1\n");
    expect(host.read("/home/user/.ssh/authorized_keys")).toBe(`${KEYS.join("\n")}\n`);
    expect(["passwd", "group", "shadow"].map((name) => host.read(`/etc/${name}`))).toEqual(tables);
  });

  it("removes a key that the step does not have, and an empty list gives an empty file", () => {
    expect(host.run(scriptOf({ name: "user", keys: KEYS }), "apply").status).toBe(SETUP_EXIT.ok);
    expect(host.run(scriptOf({ name: "user", keys: [] }), "apply").stdout).toBe("changed: p.user\nchanges: 1\n");
    expect(host.read("/home/user/.ssh/authorized_keys")).toBe("");
  });

  it("stops on a group that is not there, and on a link in the place of the folder of the keys", () => {
    const group = host.run(scriptOf({ name: "user", groups: ["absent"] }), "apply");
    expect(group.status).toBe(SETUP_EXIT.failed);
    expect(group.stderr).toContain("setup: the group absent is not there");
    host.link("/etc", "/home/user/.ssh");
    const link = host.run(scriptOf({ name: "user", keys: KEYS }), "apply");
    expect(link.status).toBe(SETUP_EXIT.failed);
    expect(link.stderr).toContain(".ssh is a link");
    expect(host.has("/etc/authorized_keys")).toBe(false);
  });

  it("refuses a new table with fewer lines, and keeps the old table", () => {
    // A stub of awk that gives one line when it writes the shell, as a full disk or a broken tool can do.
    host.stub("awk", ['case "$*" in *shell=*) echo broken ;; *) exec /usr/bin/awk "$@" ;; esac']);
    host.write("/home/user/file", "");
    const run = host.run(scriptOf({ name: "user", shell: "/bin/false" }), "apply");
    expect(run.status).toBe(SETUP_EXIT.failed);
    expect(run.stderr).toContain("has fewer lines than the old table");
    expect(host.read("/etc/passwd")).toBe(PASSWD);
  });
});
