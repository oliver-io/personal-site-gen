# Phase 5 — Infrastructure as Code (Pulumi)

## Purpose

Express the entire production topology as Pulumi code, validated by preview, ready for a clean
deployment in Phase 6. Double-check every architectural rationale as it is encoded.

## Context & Givens

- Domain `oliver-io.dev` is already purchased and configured in Route53 — it is *not* created
  by Pulumi. Use the AWS CLI to discover the existing hosted zone and any relevant records, and
  reference them in the IaC.
- Where code must target something lower-compat than Bun's native runtime, Bun itself does the
  building.
- Pulumi state must live outside the repo or be gitignored; nothing in the repo may embed the
  AWS account ID, IPs, or other identifying values (Standing Order 7) — derive them at runtime
  from the AWS provider/CLI.

## Topology to Encode

1. **S3 (private, immutable to the public).** A bucket holding the `dist/` site exactly as it is
   laid out locally. All public access blocked; not listable; not directly readable; only
   CloudFront's identity may read. Redeployment is "alter the bucket contents," so content sync
   should be part of the IaC story or a documented adjacent step.
2. **CloudFront.** The distribution serving `oliver-io.dev`: TLS certificate (note ACM's
   region requirement for CloudFront), apex resolving to the index document, sensible default
   root object and error behavior, caching static content at the edge, reading S3 via an origin
   access control. Per AD-1 (`_tasks.md`), a dedicated API path on the same distribution routes
   to the Lambda origin (uncached, forwarding what the counter needs — notably viewer identity
   headers).
3. **Route53.** Alias records in the existing hosted zone pointing the domain at the
   distribution, plus whatever DNS validation the certificate needs.
4. **ECR + Lambda.** An ECR repository receiving the Bun-native Docker image proven in Phase 4;
   the Lambda created from that image, configured via environment for its Redis target and the
   AD-1 origin-verify secret, exposed via a Function URL that serves as the CloudFront API origin —
   reachable on the public internet but answering only requests that carry CloudFront's injected
   shared-secret header.
5. **ElastiCache Serverless (Valkey) + VPC plumbing.** The serverless cache, and everything its
   VPC placement implies: the Lambda joins the same network, security groups permit Lambda→cache
   on the Redis port and nothing else, and the Lambda requires no other egress (AD-5). This
   networking is the part most likely to be under-imagined — think it through completely.

## Scope of Work

- Author the Pulumi program (TypeScript, run with Bun) covering the topology above, with the
  image build/push and site-content sync integrated or scripted alongside.
- Re-validate each rationale from `LOOP.md` as it is encoded: is the bucket truly unreadable
  anonymously? Does every page load path go through CloudFront? Does the counter degrade, not
  break, if the cache is unreachable?
- Use the AWS CLI (read-only) to confirm the hosted zone facts the program depends on.
- Run `pulumi preview` until it is clean and the planned resource set matches the topology above —
  review the plan resource-by-resource against this document.

## Acceptance Criteria

- `pulumi preview` succeeds and the reviewed plan covers: private bucket, OAC-read-only access,
  distribution with domain + cert + API behavior, Route53 aliases, ECR image, VPC-attached Lambda,
  serverless cache, and security groups — no more, no less than the architecture requires.
- No identifying values (account ID, etc.) appear in committed files; state location is gitignored.
- A written cost-shape note in `## Outcome` (what runs always-on vs. per-request) so the owner
  knows what this stack costs to leave up.

## Guardrails

- **Preview only — do not deploy.** `pulumi up` belongs to Phase 6.
- Read-only AWS CLI usage in this phase (discovery and validation).
- Don't gold-plate: no WAF, no multi-env scaffolding, no CI pipelines — the spec's topology only.

## Handoff

Phase 6 runs the deployment. Note: the exact deploy command sequence (including image push and
content sync ordering), expected first-deploy duration oddities (certificate validation,
distribution propagation), and the stack outputs Phase 6 should use for verification.

## Outcome

*Completed 2026-06-12. `pulumi preview` clean — **36 resources to create, 0 errors, 0 deletes**;
only warning is the benign docker-build note "Skipping preview build because some inputs are
unknown" (ECR registry credentials don't exist until the repo is created — the image builds
during `pulumi up`, before the Lambda). `bunx tsc --noEmit` clean in `infra/`; app suite still
**51/51** (nothing under `src/`/`tests/` touched). No `pulumi up` run; zero AWS writes (CLI used
read-only for discovery). No git commits.*

