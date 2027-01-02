# 02 — Storage

On-disk layout and runtime data handling. Logical entities are in `01-domain-model.md`.

## 1. In-memory, no database

Volume is small (~1–2k transactions/year; ~10–20k for a decade), so the dataset is held in
memory:

- No database and no SQL engine. Files are the source of truth; aggregation is performed in Rust
  over in-memory rows (`08-tech-stack.md`).
- CSV and JSON serialization use the Rust libraries listed in `08-tech-stack.md`; their on-disk
  formats remain plain, hand-editable files.
- On load, the relevant year files are read into memory; on change, the whole file is rewritten
  with a safe save. The app tolerates files edited by hand between runs.

## 2. Data home layout

All config and data live in a **data home** — a single folder chosen by the user, outside the app
repo (resolution in `08-tech-stack.md`). The repo ships no config or data.

```text
<data home>/
  config/
    bank-profiles.json     # parsing profiles
    rules.json             # categorization rules (pattern → type[income/expense/skip] + category)
    groups.json            # global expense group names
    saved-views.json       # saved analysis views and editable built-in dashboard view
    settings.json          # small app settings
    staged.json            # uncommitted staged import draft
  data/
    2019/
      summary.csv          # legacy year: annual sums, no transactions
      categories.json      # typed categories; expense category → group
    2025/
      transactions.csv     # per-transaction rows
      categories.json
      locked               # empty marker: the year is read-only
    2026/
      transactions.csv
      categories.json
```

- `config/` is small hand-editable JSON; `data/` is one folder per year.
- The editable built-in dashboard visualization is stored in `saved-views.json` with
  `builtIn: "spending-by-category"`; it is omitted from the user's saved-view list.
- No staging data directories, archive, or backup directories; staged rows live only in
  `config/staged.json`.

**`config/settings.json`** remains pass-through JSON. The optional boolean
`autoSkipOppositePairs` controls opposite-pair detection during staging; an absent key means `true`
and an explicit `false` disables it. A non-boolean value is an error when detection runs. Settings
load on demand, not at application startup, and unknown keys survive settings saves. Pair detection
adds no transaction fields and stores no pair links; matched-row snapshots are staged review
metadata saved only in the staged draft (`03-import-and-profiles.md`).

**`config/staged.json`** is the optional, app-managed uncommitted staged-import draft
(`03-import-and-profiles.md`). It has top-level `rows` and `parseErrors`; each row holds the staged
transaction fields plus optional staged-only `sourceDetails`, `sourceProfile`, and `oppositePair`
review metadata. A missing file loads as an empty queue, and a missing `rows` or `parseErrors`
array loads empty. The app saves the whole draft atomically after staged mutations, loads it on
startup, replaces it with the unselected remainder after a selective commit, and empties it after
a successful discard or commit clears the queue. Unknown keys are ignored and not preserved on
save. A malformed file or a row whose `type` is not `income`, `expense`, or `skip` is a load error
naming the file path; partial rows are never loaded. The draft is additive: it does not alter or
migrate any year file, and existing data homes without it start with an empty queue.

**`config/rules.json`** remains a top-level JSON array of objects with only the named fields
`pattern`, `type`, and `category` (`01-domain-model.md`). `type` is validated as `income`, `expense`,
or `skip`; an invalid hand edit is an error and is never applied to transactions. Loading does not
migrate the file. A rule save or delete may rewrite the whole array using only those fields, dropping
comments and unknown keys; the rule-file write itself does not change committed transactions or
deactivate other rules.

**`config/groups.json`** is a JSON array of distinct, nonblank global group names, for example
`["Housing", "Trips"]`. Names remain available even when no year uses them. On load the available
set also includes every group name found in the per-year category catalogs, including locked and legacy
years; on the next global-group save those names are preserved in the catalog. This supports existing
data homes and hand-edited maps without rewriting any year or altering historical assignments.

## 3. The per-year files

**`transactions.csv`** — columns are the `Transaction` fields:
`date,amount,currency,type,rawDescription,category,notes`.

- Committed rows are appended; on every save the file is **rewritten sorted by `date`**, so append
  order never matters and hand-edited files are normalized.
- A row's year (folder) is its `date`'s year; an import spanning a year boundary writes into two
  folders.
- A commit into a year with no folder **creates** `data/<year>/` with its `transactions.csv` and
  `categories.json`.
- The Transactions screen can create the year after the newest existing year with an empty
  `transactions.csv` (header only) and `categories.json`.
- A legacy year (`summary.csv`, no `transactions.csv`) cannot receive rows; a commit that would
  add a row to one is refused as a whole (`05`).
- No id/hash column (no dedup); no group column (derived).

**`summary.csv`** (legacy years) — annual sums, rows of `type,category,currency,amount` (year is
the folder). Hand-written; the app never generates it. Ignored when the folder has a
`transactions.csv`.

**`categories.json`** — an object with `income` and `expense` maps keyed by category name
(`01-domain-model.md`). Income values are always `null`. Expense values are the assigned global group
name or `null` when no group is assigned. Both maps retain unused categories so they can be prepared
ahead of transactions. Rows used in the year also appear in the corresponding type pool. Locking
requires groups for all used expense categories.

**`locked`** — empty marker file. Its presence locks the year.

All are plain files, editable outside the app; changes are picked up on next load.

## 4. Locking a year

Any year with data is unlocked or locked. Locking is optional and never prompted. Its purpose is to
prevent accidental changes to settled data.

- **Lock** — refused while any used expense category lacks a group (`01-domain-model.md`), naming the
  category; otherwise creates `locked`.
- **Unlock** — removes `locked`. Nothing else changes.
- While locked, the app refuses every change to the year's transactions and category catalog, including
  imports into it. The refusal happens before anything is written.
- Locking never changes what analysis reads: transactions stay in full detail.
- The lock guards against changes made in the app, not edits to the files themselves.

## 5. Saving and loading

The data home may be a synced folder (e.g. OneDrive), so files can change or be briefly locked or
incomplete while the app runs.

- **Safe save:** write `<file>.new` in the same folder, flush it, then rename it over the target,
  so a crash mid-write cannot corrupt the file. A leftover `.new` file is never read and is
  overwritten by the next save.
- **Retry:** a rename that fails, or a read that fails or does not parse, is retried a few times
  before the error is shown with the file path.
- **Strict loading:** a transaction or summary file with an incomplete row, or a transaction file
  without its header columns, is an error, never partial data.
- **No silent overwrite:** saving edits to a year's transactions or category catalog, global groups, or rules
  is refused when the file no longer matches what was loaded. Import re-reads the file just before
  appending.
- Everything needed for a save is read and validated before the first file is written.
- Conflict copies made by a sync client are ignored; merging them is the user's job.
- No app-managed backups. Files are plain text; external version history is the user's
  responsibility.
