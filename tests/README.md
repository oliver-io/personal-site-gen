# Testing Charter

Binding for every test in this repository (mirrors Standing Order 4 in
`docs/todo/_tasks.md`). Review every new test against this list.

1. **Integration tests only.** Stand up the real application via the shared
   harness (`tests/harness.ts`), inject real HTTP requests with `fetch`, and
   assert on final observable behavior (status codes, bodies, rendered output,
   store-visible effects).
2. **No mocks** — with one narrow exception: truly third-party externals that
   have no local implementation. The local Valkey container started by
   `bun run redis:up` IS the real implementation; connect to it, never fake it.
3. **Spies over mocks** when interior observation is genuinely unavoidable,
   but always prefer asserting end results over interior calls.
4. **Exhaustive happy path AND sad path.** Assert that expected errors occur
   (wrong methods, malformed bodies, downstream outages) — not just successes.
5. **Test behavior, not implementation.** Tests must survive refactors that
   preserve behavior. Never reach into module internals.
6. **TDD.** Tests are the living spec; implementation chases them. Before
   changing a test, reason (in `docs/todo/_tasks.md`) about whether the test
   or the implementation is wrong.

## Mechanics

- Runner: `bun:test`, invoked with `bun test` (or `bun run test`).
- Each test file boots its own server on an ephemeral port via
  `startTestApp()` in `beforeAll`, and calls `stop()` in `afterAll`.
  See `tests/harness.ts` for the full lifecycle contract.
- Redis/Valkey must be running first: `bun run redis:up`
  (verify with `bun run redis:check`). Connection details flow from `.env` /
  environment (`REDIS_URL`), never hardcoded in tests.