### Files created / changed

- `infra/Pulumi.yaml` — project `personal-site`, nodejs runtime with `packagemanager: bun`
  (deps installed by Bun; Pulumi's nodejs language host executes via the system Node v24 —
  Pulumi has no bun *executor* option, recorded as the practical reading of "run with Bun").
- `infra/index.ts` — the entire topology (single program, heavily commented).
- `infra/package.json`, `infra/tsconfig.json`, `infra/bun.lock` — deps: `@pulumi/pulumi` 3.246,
  `@pulumi/aws` 7.32, `@pulumi/docker-build` 0.0.18 (`^0.1.0` doesn't exist — 0.0.18 is `latest`).
- `infra/Pulumi.prod.yaml` — stack config: only `aws:region: us-east-2` + the (non-secret)
  encryption salt. Stack name: **prod**.
- `.gitignore` — added `.pulumi-state/` (state backend) and `infra/bin`.
- `.env.example` — documented `PULUMI_CONFIG_PASSPHRASE` + the one-time `pulumi login` command.

### Planned resource inventory (36, reviewed resource-by-resource against the charter)

| Group | Resources |
|---|---|
| Pulumi plumbing (2) | Stack; explicit `aws` provider pinned to **us-east-1** (ACM-for-CloudFront region rule; everything else deploys in `us-east-2`) |
| ACM (2) | `Certificate` for apex `oliver-io.dev`, DNS validation; `CertificateValidation` waiter |
| Route53 (3) | cert-validation CNAME, apex **A** alias, apex **AAAA** alias → distribution (`cdn.hostedZoneId`, never hardcoded). Zone looked up at runtime by name (`getZoneOutput`) |
| S3 (14) | private `Bucket` (auto-named, `forceDestroy`); `BucketPublicAccessBlock` (all four true); `BucketPolicy` granting `s3:GetObject` to the `cloudfront.amazonaws.com` service principal **only** when `AWS:SourceArn` = this distribution; **11 × `BucketObjectv2`** — the exact Phase 4 file list |
| CloudFront (3) | `OriginAccessControl` (s3, sigv4, always-sign); viewer-request `Function` (`cloudfront-js-2.0`): `…/` → `…/index.html`, extensionless → `…/index.html` — attached **only** to the default behavior; `Distribution` (details below) |
| VPC/SG (4) | `counter-lambda-sg` + `counter-cache-sg` in the default VPC; ingress rule cache←lambda tcp/6379; egress rule lambda→cache tcp/6379 (the Lambda SG has **no other egress** — AD-5 encoded literally) |
| ElastiCache (1) | `ServerlessCache` `personal-site-counter`, engine **valkey**, `majorEngineVersion: "8"`, 3 default subnets, cache SG; usage caps: 1 GB storage / 1000 ECPU/s |
| ECR + image (2) | `Repository` `personal-site-counter` (`forceDelete`); `docker-build:Image` — repo-root context, `infra/lambda/Dockerfile`, **`platforms: ["linux/amd64"]`**, pushed as `:live`, ECR creds from `getAuthorizationTokenOutput` |
| IAM (2) | Lambda role (trust `lambda.amazonaws.com`); attachment of AWS-managed `AWSLambdaVPCAccessExecutionRole` (logs + ENI perms; account-agnostic ARN) |
| Secret (1) | `random.RandomPassword` `origin-verify-secret` (48-char alnum) — the AD-1 shared secret; injected into the Lambda env AND as the CloudFront origin custom header so the two agree. High-entropy, generated once, held only in gitignored state (Standing Order 7) |
| Lambda (3) | `Function` `site-counter`: Image package from `image.ref` (digest-pinned) *[Phase 6 correction: Lambda rejects `image.ref`'s combined `repo:tag@digest` URI form; the deployed program constructs `imageUri = <repositoryUrl>@<digest>` — see `6_phase.md ## Outcome`]*, `x86_64`, **timeout 10 s / 256 MB** (handler ceilings are 2 s connect + 3.5 s op — observed worst case ~3.5 s in Phase 4, so 10 s covers a cold Bun start with margin), env `REDIS_URL = rediss://<cache-endpoint>:6379` + `ORIGIN_VERIFY_SECRET = <origin secret>`, VPC-attached (default subnets + lambda SG); `FunctionUrl` authType **NONE** (AD-1 — fronted by CloudFront, and the handler refuses any request lacking the injected `x-origin-verify` secret, so the public URL only answers this distribution); `Permission` allowing public `lambda:InvokeFunctionUrl` (required for NONE; the console adds this implicitly, IaC must not forget it) |

Distribution details: aliases `[oliver-io.dev]`, `defaultRootObject: index.html`,
`PriceClass_100`, http2and3 + IPv6; default behavior → S3 origin via OAC, GET/HEAD,
**Managed-CachingOptimized** (looked up by name, no hardcoded policy IDs), compress, rewrite
function on viewer-request; ordered behavior **`/api/hits`** → Function-URL custom origin
(https-only, TLS1.2) carrying a CloudFront-injected **`x-origin-verify`** custom header (the AD-1
shared secret, so the origin only answers this distribution), all 7 methods allowed,
**Managed-CachingDisabled** (counter responses are
never cached/buffered) + **Managed-AllViewerExceptHostHeader** (forwards viewer headers incl.
`X-Forwarded-For` — CloudFront appends the viewer IP toward custom origins and the handler
prefers the first XFF entry; Host excluded because a Function URL origin must receive its own
host); custom error responses **403→/404.html(404)** and **404→/404.html(404)**, 60 s error
caching; cert = the validated us-east-1 ACM cert, sni-only, TLSv1.2_2021.

### Decisions + rationale

- **VPC: the account's default VPC** (discovered at runtime via `getVpcOutput({default:true})`;
  confirmed present, `172.31.0.0/16`, 3 default subnets across us-east-2a/b/c). Rationale: the
  isolation boundary here is security groups, not subnets — the cache admits 6379 from the
  Lambda SG only, the Lambda has no ingress and 6379-to-cache-only egress, and Lambda ENIs never
  get public IPs even in public subnets. A dedicated VPC would add ~5 resources and zero
  security for this topology (no NAT, no internet egress needed). ElastiCache Serverless needs
  ≥2 AZs; the default VPC provides 3.
- **Content sync: in the Pulumi program** (asset-per-object `BucketObjectv2`, enumerated by
  walking `dist/` at runtime; **errors helpfully if `dist/` is missing or contains an unknown
  extension**). Explicit Content-Type map: `.html`/`.css`/`.js` with `charset=utf-8`,
  `.svg → image/svg+xml` (the Phase 4 favicon concern). md5 `etag` per object means content
  redeploys are just `bun run build && pulumi up`. Chosen over an `aws s3 sync` script so one
  command deploys everything and drift is visible in previews.
- **Image push: in the Pulumi program** (`@pulumi/docker-build`). Chosen over a script because
  the Lambda *requires* the image in ECR at creation time — integrating it makes a single
  first-run `pulumi up` ordering-correct (repo → build/push → Lambda), and `image.ref` pins the
  Lambda to the pushed digest. Builds with buildx (present, v0.34) and pinned `linux/amd64`
  matching the Lambda's `x86_64`.
- **Bloom support evidence:** the handler needs `BF.RESERVE`/`BF.ADD`. AWS added native bloom
  filters to ElastiCache **with Valkey 8.1** (also in MemoryDB); ElastiCache **Serverless**
  manages minor versions automatically — requesting `engine: valkey`,
  `majorEngineVersion: "8"` yields the latest 8.x (≥8.1), which includes bloom. Phase 6 should
  confirm empirically: `aws elasticache describe-serverless-caches` → `FullEngineVersion`, then
  the live `/api/hits` behavior in Phase 7 (locally parity was proven on `valkey-bundle:8.1`).
- **Counter responses uncached:** Managed-CachingDisabled on `/api/hits` (no TTLs, no
  buffering of the count); the rewrite function is *not* associated with that behavior.
- **State backend:** local file backend at `<repo>/.pulumi-state/` (gitignored), one-time
  `pulumi login "file://<absolute-repo-path>/.pulumi-state"` (persists in
  `~/.pulumi/credentials.json`). `PULUMI_CONFIG_PASSPHRASE` is required for every command and is a
  real secret kept only in the gitignored `.env` (never in a committed file); pulumi does **not**
  read `.env`, so load it into the shell first. The stack *config* still encrypts nothing sensitive
  (region only), but the passphrase now protects the AD-1 origin-verify secret held in state, so it
  should be a strong value rather than a throwaway.
- **Identity hygiene (SO-7):** no account ID, zone ID, endpoint, or account ARN appears in any
  committable file — zone via `getZoneOutput(name)`, VPC/subnets via runtime lookups, managed
  cache/origin-request policies via name lookups, CloudFront alias zone via `cdn.hostedZoneId`,
  account-specific values only in gitignored state. Swept all untracked-committable files for
  `\d{12}`, `arn:aws:` (non-`iam::aws`), `Z0…` zone IDs, and IPs: only RFC 5737 doc IPs in
  tests and PNG binary noise.

### Cost shape (what runs while the stack is up)

- **Always-on:** ElastiCache Serverless — the only meter that never stops: data-storage
  GB-hours with a **100 MB billing minimum** (~$6/mo at us-east-2 rates) + ECPU per request
  (counter traffic is trivial; capped at 1 GB / 1000 ECPU/s in code). Route53 hosted zone
  $0.50/mo (pre-existing). Everything else idles at $0.
- **Per-use:** CloudFront requests/egress (free tier generous), Lambda invocations + GB-seconds
  (256 MB × ~tens of ms warm), S3 storage (~KBs) + OAC GETs on cache misses, ECR storage
  (~150 MB image), ACM cert free. VPC ENIs for Lambda: free. **Leaving the stack up costs
  roughly the cache minimum + pennies.**

### Phase 6 deploy runbook

```powershell
# 0. prerequisites: Docker Desktop running; AWS creds valid
bun run build                                  # repo root — dist/ must be the 11 files
cd infra
$env:PULUMI_CONFIG_PASSPHRASE = '<value-from-your-.env>'
# only if this shell/machine was never logged in:
#   pulumi login "file://<absolute-repo-path>/.pulumi-state"
pulumi preview                                  # sanity: 36 creates
pulumi up --yes                                 # single pass does everything in order
pulumi stack output                             # verification handles (add --show-secrets if needed)
```

Expected slow steps on first `up` (total ~20–35 min): docker build+push (~1–3 min; base image
pull + 146 MB push), **ACM DNS validation** (record insert is automated; issuance typically
2–10 min), **ElastiCache Serverless creation (~5–10 min)**, Lambda VPC ENI provisioning
(~1 min), **CloudFront distribution deploy (~5–15 min; Pulumi waits)**, DNS alias propagation
(seconds–minutes after). Content-only redeploys: `bun run build` → `pulumi up` (etag diff), then
`aws cloudfront create-invalidation --distribution-id <id> --paths "/*"` — invalidation is NOT
automated in the program; the first deploy doesn't need it.

Stack outputs for Phase 6 verification: `siteUrl`, `distributionId`, `distributionDomain`,
`bucketName`, `certificateArn`, `ecrRepositoryUrl`, `imageRef`, `lambdaName`,
`lambdaFunctionUrl`, `cacheEndpoint` (the `rediss://…:6379` the Lambda received),
`syncedObjectCount` (must be 11).

### Risks / uncertainties for Phase 6 (record, don't fix here)

1. **TLS to the cache is unproven locally** — Phase 4 ran `redis://` against Docker Valkey;
   production is `rediss://` to the serverless endpoint. Bun's redis client supports `rediss:`,
   but the handler's 2 s connect ceiling now includes a TLS handshake from a cold VPC Lambda —
   watch the first invocations; the graceful-degrade path (503) catches the worst case.
2. **Bloom on serverless** is documented (Valkey 8.1) but empirically unverified until Phase 6/7
   (`FullEngineVersion` + a real `BF.RESERVE` via the live endpoint).
3. `aws.ecr.getAuthorizationTokenOutput` tokens last 12 h — irrelevant for normal runs, only for
   a `pulumi up` resumed across a very long pause.
4. Function URL + CloudFront: if `/api/hits` returns 403 from Lambda ("Forbidden"), suspect the
   `lambda:InvokeFunctionUrl` permission resource — it is in the plan, but it's the classic
   miss.
5. First preview shows `docker-build … Skipping preview build` — expected; disappears once the
   ECR repo exists.
