# 03 — Import & Bank Profiles

CSV ingestion and the bank-profile format. Entities in `01-domain-model.md`; categorization in
`04-categorization.md`.

## 1. Bank profiles

A `BankProfile` describes how to parse one bank's CSV format. Profiles are stored as JSON in
`config/bank-profiles.json` in the data home (`08`) and managed in Settings (`07`). Settings provides
a profile list and one create/edit dialog with plain-language field guidance. The dialog can test
the current draft against a sample CSV before saving and shows the first normalized rows and parse
errors. The JSON representation remains an implementation detail; profiles are saved atomically.

Any key starting with `_` (e.g. `_comment`) is ignored on load — a way to annotate a hand-edited
entry without it being treated as a field. This applies to `bank-profiles.json` and `rules.json`.
Rule saves/deletes may rewrite `rules.json` using only `pattern`/`type`/`category`, so these
annotations and other unknown keys are not preserved (`02-storage.md`).

### 1.1 Field reference

Column names are always the exact header strings from the CSV.

| Field | Meaning |
|-------|---------|
| `name` | Human label |
| `defaultCurrency` | ISO code used when `currencyColumn` is absent |
| `currencyColumn` | Optional source column giving per-row currency |
| `delimiter` | One char: `,` `;` `\t` |
| `dateColumn` / `dateFormat` | Source date column + `strftime` format; datetime is truncated to the day. If several date columns exist, pick one |
| `amountColumn` | The signed amount column (name it directly, e.g. `"Amount"`); its sign supplies only the no-match type default |
| `decimalSeparator` | The amount's decimal character, `","` or `"."` (below) |
| `descriptionColumns` | Ordered headers joined into `rawDescription`; put the readable type/label column first, then the payee; omit noisy columns |

Files are read as UTF-8; a byte-order mark, if present, is stripped automatically. A header row is
required (columns are referenced by name), so there is no `encoding`, `skipRows`, or `hasHeader`
field.

**`dateFormat`** — `strftime` pattern. Tokens: `%Y` 4-digit year · `%y` 2-digit · `%m` month ·
`%d` day · `%H:%M:%S` time. Examples: `%Y-%m-%d` (`2026-01-02`), `%Y/%m/%d` (`2026/01/23`),
`%Y-%m-%d %H:%M:%S` (datetime), `%d.%m.%Y`, `%m/%d/%Y`.

**`decimalSeparator`** — the amount column's decimal character: `","` (e.g. `1.234,56`,
`5480,34`) or `"."` (e.g. `1,234.56`, `1234.56`). Parsing keeps digits, the sign, and this
character and strips everything else (thousands separators, spaces, currency symbols, a leading
`+`), then reads it as a number. The sign is retained and supplies only the fallback type when no
rule matches: negative → expense, positive → income. A winning rule assigns type/category or skip
instead (`04-categorization.md`).

**`descriptionColumns`** — concatenated (space-joined) into `rawDescription`; type-label first so
rules can match the *nature* of a row (e.g. a `Type`/`Description` column). Examples:

```json
["Description", "Recipient/Payer"] // "SALARY SAMPLE EMPLOYER OY"
["Type", "Description"] // "Card Payment Sample Merchant"
["Name", "Message"] // counterparty + free-text keywords
```

### 1.2 Sample formats

Three desensitized exports in `docs/specs/csv-samples/` (`bank-a.csv`, `bank-b.csv`, `bank-c.csv`)
exercise the parser. They carry no personal data and use generic bank names.

| Sample | Delimiter | Decimal | Date | Currency | Type-label column |
|--------|-----------|---------|------|----------|-------------------|
| Bank A | `;` | `,` | `%Y-%m-%d` | default EUR | `Description` |
| Bank B | `;` | `,` | `%Y/%m/%d` | `Currency` col | (none — `Message`/`Name`) |
| Bank C | `,` | `.` | `%Y-%m-%d %H:%M:%S` | `Currency` col (mixed) | `Type` |

Parser requirements these exercise: a BOM (stripped automatically); several date columns /
datetime (pick one, truncate to day); trailing empty column and other unused columns (ignored); a
mixed-currency `Currency` column; and the type-label folded into `rawDescription` so rules can
match `salary`, `exchange`, etc. Real profiles may add per-cell quirks (e.g. an explicit leading
`+` on positive amounts, empty fields written as `-`, single-quoted free-text) — normalized on
parse and noted in that profile's own entry.

## 2. Import

Import is a **dialog** opened from the Transactions screen (`07`). Staging is never a commit: it
is a confirmation of the profile mapping, followed by review and an explicit commit. CSV previews
become staged rows at the API boundary; only commit transforms them into committed rows and appends
them to year files. Committed rows never re-enter staging. There is no stored historical batch;
uncommitted staged rows live in one pending draft (`02-storage.md`).

1. **Choose files** — one or more CSVs, picked natively. Each file is listed by its full path.
2. **Confirm profiles** — the app suggests a profile when every column configured by that profile
  is present in the CSV headers and it is the unique complete match. Multiple matches or no complete match
  leaves the profile unselected. The suggestion is visible and can be changed; no file paths or
  previous choices are remembered. Staging is disabled until every file has a profile.
