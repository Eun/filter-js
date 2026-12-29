import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FilterError, OPERATORS, filterRows, matches, parseFilter } from "../src/index.js";

const m = (row: unknown, filter: unknown): boolean => matches(row, parseFilter(filter));

describe("comparison operators", () => {
  it("$eq is case-sensitive", () => {
    expect(m({ s: "Running" }, { s: { $eq: "Running" } })).toBe(true);
    expect(m({ s: "Running" }, { s: { $eq: "running" } })).toBe(false);
    expect(m({ s: "Running" }, { s: { $eq: "Run" } })).toBe(false);
  });
  it("$ieq is case-insensitive", () => {
    expect(m({ s: "Running" }, { s: { $ieq: "rUNNING" } })).toBe(true);
    expect(m({ s: "Running" }, { s: { $ieq: "run" } })).toBe(false);
  });
  it("$contains is case-sensitive", () => {
    expect(m({ s: "WebServer" }, { s: { $contains: "Serv" } })).toBe(true);
    expect(m({ s: "WebServer" }, { s: { $contains: "serv" } })).toBe(false);
  });
  it("$icontains is case-insensitive", () => {
    expect(m({ s: "WebServer" }, { s: { $icontains: "SERV" } })).toBe(true);
    expect(m({ s: "WebServer" }, { s: { $icontains: "db" } })).toBe(false);
  });
  it("$startswith is case-insensitive (known oddity)", () => {
    expect(m({ s: "WebServer" }, { s: { $startswith: "web" } })).toBe(true);
    expect(m({ s: "WebServer" }, { s: { $startswith: "WEB" } })).toBe(true);
    expect(m({ s: "WebServer" }, { s: { $startswith: "server" } })).toBe(false);
  });
  it("$endswith is case-insensitive (known oddity)", () => {
    expect(m({ s: "WebServer" }, { s: { $endswith: "SERVER" } })).toBe(true);
    expect(m({ s: "WebServer" }, { s: { $endswith: "server" } })).toBe(true);
    expect(m({ s: "WebServer" }, { s: { $endswith: "web" } })).toBe(false);
  });
  it("operator names are case-insensitive", () => {
    expect(m({ s: "a" }, { s: { $EQ: "a" } })).toBe(true);
    expect(m({ s: "a" }, { s: { $Or: [{ $eq: "b" }, { $EQ: "a" }] } })).toBe(true);
  });
  it("exports operator constants", () => {
    expect(OPERATORS.EQ).toBe("$eq");
    expect(OPERATORS.NOR).toBe("$nor");
  });
});

describe("scalar coercion", () => {
  it("matches 2 and \"2\" interchangeably", () => {
    expect(m({ id: 2 }, { id: { $eq: 2 } })).toBe(true);
    expect(m({ id: 2 }, { id: { $eq: "2" } })).toBe(true);
    expect(m({ id: "2" }, { id: { $eq: 2 } })).toBe(true);
    expect(m({ id: 2.0 }, { id: { $eq: "2" } })).toBe(true);
  });
  it("renders booleans as true/false", () => {
    expect(m({ b: true }, { b: { $eq: true } })).toBe(true);
    expect(m({ b: true }, { b: { $eq: "true" } })).toBe(true);
    expect(m({ b: false }, { b: { $eq: "false" } })).toBe(true);
    expect(m({ b: false }, { b: { $eq: true } })).toBe(false);
  });
  it("renders non-integers with String()", () => {
    expect(m({ n: 1.5 }, { n: { $eq: 1.5 } })).toBe(true);
    expect(m({ n: 1.5 }, { n: { $eq: "1.5" } })).toBe(true);
    expect(m({ n: 1.5 }, { n: { $contains: "." } })).toBe(true);
    expect(m({ n: 1.5 }, { n: { $eq: 1 } })).toBe(false);
  });
});

describe("missing / null / non-scalar row values", () => {
  it.each([[{}], [{ f: null }], [{ f: { a: 1 } }], [{ f: [1] }], [null], [undefined], ["str"]])(
    "leaf is false without error for %j",
    (row) => {
      expect(m(row, { f: { $eq: "x" } })).toBe(false);
      expect(m(row, { f: { $contains: "" } })).toBe(false);
    },
  );
  it("$not of a missing-field leaf is true", () => {
    expect(m({}, { f: { $not: { $eq: "x" } } })).toBe(true);
  });
});

