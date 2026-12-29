import { needParts, type Stack } from "@mark1russell7/system-stack";
import { seedOf } from "@mark1russell7/rigor-generators";
import { checkRelations, invariant } from "@mark1russell7/rigor-testkit/metamorphic";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { asTemplates, BREAKS, HOSTS, setups, type Setup } from "../test/layers.ts";
import { checkSetup, hasSetupError } from "./check.ts";
import { expandSetup } from "./expand.ts";
import { hostProfiles, profileOrder } from "./order.ts";
import { parseSetup } from "./schema.ts";
import { setupScript } from "./script.ts";

// The rules of a setup layer, on generated stacks and layers. The name of each property gives its seed, so each run has the same cases.

const PLACE = { root: "/srv/app", owner: "root", group: "root" };
const runs = (name: string, numRuns: number) => ({ seed: seedOf(name), numRuns });

/** Each part that a part needs, from a plain walk over the names of the needs. The test does not use `neededParts` of the core. */
function reached(stack: Stack, from: string): Set<string> {
  const needs = new Map(stack.parts.map((part) => [part.id, (part.needs ?? []).flatMap(needParts)]));
  const seen = new Set<string>();
  const open = [...(needs.get(from) ?? [])];
  for (let id = open.pop(); id !== undefined; id = open.pop()) {
    if (seen.has(id)) continue;
    seen.add(id);
    open.push(...(needs.get(id) ?? []));
  }
  return seen;
}

/** This function tells if the setup of one part must come before the setup of an other part. */
const comesBefore = (stack: Stack, first: string, second: string): boolean => first !== second && reached(stack, second).has(first);

