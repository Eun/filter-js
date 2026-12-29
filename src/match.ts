import { CompiledFilter, coerceScalar, parseFilter, type Node, type ParseOptions } from "./parse.js";

const hasOwn = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

/** Walk a dotted path through nested objects (own properties only). */
function lookup(row: unknown, path: readonly string[]): unknown {
  let cur = row;
  for (const seg of path) {
    if (typeof cur !== "object" || cur === null || Array.isArray(cur) || !hasOwn(cur, seg)) {
      return undefined;
    }
    cur = (cur as Record<string, unknown>)[seg];
  }
  return cur;
}

function evalNode(node: Node, raw: unknown): boolean {
  switch (node.kind) {
    case "and":
      return node.items.every((n) => evalNode(n, raw));
    case "or":
      return node.items.some((n) => evalNode(n, raw));
    case "nor":
      return !node.items.some((n) => evalNode(n, raw));
    case "not":
      return !evalNode(node.item, raw);
    case "cmp": {
      const text = coerceScalar(raw); // missing, null, object, array -> undefined -> false
      if (text === undefined) return false;
      switch (node.op) {
        case "$eq":
          return text === node.value;
        case "$contains":
          return text.includes(node.value);
        case "$ieq":
          return text.toLowerCase() === node.value;
        case "$icontains":
          return text.toLowerCase().includes(node.value);
        case "$startswith":
          return text.toLowerCase().startsWith(node.value);
        case "$endswith":
          return text.toLowerCase().endsWith(node.value);
      }
    }
  }
}

/** Evaluate a compiled filter against one row. Never throws for odd row data. */
export function matches(row: unknown, filter: CompiledFilter): boolean {
  return filter.fields.every((f) => evalNode(f.node, lookup(row, f.path)));
}

/** Filter rows. Raw input (string/object) is parsed once, before any row is evaluated. */
export function filterRows<T>(
  rows: readonly T[],
  filter: CompiledFilter | undefined | null | string | object,
  options?: ParseOptions,
): T[] {
  const compiled = filter instanceof CompiledFilter ? filter : parseFilter(filter, options);
  return rows.filter((row) => matches(row, compiled));
}