3. **Stage** — per file, with its profile: signed `amount` (parsed via `decimalSeparator`), `date`
  (day only), assembled `rawDescription`, and per-row `currency`. A row whose amount fails to parse
  is **skipped and reported** in review, never silently accepted. Every rule matches normalized
   `rawDescription` regardless of amount sign or current type (`04-categorization.md`). A winning
   income/expense rule assigns both `type` and `category`; a winning skip rule assigns `type=skip` and
   clears `category`. Only when no rule matches does the amount sign supply the default type, with a
   blank category. Rule application does not change the signed amount.
   Staging then checks rows from **all files in that Stage operation together** unless
   `config/settings.json` has `autoSkipOppositePairs: false`. Rows already marked `skip` are not
   candidates. A pair must have opposite, nonzero signed amounts that sum to zero, exactly equal
   currency, and dates 0–3 calendar days apart. Only amount, currency, date, and current skip state
   are compared; account/source identity, description, type, category, and notes are ignored, so
   payments and refunds can match. Each row joins at most one pair; closest date distance wins, then
   staged order breaks ties. Both rows become ordinary `type=skip` rows and their categories are
   cleared. An absent setting enables the check; `false` disables it; a non-boolean value is an error.
   Pair detection does not inspect earlier staged rows or committed years, does not rerun after
   review edits, and creates no pair record or persistent pair link. For review only, each matched
   row carries a snapshot of the other record at matching time. The snapshot survives staged review
   operations and app restarts as staged review metadata, but is never included in committed
   transactions. Both rows remain visible and overridable in Staged; selected skipped rows are
   discarded at commit, while unselected skipped rows remain staged.
   Staged rows appear in the Transactions screen's separate Staged review queue, backed by the
   uncommitted staged draft (`02-storage.md`). Staging selects that queue; switching to a year and
   back, or closing and reopening the app, does not discard or commit staged edits.
   The import preview also carries every CSV column and its value for each successfully parsed row.
   Every imported staged row carries the name of the profile used to parse its file as staged review
   metadata. Its information icon shows **Bank profile** first, followed by non-empty columns not
   already represented by the parsed date, amount, currency, or assembled description. API-boundary
   serialization constructs only common fields for opposite-pair detection, rules, and bulk operations;
   only commit uses the staged-to-committed conversion. Provenance is never used for matching or
   committed to year files; it is saved only in the staged draft to keep review metadata across restarts.
   A file that fails to parse is reported on its own row; other files still stage.
4. **Review inline** — edit `category`/`type`, touch up `amount`, add `notes`, delete a row,
  rewrite a foreign-currency row, split a row, bulk-edit matching rows (`07-ux.md`), or make a rule
  from a row (`04-categorization.md`).
  Filter to **needs-attention** (uncategorized) to handle the bulk via rules and focus on the
  few unknowns. No per-row "done" gate.
5. **Commit selected** — the Staged queue has row checkboxes and a header checkbox for all visible
 rows. Clicking a non-interactive part of a row toggles its checkbox; editing controls keep their
 normal behavior. Selected rows have a light-green background. The commit button is disabled until
 at least one row is selected. Selected non-skipped rows are appended to the correct year file(s) by
 date; selected skipped rows are discarded. Unselected rows remain staged in their original order,
 including their review metadata, in the staged draft, and parse errors remain while any rows
 remain. A target year with
 no data is created (`02`). A new expense category takes its group from the nearest earlier year that
 maps the name; otherwise it is committed without a group and shows as missing one on the Categories
 tab (`01`). Committing with some rows still **uncategorized** is allowed — they persist with a blank
 category and stay in the needs-attention filter to resolve later.

**Possible duplicates.** Before staging, the dialog compares each non-skipped imported row with
stored rows in the same target year. Exact equality of `date`, signed `amount`, `currency`, and
`rawDescription` is reported as a **possible duplicate**; `type`, `category`, and `notes` are
ignored because they may have been edited. Each imported row is counted at most once, and the
dialog offers expandable examples pairing it with a matching stored row. Date overlap alone does
not warn. The warning never blocks staging or commit; nothing is deduplicated
(`01-domain-model.md`). Exact matches can still be legitimate transactions from different accounts.

Until commit, staged rows exist in the staged draft only, never in year files
(`02-storage.md`). The draft is saved as staged rows, parse errors, and their review metadata
change, and reloads on startup. A successful selective commit replaces it with the unselected
remainder (or clears it when no rows or parse errors remain); **Discard staged** clears it. A failed
commit leaves the staged rows and draft unchanged. A selective commit is refused as a whole when any
**selected** non-skipped row targets a **locked** or **legacy** year (no transactions can be added to
it); unselected rows do not block committing other rows. The dialog flags these per file before
commit; unlock the year or change the date (`02`).

### 2.1 Foreign-currency rows

