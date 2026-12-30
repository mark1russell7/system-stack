import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { definedFields, firstRecords } from "./records.ts";

const records = fc.array(fc.record({ id: fc.constantFrom("a", "b", "c", "__proto__"), days: fc.nat(9) }));
const idOf = (record: { readonly id: string }): string => record.id;

describe("firstRecords", () => {
  it("gives the first record of each key, in the sequence of the records", () => {
    const [first, other, second] = [{ id: "a", days: 1 }, { id: "b", days: 2 }, { id: "a", days: 3 }];
    expect(firstRecords([first, other, second], idOf)).toEqual([first, other]);
    expect(firstRecords([], idOf)).toEqual([]);
  });

  it("keeps a record only when no record before it has its key", async () => {
    await fc.assert(
      fc.property(records, (list) => {
        expect(firstRecords(list, idOf)).toEqual(list.filter((record, at) => list.findIndex((other) => other.id === record.id) === at));
      }),
    );
  });

  it("does not change its own result, and a list with one record of each key stays as it is", async () => {
    await fc.assert(
      fc.property(records, (list) => {
        const first = firstRecords(list, idOf);
        expect(firstRecords(first, idOf)).toEqual(first);
        expect(firstRecords([...list, ...list], idOf)).toEqual(first);
      }),
    );
  });
});

describe("definedFields", () => {
  it("removes only the fields that are undefined", () => {
    expect(Object.entries(definedFields({ a: undefined, b: null, c: 0, d: false, e: "", f: "x" }))).toEqual([["b", null], ["c", 0], ["d", false], ["e", ""], ["f", "x"]]);
  });

  it("keeps the value and the sequence of each other field, and does not change its input", async () => {
    await fc.assert(
      fc.property(fc.dictionary(fc.string(), fc.option(fc.jsonValue(), { nil: undefined })), (fields) => {
        const before = Object.entries(fields);
        const kept = definedFields(fields);
        expect(Object.entries(kept)).toEqual(before.filter((entry) => entry[1] !== undefined));
        expect(definedFields(kept)).toEqual(kept);
        expect(Object.entries(fields)).toEqual(before);
      }),
    );
  });
});
