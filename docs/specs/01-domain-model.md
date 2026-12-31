# 01 — Domain Model

Logical entities and relationships. Physical storage is in `02-storage.md`.

```text
BankProfile ──parses (import)──▶ Transaction ──has──▶ type (income|expense) + category (text)
                                     ▲                        │
                                     │ assigns type+category  │ folds up via
                                CategoryRule                  ▼
                                (matches description)   CategoryGroupMap ──▶ group

HistoricalSummary ──▶ type + category (text)
```

The model is deliberately small. Not modeled as entities:

- **Categories** — plain free text on each transaction, in two pools by `type`. No lifecycle.
- **Groups** — global free-text names for an analytical fold-up; the `category → group` assignment
  is per year and never stored on a transaction. No IDs or relational category entities.
- **Vendors** — none. The same merchant written differently is just different rows; rules match
  the description text.
- **Import sessions** — import is a workflow, not a stored batch.
- **Income** — not a separate entity; it is `type = income` transactions.
- **Currency zones** — none; currency is recorded per transaction.

## 2. Entities

### 2.1 Type & Category (stored per transaction)

- **`type`** — `income` or `expense`. The primary split; drives spending-vs-income directly.
  Defaults from the amount sign at import and is overridable.
- **`category`** — one free-text value within that type's pool. Income and expense categories are
  separate namespaces (an income "salary" and an expense "groceries" never mix).

Categories have **no entity and no versioning**: a category is the text on rows plus its group entry
in the year's map (§2.2). A category is created by typing it into a transaction. The UI offers
categories already in use as choices, and a new name is always allowed. A new expense category may be
saved without a group; it then shows as missing a group on the Categories tab until one is set (§2.2).
Locking a year requires every used category to have a group.

**Rename** is an in-app operation scoped to one year (`07-ux.md`): it rewrites that year's rows and
map entry together. Renaming into an existing name merges the two, retaining the target's group.
Other years do not change. Matching global expense rules are shown and the user may explicitly update
their targets; otherwise rules stay unchanged (`04-categorization.md`).

### 2.2 Group — analytical fold-up (expense only)

Groups are higher-level **expense** buckets used only for analysis. Their names form a global set
shared by all years, including groups not currently assigned to a category. Each year's separate
**`CategoryGroupMap`** is stored **group-first** for easy hand-editing — each key is a global group
name, its value the list of that year's expense categories that fold into it:

```json
{
  "Housing": ["rent", "utilities"],
  "Food": ["groceries", "dining"],
  "Car": ["fuel", "insurance"]
}
```

- These are the headline percentage buckets for spending. **Income is not grouped** — income is
  analyzed by category (and by its `type` total), which is a short list.
- Applied on demand when a view groups by `group`; editing the map never mutates transactions.
- A used expense category has at most one group. There is no default group or Rest: an unmapped
  category is surfaced as missing a group and must be assigned before locking the year.
- The income/expense split for ratios comes from `type`, not from this map.

**Each year has its own map**, `data/<year>/groups.json`, because each year brings one-off
categories and regrouping one year must not reshape the others. A shared group name connects years
for analysis, but there is no global category catalog or shared category-to-group assignment.

- **Stored content:** the year's map holds assigned categories the user has set up or used. Unmapped
  used categories are found in that year's rows. Assigned categories are kept when unused, so a year
  can be prepared before its transactions exist. A category leaves the map only when removed while
  unused, or when renamed.
- **Setting a group:** groups are set on the Categories tab (`07`) only; the transaction grid has no
  group column. When a save or commit uses a category with no group, the app takes the group from the
  nearest earlier year that maps the same name. If no earlier year does, the category is saved without
  a group and the Categories tab shows it as missing one. Locking refuses until it has one.
- **Changing an assignment:** any time in an unlocked year, on the Categories tab (`07-ux.md`).
  Changes affect only that year's analysis, never transactions or another year's assignments.
- **Global groups:** add and remove group names in Settings (`07-ux.md`); a group referenced by any
  year's map cannot be removed. To replace a name, add the new name and explicitly reassign categories
  year by year, unlocking years as needed; then remove the old name when unused. No global operation
  silently changes a locked or past year.
- Changing how a recurring category is grouped across years means editing each year's map.

### 2.3 Transaction

One stored row — a real income or expense. Source of truth for recent data. Rows skipped during
import are not stored.

| Field | Type | Notes |
|-------|------|-------|
| `date` | date | Transaction day (no time) |
| `amount` | decimal | Signed cash-flow amount, retained after import and commit (`03-import-and-profiles.md`); rewritable for currency conversion |
| `currency` | string | Recorded per row |
| `type` | `income` \| `expense` | Defaults from amount sign; overridable |
| `rawDescription` | string | Original bank text (empty for manual cash rows) |
| `category` | string | Free-text category within the `type` pool |
| `notes` | string? | Free-text annotation |