describe("combination", () => {
  const row = { status: "running", name: "Web-1" };
  it("ANDs several fields", () => {
    expect(m(row, { status: { $eq: "running" }, name: { $icontains: "web" } })).toBe(true);
    expect(m(row, { status: { $eq: "running" }, name: { $icontains: "db" } })).toBe(false);
  });
  it("ANDs several operators on one field", () => {
    expect(m(row, { name: { $startswith: "web", $endswith: "-1" } })).toBe(true);
    expect(m(row, { name: { $startswith: "web", $endswith: "-2" } })).toBe(false);
  });
  it("$or", () => {
    expect(m(row, { status: { $or: [{ $eq: "stopped" }, { $eq: "running" }] } })).toBe(true);
    expect(m(row, { status: { $or: [{ $eq: "stopped" }, { $eq: "paused" }] } })).toBe(false);
  });
  it("$and", () => {
    expect(m(row, { name: { $and: [{ $contains: "Web" }, { $endswith: "1" }] } })).toBe(true);
    expect(m(row, { name: { $and: [{ $contains: "Web" }, { $endswith: "2" }] } })).toBe(false);
  });
  it("$nor", () => {
    expect(m(row, { status: { $nor: [{ $eq: "stopped" }, { $eq: "paused" }] } })).toBe(true);
    expect(m(row, { status: { $nor: [{ $eq: "stopped" }, { $eq: "running" }] } })).toBe(false);
  });
  it("$not", () => {
    expect(m(row, { status: { $not: { $eq: "stopped" } } })).toBe(true);
    expect(m(row, { status: { $not: { $eq: "running" } } })).toBe(false);
  });
  it("nests recursively", () => {
    const f = { status: { $or: [{ $not: { $ieq: "RUNNING" } }, { $and: [{ $eq: "running" }, { $not: { $contains: "x" } }] }] } };
    expect(m(row, f)).toBe(true);
    expect(m({ status: "runnix" }, f)).toBe(true);
    expect(m({ status: "stopped" }, f)).toBe(true);
    const g = { status: { $or: [{ $not: { $eq: "running" } }, { $eq: "nope" }] } };
    expect(m(row, g)).toBe(false);
  });
  it("applies several operators inside one array element with AND", () => {
    expect(m(row, { name: { $or: [{ $eq: "x", $contains: "W" }, { $eq: "Web-1", $contains: "W" }] } })).toBe(true);
  });
  it("empty arrays: $and true, $or false, $nor true", () => {
    expect(m(row, { status: { $and: [] } })).toBe(true);
    expect(m(row, { status: { $or: [] } })).toBe(false);
    expect(m(row, { status: { $nor: [] } })).toBe(true);
  });
});

describe("dotted paths", () => {
  it("reads nested values", () => {
    expect(m({ guest: { name: "Alice" } }, { "guest.name": { $eq: "Alice" } })).toBe(true);
    expect(m({ a: { b: { c: 5 } } }, { "a.b.c": { $eq: 5 } })).toBe(true);
  });
  it("is false for missing intermediates and through arrays/scalars", () => {
    expect(m({}, { "guest.name": { $eq: "x" } })).toBe(false);
    expect(m({ guest: null }, { "guest.name": { $eq: "x" } })).toBe(false);
    expect(m({ guest: "str" }, { "guest.name": { $eq: "x" } })).toBe(false);
    expect(m({ guest: [{ name: "x" }] }, { "guest.0.name": { $eq: "x" } })).toBe(false);
  });
  it("prefers an exact top-level key only for undotted names; lookup is case-sensitive", () => {
    expect(m({ Name: "a" }, { name: { $eq: "a" } })).toBe(false);
    expect(m({ "a.b": "x" }, { "a.b": { $eq: "x" } })).toBe(false);
  });
  it("does not read inherited properties", () => {
    expect(m({}, { constructor: { $contains: "" } })).toBe(false);
    expect(m({}, { "constructor.name": { $eq: "Object" } })).toBe(false);
  });
});

describe("empty filters", () => {
  const rows = [{ a: 1 }, { a: 2 }];
  it.each([[undefined], [null], [""], [{}], ["{}"]])("%j returns all rows", (f) => {
    expect(filterRows(rows, f)).toEqual(rows);
  });
});

