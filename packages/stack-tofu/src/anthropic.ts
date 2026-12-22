/**
 * The access of programs to the Claude API as OpenTofu records, for the provider `anthropics/anthropic`.
 *
 * - A program proves its identity with a token of its own issuer (workload identity federation). Thus no record and no host holds an API key.
 * - The records name the workspaces, the service accounts, the issuers, the memberships and the rules. `anthropicLayer` gives their resources.
 * - Each workspace has a spend limit in the records. A workspace with an account and no limit gives a warning.
 * - A record with the id of an object that exists imports the object. Thus an object of a hand setup becomes a record, and nothing is made again.
 *
 * Each function is pure: no clock, no network and no file.
 *
 * @packageDocumentation
 */

import type { Fault } from "@mark1russell7/system-stack";
import { partName, type Provider, type Resource, type TofuObject, type TofuValue } from "./layer.ts";

/** The address of the provider in the registry. */
export const ANTHROPIC_SOURCE = "anthropics/anthropic";

/** The versions of the provider that the records are for. The provider is a beta, thus only a patch version can change. */
export const ANTHROPIC_VERSION = "~> 0.5.0";

/** The scopes that a rule can give to a token. */
export const ANTHROPIC_SCOPES: readonly ["workspace:developer", "workspace:inference"] = ["workspace:developer", "workspace:inference"];

/** A scope of a token. `workspace:inference` is the smaller one. */
export type AnthropicScope = (typeof ANTHROPIC_SCOPES)[number];

/** The roles of a service account in a workspace. */
export const ANTHROPIC_ROLES: readonly ["workspace_admin", "workspace_developer", "workspace_restricted_developer", "workspace_user"] = [
  "workspace_admin",
  "workspace_developer",
  "workspace_restricted_developer",
  "workspace_user",
];

/** A role of a service account in a workspace. */
export type AnthropicRole = (typeof ANTHROPIC_ROLES)[number];

/** The least and the most seconds of the life of a token. */
export const ANTHROPIC_TOKEN_SECONDS: { readonly least: number; readonly most: number } = { least: 60, most: 86_400 };

/** The spend limit of a workspace. */
export interface AnthropicSpendLimit {
  /** The most spend of a period, in the smallest unit of the currency of the account. For dollars, 500 is $5.00. */
  readonly amount: number;
  /** The period. The default is `monthly`. */
  readonly period?: "daily" | "weekly" | "monthly" | undefined;
  /** The id of a limit that exists. */
  readonly import?: string | undefined;
}

/** A workspace: the keys, the use and the spend of one purpose. */
export interface AnthropicWorkspace {
  readonly name: string;
  readonly limit?: AnthropicSpendLimit | undefined;
  /** The id of a workspace that exists. */
  readonly import?: string | undefined;
}

/** A service account: the identity of a program. */
export interface AnthropicAccount {
  readonly name: string;
  readonly description?: string | undefined;
  /** The id of a service account that exists. */
  readonly import?: string | undefined;
}

/** An issuer of identity tokens. */
export interface AnthropicIssuer {
  readonly name: string;
  /** The address of the issuer. It is the same text as the claim `iss` of a token. */
  readonly url: string;
  /** The id of an issuer that exists. */
  readonly import?: string | undefined;
}

/** A membership: the role of a service account in a workspace. */
export interface AnthropicMember {
  /** The name of the workspace. */
  readonly workspace: string;
  /** The name of the service account. */
  readonly account: string;
  readonly role: AnthropicRole;
  /** `true`: the membership exists. Its import id comes from the ids of the workspace and the account. */
  readonly exists?: boolean | undefined;
}

/** A federation rule: the tokens of an issuer that become a token of a service account. */
export interface AnthropicRule {
  readonly name: string;
  /** The name of the issuer. */
  readonly issuer: string;
  /** The subject of the token. It is an exact text, or a prefix that ends in `*`. */
  readonly subject: string;
  readonly audience?: string | undefined;
  /** The claims that the token must have, with their values. */
  readonly claims?: Readonly<Record<string, string>> | undefined;
  /** The name of the service account. */
  readonly account: string;
  /** The name of the workspace. */
  readonly workspace: string;
  readonly scope: AnthropicScope;
  /** The life of the token in seconds. The provider has the default 3600. */
  readonly tokenSeconds?: number | undefined;
  /** The id of a rule that exists. */
  readonly import?: string | undefined;
}

