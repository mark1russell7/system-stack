import { joinRecords, type LayerParse, type LayerPiece } from "@mark1russell7/system-stack";
import { SETUP_SCHEMA, type SetupLayer } from "./layer.ts";

// The join of the setup layers of the fragments of a stack, for example one file of profiles for each owner.

/**
 * This function joins the setup layers of the fragments of a stack into one layer.
 *
 * - The variables, the profiles, the install records, the system records, the templates and the instances are in the order of the fragments.
 * - A name of a variable, a profile, a template or an instance in two or more fragments is a fault. This is also true for equal records.
 * - An install host or a system host in two or more fragments is a fault too.
 *
 * A profile of one fragment can read a variable of a different fragment, and an instance can name a template of a different fragment. The joined layer has the field `variables` when a fragment has it.
 * The function is pure, and it changes no layer. The gate `checkSetup` examines the joined layer afterward.
 *
 * @param pieces - The layers, with the name of the fragment of each one, in the order of the fragments.
 * @returns The joined layer, or the faults of the join.
 */
export function joinSetup(pieces: readonly LayerPiece<SetupLayer>[]): LayerParse<SetupLayer> {
  const variables = joinRecords(
    pieces,
    (layer) => layer.variables,
    (variable) => variable.name,
    "variable",
  );
  const profiles = joinRecords(
    pieces,
    (layer) => layer.profiles,
    (profile) => profile.name,
    "profile",
  );
  const installs = joinRecords(
    pieces,
    (layer) => layer.installs,
    (install) => install.host,
    "install",
  );
  const systems = joinRecords(
    pieces,
    (layer) => layer.systems,
    (record) => record.host,
    "system",
  );
  const templates = joinRecords(
    pieces,
    (layer) => layer.templates,
    (template) => template.name,
    "template",
  );
  const instances = joinRecords(
    pieces,
    (layer) => layer.instances,
    (instance) => instance.name,
    "instance",
  );
  const errors = [...variables.errors, ...profiles.errors, ...installs.errors, ...systems.errors, ...templates.errors, ...instances.errors];
  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    layer: {
      schema: SETUP_SCHEMA,
      ...(pieces.some((piece) => piece.layer.variables !== undefined) ? { variables: variables.items } : {}),
      profiles: profiles.items,
      ...(pieces.some((piece) => piece.layer.installs !== undefined) ? { installs: installs.items } : {}),
      ...(pieces.some((piece) => piece.layer.systems !== undefined) ? { systems: systems.items } : {}),
      ...(pieces.some((piece) => piece.layer.templates !== undefined) ? { templates: templates.items } : {}),
      ...(pieces.some((piece) => piece.layer.instances !== undefined) ? { instances: instances.items } : {}),
    },
  };
}
