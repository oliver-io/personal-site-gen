# Phase 6 — Deployment & AWS-Side Verification

## Purpose

Execute the Phase 5 deployment, watch it for failures, and then independently audit the resulting
AWS state with the AWS CLI until reality demonstrably matches the intended topology.

## Scope of Work

1. **Deploy.** Run the deployment sequence from Phase 5's handoff (image push, `pulumi up`,
   content sync — in whatever order Phase 5 prescribed). Watch output continuously; on failure,
   diagnose the root cause, fix in the IaC (not by console clicking), and re-run. Long
   convergence (certificate validation, CloudFront propagation, cache creation) is expected —
   distinguish "slow" from "stuck."
2. **Audit with the CLI — trust nothing.** After convergence, inspect actual AWS state and check
   each claim independently:
   - The bucket blocks all public access; an unauthenticated object/listing request is refused.
   - The distribution is deployed, serves the domain with valid TLS, and its origins/behaviors
     match the design (S3 via OAC, API path → Lambda origin).
   - DNS for the apex resolves to the distribution.
   - The Lambda is active, built from the pushed image, sitting in the VPC with the intended
     security groups, and its logs show clean invocations.
   - The cache exists and is reachable *only* from the Lambda's security group.
3. **First-touch functional probes.** One direct invocation of the counter path through
   CloudFront: confirm a count comes back and the Lambda logged the request. (Full user-journey
   testing is Phase 7 — here we only prove the wiring is live.)
4. **Record.** In `## Outcome`: what deployed, anything that failed and how it was fixed, and the
   audit checklist with observed evidence. Keep raw identifiers (account ID, IPs) out of the
   document — describe findings without quoting identifying values (Phase 10 will audit this).

## Acceptance Criteria

- `pulumi up` converged with zero unresolved errors.
- Every audit bullet above observed true via AWS CLI evidence, not assumed from IaC success.
- The counter endpoint answers through CloudFront.

## Guardrails

- All changes flow through IaC; the console/CLI is for *reading* state, not mutating it.
- If a resource is wrong, fix the program and re-deploy — no manual drift.
- Mind Standing Order 7 while writing outcomes: no identifying values in repo documents.

## Handoff

Phase 7 does the real user-level test against the live domain. Note any propagation delays still
in flight (DNS TTLs, distribution status) that could confound immediate testing.

## Outcome

*Completed 2026-06-12. `pulumi up` converged on attempt 5 — **36/36 resources, zero unresolved
errors**. Independent AWS-side audit performed with read-only CLI; every checklist item observed
true. First-touch counter probe through CloudFront succeeded. No mutations outside `pulumi up`;
no git commits. All identifiers below redacted per Standing Order 7.*

### Deploy story (attempts, root cause, fix)

- **Attempts 1–4 failed** at Lambda creation with "Source image … is not valid." The initial
  theory (buildx OCI/provenance manifest index) was disproven by inspecting the pushed ECR
  manifest directly: clean Docker v2 schema 2, gzip layers, single `linux/amd64` platform, and an
  identical digest across pushes. **Actual root cause:** the docker-build provider's `image.ref`
  yields the combined `repo:tag@sha256:…` URI form, which Lambda's `ImageUri` rejects — Lambda
  accepts only `repo:tag` *or* `repo@digest`, never both. **Fix (in IaC):** construct
  `imageUri = <repositoryUrl>@<digest>` (digest-pinned, tag dropped). An interim
  `ociMediaTypes: false` + `push` export change made while testing the disproven theory was kept
  (harmless; same digest).
- **Attempt 5 succeeded.** 29/36 resources had already created cleanly on attempt 1 (cert
  validated, cache available, image pushed), so the final pass created the Lambda chain and
  distribution and converged. `syncedObjectCount` output = 11, matching the Phase 4 `dist/`
  inventory.

### Audit checklist — observed CLI evidence (not IaC inference)

1. **Bucket private — PASS.** `get-public-access-block`: all four flags `true`
   (BlockPublicAcls / IgnorePublicAcls / BlockPublicPolicy / RestrictPublicBuckets).
   Unauthenticated `curl` (no signing) against the bucket's S3 URL: object GET
   (`/index.html`) → **403 AccessDenied**, bucket listing → **403 AccessDenied**.