/** The records of the access to the Claude API of one organization. */
export interface AnthropicAccess {
  /** The `id` of the part of the stack that is the account of the organization. */
  readonly part: string;
  /** The id of the organization, or a variable for it. It is not a secret. The key of the administrator comes from the environment. */
  readonly organization: string | { readonly $var: string };
  readonly workspaces: readonly AnthropicWorkspace[];
  readonly accounts: readonly AnthropicAccount[];
  readonly issuers: readonly AnthropicIssuer[];
  readonly members: readonly AnthropicMember[];
  readonly rules: readonly AnthropicRule[];
}

/** These are the codes of the faults of the access records. */
export const ANTHROPIC_CODES: readonly [
  "anthropic-name",
  "anthropic-twice",
  "anthropic-none",
  "anthropic-member",
  "anthropic-open",
  "anthropic-issuer",
  "anthropic-token",
  "anthropic-amount",
  "anthropic-limit",
  "anthropic-import",
] = [
  "anthropic-name",
  "anthropic-twice",
  "anthropic-none",
  "anthropic-member",
  "anthropic-open",
  "anthropic-issuer",
  "anthropic-token",
  "anthropic-amount",
  "anthropic-limit",
  "anthropic-import",
];

/** A code of a fault of the access records. */
export type AnthropicCode = (typeof ANTHROPIC_CODES)[number];

/** A fault of the access records. Its field `at` is the kind and the name of the record, for example `rule/news`. */
export interface AnthropicFault extends Fault {
  readonly code: AnthropicCode;
}

/** The provider configuration and the resources of the access records. A layer takes the two. */
export interface AnthropicPieces {
  readonly provider: Provider;
  readonly resources: readonly Resource[];
}

/** The result of `anthropicLayer`: the pieces and the warnings, or the faults with one error or more. */
export type AnthropicResult = { readonly ok: true; readonly pieces: AnthropicPieces; readonly faults: readonly AnthropicFault[] } | { readonly ok: false; readonly faults: readonly AnthropicFault[] };

const memberName = (member: AnthropicMember): string => `${member.workspace}_${member.account}`;

