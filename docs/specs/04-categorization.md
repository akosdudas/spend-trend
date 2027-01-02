# 04 — Categorization

At import, the amount sign supplies only a fallback `income`/`expense` type. Every saved rule is
matched against normalized `rawDescription`, regardless of the row's current or amount-sign type. A
winning income/expense rule assigns both type and category; a winning skip rule assigns `type=skip`
and clears category. Rule `type` is validated on load as `income`, `expense`, or `skip`; any other
hand-edited value is an error and never reaches transaction matching. There is no vendor entity.
Entities are in `01-domain-model.md`; rule storage is in `02-storage.md`.

## 1. Normalization (pre-match)

Before matching, both the `rawDescription` and each rule's `pattern` are normalized the same
minimal way (transient, not stored): **lowercase, collapse internal whitespace, trim ends** —
nothing else. A substring match already ignores the volatile noise around the stable merchant
token (store numbers, POS-terminal variants, etc.), so there is nothing to strip.

Because a profile folds the bank's type/label column into `rawDescription`
(`03-import-and-profiles.md`), a pattern can key on the nature of a row, not just the merchant: `salary` → an income type and
category; `exchange` / `topup` / `internal transfer` → skip.

## 2. Matching — substring, longest normalized pattern wins

- A rule **matches** when its normalized `pattern` is a **substring** of the normalized description.
  All income, expense, and skip rules compete for every row; neither the row's current type nor its
  amount-sign type filters the candidates.
- If several rules match, the one with the **longest normalized pattern** wins; ties break by order
  in `rules.json`.
- A winning income/expense rule assigns **both** the row's `type` and its `category`. A winning skip
  rule assigns `type=skip` and clears `category`.
- With no matching rule, a new row keeps its amount-sign default type (negative → expense, positive
  → income) and has a blank category, shown in the needs-attention filter.
- Rule application never changes the signed amount. For example, a shop purchase of -100 and a
  positive chargeback of +20 matched by the same expense rule are both expense, so net spending is
  80 (`06-analysis.md`).

No fuzzy matching, scores, thresholds, or priority. Specificity is controlled by how long a
pattern is chosen to be.

### 2.1 Skip rules

A `type=skip` rule matches by description regardless of amount sign or current type. It assigns
`type=skip` and clears `category`, pre-marking matching rows (transfers, savings moves, card-bill
payments) to be dropped when selected at commit. Skipped rows are never committed to year files
(`01-domain-model.md`); they can be un-skipped in review, left staged by a selective commit
(including across restarts in the staged draft), and a skip rule re-marks them on any re-import.

## 3. Category values

`category` is free text, scoped to the year where it is used or set up; entering a new value is
always allowed. There are no global category entities or validity dates. Rules are global;
income/expense rules target category text plus the type they assign, so a rule can introduce its
target in any imported year. Groups are an analytical fold-up (`01-domain-model.md`).

Renaming a category in one year and type checks global rules assigning that same type for targets
exactly matching the old category name. If any match, show them and offer to update all those targets
to the new name or leave them unchanged; cancel leaves both the year and rules untouched. Explain
that updated rules affect future imports into any year, not already committed rows. Rules assigning
other types and other years are never changed. Renaming into an existing category follows the same
check.

## 4. Manual override

In review the user can set/change `type` and `category` or toggle a row's skip mark by hand; this
wins for that row. Nothing records auto-vs-manual — after commit a value is just a value, edited
by hand thereafter. Type/category/skip overrides never flip the signed amount.

## 5. Learning loop (make a rule)

When the user categorizes a row no rule covered, the app offers **"make a rule from this"** in a
modal that:

- pre-fills `pattern` with the normalized description; the user trims it to the stable token
  (e.g. `k-market`); an **Assign type** dropdown selects the outcome the rule assigns: Income, Expense,
  or Skip. This is not a matching filter. Changing the assigned type clears the selected category.
  Income and Expense show a category dropdown limited to known categories in that pool; Skip has no
  category;
- shows how many **staged** rows and selected-year committed rows the pattern would match, for
  awareness of over-broad patterns;
- offers two explicit actions: **Apply to all staged** applies the selected outcome to staged rows
  only; **Save rule & apply** saves the rule for future imports and applies it to staged rows.

The counts and apply-to-staged actions use the same normalization and substring predicate as rule
matching, but are **description-global**: they have no current-type, amount-sign, or selected target
type filter. Every description match in those scopes is counted, and every matching staged row receives
the selected outcome — income/expense sets both type and category, while skip sets `type=skip` and
clears category.
An empty normalized pattern matches no rows.

Rules are never created silently. Saved rules do not retroactively re-run over committed rows, and
rule saves/deletes do not themselves change committed transactions. Committed rows are updated inline
or by search/date-scoped category assignment in **Bulk edit** (`07-ux.md`).

The Rules screen is for reviewing and deleting saved rules, not editing or creating them
(`07-ux.md`). To change a rule, delete it and make a replacement from a transaction or staged row.
Category renaming may also explicitly update matching rule targets as described above.

The category dropdown offers categories already known from the selected year's categories and rows,
staged rows, or saved rules in that pool. Categories remain free text on transactions; create a new
category there before targeting it from this dialog.

## 6. When rules run

Saved rules run **at import**, on staged rows only. The explicit make-a-rule action can also apply
its selected rule to all description-matching staged rows immediately, as described above. There is
no bulk re-run of saved rules over stored data; mass changes to stored rows use **Bulk edit**
(`07-ux.md`).

Opposite-pair detection is separate from description rules and is enabled by default. Unless
disabled, it runs once after parsing all files in one Stage operation and marks both matched rows
with the existing `skip` outcome. It creates no rule or pair entity and does not rerun after review
edits or over committed rows (`03-import-and-profiles.md`). Matched-row snapshots are staged review
metadata saved only in the staged draft (`02-storage.md`).
