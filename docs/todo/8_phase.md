# Phase 8 — Cleanup, Documentation, Refactor

## Purpose

Turn a working result into a maintainable one: prune the scaffolding debris, refactor what the
TDD sprint left rough, and document the system in `PROJECT.md` so a newcomer (or the owner, in six
months) can operate everything without spelunking.

## Scope of Work

1. **Repo hygiene.** Remove dead files, vestigial scaffolding, unused dependencies, and stray
   build/debug artifacts. Verify `.gitignore` covers everything generated, environmental, or
   stateful (build output, env files, Pulumi state/backends, screenshots taken during iteration —
   keep only what has documentation value).
2. **Refactor pass.** With the full test suite as a safety net, address the debt the
   implementation sprint accrued: duplication between dev server and Lambda paths, awkward
   module boundaries, naming that no longer matches what things became. Behavior must not change;
   the suite proves it.
3. **`PROJECT.md`.** Create it (never touching `README.md` — Standing Order 2) as the index of
   how the system works: the architecture at a glance, repo layout, every operational command
   (build, test, local stack, deploy, content update), how the counter/bloom design works, the
   testing philosophy, and where the living documents (`docs/todo/`) fit into the story.
4. **Document synchronization.** Sweep `docs/todo/*` and `_tasks.md`: every phase doc's
   `## Outcome` reflects what actually happened, decisions records match reality, and stale
   intentions are corrected rather than left to mislead.
5. **Content-update story.** Make sure the "publish a new post" path is documented end-to-end
   (drop a markdown file, build, sync) — that is the site's whole reason to exist.

## Acceptance Criteria

- Full test suite still green after every refactor and removal.
- `PROJECT.md` exists and is sufficient to build, test, run, deploy, and publish a post without
  reading source code.
- `README.md` untouched.
- No orphaned files or dependencies; documents in `docs/todo/` are mutually consistent.

## Guardrails

- Refactoring only — no new features, no behavior changes, no infrastructure changes.
- If a refactor tempts a test change, apply the TDD reasoning rule (Standing Order 5) first.

## Handoff

Phase 9 is the final audit. Note anything you consciously chose *not* to clean up and why, so the
auditor doesn't re-litigate it blind.

## Outcome

