import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { NETWORK_LAYERS, SYSTEM_LAYERS } from "./catalog.ts";
import { SAMPLE_STACK } from "./sample.ts";
import { layerParts, neededParts, STACK_SCHEMA, type Stack } from "./stack.ts";

const layer = (id: string) => {
  const found = NETWORK_LAYERS.find((each) => each.id === id);
  if (found === undefined) throw new RangeError(`No layer ${id}`);
  return found;
};

const shop: Stack = {
  schema: STACK_SCHEMA,
  parts: [
    { id: "power", kind: "power" },
    { id: "router", kind: "network", needs: ["power"] },
    { id: "carrier", kind: "provider" },
    { id: "line", kind: "network", needs: ["carrier"] },
    { id: "resolver", kind: "resolver", needs: ["router"] },
    { id: "zone", kind: "dns-zone" },
    { id: "issuer", kind: "ca" },
    { id: "api", kind: "endpoint", needs: ["zone", "issuer"] },
    { id: "other", kind: "network" },
    { id: "shop", kind: "service", needs: ["resolver", "api", { any: ["router", "line"] }] },
  ],
};

describe("the layers of a network", () => {
  it("has the layers of a network diagnosis, from the link to the request", () => {
    expect(NETWORK_LAYERS.map((each) => each.id)).toEqual(["link", "wifi", "ip", "route", "path", "dns", "tcp", "tls", "http"]);
  });

  it("uses only the kinds of the layers of a computer system", () => {
    const kinds = new Set(SYSTEM_LAYERS.flatMap((each) => each.kinds));
    for (const each of NETWORK_LAYERS) {
      expect(each.kinds.length, each.id).toBeGreaterThan(0);
      expect(each.kinds.filter((kind) => !kinds.has(kind)), each.id).toEqual([]);
    }
  });
});

describe("layerParts", () => {
  const ids = (part: string, name: string): string[] => layerParts(shop, part, layer(name)).map((each) => each.id);

  it("gives the parts that a fault of a layer can be in", () => {
    expect(ids("shop", "dns")).toEqual(["resolver", "zone"]);
    expect(ids("shop", "tls")).toEqual(["router", "line", "issuer", "api"]);
    expect(ids("shop", "path")).toEqual(["router", "carrier", "line"]);
  });

  it("does not give a part that the service does not need", () => {
    expect(ids("shop", "path")).not.toContain("other");
    expect(ids("api", "path")).toEqual([]);
  });

  it("gives the part itself when its kind is in the layer", () => {
    expect(ids("api", "http")).toEqual(["api"]);
  });

  it("gives an empty list for a part that the stack does not have", () => {
    expect(ids("nothing", "dns")).toEqual([]);
  });

  it("gives only the part and the parts that it needs, for each part of the sample", async () => {
    await fc.assert(
      fc.property(fc.constantFrom(...SAMPLE_STACK.parts), fc.constantFrom(...NETWORK_LAYERS), (part, each) => {
        const reached = new Set([part.id, ...neededParts(SAMPLE_STACK, part.id)]);
        const expected = SAMPLE_STACK.parts.filter((item) => reached.has(item.id) && each.kinds.includes(item.kind));
        expect(layerParts(SAMPLE_STACK, part.id, each)).toEqual(expected);
      }),
    );
  });
});
