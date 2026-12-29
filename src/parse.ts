import { FilterError } from "./errors.js";

/** Operator names (lower case; lookup is case-insensitive). */
export const OPERATORS = {
  EQ: "$eq",
  IEQ: "$ieq",
  CONTAINS: "$contains",
  ICONTAINS: "$icontains",
  STARTSWITH: "$startswith",
  ENDSWITH: "$endswith",
  AND: "$and",
  OR: "$or",
  NOR: "$nor",
  NOT: "$not",
} as const;

export type ComparisonOp =
  | typeof OPERATORS.EQ
  | typeof OPERATORS.IEQ
  | typeof OPERATORS.CONTAINS
  | typeof OPERATORS.ICONTAINS
  | typeof OPERATORS.STARTSWITH
  | typeof OPERATORS.ENDSWITH;

/** Compiled expression tree for one field. */
export type Node =
  | { kind: "cmp"; op: ComparisonOp; value: string }
  | { kind: "and" | "or" | "nor"; items: Node[] }
  | { kind: "not"; item: Node };

export interface FieldFilter {
  path: string[];
  node: Node;
}

export interface ParseOptions {
  /** If set, only these exact field paths may be filtered on. */
  allowedFields?: string[];
  /** If set, restricts the operators (including logical ones) usable per field. */
  allowedOps?: Record<string, string[]>;
}

/** Opaque compiled filter. Create it with parseFilter(). */
export class CompiledFilter {
  /** @internal */
  readonly fields: readonly FieldFilter[];
  /** @internal */
  constructor(fields: FieldFilter[]) {
    this.fields = fields;
  }
}

const COMPARISONS: ReadonlySet<string> = new Set([
  OPERATORS.EQ,
  OPERATORS.IEQ,
  OPERATORS.CONTAINS,
  OPERATORS.ICONTAINS,
  OPERATORS.STARTSWITH,
  OPERATORS.ENDSWITH,
]);

/** Case-insensitive prefix operators lower-case both sides, so the filter value is stored lower-cased. */
const LOWERED: ReadonlySet<string> = new Set([
  OPERATORS.IEQ,
  OPERATORS.ICONTAINS,
  OPERATORS.STARTSWITH,
  OPERATORS.ENDSWITH,
]);

/** Turn a string/number/boolean into its comparison string; anything else gives undefined. */
export function coerceScalar(v: unknown): string | undefined {
  if (typeof v === "string") return v;
  if (typeof v === "number") return Number.isInteger(v) ? v.toFixed(0) : String(v);
  if (typeof v === "boolean") return v ? "true" : "false";
  return undefined;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function noFilter(input: unknown): boolean {
  return input === undefined || input === null || input === "";
}

/** Parse and validate a filter (JSON string or object). Throws FilterError. */
export function parseFilter(input: unknown, options: ParseOptions = {}): CompiledFilter {
  let raw = input;
  if (typeof raw === "string" && raw !== "") {
    try {
      raw = JSON.parse(raw);
    } catch {
      throw new FilterError("filter is not valid JSON");
    }
  }
  if (noFilter(raw)) return new CompiledFilter([]);
  if (!isPlainObject(raw)) throw new FilterError("filter must be a JSON object");

  const allowedFields = options.allowedFields ? new Set(options.allowedFields) : undefined;
  const fields: FieldFilter[] = [];
  for (const [field, ops] of Object.entries(raw)) {
    const segments = field.split(".");
    if (segments.some((s) => s === "")) throw new FilterError(`invalid field path "${field}"`);
    if (field.startsWith("$")) {
      throw new FilterError(`"${field}" is not a field; logical operators must be used inside a field`);
    }
    if (allowedFields && !allowedFields.has(field)) {
      throw new FilterError(`field "${field}" is not allowed`);
    }
    const allowed = options.allowedOps?.[field];
    const allowedSet = allowed ? new Set(allowed.map((o) => o.toLowerCase())) : undefined;
    fields.push({ path: segments, node: parseOperatorObject(field, ops, allowedSet) });
  }
  return new CompiledFilter(fields);
}

/** An operator object: all its operators are ANDed. It must be a non-empty object. */
function parseOperatorObject(field: string, v: unknown, allowed: Set<string> | undefined): Node {
  if (!isPlainObject(v)) throw new FilterError(`field "${field}" must have an operator object`);
  const entries = Object.entries(v);
  if (entries.length === 0) throw new FilterError(`field "${field}" has an empty operator object`);
  const items = entries.map(([name, arg]) => parseOperator(field, name, arg, allowed));
  return items.length === 1 ? (items[0] as Node) : { kind: "and", items };
}

function parseOperator(field: string, name: string, arg: unknown, allowed: Set<string> | undefined): Node {
  const op = name.toLowerCase();
  const isLogical = op === OPERATORS.AND || op === OPERATORS.OR || op === OPERATORS.NOR || op === OPERATORS.NOT;
  if (!COMPARISONS.has(op) && !isLogical) {
    throw new FilterError(`unknown operator "${name}" on field "${field}"`);
  }
  if (allowed && !allowed.has(op)) {
    throw new FilterError(`operator "${name}" is not allowed on field "${field}"`);
  }
  if (op === OPERATORS.NOT) {
    return { kind: "not", item: parseOperatorObject(field, arg, allowed) };
  }
  if (isLogical) {
    if (!Array.isArray(arg)) {
      throw new FilterError(`operator "${name}" on field "${field}" requires an array`);
    }
    const items = arg.map((el: unknown) => parseOperatorObject(field, el, allowed));
    return { kind: op.slice(1) as "and" | "or" | "nor", items };
  }
  const text = coerceScalar(arg);
  if (text === undefined) {
    throw new FilterError(`operator "${name}" on field "${field}" requires a string, number or boolean value`);
  }
  return { kind: "cmp", op: op as ComparisonOp, value: LOWERED.has(op) ? text.toLowerCase() : text };
}
