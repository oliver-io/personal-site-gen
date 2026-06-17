/**
 * Shared integration-test harness. Read tests/README.md (the testing charter)
 * before writing tests.
 *
 * What this gives you:
 *   - `startTestApp()` boots the REAL local application server (src/server/app.ts,
 *     the same server `bun run serve` uses — AD-4) on an ephemeral OS-assigned
 *     port and returns its base URL. Tests issue genuine HTTP requests against
 *     it with `fetch`. No mocks, no fake transports.
 *   - `connectRedis()` opens Bun's built-in Redis client against the real local
 *     Valkey container (REDIS_URL from the environment; `bun run redis:up`
 *     starts it). Use it to seed/inspect state when a behavior can only be
 *     arranged through the store.
 *
 * Lifecycle contract:
 *   - Call `startTestApp()` in `beforeAll` and `stop()` in `afterAll` (stop is
 *     idempotent and force-closes in-flight connections so suites never hang).
 *   - Each test file gets its own server instance on its own ephemeral port,
 *     so files are isolated and parallel-safe.
 *   - Close any Redis client you open (`client.close()`) in `afterAll`.
 */
import { RedisClient } from "bun";
import { startServer } from "../src/server/app.ts";

export interface TestApp {
  /** Base URL of the live server, e.g. "http://localhost:54321". */
  baseUrl: string;
  /** Resolve a path against the live server's base URL. */
  url(path: string): string;
  /** Stops the server, force-closing active connections. Idempotent. */
  stop(): Promise<void>;
}

export interface TestAppOptions {
  /**
   * Sets the CloudFront origin-verify secret (AD-1) so the booted server gates
   * `/api/hits` on the `x-origin-verify` header. Omit to leave the counter open
   * (the default for every suite that isn't specifically testing the gate).
   */
  originVerifySecret?: string;
}

export async function startTestApp(options: TestAppOptions = {}): Promise<TestApp> {
  const server = startServer({ port: 0, originVerifySecret: options.originVerifySecret }); // 0 = ephemeral port from the OS
  const baseUrl = server.url.origin;
  let stopped = false;
  return {
    baseUrl,
    url: (path: string) => new URL(path, baseUrl).toString(),
    stop: async () => {
      if (stopped) return;
      stopped = true;
      await server.stop(true);
    },
  };
}

/**
 * Connects to the real local Valkey (no in-memory fakes — see the charter).
 * Caller owns the client and must `close()` it during teardown.
 */
export function connectRedis(): RedisClient {
  const url = process.env.REDIS_URL ?? "redis://localhost:6379";
  return new RedisClient(url, { connectionTimeout: 5_000 });
}