describe("errors", () => {
  const bad: [string, unknown][] = [
    ["malformed JSON", "{not json"],
    ["top-level array", []],
    ["top-level array string", "[]"],
    ["top-level number", 5],
    ["top-level string json", '"x"'],
    ["top-level boolean", true],
    ["top-level JSON null literal is fine elsewhere but numbers are not", "5"],
    ["field value not an object", { f: "x" }],
    ["field value array", { f: [] }],
    ["field value null", { f: null }],
    ["unknown operator", { f: { $regex: "x" } }],
    ["unknown nested operator", { f: { $or: [{ $nope: "x" }] } }],
    ["null value", { f: { $eq: null } }],
    ["array value", { f: { $eq: ["a"] } }],
    ["object value", { f: { $eq: { a: 1 } } }],
    ["empty operator object", { f: {} }],
    ["empty sub-expression in $or", { f: { $or: [{}] } }],
    ["empty sub-expression in $not", { f: { $not: {} } }],
    ["$or not an array", { f: { $or: { $eq: "a" } } }],
    ["$not array", { f: { $not: [{ $eq: "a" }] } }],
    ["logical operator at top level", { $or: [{ f: { $eq: "a" } }] }],
    ["empty path segment", { "a..b": { $eq: "x" } }],
  ];
  it.each(bad)("%s", (_name, input) => {
    expect(() => parseFilter(input)).toThrow(FilterError);
  });
  it("FilterError is an Error with a name", () => {
    const e = new FilterError("x");
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe("FilterError");
  });
  it("rejects fields outside allowedFields", () => {
    const opts = { allowedFields: ["status"] };
    expect(() => parseFilter({ name: { $eq: "x" } }, opts)).toThrow(FilterError);
    expect(() => parseFilter({ status: { $eq: "x" }, name: { $eq: "x" } }, opts)).toThrow(FilterError);
    expect(() => parseFilter({ status: { $eq: "x" } }, opts)).not.toThrow();
    expect(() => parseFilter({ "status.x": { $eq: "x" } }, opts)).toThrow(FilterError);
  });
  it("rejects operators outside allowedOps", () => {
    const opts = { allowedOps: { status: ["$eq", "$or"] } };
    expect(() => parseFilter({ status: { $contains: "x" } }, opts)).toThrow(FilterError);
    expect(() => parseFilter({ status: { $or: [{ $eq: "a" }, { $contains: "b" }] } }, opts)).toThrow(FilterError);
    expect(() => parseFilter({ status: { $not: { $eq: "a" } } }, opts)).toThrow(FilterError);
    expect(() => parseFilter({ status: { $or: [{ $eq: "a" }] } }, opts)).not.toThrow();
    expect(() => parseFilter({ status: { $EQ: "a" } }, opts)).not.toThrow();
    // fields without an entry are unrestricted
    expect(() => parseFilter({ name: { $contains: "a" } }, opts)).not.toThrow();
  });
  it("is open by default: any field and operator works", () => {
    expect(() => parseFilter({ anything: { $endswith: "x" } })).not.toThrow();
  });
  it("does not leak values into messages", () => {
    const secret = "s3cr3t-value";
    for (const input of [{ f: { $regex: secret } }, { f: { $eq: [secret] } }, { [secret]: { $eq: "a" } }]) {
      try {
        parseFilter(input, { allowedFields: ["g"] });
      } catch (e) {
        expect((e as Error).message).not.toContain(`"${secret}"]`);
        if (!(secret in input)) expect((e as Error).message).not.toContain(secret);
      }
    }
    try {
      parseFilter("{bad" + secret);
    } catch (e) {
      expect((e as Error).message).not.toContain(secret);
    }
  });
  it("validates even when there are no rows", () => {
    expect(() => filterRows([], { f: { $nope: 1 } })).toThrow(FilterError);
    expect(() => filterRows([], "{bad")).toThrow(FilterError);
    expect(() => filterRows([], { f: { $eq: "a" } }, { allowedFields: ["g"] })).toThrow(FilterError);
    expect(filterRows([], { f: { $eq: "a" } })).toEqual([]);
  });
  it("validates before touching any row", () => {
    const row = new Proxy({}, { get: () => { throw new Error("row touched"); } });
    expect(() => filterRows([row], { f: { $nope: 1 } })).toThrow(FilterError);
  });
});

describe("filterRows", () => {
  const rows = [
    { id: 1, status: "running", guest: { name: "Web" } },
    { id: 2, status: "stopped", guest: { name: "db" } },
    { id: 3, status: "running", guest: { name: "cache" } },
  ];
  it("accepts raw strings, objects and compiled filters", () => {
    const f = { status: { $eq: "running" }, "guest.name": { $icontains: "WEB" } };
    expect(filterRows(rows, f).map((r) => r.id)).toEqual([1]);
    expect(filterRows(rows, JSON.stringify(f)).map((r) => r.id)).toEqual([1]);
    expect(filterRows(rows, parseFilter(f)).map((r) => r.id)).toEqual([1]);
  });
  it("does not mutate the input", () => {
    const copy = structuredClone(rows);
    filterRows(rows, { id: { $eq: 1 } });
    expect(rows).toEqual(copy);
  });
  it("applies options when parsing raw input", () => {
    expect(() => filterRows(rows, { id: { $eq: 1 } }, { allowedFields: ["status"] })).toThrow(FilterError);
  });
});

describe("isolation", () => {
  it("source files do not import filesystem, network or process modules", () => {
    const dir = new URL("../src/", import.meta.url);
    for (const name of readdirSync(dir)) {
      const text = readFileSync(new URL(name, dir), "utf8");
      expect(text).not.toMatch(/from\s+["'](node:)?(fs|path|child_process|net|http|https|os)(\/[^"']*)?["']/);
      expect(text).not.toMatch(/\brequire\(|process\.|import\(/);
    }
  });
});
