# spend-trend

A local, single-user household spending tracker: import bank CSVs, categorize transactions, and
analyze spend over time. The desktop app uses Tauri 2, a Rust backend, and a React + TypeScript
frontend. See `docs/specs/` for the full design.

## Prerequisites (macOS)

Install Apple's command-line build tools and the Rust and frontend toolchains:

```sh
xcode-select --install
brew install rust node pnpm
```

Tauri requires Xcode Command Line Tools for desktop builds. Homebrew's `rust` provides Rust and
Cargo; `node` provides Node.js and npm; `pnpm` is the package manager used by this repo. See the
[Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for details.

Restart the terminal if needed, then check that the tools are on `PATH`:

```sh
rustc --version
cargo --version
node --version
pnpm --version
```

Run these steps once before `make init`.

macOS is the first packaged target. The app code is designed to remain portable to Windows and
Linux.

## Setup

Install the project's frontend and Rust dependencies:

```sh
make init
```

Set up the local data home:

```sh
make setup
```

Point the app at your data folder. The path must be an existing absolute folder (or a symlink to one)
outside the repo:

```sh
make setup DATA_HOME=/absolute/path/to/data-home
```

This writes the path to the pointer file `~/Library/Application Support/spend-trend/location`. It
does not create or change any data. The app creates `config/` and `data/` on first use. Running
`make setup` without `DATA_HOME` prints usage and the current path. The former `SPENDTRENDS_HOME`
variable and `spend-trends` pointer file remain supported. The repository never stores personal
config or data.

## Run

Start the app in development mode:

```sh
make dev
```

`make dev` and the packaged app use the same data home: the one in the pointer file written by
`make setup`. There is no separate development folder.

Build a macOS app bundle:

```sh
make build
```

Once running, set up a bank profile (Settings screen), import bank CSVs (Transactions screen), set up categorization rules
(Rules screen), and explore spend on the Dashboard and Analyze screens. Existing CSV/JSON data
homes remain readable in place; no conversion is needed.

## Development

- `make check` — run configured frontend and Rust checks/tests
- `make clean` — remove generated frontend and Rust build output

See `AGENTS.md` and `docs/specs/` for repo rules and design details.
