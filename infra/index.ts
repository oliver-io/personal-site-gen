/**
 * Pulumi program for oliver-io.dev (Phase 5 — Infrastructure as Code).
 *
 * Topology (see docs/todo/5_phase.md):
 *   - Private S3 bucket (all public access blocked) holding the built `dist/` site,
 *     readable only by CloudFront via an Origin Access Control.
 *   - CloudFront distribution: apex alias, pre-provisioned ACM cert (us-east-1,
 *     wildcard+apex, looked up by name — never hardcoded),
 *     viewer-request CloudFront Function rewriting directory URLs to index.html,
 *     403/404 -> /404.html (status 404), and /api/hits -> Lambda Function URL
 *     origin with caching disabled.
 *   - Route53 A/AAAA alias records in the EXISTING hosted zone (looked up by name).
 *   - ECR repository + Docker image (linux/amd64, built from infra/lambda/Dockerfile)
 *     -> container-image Lambda with a public Function URL (reached only via CloudFront
 *     per AD-1).
 *   - ElastiCache Serverless (Valkey, major version 8 -> latest 8.x incl. 8.1 bloom
 *     support for BF.*) in the account's default VPC; Lambda joins the same VPC.
 *     Cache SG admits 6379 ONLY from the Lambda SG; Lambda SG egress is ONLY 6379
 *     to the cache SG (the Lambda has no other dependency, AD-5).
 *
 * Identity hygiene (Standing Order 7): nothing here hardcodes the AWS account ID,
 * hosted-zone ID, or any account-specific ARN — everything is discovered at runtime.
 */

import * as pulumi from "@pulumi/pulumi";
import * as aws from "@pulumi/aws";
import * as random from "@pulumi/random";
import * as dockerBuild from "@pulumi/docker-build";
import * as fs from "fs";
import * as path from "path";
import * as crypto from "crypto";

const DOMAIN = "oliver-io.dev";
const REDIS_PORT = 6379;

const repoRoot = path.resolve(__dirname, "..");
const distDir = path.join(repoRoot, "dist");

// ---------------------------------------------------------------------------
// Existing facts discovered at runtime (never hardcoded).
// ---------------------------------------------------------------------------

const zone = aws.route53.getZoneOutput({ name: DOMAIN, privateZone: false });

const defaultVpc = aws.ec2.getVpcOutput({ default: true });
const defaultSubnets = aws.ec2.getSubnetsOutput({
  filters: [
    { name: "vpc-id", values: [defaultVpc.id] },
    { name: "default-for-az", values: ["true"] },
  ],
});

// ACM certificates used by CloudFront MUST live in us-east-1, regardless of
// where everything else deploys.
const usEast1 = new aws.Provider("us-east-1", { region: "us-east-1" });

// ---------------------------------------------------------------------------
// TLS certificate (us-east-1). The wildcard+apex ACM cert for the domain is
// pre-provisioned and DNS-validated out of band; look it up by name at runtime
// so the account-bearing cert ARN is never hardcoded (Standing Order 7). Its
// primary name is the wildcard `*.<domain>`; the apex `<domain>` rides along as
// a SAN — exactly what CloudFront's apex alias needs.
// ---------------------------------------------------------------------------

const cert = aws.acm.getCertificateOutput(
  { domain: `*.${DOMAIN}`, statuses: ["ISSUED"], mostRecent: true },
  { provider: usEast1 },
);

// ---------------------------------------------------------------------------
// Private S3 bucket + the 11 dist/ objects (correct Content-Type per file).
// ---------------------------------------------------------------------------

const bucket = new aws.s3.Bucket("site-bucket", { forceDestroy: true });

const publicAccessBlock = new aws.s3.BucketPublicAccessBlock("site-bucket-pab", {
  bucket: bucket.id,
  blockPublicAcls: true,
  blockPublicPolicy: true,
  ignorePublicAcls: true,
  restrictPublicBuckets: true,
});

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

if (!fs.existsSync(distDir)) {
  throw new Error(
    `dist/ not found at ${distDir} — run \`bun run build\` at the repo root first.`,
  );
}

const distFiles = walk(distDir);
const siteObjects = distFiles.map((file) => {
  const key = path.relative(distDir, file).split(path.sep).join("/");
  const ext = path.extname(file).toLowerCase();
  const contentType = CONTENT_TYPES[ext];
  if (!contentType) {
    throw new Error(
      `Unexpected file type in dist/: ${key} — add its Content-Type to CONTENT_TYPES.`,
    );
  }
  return new aws.s3.BucketObjectv2(`site-${key.replace(/[^a-zA-Z0-9._-]/g, "-")}`, {
    bucket: bucket.id,
    key,
    source: new pulumi.asset.FileAsset(file),
    contentType,
    // md5 etag so content changes are detected and re-synced on `pulumi up`.
    etag: crypto.createHash("md5").update(fs.readFileSync(file)).digest("hex"),
  });
});

