import { SAMPLE_STACK } from "@mark1russell7/system-stack";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ANTHROPIC_CODES, anthropicFaults, anthropicLayer, SAMPLE_ANTHROPIC, type AnthropicAccess, type AnthropicPieces, type AnthropicRule } from "./anthropic.ts";
import { checkTofu } from "./check.ts";
import { generateTofu } from "./generate.ts";
import { resourceAddress, TOFU_SCHEMA, type Resource, type TofuLayer } from "./layer.ts";

// The access of programs to the Claude API: the resources and their import ids from the records, and the gate of the records.

const piecesOf = (access: AnthropicAccess): AnthropicPieces => {
  const result = anthropicLayer(access);
  if (!result.ok) throw new Error(JSON.stringify(result.faults));
  return result.pieces;
};
const layerOf = (access: AnthropicAccess): TofuLayer => {
  const { provider, resources } = piecesOf(access);
  return { schema: TOFU_SCHEMA, providers: [provider], variables: [{ name: "anthropic_organization" }], resources };
};
const byAddress = (access: AnthropicAccess): Map<string, Resource> => new Map(piecesOf(access).resources.map((item) => [resourceAddress(item), item]));
const codesOf = (change: Partial<AnthropicAccess>): string[] => anthropicFaults({ ...SAMPLE_ANTHROPIC, ...change }).map((fault) => `${fault.level} ${fault.code} ${fault.at}`);
const withRule = (change: Partial<AnthropicRule>): Partial<AnthropicAccess> => ({ rules: [{ ...SAMPLE_ANTHROPIC.rules[0]!, ...change }] });
const budgets = [{ part: "cloud-account", hardLimit: 0 }];

describe("the resources of the sample", () => {
  it("has the workspace, its spend limit, the account, the issuer, the membership and the rule", () => {
    expect(anthropicFaults(SAMPLE_ANTHROPIC)).toEqual([]);
    const resources = byAddress(SAMPLE_ANTHROPIC);
    expect([...resources.keys()]).toEqual([
      "anthropic_workspace.news",
      "anthropic_beta_spend_limit.news",
      "anthropic_service_account.news-reader",
      "anthropic_federation_issuer.cloud",
      "anthropic_workspace_service_account.news_news-reader",
      "anthropic_federation_rule.news-reader",
    ]);
    expect(resources.get("anthropic_beta_spend_limit.news")?.values).toEqual({ amount: "500", period: "monthly", scope: { workspace: { workspace_id: { $ref: "anthropic_workspace.news.id" } } } });
    expect(resources.get("anthropic_federation_rule.news-reader")?.values).toEqual({
      name: "news-reader",
      issuer_id: { $ref: "anthropic_federation_issuer.cloud.id" },
      workspace_id: { $ref: "anthropic_workspace.news.id" },
      oauth_scope: "workspace:inference",
      match: { subject_prefix: "program:news", audience: "https://api.example.com" },
      target: { service_account: { service_account_id: { $ref: "anthropic_service_account.news-reader.id" } } },
      token_lifetime_seconds: 600,
    });
  });

  it("passes the gate of a layer, and gives the import blocks of the objects that exist", () => {
    const layer = layerOf(SAMPLE_ANTHROPIC);
    expect(checkTofu(layer, SAMPLE_STACK, { budgets })).toEqual([]);
    const made = generateTofu(layer, SAMPLE_STACK, { budgets });
    expect(made.ok).toBe(true);
    expect(piecesOf(SAMPLE_ANTHROPIC).resources.flatMap((item) => (item.import === undefined ? [] : [item.import]))).toEqual(["wrkspc_example", "svac_example", "wrkspc_example/svac_example"]);
    expect(JSON.stringify(made)).toContain("wrkspc_example/svac_example");
  });

  it("has no key, and keeps each object but the membership", () => {
    const { provider, resources } = piecesOf(SAMPLE_ANTHROPIC);
    expect(provider.values).toEqual({ organization_id: { $var: "anthropic_organization" } });
    expect(resources.filter((item) => item.keep !== true).map((item) => item.type)).toEqual(["anthropic_workspace_service_account"]);
  });

  it("imports a rule, an issuer and a spend limit by their ids", () => {
    const resources = byAddress({
      ...SAMPLE_ANTHROPIC,
      workspaces: [{ ...SAMPLE_ANTHROPIC.workspaces[0]!, limit: { amount: 0, period: "daily", import: "spl_example" } }],
      issuers: [{ ...SAMPLE_ANTHROPIC.issuers[0]!, import: "fdis_example" }],
      ...withRule({ import: "fdrl_example", tokenSeconds: undefined }),
    });
    expect(resources.get("anthropic_beta_spend_limit.news")).toMatchObject({ import: "spl_example", values: { amount: "0", period: "daily" } });
    expect(resources.get("anthropic_federation_issuer.cloud")?.import).toBe("fdis_example");
    expect(resources.get("anthropic_federation_rule.news-reader")?.import).toBe("fdrl_example");
    expect(resources.get("anthropic_federation_rule.news-reader")?.values).not.toHaveProperty("token_lifetime_seconds");
  });
});

