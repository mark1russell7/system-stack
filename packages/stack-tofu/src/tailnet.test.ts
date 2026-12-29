import { SAMPLE_STACK, type Stack } from "@mark1russell7/system-stack";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { checkTofu } from "./check.ts";
import { generateTofu } from "./generate.ts";
import { TOFU_SCHEMA, type TofuLayer } from "./layer.ts";
import { SAMPLE_TAILNET, tailnetAllows, tailnetPolicy, tailnetResource, tailnetTagsOf, type TailnetAccess, type TailnetGrant, type TailnetPolicy } from "./tailnet.ts";

// The access rules of a tailnet: the grants and the tests from the records, and the gate that examines them before the policy exists.

const policyOf = (access: TailnetAccess, stack: Stack = SAMPLE_STACK, base?: TailnetPolicy): TailnetPolicy => {
  const result = tailnetPolicy(access, stack, base);
  if (!result.ok) throw new Error(JSON.stringify(result.faults));
  return result.policy;
};
const codesOf = (access: TailnetAccess, base?: TailnetPolicy, stack: Stack = SAMPLE_STACK): string[] => tailnetPolicy(access, stack, base).faults.map((fault) => `${fault.code} ${fault.at}`);

describe("the policy of the sample", () => {
  it("has one grant for the flow, and a test with the accept line and the deny lines", () => {
    expect(policyOf(SAMPLE_TAILNET)).toEqual({
      tagOwners: { "tag:cloud": ["autogroup:admin"], "tag:home": ["autogroup:admin"] },
      grants: [{ src: ["tag:home"], dst: ["tag:cloud"], ip: ["tcp:4318"] }],
      tests: [
        { src: "tag:cloud", proto: "tcp", deny: ["tag:home:22"] },
        { src: "tag:home", proto: "tcp", accept: ["tag:cloud:4318"], deny: ["tag:cloud:22"] },
      ],
    });
  });

  it("puts the ports of one pair of tags in one grant, and a different protocol in its own test", () => {
    const { grants, tests } = policyOf({ ...SAMPLE_TAILNET, flows: [...SAMPLE_TAILNET.flows, { from: "home-host", to: "cloud-host", port: 4317 }, { from: "home-host", to: "cloud-host", port: 53, proto: "udp" }] });
    expect(grants).toEqual([{ src: ["tag:home"], dst: ["tag:cloud"], ip: ["tcp:4317", "tcp:4318", "udp:53"] }]);
    expect(tests).toContainEqual({ src: "tag:home", proto: "udp", accept: ["tag:cloud:53"] });
  });

  it("moves the grant with the service when the service moves to a different host", () => {
    // The program goes from the cloud server to a new host. Only the stack and the tag of the new host change.
    const parts = SAMPLE_STACK.parts.map((part) => (part.id === "program-cloud" ? { ...part, needs: ["rack-host"] } : part));
    const stack: Stack = { ...SAMPLE_STACK, parts: [...parts, { id: "rack-host", kind: "host" }] };
    const access = { ...SAMPLE_TAILNET, tags: [...SAMPLE_TAILNET.tags, { part: "rack-host", tag: "tag:rack" }] };
    expect(policyOf(access, stack).grants).toEqual([{ src: ["tag:home"], dst: ["tag:rack"], ip: ["tcp:4318"] }]);
  });
});