// ---------------------------------------------------------------------------
// ElastiCache Serverless (Valkey) + VPC plumbing in the default VPC.
// ---------------------------------------------------------------------------

const lambdaSg = new aws.ec2.SecurityGroup("counter-lambda-sg", {
  vpcId: defaultVpc.id,
  description: "Hit-counter Lambda: egress to the cache only",
});

const cacheSg = new aws.ec2.SecurityGroup("counter-cache-sg", {
  vpcId: defaultVpc.id,
  description: "ElastiCache Serverless: ingress 6379 from the Lambda SG only",
});

// Fine-grained rules (separate resources) so the two SGs can reference each
// other without a dependency cycle.
new aws.vpc.SecurityGroupIngressRule("cache-from-lambda", {
  securityGroupId: cacheSg.id,
  referencedSecurityGroupId: lambdaSg.id,
  ipProtocol: "tcp",
  fromPort: REDIS_PORT,
  toPort: REDIS_PORT,
  description: "Valkey from hit-counter Lambda",
});

new aws.vpc.SecurityGroupEgressRule("lambda-to-cache", {
  securityGroupId: lambdaSg.id,
  referencedSecurityGroupId: cacheSg.id,
  ipProtocol: "tcp",
  fromPort: REDIS_PORT,
  toPort: REDIS_PORT,
  description: "Hit-counter Lambda to Valkey (no other egress)",
});

// majorEngineVersion "8" -> ElastiCache Serverless runs the latest Valkey 8.x
// minor automatically; Valkey 8.1 is where ElastiCache added native bloom
// filter (BF.*) support, which the handler depends on (BF.RESERVE/BF.ADD).
// Empirical verification happens in Phase 6/7.
const cache = new aws.elasticache.ServerlessCache("site-counter-cache", {
  name: "personal-site-counter",
  engine: "valkey",
  majorEngineVersion: "8",
  description: "Unique-visitor hit counter (bloom filter + counter keys)",
  subnetIds: defaultSubnets.ids,
  securityGroupIds: [cacheSg.id],
  // Cost guardrails: serverless bills per-GB-hour (100MB minimum) + per-ECPU.
  cacheUsageLimits: {
    dataStorage: { maximum: 1, unit: "GB" },
    ecpuPerSeconds: [{ maximum: 1000 }],
  },
});

const redisUrl = cache.endpoints.apply(
  (eps) => `rediss://${eps[0].address}:${eps[0].port}`,
);

// ---------------------------------------------------------------------------
// ECR + Docker image (linux/amd64) + container Lambda + Function URL.
// ---------------------------------------------------------------------------

const repo = new aws.ecr.Repository("counter-repo", {
  name: "personal-site-counter",
  imageTagMutability: "MUTABLE",
  forceDelete: true,
});

const ecrAuth = aws.ecr.getAuthorizationTokenOutput({ registryId: repo.registryId });

const image = new dockerBuild.Image("counter-image", {
  // Same build proven in Phase 4: repo-root context, infra/lambda/Dockerfile.
  context: { location: repoRoot },
  dockerfile: { location: path.join(repoRoot, "infra", "lambda", "Dockerfile") },
  platforms: ["linux/amd64"],
  tags: [pulumi.interpolate`${repo.repositoryUrl}:live`],
  // Lambda rejects OCI image indexes carrying buildx provenance/SBOM attestation
  // manifests ("Source image ... is not valid"). Docker media types force a plain
  // single-manifest push, which also disables attestations. The registry export
  // performs the push itself; `push: false` keeps the provider from adding a
  // second, implicit registry export ("multiple exports" rejection).
  push: false,
  exports: [{ registry: { ociMediaTypes: false } }],
  registries: [
    {
      address: repo.repositoryUrl.apply((u) => u.split("/")[0]),
      username: ecrAuth.userName,
      password: pulumi.secret(ecrAuth.password),
    },
  ],
});

// Shared origin secret (AD-1): CloudFront injects this as the `x-origin-verify`
// header on every request it forwards to the Function URL; the handler refuses
// requests that lack it. The Function URL stays publicly reachable (authType
// NONE) but only answers CloudFront. High-entropy, generated once and held in
// gitignored state — never hardcoded (Standing Order 7).
const originSecret = new random.RandomPassword("origin-verify-secret", {
  length: 48,
  special: false,
});

