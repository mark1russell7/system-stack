/**
 * The bench of the setup scripts: the time of the scripts of each host, with the code of two checkouts.
 *
 * `node bench/main.ts --before <checkout> --after <checkout> --out <file> [--rounds <n>]` times each arm in fresh child processes and writes the record.
 * The two checkouts have their packages installed. The arm `after-again` repeats the arm `after`: their difference is the noise of the computer.
 * A run fails when the two checkouts do not give the same scripts. The bench has no limit: `src/needs-reads.test.ts` is the gate, and it has no clock.
 */
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { armTimes, freshArms } from "@mark1russell7/rigor-bench/fresh";
import { BENCH_HOSTS, BENCH_PROFILES, benchStack } from "./input.ts";

/** The longest time of one child, in milliseconds. */
const CHILD_MS = 120_000;

const { values } = parseArgs({ options: { before: { type: "string" }, after: { type: "string" }, out: { type: "string" }, rounds: { type: "string", default: "12" } } });
const { before, after, out } = values;
if (before === undefined || after === undefined || out === undefined) throw new Error("The bench needs --before, --after and --out.");

const child = join(dirname(fileURLToPath(import.meta.url)), "child.ts");
const arm = (id: string, checkout: string) => {
  const root = resolve(checkout);
  const commit = spawnSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8" }).stdout.trim();
  return { id, case: "scripts", command: [process.execPath, child, root], commit };
};
const arms = [arm("before", before), arm("after", after), arm("after-again", after)];
const result = await freshArms({ arms, aa: ["after", "after-again"], rounds: Number(values.rounds), timeoutMs: CHILD_MS, warmUp: 1 });
const record = {
  schema: "setup-bench/1",
  input: { parts: benchStack().parts.length, hosts: BENCH_HOSTS, profiles: BENCH_HOSTS * BENCH_PROFILES },
  commits: Object.fromEntries(arms.map(({ id, commit }) => [id, commit])),
  env: result.env,
  rounds: result.rounds,
  warnings: result.warnings,
  times: armTimes(result.processes),
  aa: result.aa,
};
writeFileSync(out, `${JSON.stringify(record, null, 2)}\n`);
for (const { arm: id, median, p10, p90 } of record.times) process.stdout.write(`${id}: ${median.toFixed(3)} ms (${p10.toFixed(3)} to ${p90.toFixed(3)})\n`);
