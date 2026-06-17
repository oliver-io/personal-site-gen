# Phase 2 — Behavioral Test Suite (the Living Spec)

## Purpose

Author the complete integration-test suite that *is* the specification for Phase 3's
implementation. When these tests pass, the product is functionally done. Nearly all of them must
fail right now, each for the honest reason that the feature doesn't exist yet.

## Context

- Built on the Phase 1 harness: real local app server, real local Redis, genuine HTTP in/out.
- The testing charter from Phase 1 is binding. Review every test against it before finishing.
- The functional spec being encoded: `LOOP.md` architecture section, `docs/copy.md` (verbiage),
  `content/*.md` (posts), and the site map in `_tasks.md` AD-6.

## Surfaces to Specify

Write exhaustive happy-path and sad-path tests for each of these behaviors:

1. **Static serving.** The local server serves the built landing page and every page in the site
   map (about, blog index, each post, contact). Unknown paths produce a sensible error response.
2. **Render integrity.** Served pages are structurally sound HTML: parseable, carrying required
   document plumbing (title, meta/social-preview tags, viewport), and free of dead local
   references (every internal `href`/`src` a page emits must itself resolve against the server).
3. **Landing-page composition.** The landing page embeds an abridged version of the most recent
   blog post, and that abridged block links to the full post.
4. **Markdown transliteration.** In-content relative markdown links (POST_1 links to POST_2 today)
   come out as working HTML links to the published post routes — verified by following them.
5. **Hit-counter retrieval.** A page-load-shaped request to the counter API (carrying a browser
   fingerprint) returns the current count.
6. **Hit-counter increment & uniqueness.** Distinct fingerprint/IP identities observably raise the
   count; a repeated identity does not raise it a second time (bloom-filter behavior), measured
   purely through the API's responses across sequential calls.
7. **Graceful degradation.** With Redis genuinely unreachable (stop/point away from the
   container — not a mock), the counter API fails gracefully per spec and page serving is
   unaffected.
8. **Navigation.** The link structure the HTML actually emits lets a client walk index → about,
   index → blog index → each post, index → contact, and back. Test by extracting real hrefs from
   served HTML and requesting them, not by assuming routes.

## Expectations About Failure

- After authoring, run the suite and record the tally. Everything should fail except possibly
  trivially-satisfiable content checks. Each failure message must point at missing product
  behavior, not harness breakage.
- Then perform a self-review pass: rectify tests against the charter (behavioral? flexible?
  branch-covering? no implementation-peeking?) and against the spec documents. Fix tests that
  over-specify (e.g., asserting exact markup instead of behavior).

## Acceptance Criteria

- Suite covers all eight surfaces with both happy and sad paths.
- Full run completes with no harness errors; failures are all "feature absent" failures.
- A written tally (in the `## Outcome` section) of pass/fail per surface, plus notes from the
  self-review pass on anything rectified.

## Guardrails

- Still no product implementation — resist making tests pass.
- No mocking Redis, the server, or the filesystem. Spies only where interior observation is
  truly unavoidable, and prefer none.
- Don't test pixels or exact copy strings beyond what guarantees copy fidelity; test behavior.

## Handoff

Phase 3 treats this suite as its contract. Note any deliberate ambiguities left for the
implementer and any test that encodes an assumption worth double-checking.

## Outcome

