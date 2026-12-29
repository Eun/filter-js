# filter-js

A small JSON filter language for filtering arbitrary objects, with Mongo-style operators.
TypeScript, ESM, zero runtime dependencies, Node >= 20.

```json
{ "status": { "$eq": "running" }, "name": { "$icontains": "web" } }
```

## Install

```sh
npm install git+ssh://git@github.com/Eun/filter-js.git#main
```

The package builds itself on install (`prepare` script).

## Usage

```ts
import { parseFilter, matches, filterRows, FilterError } from "filter-js";

const rows = [
  { id: 1, status: "running", guest: { name: "Web-1" } },
  { id: 2, status: "stopped", guest: { name: "db" } },
];

filterRows(rows, { status: { $eq: "running" } });            // raw object
filterRows(rows, '{"guest.name":{"$icontains":"web"}}');      // JSON string
const f = parseFilter({ id: { $or: [{ $eq: 1 }, { $eq: 3 }] } }); // compile once
rows.filter((r) => matches(r, f));
```

API:

- `parseFilter(input, options?) => CompiledFilter` – accepts a JSON string or object; throws `FilterError`.
  Options: `{ allowedFields?: string[]; allowedOps?: Record<string, string[]> }`.
- `matches(row, filter) => boolean`
- `filterRows(rows, filter, options?) => T[]` – `filter` may be a compiled filter, a JSON string, an object, or `undefined`/`null` (no filter). Raw input is parsed once, before any row is evaluated.
- `FilterError` – thrown for every validation failure.
- `OPERATORS` – constants for the operator names.

## Operators by example

```jsonc
{ "status": { "$eq": "running" } }          // exact, case-sensitive
{ "status": { "$ieq": "RUNNING" } }         // exact, case-insensitive
{ "name":   { "$contains": "Web" } }        // substring, case-sensitive
{ "name":   { "$icontains": "web" } }       // substring, case-insensitive
{ "name":   { "$startswith": "web" } }      // prefix, case-INSENSITIVE (see oddity below)
{ "name":   { "$endswith": "-1" } }         // suffix, case-INSENSITIVE (see oddity below)

{ "status": { "$or":  [{ "$eq": "running" }, { "$eq": "paused" }] } }
{ "status": { "$and": [{ "$contains": "run" }, { "$endswith": "ing" }] } }
{ "status": { "$nor": [{ "$eq": "stopped" }, { "$eq": "failed" }] } }
{ "status": { "$not": { "$eq": "stopped" } } }
{ "guest.name": { "$eq": "Web-1" } }        // dotted path into nested objects
```

## Grammar

```
filter       := null | undefined | "" | "{}" | object-of-fields | JSON string of the same
fields       := { path: opObject, ... }              fields are ANDed
path         := key ( "." key )*                      case-sensitive, exact; no indexing, no wildcards
opObject     := { op: arg, ... }                      non-empty; operators are ANDed
op           := comparison | logical                  names are case-insensitive ($EQ works)
comparison   := $eq | $ieq | $contains | $icontains | $startswith | $endswith
                arg: string | number | boolean
logical      := $and | $or | $nor   arg: [ opObject, ... ]
              | $not                arg: opObject
```

Logical operators work on the *same field* only; there is no cross-field OR. Fields are always ANDed at the top level.

Empty arrays: `$and: []` is true, `$or: []` is false, `$nor: []` is true.
An empty operator object (`{"f":{}}`) or an empty sub-expression (`$or:[{}]`, `$not:{}`) is an error.

### Scalar coercion

Both the row value and the filter value are converted to strings before comparing:

| Type | String form |
| --- | --- |
| string | as is |
| integer number | no decimal point (`5`, `5.0` → `"5"`) |
| other number | `String(n)` (`1.5` → `"1.5"`) |
| boolean | `"true"` / `"false"` |

So `{"id":{"$eq":2}}` and `{"id":{"$eq":"2"}}` both match a row value of `2`.

Row values that are missing, `null`, or non-scalar (object, array) make that leaf **false**. This is not an error.
`$not` of such a leaf is therefore true.

### Case sensitivity

| Operator | Case-sensitive? |
| --- | --- |
| `$eq` | yes |
| `$ieq` | no |
| `$contains` | yes |
| `$icontains` | no |
| `$startswith` | **no** (known oddity) |
| `$endswith` | **no** (known oddity) |

> **Known oddity:** `$startswith` and `$endswith` are case-*insensitive*, although the names suggest otherwise.
> This is deliberate and matches the reference behaviour. Use `$eq`/`$contains` combined with other operators if you need case-sensitive affixes.

Field names are always case-sensitive and exact. Operator names are case-insensitive.

## Differences from the reference implementation

1. **Unknown operators are an error** (`FilterError`) at validation time. The reference silently returns no matches.
2. **Validation happens up front**, before any row is touched, so a bad filter errors even on an empty list. The reference only errors per row.
3. **Dotted field paths** (`guest.name`) are supported (extension). Only own properties of plain nested objects are traversed; arrays are not indexed.
4. **No field allow-list by default.** Any field may be filtered on. Two optional restrictions exist:
   - `allowedFields: string[]` – any field path not in the list (exact match) is a `FilterError`.
   - `allowedOps: Record<string, string[]>` – per-field list of permitted operators (logical operators included, matched case-insensitively). Fields without an entry are unrestricted.

Error messages contain at most the field name and operator name; never the filter values or row data.

## Development

```sh
npm ci
npm run typecheck
npm test
npm run build
```

## Related

- [Eun/filter-go](https://github.com/Eun/filter-go): the Go port of this syntax, with `Match` (in-memory) and `BuildWhere` (SQL `WHERE` generation) backends.

## Releases

Merged pull requests are categorised by label: `feat` (features), `fix` (bug
fixes) and `chore` (maintenance), plus `breaking` for breaking changes. Labels
are applied automatically from the pull request title prefix (`feat:`, `fix:`,
`chore:`) and can be set manually. [release-drafter](https://github.com/release-drafter/release-drafter)
keeps a draft release up to date with these changes and picks the next version.
Publishing a release is a manual step.

## License

MIT, see [LICENSE](LICENSE).
