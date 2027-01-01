# Cross-layer tests

`pnpm test:integration` runs the tests in this directory with Node's built-in test runner. The API
boundary tests mock `@tauri-apps/api/core` and verify CSV-to-staged creation, profile attribution,
and serialization for every row-sending Tauri command. No desktop session or personal data is used.

Rust unit tests stay with backend modules; frontend unit tests belong in `frontend/tests/`. The Rust
import tests also include a synthetic CSV → opposite-pair detection → commit → reload workflow.
`pnpm check` runs both frontend and integration suites, the production frontend build, and all Rust
tests.
