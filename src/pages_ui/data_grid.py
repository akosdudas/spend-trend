"""The Data spreadsheet: import + inline edit. See specs/07-ux.md §2.3, specs/03, specs/04."""

from __future__ import annotations

from datetime import date as Date
from decimal import Decimal, InvalidOperation
from typing import Literal, cast
from uuid import uuid4

import pandas as pd
import streamlit as st

from src.categorize.rules_engine import StagedRow, categorize_rows, count_matches, normalize
from src.domain.models import CategoryRule, Transaction
from src.importer.parse import parse_csv_bytes
from src.storage import config_store, year_store

COLUMNS = [
    "_row_id",
    "source",
    "date",
    "amount",
    "currency",
    "type",
    "rawDescription",
    "category",
    "notes",
    "skip",
]


def _needs_attention(t: Transaction) -> bool:
    return t.category.strip() == ""


def _committed_key(year: int) -> str:
    return f"committed_{year}"


def _committed_ids_key(year: int) -> str:
    return f"committed_ids_{year}"


def _get_committed(data_home, year: int) -> list[Transaction]:
    """The year's committed rows, loaded from disk once per session and mutated in place after.

    Never re-read from disk mid-session: every edit here updates this same list and writes it
    out, but the *next* render reuses this list rather than reloading what was just written. That
    matters for st.data_editor: handing the widget a structurally fresh object every rerun (even
    from the same underlying data) makes Streamlit treat it as changed externally, which breaks
    the @st.fragment isolation below and causes a full-page rerun on every other edit.
    """
    key = _committed_key(year)
    if key not in st.session_state:
        st.session_state[key] = year_store.load_transactions(data_home, year)
    ids_key = _committed_ids_key(year)
    if ids_key not in st.session_state:
        st.session_state[ids_key] = [uuid4().hex for _ in st.session_state[key]]
    return st.session_state[key]


def _recent_categories(committed: list[Transaction]) -> str:
    """Help text for free-text category entry, including categories already in use."""
    seen = {t.category for t in committed if t.category}
    seen.update(s.transaction.category for s in st.session_state.staged if s.transaction.category)
    return "Recent values: " + (", ".join(sorted(seen)) if seen else "none yet")


def _row_dict(source: str, t: Transaction, skip: bool, row_id: str) -> dict:
    return {
        "_row_id": row_id,
        "source": source,
        "date": t.date,
        "amount": float(t.amount),
        "currency": t.currency,
        "type": t.type,
        "rawDescription": t.rawDescription,
        "category": t.category,
        "notes": t.notes,
        "skip": skip,
    }


def _row_to_transaction(row: dict) -> Transaction:
    date_value = row["date"]
    if hasattr(date_value, "date"):
        date_value = date_value.date()
    if pd.isna(date_value):
        date_value = Date.today()
    try:
        raw_amount = row["amount"]
        amount = Decimal("0") if pd.isna(raw_amount) else Decimal(str(round(float(raw_amount), 2)))
    except (InvalidOperation, TypeError, ValueError):
        amount = Decimal("0")
    raw_type = row.get("type")
    type_ = "expense" if raw_type is None or pd.isna(raw_type) else raw_type

    def text_value(name: str) -> str:
        value = row.get(name)
        if value is None or pd.isna(value):
            return ""
        text = str(value).strip()
        return "" if text.casefold() in {"none", "nan", "nat"} else text

    return Transaction(
        date=date_value,
        amount=amount,
        currency=text_value("currency"),
        type=type_ if type_ in ("income", "expense") else "expense",
        rawDescription=text_value("rawDescription"),
        category=text_value("category"),
        notes=text_value("notes"),
    )


def _default_row_date(year: int, committed: list[Transaction]) -> Date:
    in_year = [t.date for t in committed if t.date.year == year]
    in_year.extend(s.transaction.date for s in st.session_state.staged if s.transaction.date.year == year)
    if in_year:
        return max(in_year)
    return Date.today() if year == Date.today().year else Date(year, 1, 1)


