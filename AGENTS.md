# AGENTS.md

Index for agents working in this repo. The design lives in `docs/specs/` — that is the source of
truth. This file only points to it and states the few repo-wide rules.

## What this is

A local, single-user household spending tracker (import bank CSVs → categorize → analyze). See
`docs/specs/00-overview.md`.

## Where things are

| Topic | Doc |
|-------|-----|
| Goals, principles, scope | `docs/specs/00-overview.md` |
| Entities & relationships | `docs/specs/01-domain-model.md` |
| Storage layout, year lifecycle, saving | `docs/specs/02-storage.md` |
| CSV import & bank-profile format | `docs/specs/03-import-and-profiles.md` |
| Categorization rules | `docs/specs/04-categorization.md` |
| Historical (aggregate) data | `docs/specs/05-historical-data.md` |
| Analysis / dashboards | `docs/specs/06-analysis.md` |
| Screens & workflows | `docs/specs/07-ux.md` |
| Stack, run, app/data separation | `docs/specs/08-tech-stack.md` |
| Code organization: responsibilities, dependencies, design and testing rules | `docs/specs/09-code-organization.md` |
| Desensitized CSV fixtures | `docs/specs/csv-samples/` |

## Working with the specs

Read the relevant spec doc before changing behavior; when behavior changes, update that doc in the
same change and re-check it stays consistent with the others. Keep specs declarative and terse,
and reference other docs by filename (not section number).

## Repo-wide rules

1. **No personal data in the repo, ever** — it is publishable. Real config and data live in an
   external data home; details in `docs/specs/08-tech-stack.md`. Desensitize any sample before
   committing.
2. **Stack and constraints** are defined in `docs/specs/08-tech-stack.md` — follow them rather than
   introducing new dependencies.
