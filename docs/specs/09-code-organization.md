# 09 — Code Organization

Standing rules for placing and structuring code. Stack and Rust/frontend ownership are in
`08-tech-stack.md`; on-disk formats and year locking are in `02-storage.md`.

## 1. Layout

- The Rust application lives in top-level `backend/`, with source under `backend/src/`.
- The React application lives in top-level `frontend/`, with source under `frontend/src/`.
- Organize by responsibility. Backend code is grouped by layer and then subject; frontend code by
  feature, apart from what is genuinely shared.
- Create a file or directory only when there is code for it.

## 2. Backend responsibilities

| Layer | Owns | Does not |
|-------|------|----------|
| Entry and composition | Startup, state, wiring, command registration | Hold use-case or domain logic |
| Commands | Tauri adaptation: receive arguments, call one operation, return the result | Make domain decisions, parse files, build data paths |
| Application | Use cases: preconditions, decisions across domain and stored state, order of effects | Depend on Tauri, know file encodings or paths |
| Domain | Data types, invariants, and calculations: parse, validate, match, group, sum | Do I/O, or read the environment or clock |
| Storage | Data-home resolution, paths, CSV/JSON mechanics, safe save, reading and writing year state, lock markers, and the staged draft | Decide categories, locking, or workflow |

- Dependencies point inward: commands → application → domain and storage; storage → domain.
  Domain depends on no other layer.
- **Application versus storage:** storage reports what is on disk and performs the requested read
  or write; application decides whether and when it happens. Detecting that a year is locked is
  storage; refusing an edit because it is locked is application.
- A command may call storage directly when no use-case decision is involved. Do not add
  pass-through layers.
- Expose the narrowest visibility that works (private, then `pub(crate)`, then `pub`).

## 3. Frontend responsibilities

| Unit | Owns |
|------|------|
| App shell | Screen selection, layout, state shared across features |
| Screen | Composition of one feature |
| Hook | Stateful interaction and side effects |
| Component | Rendering from props, emitting events, local UI state |
| API boundary | Every Tauri `invoke` call |

- TypeScript is the GUI: it renders, manages interaction state (including staged imports and the
  in-memory draft queue), and performs presentation-only transformations such as display sorting,
  filtering, and formatting. It does not implement application or domain logic. Draft persistence
  is requested through the API boundary; Rust validates and writes the staged draft and year files
  (`02-storage.md`).
- There are only two transaction structures: `CommittedTransaction` and `StagedTransaction`, which
  extends it with review metadata. Inheritance shares fields; it does not imply a lifecycle transition.
  The lifecycle is one-way: CSV preview → staged row → committed row at commit, and committed rows
  never re-enter staging (`03-import-and-profiles.md`).
- CSV previews become staged rows at the API boundary. `api.ts` owns the single Rust serializer.
  Rust results update existing staged rows immutably, preserving their metadata; this is not a
  committed-to-staged conversion. `transactionConversion.ts` contains only `toCommittedTransactions`,
  used at commit. Fields are explicitly constructed rather than deleted, nulled, or rest-destructured.
- Rust owns application and domain logic (`08-tech-stack.md`). Parsing bank data, matching and
  applying rules, money arithmetic, and aggregation are requested from Rust, including for unsaved
  rows. Rust validates all values before applying or persisting them; UI validation is advisory.
- Screens and hooks call the API boundary; components receive data and callbacks.
- A feature does not reach into another feature's internals. Code used by several features moves
  to a shared place.

## 4. Design style

Object-oriented means small units that own their data and invariants and expose a narrow surface,
composed rather than inherited. It does not require classes.

- **Rust:** structs with `impl` blocks for state and invariants, enums with exhaustive `match` for
  closed sets, free functions for stateless operations.
- **React/TypeScript:** function components, custom hooks, pure functions, and typed data. No
  component inheritance.

| Principle | Rule |
|-----------|------|
| Single responsibility | A unit has one reason to change: a file format, rule set, use case, or piece of UI |
| Open/closed | Extend closed sets through an enum or typed table, not scattered conditionals |
| Liskov substitution | Trait implementations and wrapper components keep the contract of what they replace, including errors and side effects |
| Interface segregation | Accept only what is used (`&[Transaction]`, not all application state; specific props, not a whole workspace) |
| Dependency inversion | Domain logic takes values and returns values; callers supply I/O results. Components get callbacks, not the API |

## 5. Abstraction

- Start concrete. Add a trait or interface when there is a second implementation, or a boundary
  that cannot otherwise be tested or kept one-directional.
- Share a helper or component on its second real use, when both uses change for the same reason.
- Split a module or component when it has separate responsibilities, not to meet a line count.
- Prefer standard language and library features. A new dependency follows `08-tech-stack.md`.
- Use `Result<_, String>` for user-visible errors; introduce a typed error when a caller must
  branch on the failure.

## 6. Wire boundary

- Rust serialized types define the wire format; TypeScript wire types mirror them.
- Command and argument names appear in TypeScript only in the API boundary.
- Wire names are camelCase, mapped with `serde`; a Rust `kind` serializes as `type`.
- Rule-set responses include Rust-computed `conflictingPatterns` for the advisory Rules-screen
  warning. This is response metadata, not a stored rule field (`02-storage.md`, `07-ux.md`).
- A type lives with the layer that gives it meaning. A separate transfer or storage type is added
  only when its shape differs.
- Unknown keys in pass-through JSON (saved views, settings) survive a load and save. Rule files are
  the exception: rule saves/deletes use only `pattern`/`type`/`category` and may drop unknown keys
  (`02-storage.md`). The staged draft also drops unknown keys on save.
- A contract change updates both sides, affected tests, and specs together.

## 7. Testing

- Test behavior at the layer that owns it: domain rules without I/O, storage formats and safe save
  with temporary directories, use cases across domain and storage.
- Test serialized field names where Rust and TypeScript could drift.
- Rust tests live with backend modules, frontend tests under `frontend/tests/`, and cross-layer
  tests under root `tests/` (`08-tech-stack.md`). `pnpm test:integration` mocks the Tauri boundary
  to verify CSV staging, draft persistence and selective-commit orchestration, and serialization
  for every row-sending command. Rust storage tests cover staged-draft round trips, review metadata,
  validation, and clearing; Rust import tests also cover a synthetic CSV → pair detection → commit
  → reload workflow, selective commits over actual draft files, and failed commits leaving the
  draft unchanged. `pnpm check` includes both suites.
- A structure-only change preserves behavior; cover affected behavior before moving code.
- Fixtures are synthetic or desensitized.
