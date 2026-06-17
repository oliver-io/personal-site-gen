/**
 * Hit-counter service core (Phase 3 Workstream A; AD-1, AD-2 in
 * docs/todo/_tasks.md).
 *
 * Lambda-packaging readiness (Phase 5): the handler is HTTP-shaped but
 * transport-agnostic — a plain `CounterHttpRequest` in, a plain
 * `CounterHttpResponse` out, configuration injected at creation time. The
 * local server (src/server/app.ts) adapts Bun's Request to it; Phase 5 wraps
 * the very same handler in a Lambda Runtime API loop by adapting the Function
 * URL event payload. No rework needed.
 *
 * Identity & bloom design:
 *   - identity = SHA-256(fingerprint + "\n" + viewer IP). The IP is the first
 *     entry of `x-forwarded-for` when present (CloudFront viewer-IP stand-in,
 *     AD-1), else the socket address supplied by the transport adapter.
 *   - The hashed identity goes into a Redis bloom filter. AD-2 parity: only
 *     `BF.RESERVE` + `BF.ADD` are used — both provided by the official
 *     valkey-bloom module, which ships in the local `valkey/valkey-bundle`
 *     image AND in ElastiCache for Valkey 8.1+. The filter is reserved with
 *     an explicit 0.001 error rate / 10k capacity (scaling enabled by
 *     default) so behavior does not depend on server-default tuning.
 *   - `BF.ADD` is atomic and returns 1 only for a first-seen item; only then
 *     is the counter INCRed, so an identity can never increment twice (two
 *     concurrent first visits race BF.ADD — exactly one observes 1).
 *
 * Failure posture (Phase 2 contract): client mistakes → 4xx and never touch
 * the store; Redis unreachable → prompt 503 with a generic body (no
 * connection strings, paths, or stack traces). The Redis client is created
 * lazily from config captured at handler creation (REDIS_URL is resolved by
 * the caller at app creation, never at module import) and discarded after a
 * failure so the next request retries with a fresh connection.
 */
import { RedisClient } from "bun";

export interface CounterHttpRequest {
  method: string;
  /** Header map with lower-cased keys. */
  headers: Record<string, string>;
  /** Raw request body, if any. */
  body: string | null;
  /** Socket/peer address from the transport, used when x-forwarded-for is absent. */
  sourceIp?: string | null;
}

export interface CounterHttpResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

export interface CounterConfig {
  redisUrl: string;
  /** Redis key namespace; tests that flush must own their namespace. */
  keyPrefix?: string;
  /** Hard ceiling on each Redis round-trip, so degradation is prompt. */
  operationTimeoutMs?: number;
  /**
   * Shared secret (AD-1) that CloudFront injects as the `x-origin-verify`
   * header on every request it forwards to the Function URL origin. When set,
   * the handler refuses any request that does not present it — so the
   * publicly-reachable Function URL only answers CloudFront, never a direct
   * caller. Unset (local dev server, integration suite) = no gate.
   */
  originVerifySecret?: string;
}

export interface CounterHandler {
  handle(req: CounterHttpRequest): Promise<CounterHttpResponse>;
  /** Releases the Redis connection (test teardown / process shutdown). */
  close(): void;
}

const JSON_HEADERS = { "content-type": "application/json" } as const;

/** Bloom-filter tuning (explicit so local and ElastiCache behave identically). */
const BLOOM_ERROR_RATE = "0.001";
const BLOOM_CAPACITY = "10000";

function json(statusCode: number, payload: unknown): CounterHttpResponse {
  return { statusCode, headers: { ...JSON_HEADERS }, body: JSON.stringify(payload) };
}

function clientError(statusCode: number, message: string): CounterHttpResponse {
  return json(statusCode, { error: message });
}

/** Generic outage answer — must leak nothing about the backend. */
function unavailable(): CounterHttpResponse {
  return json(503, { error: "hit counter is temporarily unavailable" });
}

