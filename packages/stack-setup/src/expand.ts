import type { Instance, ParameterRead, ParameterText, Profile, SetupLayer, Step, Template } from "./layer.ts";

// The templates of a layer and their instances. An instance gives a value to each parameter, and the result is a plain profile.
// Thus the order, the gate and the writers know only profiles, and a profile of an instance gets each check of the gate.

/** This function tells if a value is a read of a parameter: an object with a text field `$param`. */
export function isParameterRead(value: unknown): value is ParameterRead {
  return typeof value === "object" && value !== null && typeof (value as { readonly $param?: unknown }).$param === "string";
}

/** This function tells if a value is a text with parts: an object with a list field `$text`. */
export function isParameterText(value: unknown): value is ParameterText {
  return typeof value === "object" && value !== null && Array.isArray((value as { readonly $text?: unknown }).$text);
}

/** This function gives the names of the parameters that a value of a template reads, in order, with no repeat. */
export function parametersOf(value: unknown): string[] {
  if (isParameterRead(value)) return [value.$param];
  if (typeof value !== "object" || value === null) return [];
  return [...new Set(Object.values(value).flatMap(parametersOf))];
}

/** This function gives the value of a parameter of an instance, or `undefined` when the instance has no value for it. */
export function valueOf(instance: Instance, name: string): string | undefined {
  return Object.hasOwn(instance.values, name) ? instance.values[name] : undefined;
}

/** This function gives a copy of a value of a template with the values of the instance in place of the reads. */
function filled(value: unknown, read: (name: string) => string): unknown {
  if (isParameterRead(value)) return read(value.$param);
  if (isParameterText(value)) return value.$text.map((part) => filled(part, read)).join("");
  if (Array.isArray(value)) return value.map((item) => filled(item, read));
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, filled(item, read)]));
}

/** This function gives the name of the profile of an instance. It joins the three parts: the template, `-` and the instance. */
export function instanceProfileName(template: Template, instance: Instance): string {
  return `${template.name}-${instance.name}`;
}

/** This function gives the profile of a template and an instance, or `undefined` when a parameter that a step reads has no value. */
function profileOf(template: Template, instance: Instance): Profile | undefined {
  if (parametersOf(template.steps).some((name) => valueOf(instance, name) === undefined)) return undefined;
  // The type `TemplateStep` is `Step` with reads in the place of some strings, so a step with no read is a `Step`.
  const steps = filled(template.steps, (name) => valueOf(instance, name) ?? "") as readonly Step[];
  return { name: instanceProfileName(template, instance), part: instance.part ?? template.part, hosts: instance.hosts, steps };
}

/**
 * This function gives a layer with no template and no instance. After the profiles of the layer come the profiles of each instance, in the
 * order of the instances and of their templates.
 *
 * - A layer with no template and no instance comes back with no change.
 * - An instance gives no profile for a template that the layer does not have, or for a template with a parameter that has no value.
 *   `checkSetup` gives a fault for each of the two.
 *
 * Each function of this package that reads a layer expands it first. Use this function only to see the profiles.
 */
export function expandSetup(layer: SetupLayer): SetupLayer {
  if (layer.templates === undefined && layer.instances === undefined) return layer;
  const { templates = [], instances = [], ...plain } = layer;
  const profiles = instances.flatMap((instance) =>
    instance.templates.flatMap((name) => {
      const template = templates.find((item) => item.name === name);
      const profile = template === undefined ? undefined : profileOf(template, instance);
      return profile === undefined ? [] : [profile];
    }),
  );
  return { ...plain, profiles: [...layer.profiles, ...profiles] };
}
