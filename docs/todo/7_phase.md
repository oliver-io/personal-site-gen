# Phase 7 — Live-Site Real-World Test

## Purpose

Prove the deployed site works the way a stranger's browser would experience it: fetched over the
public internet at `https://oliver-io.dev`, navigated along the links the HTML actually emits,
with the hit counter behaving per spec.

## Scope of Work

1. **Fetch the front door.** Use curl/local tooling against the live domain. Confirm: the apex
   resolves and serves the index over valid TLS, the response is the built landing page, and
   headers look like CloudFront edge service (caching behavior present, no S3 leakage such as
   bucket-style URLs or redirects to S3 endpoints).
2. **Walk the real link graph.** Extract the internal links from the live landing page HTML and
   follow each one over the network — about, blog index, every post, contact, the abridged-post
   link-through, and the in-content post-to-post link. Every hop must return the right page.
   This mirrors the Phase 2 navigation tests but against production.
3. **Counter behavior, live.** Exercise the counter API through the public domain the way the
   page's script does: a fresh identity returns a count and increments it; the same identity
   repeated does not increment. Confirm over multiple requests that the value is stable and sane.
4. **Negative checks.** Direct anonymous access to the S3 bucket and its objects is refused;
   a nonsense path on the domain produces the designed error behavior, not an AWS error page.
5. **A real browser pass.** Load the live site once in Playwright: counter hydrates visually,
   no console errors, pages render styled (catches MIME/content-type mistakes static checks miss).

## Acceptance Criteria

- Every internal navigation path reachable from the landing page returns the correct content live.
- Counter increments exactly once per unique identity, observed via live API responses.
- Anonymous S3 access refused; error paths behave by design; TLS valid at the apex.
- Browser pass clean: styled rendering, hydrated counter, empty console.

## Guardrails

- Test through the public domain only — no signed/authenticated shortcuts that would mask a
  permissions or routing bug.
- Defects discovered here are fixed at the right layer (Phase 3 code or Phase 5 IaC) and
  redeployed via Phase 6's process; record the loop-back in `_tasks.md`.
- Keep identifying values (IPs, account-bearing ARNs) out of the recorded outcomes.

## Handoff

Phase 8 cleans up and documents. Note any rough edges observed live (cache headers worth tuning,
error-page polish) as candidates — explicitly marked as in-scope-now or noted-and-skipped.

## Outcome

*Completed 2026-06-12. Every check exercised through the public domain only (`https://oliver-io.dev`)
— no signed requests, no AWS mutations. One read-only `pulumi stack output bucketName` was used to
obtain the bucket URL for the negative probe. Identifying values redacted per Standing Order 7.*

### 1. Front door — PASS

- `GET https://oliver-io.dev/` → **200**, `text/html; charset=utf-8`, the built landing page
  (title "Oliver — Software Engineer", self-tile, nav, tech list, featured POST_2 card — copy
  matches the Phase 3 build byte-for-byte by ETag/Last-Modified consistency).
- TLS valid at the apex: issuer **Amazon RSA 2048 M01**, `CN=oliver-io.dev`,
  SAN = `oliver-io.dev`, validity 2026-06-12 → 2026-12-26 (covers today).
- CloudFront edge service confirmed: `Via: 1.1 <EDGE_HOST>.cloudfront.net`, `X-Cache`,
  `X-Amz-Cf-Pop: <EDGE_POP>`, `Alt-Svc: h3` present. Cache behavior sane: first apex GET
  `X-Cache: Miss from cloudfront`, immediate repeat `X-Cache: Hit from cloudfront`.
- No S3 leakage: no bucket-name headers, no `x-amz-bucket-*`, no 301/redirect to any
  `s3.amazonaws.com` endpoint. (`Server: AmazonS3` is present — origin *type* only, normal for
  CloudFront→S3; reveals nothing identifying.)
- Timing: dns 0.07 s / TLS 0.14 s / TTFB 0.32 s on the cold-edge fetch.

### 2. Live link graph — PASS (every hop correct)

Extracted all internal hrefs from the live landing HTML and followed each over the network:

| Hop | Status | Identity check |
|---|---|---|
| `/about/` | 200 | title "About — Oliver", H1 "About" |
| `/blog/` | 200 | title "Blog — Oliver", H1 "Blog"; lists exactly POST_2 + POST_1 (draft unlisted, per TDD ruling) |
| `/contact/` | 200 | title "Contact — Oliver"; real `mailto:` address present (AD-6) |
| `/blog/nothing-new-in-software-yet/` (featured link-through) | 200 | title/H1 "Nothing New In Software Yet" |
| `/blog/what-is-changing/` (from blog index) | 200 | title "What is Changing? — Oliver" |
| `/blog/what-is-changing-3/` (POST_1 in-content draft link) | 200 | renders, correct H1; unlisted on index as designed |
| POST_1 → `/blog/nothing-new-in-software-yet/` (in-content) | 200 | correct page |

