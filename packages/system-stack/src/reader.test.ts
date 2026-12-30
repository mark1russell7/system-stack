import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { formErrors, parseKnown, parseReach, parseStack, recordReader } from "./schema.ts";

// The laws of the reader of a record. Each add-on makes the reader of its layer with `recordReader`, so a law holds for each layer.

const itemSchema = z.strictObject({ id: z.string().min(1), days: z.number(), tags: z.array(z.string()).readonly().optional() });
const layerSchema = z.strictObject({ schema: z.literal("sample/1"), items: z.array(itemSchema).readonly() });
const read = recordReader("sample/1", "layer", layerSchema);

const item = fc.record({ id: fc.string({ minLength: 1 }), days: fc.integer(), tags: fc.array(fc.string()) }, { requiredKeys: ["id", "days"] });
const layer = fc.record({ schema: fc.constant("sample/1" as const), items: fc.array(item) });
const json = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

describe("recordReader", () => {
  it("gives a layer again after a write to JSON and a read", async () => {
    await fc.assert(
      fc.property(layer, (value) => {
        expect(read(json(value))).toEqual({ ok: true, layer: json(value) });
      }),
    );
  });

  it("gives a wrong field as one fault with the name of the record and the place of the field", async () => {
    const wrong = fc.constantFrom<readonly [string, unknown]>(["id", ""], ["id", 3], ["days", "3"], ["days", null], ["tags", "x"]);
    await fc.assert(
      fc.property(layer, fc.nat(), item, wrong, (value, place, base, [field, bad]) => {
        const at = place % (value.items.length + 1);
        const items: unknown[] = [...value.items];
        items.splice(at, 0, { ...base, [field]: bad });
        const result = read(json({ ...value, items }));
        expect(result).toEqual({ ok: false, errors: [expect.stringMatching(new RegExp(`^The record "sample/1" has a fault at "items\\.${String(at)}\\.${field}": .`))] });
      }),
    );
  });

  it("gives each fault that the schema finds, and no more", async () => {
    await fc.assert(
      fc.property(fc.oneof(fc.jsonValue(), fc.record({ schema: fc.constant("sample/1"), items: fc.jsonValue() })), (value) => {
        const own = layerSchema.safeParse(value);
        expect(read(value)).toEqual(own.success ? { ok: true, layer: own.data } : { ok: false, errors: formErrors("sample/1", own.error.issues) });
      }),
    );
  });

  it("gives the value in the field that its caller names, after the field ok", () => {
    const reads = recordReader("sample reads", "reads", z.array(z.number()).readonly())([1, 2]);
    expect(reads).toEqual({ ok: true, reads: [1, 2] });
    expect(Object.keys(reads)).toEqual(["ok", "reads"]);
    // The types keep the name of the field: this line does not compile when the reader loses it.
    if (reads.ok) expect(reads.reads.length).toBe(2);
  });

  it("does not throw for a value that is no JSON", () => {
    for (const value of [undefined, () => 1, Symbol("a"), 1n, Number.NaN]) expect(read(value)).toMatchObject({ ok: false });
  });
});

describe("the reads of the core", () => {
  it("keep a layer that no add-on knows as it is", async () => {
    await fc.assert(
      fc.property(fc.dictionary(fc.stringMatching(/^[a-z]{1,8}\/[1-9]$/), fc.jsonValue()), (layers) => {
        const stack = json({ schema: "stack/1", parts: [], layers });
        expect(parseStack(stack)).toEqual({ ok: true, stack });
      }),
    );
  });

  it("give each value in its own field, and name their record in a fault", () => {
    expect(parseKnown({ schema: "known/1", known: [] })).toEqual({ ok: true, list: { schema: "known/1", known: [] } });
    expect(parseReach({ schema: "reach/1", rules: [] })).toEqual({ ok: true, rules: { schema: "reach/1", rules: [] } });
    expect(parseKnown({ schema: "known/1" })).toMatchObject({ errors: [expect.stringContaining('The record "known/1" has a fault at "known": ')] });
    expect(parseReach({ schema: "reach/1" })).toMatchObject({ errors: [expect.stringContaining('The record "reach/1" has a fault at "rules": ')] });
  });
});
