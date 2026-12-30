import { distinct } from "@mark1russell7/collections";

// Small functions for the records of a layer. Each add-on uses them, so one repair gets to each layer.

/**
 * This function gives the first record of each key, in the sequence of the records.
 * A layer can have two records with one `id` by a mistake. The check of the layer reports it, and each query uses the first record.
 */
export function firstRecords<Item>(records: readonly Item[], key: (record: Item) => string): readonly Item[] {
  return [...distinct(records, key)];
}

/** The fields of a record without the value `undefined`. A record with free names keeps its names, and each field of a fixed record is optional. */
export type DefinedFields<Fields> = string extends keyof Fields
  ? { [Name in keyof Fields]: Exclude<Fields[Name], undefined> }
  : { [Name in keyof Fields]?: Exclude<Fields[Name], undefined> };

/** This function gives a record without the fields that are `undefined`. A field with `null`, `0`, `false` or an empty text stays. */
export function definedFields<Fields extends Readonly<Record<string, unknown>>>(fields: Fields): DefinedFields<Fields> {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as DefinedFields<Fields>;
}
