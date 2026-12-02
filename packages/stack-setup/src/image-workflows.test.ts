import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// The workflows that test an install image in a virtual machine of QEMU.
const workflows = fileURLToPath(new URL("../../../.github/workflows/", import.meta.url));
const qemuWorkflows = readdirSync(workflows)
  .filter((name) => name.endsWith(".yml"))
  .map((name) => ({ name, text: readFileSync(join(workflows, name), "utf8") }))
  .filter((file) => file.text.includes("qemu-system-x86_64"));

describe("the workflows of the install images", () => {
  it("has a workflow with QEMU", () => {
    expect(qemuWorkflows.map((file) => file.name)).toEqual(expect.arrayContaining(["debian-image.yml", "install-image.yml"]));
  });

  // QEMU with -daemonize works in the folder /. A relative path of screendump fails with "Permission denied", and the boot screen is lost.
  it("gives an absolute path to each screendump of the monitor", () => {
    for (const file of qemuWorkflows) {
      const paths = [...file.text.matchAll(/screendump (\S+)/g)].map((match) => match[1] ?? "");
      expect(paths.length, file.name).toBeGreaterThan(0);
      for (const path of paths) expect(path, `${file.name}: screendump ${path}`).toMatch(/^(\/|\$PWD\/|\$\{?GITHUB_WORKSPACE\}?\/)/);
    }
  });
});