def _default_currency(committed: list[Transaction]) -> str:
    recent = [t for t in committed if t.currency]
    recent.extend(s.transaction for s in st.session_state.staged if s.transaction.currency)
    return max(recent, key=lambda t: t.date).currency if recent else "EUR"


def _has_manual_row_content(row: dict, default_date: Date) -> bool:
    """Ignore the untouched dynamic blank line so it cannot become a zero-value transaction."""
    skip = row.get("skip", False)
    if skip is not None and not pd.isna(skip) and bool(skip):
        return True
    for field in ("rawDescription", "category", "notes"):
        value = row.get(field)
        if (
            value is not None
            and not pd.isna(value)
            and str(value).strip().casefold()
            not in {
                "",
                "none",
                "nan",
                "nat",
            }
        ):
            return True
    amount = row.get("amount")
    if amount is not None and not pd.isna(amount) and float(amount) != 0:
        return True
    date_value = row.get("date")
    if date_value is not None and not pd.isna(date_value):
        if hasattr(date_value, "date"):
            date_value = date_value.date()
        if date_value != default_date:
            return True
    return row.get("type") == "income"


def _ensure_state() -> None:
    if "staged" not in st.session_state:
        st.session_state.staged = []
    if "upload_version" not in st.session_state:
        st.session_state.upload_version = 0
    if "grid_version" not in st.session_state:
        st.session_state.grid_version = 0
    if "pending_closed_years" not in st.session_state:
        st.session_state.pending_closed_years = None


def render(data_home) -> None:
    st.header("Data")
    _ensure_state()

    rules = config_store.load_rules(data_home)
    profiles = config_store.load_bank_profiles(data_home)

    _render_import_section(data_home, profiles, rules)

    years = sorted(set(year_store.list_years(data_home)) | {Date.today().year})
    default_year = Date.today().year
    year = st.selectbox(
        "Year", years, index=years.index(default_year) if default_year in years else len(years) - 1
    )
    assert year is not None  # a non-empty options list always yields a selection

    year_kind = year_store.year_state(data_home, year)
    if year_kind == "summarized":
        st.warning(f"{year} is closed. Reopen it in Settings to edit its transactions.")
        _render_row_actions(data_home, [], year)
        return

    needs_attention_only = st.checkbox(
        "Needs attention only (uncategorized)",
        key="needs_attention_only",
        on_change=_reset_grid_for_filter_change,
    )
    _grid(data_home, year, needs_attention_only)


def _reset_grid_for_filter_change() -> None:
    """Discard the other filter view's widget snapshot and rebuild from current row state."""
    st.session_state.grid_version += 1


