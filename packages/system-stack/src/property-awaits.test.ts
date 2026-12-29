/**
 * The property tests of each package wait for their result.
 *
 * From version 5 of `fast-check`, `fc.assert` gives a promise. A test that does not wait for it passes before the
 * property fails. These tests read the source of each test and follow each promise from the run of a property to the
 * test function that vitest waits for.
 */
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseAst } from "vitest/node";
import { describe, expect, it } from "vitest";

interface Node {
  readonly type: string;
  readonly start: number;
  readonly [key: string]: unknown;
}

/** The members of `fast-check` that run a property or an arbitrary, and that give a promise. */
const FAST_CHECK_RUNS = new Set(["assert", "sample", "statistics", "asyncModelRun", "scheduledModelRun"]);
/** The functions of `rigor-testkit` that call `fc.assert`. */
const TESTKIT_RUNS = new Set(["runModel", "runModelAsync", "checkRelations", "checkRelationsAsync"]);
/** The functions of `fast-check` that wait for the promise of their last argument, the predicate. */
const PROPERTIES = new Set(["property", "asyncProperty"]);
/** Vitest waits for the promise of a function that a test gives to one of these. */
const VITEST_WAITS = new Set(["it", "test", "beforeAll", "beforeEach", "afterAll", "afterEach"]);
/** These nodes give the value of the node in them. */
const TRANSPARENT = new Set(["ParenthesizedExpression", "TSAsExpression", "TSNonNullExpression", "TSSatisfiesExpression", "ConditionalExpression"]);
const FUNCTIONS = new Set(["ArrowFunctionExpression", "FunctionExpression", "FunctionDeclaration"]);

const isNode = (value: unknown): value is Node => typeof value === "object" && value !== null && typeof (value as Node).type === "string";
const nameOf = (value: unknown): string | undefined => (isNode(value) && value.type === "Identifier" ? (value["name"] as string) : undefined);

/** This function gives the first name of a chain of members and calls: `it` for `it.each(rows)`. */
function rootOf(value: unknown): string | undefined {
  let node = value;
  while (isNode(node)) {
    if (node.type === "MemberExpression") node = node["object"];
    else if (node.type === "CallExpression") node = node["callee"];
    else if (node.type === "TaggedTemplateExpression") node = node["tag"];
    else break;
  }
  return nameOf(node);
}

/** This function gives a line for each place where a test drops the promise of a property. */
function droppedRuns(code: string, lang: "ts" | "tsx" = "ts"): string[] {
  const parents = new Map<Node, Node>();
  const nodes: Node[] = [];
  const visit = (node: Node): void => {
    nodes.push(node);
    for (const child of Object.values(node).flat()) {
      if (!isNode(child)) continue;
      parents.set(child, node);
      visit(child);
    }
  };
  visit(parseAst(code, { lang }) as unknown as Node);

  // The names that this file gives to each function that runs a property, and to each module with the runs that it can have
  const modules = new Map<string, ReadonlySet<string>>();
  const runs = new Set<string>();
  const properties = new Set<string>();
  for (const node of nodes.filter(({ type }) => type === "ImportDeclaration")) {
    const from = (node["source"] as unknown as { value: string }).value;
    for (const specifier of node["specifiers"] as Node[]) {
      const local = nameOf(specifier["local"])!;
      const imported = nameOf(specifier["imported"]);
      const known = from === "fast-check" ? FAST_CHECK_RUNS : TESTKIT_RUNS;
      if (imported === undefined) modules.set(local, known);
      else if (known.has(imported)) runs.add(local);
      else if (from === "fast-check" && PROPERTIES.has(imported)) properties.add(local);
    }
  }
  const isRun = ({ type, callee }: Node): boolean => {
    if (type !== "CallExpression" || !isNode(callee)) return false;
    if (callee.type !== "MemberExpression") return runs.has(nameOf(callee) ?? "");
    return modules.get(nameOf(callee["object"]) ?? "")?.has(nameOf(callee["property"]) ?? "") ?? false;
  };
  /** Vitest or a property waits for the promise of a function that is an argument of this call. */
  const waits = (call: Node, fn: Node): boolean => {
    const callee = call["callee"];
    if (call.type !== "CallExpression" || !isNode(callee) || callee === fn) return false;
    if (VITEST_WAITS.has(rootOf(callee) ?? "")) return true;
    const isProperty =
      callee.type === "MemberExpression"
        ? modules.get(nameOf(callee["object"]) ?? "") === FAST_CHECK_RUNS && PROPERTIES.has(nameOf(callee["property"]) ?? "")
        : properties.has(nameOf(callee) ?? "");
    return isProperty && (call["arguments"] as Node[]).at(-1) === fn;
  };

  const dropped = new Set<Node>();
  const followed = new Set<Node>();
  /** This function follows the promise that a node gives. */
  const follow = (promise: Node): void => {
    const parent = parents.get(promise);
    if (parent === undefined || followed.has(promise)) return;
    followed.add(promise);
    if (TRANSPARENT.has(parent.type) && parent["test"] !== promise) follow(parent);
    else if (parent.type === "AwaitExpression" || parent.type === "ReturnStatement") followFunction(around(parent));
    else if (parent.type === "ArrowFunctionExpression") followFunction(parent);
    else dropped.add(promise);
  };
  const around = (node: Node): Node | undefined => {
    let at = parents.get(node);
    while (at !== undefined && !FUNCTIONS.has(at.type)) at = parents.get(at);
    return at;
  };
  /** This function follows the promise of a function to each of its callers. A function that has no name goes to vitest or to a property. */
  const followFunction = (fn: Node | undefined): void => {
    const parent = fn && parents.get(fn);
    if (fn === undefined || parent === undefined) return;
    if (waits(parent, fn)) return;
    const id = fn.type === "FunctionDeclaration" ? fn["id"] : parent.type === "VariableDeclarator" ? parent["id"] : undefined;
    const name = nameOf(id);
    // The callers of an exported function are in other files, so this file cannot show that they wait
    const exported = [parent, parents.get(parents.get(parent) ?? parent)].some((node) => node?.type === "ExportNamedDeclaration" || node?.type === "ExportDefaultDeclaration");
    if (name === undefined || exported) return void dropped.add(fn);
    for (const use of nodes) {
      const user = parents.get(use);
      if (use === id || nameOf(use) !== name || user === undefined) continue;
      if (user.type === "CallExpression" && user["callee"] === use) follow(user);
      else if (!waits(user, use)) dropped.add(use);
    }
  };
  for (const node of nodes) if (isRun(node)) follow(node);

  const lines = code.split("\n");
  return [...dropped]
    .map(({ start }) => code.slice(0, start).split("\n").length)
    .sort((a, b) => a - b)
    .map((line) => `${line}: ${lines[line - 1]!.trim()}`);
}

