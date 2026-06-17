# Phase 9 — Lock-In: Final Audit Against Spec

## Purpose

Adversarial final inspection. Assume nothing done so far is correct; re-verify the complete system
against the original charter (`LOOP.md`) item by item, and against every phase's acceptance
criteria, before declaring the project complete.

## Scope of Work

1. **Spec conformance sweep.** Walk the `LOOP.md` architecture section clause by clause — HTML
   structure and landing-page composition, hit counter placement and hydration, side-panel
   directory, S3 privacy/immutability posture, CloudFront domain behavior, Lambda + Redis +
   bloom-filter uniqueness, graceful degradation, markdown transliteration, build-time
   rendering — and record where each clause is satisfied (test, live observation, or IaC), with
   evidence rather than recollection.
2. **Criteria re-verification.** For each phase document 1–8, re-run or re-observe its acceptance
   criteria as cheaply as honesty allows: full test suite, a live-domain spot-walk, a `pulumi
   preview` confirming zero drift, a copy-fidelity re-check against `docs/copy.md`.
3. **Fresh-eyes review.** Examine the codebase as a skeptical reviewer: correctness risks, silent
   failure paths, anything the loop's momentum papered over. File and fix what's real; record
   what's consciously accepted.
4. **Completeness question.** Explicitly ask: what's missing? Any spec clause with no test? Any
   behavior verified only locally but never live? Any document promising something that doesn't
   exist? Close the gaps or record the accepted exception with rationale.
5. **Verdict.** Write the lock-in declaration in `_tasks.md`: the project state, the evidence
   inventory, and the explicit statement that the deployable artifact is observed working and
   matches the design spec — the loop's completion condition.

## Acceptance Criteria