@st.fragment
def _grid(data_home, year: int, needs_attention_only: bool) -> None:
    """The editable table. A fragment: edits here rerun only this piece, not the whole page —
    which is what keeps the page from jumping/scrolling on every keystroke or checkbox click.

    A hidden session-only row ID keeps edits attached to the same transaction when rows are
    sorted, added, removed, or filtered. The visible set remains authoritative: hidden rows are
    preserved separately, while deletions and additions are reconciled by row ID.
    """
    committed = _get_committed(data_home, year)
    original_committed = list(committed)
    staged = st.session_state.staged
    default_row_date = _default_row_date(year, committed)

    committed_ids = st.session_state[_committed_ids_key(year)]
    hidden_committed = [
        (t, row_id)
        for t, row_id in zip(committed, committed_ids, strict=True)
        if needs_attention_only and not _needs_attention(t)
    ]
    shown_committed = [
        (t, row_id)
        for t, row_id in zip(committed, committed_ids, strict=True)
        if not (needs_attention_only and not _needs_attention(t))
    ]
    hidden_staged = [s for s in staged if needs_attention_only and not _needs_attention(s.transaction)]
    shown_staged = [s for s in staged if not (needs_attention_only and not _needs_attention(s.transaction))]

    rows = [_row_dict("committed", t, skip=False, row_id=row_id) for t, row_id in shown_committed]
    rows += [_row_dict("staged", s.transaction, s.skip, row_id=s.row_id) for s in shown_staged]
    df = pd.DataFrame(rows, columns=COLUMNS)
    # A plain object column of datetime.date can segfault pyarrow's Arrow conversion in
    # st.data_editor; force a proper datetime64 dtype instead.
    df["date"] = pd.to_datetime(df["date"])

    edited = st.data_editor(
        df,
        num_rows="dynamic",
        use_container_width=True,
        hide_index=True,
        key=f"grid_{year}_{needs_attention_only}_{st.session_state.grid_version}",
        column_config={
            "_row_id": None,
            "source": st.column_config.TextColumn("Status", disabled=True),
            "date": st.column_config.DateColumn("Date", format="YYYY-MM-DD", default=default_row_date),
            "amount": st.column_config.NumberColumn("Amount", format="%.2f", default=0.0),
            "currency": st.column_config.TextColumn("Currency", default=_default_currency(committed)),
            "type": st.column_config.SelectboxColumn(
                "Type", options=["income", "expense"], default="expense"
            ),
            "rawDescription": st.column_config.TextColumn("Description"),
            "category": st.column_config.TextColumn("Category", help=_recent_categories(committed)),
            "notes": st.column_config.TextColumn("Notes"),
            "skip": st.column_config.CheckboxColumn("Skip"),
        },
    )

    edited_committed: list[tuple[Transaction, str]] = []
    edited_staged: list[StagedRow] = []
    for row in edited.to_dict("records"):
        if row.get("source") != "committed" and not _has_manual_row_content(row, default_row_date):
            continue
        row_id = str(row.get("_row_id") or uuid4().hex)
        transaction = _row_to_transaction(row)
        if row.get("source") == "committed":
            edited_committed.append((transaction, row_id))
        else:
            edited_staged.append(
                StagedRow(transaction=transaction, skip=bool(row.get("skip", False)), row_id=row_id)
            )

    st.session_state.staged = hidden_staged + edited_staged

    final_committed = hidden_committed + edited_committed
    same_year = [(t, row_id) for t, row_id in final_committed if t.date.year == year]
    by_other_year: dict[int, list[tuple[Transaction, str]]] = {}
    for transaction, row_id in final_committed:
        if transaction.date.year != year:
            by_other_year.setdefault(transaction.date.year, []).append((transaction, row_id))

    st.session_state[_committed_key(year)] = [t for t, _ in same_year]
    st.session_state[_committed_ids_key(year)] = [row_id for _, row_id in same_year]
    same_year_rows = [t for t, _ in same_year]
    if same_year_rows != original_committed:
        year_store.save_transactions(data_home, year, same_year_rows)
    for other_year, entries in by_other_year.items():
        # A row's date moved into another year: that year's own cache (if it has one this
        # session) needs the row too, so switching to it doesn't show a stale committed list.
        other_key = _committed_key(other_year)
        other_ids_key = _committed_ids_key(other_year)
        other_rows = [t for t, _ in entries]
        if other_key in st.session_state:
            st.session_state[other_key] = st.session_state[other_key] + other_rows
            st.session_state[other_ids_key] = st.session_state[other_ids_key] + [
                row_id for _, row_id in entries
            ]
        year_store.append_transactions(data_home, other_year, other_rows)

    # This summary and its action must rerender with the editor fragment. Keeping it in the
    # parent page leaves the commit count stale after a fragment-only edit to Skip.
    _render_commit_section(data_home)
    _render_row_actions(data_home, [t for t, _ in same_year], year)