/** Origin not verified — a direct caller bypassing CloudFront. Generic body. */
function forbidden(): CounterHttpResponse {
  return json(403, { error: "forbidden" });
}

function sha256Hex(input: string): string {
  return new Bun.CryptoHasher("sha256").update(input).digest("hex");
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("redis operation timed out")), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

export function createCounterHandler(config: CounterConfig): CounterHandler {
  const prefix = config.keyPrefix ?? "site:hits:v1";
  const bloomKey = `${prefix}:bloom`;
  const countKey = `${prefix}:count`;
  const opTimeout = config.operationTimeoutMs ?? 3_500;
  const originSecret = config.originVerifySecret?.trim() || null;

  /**
   * Does the request carry the CloudFront origin secret? No secret configured
   * → open (local/test). Configured → the `x-origin-verify` header must contain
   * it. We check membership across comma-separated values rather than strict
   * equality: a viewer cannot forge the secret, but if one happens to send the
   * same header name CloudFront's injected value rides alongside it, so the
   * gate stays correct whether CloudFront overwrites or appends.
   */
  function originAllowed(headers: Record<string, string>): boolean {
    if (!originSecret) return true;
    const presented = headers["x-origin-verify"];
    if (!presented) return false;
    return presented.split(",").some((v) => v.trim() === originSecret);
  }

  let client: RedisClient | null = null;
  let reserved = false;

  function getClient(): RedisClient {
    if (!client) {
      client = new RedisClient(config.redisUrl, { connectionTimeout: 2_000 });
      reserved = false;
    }
    return client;
  }

  function discardClient(): void {
    try {
      client?.close();
    } catch {
      // already dead — nothing to release
    }
    client = null;
    reserved = false;
  }

  /** BF.ADD the identity; INCR only when newly seen; return the current count. */
  async function record(identity: string): Promise<number> {
    const redis = getClient();
    if (!reserved) {
      try {
        await redis.send("BF.RESERVE", [bloomKey, BLOOM_ERROR_RATE, BLOOM_CAPACITY]);
      } catch (err) {
        // "item exists" = the filter is already reserved — the normal case
        // after the first ever request. Anything else (connection refused,
        // command missing) must propagate into the outage path.
        if (!/exist/i.test(err instanceof Error ? err.message : String(err))) throw err;
      }
      reserved = true;
    }
    const added = Number(await redis.send("BF.ADD", [bloomKey, identity]));
    if (added === 1) {
      return Number(await redis.incr(countKey));
    }
    const current = await redis.get(countKey);
    return current === null ? 0 : Number(current);
  }

  return {
    async handle(req: CounterHttpRequest): Promise<CounterHttpResponse> {
      // Origin gate first (AD-1): reject direct Function-URL callers before any
      // work or input parsing — they never learn the route even exists.
      if (!originAllowed(req.headers)) {
        return forbidden();
      }
      if (req.method.toUpperCase() !== "POST") {
        return clientError(405, "method not allowed");
      }

      let payload: unknown;
      try {
        payload = JSON.parse(req.body ?? "");
      } catch {
        return clientError(400, "request body must be JSON");
      }
      const fingerprint =
        payload !== null && typeof payload === "object"
          ? (payload as Record<string, unknown>).fingerprint
          : undefined;
      if (typeof fingerprint !== "string" || fingerprint.trim() === "") {
        return clientError(400, "a non-empty fingerprint is required");
      }

      const forwarded = req.headers["x-forwarded-for"];
      const ip = forwarded?.split(",")[0]?.trim() || req.sourceIp || "";
      const identity = sha256Hex(`${fingerprint}\n${ip}`);

      try {
        const count = await withTimeout(record(identity), opTimeout);
        return json(200, { count });
      } catch {
        // Redis unreachable/unhealthy: degrade gracefully, retry fresh next time.
        discardClient();
        return unavailable();
      }
    },
    close: discardClient,
  };
}
