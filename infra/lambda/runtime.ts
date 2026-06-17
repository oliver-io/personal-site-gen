/**
 * Lambda Runtime API loop for the hit-counter (Phase 4 packaging; AD-1/AD-5).
 *
 * Bridges Lambda Function URL events to the transport-agnostic counter core
 * (src/counter/handler.ts) — the exact same handler the local dev server and
 * the integration suite exercise. Two modes, selected by environment:
 *
 *   1. **Lambda mode** (`AWS_LAMBDA_RUNTIME_API` set — real Lambda or the AWS
 *      Runtime Interface Emulator): long-polls the Runtime API `next`
 *      endpoint, translates each Function-URL event (payload v2.0) to a
 *      `CounterHttpRequest`, and posts the `CounterHttpResponse` back.
 *
 *   2. **Local-bridge mode** (no `AWS_LAMBDA_RUNTIME_API`): serves the RIE
 *      invoke surface itself — `POST /2015-03-31/functions/function/invocations`
 *      with the event JSON as body, function result JSON as response — so the
 *      container is invoked exactly the way Lambda invokes it (event-shaped),
 *      without needing RIE in the image. Smoke tests use this.
 *
 * Viewer-IP contract (2_phase.md): the counter core prefers the first entry
 * of `x-forwarded-for` (CloudFront appends the viewer IP there on the way to
 * the Function URL origin) and falls back to the transport's source IP —
 * here, `requestContext.http.sourceIp` from the Function URL event.
 *
 * Configuration (read once at cold start): `REDIS_URL` (required — the
 * ElastiCache endpoint in production, host.docker.internal locally), `PORT`
 * (local-bridge mode only, default 8080).
 */
import { createCounterHandler, type CounterHttpRequest, type CounterHttpResponse } from "../../src/counter/handler.ts";

interface FunctionUrlEvent {
  headers?: Record<string, string | undefined>;
  body?: string | null;
  isBase64Encoded?: boolean;
  requestContext?: { http?: { method?: string; sourceIp?: string } };
}

interface FunctionUrlResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
  isBase64Encoded: boolean;
}

const redisUrl = process.env.REDIS_URL;
if (!redisUrl) {
  console.error("REDIS_URL is required");
  process.exit(1);
}
// CloudFront injects ORIGIN_VERIFY_SECRET as the `x-origin-verify` header on
// every forwarded request (AD-1); the handler refuses requests that lack it, so
// the public Function URL only answers CloudFront. Absent (local bridge) = open.
const counter = createCounterHandler({
  redisUrl,
  originVerifySecret: process.env.ORIGIN_VERIFY_SECRET,
});

function toCounterRequest(event: FunctionUrlEvent): CounterHttpRequest {
  const headers: Record<string, string> = {};
  for (const [key, value] of Object.entries(event.headers ?? {})) {
    if (typeof value === "string") headers[key.toLowerCase()] = value;
  }
  let body: string | null = event.body ?? null;
  if (body !== null && event.isBase64Encoded) {
    body = Buffer.from(body, "base64").toString("utf8");
  }
  return {
    method: event.requestContext?.http?.method ?? "GET",
    headers,
    body,
    sourceIp: event.requestContext?.http?.sourceIp ?? null,
  };
}

function toFunctionUrlResponse(res: CounterHttpResponse): FunctionUrlResponse {
  return { statusCode: res.statusCode, headers: res.headers, body: res.body, isBase64Encoded: false };
}

async function invoke(event: FunctionUrlEvent): Promise<FunctionUrlResponse> {
  return toFunctionUrlResponse(await counter.handle(toCounterRequest(event)));
}

async function runLambdaLoop(runtimeApi: string): Promise<never> {
  const base = `http://${runtimeApi}/2018-06-01/runtime`;
  for (;;) {
    const next = await fetch(`${base}/invocation/next`);
    const requestId = next.headers.get("lambda-runtime-aws-request-id");
    if (!requestId) continue;
    let outcome: { path: string; payload: unknown };
    try {
      const event = (await next.json()) as FunctionUrlEvent;
      outcome = { path: `${base}/invocation/${requestId}/response`, payload: await invoke(event) };
    } catch (err) {
      outcome = {
        path: `${base}/invocation/${requestId}/error`,
        payload: {
          errorType: "Runtime.HandlerError",
          errorMessage: err instanceof Error ? err.message : String(err),
        },
      };
    }
    await fetch(outcome.path, { method: "POST", body: JSON.stringify(outcome.payload) });
  }
}

function runLocalBridge(): void {
  const server = Bun.serve({
    port: Number(process.env.PORT ?? 8080),
    async fetch(req: Request): Promise<Response> {
      const url = new URL(req.url);
      if (req.method === "POST" && url.pathname === "/2015-03-31/functions/function/invocations") {
        let event: FunctionUrlEvent;
        try {
          event = (await req.json()) as FunctionUrlEvent;
        } catch {
          return new Response(JSON.stringify({ errorType: "Runtime.InvalidEvent" }), { status: 400 });
        }
        return Response.json(await invoke(event));
      }
      return new Response("Not Found", { status: 404 });
    },
  });
  console.log(`local Lambda invoke bridge listening at ${server.url} (POST /2015-03-31/functions/function/invocations)`);
}

const runtimeApi = process.env.AWS_LAMBDA_RUNTIME_API;
if (runtimeApi) {
  await runLambdaLoop(runtimeApi);
} else {
  runLocalBridge();
}
