# Phase 1 — Project Bootstrap & Test Harness

## Purpose

Turn the bare Bun scaffold into a project skeleton with a working integration-test harness and a
real local Redis, ending with exactly one deliberately failing test that proves the harness
exercises the system the way production will.

## Context

- Repo currently contains a hello-world `index.ts`, `package.json`, `tsconfig.json`, markdown
  content in `content/`, and design references in `docs/`.
- All later phases depend on the conventions established here: directory layout, test invocation,
  and how tests obtain a running application and a real Redis.

## Scope of Work

1. **Project structure.** Establish a sensible layout separating: build tooling, the Lambda/counter
   service code, frontend page sources (templates, styles, client scripts), tests, and the build
   output directory (gitignored). Update `package.json` scripts so that building, serving locally,
   and testing are each one command. Replace the hello-world entrypoint with whatever the layout
   calls for. Keep `.gitignore` honest (build output, env files, dependency dirs).
2. **Testing charter.** Codify the testing philosophy (Standing Order 4 in `_tasks.md`) somewhere
   discoverable by future test authors — a short charter document or test-directory readme. Every
   later test must be reviewable against it.
3. **Local Redis.** Provide a Docker-based local Redis-compatible store (Valkey-family image) that
   the test suite and dev server connect to. Choose an image whose capabilities match what
   ElastiCache Serverless Valkey will offer (see AD-2 in `_tasks.md` — bloom-filter parity).
   Connection details flow through environment configuration, not hardcoding; extend
   `.env.example` accordingly. Document the one command that brings it up.
4. **Test harness.** Using `bun:test`, build the shared scaffolding integration tests will use:
   start the real local application server (AD-4) on an ephemeral port, issue genuine HTTP
   requests against it, tear down cleanly. No mocks.
5. **The one failing test.** Write a single integration test that HTTP-invokes the hit-counter API
   route. It must fail **for the proper reason**: the application doesn't implement the route yet.
   It must not fail due to harness defects, missing dependencies, connection plumbing, or
   compilation errors.

## Acceptance Criteria

- `bun test` (or the designated script) runs the suite with zero harness/compile errors.
- Exactly one test exists and fails, and its failure message clearly reflects "the hit-counter
  endpoint is not implemented," not an infrastructure problem.
- The local Redis container starts with one documented command and is reachable from a Bun process
  using the configured environment values.
- A fresh reader can find the testing charter and the project layout without guidance.

## Guardrails

- Do not implement any product functionality (no counter logic, no HTML pages, no markdown
  rendering). This phase is scaffolding only.
- Do not add dependencies beyond what scaffolding genuinely needs.
- No git commits; no `README.md` edits.

## Handoff

Phase 2 will author the full behavioral test suite on top of this harness. Note in the `## Outcome`
section: the layout chosen, the commands for build/serve/test/redis, and anything Phase 2 must know
about the harness's lifecycle management.

## Outcome

*Completed 2026-06-12. All acceptance criteria observed passing by the implementer; verifier
should re-run the commands below.*

### Layout chosen

```
scripts/build.ts         build pipeline entry (honest stub: prints "not implemented", exits 1; Phase 3)
scripts/check-redis.ts   Valkey reachability check via REDIS_URL (PING + MODULE LIST)
src/server/app.ts        the one local app server (AD-4): createApp() + startServer(); stub 404s everything
src/server/serve.ts      dev entrypoint (`bun run serve`), binds PORT (default 3000)
src/counter/             Lambda/counter service code (empty, .gitkeep; Phase 3)
src/site/                frontend page sources — templates/styles/client scripts (empty, .gitkeep; Phase 3)
tests/README.md          the testing charter (codifies Standing Order 4 + harness mechanics)
tests/harness.ts         shared harness: startTestApp() (real server, ephemeral port), connectRedis()
tests/hit-counter.test.ts  the single deliberately failing test
docker-compose.yml       local Valkey service definition
dist/                    build output (gitignored, not yet produced)
```

Hello-world `index.ts` removed; `package.json` `module` now points at `src/server/serve.ts`.
`.env.example` extended with `REDIS_URL=redis://localhost:6379` and `PORT=3000`.

### Commands

- Build: `bun run build` (stub — exits 1 with "not implemented" until Phase 3)
- Serve: `bun run serve` (verified: starts, all routes 404 as the stub intends)
- Test: `bun test` (or `bun run test`)
- Redis up: `bun run redis:up` — i.e. `docker compose up -d valkey`
  (down: `bun run redis:down`; health: `bun run redis:check`)

### Redis/Valkey

- Image: `valkey/valkey-bundle:8.1` on host port 6379, container `personal-site-valkey`,
  with a `valkey-cli ping` healthcheck. Chosen per AD-2: the bundle ships the official
  valkey-bloom module, so `BF.*` commands match ElastiCache Serverless Valkey's surface.
- Verified reachable from a Bun process via `bun run redis:check`:
  `PING` → `PONG`; `MODULE LIST` reports `bf` (valkey-bloom), `json`, `search`, `ldap` loaded.
- Bun's built-in `RedisClient` honors `REDIS_URL` from the environment; nothing is hardcoded.

### Verification result

`bun test`: 1 test, 0 pass / 1 fail, zero harness or compile errors. The failure is the honest
one — `tests/hit-counter.test.ts` ("hit-counter API > POST /api/hits counts the visitor and
returns the current hit count") fails with:

```
error: hit-counter endpoint is not implemented yet: the app has no /api/hits route (Phase 3 work)
Expected: 200
Received: 404
```

### Harness lifecycle notes for Phase 2

- `startTestApp()` (tests/harness.ts) boots the REAL server from `src/server/app.ts` in-process
  via `Bun.serve` on port 0 (OS-assigned ephemeral port) and returns `{ baseUrl, url(path), stop() }`.
  Requests are genuine loopback HTTP via `fetch`. Call it in `beforeAll`, `stop()` in `afterAll`;
  `stop()` is idempotent and force-closes in-flight connections (suites cannot hang on teardown).
- Each test file owns its own server instance/port — files are isolated and parallel-safe.
- `connectRedis()` returns a Bun `RedisClient` against the real container (REDIS_URL); the caller
  must `client.close()` in teardown. Valkey must already be running (`bun run redis:up`) — the
  harness does not manage the container, by design (one shared container, tests use the real store).
- `bun:test`'s `expect(value, customMessage)` second argument works and is used to make failure
  reasons self-describing; recommended for Phase 2 tests.
- The app stub currently 404s every route. Phase 2 tests should target the routes the spec implies
  (`/api/hits` under the AD-1 API path; pages per AD-6) and will mostly fail until Phase 3 — that
  is the intended TDD posture.

### Deviations

- None of substance. Note: `bun run build` intentionally exits nonzero (stub honesty) — do not
  treat that as a Phase 1 defect. No git commits made; README.md and LOOP.md untouched.
