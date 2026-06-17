# Phase 3 — Implementation (TDD)

## Purpose

Make the Phase 2 suite pass by building the real product: the build-time markdown pipeline, the
counter service (Lambda-shaped), and the frontend — refined against the concept art until it is a
professional, dark-mode, understatedly beautiful site. Tests are the spec; the implementation
chases them.

## TDD Discipline

Work in increments: pick a failing test cluster, implement the behavior, watch it go green, move
on. If a test appears wrong, stop and reason (record it in `_tasks.md`) about whether changing it
violates the spec before touching it. Add new tests when implementation reveals genuinely new
surface area worth covering.

## Workstream A — Build Pipeline & Backend

1. **Markdown pipeline (build-time).** A Bun build step that turns `content/*.md` plus page
   templates into a self-contained static `dist/`. A markdown parser dependency is permitted;
   the rendering into the blog's visual style is custom (no markdown-rendering framework).
   Relative in-content `.md` links are transliterated to published HTML routes. The pipeline also
   derives whatever the landing page needs (most-recent-post selection, abridged excerpt) and
   emits per-page meta/social-preview tags.
2. **Counter service.** The hit-counter logic, structured so the same core runs both inside the
   local dev/test server and inside the eventual Lambda runtime. Behavior: receive a browser
   fingerprint with the request, combine it with the observed client IP, check/insert into a
   bloom filter in Redis, atomically increment only for unseen identities, return the current
   count. If Redis is down, degrade gracefully exactly as the tests specify. Honor AD-2
   (`_tasks.md`): the bloom mechanism must behave identically on local Valkey and ElastiCache
   Serverless Valkey — verify which commands both support and choose accordingly.
3. **Lambda packaging readiness.** Structure the service so Phase 5 can wrap it in a Bun-native
   Docker image (oven/bun base, small Lambda Runtime API loop) without rework. Building the image
   itself can wait for Phase 5; the handler's shape and its environment-driven configuration are
   this phase's concern.

## Workstream B — Frontend

1. **Site map (AD-6):** landing, about, blog index, one page per post, contact. Left side-panel
   directory navigation per the architecture spec. Hit counter displayed at the top of the page,
   hydrated client-side by asynchronously calling the counter API with a locally computed browser
   fingerprint.
2. **Copy fidelity (Standing Order 3).** Every visible string comes from `docs/copy.md` or the
   post content. Concept-art elements with no corresponding copy (e.g., Projects/Resume sections,
   button labels, prose visible only in the art) are omitted entirely. Invent nothing.
3. **Design.** Match the spirit of `docs/title.png` (landing) and `docs/blog.png` (post page):
   dark mode, restrained color used only where it earns its place, tech-forward, curated,
   professional. Include the unglamorous correctness work: meta tags, favicons-or-absence handled
   deliberately, hover/focus states, accessible semantics.
4. **Iterate visually.** Serve the built site locally and screenshot with Playwright; compare
   against the concept art; refine CSS until the resemblance is honest. Repeat at mobile,
   tablet, and desktop widths — everything must be responsive. On mobile, where columns stack,
   the personal-info side widget must read as an identity card, not as just another post card —
   differentiate it with deliberate, professional touches.
5. **Previews.** Landing and post pages carry meta tags good enough that embedding a link yields
   a respectable preview (title, description, social-card tags), sourced from real copy/content.

## Workstream C — Full-Fidelity Enactment (deferred by design)

The visual work is two passes. Workstream B (3B) establishes the design language — palette,
surfaces, typography hierarchy, responsiveness — on a behaviorally complete site. Pass **3C**
then enacts the art's full *composition*, and is deliberately scheduled **after the audit phases
(7–10) freeze and attest the behavioral contract**: a compositional rework is exactly the kind of
change that should happen under a locked, fully green suite and a verified live baseline, not
before it.

1. **Masthead.** A top bar on every page per `docs/title.png`: the `oliver-io` wordmark, the
   AD-6 navigation, and the hit counter docked at the far right (the counter is chrome with a
   home, not a floating element).