const lambdaRole = new aws.iam.Role("counter-role", {
  assumeRolePolicy: JSON.stringify({
    Version: "2012-10-17",
    Statement: [
      {
        Effect: "Allow",
        Principal: { Service: "lambda.amazonaws.com" },
        Action: "sts:AssumeRole",
      },
    ],
  }),
});

// Logs + the ENI permissions a VPC-attached Lambda needs. AWS-managed policy
// ARN (account-agnostic).
const vpcAccess = new aws.iam.RolePolicyAttachment("counter-role-vpc-access", {
  role: lambdaRole.name,
  policyArn: "arn:aws:iam::aws:policy/service-role/AWSLambdaVPCAccessExecutionRole",
});

// Handler internal ceilings: 2s connect + 3.5s op -> worst observed ~3.5s
// (Phase 4 degrade test). 10s timeout / 256MB gives comfortable headroom for
// a cold bun start without inviting runaway cost.
const counterFn = new aws.lambda.Function(
  "site-counter",
  {
    packageType: "Image",
    // Digest-pinned reference. NOT image.ref: that yields the combined
    // "repo:tag@sha256:..." form, which Lambda's ImageUri rejects ("Source
    // image is not valid") — it accepts "repo:tag" or "repo@digest" only.
    imageUri: pulumi.interpolate`${repo.repositoryUrl}@${image.digest}`,
    architectures: ["x86_64"], // matches --platform linux/amd64
    role: lambdaRole.arn,
    timeout: 10,
    memorySize: 256,
    environment: {
      variables: { REDIS_URL: redisUrl, ORIGIN_VERIFY_SECRET: originSecret.result },
    },
    vpcConfig: {
      subnetIds: defaultSubnets.ids,
      securityGroupIds: [lambdaSg.id],
    },
  },
  { dependsOn: [vpcAccess] },
);

// AuthType NONE per AD-1: the URL is the CloudFront origin; the public
// /api/hits path is fronted by the distribution. A resource policy is still
// required for unauthenticated Function URL invocation.
const fnUrl = new aws.lambda.FunctionUrl("counter-url", {
  functionName: counterFn.name,
  authorizationType: "NONE",
});

new aws.lambda.Permission("counter-url-public-invoke", {
  statementId: "AllowPublicFunctionUrlInvoke",
  action: "lambda:InvokeFunctionUrl",
  function: counterFn.name,
  principal: "*",
  functionUrlAuthType: "NONE",
});

// ---------------------------------------------------------------------------
// CloudFront: OAC, viewer-request rewrite function, distribution.
// ---------------------------------------------------------------------------

const oac = new aws.cloudfront.OriginAccessControl("site-oac", {
  name: "personal-site-oac",
  description: "OAC for the private oliver-io.dev site bucket",
  originAccessControlOriginType: "s3",
  signingBehavior: "always",
  signingProtocol: "sigv4",
});

// The S3 REST origin does not resolve directory URLs to index.html, and the
// site links use trailing-slash directory URLs (/about/, /blog/<slug>/).
// Associated ONLY with the default (S3) behavior — /api/hits never sees it.
const dirIndexRewrite = new aws.cloudfront.Function("dir-index-rewrite", {
  runtime: "cloudfront-js-2.0",
  publish: true,
  comment: "Rewrite directory URLs to their index.html object",
  code: `function handler(event) {
  var request = event.request;
  var uri = request.uri;
  if (uri.endsWith('/')) {
    request.uri = uri + 'index.html';
  } else if (!uri.split('/').pop().includes('.')) {
    request.uri = uri + '/index.html';
  }
  return request;
}`,
});

// AWS-managed cache/origin-request policies, looked up by name (no hardcoded IDs).
const cachingOptimized = aws.cloudfront.getCachePolicyOutput({
  name: "Managed-CachingOptimized",
});
const cachingDisabled = aws.cloudfront.getCachePolicyOutput({
  name: "Managed-CachingDisabled",
});
// Forwards all viewer headers (incl. X-Forwarded-For, to which CloudFront
// appends the viewer IP toward custom origins — the handler prefers the first
// XFF entry), query strings, and cookies, but NOT Host (a Function URL origin
// must receive its own host).
const allViewerExceptHost = aws.cloudfront.getOriginRequestPolicyOutput({
  name: "Managed-AllViewerExceptHostHeader",
});

const S3_ORIGIN_ID = "s3-site";
const LAMBDA_ORIGIN_ID = "lambda-counter";

