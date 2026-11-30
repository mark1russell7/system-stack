import type { Fault } from "@mark1russell7/system-stack";

// The codes and the record of a fault of an OpenTofu layer. This module is a leaf: check.ts and groups.ts import it, so they do not import each other.

/** These are the codes of the faults of an OpenTofu layer. */
export const TOFU_CODES: readonly [
  "version",
  "backend",
  "variable-form",
  "variable-duplicate",
  "provider-form",
  "provider-duplicate",
  "provider-source",
  "provider-part",
  "provider-value",
  "resource-form",
  "resource-duplicate",
  "resource-part",
  "provider-none",
  "ignore-form",
  "value-name",
  "value-meta",
  "value-form",
  "value-number",
  "ref-none",
  "var-none",
  "cycle",
  "cost-amount",
  "cost-none",
  "cost-builtin",
  "budget-duplicate",
  "budget-amount",
  "budget-none",
  "limit-none",
  "cost-over",
  "provider-need",
  "variable-unused",
  "group-form",
  "group-duplicate",
  "group-shadow",
  "group-none",
  "param-none",
  "param-missing",
  "param-unknown",
  "copy-provider",
  "group-unused",
  "param-unused",
] = [
  "version",
  "backend",
  "variable-form",
  "variable-duplicate",
  "provider-form",
  "provider-duplicate",
  "provider-source",
  "provider-part",
  "provider-value",
  "resource-form",
  "resource-duplicate",
  "resource-part",
  "provider-none",
  "ignore-form",
  "value-name",
  "value-meta",
  "value-form",
  "value-number",
  "ref-none",
  "var-none",
  "cycle",
  "cost-amount",
  "cost-none",
  "cost-builtin",
  "budget-duplicate",
  "budget-amount",
  "budget-none",
  "limit-none",
  "cost-over",
  "provider-need",
  "variable-unused",
  "group-form",
  "group-duplicate",
  "group-shadow",
  "group-none",
  "param-none",
  "param-missing",
  "param-unknown",
  "copy-provider",
  "group-unused",
  "param-unused",
];

/** A code of a fault of an OpenTofu layer. */
export type TofuCode = (typeof TOFU_CODES)[number];

/**
 * A fault of an OpenTofu layer. Its field `at` is the place of the fault in the files.
 *
 * - For a resource, `at` is its address.
 * - For a provider configuration, `at` is `provider.` and its address.
 * - For a variable, `at` is `var.` and its name.
 * - For the settings, `at` is `terraform`.
 *
 * For a fault of a budget or of an account, `at` is the `id` of the part.
 */
export interface TofuFault extends Fault {
  readonly code: TofuCode;
  /** The `id` of the part of the stack of the record with the fault. */
  readonly part?: string | undefined;
}
