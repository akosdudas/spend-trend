# 04 — Categorization

Income and expense types are determined first from the amount sign. Rules then assign a category
from the matching type's rule pool by matching description text. Global skip rules can mark either
type to be dropped. There is no vendor entity. Entities in `01-domain-model.md`; a rule is defined
in `01`.

## 1. Normalization (pre-match)

Before matching, both the `rawDescription` and each rule's `pattern` are normalized the same
minimal way (transient, not stored): **lowercase, collapse internal whitespace, trim ends** —
nothing else. A substring match already ignores the volatile noise around the stable merchant
token (store numbers, POS-terminal variants, etc.), so there is nothing to strip.

Because a profile folds the bank's type/label column into `rawDescription` (`03`), a pattern
can key on the nature of a row, not just the merchant: `salary` → an income category; `exchange` /
`topup` / `internal transfer` → skip.

## 2. Matching — substring, longest wins

- A category rule is considered only when its type matches the row's amount-sign type. A skip rule
  is considered for either type. A rule **matches** when its normalized `pattern` is a **substring**
  of the normalized description.
- If several rules match, the one with the **longest pattern** wins; ties break by order in
  `rules.json`.
- A winning income/expense rule assigns only its category; it does not change the row's type. A
  winning skip rule pre-marks the row to be dropped.
- No match → **uncategorized** (blank category), shown in the needs-attention filter.

No fuzzy matching, scores, thresholds, or priority. Specificity is controlled by how long a
pattern is chosen to be.

### 2.1 Skip rules

A `type=skip` rule is global and pre-marks matching rows (transfers, savings moves, card-bill
payments) to be dropped at commit, regardless of the amount sign. Skipped rows are not stored (`01`);
they can be un-skipped in review, and a skip rule re-marks them on any re-import.

## 3. Category values

`category` is free text, scoped to the year where it is used or set up; entering a new value is
always allowed. There are no global category entities or validity dates. Rules are global and target
category text, so a rule can introduce its target in any imported year. Groups are an analytical
fold-up (`01-domain-model.md`).

Renaming an expense category in one year checks global expense rules for targets exactly matching
the old category name. If any match, show them and offer to update all those targets to the new name
or leave them unchanged; cancel leaves both the year and rules untouched. Explain that updated rules
affect future imports into any year, not already committed rows. Other rule types and other years are
never changed. Renaming into an existing category follows the same check.

## 4. Manual override

In review the user can set/change `type` and `category` or toggle a row's skip mark by hand; this
wins for that row. Nothing records auto-vs-manual — after commit a value is just a value, edited
by hand thereafter.

## 5. Learning loop (make a rule)

When the user categorizes a row no rule covered, the app offers **"make a rule from this"** in a
modal that:

- pre-fills `pattern` with the normalized description; the user trims it to the stable token
  (e.g. `k-market`); a **Rule set** dropdown selects Income, Expense, or global Skip. Income and
  Expense show a category dropdown limited to known categories in that pool; Skip has no category;
- shows how many **staged** rows and selected-year committed rows the pattern would match, for
  awareness of over-broad patterns;
- offers two explicit actions: **Apply to all staged** applies to staged rows only; **Save rule &
  apply** saves the rule for future imports and applies it to staged rows.

The count uses the same type scope, normalization, and substring predicate as applying the selected
rule to staged rows. Skip rules count matches of either type. An empty normalized pattern matches no
rows.

Rules are never created silently. Saved rules do not retroactively re-run over committed rows;
committed rows are updated inline or by search/date-scoped category assignment in **Bulk edit**
(`07-ux.md`).

The Rules screen is for reviewing and deleting saved rules, not editing or creating them
(`07-ux.md`). To change a rule, delete it and make a replacement from a transaction or staged row.
Category renaming may also explicitly update matching rule targets as described above.

The category dropdown offers categories already known from the selected year's categories and rows,
staged rows, or saved rules in that pool. Categories remain free text on transactions; create a new
category there before targeting it from this dialog.

## 6. When rules run

Saved rules run **at import**, on staged rows only. The explicit make-a-rule action can also apply
its selected rule to staged rows immediately, as described above. There is no bulk re-run of saved
rules over stored data; mass changes to stored rows use **Bulk edit** (`07-ux.md`).