describe("the base policy", () => {
  const base: TailnetPolicy = {
    tagOwners: { "tag:home": ["group:ops"] },
    grants: [{ src: ["autogroup:member"], dst: ["*"], ip: ["*"] }],
    ssh: [{ action: "check", src: ["autogroup:member"], dst: ["autogroup:self"], users: ["root"] }],
    tests: [{ src: "person@example.com", accept: ["tag:cloud:22"] }],
  };

  it("keeps each rule of the base, and adds the rules of the records after them", () => {
    const policy = policyOf(SAMPLE_TAILNET, SAMPLE_STACK, base);
    expect(policy["ssh"]).toEqual(base["ssh"]);
    expect(policy.tagOwners).toEqual({ "tag:home": ["group:ops"], "tag:cloud": ["autogroup:admin"] });
    expect(policy.grants?.[0]).toEqual(base.grants?.[0]);
    expect(policy.grants).toHaveLength(2);
    expect(policy.tests?.[0]).toEqual(base.tests?.[0]);
    // A second time adds nothing.
    expect(policyOf(SAMPLE_TAILNET, SAMPLE_STACK, policy)).toEqual(policy);
  });

  it("gives no policy when a wide grant of the base opens a refused access", () => {
    for (const grant of [{ src: ["*"], dst: ["*"], ip: ["*"] }, { src: ["tag:home"], dst: ["tag:cloud"], ip: ["tcp:1-1024"] }, { src: ["autogroup:tagged"], dst: ["tag:cloud"], ip: ["22"] }]) {
      const result = tailnetPolicy(SAMPLE_TAILNET, SAMPLE_STACK, { grants: [grant] });
      expect(result).not.toHaveProperty("policy");
      expect(result.faults.map((fault) => fault.code)).toContain("tailnet-open");
    }
  });

  it("gives no policy when the rules do not tell the answer for a refused access", () => {
    const open: TailnetGrant = { src: ["tag:home"], dst: ["192.0.2.7"], ip: ["tcp:22"] };
    expect(codesOf(SAMPLE_TAILNET, { grants: [open] })).toEqual(["tailnet-unknown program-home>cloud-host:22"]);
    expect(codesOf(SAMPLE_TAILNET, { acls: [{ action: "accept", src: ["*"], dst: ["*:*"] }] })).toEqual(["tailnet-unknown program-home>cloud-host:22", "tailnet-unknown program-cloud>home-host:22"]);
  });
});

describe("the faults of the records", () => {
  it("names a part, a tag and a port that are not correct", () => {
    const [flow] = SAMPLE_TAILNET.flows;
    expect(codesOf({ ...SAMPLE_TAILNET, tags: [...SAMPLE_TAILNET.tags, { part: "nothing", tag: "tag:x" }] })).toEqual(["tailnet-part nothing"]);
    expect(codesOf({ ...SAMPLE_TAILNET, tags: [...SAMPLE_TAILNET.tags, { part: "phone", tag: "phone" }] })).toEqual(["tailnet-tag phone"]);
    expect(codesOf({ ...SAMPLE_TAILNET, tags: [...SAMPLE_TAILNET.tags, { part: "home-host", tag: "tag:x" }] })).toEqual(["tailnet-twice home-host"]);
    for (const port of [0, 65_536, 1.5, Number.NaN]) expect(codesOf({ ...SAMPLE_TAILNET, flows: [{ ...flow!, port }] })).toEqual([`tailnet-port program-home>program-cloud:${String(port)}`]);
    expect(codesOf({ ...SAMPLE_TAILNET, flows: [{ ...flow!, to: "nothing" }] })).toEqual(["tailnet-part program-home>nothing:4318"]);
    // The push service needs an account, and no host with a tag.
    expect(codesOf({ ...SAMPLE_TAILNET, flows: [{ ...flow!, to: "push" }] })).toEqual(["tailnet-tag program-home>push:4318"]);
  });

  it("refuses a flow that a record also refuses", () => {
    expect(codesOf({ ...SAMPLE_TAILNET, flows: [{ from: "home-host", to: "cloud-host", port: 22 }] })).toEqual(["tailnet-no-refused home-host", "tailnet-open program-home>cloud-host:22"]);
  });

  it("warns for a source with no refused access, and gives the policy", () => {
    const result = tailnetPolicy({ ...SAMPLE_TAILNET, refused: [] }, SAMPLE_STACK);
    expect(result.ok).toBe(true);
    expect(result.faults).toMatchObject([{ level: "warning", code: "tailnet-no-refused", at: "program-home" }]);
  });

  it("gives each host of a part that has two", () => {
    expect(tailnetTagsOf(SAMPLE_TAILNET, SAMPLE_STACK, "alert")).toEqual(["tag:cloud", "tag:home"]);
    expect(tailnetTagsOf(SAMPLE_TAILNET, SAMPLE_STACK, "push")).toEqual([]);
  });
});