- A clause-by-clause conformance table exists (in this doc's `## Outcome`) with evidence for
  every architecture requirement.
- Full test suite green; live site spot-verified; IaC shows no drift.
- Zero unexplained gaps: every deviation from spec is documented and deliberate.

## Guardrails

- Evidence over memory: if a claim can't be demonstrated now, it isn't locked in.
- Fixes triggered here go through the proper layer (tests first for code; IaC for infra) — no
  end-of-project shortcuts.

## Handoff

Phase 10 scrubs the repo of identifying information. Flag any place you noticed identifiers while
auditing so the scrub starts with a hit-list.

## Outcome

*Completed 2026-06-12 by the Phase 9 audit agent. Posture: adversarial — every claim below is
backed by something re-run or re-observed during this phase, not recollection. Read-only toward
AWS (CLI queries and public HTTP probes only; no `pulumi up`, no mutations). No git commits. No
code, test, or infra changes were made: the fresh-eyes review found no defect that rises to a
bug under the spec and the testing charter, so the TDD fix path was never triggered.*

### 1. Spec conformance table (LOOP.md architecture section, clause by clause)

Evidence keys: **T** = test in the 51-test suite (re-run this phase, 51/51), **L** = live
observation re-performed this phase against `https://oliver-io.dev`, **I** = IaC resource in
`infra/index.ts` (+ AWS-side read-only confirmation), **S** = source inspected this phase.

| # | Clause | Verdict | Evidence |
|---|--------|---------|----------|
| 1 | Landing page explains/introduces the site | PASS | T `landing-page.test.ts` "presents the site's own copy"; L apex 200 with the copy.md subtitle in the served HTML |
| 2 | Most recent blog post embedded below, abridged | PASS | T "embeds an abridged block of the most recent post"; L live HTML carries POST_2's title + excerpt; S recency rule in `scripts/build.ts` (highest non-draft ordinal) |
| 3 | Abridged block clickable through to the full post | PASS | T "abridged block links to the full post" (link followed over real HTTP); L anchor to `/blog/nothing-new-in-software-yet/` present, route serves 200 |
| 4 | Classic hit counter displayed at top of page | PASS | S `templates.ts` places `#hit-counter` in `header.top-bar` above `<main>`; L element present in live HTML; visual: `docs/todo/screenshots/phase7-live-landing.png` |
| 5 | Counter hydrated by async self-increment whose response carries the current value | PASS | S `assets/counter.js` (POST fingerprint → render `count`); T "wires up the hit counter against the counter API"; L `POST /api/hits` → `200 {"count":5}`; Phase 7 browser pass saw the rendered value |
| 6 | Left side-panel directory: about / blog / contact | PASS | T full `navigation.test.ts` group (index→about/blog/contact and back, link-driven); S `site.css` `.shell` grid, 292px side column first; L all three hrefs in live HTML, `/about/` and `/blog/` both 200 today |
| 7 | HTML documents stored in S3 as the same static structure | PASS | I one `BucketObjectv2` per `dist/` file (11; `syncedObjectCount` output); Phase 6 CLI audit |
| 8 | Bucket non-enumerable, not publicly mutable, anonymous users see nothing | PASS | L (this phase) anonymous bucket LIST → **403**, anonymous `index.html` GET → **403**; CLI `get-public-access-block` → all four blocks `true`; I bucket policy grants `s3:GetObject` to the CloudFront service principal only, conditioned on this distribution's ARN |
| 9 | Redeploy by altering the bucket | PASS | I md5-etag diffing on every object; demonstrated live this phase: the preview detected the post-deploy POST_1 edit as exactly one object update (see finding F-1) |
| 10 | CloudFront serves `oliver-io.dev` resolving to the bucket's index page | PASS | I Route53 A/AAAA aliases + `defaultRootObject`; L apex 200 over TLS serving the built index |
| 11 | CloudFront has read permission on S3 | PASS | I OAC (sigv4, always-sign) + the SourceArn-conditioned bucket policy; L every page serves through the distribution while direct S3 is 403 |
| 12 | Lambda increments the counter in Redis atomically | PASS | S `BF.ADD` (atomic first-seen gate) → `INCR` only on 1; T uniqueness group incl. concurrent-safety reasoning; L fresh identity 4→5, repeat stayed 5 |
| 13 | Fails gracefully if the service layer is down | PASS (local evidence) | T `degradation.test.ts` (4 tests against a genuinely refused port: prompt generic 503, no internals leaked, pages unaffected); the same `handler.ts` bytes ship in the Lambda image. Live cache outage never induced — accepted exception AE-1 below |
| 14 | "Redis" = ElastiCache Serverless (Valkey) | PASS | I `aws.elasticache.ServerlessCache` engine `valkey`, major version 8; Phase 6 CLI evidence; L the live counter works over `rediss://` from the VPC Lambda |
| 15 | Bun-native Docker Lambda via ECR with Bun built-ins (incl. its Redis client), no Node shims | PASS | S Dockerfile `FROM oven/bun:1.3-alpine`, ships only `handler.ts` + Runtime-API loop; `import { RedisClient } from "bun"`; **deployed image digest re-verified this phase**: `aws lambda get-function` ImageUri digest == the digest a fresh local rebuild produces (`sha256:b70f9d37…`) |
| 16 | Fingerprint + observed IP, bloom filter, count once | PASS | S client fingerprint hashing in `counter.js`; identity = SHA-256(fingerprint + "\n" + IP); T same-fp/new-IP counts, new-fp/same-IP counts, repeats never recount; L repeat-identity no-increment re-observed today |
| 17 | Markdown content with transliterated links | PASS | T `markdown-links.test.ts` (transliterated link followed to the real POST_2 page; no `.md` hrefs survive); S build fails loudly on unknown `.md` targets |
| 18 | Custom build-time rendering; parser dependency allowed, no rendering framework | PASS | S `marked` used as lexer only, all HTML emission custom (`src/site/markdown.ts`); `dist/` fully static at build time; T raw markdown never served as the published representation |

**18 / 18 clauses pass.**

### 2. Criteria re-verification (all re-run this phase)

| Check | Result |
|---|---|
| `bun test` (Valkey up, preload rebuilds dist/) | **51 pass / 0 fail** (236 expect calls, 14.5s) |
| `bunx tsc --noEmit` (root) | clean |
| `bunx tsc --noEmit` (from `infra/`) | clean |
| `pulumi preview` (local backend, passphrase via env) | **33 unchanged, 3 "updates" — zero semantic infra drift**; the 3 forensically resolved below (finding F-1) |
| Live: apex | 200, built index, copy present |
| Live: nav hops | `/blog/` 200, `/about/` 200 |
| Live: 404 | unknown path → HTTP 404 with the styled `404 — Not Found` body |
| Live: counter pair (fresh "phase9-audit" fingerprint) | first POST → `{"count":5}` (incremented from the Phase 7 baseline of 4); identical repeat → `{"count":5}` (no re-increment) |
| Live: S3 posture | anonymous LIST 403, anonymous object GET 403, public-access block all-true |
| Copy fidelity (dist/, freshly rebuilt) | every required string present (subtitle, all self-tile lines, all 8 tech entries, about text, contact intro, email, GitHub/LinkedIn); full visible-text extraction of all five page shapes traces 100% to `docs/copy.md` / `content/*.md`, plus only the sanctioned template-owned labels (About/Blog/Contact nav, "Tech" heading, "404 — Not Found") |

**Preview forensics (F-1):** the 3 reported updates are (a) `BucketObjectv2` for
`blog/what-is-changing/index.html` — a **real, explained content delta**: `content/POST_1.md` was
edited by the owner at 02:09 today, *after* the Phase 6 sync, so the live page serves the
pre-edit revision (closing line "I didn't check how long it took; less than an hour" live vs.
"It took 2h 26m minutes" in the working tree); (b) the docker-build `contextHash` input — the
build context is the repo root, so any doc edit flips the hash, but the rebuilt manifest digest
is **identical** to the deployed one (verified against the deployed function's ImageUri); and
(c) the Lambda `imageUri` shown as `[unknown]` only because the digest is computed during the
build — it resolves to the same digest. Net: **infrastructure drift zero**; one content object
awaits the owner's documented publish flow (`pulumi up` + CloudFront invalidation, PROJECT.md).
Publishing it is a mutation and is deliberately NOT performed in this read-only phase.

### 3. Fresh-eyes review — findings and dispositions

No finding produced a code change; none is a bug against the spec or the test contract.
Fixed: **none needed.** Consciously accepted:

- **AE-1 — graceful degradation verified locally, never live.** Inducing an ElastiCache outage
  in production is not a reasonable audit action. Mitigation: the degradation suite runs against
  a genuinely refused port (no mocks), and the byte-identical handler file is what the deployed
  image runs (digest match above).
- **AE-2 — counter is pumpable by adversarial clients.** Two routes: (i) `x-forwarded-for` is
  client-influenceable — CloudFront *appends* the viewer IP, and the handler reads the *first*
  entry, so a spoofed leading XFF entry varies the identity; (ii) more fundamentally, the
  fingerprint itself is client-supplied and unvalidated, so unlimited fresh identities can be
  fabricated regardless of IP handling. This is inherent to LOOP.md's design ("in theory this
  prevents… repetitive page-loads" — an honest-browser uniqueness model, which demonstrably
  works); hardening (e.g. trusting only the CloudFront-appended entry, rate limits) would be
  new design, not a fix. Recorded, not changed.
- **AE-3 — Lambda Function URL is publicly invocable** (auth NONE) if its hostname is
  discovered, bypassing CloudFront. Pre-decided by AD-1 and recorded in Phase 5/6; consequences
  are limited to AE-2's already-accepted surface. Accepted.
- **AE-4 — dev-server HEAD of a missing path returns the 404 page body.** Dev/test server only;
  production HEAD is handled by CloudFront/S3. Cosmetic, accepted.
- **AE-5 — repeat identity with a missing count key returns `{"count":0}`** (`GET` on an absent
  key after bloom membership): only reachable after store data loss; self-corrects at the next
  new visitor; serverless cache eviction at ~bytes of data is not a realistic event. Accepted.
- **AE-6 — `BF.RESERVE` "already exists" detected by `/exist/i` message match.** Behavior
  empirically validated on both engines: the local suite re-creates handlers per file (the
  branch runs constantly), and the live ElastiCache filter pre-exists every probe that
  succeeded today. A message-format change in a future engine would degrade to 503, the safe
  side. Accepted.
- **AE-7 — Phase 8's "consciously NOT cleaned" list re-evaluated, all rationales hold:**
  transport-adapter duplication (the Dockerfile ships only `handler.ts` — sharing would change
  the image contract), single-file handler (same reason), `candidatePaths` vs. the CloudFront
  rewrite function (different runtimes/languages), Phase 7 rough edges 1–4 (statuses unchanged;
  the cold-start ceiling has not recurred — today's probes were all prompt), `.env.txt`
  (gitignored local state, confirmed via `git check-ignore`), Status Board row practice
  (orchestrator marks completion, kept).

### 4. Completeness answers

- **Spec clauses with no test:** clauses 7–11 and 14–15 (S3/CloudFront/DNS/cache/image plumbing)
  are infrastructure facts that `bun test` cannot honestly reach; each is covered by IaC source
  plus AWS-side/live observation re-performed this phase (table above). Clause 4's "top of
  page" placement is structural+visual (markup position + screenshots). No clause is
  evidence-free.
- **Verified only locally, never live:** exactly one behavior — the counter's 503 outage path
  (AE-1). Everything else in the conformance table has live evidence.
- **Docs promising something nonexistent:** none found. PROJECT.md's checkable claims were
  each verified this phase: all commands exist in `package.json`/`docker-compose.yml`;
  `tests/README.md` exists; the stack outputs it names are exported by `infra/index.ts`;
  dist/ is 11 files; counter parameters (0.001 / 10k / 2s / 3.5s) match `handler.ts`;
  `README.md` untouched (standing order honored).
- **Known deltas:** the single pending content object (F-1) — the working tree's POST_1
  revision postdates the deploy and awaits the owner's publish flow. The draft POST_3
  title-collision remains by design (re-confirmed: its H1 still collides, so it stays unlisted
  and unfeatured; tests pin this).

### 5. Phase 10 hit-list (identifier sightings from this audit)

Committed-surface grep for account IDs / ARNs / IPs / endpoint hostnames came back clean — the
12-digit AWS account ID appears **only** inside gitignored state (`.pulumi-state/…/prod.json`;
also assume `.env`/`.env.txt`). For the scrub, in priority order:

1. **Verify gitignore holds at commit time**: `.pulumi-state/`, `.env`, `.env.txt`,
   `.claude/settings.local.json` (all confirmed ignored today via `git check-ignore`) — the
   account ID, cache endpoint, and Function URL hostname all live in Pulumi state.
2. `docs/todo/5_phase.md` (~line 124): default-VPC CIDR `172.31.0.0/16` and the us-east-2a/b/c
   subnet layout — AWS account-default values (near-zero sensitivity), but it is the one
   account-topology sentence in committed docs; Phase 10 should make the keep/scrub call.
3. `infra/Pulumi.prod.yaml` `encryptionsalt` + the passphrase then printed in `.env.example`:
   deliberately non-secret at the time per the file's own comment, and the stack config
   encrypts nothing sensitive (region only) — Phase 10 should ratify that this pair is safe to
   publish together. *(Superseded 2026-06-17: the passphrase was moved into the gitignored `.env`
   once AD-1's origin secret made it load-bearing — see `10_phase.md` (b).)*
4. Deliberately public, keep: domain `oliver-io.dev`; owner email (AD-6 — it is the site's
   contact page content; also in `scripts/build.ts`, `tests/spec-helpers.ts`, `_tasks.md`);
   GitHub/LinkedIn handles in `docs/copy.md`.
5. Safe-by-construction, keep: test IPs are RFC 5737 documentation ranges / loopback;
   service-principal ARNs are account-agnostic; `docs/todo/7_phase.md` already uses
   `<BUCKET>` placeholders.
6. `docs/todo/screenshots/*.png`: re-inspect visually for anything identifying beyond the
   public site itself before publishing.

### Verdict

Lock-in declared — see `_tasks.md` "Lock-in declaration (Phase 9)". The deployable artifact is
observed working at the public domain and matches the design spec clause-for-clause; the only
deltas are the explicitly accepted exceptions above.
