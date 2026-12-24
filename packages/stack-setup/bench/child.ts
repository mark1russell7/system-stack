/**
 * The child of one arm of the bench: `node bench/child.ts <checkout>`. It times the setup scripts of each host with the code of the checkout.
 * Each call has a new stack object, so the index of the needs is not there from the call before it. The hash is the hash of the scripts.
 */
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { timeArm } from "@mark1russell7/rigor-bench";
import { canonicalHash } from "@mark1russell7/rigor-generators";
import type { setupHosts, setupScript } from "../src/index.ts";
import { benchLayer, benchStack } from "./input.ts";

/** The counted samples of each child. */
const SAMPLES = 7;

const checkout = process.argv[2];
if (checkout === undefined) {
  process.stderr.write("The child needs the folder of a checkout.\n");
  process.exit(2);
}
const code = (await import(pathToFileURL(join(checkout, "packages/stack-setup/src/index.ts")).href)) as { setupScript: typeof setupScript; setupHosts: typeof setupHosts };
const layer = benchLayer();
const stack = benchStack();

function scripts(): unknown[] {
  const fresh = { ...stack };
  return code.setupHosts(layer).map((host) => code.setupScript(layer, fresh, host));
}

const time = timeArm(scripts, { samples: SAMPLES });
process.stdout.write(`${JSON.stringify({ ms: time.ms, hash: canonicalHash(scripts()), warm: time.warm })}\n`);
