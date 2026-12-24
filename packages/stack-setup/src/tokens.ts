import { findSecretShapes, findSecretShapesInValue, redactSecretShapes, SECRET_SHAPES } from "@mark1russell7/text/redact";
import { installAddress } from "./install.ts";
import { stepAddress, type SetupLayer } from "./layer.ts";

// The search for a secret in the records. The script and the configuration file of WinGet are plain text, so a secret of a record is in the open.
// The shapes of the tokens are in @mark1russell7/text. The root entry does not export this module.

/** A record that holds a token. It does not hold the token itself. */
export interface TokenRecord {
  /** The address of the record. A token in the address has a mark in its place. */
  readonly at: string;
  /** The words for each token of the record, for example `an access token of npm`. */
  readonly labels: readonly string[];
}

const LABELS: ReadonlyMap<string, string> = new Map(SECRET_SHAPES.map((shape) => [shape.id, shape.label]));

/** This function adds each key and each text of a value to a list. */
function addTexts(value: unknown, texts: string[]): void {
  if (typeof value === "string") texts.push(value);
  else if (Array.isArray(value)) for (const item of value) addTexts(item, texts);
  else if (typeof value === "object" && value !== null) {
    for (const [key, item] of Object.entries(value)) {
      texts.push(key);
      addTexts(item, texts);
    }
  }
}

/** This function gives each record of a layer with its address. A step is a record of its own, so its profile and its template come with no step. */
function addressedRecords(layer: SetupLayer): (readonly [at: string, record: unknown])[] {
  return [
    ...(layer.variables ?? []).map((item) => [`var.${item.name}`, item] as const),
    ...(layer.templates ?? []).flatMap((item) => [
      [`template.${item.name}`, { ...item, steps: [] }] as const,
      ...item.steps.map((step) => [`template.${item.name}.${step.id}`, step] as const),
    ]),
    ...(layer.instances ?? []).map((item) => [`instance.${item.name}`, item] as const),
    ...layer.profiles.flatMap((item) => [[item.name, { ...item, steps: [] }] as const, ...item.steps.map((step) => [stepAddress(item, step), step] as const)]),
    ...(layer.installs ?? []).map((item) => [installAddress(item), item] as const),
    ...(layer.systems ?? []).map((item) => [`system.${item.host}`, item] as const),
  ];
}

/** This function gives the words for each token of a value, one time each. */
const tokenLabels = (value: unknown): string[] => [...new Set(findSecretShapesInValue(value).map(({ shape }) => LABELS.get(shape) ?? shape))];

/** This function searches each record. A token outside each addressed record is a fault of the layer, so no token passes. */
function search(layer: SetupLayer): TokenRecord[] {
  const found = addressedRecords(layer).map(([at, record]): TokenRecord => ({ at: redactSecretShapes(at), labels: tokenLabels(record) }));
  const records = found.filter(({ labels }) => labels.length > 0);
  return records.length > 0 ? records : [{ at: "layer", labels: tokenLabels(layer) }].filter(({ labels }) => labels.length > 0);
}

/** The result of each layer object. An entry goes away with its layer. */
const RESULTS = new WeakMap<SetupLayer, readonly TokenRecord[]>();

/**
 * This function gives each record of a layer that holds a token of a known service, a Bearer credential or a private key.
 *
 * - The setup files of all the hosts start the gate, so one layer object has one search. A layer is read-only: make a new object for a change.
 * - The first search reads all the texts as one text, because each search makes its patterns again. Only a layer with a match gets a search of each record.
 */
export function tokenRecords(layer: SetupLayer): readonly TokenRecord[] {
  const known = RESULTS.get(layer);
  if (known !== undefined) return known;
  const texts: string[] = [];
  addTexts(layer, texts);
  const records = findSecretShapes(texts.join("\n")).length === 0 ? [] : search(layer);
  RESULTS.set(layer, records);
  return records;
}
