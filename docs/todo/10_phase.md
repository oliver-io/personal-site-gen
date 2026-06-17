# Phase 10 — Identity Scrub & Publish-Safety Audit

## Purpose

Make the repository safe to push publicly as a demonstration of the agentic build process.
Obliterate identifying information that accumulated in session documents — AWS account details,
IP addresses, infrastructure identifiers — while keeping the documents truthful and useful.

## What Counts as Identifying

- AWS account IDs (12-digit, standalone or embedded in ARNs, ECR registry URLs, Function URLs).
- IP addresses observed during testing (visitor IPs, resolved distribution IPs, VPC CIDRs if they
  reveal account specifics), and raw fingerprint values paired with IPs.
- Hosted zone IDs, distribution IDs, Function URL hostnames, cache endpoints — anything that maps
  the public domain to private account resources beyond what DNS already reveals.
- Credentials of any kind (there should be none — confirm), session tokens, signed URLs.
- **Not** identifying (keep): the domain itself, the owner's name/handles/links from `docs/copy.md`
  (they are the site's content), region names, and the IaC code as long as it derives identity at
  runtime rather than hardcoding it.

## Scope of Work

1. **Sweep everything trackable.** All session documents (`docs/todo/*`, `_tasks.md`,
   `PROJECT.md`), source, tests, IaC, and configuration. Use systematic pattern searches (account
   ID shapes, ARN shapes, IP shapes, URL shapes of AWS services) — not memory — across every file
   that would be pushed.
2. **Scrub, don't shred.** Replace identifiers with descriptive placeholders so documents stay
   readable as a process demonstration. Don't delete the narrative — de-identify it.
3. **Check the untracked periphery.** Confirm `.gitignore` actually excludes env files, Pulumi
   state/backend files, local screenshots, and anything else stateful that pattern-searching
   flagged. The audit covers what *would* be committed, not just what is tracked today.
4. **Re-verify nothing broke.** The scrub must not touch functional values the system needs at
   runtime (those belong in env/Pulumi config, which are ignored anyway). Run the test suite once
   more; confirm IaC still previews cleanly with identity coming from the environment.
5. **Final attestation.** Record in `## Outcome`: the patterns searched, files touched, and an
   explicit statement that a `git add -A`'d tree contains no identifying information. The owner
   commits after their own inspection — still no commits from the loop.

## Acceptance Criteria

- Pattern sweeps for account IDs, ARNs, IPs, AWS resource IDs, and credential shapes return zero
  hits across the would-be-committed tree (or only sanctioned content like `docs/copy.md` links).
- Tests still green; `pulumi preview` still clean after the scrub.
- Attestation written; project declared push-safe.

## Guardrails

- When in doubt about whether a value identifies the account, scrub it — placeholders are cheap.
- Never scrub the user-facing site content from `docs/copy.md`; it is intentionally public.
- This phase ends the loop's audit sequence; the only work that follows it is the Phase 3
  charter's deferred Pass 3C (visual enactment under the then-frozen contract). No commits —
  the owner inspects and commits.

## Outcome

*Executed 2026-06-12 by the Phase 10 scrub agent. Read-only toward AWS; no commits; **zero
scrub edits were necessary** — the committable tree was already clean (prior phases wrote their
Outcomes redacted, and the IaC derives identity at runtime). This section is the attestation.*

### 1. Sweep methodology

The audited surface is exactly the would-be-committed tree:
`git ls-files --cached --others --exclude-standard` (64 files — tracked + untracked, gitignored
excluded), searched with `git grep -nI --untracked` so the sweep covers precisely what
`git add -A` would stage. Patterns run, with verdicts:

| Pattern (regex) | Hits | Verdict |
|---|---|---|
| `[0-9]{12}` (account-ID shape) | 0 | clean |
| `arn:aws` | 2 | sanctioned: account-agnostic `arn:aws:iam::aws:policy/...AWSLambdaVPCAccessExecutionRole` (`infra/index.ts:248`); a meta-reference to the grep pattern itself (`5_phase.md:158`) |
| `\b\d{1,3}(\.\d{1,3}){3}\b` (IPv4) | 10 | sanctioned: RFC 5737 doc ranges (`203.0.113.*`, `198.51.100.*`, `192.0.2.*`) and loopback `127.0.0.1` in tests/docs; plus the default-VPC CIDR judgement call (§3a) |
| `([0-9a-fA-F]{1,4}:){3,}…\|2001:db8\|::1` (IPv6) | 0 | clean |
| `\bZ[0-9A-Z]{13,}\b` (hosted-zone IDs) | 0 | clean (zone + CloudFront alias zone are runtime lookups: `getZoneOutput`, `cdn.hostedZoneId`) |
| `\bE[0-9A-Z]{12,}\b` (distribution IDs) | 0 | clean |
| `[a-z0-9-]*\.cloudfront\.net` | 1 | sanctioned: already-redacted `<EDGE_HOST>.cloudfront.net` (`7_phase.md:60`) |
| `lambda-url` (Function URL hostnames) | 0 | clean |
| `amazonaws\.com` (incl. `*.cache.amazonaws.com`, S3 hostnames) | 6 | sanctioned: service principals (`lambda.`/`cloudfront.amazonaws.com`), generic endpoint prose, and the pre-redacted `https://<BUCKET>.s3.us-east-2.amazonaws.com/...` (`7_phase.md:107`) |
| `AKIA[0-9A-Z]{16}\|ASIA[0-9A-Z]{16}\|aws_secret\|aws_access\|secret_access_key\|aws_session_token` | 0 | clean |
| `dkr\.ecr\|\.ecr\.` (ECR registry URLs) | 2 | sanctioned: Pulumi SDK API names (`aws.ecr.Repository`, `getAuthorizationTokenOutput`), no registry hostname |
| `sha256:[0-9a-f]{12,}` (image digests) | 0 | clean |
| `(vpc\|subnet\|sg\|eni\|ami\|i\|vol\|rtb\|igw\|acl)-[0-9a-f]{8,17}` | 0 | clean |
| `eyJ…` / `Bearer …` (JWT/token shapes) | 0 | clean |
| `[0-9a-fA-F]{32,}` (fingerprints/keys) | 0 | clean |
| email-address shape | 4 | all the sanctioned AD-6 contact address (`_tasks.md`, `3_phase.md`, `scripts/build.ts`, `tests/spec-helpers.ts`) |
| `C:\Users\|/c/Users` (local machine paths) | 0 | clean |
| `on\.aws` / `console.aws` / `aws_profile` / `sso_` | 0 | clean |

**Positive control:** the real identifiers were extracted from the gitignored Pulumi state
(`.pulumi-state/.pulumi/stacks/personal-site/prod.json`) — the 12-digit account ID, the
Function-URL hostname, the ElastiCache Serverless endpoint, both CloudFront distribution-shaped
IDs, and the hosted-zone ID — and each was literal-grepped against the committable tree:
**all clean.** They exist only in gitignored state/env files.

### 2. Screenshots — visual verdicts

All 8 `docs/todo/screenshots/*.png` inspected, plus the two concept-art inputs:

- `landing-desktop-1440`, `blog-index-desktop-1440`, `landing-mobile-390`,
  `landing-tablet-820`, `post-desktop-1440`, `post-mobile-390`,
  `phase4-landing-counter-2`, `phase7-live-landing` — **all clean**: rendered site content
  only (name, handles, copy — sanctioned by design). No browser chrome, no URL bars, no
  console output, no AWS identifiers. Counter-pill values (95, 2) are non-identifying.
- `docs/title.png`, `docs/blog.png` (concept art) — lorem-ipsum mockups, clean.

Nothing deleted; nothing needed re-marking.

### 3. Judgement calls (from the Phase 9 hit-list)

- **(a) `5_phase.md` default-VPC sentence (`172.31.0.0/16`, us-east-2a/b/c) — KEEP.**
  `172.31.0.0/16` is the CIDR AWS assigns to *every* account's default VPC, and three default
  subnets across `us-east-2a/b/c` is the standard default-VPC layout for every account in that
  region. The sentence reveals only "the stack uses the default VPC," which the surrounding
  prose states explicitly. Generic AWS defaults, not account topology.
- **(b) Committed `encryptionsalt` (`infra/Pulumi.prod.yaml`) + Pulumi passphrase — accepted at
  Phase 10, then SUPERSEDED 2026-06-17.** Originally the passphrase lived (non-secret) in the
  committed `.env.example`; the committed `encryptionsalt` is a salt, not a secret, and stays. When
  AD-1's origin-verify secret landed (a real `random.RandomPassword` value held encrypted in
  state), the passphrase stopped being a throwaway — so it was moved out of `.env.example` into the
  gitignored `.env` and scrubbed from every committed doc. The stack *config* still encrypts only
  `aws:region: us-east-2`; state (where real values live) is gitignored. Recommended follow-up:
  rotate the passphrase to a strong random value — `pulumi stack change-secrets-provider passphrase`
  re-encrypts salt + state secrets under the new value.