No id/hash, no origin, no audit fields, no `group` column (derived), no status. Income "who /
which company" needs no dedicated fields — the `category` carries the person, the `rawDescription`
the payer.

The type is independent of the amount sign after import. For example, a positive expense is a
refund that reduces spending; changing type does not discard or flip the amount. Analysis derives
spending and income from both fields without changing stored rows (`06-analysis.md`).

### 2.4 CategoryRule

A text pattern mapped to an income/expense category pool or to a global skip action. Three fields:

| Field | Type | Notes |
|-------|------|-------|
| `pattern` | string | Matched as a case-insensitive **substring** of the normalized `rawDescription` (`04-categorization.md`) |
| `type` | `income` \| `expense` \| `skip` | Income/expense rules are evaluated only for rows of that amount-sign type; `skip` is global and drops the row at commit |
| `category` | string? | Target category when `type` is income/expense |

For a row's type, matching rules from that type's pool and global skip rules compete; the **longest
pattern wins**, ties break by order in `rules.json`. A category rule never changes the row's type.
Disable a rule by deleting it. There is no match-type, priority, or fuzzy option.

### 2.5 BankProfile

How to parse one bank's CSV format, including how to determine currency. Editable; stored in
`config/bank-profiles.json`. Full field reference and examples in `03-import-and-profiles.md`.

| Field | Type | Notes |
|-------|------|-------|
| `name` | string | Human label |
| `defaultCurrency` | string | ISO code used when no `currencyColumn` |
| `currencyColumn` | string? | Optional source column giving per-row currency |
| `delimiter` | string | field delimiter |
| `dateColumn` / `dateFormat` | string | source column + `strftime` format (datetime truncated to day) |
| `amountColumn` | string | the **signed** amount column (negative = expense) |
| `decimalSeparator` | string | the amount's decimal character, `","` or `"."` (all other non-digit/sign characters are stripped) |
| `descriptionColumns` | string[] | columns concatenated into `rawDescription` |

Files are always read as UTF-8; a byte-order mark, if present, is stripped automatically (no
`encoding` field). A **header row is required** (columns are referenced by name), so there is no
`hasHeader`/`skipRows`. Sign meaning is fixed (negative = expense), not a configured convention.

### 2.6 HistoricalSummary

Aggregate-only past data, by type + category, folding to groups via the map.

| Field | Type | Notes |
|-------|------|-------|
| `year` | int | the year folder |
| `type` | `income` \| `expense` | |
| `category` | string | free-text category |
| `currency` | string | never converted |
| `amount` | decimal | annual sum |

Annual only (no month, no id). Stored one `summary.csv` per year (`02-storage.md`,
`05-historical-data.md`).

### 2.7 Income

Income is a transaction with `type = income` and an income-pool category — no separate entity, no
period field; it aggregates by date like everything else. It comes primarily from bank statements
(imported as ordinary rows); income not on any statement is hand-entered.

## 3. Currency

- A transaction's `currency` comes from the profile's `currencyColumn` when present, else the
  profile's `defaultCurrency`. It is not globally fixed.
- The **amount is validated on parse**: a value that doesn't parse under the profile's
  `decimalSeparator` is **reported and skipped** in review, never silently accepted
  (`03-import-and-profiles.md`). There is no allowed-currency list; the row's currency is whatever
  the column or default gives.
- The app never auto-converts. Foreign-currency rows are **rewritten explicitly** — inline or via
  bulk conversion at a constant user-entered rate (`03-import-and-profiles.md`, `07-ux.md`) —
  overwriting `amount` with the converted value, setting `currency` to the target, and optionally
  appending the original amount, currency, and rate to `notes`. No exchange-rate catalog is stored.
- Analysis never sums across currencies; cross-currency comparison uses unitless ratios
  (`06-analysis.md`). In practice each year is a single currency; a one-time mid-year move makes
  exactly that year contain two currencies, read as **two segments** — like two short years.

## 4. Skipping (no deduplication)

- **No deduplication.** No stored id/hash, no duplicate detection. Re-importing the same file
  produces duplicate rows; the remedy is to not do that, or bulk-delete a range (`07-ux.md`) and
  re-import.
- **Skipped rows are not stored.** Rows dropped in review (matched by a `type=skip` rule or
  removed by hand) are never written.
- **Rules run at import.** Nothing records auto-vs-manual; after a row is saved its category is
  just a value, edited inline or in bulk thereafter (`07-ux.md`).
