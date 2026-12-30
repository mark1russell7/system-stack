import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The gate of the shared functions of the core. A second copy of one of them in the source of a package is a fault.
// The gate compares the shape of the code, not its names, because a copy usually gets a different name.
// The gate reads only the source folders. A test can start a schema directly, and `test/` can hold a frozen copy of old rules.

const PACKAGES = join(import.meta.dirname, "../..");

/** A shared function: its name, its file, and the shape of a copy in a source text with one space between the words. */
interface Shared {
  readonly name: string;
  readonly home: string;
  readonly shape: RegExp;
}

const SHARED: readonly Shared[] = [
  {
    name: "recordReader",
    home: "system-stack/src/schema.ts",
    // The read of a schema whose result becomes a record with the field `ok`. A different use of `safeParse` is no copy.
    shape: /(\w+) = (?:await )?\w+\.safeParse(?:Async)?\([^;]*?\); (?:if \(!?\1\.success\) (?:\{ )?return \{ ok: |return !?\1\.success \? \{ ok: )/g,
  },
  {
    name: "firstRecords",
    home: "system-stack/src/records.ts",
    // A filter with a set of the known keys, or a map whose values are the result. A map that a caller reads by its key is a different function.
    shape: /if \((\w+)\.has\(([^;{}]+)\)\) (?:return false;|\{ return false; \}) \1\.add\(\2\); return true;|if \(!(\w+)\.has\((\w+)\)\) \{? ?\3\.set\(\4, \w+\);(?: \})+ return \[\.\.\.\3\.values\(\)\]/g,
  },
  {
    name: "definedFields",
    home: "system-stack/src/records.ts",
    shape: /Object\.fromEntries\( ?Object\.entries\([^;]*?\) ?\.filter\( ?\([^;]*?=> (?:\w+(?:\[1\])? !== undefined|undefined !== \w+(?:\[1\])?),? ?\),? ?\)/g,
  },
];

/** This function gives a source text without its comments, and with one space between the words. */
const plain = (source: string): string =>
  source
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/(^|\s)\/\/.*$/gm, " ")
    .replace(/\s+/g, " ");

/** This function gives the copies in some source texts: each match of a shape outside the home of its function. */
function copiesIn(sources: ReadonlyMap<string, string>): string[] {
  return [...sources].flatMap(([file, source]) => SHARED.flatMap(({ name, home, shape }) => (file === home ? [] : Array.from(plain(source).matchAll(shape), () => `${file} has a copy of ${name}`))));
}

const sources = new Map(
  globSync("*/src/**/*.ts", { cwd: PACKAGES })
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => !/\.(?:test|spec|e2e)\.ts$/.test(file))
    .map((file) => [file, readFileSync(join(PACKAGES, file), "utf8")]),
);

describe("the shared functions of the core", () => {
  it("have no second copy in the source of a package", () => {
    // The scan reads each package: a wrong path does not pass with an empty list.
    expect(new Set([...sources.keys()].map((file) => file.split("/")[0])).size).toBeGreaterThanOrEqual(12);
    expect(copiesIn(sources)).toEqual([]);
  });

  it("are in their home", () => {
    for (const { name, home, shape } of SHARED) expect(plain(sources.get(home) ?? "").match(shape), name).toHaveLength(1);
  });

  it.each([
    ["recordReader", "export function parseA(raw: unknown): AParse {\n  const out = aSchema.safeParse(raw);\n  if (out.success) return { ok: true, a: out.data };\n  return { ok: false, errors: formErrors(A, out.error.issues) };\n}"],
    ["recordReader", "const got = schema.safeParse(raw);\nif (!got.success) {\n  return { ok: false, errors: [] };\n}\nreturn { ok: true, rows: got.data };"],
    ["recordReader", "const got = schema.safeParse(raw);\nreturn got.success ? { ok: true, rows: got.data } : { ok: false, errors: textsOf(got.error) };"],
    ["firstRecords", "const had = new Set<string>();\nreturn list.items.filter((x) => {\n  if (had.has(x.key)) return false; // a second one\n  had.add(x.key);\n  return true;\n});"],
    ["firstRecords", "return rows.filter((row) => {\n  if (s.has(keyOf(row))) {\n    return false;\n  }\n  s.add(keyOf(row));\n  return true;\n});"],
    ["firstRecords", "const byName = new Map<string, Row>();\nfor (const row of rows) {\n  const at = row.name;\n  if (!byName.has(at)) byName.set(at, row);\n}\nreturn [...byName.values()];"],
    ["definedFields", "const tidy = (v: Values): Out => Object.fromEntries(Object.entries(v).filter((pair): pair is [string, Value] => pair[1] !== undefined));"],
    ["definedFields", "return Object.fromEntries(\n  Object.entries(all).filter(([, one]) => one !== undefined),\n) as Partial<All>;"],
  ])("are found as a copy of %s with other names", (name, source) => {
    expect(copiesIn(new Map([["stack-a/src/a.ts", source]]))).toEqual([`stack-a/src/a.ts has a copy of ${name}`]);
  });

  it("are not found in code of a different shape, or in a comment", () => {
    const other = [
      "// if (seen.has(id)) return false; seen.add(id); return true;",
      "/** `schema.safeParse(value)` */",
      "const limits = limitsSchema.safeParse(input.limits);\nif (!limits.success) throw new TypeError(limits.error.message);",
      "for (const row of rows) if (!byName.has(row.name)) byName.set(row.name, row);\nreturn byName;",
      "if (seen.has(id)) return false;\nseen.add(id);\nreturn before.has(id);",
      "Object.fromEntries(Object.entries(rows).filter(([name]) => !over.has(name)));",
      "Object.fromEntries(Object.entries(rows).filter(([, list]) => list !== undefined && list.length > 0));",
    ];
    for (const source of other) expect(copiesIn(new Map([["stack-a/src/a.ts", source]])), source).toEqual([]);
  });
});