describe("a script or faults, never both", () => {
  it("gives a script for each host of a layer with no error", async () => {
    await fc.assert(
      fc.property(setups({ place: PLACE }), ({ stack, layer }) => {
        expect(checkSetup(layer, stack).filter((fault) => fault.level === "error")).toEqual([]);
        for (const host of HOSTS) {
          const result = setupScript(layer, stack, host);
          expect(Object.keys(result).sort()).toEqual(["ok", "script"]);
        }
      }),
      runs("stack-setup/script", 200),
    );
  });

  it("gives the faults and no script for a layer that a break changed", async () => {
    // Each break comes in the same count of cases, so no draw can leave one out.
    for (const [at, broken] of BREAKS.entries()) {
      await fc.assert(
        fc.property(setups({ place: PLACE }), (setup) => {
          const { stack, layer } = broken.change(setup);
          const faults = checkSetup(layer, stack);
          expect(faults.filter((fault) => fault.level === "error").map((fault) => fault.code)).toContain(broken.code);
          for (const host of HOSTS) expect(setupScript(layer, stack, host)).toEqual({ ok: false, faults });
        }),
        runs(`stack-setup/break/${String(at)}`, 15),
      );
    }
  });

  it("agrees with the gate when the needs can have a cycle", async () => {
    let scripts = 0;
    let refused = 0;
    await fc.assert(
      fc.property(setups({ place: PLACE, cycles: true }), fc.constantFrom(...HOSTS), ({ stack, layer }, host) => {
        const result = setupScript(layer, stack, host);
        expect(result.ok).toBe(!hasSetupError(checkSetup(layer, stack)));
        if (result.ok) scripts += 1;
        else refused += 1;
      }),
      runs("stack-setup/cycles", 300),
    );
    // The two sides must have cases. Else the property tells nothing.
    expect(Math.min(scripts, refused)).toBeGreaterThan(20);
  });

  it("gives one line for each step in the script, in the order of the steps", async () => {
    await fc.assert(
      fc.property(setups({ place: PLACE }), fc.constantFrom(...HOSTS), ({ stack, layer }, host) => {
        const result = setupScript(layer, stack, host);
        const steps = profileOrder(layer, stack, host).profiles.flatMap((profile) => profile.steps.map((step) => `${profile.name}.${step.id}`));
        // A literal text cannot make such a line: its line breaks are in quotes, and no generated text has the word step.
        const lines = result.ok ? [...result.script.matchAll(/^# The step (\S+)$/gm)].map((match) => match[1]) : [];
        expect(lines).toEqual(steps);
      }),
      runs("stack-setup/lines", 100),
    );
  });
});

describe("the order of the profiles", () => {
  it("has each profile of the host once, after each profile whose part it needs", async () => {
    await fc.assert(
      fc.property(setups({ place: PLACE }), fc.constantFrom(...HOSTS), ({ stack, layer }, host) => {
        const { profiles, cycles } = profileOrder(layer, stack, host);
        expect(cycles).toEqual([]);
        expect(new Set(profiles)).toEqual(new Set(hostProfiles(layer, host)));
        expect(profiles).toHaveLength(hostProfiles(layer, host).length);
        profiles.forEach((profile, at) => {
          for (const later of profiles.slice(at + 1)) expect(comesBefore(stack, later.part, profile.part), `${later.name} before ${profile.name}`).toBe(false);
        });
      }),
      runs("stack-setup/order", 300),
    );
  });

  it("changes the layer order of two neighbors only for a need", async () => {
    await fc.assert(
      fc.property(setups({ place: PLACE }), fc.constantFrom(...HOSTS), ({ stack, layer }, host) => {
        const { profiles } = profileOrder(layer, stack, host);
        profiles.forEach((profile, at) => {
          const next = profiles[at + 1];
          if (next === undefined || layer.profiles.indexOf(profile) < layer.profiles.indexOf(next)) return;
          expect(comesBefore(stack, profile.part, next.part), `${profile.name} before ${next.name}`).toBe(true);
        });
      }),
      runs("stack-setup/stable", 300),
    );
  });

  it("gives no order and names the profiles exactly when two parts need each other", async () => {
    let found = 0;
    await fc.assert(
      fc.property(setups({ place: PLACE, cycles: true }), fc.constantFrom(...HOSTS), ({ stack, layer }, host) => {
        const profiles = hostProfiles(layer, host);
        const inCycle = profiles.filter((a) => profiles.some((b) => comesBefore(stack, a.part, b.part) && comesBefore(stack, b.part, a.part)));
        const order = profileOrder(layer, stack, host);
        expect(order.cycles.flat().sort()).toEqual(inCycle.map((profile) => profile.name).sort());
        if (inCycle.length === 0) return;
        found += 1;
        expect(order.profiles).toEqual([]);
      }),
      runs("stack-setup/cycle-names", 300),
    );
    expect(found).toBeGreaterThan(20);
  });
});

describe("a template with one instance", () => {
  it("gives the script of the plain profile, with a parameter in each string of its steps", async () => {
    let parameters = 0;
    await fc.assert(
      fc.property(setups({ place: PLACE }), ({ stack, layer }) => {
        const read = parseSetup(JSON.parse(JSON.stringify(asTemplates(layer))));
        if (!read.ok) throw new Error(read.errors.join("\n"));
        parameters += (read.layer.templates ?? []).reduce((sum, template) => sum + template.parameters.length, 0);
        const plain = { ...layer, profiles: layer.profiles.map((profile, at) => ({ ...profile, name: `${profile.name}-i${String(at)}` })) };
        expect(expandSetup(read.layer)).toEqual(plain);
        for (const host of HOSTS) expect(setupScript(read.layer, stack, host)).toEqual(setupScript(plain, stack, host));
      }),
      runs("stack-setup/templates", 200),
    );
    expect(parameters).toBeGreaterThan(200);
  });
});

describe("the changes that a script does not see", () => {
  const scripts = ({ stack, layer }: Setup) => HOSTS.map((host) => setupScript(layer, stack, host));
  const nothing = fc.constant(undefined);

  it("does not change for a description, for a part with no profile, or for the JSON form of the layer", async () => {
    await checkRelations(
      scripts,
      [
        invariant("a description", {
          param: fc.string(),
          change: ({ stack, layer }: Setup, description: string): Setup => ({
            stack,
            layer: { ...layer, profiles: layer.profiles.map((profile) => ({ ...profile, steps: profile.steps.map((step) => ({ ...step, description })) })) },
          }),
        }),
        invariant("a part with no profile", {
          param: nothing,
          change: ({ stack, layer }: Setup): Setup => ({ stack: { ...stack, parts: [{ id: "spare", kind: "service", needs: stack.parts.map((part) => part.id) }, ...stack.parts] }, layer }),
        }),
        invariant("the JSON form", {
          param: nothing,
          change: ({ stack, layer }: Setup): Setup => {
            const read = parseSetup(JSON.parse(JSON.stringify(layer)));
            if (!read.ok) throw new Error(read.errors.join("\n"));
            return { stack, layer: read.layer };
          },
        }),
      ],
      setups({ place: PLACE }),
      { parameters: runs("stack-setup/relations", 100) },
    );
  });
});
