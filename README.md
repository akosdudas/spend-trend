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

This creates `~/.spend-trend-dev/config/` and `data/`, then writes the data-home pointer in the
OS app-support folder. It does not replace existing config or data. Choose another absolute path
with `make setup DATA_HOME=/path/to/data-home`. The former `SPENDTRENDS_HOME` variable and
`spend-trends` pointer file remain supported. The repository never stores personal config or data.

## Run

Start the app in development mode:

```sh
make dev
```

`make dev` uses the same `DATA_HOME` value as `make setup`; pass it to both commands when using a
custom location.

Build a macOS app bundle:

```sh
make build
```

Once running, import a bank CSV under a bank profile (Data screen), set up categorization rules
(Rules screen), and explore spend on the Dashboard and Analyze screens. Existing CSV/JSON data
homes remain readable in place; no conversion is needed.

## Development

- `make check` — run configured frontend and Rust checks/tests
- `make clean` — remove generated frontend and Rust build output

See `AGENTS.md` and `docs/specs/` for repo rules and design details.
