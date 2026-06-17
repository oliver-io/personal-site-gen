# Phase 4 — Local Full-Stack Smoke Test

## Purpose

Tests passing is necessary, not sufficient. Stand the whole system up locally the way a human
would, watch it work end-to-end, and confirm the artifacts are genuinely deployable per spec
before any cloud work begins.

## Scope of Work

1. **Cold-start the stack.** From a clean state (fresh build output, restarted Redis container),
   bring up the full local stack using only the documented commands. Friction encountered here is
   a finding — fix the commands/docs, not the ritual.
2. **Walk the site like a user.** With a real browser (Playwright), load the landing page; watch
   the hit counter hydrate; navigate every side-panel destination; open the abridged post through
   to the full post; follow the in-content link between posts; check the contact page. Reload and
   confirm the counter does not climb for the same visitor.
3. **Interrogate the artifact's deployability.** The S3 story requires `dist/` to be truly static
   and self-contained: no server-side rendering at request time, no absolute local paths, asset
   references that survive being served from a different host. Verify by serving `dist/` with a
   dumb static file server (not the dev server) and re-walking the site — everything but the
   counter API must work identically.
4. **Prove the Lambda packaging.** Build the Bun-native Docker image (oven/bun base + Runtime API
   loop) and run the container locally against the Docker Redis. Invoke it the way Lambda will and
   confirm: counts increment, uniqueness holds, Redis-down degrades gracefully. This de-risks
   Phase 5/6's only genuinely novel artifact.
5. **Record evidence.** Screenshots and observed counter values go in the `## Outcome` section,
   plus a verdict: "deployable as designed" or a list of gaps fed back into Phase 3 remediation.

## Acceptance Criteria

- Full user walk completed in a real browser with zero console errors and zero broken navigation.
- Counter observed: increments for a new identity, holds steady on reload for the same identity.
- `dist/` verified portable via the dumb-static-server test.
- Lambda container image builds and answers invocations correctly against local Redis.

## Guardrails

- No AWS resources touched. No IaC written yet.
- If smoke testing reveals defects, loop back into Phase 3's TDD cycle (write/extend a test that
  captures the defect, then fix) rather than patching ad hoc.

## Handoff

Phase 5 writes the IaC. Note: image name/tag and how it's built, runtime environment variables the
container expects, the exact contents that must sync to S3, and any MIME/content-type subtleties
discovered while static-serving.

## Outcome

*Completed 2026-06-12. Verdict: **deployable as designed** — full browser walk clean, `dist/`
proven portable on a dumb static server, Lambda container image built and answering event-shaped
invocations correctly (increment / uniqueness / graceful degrade) against the Docker Valkey.
Suite at close: **51 tests, 51 pass / 0 fail** (no tests added or changed; no TDD rulings
needed); `bunx tsc --noEmit` clean including the new packaging files. No git commits;
README.md/LOOP.md untouched; Valkey container left RUNNING; every server/container started for
this phase was stopped.*

### 1. Cold start (no friction found)

From clean state: `bun run redis:down` → `redis:up` → `redis:check` (PONG; `bf` module v10001
listed), `dist/` deleted then `bun run build` (11 files, deterministic), server started with
`$env:PORT='4311'; bun run serve`. Everything worked exactly as documented in
`3_phase.md ## Outcome` — zero docs/script fixes needed. The only quirk (port 3000 held by a
pre-existing unrelated `bun run src/server/index.ts` process) was already documented there and is
why PORT was used; that process was left alone.

### 2. Browser walk (Playwright, against `bun run serve` on :4311)