describe("tailnetAllows", () => {
  const allows = (grant: Partial<TailnetGrant>, port = 443, proto?: "tcp" | "udp"): boolean | undefined =>
    tailnetAllows({ grants: [{ src: ["tag:a"], dst: ["tag:b"], ip: ["tcp:443"], ...grant }] }, "tag:a", "tag:b", port, proto);

  it.each<[string, Partial<TailnetGrant>, boolean | undefined]>([
    ["the port", {}, true],
    ["each port", { ip: ["*"] }, true],
    ["a range of each protocol", { ip: ["400-500"] }, true],
    ["a range that ends before the port", { ip: ["400-442"] }, false],
    ["a different protocol", { ip: ["udp:443"] }, false],
    ["a protocol as a number", { ip: ["6:443"] }, undefined],
    ["a grant of an app with no port", { ip: undefined, app: { "example.com/cap/x": [] } }, false],
    ["a different tag", { src: ["tag:c"] }, false],
    ["a selector of users", { src: ["autogroup:member", "group:ops", "person@example.com"] }, false],
    ["an address", { dst: ["192.0.2.7"] }, undefined],
    ["a posture check", { srcPosture: ["posture:latest"] }, undefined],
  ])("reads %s", (_name, grant, expected) => {
    expect(allows(grant)).toBe(expected);
  });

  it("gives an access only in the direction of the grant", () => {
    expect(tailnetAllows({ grants: [{ src: ["tag:a"], dst: ["tag:b"], ip: ["*"] }] }, "tag:b", "tag:a", 443)).toBe(false);
    expect(tailnetAllows({}, "tag:a", "tag:b", 443)).toBe(false);
  });

  it("gives exactly the flows of the records, for each set of flows", async () => {
    const hosts = ["a", "b", "c"];
    const stack: Stack = { schema: SAMPLE_STACK.schema, parts: hosts.map((id) => ({ id, kind: "host" })) };
    const flow = fc.record({ from: fc.constantFrom(...hosts), to: fc.constantFrom(...hosts), port: fc.constantFrom(22, 80, 443), proto: fc.constantFrom("tcp" as const, "udp" as const) });
    await fc.assert(
      fc.property(fc.array(flow, { maxLength: 8 }), (flows) => {
        const policy = policyOf({ owners: [], tags: hosts.map((id) => ({ part: id, tag: `tag:${id}` })), flows }, stack);
        for (const from of hosts) for (const to of hosts) for (const port of [22, 80, 443]) for (const proto of ["tcp", "udp"] as const) {
          const wanted = flows.some((item) => item.from === from && item.to === to && item.port === port && item.proto === proto);
          expect(tailnetAllows(policy, `tag:${from}`, `tag:${to}`, port, proto)).toBe(wanted);
        }
      }),
      { seed: 131, numRuns: 100 },
    );
  });
});

describe("tailnetResource", () => {
  it("is a resource of an OpenTofu layer that passes the gate, with the policy as its text", () => {
    const policy = policyOf(SAMPLE_TAILNET);
    const layer: TofuLayer = {
      schema: TOFU_SCHEMA,
      providers: [{ name: "tailscale", source: "tailscale/tailscale", part: "cloud-account" }],
      resources: [tailnetResource("cloud-account", policy)],
    };
    const budgets = [{ part: "cloud-account", hardLimit: 0 }];
    expect(checkTofu(layer, SAMPLE_STACK, { budgets })).toEqual([]);
    const made = generateTofu(layer, SAMPLE_STACK, { budgets });
    expect(made.ok).toBe(true);
    const text = JSON.stringify(made);
    expect(text).toContain("prevent_destroy");
    expect(JSON.parse(layer.resources[0]?.values?.["acl"] as string)).toEqual(policy);
  });
});