A row in a different currency than wanted is rewritten inline (overwrite `amount` and `currency`)
or in bulk at a user-entered constant rate (`07-ux.md`). No exchange-rate catalog is stored; the
original `rawDescription` is kept, and the schema stays unchanged (`01-domain-model.md`).

Bulk currency conversion computes each selected row's converted amount in Rust with `rust_decimal`,
preserving the row's sign and rounding to two fractional digits before saving (`0.00` if a tiny
amount rounds to zero). The rate accepts `,` or `.` as the manual decimal separator (rejecting
inputs using both, zero, or negative values; thousands separators are not supported) and supports
either direction: `1 <source> = <rate> <target>` (multiply) or `1 <target> = <rate> <source>`
(divide). Source and target currencies are trimmed, non-empty, and must differ; `type=skip` rows are
excluded. When keeping provenance in notes is enabled (default), `Orig: <amount> <currency> (@ <rate>)`
is written to `notes`, or appended with ` · ` when `notes` already has text (`<rate>` is the
normalized decimal string).

### 2.2 Manual rows

Transactions absent from any CSV are added with an **Add manual** dialog. Date, signed amount,
currency, type, description, category, and notes are entered as a new row. The date is limited to the
selected year; the category offers existing names and allows a new one. Manually typed amounts accept
either `,` or `.` as the decimal separator and normalize to a period; inputs using both are rejected
rather than guessed. Thousands separators are not supported in manually typed amounts. The row is
saved immediately.

### 2.3 Split a row

A **Split** action opens a dialog showing the original row and a live preview of the two resulting
rows. The user enters a positive amount to move and chooses a trimmed, non-empty category for the
split-off row using the usual category choices; the original row retains its category and the
remainder. Both rows retain the original date, currency, type, and description; the split-off row
starts with blank notes. Saving
replaces the original row with the two independent rows (no parent/child link).

The split amount and remainder use `rust_decimal` in Rust; the frontend does not use binary floating
point. Round the split amount and remainder to two fractional digits before saving, using the crate's
standard rounding. Reject invalid, zero, or over-allocating amounts. Apply the original amount's sign
to both resulting rows. Amounts remain decimal strings in storage; do not add currency-specific
precision rules.

Inline amount edits, staged-row amount edits, and bulk conversion rates accept the same manual
decimal separators as the Add manual and Split dialogs. This manual-entry normalization does not
affect CSV parsing: imported amounts continue to use only the bank profile's configured
`decimalSeparator`.

### 2.4 Bulk edit

A **Bulk edit** dialog (`07-ux.md`) operates on either staged rows (from the staged draft) or an
unlocked transaction year (persisted as one atomic year save). Candidate rows are narrowed by the transaction
filters (text search, inclusive date range, type, category, uncategorized) and previewed with
per-row checkboxes, all checked by default, so individual exceptions can be unchecked before
applying. Four batch operations share this preview flow:

- **Assign category** — targets either the `expense` or `income` pool, restricts candidate rows to
  that `type`, and sets a trimmed non-empty category (offering existing names in that pool and
  allowing a new one; `notes` are unchanged).
- **Split rows** — includes non-`skip` candidates of either type and moves the same positive amount
  from every checked row into a trimmed, non-empty split-off category. Both resulting rows retain each
  source row's own `type`; there is no pool switch. The category dropdown offers known names from either
  pool and allows a new name. The preview shows each checked row's original amount, remainder in its
  original category, and signed split-off amount in the target category. An invalid amount for any checked row
  blocks the whole batch; unchecking that row allows the remaining rows to proceed. Each original row
  keeps its remainder, category, and notes, while its appended split-off row starts with blank notes.
  Both use the single-row split's sign, decimal rounding, and field-retention rules, with no stored
  parent/child link. Staged remainders and split-offs both retain the source row's staged review
  metadata and are saved in the staged draft. Committed splits save the year atomically once;
  staged splits update the staged queue and draft.
- **Convert currency** — filters non-`skip` candidate rows to a chosen source currency and rewrites
  `amount`, `currency`, and optional `notes` provenance at a constant rate as defined above.
- **Delete rows** — removes the checked rows from the staged queue or year file.

## 3. Amount & sign normalization

The `amountColumn` is a **signed** number. Negative supplies the default `expense` type and positive
the default `income` type **only when no rule matches**; rules can assign either type or skip
regardless of sign (`04-categorization.md`). Number parsing keeps digits, the sign, and the profile's
`decimalSeparator` and strips everything else (thousands separators, spaces, currency symbols, a
leading `+`), then normalizes the decimal to a dot. The signed amount stays visible in staging and on
committed transactions; rule application, committing, or changing the type never flips it. Analysis
derives spending and income without changing it (`06-analysis.md`).

## 4. Income

Income is represented by `type=income` rows (salary, dividends, benefits), whether assigned by a
rule or entered by hand. Who received it is in the `category`; the payer is in `rawDescription`.
Income not on any statement is hand-entered. A positive-amount refund can be `type=expense` in its
expense category (so it nets down that category's spend), assigned by a matching expense rule or set
in review.