- **(c) `.gitignore` coverage — VERIFIED via `git check-ignore`:** `.env`, `.env.txt`,
  `.pulumi-state/` (including the state JSON itself), `dist/`, `node_modules/`,
  `infra/node_modules/`, `infra/bin/`, `.claude/settings.local.json` — **all IGNORED**.

### 4. Files touched

- `docs/todo/10_phase.md` — this Outcome section (the only edit of the phase).
- **No scrub replacements were required anywhere** — every prior-phase document was already
  written redacted (`<BUCKET>`, `<EDGE_HOST>` placeholders confirmed in place), and the IaC
  hardcodes no identity (zone, VPC, subnets, managed policies, alias zone all resolved at
  runtime).

### 5. Post-scrub verification

- `bun test` → **51 pass / 0 fail** (236 expects; preload rebuilt `dist/`, 11 files; local
  Valkey up).
- `pulumi preview` (from `infra/`, passphrase via env) → **34 unchanged, 2 to update, zero
  meaningful diffs**: the two updates are the known-benign docker-build `contextHash` artifact
  and its dependent Lambda `imageUri`/`lastModified` placeholder — every image layer reported
  CACHED and Phase 9 already verified the rebuilt digest is byte-identical to the deployed
  function's. No creates, no deletes, no replacement.

### 6. Attestation

Having swept every file that `git add -A` would stage with the patterns above and inspected
every image visually: **the would-be-committed tree contains no identifying information beyond
the sanctioned set** — the domain `oliver-io.dev`, the owner's name/GitHub/LinkedIn handles
and contact email (the site's own content, per `docs/copy.md` and AD-6), AWS region names,
RFC 5737/loopback test IPs, account-agnostic AWS-managed ARNs and service principals, and the
consciously accepted non-secret passphrase/encryptionsalt pair. No account IDs, no
account-bearing ARNs, no real IPs, no hosted-zone/distribution/Function-URL/cache identifiers,
no credentials of any shape. Real identifiers live exclusively in gitignored state and env
files, and the gitignore was verified to hold.

**The repository is declared push-safe. Phase 10 is complete — the audit sequence is closed
and the behavioral contract is frozen.** Built, tested (51/51), deployed (36/36 resources),
observed working live at `https://oliver-io.dev`, locked in by adversarial audit (Phase 9),
and de-identified for publication. One scheduled item follows by design: Pass 3C (the Phase 3
charter's deferred visual enactment), which executes under this locked contract and re-runs
the identity discipline on anything it adds. The owner inspects and commits; no commits were
made by the loop, per standing order.