Pages visited: landing, `/about/`, `/blog/`, `/contact/`, `/blog/nothing-new-in-software-yet/`
(opened twice: from the landing featured card AND from POST_1's in-content "second post"/"a
human" links), `/blog/what-is-changing/` (from the blog index), `/blog/what-is-changing-3/`
(from POST_1's in-content "this post" link). Blog index lists exactly POST_2 + POST_1; the
draft (`what-is-changing-3`) is reachable but unlisted, per the Phase 3 ruling.

Counter evidence (fresh Valkey, so counts start at 0):

| Event | Count observed |
|---|---|
| Cold-start curl probe (fingerprint `phase4-cold-start-probe`) | 1 |
| Browser landing load (real fingerprint, hydrated into `#hit-counter`) | **2** |
| Same browser on every subsequent page + two landing reloads | **2** (never climbed) |
| New identity via curl (`phase4-new-identity-check`) | 3 |
| Same identity repeated | 3 |

Console: **zero messages of any level across the entire session** (checked per page and
session-wide). Zero broken navigation. Screenshot kept:
`docs/todo/screenshots/phase4-landing-counter-2.png` (landing with the hydrated "2").

### 3. Static portability (dumb server: `python -m http.server 4517 --directory dist`)

All 7 pages + 3 assets + `404.html` answer 200 with sane extension-derived types
(`text/html`, `text/css`, `text/javascript`, `image/svg+xml`). Re-walked landing, about, blog
index, both posts, contact in the browser: rendering, stylesheet, favicon, and all navigation
identical to the dev server; no absolute local paths anywhere (all URLs root-relative). The
counter degrades exactly as designed: the POST to `/api/hits` fails (python answers 501), the
script swallows it, and the empty `#hit-counter` chip is invisible (`visibility: hidden` via the
`:empty` CSS rule). The only console entry per page is the browser's own failed-resource log for
that POST — inherent to a host with no API, gone in production where CloudFront routes
`/api/hits` to the Lambda. **Verdict: `dist/` is self-contained and S3-ready.**

### 4. Lambda Docker image (the build-forward artifact)

Files created (packaging lives in `infra/lambda/`):

- `infra/lambda/Dockerfile` — `FROM oven/bun:1.3-alpine`; copies only
  `src/counter/handler.ts` + `infra/lambda/runtime.ts` (no node_modules — the handler's sole
  import is the built-in `bun` module); runs as the non-root `bun` user;
  `ENTRYPOINT ["bun", "run", "infra/lambda/runtime.ts"]`.
- `infra/lambda/runtime.ts` — minimal Lambda Runtime API loop. With
  `AWS_LAMBDA_RUNTIME_API` set (real Lambda / RIE) it long-polls
  `/2018-06-01/runtime/invocation/next`, translates the Function-URL v2.0 event to
  `CounterHttpRequest` (lower-cased headers, base64 body decode, `requestContext.http.method`,
  `sourceIp`; the handler itself prefers `x-forwarded-for`'s first entry per the 2_phase
  contract) and POSTs the response/error back. Without it (local verification) it serves the
  RIE invoke surface itself (`POST /2015-03-31/functions/function/invocations` on PORT,
  default 8080) so the container is still invoked event-shaped. The RIE binary is NOT in the
  oven/bun base image — this dual mode is the documented substitute.

Build: `docker build -f infra/lambda/Dockerfile -t personal-site-counter:phase4 .` (repo root
context; image left in the local daemon for Phase 5).

Observed, invoking the CONTAINER with Function-URL-shaped events
(`docker run -d --rm -e REDIS_URL=redis://host.docker.internal:6379 -p 9000:8080 ...`):

| Invocation | Result |
|---|---|
| New identity (fp `lambda-A`, sourceIp 203.0.113.10) ×3 | 200 `{"count":4}` then 4, 4 — increments once, holds |
| Same fp, new viewer IP via `x-forwarded-for: 198.51.100.7, ...` ×2 | 200 `{"count":5}` then 5 — XFF honored as identity |
| New fp, same sourceIp | 200 `{"count":6}` |
| GET / non-JSON body / empty fingerprint | 405 / 400 / 400, store untouched |
| `isBase64Encoded: true` body | decoded; 200 `{"count":7}` |
| **Lambda mode** (second container, `AWS_LAMBDA_RUNTIME_API` pointed at a throwaway mock Runtime API; real polling loop) | response POSTed back: 200 `{"count":8}`, repeat 8 |
| **Degrade** (third container, `REDIS_URL=redis://host.docker.internal:1`) | 503 `{"error":"hit counter is temporarily unavailable"}` in ~3.5s (the op-timeout ceiling, well inside the 8s contract); validation paths still fast 4xx |

All three containers stopped afterward; the two throwaway host-side scripts (event-injection
PowerShell, mock Runtime API) lived in the OS temp dir and were deleted.

### Phase 5 handoff facts

- **Image:** `personal-site-counter:phase4`, built from repo root with
  `docker build -f infra/lambda/Dockerfile -t personal-site-counter:phase4 .`. For ECR, pin the
  architecture to match the Lambda config: `docker build --platform linux/amd64 ...` (Windows
  Docker Desktop default matched amd64 here, but pin it anyway).
- **Runtime env vars:** `REDIS_URL` (required — process exits 1 without it; point at the
  ElastiCache Serverless endpoint, `rediss://` scheme for TLS). `AWS_LAMBDA_RUNTIME_API` is
  injected by Lambda itself. `PORT` only matters in local-bridge mode. No other configuration;
  bloom key namespace `site:hits:v1:*` is baked into the handler defaults.
- **S3 sync contents:** exactly the 11 files of `dist/` — `index.html`, `404.html`,
  `about/index.html`, `blog/index.html`, `blog/nothing-new-in-software-yet/index.html`,
  `blog/what-is-changing/index.html`, `blog/what-is-changing-3/index.html`, `contact/index.html`,
  `assets/site.css`, `assets/counter.js`, `assets/favicon.svg`. All URLs are root-relative, so
  the site must be served from the domain root (it is).
- **Routing subtlety (the one real CloudFront requirement):** internal links use
  trailing-slash directory URLs (`/about/`, `/blog/<slug>/`). An S3 REST origin behind
  CloudFront does **not** resolve `<dir>/index.html` for those — Phase 5 must add a tiny
  CloudFront Function (viewer-request: rewrite `/$` → `/index.html`, and optionally
  extensionless → `/<path>/index.html`) or use the S3 website endpoint. Wire `404.html` as the
  custom error response (403/404 → `/404.html`, status 404). `/api/hits` routes to the Lambda
  Function URL origin per AD-1 (CloudFront appends the viewer IP to `X-Forwarded-For`, which
  the handler already prefers — verified event-level above).
- **MIME subtleties:** nothing exotic — `aws s3 sync`'s extension-based guessing covers all 11
  files. Two things to verify post-sync: `assets/favicon.svg` must be `image/svg+xml` (browsers
  ignore SVG favicons served as octet-stream) and `.js` should be `text/javascript`. Pages carry
  their own `<meta charset>`, so a missing `charset=` in Content-Type is harmless (python served
  bare `text/html` and rendered fine).