describe("the property tests wait for their result", () => {
  const packages = join(import.meta.dirname, "../..");
  const files = globSync("*/**/*.{ts,tsx}", { cwd: packages, exclude: (path) => /(^|[\\/])(node_modules|build|dist)$/.test(path) })
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => /from ["'](fast-check|@mark1russell7\/rigor-testkit[a-z\/-]*)["']/.test(readFileSync(join(packages, file), "utf8")))
    .sort();

  it("reads the test files of each package", () => {
    expect(files.length).toBeGreaterThan(40);
  });

  it.each(files)("%s", (file) => {
    expect(droppedRuns(readFileSync(join(packages, file), "utf8"), file.endsWith(".tsx") ? "tsx" : "ts")).toEqual([]);
  });
});

describe("droppedRuns", () => {
  const read = (body: string): string[] => droppedRuns(`import * as fc from "fast-check";\nimport { runModel as model } from "./model.js";\nimport * as kit from "./model.js";\n${body}`);

  it.each([
    ["a run that the test waits for", `it("a", async () => { await fc.assert(p); });`],
    ["a run that the test returns", `it("a", () => fc.assert(p));`],
    ["a run in a loop", `it.each(rows)("a", async () => { for (const p of ps) await fc.assert(p); });`],
    ["a helper that each test waits for", `const holds = async () => { await model<S, M>({}); };\nit("a", async () => { await holds(); });\nit("b", holds);`],
    ["a run in a predicate", `it("a", async () => { await fc.assert(fc.property(x, async () => { await model({}); })); });`],
    ["a run in a hook", `beforeEach(async () => { await fc.assert(p); });`],
    ["a run with a type or in a branch", `it("a", async () => { await (slow ? (fc.assert(p) as Promise<void>) : fc.assert(q)!); });`],
    ["a helper that returns the run", `function holds() { return fc.assert(p); }\nit("a", async () => { await holds(); });`],
    ["a predicate of a named import", `import { assert, property } from "fast-check";\nit("a", () => assert(property(x, async () => { await fc.assert(p); })));`],
  ])("accepts %s", (_, body) => {
    expect(read(body)).toEqual([]);
  });

  it.each([
    ["a run with no await", `it("a", () => {\nfc.assert(p);\n});`, "5: fc.assert(p);"],
    ["a run with void", `it("a", async () => {\nvoid fc.assert(p);\n});`, "5: void fc.assert(p);"],
    ["a run of a module of helpers", `it("a", () => {\nkit.checkRelationsAsync(f, [], x);\n});`, "5: kit.checkRelationsAsync(f, [], x);"],
    ["a run in the function of an arbitrary", `it("a", async () => {\nawait fc.assert(fc.property(x.map(async () => { await fc.assert(p); }), q));\n});`, "5: await fc.assert(fc.property(x.map(async () => { await fc.assert(p); }), q));"],
    ["a sample with no await", `it("a", () => {\nconst xs = fc.sample(p);\n});`, "5: const xs = fc.sample(p);"],
    ["a model with no await", `it("a", () => {\nmodel<S, M>({});\n});`, "5: model<S, M>({});"],
    ["an async function in forEach", `it("a", () => {\nps.forEach(async (p) => { await fc.assert(p); });\n});`, "5: ps.forEach(async (p) => { await fc.assert(p); });"],
    ["a helper that a test does not wait for", `async function holds() { await fc.assert(p); }\nit("a", () => {\nholds();\n});`, "6: holds();"],
    ["an exported helper", `export const holds = async () => { await fc.assert(p); };`, "4: export const holds = async () => { await fc.assert(p); };"],
    ["a run as the condition of a branch", `it("a", async () => {\nawait (fc.assert(p) ? x : y);\n});`, "5: await (fc.assert(p) ? x : y);"],
    ["a helper that returns the run, with no await", `function holds() { return fc.assert(p); }\nit("a", () => {\nholds();\n});`, "6: holds();"],
    ["a run of a named import", `import { assert } from "fast-check";\nit("a", () => {\nassert(p);\n});`, "6: assert(p);"],
    ["a default export of a helper", `export default async function holds() { await fc.assert(p); }`, "4: export default async function holds() { await fc.assert(p); }"],
  ])("finds %s", (_, body, line) => {
    expect(read(body)).toEqual([line]);
  });

  it("reads a file with JSX", () => {
    const code = `import * as fc from "fast-check";\nit("a", () => {\nfc.assert(p(<Card />));\n});`;
    expect(droppedRuns(code, "tsx")).toEqual(["3: fc.assert(p(<Card />));"]);
  });
});
