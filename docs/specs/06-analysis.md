# 06 — Analysis

A point-and-click pivot + chart builder plus saved dashboards. Aggregation is plain Rust over
in-memory rows (no SQL).

## 1. The builder

Creating a visualization takes no code or config editing: the user makes four choices with
on-screen controls and the result redraws instantly; **Save as view** is a button.

1. **Group-by** — one or more of: `type`, `category`, `group`, merchant (normalized description),
 month, year, currency. Two dimensions form a grid (e.g. group × month). `group` is derived
   **per year** from that year's category catalog, using globally shared group names (`01`, `02`).
   Different year-local categories assigned to the same group contribute to the same group series;
   changing one year's assignment does not alter another year's totals.
   An unmapped expense category remains visible under its own category name until assigned; it is
   not silently dropped or assigned to a default group.
2. **Measure** — spending and income totals (the default `sum`), or an explicitly selected
 savings or ratio measure. (Count/average are possible later.)
3. **Filters** — optional filters on year, `type`, category, group, merchant, and currency. Add a
   filter, select its property, then choose one or more values from a compact multiselect dropdown.
   Selected fields combine with **AND**, selected values within one field combine with **OR**.
   No selected values means all values for that field. Filter editing is independent of group-by.
4. **Chart type** — table, bar, stacked bar, line, pie.

### Amounts and type

Transaction amounts remain signed cash flow (`01-domain-model.md`). Within each group and currency,
analysis computes **spending = −sum of expense amounts** and **income = sum of income amounts**.
Thus a purchase of −100 and an expense refund of +20 yield spending of 80, including when the same
matching expense rule assigned both rows to expense (`04-categorization.md`). Do not take the absolute
value of individual rows or totals: a net refund may make spending negative. Historical summary
amounts already use these analytical signs (`05-historical-data.md`).

The default `sum` keeps spending and income as distinct, labeled series or table values whenever
both types occur in a group, even if type is not a selected group-by dimension. Never combine them
into an unlabeled total or infer their meaning from a chart title or label. An expense-only or
income-only result shows only the applicable series. The type field, not the amount sign, determines
the series, whether type was assigned by a rule or overridden in review. Filters apply before
aggregation.
Chart axes show the selected group-by values without automatic year/currency suffixes. When a
category or other grouping spans multiple year/currency segments, charts retain separate series and
identify only the extra segment dimensions needed to distinguish them; year or currency already on
the axis is not repeated. Spending is consistently green and income orange in bar and line charts,
with series labels/legends naming the type as well. Pie slices use distinct shades from the selected
type's palette and retain labels; color is not the only type cue.

**Savings = income − spending**, computed within the same group and currency. Savings is a distinct
calculation, never inferred from a mixed-type chart or its title; a saved savings view explicitly
records that measure. A table shows row/column totals separately by type and, when it spans both
types, a **net savings** line and the **savings rate**. Never sum different currencies.

Pie charts cannot faithfully represent negative values or combine unlike share denominators. When
any displayed value is negative, or the result spans multiple types, years, or currencies, show an
explanation and offer another chart type instead of hiding/flipping values or combining those
segments into one pie. Filter to one type, year, and currency before using a pie. Stacked bars scope
each stack to one type/year/currency segment; they never stack spending with income or combine
different years or currencies into a total.

Investigating a spike is done by **filtering the Transactions grid** (`07`) to the category/period in
question — there is no chart-click drill-down.

## 2. Saved views & dashboard

A saved view is a small JSON entry in `saved-views.json`: `name`, `width`
(`quarter`/`half`/`full`), `chart` (`table`/`bar`/`stacked_bar`/`line`/`pie`), `groupBy` (a list
of dimensions), `measure` (`sum`, savings, or one of the ratio measures), and `filters` (selected values by
field; omitted fields mean all values).

The dashboard renders saved views **in list order** in a flow grid: each at its width,
left-to-right, wrapping top-to-bottom (CSS only; charts size to their cell). Reorder via up/down
or by editing `saved-views.json`.

The built-in dashboard **Spending by category** chart defaults to expense-only and is separate from
saved views and the current ad-hoc builder filters. Its settings are editable and saved in
`saved-views.json` as a tagged built-in view.

Pre-seeded starter views (editable like any other):

- **Current-year summary** — a table of expense categories/groups and income categories with
  sums, plus **total expenditure, total income, net savings, savings rate**; toggle category ↔
  group granularity; switch year.
- Spend vs income by year, and savings rate by year — the **trend** views.
- Spending by group this year (share) and monthly spending by group.
- Top merchants this year.
- Needs attention (uncategorized).

## 3. Comparisons

Comparisons are expressed in the builder: time on an axis for a trend; multiple periods as series
for year-over-year; a delta table (period A vs B per group). Views spanning legacy years fall
back to annual granularity (`05`).

## 4. No outlier detection

The app does not compute or flag outliers. An outlier is something the user notices on a chart and
then acts on (re-categorize, investigate) — this keeps the app simple and avoids misleading
automatic flags.

## 5. Currency

Currency is a per-row column; the engine **never sums across currencies**. In practice each year
is a single currency, so this is invisible — except the one mid-year move year, which contains two
currencies and reads as **two segments** (like two short years). A value total is always within a
single currency; the move year yields one total per segment. No conversion is performed.

### 5.1 Ratio measures (unitless, cross-currency-comparable)

Computed within a currency-segment (same-currency numerator and denominator), so they form one
continuous series across the move:

| Measure | Definition |
|---------|------------|
| Savings rate | (income − spend) / income |
| Spend as % of income | spend / income |
| Group share of spend | group spend / total spend |

Income and spend are split by the explicit `type` (`01`). Group shares are over expense
groups. These are the cross-year, cross-currency workhorses.

## 6. Planning groundwork

Spend-vs-income and multi-year savings-rate trends are groundwork for later
sabbatical/retirement projection (out of scope now). Combining multi-currency balances into a
single net-worth figure would need a manually entered rate at that time; no live FX is planned.
