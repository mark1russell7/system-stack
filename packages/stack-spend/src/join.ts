import { joinRecords, joinSetting, type LayerParse, type LayerPiece } from "@mark1russell7/system-stack";
import { SPEND_SCHEMA, type SpendLayer } from "./layer.ts";

// The join of the spend layers of the fragments of a stack, for example one file of cost records for each owner.

/**
 * This function joins the spend layers of the fragments of a stack into one layer.
 *
 * - The cost records are in the order of the fragments. The record of a part is in one fragment.
 * - A part with a record in two or more fragments is a fault, also when the records are equal.
 * - The layer has one currency and one largest age of a proof. A fragment with a different value is a fault.
 * - The count of days of warning before the end of a plan is one value too. A fragment with no value takes the value of the others.
 * - The kinds are the kinds of each fragment, one time each, in the order of the fragments.
 * - The kinds of the keys and of the providers are joined in the same way. With no fragment that has keys, the layer has no keys.
 *
 * The kinds of the joined layer hold for each part of the joined stack. Thus a kind of one fragment needs a cost
 * record also for the parts of that kind in the other fragments. The function is pure, and it changes no layer.
 * The gate `checkSpend` examines the joined layer afterward.
 *
 * @param pieces - The layers, with the name of the fragment of each one, in the order of the fragments.
 * @returns The joined layer, or the faults of the join. An empty list of layers is a fault.
 */
export function joinSpend(pieces: readonly LayerPiece<SpendLayer>[]): LayerParse<SpendLayer> {
  const currency = joinSetting(pieces, (layer) => layer.currency, "currency");
  const proofDays = joinSetting(pieces, (layer) => layer.proofDays, "largest age of a proof in days");
  const endDays = joinSetting(pieces, (layer) => layer.endDays, "count of days of warning before the end of a plan");
  const services = joinRecords(
    pieces,
    (layer) => layer.services,
    (service) => service.part,
    "cost record of the part",
  );
  if (currency.value === undefined || proofDays.value === undefined) return { ok: false, errors: ["The join of spend layers got no layer."] };
  const errors = [...currency.errors, ...proofDays.errors, ...endDays.errors, ...services.errors];
  if (errors.length > 0) return { ok: false, errors };
  const kinds = [...new Set(pieces.flatMap((piece) => piece.layer.kinds))];
  const withKeys = pieces.flatMap((piece) => (piece.layer.keys === undefined ? [] : [piece.layer.keys]));
  const keys =
    withKeys.length === 0
      ? undefined
      : { kinds: [...new Set(withKeys.flatMap((item) => item.kinds))], providers: [...new Set(withKeys.flatMap((item) => item.providers))] };
  return {
    ok: true,
    layer: {
      schema: SPEND_SCHEMA,
      currency: currency.value,
      kinds,
      ...(keys === undefined ? {} : { keys }),
      proofDays: proofDays.value,
      ...(endDays.value === undefined ? {} : { endDays: endDays.value }),
      services: services.items,
    },
  };
}