def _render_import_section(data_home, profiles: dict, rules: list[CategoryRule]) -> None:
    with st.expander("Import files", expanded=False):
        if not profiles:
            st.info("No bank profiles configured yet — add one on the Profiles screen.")
            return
        uploaded = st.file_uploader(
            "Add CSV files",
            type="csv",
            accept_multiple_files=True,
            key=f"uploader_{st.session_state.upload_version}",
        )
        if not uploaded:
            return
        choices = {}
        for f in uploaded:
            choices[f.name] = st.selectbox(
                f"Profile for {f.name}",
                list(profiles.keys()),
                key=f"profile_{f.name}_{st.session_state.upload_version}",
            )
        if st.button("Stage files"):
            errors = []
            for f in uploaded:
                profile = profiles[choices[f.name]]
                result = parse_csv_bytes(f.getvalue(), profile)
                staged_new = [StagedRow(transaction=t) for t in result.rows]
                categorize_rows(staged_new, rules)
                st.session_state.staged.extend(staged_new)
                errors.extend(result.errors)
            st.session_state.upload_version += 1
            st.session_state.grid_version += 1
            if errors:
                st.session_state["last_import_errors"] = [
                    f"line {e.line_number}: {e.message}" for e in errors
                ]
            st.rerun()

    if st.session_state.get("last_import_errors"):
        st.error(f"{len(st.session_state['last_import_errors'])} row(s) failed to parse and were skipped:")
        for msg in st.session_state["last_import_errors"][:20]:
            st.caption(msg)
        st.session_state["last_import_errors"] = None


def _commit(data_home, to_commit: list[Transaction]) -> None:
    """Commit, and keep any already-touched per-year committed caches in sync (see _get_committed)."""
    year_store.commit_transactions(data_home, to_commit)
    by_year: dict[int, list[Transaction]] = {}
    for t in to_commit:
        by_year.setdefault(t.date.year, []).append(t)
    for y, rows in by_year.items():
        key = _committed_key(y)
        if key in st.session_state:
            st.session_state[key] = st.session_state[key] + rows
            st.session_state[_committed_ids_key(y)] = st.session_state[_committed_ids_key(y)] + [
                uuid4().hex for _ in rows
            ]


def _render_commit_section(data_home) -> None:
    staged = st.session_state.staged
    if not staged:
        return
    to_commit = [s.transaction for s in staged if not s.skip]
    skipped_count = len(staged) - len(to_commit)
    st.write(f"**{len(staged)} staged row(s)** — {len(to_commit)} to commit, {skipped_count} marked skip.")

    if st.session_state.pending_closed_years:
        closed_years = st.session_state.pending_closed_years
        st.warning(f"Target year(s) {', '.join(map(str, closed_years))} are closed.")
        col1, col2 = st.columns(2)
        if col1.button("Reopen and commit"):
            for y in closed_years:
                year_store.reopen_year(data_home, y)
            _commit(data_home, to_commit)
            st.session_state.staged = []
            st.session_state.pending_closed_years = None
            st.rerun()
        if col2.button("Cancel commit"):
            st.session_state.pending_closed_years = None
            st.rerun()
        return

    if st.button(f"Commit {len(to_commit)} row(s)"):
        closed_years = sorted(
            {t.date.year for t in to_commit if year_store.year_state(data_home, t.date.year) == "summarized"}
        )
        if closed_years:
            st.session_state.pending_closed_years = closed_years
            st.rerun()
        else:
            _commit(data_home, to_commit)
            st.session_state.staged = []
            st.rerun()