2. **Hero & landing feed.** The landing page leads with the wordmark at display scale, the
   subtitle as its deck, and a **text-free** CSS rendition of the art's stacked code-panel
   illustration (the no-copy rule bars the art's prose, not its geometry). Below the hero the
   feed has **two distinct tiers**: a single prominent "Latest post" card (the most recent
   non-draft post, abridged, click-through to the full post), and — directly beneath it — a
   **"More posts" archive** listing the *prior* non-draft posts most-recent-first. The archive
   must read as a deliberately different object from the featured card (a recessed, divided
   index of compact rows — ordinal marker, title, one-line excerpt, read time — not a stack of
   look-alike cards), so the page never looks empty yet never competes with the top post. The
   archive is omitted entirely when there is no prior post. (The art's right rail carries the
   profile/explore content; here that lives in the page rail per item 3.)
3. **Composition.** Content-left / rail-right, matching the art's hierarchy; the identity card
   moves into the rail and its avatar becomes a typographic monogram (no placeholder imagery).
4. **Post pages.** Enact `docs/blog.png`'s reading apparatus from content-derived data: a
   contents rail built from the post's own section headings, a more-posts card, a back-link,
   and a derived read time. Elements with no copy *and* no derivable data (share widgets, dates,
   feedback prompts, hero images) stay omitted.
5. **Typography.** Replace the system stack with self-hosted distinctive faces (a display-capable
   grotesk + a mono for chrome details); establish a real display scale. No third-party requests.
6. **Sanctioned chrome (scope ruling).** The wordmark `oliver-io` is the site's own domain — its
   name is sanctioned content everywhere chrome needs it. Additionally, exactly these
   template-owned navigational strings carry the same standing as the AD-6 nav labels:
   "Latest post", "Back to all posts", "N min read" (derived), "Contents", "More posts",
   "© oliver-io". Nothing else may be invented.
7. **Redeploy and re-verify.** Ship via the Phase 6 process (build → `pulumi up` → CloudFront
   invalidation) and repeat the Phase 7-style live pass: console clean, counter hydrating,
   responsive at mobile widths, screenshots recorded.

## Acceptance Criteria

- Entire Phase 2 suite passes, plus any tests added along the way; full coverage of the logical
  branches discovered during implementation.
- Side-by-side screenshot review (recorded in the `## Outcome` section) showing desktop and
  mobile captures and an honest assessment of resemblance to both concept images.
- A grep-level audit confirming no invented user-facing copy.
- Counter behavior demonstrated end-to-end locally: first identity increments, repeat identity
  does not, Redis-down degrades gracefully.
- (3C, post-audit) The composition enacts the art — masthead, hero, rail, footer, post reading
  apparatus — with the suite still green untouched, the chrome limited to the sanctioned list,
  and the live redeploy re-verified browser-clean.

## Guardrails

- No deployment or IaC work. No commits. No README edits.
- Keep dependencies minimal: a markdown parser is sanctioned; reach for anything else only with
  recorded justification in `_tasks.md`.

## Handoff

Phase 4 smoke-tests the assembled artifact. Note: exact build/serve commands, where `dist/` lands,
how the counter service is wired locally, and any environment variables the full stack needs.

## Outcome (3A — functional)

*Completed 2026-06-12. Suite: **51 tests, 51 pass / 0 fail** (the contract's 48 + 3 added for new
surfaces), `bunx tsc --noEmit` clean. No git commits; README.md/LOOP.md untouched.*

### What was built where

```
scripts/build.ts            real build pipeline (exports build(); CLI via import.meta.main)
src/site/copy.ts            strict docs/copy.md parser (build fails loudly if copy drifts)
src/site/markdown.ts        custom HTML renderer over marked's LEXER (tokens in, our HTML out);
                            .md-link transliteration hook; title/first-paragraph extraction
src/site/templates.ts       page templates + route constants (semantic HTML; 3B restyles CSS only)
src/site/assets/site.css    dark-mode baseline stylesheet (copied verbatim into dist/assets/)
src/site/assets/counter.js  client hit-counter hydration (local fingerprint -> POST /api/hits)
src/counter/handler.ts      Lambda-shaped counter core: CounterHttpRequest -> CounterHttpResponse
src/server/app.ts           AD-4 server: serves dist/ statically + mounts the counter at /api/hits
tests/preload.ts            builds a fresh dist/ before every `bun test` (wired in bunfig.toml)
bunfig.toml                 [test] preload registration
dist/                       build output (gitignored): index, about/, blog/, blog/<slug>/,
                            contact/, 404.html, assets/{site.css,counter.js}
```

### Commands & environment

- Build: `bun run build` → writes `dist/` (10 files today). Deterministic; deletes and recreates
  `dist/` each run.
- Serve: `bun run serve` (PORT env, default 3000 — **note:** an unrelated pre-existing process
  `bun run src/server/index.ts`, pid 34996, started 00:28, was holding port 3000 during 3A; it was
  left alone and the smoke test used `PORT=3107`). Serves `dist/` + `/api/hits`.
- Test: `bun test` — the preload rebuilds `dist/` first, so it is self-contained. Valkey must be
  up (`bun run redis:up`).
- Env: `REDIS_URL` (read at **app creation** in `createApp`, never at module import — degradation
  suite verified), `PORT` (serve only).

### Recency derivation (deterministic, documented)

Posts are `content/POST_<n>.md`; the numeric ordinal is publication order and the highest ordinal
among **non-draft** posts is "most recent" (file mtimes never consulted). A post whose slugified
title collides with a lower-ordinal post is a *draft/revision artifact*: published at a
disambiguated slug (`<slug>-<ordinal>`) so in-content links resolve, but unlisted on the blog
index and never featured. This matters because content drifted mid-phase (POST_3.md appeared as a
verbatim copy of POST_1's previous revision, same H1; POST_1 was revised to link `./POST_3.md`) —
full ruling under "### TDD rulings" in `_tasks.md`. Net: latest = POST_2 ("Nothing New In
Software Yet"), exactly as this contract pins; when POST_3 gains its real title it automatically
becomes listed and latest (at which point tests/spec-helpers.ts `POSTS`/`LATEST_POST` must be
updated to match the content).

### Counter / bloom design (+ AD-2 parity note)

- Identity = `SHA-256(fingerprint + "\n" + viewerIP)`; IP = first entry of `x-forwarded-for`
  when present (CloudFront stand-in per AD-1), else the socket address from `server.requestIP`.
- Redis keys (namespaced): `site:hits:v1:bloom` (bloom filter), `site:hits:v1:count` (counter).
- Command surface is deliberately minimal for AD-2 parity: **only `BF.RESERVE` + `BF.ADD`**, both
  provided by the official valkey-bloom module that ships in the local `valkey/valkey-bundle:8.1`
  AND in ElastiCache for Valkey 8.1+. The filter is explicitly reserved (error rate 0.001,
  capacity 10000, default scaling) so behavior never depends on server-default tuning — verified
  live via `BF.INFO` against the local container. Phase 6/7 must re-verify empirically on the
  deployed cache per AD-2.
- `BF.ADD` is atomic and returns 1 only for first-seen items; only then is `INCR` issued, so an
  identity can never increment twice. (Cross-key atomicity is two commands, not a transaction: a
  crash between them undercounts by at most one — accepted.)
- Outage posture: lazy Redis client created from config captured at handler creation; 2s connect
  timeout + 3.5s per-operation ceiling; any failure → generic 503 JSON (`{"error":"hit counter is
  temporarily unavailable"}`, no internals) and the client is discarded so the next request
  retries fresh. Pages never touch Redis.
- **Lambda readiness (Phase 5):** `createCounterHandler(config)` consumes a transport-agnostic
  `CounterHttpRequest {method, headers, body, sourceIp}` and returns `CounterHttpResponse
  {statusCode, headers, body}`. The local server adapts Bun's Request to it; a Lambda Runtime API
  loop adapts the Function URL event the same way. Config (REDIS_URL) is injected at creation.

### Fingerprint approach (client)

`src/site/assets/counter.js` hashes stable, non-invasive browser signals (UA, languages,
platform, hardware concurrency, touch points, screen geometry, timezone) with SubtleCrypto
SHA-256 (FNV-1a fallback on insecure contexts) — only the hash leaves the machine. All failure
paths are silent; the counter element hides while empty (`:empty` CSS).

### Dependencies added

- `marked` (zero-dep markdown tokenizer) — the parser sanctioned by AD-3. Lexer only; HTML
  emission is custom. Recorded in `_tasks.md`. No other additions.

### Tests added / changed (rulings)

- **No existing test was changed.** The mid-phase content drift was absorbed by the draft rule
  (ruling recorded in `_tasks.md ### TDD rulings`).
- Added (3, all integration-true): GET `/api/hits` rejected as 4xx (hit-counter.test.ts);
  socket-address identity fallback when `x-forwarded-for` is absent (hit-counter.test.ts);
  blog index never lists two destinations under one visible title — the draft-unlisting guard
  (static-serving.test.ts).

### Copy-fidelity notes

All visible prose flows from docs/copy.md (via the strict parser) or content/*.md (via the
renderer). Template-owned visible strings are limited to: nav/page labels About/Blog/Contact
(required by AD-6 and the Phase 2 suite), the "Tech" sidebar heading (a copy.md heading), and
"404 — Not Found"/"Method Not Allowed" (HTTP reason phrases). Contact channels: Email →
oliver.l.carrillo@gmail.com (AD-6), LinkedIn → URL from copy.md's self-tile. No Projects/Resume
anywhere. Favicon handled deliberately as `<link rel="icon" href="data:,">` (suppresses the
request; 3B may design a real one).

### Left for 3B (visual refinement)

- **Where to work:** styling lives entirely in `src/site/assets/site.css`; markup in
  `src/site/templates.ts` (semantic: `.shell` grid → `.side-panel` (self-tile, nav, tech) +
  `.content-col` (`.top-bar` with `#hit-counter`, `main`)). Rebuild with `bun run build`, serve
  with `bun run serve` (pick a free PORT), screenshot with Playwright.
- Current state is a *reasonable dark baseline*, not concept-art fidelity: compare against
  docs/title.png and docs/blog.png and refine.
- Responsive pass: columns stack below 860px; the self-tile needs the "identity card, not just
  another card" mobile treatment per the phase doc. Hover/focus states exist but are minimal.
- Post body typography (posts use multiple H1s as section heads — consider visual hierarchy),
  hit-counter presentation (currently a bare numeral chip — no label by copy-fidelity rule),
  optional real favicon, side-by-side screenshot review + grep-level copy audit recorded in the
  final Phase 3 outcome.

## Outcome (3B — visual)

*Completed 2026-06-12. Suite after the visual pass: **51 tests, 51 pass / 0 fail**; fresh
`bun run build` writes 11 files (favicon.svg is new). No git commits; README.md/LOOP.md untouched;
the unrelated port-3000 process and the Valkey container were left alone; the 3B dev server
(PORT=3211) was killed at the end.*

### Rounds of iteration

Three genuine rounds against the live site via Playwright (desktop 1440×900, tablet 820×1180,
mobile 390×844; the two concept PNGs were re-inspected in cropped thirds at full resolution to
extract the design language before round 1):

1. **Round 1 — full restyle.** Rewrote `src/site/assets/site.css` end to end: near-black
   blue-cast palette (`#06090f` page, `#0b1019` surfaces, 1px `#1b2433` borders), faint top
   radial blue glow echoing the art's hero illustration, white headings over muted body text,
   restrained `#5ea2ff`/`#2f7df6` accent. Identity card became a distinguished card (gradient
   field, accent top hairline, CSS-only abstract avatar disc, centered composition, pill links);
   nav gained glyph-free CSS chevrons and an accent-bar current state; tech card became the art's
   accent-dot list; hero subtitle given display register with a decorative accent rule; post
   cards restyled with hover lift; full article typography pass (70ch measure, leading-H1 title
   scale vs. section-H1 scale, lede paragraph treatment, accent list markers, dark code blocks,
   card-style blockquotes); contact rows, 404, focus-visible rings, selection color,
   reduced-motion guard.
2. **Round 2 — avatar + responsive.** The avatar disc read as a glossy toy ball at full
   resolution; flattened the gradient and added an inner ring so it reads as a deliberate
   abstract mark. Verified mobile (390) and tablet (820): columns stack content-first, nav
   becomes a horizontal pill row, identity card keeps its gradient/avatar/hairline treatment and
   clearly reads as "the person," not another post card.
3. **Round 3 — full-res confirmation pass.** Re-screenshotted all five pages plus 404 at desktop
   and crop-inspected at 1:1; accepted the design; captured the final record set.

### Side-by-side assessment (honest)

- **vs. `docs/title.png` (landing):** The palette, surface treatment, accent discipline, and
  card language now genuinely match the art — near-black field with a top blue glow, quiet
  bordered cards, white titles, muted excerpts, blue used only for dots/links/current-state. The
  identity card mirrors the art's (avatar presence, centered name, uppercase muted role, bio,
  link buttons), with an abstract gradient disc standing in for the photo (no asset exists). The
  hit counter sits top-right as in the art (mono digits + glow dot; no label — none exists in
  copy). **Gaps deferred to Pass 3C per the charter:** the "oliver-io" hero wordmark and
  masthead, the "Latest post" eyebrow, the hero illustration (text-free CSS rendition), the
  footer, and the rail composition — in the interim the subtitle carries the hero register
  (display size, accent overline). **Out of scope permanently (no copy, no derivable data):**
  "View My Work"/"Read the Blog" buttons, Projects/Resume/Explore labels, date eyebrows, tag
  pills. The 3B page therefore reads sparser than the art at desktop — design language landed,
  composition reserved for 3C.
- **vs. `docs/blog.png` (post page):** Generous reading column (70ch), large white title, lede
  paragraph slightly raised, section heads (the posts' repeated H1s) visually subordinated to
  the title, accent-marker lists, underlined-on-accent links, dark bordered code-block and
  card-style blockquote treatments matching the art's. **Gaps deferred to Pass 3C:** the
  contents/More-posts rail, "Back to all posts," the read-time line. **Out of scope permanently
  (no copy, no derivable data):** share widget, dates, hero image, feedback widget. Until 3C the
  left side panel (architecture spec) stands in for the art's right rail.

### Responsive / mobile

Breakpoint 900px: single column, content first; nav collapses to a centered horizontal pill row
(chevrons hidden); the self-tile keeps gradient field + hairline + avatar + centered pills so it
is unmistakably an identity card next to the flat post cards; bio line-length capped. Verified at
390w and 820w on landing and post pages — nothing overflows, tap targets are comfortable.

### The unglamorous correctness

Hover and focus treatments on every interactive element (`:focus-visible` accent ring globally;
hover states on nav, tile links, post cards, contact rows, prose links); `<meta name="theme-color"
content="#06090f">` added; favicon upgraded from the `data:,` placeholder to a generated abstract
SVG mark (`src/site/assets/favicon.svg` — floating-panels motif from the art; explicitly no
text/initials); `prefers-reduced-motion` honored; contrast kept high (body `#c3cedb` on `#06090f`,
muted text ≥ `#8694a8` used only at ≥0.86rem).

### Console errors

Zero console errors/warnings on landing, blog index, both listed posts, the unlisted draft route,
about, and contact across all three widths. The only console entry of the session is the
deliberate HTTP 404 status of the not-found URL itself on the 404 page — correct behavior, not a
defect.

### Copy-fidelity re-audit

No new visible text was introduced: the template diff is head-metadata only (theme-color +
favicon link) plus *removal* of the landing card's duplicated title link; every CSS `content:`
value added is the empty string (all decoration is border/gradient-drawn); the favicon is
glyph-free. Grep audit over `dist/` for concept-art-only verbiage (Latest Posts, View My Work,
Read the Blog, Projects, Resume, Explore, Tech I Work With, Table of Contents, Share, More Posts,
min read, All rights reserved, helpful, View all) matches only legitimate copy.md/content prose
("projects" inside the bio/about/post text). Verdict: clean.

### Screenshots (kept for the record)

```
docs/todo/screenshots/landing-desktop-1440.png
docs/todo/screenshots/landing-tablet-820.png
docs/todo/screenshots/landing-mobile-390.png
docs/todo/screenshots/post-desktop-1440.png
docs/todo/screenshots/post-mobile-390.png
docs/todo/screenshots/blog-index-desktop-1440.png
```

### Files touched in 3B

- `src/site/assets/site.css` — rewritten (the design pass).
- `src/site/assets/favicon.svg` — new generated abstract asset (auto-copied by the build).
- `src/site/templates.ts` — head metadata (theme-color, favicon link) + removal of the redundant
  duplicate post link in the landing card. No route/server/behavior changes; suite re-run green
  after the template edit and again at close.

## Outcome (3C — full-fidelity enactment)

*Completed 2026-06-12, after Phase 10's attestation closed the audit sequence — exactly the
deferred scheduling the charter prescribes: the compositional rework executed under a frozen,
fully verified behavioral contract. Suite at close: **51 tests, 51 pass / 0 fail, untouched** —
the strongest evidence the pass stayed inside the behavioral contract. Both typechecks clean.
No git commits; README.md/LOOP.md untouched.*

### What was enacted (charter items 1–7, all delivered)

1. **Masthead** on every page (including 404): wordmark `oliver-io` (CSS accent glyph + blue
   `-io`), AD-6 nav with active states, hit counter docked far-right as a mono pill that hides
   until hydrated (pulse-dot affordance). Sticky, near-opaque field. (A `backdrop-filter`
   variant was tried and dropped: blur over a uniformly dark page is invisible, and it
   miscomposites in headless Chromium — which would have broken our own screenshot verification.)
2. **Hero & landing feed**: display-scale wordmark (clamp to ~4.6rem, weight 800, gradient
   `-io`), subtitle as deck, and the art's stacked panels rebuilt text-free in CSS — three
   perspective-tilted translucent cards with code-line bars, one glowing accent line each,
   dot-grid field behind, slow float animation. Below: the "Latest post" featured card, then a
   distinct **"More posts" archive** — a recessed, hairline-divided index of compact rows
   (mono ordinal `01…`, title, one-line clamped excerpt, read time, hover chevron) listing the
   prior non-draft posts most-recent-first. It reads as a clearly different object from the
   raised featured card (recessed inset vs. raised card + shadow), fills the formerly empty
   left column, and is omitted when no prior post exists.
3. **Composition flipped** to content-left / rail-right; identity card moved into the rail; the
   3B avatar disc (which still read as a placeholder at full resolution) replaced by a
   typographic monogram tile.
4. **Post pages**: back-link, derived read time, sticky **Contents** rail (anchor links from the
   post's own section H1s), **More posts** card, and a code-block header treatment driven by the
   fence's language tag (`pre[data-lang]` → traffic dots + language label; no current post uses
   fences — the treatment is ready for content that does).
5. **Typography**: self-hosted **Hanken Grotesk** (variable, +italic) and **IBM Plex Mono**
   (400/600), latin subsets, ~100KB total, `@font-face` + preload — zero third-party requests.
6. **Chrome audit**: template-owned visible strings are exactly the charter's sanctioned list
   plus the AD-6 labels and the 404 reason phrase. Nothing else invented.
7. **Redeployed and re-verified live**: `pulumi up` (4 created — the font objects; 10 updated;
   `syncedObjectCount` 11→15; `infra/index.ts` gained `.woff2 → font/woff2` in its fail-closed
   content-type map), CloudFront invalidation issued (id redacted), then a live
   Playwright pass: **0 console errors/warnings**, both fonts active (`document.fonts.check`),
   counter hydrated live (the probe browser was a genuine new unique), fonts served as
   `font/woff2`, mobile 390px with zero horizontal overflow.

### Implementation notes

- `src/site/markdown.ts` extended additively: unique slugified ids on headings, a `sections`
  list (H1s after the title) powering the contents rail, `wordCount` powering read time
  (~220wpm, min 1), `data-lang` on fenced code. `scripts/build.ts` threads `sections`/
  `readMinutes` into `SitePost` and gives `postMain` its sibling posts.
- `src/site/templates.ts` rebuilt around masthead / main / footer with a shared content+rail
  grid; the `#hit-counter[data-endpoint]` contract and all routes/labels unchanged.
- Polish layer: film-grain wash (SVG turbulence data-URI), staggered entrance choreography,
  hover micro-interactions (card lift + stretched-link titles, chevron nudges, counter pulse),
  `prefers-reduced-motion` honored throughout.

### Evidence

```
docs/todo/screenshots/v2-live-landing-1440.png   (live, post-3C)
docs/todo/screenshots/v2-live-post-1440.png      (live, post-3C)
```

The Phase 7 rough edge "counter pill is visually subtle" is closed by the masthead docking.
Cache-Control and the cold-start watch item are untouched by this pass and remain as recorded.
