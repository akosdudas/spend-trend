# 05 — Historical Data

Past years for which only aggregate sums exist (no transaction detail), and how they coexist with
transaction-level years. Entities in `01-domain-model.md`; storage in `02-storage.md`.

## 1. What it is

Past data is **annual sums by type + category**, stored as `HistoricalSummary` rows. It folds up
to groups and feeds the same analysis as transaction data — only the time granularity differs
(annual, no month). Grouping is scoped per year: each year folds via its own
`data/<year>/categories.json` (`01-domain-model.md`).

In the app, a legacy year is shown on the Transactions screen as its annual summary (`07`). There
is no separate historical screen; cross-year comparison is done through the analysis views.

## 2. Storage

A legacy year is a `data/<year>/` folder with a `summary.csv` and no `transactions.csv`. The app
never adds or imports transactions into it. Each row is `type,category,currency,amount`:

```text
type,category,currency,amount
expense,housing,EUR,26000
expense,groceries,EUR,9400
income,salary,EUR,110000
```

- `category` folds to a group when rolling up; income stays by category.
- Amounts are analytical totals: ordinary spending and income are positive; a net expense refund
  or income reversal is negative. Transaction years retain signed cash-flow amounts instead;
  analysis reconciles the two representations (`06-analysis.md`).
- `currency` tags the row and is never converted. A category present in two currencies in one
  year has one row per currency.
- Hand-written, one `summary.csv` per year; this is the source of truth for that year. No
  bulk-import format.

On load: categories not covered by the year's grouping (`01-domain-model.md`) are surfaced as
unmapped, not assigned to a default group; non-numeric cells are reported and skipped. A legacy
year has its own `categories.json` and can be locked like any other (`02-storage.md`). Its group names
belong to the global set, but its assignments change only through an explicit edit of that year.

## 3. Coexistence with transaction years

A year is read as **either a transaction year or a legacy year, never both**:

- A year with `transactions.csv` is aggregated live and can show monthly detail, locked or not.
- A legacy year is read from `summary.csv` (annual).

Both planes are **by category**, so category and its group fold-up work across the whole timeline;
only time granularity falls back to **annual** for views that include legacy years.

A one-time mid-year currency move appears as **two segments** in that year (one row set per
currency), read like two short years — no conversion (`01`, `06`).
