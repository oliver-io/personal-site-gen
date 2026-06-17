/**
 * Surface 7 — Graceful degradation (docs/todo/2_phase.md; LOOP.md: the
 * counter "fails gracefully if our service layer is down").
 *
 * No mocks: this file boots the REAL app with REDIS_URL pointed at a port
 * nothing listens on (TCP port 1 on loopback — connections are refused).
 * That is a genuinely unreachable Redis, exactly what production sees when
 * ElastiCache is down. The shared Valkey container is never touched; the
 * original REDIS_URL is restored on teardown so later test files see the
 * real store.
 *
 * Convention this fixes for Phase 3 (recorded in 2_phase.md Outcome): the
 * app must resolve REDIS_URL when the server/app is created (or per
 * request) — not once at module import — so each test app honors the
 * environment it was started under. With Redis down, the counter API must
 * answer promptly with a 5xx (the client did nothing wrong), and page
 * serving must be completely unaffected.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { startTestApp, type TestApp } from "./harness.ts";
import { COPY, HITS_PATH, fetchPage } from "./spec-helpers.ts";

/** Loopback port 1: nothing listens there; connects are refused immediately. */
const DEAD_REDIS_URL = "redis://127.0.0.1:1";

let app: TestApp;
let savedRedisUrl: string | undefined;

beforeAll(async () => {
  savedRedisUrl = process.env.REDIS_URL;
  process.env.REDIS_URL = DEAD_REDIS_URL;
  app = await startTestApp();
});

afterAll(async () => {
  await app?.stop();
  // Restore the environment for any later test file (never leave the suite
  // pointed away from the real container).
  if (savedRedisUrl === undefined) delete process.env.REDIS_URL;
  else process.env.REDIS_URL = savedRedisUrl;
});

async function postHitDegraded(): Promise<Response> {
  return fetch(app.url(HITS_PATH), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ fingerprint: `phase2-degraded-${crypto.randomUUID()}` }),
    // A graceful failure must be prompt — a hang is not graceful.
    signal: AbortSignal.timeout(8_000),
  });
}

describe("graceful degradation with Redis unreachable", () => {
  test(
    "the counter API answers promptly with a server error instead of hanging or crashing",
    async () => {
      const res = await postHitDegraded();
      expect(
        res.status,
        "with Redis genuinely unreachable the counter API must fail gracefully with a 5xx — the visitor did nothing wrong",
      ).toBeGreaterThanOrEqual(500);
      expect(
        res.status,
        "the graceful failure should be an HTTP error response, not a malformed status",
      ).toBeLessThan(600);
      const body = await res.text();
      expect(
        body,
        "even the failure response must not leak internals (connection strings, stack traces, file paths)",
      ).not.toMatch(/127\.0\.0\.1:1|\n\s+at |C:\\/);
    },
    15_000,
  );

  test(
    "the outage is survivable repeatedly — every call stays graceful, none kills the server",
    async () => {
      for (let i = 0; i < 3; i++) {
        const res = await postHitDegraded();
        expect(
          res.status,
          `degraded call #${i + 1} must still be answered with a graceful 5xx (no crash, no hang)`,
        ).toBeGreaterThanOrEqual(500);
        await res.arrayBuffer();
      }
      // And the server is still alive to serve anything at all afterwards:
      const probe = await fetch(app.url("/"), { signal: AbortSignal.timeout(8_000) });
      expect(
        probe.status,
        "after repeated counter failures the server itself must still be responding",
      ).toBeLessThan(500);
      await probe.arrayBuffer();
    },
    30_000,
  );

  test(
    "page serving is completely unaffected by the counter outage",
    async () => {
      const landing = await fetchPage(app, "/");
      expect(
        landing,
        "the landing page must serve normally while Redis is down — static pages do not depend on the counter",
      ).not.toBeNull();
      expect(
        landing!.page.text,
        "the landing page served during the outage must be the real page (site copy present), not an error page",
      ).toContain(COPY.landingSubtitlePhrase);
    },
    15_000,
  );

  test(
    "navigation links emitted during the outage still resolve",
    async () => {
      const landing = await fetchPage(app, "/");
      expect(
        landing,
        "the landing page must serve while Redis is down before navigation can be checked",
      ).not.toBeNull();
      // Follow the first few internal links the page actually emits — the
      // static site must behave identically to the healthy case.
      const internal = landing!.page.anchors
        .map((a) => a.href)
        .filter((href) => href.startsWith("/") || href.startsWith("./") || href.startsWith("../"));
      expect(
        internal.length,
        "the landing page should emit internal navigation links even during a counter outage",
      ).toBeGreaterThan(0);
      for (const href of internal.slice(0, 5)) {
        const res = await fetch(new URL(href, landing!.url).toString(), {
          signal: AbortSignal.timeout(8_000),
        });
        await res.arrayBuffer();
        expect(
          res.status,
          `internal link "${href}" must keep resolving while Redis is down`,
        ).toBeLessThan(400);
      }
    },
    20_000,
  );
});