def _render_row_actions(data_home, committed: list[Transaction], year: int) -> None:
    committed_ids = st.session_state.get(_committed_ids_key(year), [])
    staged = st.session_state.staged
    if not committed and not staged:
        return

    with st.expander("Row actions (split / make a rule)", expanded=False):
        labels = {
            **{
                row_id: f"[saved] {t.date} {t.amount} {t.rawDescription[:40]}"
                for t, row_id in zip(committed, committed_ids, strict=True)
            },
            **{
                s.row_id: (
                    f"[staged] {s.transaction.date} {s.transaction.amount} "
                    f"{s.transaction.rawDescription[:40]}"
                )
                for s in st.session_state.staged
            },
        }
        selected = st.selectbox("Row", list(labels.keys()), format_func=lambda rid: labels[rid])
        assert selected is not None  # a non-empty options list always yields a selection
        col1, col2 = st.columns(2)
        if col1.button("Split row"):
            _open_split_dialog(data_home, selected, year)
        if col2.button("Make a rule from this row"):
            _open_make_rule_dialog(data_home, selected, year)


@st.dialog("Split row")
def _open_split_dialog(data_home, rid: str, year: int) -> None:
    committed_ids = st.session_state[_committed_ids_key(year)]
    is_committed = rid in committed_ids
    committed = _get_committed(data_home, year)
    idx = (
        committed_ids.index(rid)
        if is_committed
        else next(i for i, staged_row in enumerate(st.session_state.staged) if staged_row.row_id == rid)
    )
    orig = committed[idx] if is_committed else st.session_state.staged[idx].transaction

    st.write(f"Original: {orig.date} {orig.amount} {orig.currency} — {orig.rawDescription}")
    remaining = st.number_input("Remaining amount on original row", value=float(orig.amount), format="%.2f")
    split_amount = st.number_input("Split-off amount", value=0.0, format="%.2f")
    split_category = st.text_input("Split-off category")

    if st.button("Confirm split"):
        new_row = Transaction(
            date=orig.date,
            amount=Decimal(str(round(split_amount, 2))),
            currency=orig.currency,
            type=orig.type,
            rawDescription=orig.rawDescription,
            category=split_category,
            notes=orig.notes,
        )
        orig.amount = Decimal(str(round(remaining, 2)))
        if is_committed:
            committed[idx] = orig
            committed.append(new_row)
            st.session_state[_committed_ids_key(year)].append(uuid4().hex)
            year_store.save_transactions(data_home, year, committed)
        else:
            st.session_state.staged[idx].transaction = orig
            st.session_state.staged.append(StagedRow(transaction=new_row))
        st.session_state.grid_version += 1
        st.rerun()


@st.dialog("Make a rule from this row")
def _open_make_rule_dialog(data_home, rid: str, year: int) -> None:
    committed_ids = st.session_state[_committed_ids_key(year)]
    is_committed = rid in committed_ids
    if is_committed:
        orig = _get_committed(data_home, year)[committed_ids.index(rid)]
    else:
        orig = next(s.transaction for s in st.session_state.staged if s.row_id == rid)

    pattern = st.text_input("Pattern", value=normalize(orig.rawDescription))
    type_ = st.selectbox("Type", ["expense", "income", "skip"], index=0 if orig.type == "expense" else 1)
    assert type_ is not None  # a non-empty options list always yields a selection
    category = None
    if type_ != "skip":
        category = st.text_input("Category", value=orig.category)

    staged_descs = [s.transaction.rawDescription for s in st.session_state.staged]
    committed_descs = [t.rawDescription for t in _get_committed(data_home, year)]
    st.caption(
        f"Matches {count_matches(pattern, staged_descs)} staged row(s) and "
        f"{count_matches(pattern, committed_descs)} committed row(s) in {year}."
    )

    scope = st.radio("Apply to", ["These staged rows only", "Save the rule (future imports too)"])

    if st.button("Apply"):
        rule = CategoryRule(
            pattern=pattern.strip(), type=cast(Literal["income", "expense", "skip"], type_), category=category
        )
        categorize_rows(st.session_state.staged, [rule])
        if scope == "Save the rule (future imports too)":
            all_rules = config_store.load_rules(data_home)
            all_rules.append(rule)
            config_store.save_rules(data_home, all_rules)
        st.rerun()