2. **Distribution — PASS.** `get-distribution` on `<DISTRIBUTION_ID>`: `Status: Deployed`,
   `Enabled: true`; aliases = `[oliver-io.dev]`; viewer certificate = the us-east-1 ACM cert
   (`sni-only`, `TLSv1.2_2021`). Exactly **two origins**: the S3 REST endpoint with an
   `OriginAccessControlId` set (S3OriginConfig has empty legacy OAI — pure OAC), and the Lambda
   Function URL as a custom origin (`https-only`, TLSv1.2). Default behavior targets the S3
   origin with **one viewer-request function association** (the dir-index rewrite),
   Managed-CachingOptimized, compress, redirect-to-https, GET/HEAD only. Ordered behavior
   `/api/hits` → Lambda origin: **all 7 methods (POST included)**, cache policy =
   **Managed-CachingDisabled** (`4135ea2d-…`), origin-request policy =
   Managed-AllViewerExceptHostHeader (`b689b0a8-…`), no function association. Custom error
   responses: **403→/404.html (404)** and **404→/404.html (404)**, 60 s error caching.
3. **DNS — PASS.** `Resolve-DnsName oliver-io.dev`: **A** → 4 CloudFront edge addresses,
   **AAAA** → 8 CloudFront edge addresses (IPv6 enabled end-to-end). Route53
   `list-resource-record-sets` in the hosted zone: apex **A** and **AAAA alias** records both
   target `<DISTRIBUTION_DOMAIN>` via the well-known CloudFront alias hosted-zone constant.
   Propagated to the local resolver — apex probes below ran against `oliver-io.dev` directly,
   no Host-header workaround needed.
4. **Lambda — PASS.** `get-function` on `<LAMBDA_NAME>`: `State: Active`,
   `LastUpdateStatus: Successful`, `PackageType: Image`. Deployed `ImageUri` is the
   **`repo@digest`** form and its digest **exactly matches** the digest part of the
   `imageRef` stack output (`sha256:b70f9d37…`). `VpcConfig`: 3 subnets + exactly one security
   group (`<LAMBDA_SG>`). Env: `REDIS_URL = rediss://<CACHE_ENDPOINT>:6379` — byte-identical to
   the `cacheEndpoint` stack output. Timeout 10 s / 256 MB as planned.
5. **Cache — PASS.** `describe-serverless-caches`: `personal-site-counter`,
   `Status: available`, `Engine: valkey`, **`FullEngineVersion: 8.1`** (native bloom threshold
   met). `describe-security-group-rules` across both SGs returned **exactly two rules total**:
   cache SG (`<CACHE_SG>`) ingress tcp/6379 referencing `<LAMBDA_SG>` (no CIDR rules), and
   lambda SG egress tcp/6379 referencing `<CACHE_SG>` — no other ingress/egress anywhere
   (AD-5 observed literally).
6. **CloudWatch — PASS (one watch item).** After the probes, `aws logs tail` on the Lambda log
   group shows **3 invocations, all clean** (START/END/REPORT, no error output, max memory
   23 MB, warm durations 104–926 ms). Watch item: the very first cold start logged
   `INIT_REPORT … Init Duration: 10008 ms, Status: timeout` — the init phase hit the 10 s
   init ceiling once (first-ever image cold start), the platform re-initialized during the
   invoke, and the request still completed (observed end-to-end 11.85 s on that first call).
   No errors since; subsequent cold/warm behavior should be observed in Phase 7.
7. **Functional probe through CloudFront — PASS.** `POST https://oliver-io.dev/api/hits`
   with `{"fingerprint":"phase6-audit-probe"}` → **200 `{"count":1}`** (0.75 s); immediate
   repeat with the same fingerprint → **200 `{"count":1}`** — same N, so the bloom-filter
   uniqueness path (first real `BF.RESERVE`/`BF.ADD` against ElastiCache) works over `rediss://`
   from the VPC Lambda. `GET https://oliver-io.dev/` → **200 text/html; charset=utf-8**,
   correct site markup. (A malformed-body probe earlier also drew the handler's designed
   **400 "request body must be JSON"** — sad path live too.)
8. **Negative — PASS.** `GET https://oliver-io.dev/nope` → **status 404**,
   `text/html; charset=utf-8`, our styled page (title "404 — Oliver") — not an XML AWS error
   and not an S3 redirect.

### Propagation caveats for Phase 7

- None blocking: DNS already resolves locally for A+AAAA and the distribution is `Deployed`.
  Other resolvers may lag a few minutes at most (alias records, short effective TTLs).
- The 404 path is now edge-cached for 60 s (`ErrorCachingMinTTL`) — repeated negative tests
  within a minute hit cache, which is by design.
- The live counter now has `phase6-audit-probe` registered (count = 1). Phase 7 should use its
  own fingerprints and expect counts to increment from this baseline rather than from zero.
- Cold-start watch item from checklist 6: first-touch cold init once hit the 10 s init ceiling.
  If Phase 7 observes a slow first request after idle, this is the known shape; warm requests
  are fast (~0.1–0.75 s through the edge).
