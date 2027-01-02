# 08 — Tech Stack

## 1. Summary

| Concern | Choice |
|---------|--------|
| Desktop shell | **Tauri 2** — native window, Rust application process, system webview |
| Backend | **Rust** — domain logic, file I/O, CSV import, categorization, aggregation |
| Frontend | **React + TypeScript + Vite** — local single-page application |
| Backend interface | Tauri commands with serialized request/response values; no localhost server |
| Storage | Plain CSV and JSON files in the external data home; no database |
| Run | `make dev` for development; `make build` creates a macOS `.app` bundle |

The first packaged target is macOS. Keep application logic and file handling portable so Windows
and Linux builds can be added without changing the data format or core behavior.

## 2. Rationale

Tauri connects the Rust backend directly to the TypeScript frontend and uses the operating
system's webview rather than shipping a separate browser runtime. The app is small and local, so
its workload does not need a database or a web server. CSV and JSON remain the source of truth
and stay usable without the app.

The frontend owns presentation and interaction state, including the in-memory staged review queue
and its draft write scheduling. Rust owns domain rules and all persistent file operations, including
loading, saving, and clearing the staged draft (`02-storage.md`). UI code requests explicit
operations through Tauri commands instead of accessing arbitrary filesystem paths.

## 3. Dependencies and version policy

The Rust backend uses `serde` and `serde_json` for JSON, `csv` for CSV, `chrono` for dates, and
`rust_decimal` for exact decimal amounts. Tauri's dialog plugin provides native file selection.
The frontend uses React, TypeScript, and Vite; TanStack Table provides the editable data grid and
ECharts provides charts.

Pin direct Rust crate and npm dependency versions in their lockfiles. Prefer established releases
over newly published major versions. Upgrade deliberately and run the complete check and desktop
smoke workflow after upgrades.

On macOS, development requires Rust and Cargo, Node.js, pnpm, and Xcode Command Line Tools.
`make init` installs frontend packages and fetches Rust crates; `make setup DATA_HOME=/path` records
the data home in the pointer; `make dev` starts the app; `make build` packages the macOS app;
and `make check` runs frontend and Rust checks/tests.

## 4. Project shape

The repository contains code, specs, lockfiles, and desensitized samples only. Config and
personal data remain in the external data home (`02-storage.md`). The Rust application is under
`backend/`; the React frontend is under `frontend/`; built frontend assets are generated locally.
Rust unit tests live with backend modules. Frontend component tests live under `frontend/tests/`;
cross-layer and desktop smoke tests live under the repository's root `tests/` directory.

## 5. App and data separation

The repo is publishable and contains zero personal data. The data home stays outside the repo,
and the app refuses a data home inside the working tree. `.gitignore` excludes local build output,
environment files, and accidental in-repo `config/` or `data/` directories. The app preserves the
CSV/JSON layout described in `02-storage.md`; existing data homes open in place without conversion.

## 6. Locating the data home

The data-home pointer remains a one-line file in the per-user app support directory:
`~/Library/Application Support/spend-trend/location` on macOS and
`~/.spend-trend/location` elsewhere. Resolve the data home in this order: `--data-dir`,
`SPEND_TREND_HOME`, legacy `SPENDTRENDS_HOME`, the new pointer file, then the legacy
`spend-trends` pointer. These options work for development and packaged runs.

`make setup DATA_HOME=/path` validates an existing absolute folder outside the repo and writes it to the
pointer; it never creates or modifies data. The app creates `config/` and `data/` on first use.
Development (`make dev`) and packaged runs use the same pointer. `--data-dir` or `SPEND_TREND_HOME`
override it for a single launch. If no data home is configured, show a clear startup error with
those setup instructions. The app does not silently choose a data home.