describe("the gate of the records", () => {
  const workspace = SAMPLE_ANTHROPIC.workspaces[0]!;

  it.each<[string, Partial<AnthropicAccess>, string[]]>([
    ["an empty name", { issuers: [...SAMPLE_ANTHROPIC.issuers, { name: "", url: "https://b.example.com" }] }, ["error anthropic-name issuer/"]],
    ["two names that are one name in the files", { workspaces: [workspace, { name: "a b" }, { name: "a.b" }] }, ["error anthropic-twice workspace/a.b"]],
    ["a rule with no issuer", { issuers: [] }, ["error anthropic-none rule/news-reader"]],
    ["a rule of an account that is not a member", { members: [] }, ["error anthropic-member rule/news-reader"]],
    ["a member with no account", { accounts: [], rules: [] }, ["error anthropic-none member/news_news-reader", "error anthropic-import member/news_news-reader"]],
    ["an empty subject", withRule({ subject: " " }), ["error anthropic-open rule/news-reader"]],
    ["a subject of each token", withRule({ subject: "*" }), ["error anthropic-open rule/news-reader"]],
    ["a star before the end of a subject", withRule({ subject: "program:*:main" }), ["error anthropic-open rule/news-reader"]],
    ["a prefix", withRule({ subject: "program:news:*" }), []],
    ["an issuer with no https", { issuers: [{ name: "cloud", url: "http://issuer.example.com" }] }, ["error anthropic-issuer issuer/cloud"]],
    ["an issuer with a user", { issuers: [{ name: "cloud", url: "https://a@issuer.example.com" }] }, ["error anthropic-issuer issuer/cloud"]],
    ["an issuer with a path", { issuers: [{ name: "cloud", url: "https://issuer.example.com/pool/1" }] }, []],
    ["an issuer that is not an address", { issuers: [{ name: "cloud", url: "issuer" }] }, ["error anthropic-issuer issuer/cloud"]],
    ["a token that lives too long", withRule({ tokenSeconds: 86_401 }), ["error anthropic-token rule/news-reader"]],
    ["a token of the longest life", withRule({ tokenSeconds: 86_400 }), []],
    ["an amount with a fraction", { workspaces: [{ ...workspace, limit: { amount: 5.5 } }] }, ["error anthropic-amount workspace/news"]],
    ["a workspace with a member and no limit", { workspaces: [{ ...workspace, limit: undefined }] }, ["warning anthropic-limit workspace/news"]],
    ["a workspace with no member and no limit", { workspaces: [workspace, { name: "empty" }] }, []],
    ["a membership that exists in a new workspace", { workspaces: [{ ...workspace, import: undefined }] }, ["error anthropic-import member/news_news-reader"]],
  ])("reads %s", (_name, change, expected) => {
    expect(codesOf(change)).toEqual(expected);
    // The records with an error give no resource. A warning does not stop them.
    expect(anthropicLayer({ ...SAMPLE_ANTHROPIC, ...change }).ok).toBe(!expected.some((item) => item.startsWith("error")));
  });

  it("gives only the codes of the list", () => {
    expect(new Set(ANTHROPIC_CODES).size).toBe(ANTHROPIC_CODES.length);
  });

  it("gives a layer that passes the gate for each set of records with no error", async () => {
    const name = fc.constantFrom("a", "b-1", "c d", "9e");
    const names = fc.uniqueArray(name, { minLength: 1, maxLength: 4 });
    await fc.assert(
      fc.property(names, names, fc.array(fc.tuple(name, name, fc.boolean()), { maxLength: 6 }), (workspaces, accounts, pairs) => {
        const access: AnthropicAccess = {
          ...SAMPLE_ANTHROPIC,
          workspaces: workspaces.map((item) => ({ name: item, limit: { amount: 100 }, import: `wrkspc_${partIndex(item)}` })),
          accounts: accounts.map((item) => ({ name: item, import: `svac_${partIndex(item)}` })),
          members: pairs.map(([workspace, account, exists]) => ({ workspace, account, role: "workspace_user", exists })),
          rules: pairs.map(([workspace, account], index) => ({ ...SAMPLE_ANTHROPIC.rules[0]!, name: `r${String(index)}`, workspace, account })),
        };
        const good = pairs.every(([workspace, account]) => workspaces.includes(workspace) && accounts.includes(account)) && new Set(pairs.map(([workspace, account]) => `${workspace}/${account}`)).size === pairs.length;
        const result = anthropicLayer(access);
        expect(result.ok).toBe(good);
        if (result.ok) expect(checkTofu(layerOf(access), SAMPLE_STACK, { budgets })).toEqual([]);
      }),
      { seed: 310, numRuns: 200 },
    );
  });
});

function partIndex(name: string): string {
  return name.replace(/\W/g, "");
}