*Completed 2026-06-12. Suite authored, run, and self-reviewed against the testing charter
(`tests/README.md`) and the spec docs. No product implementation touched; no commits; no new
dependencies (HTML parsing uses Bun's built-in HTMLRewriter).*

### Test-file inventory (mapped to the eight surfaces)

| Surface | File | Tests | Pass | Fail |
|---|---|---|---|---|
| 1. Static serving | `tests/static-serving.test.ts` | 9 | 4 | 5 |
| 2. Render integrity | `tests/render-integrity.test.ts` | 5 | 1 | 4 |
| 3. Landing-page composition | `tests/landing-page.test.ts` | 5 | 0 | 5 |
| 4. Markdown transliteration | `tests/markdown-links.test.ts` | 5 | 0 | 5 |
| 5. Hit-counter retrieval | `tests/hit-counter.test.ts` (Phase 1 seed + "retrieval" describe) | 6 | 3 | 3 |
| 6. Increment & uniqueness | `tests/hit-counter.test.ts` ("increment & uniqueness" describe) | 6 | 0 | 6 |
| 7. Graceful degradation | `tests/degradation.test.ts` | 4 | 0 | 4 |
| 8. Navigation | `tests/navigation.test.ts` | 8 | 0 | 8 |

Shared, non-test plumbing: `tests/spec-helpers.ts` (HTMLRewriter-based page parsing, internal-link
resolution, candidate-path resolution for the AD-6 top-level pages, BFS crawler, and the
content-identity constants quoted from `docs/copy.md` / `content/*.md`).

### Tally

`bun test`: **48 tests across 7 files — 8 pass / 40 fail**, zero harness or compile errors
(`bunx tsc --noEmit` clean). Every failure message names missing product behavior (no route
serves X / counter API absent / page not served), confirmed by grouping all `error:` lines.
The 8 passes are exactly the trivially-satisfiable sad paths the phase doc predicted — checks
that today's 404-stub already satisfies vacuously: unknown path → sensible 404, 404 leaks
nothing, project files (`/package.json` etc.) not served, raw markdown not published, no `.md`
hrefs on (currently zero) served pages, fingerprint-less / empty-fingerprint / unsupported-method
requests rejected with 4xx. Each becomes a real guard the moment Phase 3 serves anything.

### Self-review notes (what was rectified and why)

1. **Vacuous-pass bug:** `Array.find()` returns `undefined`, and `expect(undefined).not.toBeNull()`
   passes. The render-integrity meta-tag checks were coerced with `?? null` so a missing
   viewport/og:title/description actually fails.
2. **Charset over-specification:** originally required a `<meta charset>`; relaxed to accept
   meta charset, `http-equiv`, *or* a `charset=` in the Content-Type header — all are correct
   document plumbing.
3. **Navigation first-match brittleness:** tests originally followed the *first* anchor whose
   text matched /about|blog|contact/i; if an incidental link matched too, tests could fail for
   the wrong reason. Now all matching landing links are followed and *some* followed page must
   behave as specified (still behavioral, much more refactor-proof).
4. **Cruft/strengthening:** removed a dead extra fetch in the raw-markdown static test and made
   it also catch raw markdown served without a markdown content type.
5. **Charter audit:** all assertions are over real HTTP responses; no mocks anywhere (the
   Redis-down suite boots the real app against `redis://127.0.0.1:1`, a genuinely refused
   connection — the shared Valkey container is never stopped, and `REDIS_URL` is restored in
   `afterAll`); no store peeking — uniqueness is measured purely via API response counts; no
   exact-markup/CSS assertions — content identity is asserted only via copy phrases and post
   titles (Standing Order 3).

### Conventions these tests fix for Phase 3 (the contract)

- **Counter API (AD-1):** `POST /api/hits`, JSON body `{ fingerprint: string }` → `200`,
  `application/json`, body `{ count: number }` (integer ≥ 1). A repeated identity still gets
  200 with the *current* count, it just doesn't increment. Missing/empty fingerprint, malformed
  JSON, and unsupported methods (DELETE asserted) → 4xx. Rejected requests must not increment.
- **Identity = fingerprint + viewer IP.** Locally the server must honor `x-forwarded-for` when
  present (stand-in for CloudFront's viewer-IP headers per AD-1), falling back to the socket
  address. Same fingerprint + new IP counts again; new fingerprint + same IP counts again.
- **Redis-down behavior:** counter API answers promptly (tests allow 8s) with a **5xx** that
  leaks no internals; page serving and navigation are completely unaffected.
- **Env resolution:** the app must read `REDIS_URL` at app/server creation (or per request),
  *not* once at module import — the degradation suite boots a server under a mutated
  `process.env.REDIS_URL`.
- **Top-level routes (AD-6):** about/blog/contact must each answer at one of the conventional
  shapes the tests try: `/about`(`/`, `.html`, `/index.html`), `/blog`(same, or `/posts`),
  `/contact`(same). Post routes are fully free — always discovered via blog-index links whose
  text contains the exact post title.
- **Landing page:** carries the docs/copy.md subtitle phrase; embeds the latest post's title
  with a click-through to the full post; the delivered page (markup or a served `.js`/`.mjs`
  asset it references) must mention `/api/hits` so the counter can hydrate.
- **Posts:** POST_1's in-content link (text "second post") must resolve to POST_2's published
  page; no served anchor may target a `.md` path; external links stay absolute/external.

### Deliberate ambiguities left to the implementer

- Exact route shapes within the candidate sets, post slugs, trailing-slash policy.
- 404 body shape (only: 404 status, non-empty, no stack traces/paths).
- Whether `GET /api/hits` exists at all (only DELETE is asserted rejected).
- The abridgment itself — length, shape, placement; only "latest post's title appears and is
  clickable through to the full post" is enforced.
- Social-preview flavor (`og:*` vs `twitter:*`; `description` vs `og:description`).
- Nav link labels (anything matching /about/i, /blog/i, /contact/i) and back-link form (any
  emitted link reaching a page carrying the landing's subtitle copy).

### Assumptions worth double-checking

- **"Most recent post" = POST_2** ("Nothing New In Software Yet"), inferred from POST_1 calling
  it "my second post". If Phase 3 derives recency differently (e.g. file mtime), reconcile here
  first per the TDD standing order.
- The hit-counter wiring test greps delivered HTML+scripts for `/api/hits` — a deliberately
  loose proxy because this suite can't run a browser; Phase 4's smoke test should confirm real
  hydration.
- Exact `count === n + 1` arithmetic assumes `bun test` runs files sequentially in one process
  (it does today) and no other writer on the shared local Valkey while the suite runs.
- The 5xx-on-outage and 4xx-validation choices are encoded interpretations of "fails
  gracefully"; if Phase 3 has a principled reason for different statuses, reason it out in
  `_tasks.md` before touching the tests.
