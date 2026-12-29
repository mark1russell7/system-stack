import { seedOf } from "@mark1russell7/rigor-generators";
import * as fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fakeHost, type FakeHost } from "../test/fake-host.ts";
import { HOSTS, literal, setups, VARIABLES, type Setup } from "../test/layers.ts";
import type { Step } from "./layer.ts";
import { profileOrder } from "./order.ts";
import { SETUP_EXIT, setupScript } from "./script.ts";

// The script of a generated layer runs with the real `sh` on a false host (`test/fake-host.ts`). The steps are files, packages, users
// and commands. The end-to-end test in CI starts the other steps on a real Debian. The script uses the GNU tools, so the test needs Linux.

const host = HOSTS[0] ?? "";

/** The values of the variables. The script refuses an empty value. */
const values = fc.tuple(...VARIABLES.map(() => literal.map((text) => `v${text}`))).map((texts) => Object.fromEntries(VARIABLES.map((name, at) => [name, texts[at] ?? ""])));

/** The text that a file step must write. */
function expected(step: Step, variables: Readonly<Record<string, string>>): string | undefined {
  if (step.kind !== "file") return undefined;
  const parts = Array.isArray(step.text) ? step.text : [step.text];
  return parts.map((part: string | { readonly $var: string }) => (typeof part === "string" ? part : (variables[part.$var] ?? ""))).join("");
}

describe.runIf(process.platform === "linux")("the script of a generated layer on a false host", () => {
  let fake: FakeHost;
  beforeAll(() => {
    fake = fakeHost();
  });
  afterAll(() => {
    fake.remove();
  });

  it("changes nothing on the second apply and in the mode check, and repairs only the steps that a person changed", { timeout: 120_000 }, async () => {
    let changed = 0;
    const layers = fc.constant(undefined).chain(() => setups({ place: fake.place, safe: true }));
    await fc.assert(
      fc.property(layers, values, ({ stack, layer }: Setup, variables) => {
        fake.clear();
        const result = setupScript(layer, stack, host);
        if (!result.ok) throw new Error(JSON.stringify(result.faults));
        const steps = profileOrder(layer, stack, host).profiles.flatMap((profile) => profile.steps.map((step) => ({ address: `${profile.name}.${step.id}`, step })));
        const lines = (word: string): string[] => steps.map(({ address }) => `${word}: ${address}`);
        const report = (run: { readonly stdout: string }): string[] => run.stdout.split("\n").filter((line) => /^(ok|change|changed): /.test(line));

        // The host is empty, so each step has a change. The mode check names it and does not make it.
        const empty = fake.state();
        const before = fake.run(result.script, "check", variables);
        expect(report(before), before.stderr).toEqual(lines("change"));
        expect(before.status).toBe(steps.length === 0 ? SETUP_EXIT.ok : SETUP_EXIT.changes);
        expect(fake.state()).toEqual(empty);

        const first = fake.run(result.script, "apply", variables);
        expect(first.status, first.stderr).toBe(SETUP_EXIT.ok);
        expect(report(first)).toEqual(lines("changed"));
        const state = fake.state();
        const root = fake.place.root.slice(fake.place.root.lastIndexOf("/") + 1);
        for (const { step } of steps) {
          if (step.kind !== "file") continue;
          const entry = state[`${root}${step.path.slice(fake.place.root.length)}`] ?? "";
          expect(entry.split(" ").slice(2).join(" ")).toBe(expected(step, variables));
        }

        // The state has the time of each change of a file, so a write of the same text shows too.
        const second = fake.run(result.script, "apply", variables);
        expect(second.status, second.stderr).toBe(SETUP_EXIT.ok);
        expect(report(second)).toEqual(lines("ok"));
        expect(second.stdout).toContain("changes: 0");
        expect(fake.state()).toEqual(state);

        const after = fake.run(result.script, "check", variables);
        expect(after.status).toBe(SETUP_EXIT.ok);
        expect(fake.state()).toEqual(state);

        // A person changes the mode of each file, the shell of each user and the packages. The next apply repairs these steps only.
        const spoiled = steps.map(({ step }) => fake.spoil(step));
        const repair = fake.run(result.script, "apply", variables);
        expect(repair.status, repair.stderr).toBe(SETUP_EXIT.ok);
        expect(report(repair)).toEqual(steps.map(({ address }, at) => `${spoiled[at] === true ? "changed" : "ok"}: ${address}`));
        changed += steps.length;
      }),
      { seed: seedOf("stack-setup/second-apply"), numRuns: 40 },
    );
    expect(changed).toBeGreaterThan(40);
  });
});