Assets referenced by pages: `/assets/site.css` → 200 `text/css` (13,162 B),
`/assets/counter.js` → 200 `text/javascript` (2,846 B), `/assets/favicon.svg` → 200
`image/svg+xml` (730 B). All content-types correct; live pages 0.17–0.25 s each.

### 3. Counter, live — PASS

Baseline entering Phase 7: count = 1 (`phase6-audit-probe`). Observed sequence through
`POST https://oliver-io.dev/api/hits`:

| Request | Body | Result | Time |
|---|---|---|---|
| fresh `phase7-live-A` | JSON | 200 `{"count":2}` | 0.25 s |
| repeat `phase7-live-A` | JSON | 200 `{"count":2}` — no increment | 0.14 s |
| fresh `phase7-live-B` | JSON | 200 `{"count":3}` | 0.14 s |
| repeat `phase7-live-A` | JSON | 200 `{"count":3}` — repeats track but never increment | 0.16 s |
| malformed (`not json at all`) | raw text | **400** `{"error":"request body must be JSON"}` | 0.13 s |
| repeat `phase7-live-A` (after browser pass) | JSON | 200 `{"count":4}` — browser's unique fingerprint had incremented; repeat still didn't | 0.21 s |

Monotonic throughout; uniqueness held over the public edge. **No cold start encountered** — every
request was warm (0.13–0.25 s end-to-end). The Phase 6 init-timeout watch item neither recurred
nor could be re-observed this pass (Lambda stayed warm); not a finding, still a watch item.

### 4. Negative checks — PASS

- Unauthenticated direct S3 (bucket URL from stack output, region us-east-2):
  object GET `https://<BUCKET>.s3.us-east-2.amazonaws.com/index.html` → **403 AccessDenied**;
  bucket listing → **403 AccessDenied**.
- `GET https://oliver-io.dev/nonexistent-xyz-phase7` → **404**, `text/html`, our styled page
  (title "404 — Oliver", H1 "404 — Not Found"), `X-Cache: Error from cloudfront` — designed
  error path, not an AWS XML page.
- TLS cert details under check 1 — valid for the apex.

### 5. Real browser pass (Playwright) — PASS

- Loaded `https://oliver-io.dev/`: page renders fully styled (dark theme `rgb(6,9,15)`
  background, 1 stylesheet applied, system font stack live — CSS MIME correct).
- Counter hydrated visually: `#hit-counter` text = **"4"** (the real browser's locally-computed
  fingerprint was a genuine new unique — count advanced 3→4, exactly per spec).
- Screenshot: `docs/todo/screenshots/phase7-live-landing.png`.
- Navigated to `/blog/what-is-changing/` in-browser: correct title/H1, styled, counter re-hydrated
  to the same "4" (repeat identity did not increment).
- **Console: 0 messages total across the whole session (0 errors, 0 warnings).**

### Rough edges for Phase 8

1. **No `Cache-Control` headers from the origin** (noted-and-skipped — IaC/sync change): objects
   are served with no `Cache-Control`, so browsers revalidate every visit and CloudFront uses
   default TTLs only. Candidate: set long `max-age` + `immutable` on `/assets/*` and a short
   `max-age` on HTML during the S3 sync. Cosmetic-performance only; nothing broken.
2. **Counter pill is visually subtle** (deferred to Pass 3C): renders small/low-contrast at the
   top-right; legible but easy to miss. The 3C masthead composition docks it properly.
3. **Draft page title collision** (noted, by design): `/blog/what-is-changing-3/` shares its
   title/H1 with POST_1 per the Phase 3 TDD ruling; self-corrects when POST_3 gets real content.
   No action for Phase 8.
4. **Cold-start watch item remains open** (carry-forward): no idle-cold request was observed this
   phase, so the Phase 6 one-time init timeout is still neither confirmed-recurring nor cleared.

### Verdict

The live site conforms to spec as a stranger's browser would experience it: valid TLS at the apex,
CloudFront edge service with sane caching, every emitted internal link resolves to the correct
page with correct assets, the counter increments exactly once per unique identity (and rejects
malformed input), S3 is unreachable directly, the 404 path is ours, and a real browser renders
styled with a hydrated counter and an empty console. **No defects found; no loop-back required.**
