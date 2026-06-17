# Bun-native Lambda container for the hit-counter (Phase 4 packaging).
#
# Build from the REPO ROOT (the context must include src/counter/):
#   docker build -f infra/lambda/Dockerfile -t personal-site-counter:phase4 .
# For ECR (Phase 5), pin the Lambda architecture explicitly:
#   docker build --platform linux/amd64 -f infra/lambda/Dockerfile -t <ecr>/personal-site-counter:<tag> .
#
# The image contains only the counter core and the Runtime API loop — no
# node_modules (the handler's sole import is the built-in `bun` module).
#
# Runtime environment:
#   REDIS_URL                (required) ElastiCache/Valkey endpoint
#   ORIGIN_VERIFY_SECRET     (optional) shared secret CloudFront injects as the
#                            x-origin-verify header (AD-1); when set the handler
#                            refuses requests that lack it. Absent = open (local).
#   AWS_LAMBDA_RUNTIME_API   set by Lambda itself (or by the RIE); when absent
#                            the loop serves the RIE invoke surface on PORT
#                            (default 8080) for local event-shaped testing.
FROM oven/bun:1.3-alpine

WORKDIR /var/task
COPY src/counter/handler.ts src/counter/handler.ts
COPY infra/lambda/runtime.ts infra/lambda/runtime.ts

# Lambda images should not run as root; oven/bun ships a `bun` user.
USER bun

ENTRYPOINT ["bun", "run", "infra/lambda/runtime.ts"]