const cdn = new aws.cloudfront.Distribution(
  "site-cdn",
  {
    enabled: true,
    isIpv6Enabled: true,
    comment: DOMAIN,
    aliases: [DOMAIN],
    defaultRootObject: "index.html",
    priceClass: "PriceClass_100",
    httpVersion: "http2and3",
    origins: [
      {
        originId: S3_ORIGIN_ID,
        domainName: bucket.bucketRegionalDomainName,
        originAccessControlId: oac.id,
      },
      {
        originId: LAMBDA_ORIGIN_ID,
        domainName: fnUrl.functionUrl.apply((u) => new URL(u).hostname),
        // Shared secret proving the request came through this distribution
        // (AD-1). The handler refuses any request lacking it, so the public
        // Function URL only answers CloudFront, never a direct caller.
        customHeaders: [{ name: "x-origin-verify", value: originSecret.result }],
        customOriginConfig: {
          httpPort: 80,
          httpsPort: 443,
          originProtocolPolicy: "https-only",
          originSslProtocols: ["TLSv1.2"],
        },
      },
    ],
    defaultCacheBehavior: {
      targetOriginId: S3_ORIGIN_ID,
      viewerProtocolPolicy: "redirect-to-https",
      allowedMethods: ["GET", "HEAD"],
      cachedMethods: ["GET", "HEAD"],
      compress: true,
      cachePolicyId: cachingOptimized.apply((p) => p.id!),
      functionAssociations: [
        { eventType: "viewer-request", functionArn: dirIndexRewrite.arn },
      ],
    },
    orderedCacheBehaviors: [
      {
        pathPattern: "/api/hits",
        targetOriginId: LAMBDA_ORIGIN_ID,
        viewerProtocolPolicy: "https-only",
        allowedMethods: ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"],
        cachedMethods: ["GET", "HEAD"],
        compress: false,
        cachePolicyId: cachingDisabled.apply((p) => p.id!), // never cache counter responses
        originRequestPolicyId: allViewerExceptHost.apply((p) => p.id!),
      },
    ],
    customErrorResponses: [
      { errorCode: 403, responseCode: 404, responsePagePath: "/404.html", errorCachingMinTtl: 60 },
      { errorCode: 404, responseCode: 404, responsePagePath: "/404.html", errorCachingMinTtl: 60 },
    ],
    restrictions: { geoRestriction: { restrictionType: "none" } },
    viewerCertificate: {
      acmCertificateArn: cert.arn,
      sslSupportMethod: "sni-only",
      minimumProtocolVersion: "TLSv1.2_2021",
    },
  },
  { dependsOn: siteObjects },
);

// Bucket policy: CloudFront service principal may GetObject, but only when the
// request originates from THIS distribution (no other principal, no public read).
new aws.s3.BucketPolicy(
  "site-bucket-policy",
  {
    bucket: bucket.id,
    policy: pulumi.jsonStringify({
      Version: "2012-10-17",
      Statement: [
        {
          Sid: "AllowCloudFrontServicePrincipalReadOnly",
          Effect: "Allow",
          Principal: { Service: "cloudfront.amazonaws.com" },
          Action: "s3:GetObject",
          Resource: pulumi.interpolate`${bucket.arn}/*`,
          Condition: { StringEquals: { "AWS:SourceArn": cdn.arn } },
        },
      ],
    }),
  },
  { dependsOn: [publicAccessBlock] },
);

// ---------------------------------------------------------------------------
// Route53: apex A/AAAA aliases -> the distribution, in the existing zone.
// ---------------------------------------------------------------------------

for (const type of ["A", "AAAA"] as const) {
  new aws.route53.Record(`apex-${type.toLowerCase()}`, {
    zoneId: zone.zoneId,
    name: DOMAIN,
    type,
    aliases: [
      {
        name: cdn.domainName,
        zoneId: cdn.hostedZoneId, // CloudFront's alias zone, from the resource
        evaluateTargetHealth: false,
      },
    ],
  });
}

// ---------------------------------------------------------------------------
// Stack outputs for Phase 6 verification.
// ---------------------------------------------------------------------------

export const siteUrl = `https://${DOMAIN}/`;
export const bucketName = bucket.bucket;
export const distributionId = cdn.id;
export const distributionDomain = cdn.domainName;
export const certificateArn = cert.arn;
export const ecrRepositoryUrl = repo.repositoryUrl;
export const imageRef = image.ref;
export const lambdaName = counterFn.name;
export const lambdaFunctionUrl = fnUrl.functionUrl;
export const cacheEndpoint = redisUrl;
export const syncedObjectCount = siteObjects.length;
