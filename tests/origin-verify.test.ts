/**
 * Origin-verify gate (AD-1: the Function URL is publicly reachable but only
 * answers CloudFront). Production injects a shared secret as the
 * `x-origin-verify` header on every request CloudFront forwards to the Lambda;
 * the handler refuses anything that does not present it, so a direct caller of
 * the Function URL is turned away before any work happens.
 *
 * These run against a server booted WITH the secret (the default suites leave
 * it unset, which is why they stay green). Real local Valkey, no mocks — the
 * gate is exercised exactly as the Lambda would apply it.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { startTestApp, type TestApp } from "./harness.ts";
import { HITS_PATH } from "./spec-helpers.ts";

const SECRET = `origin-verify-${crypto.randomUUID()}`;
let app: TestApp;

beforeAll(async () => {
  app = await startTestApp({ originVerifySecret: SECRET });
});

afterAll(async () => {
  await app?.stop();
});

function freshFingerprint(label: string): string {
  return `origin-${label}-${crypto.randomUUID()}`;
}

/** POST a page-load-shaped request, optionally presenting an origin header. */
async function post(originHeader: string | null): Promise<Response> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "x-forwarded-for": "203.0.113.10",
  };
  if (originHeader !== null) headers["x-origin-verify"] = originHeader;
  return fetch(app.url(HITS_PATH), {
    method: "POST",
    headers,
    body: JSON.stringify({ fingerprint: freshFingerprint("probe") }),
  });
}

describe("origin-verify gate", () => {
  test("a request carrying the correct origin secret is served (CloudFront's path)", async () => {
    const res = await post(SECRET);
    expect(
      res.status,
      "with the shared origin secret present, the counter must behave normally (200)",
    ).toBe(200);
    const body = (await res.json()) as { count: unknown };
    expect(typeof body.count, "a verified request still returns the count").toBe("number");
  });

  test("a request with no origin header is refused (direct Function-URL caller)", async () => {
    const res = await post(null);
    expect(
      res.status,
      "a direct caller bypassing CloudFront presents no origin secret and must be refused (403)",
    ).toBe(403);
    await res.arrayBuffer();
  });

  test("a request with a wrong origin secret is refused", async () => {
    const res = await post("not-the-secret");
    expect(
      res.status,
      "a forged origin secret cannot match the configured value and must be refused (403)",
    ).toBe(403);
    await res.arrayBuffer();
  });

  test("the gate fires before method/body validation (no internals revealed)", async () => {
    // A bare GET with no body would normally draw 405/400 — but without the
    // origin secret the caller must not even learn that much.
    const res = await fetch(app.url(HITS_PATH), { method: "GET" });
    expect(
      res.status,
      "an unverified request is rejected at the door (403), regardless of method",
    ).toBe(403);
    await res.arrayBuffer();
  });

  test("CloudFront's injected secret survives a viewer also sending the header", async () => {
    // If a viewer sends their own x-origin-verify, CloudFront's value rides
    // alongside it; the membership check must still admit the request.
    const res = await post(`attacker-junk, ${SECRET}`);
    expect(
      res.status,
      "the real secret present among comma-separated values must still verify (200)",
    ).toBe(200);
    await res.arrayBuffer();
  });

  test("a refused request never consumes a count", async () => {
    const fingerprint = freshFingerprint("no-count");
    // Establish the current count via a verified request for this identity.
    const verified = await fetch(app.url(HITS_PATH), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "203.0.113.10",
        "x-origin-verify": SECRET,
      },
      body: JSON.stringify({ fingerprint }),
    });
    const baseline = ((await verified.json()) as { count: number }).count;

    // An unverified flood must not move the counter.
    for (let i = 0; i < 3; i++) {
      const rejected = await post(null);
      expect(rejected.status, "each unverified request is a 403").toBe(403);
      await rejected.arrayBuffer();
    }

    // The same verified identity reloads — count unchanged by the rejected ones.
    const after = await fetch(app.url(HITS_PATH), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "203.0.113.10",
        "x-origin-verify": SECRET,
      },
      body: JSON.stringify({ fingerprint }),
    });
    const afterCount = ((await after.json()) as { count: number }).count;
    expect(
      afterCount,
      "requests refused at the origin gate must never have touched the store",
    ).toBe(baseline);
  });
});