// An https address: a host with no user, and a path with no query and no hash.
const ISSUER_FORM = /^https:\/\/[^\s/?#@]+(?:\/[^\s?#]*)?$/;

/**
 * This function gives each fault of the access records. A list with no error tells that the records are safe to use.
 *
 * As errors:
 * - `anthropic-name`: a record has an empty name.
 * - `anthropic-twice`: two records of one kind have one name in the files.
 * - `anthropic-none`: a membership or a rule names a workspace, an account or an issuer that has no record.
 * - `anthropic-member`: a rule gives a workspace to an account that is not a member of it.
 * - `anthropic-open`: a subject is empty, is only `*`, or has a `*` before its end. Such a rule takes the tokens of others.
 * - `anthropic-issuer`: the address of an issuer is not an `https` address with no user, query or hash.
 * - `anthropic-token`: the life of a token is not an integer in `ANTHROPIC_TOKEN_SECONDS`.
 * - `anthropic-amount`: the amount of a spend limit is not an integer of 0 or more.
 * - `anthropic-import`: a membership exists, and the workspace or the account has no import id.
 *
 * As a warning:
 * - `anthropic-limit`: a workspace has a member and no spend limit.
 */
export function anthropicFaults(access: AnthropicAccess): AnthropicFault[] {
  const faults: AnthropicFault[] = [];
  const add = (code: AnthropicCode, at: string, message: string, level: Fault["level"] = "error"): void => {
    faults.push({ level, code, at, message });
  };
  const kinds: readonly (readonly [string, readonly string[]])[] = [
    ["workspace", access.workspaces.map((item) => item.name)],
    ["account", access.accounts.map((item) => item.name)],
    ["issuer", access.issuers.map((item) => item.name)],
    ["member", access.members.map(memberName)],
    ["rule", access.rules.map((item) => item.name)],
  ];
  for (const [kind, names] of kinds) {
    const seen = new Set<string>();
    for (const name of names) {
      const at = `${kind}/${name}`;
      if (name === "") add("anthropic-name", at, `A record of the kind "${kind}" has an empty name.`);
      else if (seen.has(partName(name))) add("anthropic-twice", at, `Two records of the kind "${kind}" have the name "${partName(name)}" in the files.`);
      seen.add(partName(name));
    }
  }
  const workspaces = new Map(access.workspaces.map((item) => [item.name, item]));
  const accounts = new Map(access.accounts.map((item) => [item.name, item]));
  const issuers = new Set(access.issuers.map((item) => item.name));
  const pairs = new Set(access.members.map((member) => JSON.stringify([member.workspace, member.account])));
  const known = (at: string, kind: string, name: string, has: boolean): void => {
    if (!has) add("anthropic-none", at, `The record names the ${kind} "${name}", and the records have no such ${kind}.`);
  };

  for (const { name, limit } of access.workspaces) {
    const at = `workspace/${name}`;
    if (limit !== undefined && !(Number.isSafeInteger(limit.amount) && limit.amount >= 0)) add("anthropic-amount", at, `The spend limit ${String(limit.amount)} is not an integer of 0 or more.`);
    if (limit === undefined && access.members.some((member) => member.workspace === name)) add("anthropic-limit", at, `The workspace "${name}" has a member and no spend limit.`, "warning");
  }
  for (const { name, url } of access.issuers) {
    if (!ISSUER_FORM.test(url)) add("anthropic-issuer", `issuer/${name}`, `The address of the issuer "${name}" is not an https address with no user, query or hash.`);
  }
  for (const member of access.members) {
    const at = `member/${memberName(member)}`;
    known(at, "workspace", member.workspace, workspaces.has(member.workspace));
    known(at, "account", member.account, accounts.has(member.account));
    if (member.exists === true && (workspaces.get(member.workspace)?.import === undefined || accounts.get(member.account)?.import === undefined)) {
      add("anthropic-import", at, "The membership exists, and its import needs the import ids of its workspace and its account.");
    }
  }
  for (const rule of access.rules) {
    const at = `rule/${rule.name}`;
    known(at, "issuer", rule.issuer, issuers.has(rule.issuer));
    known(at, "workspace", rule.workspace, workspaces.has(rule.workspace));
    known(at, "account", rule.account, accounts.has(rule.account));
    if (workspaces.has(rule.workspace) && accounts.has(rule.account) && !pairs.has(JSON.stringify([rule.workspace, rule.account]))) {
      add("anthropic-member", at, `The rule gives the workspace "${rule.workspace}" to the account "${rule.account}", and the account is not a member of it.`);
    }
    if (rule.subject.trim() === "" || /^\*|\*(?=.)/.test(rule.subject)) add("anthropic-open", at, `The subject "${rule.subject}" is empty or starts with "*", or it has a "*" before its end. The rule can take the tokens of other programs.`);
    const seconds = rule.tokenSeconds;
    if (seconds !== undefined && !(Number.isInteger(seconds) && seconds >= ANTHROPIC_TOKEN_SECONDS.least && seconds <= ANTHROPIC_TOKEN_SECONDS.most)) {
      add("anthropic-token", at, `The life ${String(seconds)} of the token is not an integer from ${String(ANTHROPIC_TOKEN_SECONDS.least)} to ${String(ANTHROPIC_TOKEN_SECONDS.most)}.`);
    }
  }
  return faults;
}

/** This function gives an object with no argument that is `undefined`. */
const given = (values: Readonly<Record<string, TofuValue | undefined>>): TofuObject => Object.fromEntries(Object.entries(values).filter((entry): entry is [string, TofuValue] => entry[1] !== undefined));

const idOf = (type: string, name: string): TofuObject => ({ $ref: `${type}.${partName(name)}.id` });

/**
 * This function gives the provider configuration and the resources of the access records, or the faults of the records.
 *
 * - The provider configuration has the id of the organization and no key. The provider reads the key of the administrator from the environment.
 * - Each reference between two resources is a `$ref`. Thus OpenTofu makes them in the correct order.
 * - The workspaces, the accounts, the issuers, the rules and the spend limits have `keep`, so no plan destroys them. A membership has no data, thus a plan can destroy it.
 * - An import id of a membership is the id of the workspace, `/` and the id of the account.
 * - The planned cost of each resource is 0. The spend of a workspace grows with its use, and its limit holds it.
 *
 * Examine the first plan with `checkPlan` and `noChange`. A plan with no change tells that the records and the objects agree.
 */
export function anthropicLayer(access: AnthropicAccess): AnthropicResult {
  const faults = anthropicFaults(access);
  if (faults.some((fault) => fault.level === "error")) return { ok: false, faults };
  const resource = (type: string, name: string, values: TofuObject, id: string | undefined, keep = true): Resource => ({
    part: access.part,
    type,
    name: partName(name),
    values,
    cost: 0,
    ...(keep ? { keep } : {}),
    ...(id === undefined ? {} : { import: id }),
  });
  const importOf = (records: readonly { readonly name: string; readonly import?: string | undefined }[], name: string): string => records.find((item) => item.name === name)?.import ?? "";

  const resources: Resource[] = [
    ...access.workspaces.map((item) => resource("anthropic_workspace", item.name, { name: item.name }, item.import)),
    ...access.workspaces.flatMap((item) =>
      item.limit === undefined
        ? []
        : [
            resource(
              "anthropic_beta_spend_limit",
              item.name,
              { amount: String(item.limit.amount), period: item.limit.period ?? "monthly", scope: { workspace: { workspace_id: idOf("anthropic_workspace", item.name) } } },
              item.limit.import,
            ),
          ],
    ),
    ...access.accounts.map((item) => resource("anthropic_service_account", item.name, given({ name: item.name, description: item.description }), item.import)),
    ...access.issuers.map((item) => resource("anthropic_federation_issuer", item.name, { name: item.name, issuer_url: item.url }, item.import)),
    ...access.members.map((item) =>
      resource(
        "anthropic_workspace_service_account",
        memberName(item),
        { workspace_id: idOf("anthropic_workspace", item.workspace), service_account_id: idOf("anthropic_service_account", item.account), workspace_role: item.role },
        item.exists === true ? `${importOf(access.workspaces, item.workspace)}/${importOf(access.accounts, item.account)}` : undefined,
        false,
      ),
    ),
    ...access.rules.map((item) =>
      resource(
        "anthropic_federation_rule",
        item.name,
        given({
          name: item.name,
          issuer_id: idOf("anthropic_federation_issuer", item.issuer),
          workspace_id: idOf("anthropic_workspace", item.workspace),
          oauth_scope: item.scope,
          match: given({ subject_prefix: item.subject, audience: item.audience, claims: item.claims }),
          target: { service_account: { service_account_id: idOf("anthropic_service_account", item.account) } },
          token_lifetime_seconds: item.tokenSeconds,
        }),
        item.import,
      ),
    ),
  ];
  return { ok: true, pieces: { provider: { name: "anthropic", source: ANTHROPIC_SOURCE, version: ANTHROPIC_VERSION, part: access.part, values: { organization_id: access.organization } }, resources }, faults };
}

/**
 * Sample access records for `SAMPLE_STACK` of the core. Each name, address and id is an example.
 * The news program of the cloud server gets a token for one workspace, with a limit of $5.00 for a month. Its workspace and its account exist.
 */
export const SAMPLE_ANTHROPIC: AnthropicAccess = {
  part: "cloud-account",
  organization: { $var: "anthropic_organization" },
  workspaces: [{ name: "news", limit: { amount: 500 }, import: "wrkspc_example" }],
  accounts: [{ name: "news-reader", description: "The reader of news pages", import: "svac_example" }],
  issuers: [{ name: "cloud", url: "https://issuer.example.com" }],
  members: [{ workspace: "news", account: "news-reader", role: "workspace_user", exists: true }],
  rules: [{ name: "news-reader", issuer: "cloud", subject: "program:news", audience: "https://api.example.com", account: "news-reader", workspace: "news", scope: "workspace:inference", tokenSeconds: 600 }],
};
