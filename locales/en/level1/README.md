# Call-Center CRM Leads Module

Small CRM library for North American (NANP) phone normalization to E.164,
transitive lead deduplication, and list pagination. Pure TypeScript without a
build step: Node 22 executes `.ts` directly and runs tests via `node:test`.

Run tests: `npm test` (equivalent to `node --test "test/**/*.test.ts"`).

Internal imports must include the `.ts` extension:
`import { normalizePhone } from "./phone.ts"`. Node uses type-stripping only, so
`enum`, `namespace`, and constructor parameter properties are not supported.

## Specification

### `normalizePhone(raw: string): string | null` - `src/phone.ts`

Normalizes a North American (NANP) phone number to E.164 `+1XXXXXXXXXX`
(plus sign, `1`, and exactly 10 digits).

1. Strip all whitespace characters, hyphens (`-`), parentheses (`(`, `)`), and
   dots (`.`) from the string. No other characters may be stripped.
2. A `+` sign is valid ONLY as the very first character and ONLY in the form
   `+1` followed by exactly 10 digits. Any other string containing `+` returns
   `null` (for example `+2...`, `+44...`, `+` followed by 10 digits, or `+` in
   the middle).
3. Exactly 11 digits starting with `1` -> return `+1` followed by the last 10
   digits.
4. Exactly 10 digits -> return `+1` followed by those 10 digits.
5. Everything else returns `null`: empty string, letters, extension suffixes
   (such as `ext. 12` or `x12`), or any other digit count.

### `dedupeLeads(leads: Lead[]): Lead[]` - `src/leads.ts`

Merges duplicate leads. The `Lead` type is declared in `src/leads.ts`.

1. Two leads are duplicates if BOTH have a non-`null` phone after
   `normalizePhone` that matches, OR BOTH have a non-empty email after `trim()`
   and `.toLowerCase()` that matches. A phone rejected by `normalizePhone` is
   treated as absent (`null`).
2. Duplication is transitive: if A matches B and B matches C, then A, B, and C
   form a single group even when A and C share neither phone nor email.
3. Each group (including a single-lead group) collapses into one `Lead`.
   Order leads inside a group by ascending `createdAt` timestamp, breaking ties
   by their original index in the input array. The first lead in this order is
   the **earliest**; the last is the **latest**:
   - `id` and `createdAt` - taken from the earliest lead in the group.
   - `name` - taken (after `trim()`) from the latest lead whose `trim()`med name
     is non-empty; if none exist, `""`.
   - `phone` - normalized phone of the earliest lead in the group that has a
     valid normalized phone; otherwise `null`.
   - `email` - trimmed, lowercased email of the earliest lead in the group that
     has a non-empty email; otherwise `null`.
   - `tags` - union of tags across the group, iterating leads from earliest to
     latest and tags in order: each tag is `trim()`med, empty strings are
     skipped, and exact case-sensitive duplicates are skipped.
4. Output leads are ordered by ascending `createdAt` of the merged lead,
   breaking ties by the input index of the group's earliest lead.
5. Neither the input array nor any object/array inside it may be mutated.

### `paginate<T>(items: T[], page: number, pageSize: number): Page<T>` - `src/paginate.ts`

Returns a single slice page. `Page<T>` and `PAGE_SIZES` are declared in
`src/paginate.ts`.

1. `pageSize` must be one of `20`, `50`, or `100`; otherwise throw `RangeError`.
2. `page` must be an integer `>= 1`; otherwise (`0`, negative, fractional,
   `NaN`, `Infinity`) throw `RangeError`.
3. `total` is `items.length`; `pages` is `Math.ceil(total / pageSize)` clamped
   to at least `1` (an empty list has `1` empty page).
4. If `page > pages`, clamp to the last page and return `page: pages`.
5. `items` in the result holds that page's elements in original order without
   mutating the input array.

## Legacy Code

`src/legacy/export-csv.ts` formats semicolon-separated exports for an external
ERP importer. Do not modify it.
