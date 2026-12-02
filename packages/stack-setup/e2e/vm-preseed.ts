// The preseed file of a test install of Debian in a virtual machine of CI. The record names no real host.
// The workflow debian-image starts it with a new hash for each run:
//   ROOT_HASH="$(openssl rand -hex 16 | openssl passwd -6 -stdin)" node packages/stack-setup/e2e/vm-preseed.ts out/preseed.cfg
// The machine has one virtio disk (/dev/vda) and DHCP from QEMU. The gate reads the host name on the disk after the install.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { installAnswer, type DebianInstall, type SetupLayer } from "../src/index.ts";

const out = process.argv[2];
if (out === undefined) {
  process.stderr.write("Usage: ROOT_HASH=<crypt(3) hash> node e2e/vm-preseed.ts <out file>\n");
  process.exit(2);
}

const install: DebianInstall = {
  system: "debian",
  host: "vm",
  hostname: "deb-vm",
  domain: "example.test",
  timezone: "UTC",
  keyboard: "us",
  country: "us",
  rootPasswordHash: { $var: "ROOT_HASH" },
  network: { source: "dhcp" },
  disk: "/dev/vda",
  partitioning: "regular",
  locale: "en_US.UTF-8",
};
const layer: SetupLayer = { schema: "setup/1", variables: [{ name: "ROOT_HASH", sensitive: true }], profiles: [], installs: [install] };
const answer = installAnswer(layer, "vm", { ROOT_HASH: process.env["ROOT_HASH"] ?? "" });
if (!answer.ok) {
  process.stderr.write(`${answer.errors.join("\n")}\n`);
  process.exit(1);
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, answer.text, { mode: 0o600 });
process.stdout.write(`The preseed file ${answer.file} is in ${out}.\n`);