*Completed 2026-06-12. Suite at close: **51 tests, 51 pass / 0 fail**; `bunx tsc --noEmit` clean
at the repo root AND from `infra/` (each package under its own tsconfig); `bun run build` output
verified **byte-identical** to the pre-Phase-8 baseline (sha256 over all 11 `dist/` files,
compared before and after every change — the live deployment's inputs are untouched). No git
commits; README.md untouched; zero AWS interaction of any kind this phase.*

### Repo hygiene (what was removed / fixed)

- **Removed** `src/counter/.gitkeep` and `src/site/.gitkeep` — Phase 1 placeholders for
  directories that have held real modules since Phase 3.
- **`.gitignore`**: added `.claude/settings.local.json` (per-machine Claude Code permissions —
  local state that must not be committed). Verified existing coverage: `dist/`, `node_modules`
  (both packages), `.env`/`.env.txt`, `.pulumi-state/`, `infra/bin` all confirmed ignored via
  `git check-ignore`. Nothing generated or stateful is committable.
- **`.env.example`**: removed the stale `AWS_REGION=us-east-1` line (nothing in the project reads
  it, and it contradicted the actual region contract — us-east-2 in `infra/Pulumi.prod.yaml`,
  ACM in us-east-1 via explicit provider) and replaced it with a comment stating where region
  truly lives.
- **Root `tsconfig.json`**: added `"exclude": ["node_modules", "dist", "infra"]`. The root sweep
  had been typechecking `infra/index.ts` under the wrong compiler settings (root's
  `noUncheckedIndexedAccess` etc.), producing 6 spurious errors; `infra/` is its own package with
  its own tsconfig (`files: ["index.ts"]`, node types) and typechecks clean from its own
  directory — exactly how Phase 5 verified it. Boundary fix only; no code changed.
- **No stray artifacts found**: no `.playwright-mcp/` leftovers, no temp screenshots (all 8 files
  in `docs/todo/screenshots/` are referenced by phase outcomes and kept), no orphaned files, no
  unused dependencies (root: `marked`/`@types/bun`/`typescript` all used; infra: all three
  `@pulumi/*` packages imported).

### Refactor pass (what changed and why)

- **Single source for the counter route**: `src/server/app.ts` had its own
  `const HITS_PATH = "/api/hits"` duplicating the exported `HITS_PATH` in
  `src/site/templates.ts` (the constant the built pages embed). The server now imports the
  site's constant, so the dev/test server and the built pages can never drift apart. Suite
  re-run after the change: 51/51; rebuilt `dist/` hash-identical.
- That is the only code refactor. The TDD sprint left less debt than the charter anticipated;
  no test changes were needed (no new TDD rulings).

### PROJECT.md (created at repo root)

Section inventory: Architecture at a glance (ASCII topology + the three load-bearing facts) ·
Repo layout · Operational commands (install/redis/build/serve/test/typecheck table) · Deploying
(Pulumi state-backend + passphrase contract, deploy sequence, first-deploy slowness, invalidation
requirement) · Publishing a post (the end-to-end content story: `POST_<n>.md` naming, H1/slug
rules, draft/title-collision rule, recency rule, cross-post `.md` links, the
`tests/spec-helpers.ts` sync step, build → `pulumi up` → CloudFront invalidation) · The hit
counter (fingerprint → SHA-256 identity → BF.RESERVE/BF.ADD gate → INCR; graceful 503 posture;
same handler in dev server and Lambda) · Testing philosophy (points at `tests/README.md`) ·
Where docs/todo/ fits (+ "Known operational notes" reflecting the Phase 7 rough-edge statuses).
Identity hygiene honored: the only proper noun is the public domain.

### Document synchronization (corrections made)

- **`_tasks.md` "Current State"** was three phases stale (described Phase 3-in-progress, a stub
  build, a 48-test suite). Rewritten to the post-Phase-7/8 reality, with an explicit note that it
  was rewritten at Phase 8. Standing Orders, ADs 1–6, TDD rulings, Status Board, and Log were
  checked against reality and left untouched (all accurate; the Log is the orchestrator's).
- **`5_phase.md`** resource table claimed the Lambda is created from `image.ref` — the one plan
  detail Phase 6 disproved. Added a small bracketed correction pointing at the
  `imageUri = <repositoryUrl>@<digest>` fix in `6_phase.md ## Outcome`. No Outcome prose was
  rewritten anywhere — outcomes are the record.
- All other phase docs audited: remaining forward-looking text is self-dated ("stub until
  Phase 3", "risks for Phase 6") and resolved explicitly by later outcomes — not misleading, left
  as history. Phase 7 rough-edge statuses (1 noted-and-skipped, 2 deferred to Pass 3C, 3 by
  design, 4 open watch item) are reflected in PROJECT.md's operational notes; none were
  implemented here, per the Phase 8 dispatch instruction (visual work belongs to 3C).

### Consciously NOT cleaned (for the Phase 9 auditor)

1. **Header-lowering duplication** between `src/server/app.ts` (Bun Request → CounterHttpRequest)
   and `infra/lambda/runtime.ts` (Function-URL event → CounterHttpRequest): inherent
   transport-adapter code. A shared helper would have to be COPY'd into the Lambda image
   (the Dockerfile deliberately ships only `handler.ts` + `runtime.ts`), changing the deployed
   image inputs for zero behavioral gain. Skipped.
2. **`src/counter/handler.ts` stays single-file by design** — same reason: it is the one file the
   Lambda image copies from `src/`; splitting it would alter the image build contract.
3. **`candidatePaths` in app.ts vs. the CloudFront viewer-request rewrite** in `infra/index.ts`
   conceptually overlap, but live in different runtimes/languages (Bun TS vs. cloudfront-js 2.0)
   — unsharable.
4. **Phase 7 rough edges 1–4** (Cache-Control headers, counter-pill subtlety, draft title
   collision, cold-start watch item): statuses pre-decided; not implemented here.
5. **`.env.txt`** (a gitignored local env file in the working tree) was left in place — it is the
   owner's local state, already excluded from any commit.
6. **The Status Board row for Phase 8** still reads "in progress" — marking it complete is the
   orchestrator's verification step, not the implementer's self-report.
