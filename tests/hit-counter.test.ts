/**
 * Surfaces 5 & 6 — Hit-counter retrieval, increment & uniqueness
 * (docs/todo/2_phase.md; AD-1: the counter API lives at /api/hits).
 *
 * Spec (LOOP.md): a page load fingerprints the browser and sends it to the
 * counter API; the identity is fingerprint + observed IP; a bloom filter
 * ensures each identity is counted once; the response carries the current
 * count (that's how the page hydrates its display).
 *
 * Conventions these tests fix for Phase 3 (recorded in 2_phase.md Outcome):
 *   - Request: POST /api/hits with JSON body { fingerprint: string }.
 *   - Response: 200 with JSON body { count: number } (the current count).
 *   - Viewer IP: the server must honor an `x-forwarded-for` header when
 *     present (locally this stands in for CloudFront's viewer-IP headers,
 *     AD-1) and otherwise fall back to the socket address.
 *
 * Uniqueness is measured purely through API responses across sequential
 * calls against the REAL local Valkey (bun run redis:up) — no store peeking,
 * no mocks. Fingerprints are random per run so the suite is re-runnable
 * against the shared container without flushing it.
 *
 * The first test below is Phase 1's original deliberately-failing probe,
 * kept verbatim as the seed of this living spec.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { startTestApp, type TestApp } from "./harness.ts";
import { HITS_PATH } from "./spec-helpers.ts";

let app: TestApp;

beforeAll(async () => {
  app = await startTestApp();
});

afterAll(async () => {
  await app?.stop();
});

/** A fingerprint no previous run can have used (keeps the real store clean). */
function freshFingerprint(label: string): string {
  return `phase2-${label}-${crypto.randomUUID()}`;
}

/** A fixed, documentation-range viewer IP used unless a test varies it. */
const DEFAULT_IP = "203.0.113.10";

async function postHit(
  body: string | null,
  options: { ip?: string; contentType?: string } = {},
): Promise<Response> {
  return fetch(app.url(HITS_PATH), {
    method: "POST",
    headers: {
      "content-type": options.contentType ?? "application/json",
      "x-forwarded-for": options.ip ?? DEFAULT_IP,
    },
    body,
  });
}

/** Page-load-shaped call: register a fingerprint, return the current count. */
async function hit(fingerprint: string, ip?: string): Promise<number> {
  const res = await postHit(JSON.stringify({ fingerprint }), { ip });
  expect(
    res.status,
    `the counter API must answer a page-load-shaped POST ${HITS_PATH} with 200 (fingerprint "${fingerprint.slice(0, 24)}...")`,
  ).toBe(200);
  const body = (await res.json()) as { count: unknown };
  expect(
    typeof body.count,
    "the counter API response body must carry the current count as a number",
  ).toBe("number");
  return body.count as number;
}

describe("hit-counter API", () => {
  test("POST /api/hits counts the visitor and returns the current hit count", async () => {
    const response = await fetch(app.url("/api/hits"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ fingerprint: "phase-1-harness-probe" }),
    });

    expect(
      response.status,
      "hit-counter endpoint is not implemented yet: the app has no /api/hits route (Phase 3 work)",
    ).toBe(200);

    const body = (await response.json()) as { count: number };
    expect(typeof body.count).toBe("number");
    expect(body.count).toBeGreaterThan(0);
  });
});

describe("hit-counter retrieval (surface 5)", () => {
  test("a page-load-shaped request carrying a fingerprint returns the current count as JSON", async () => {
    const res = await postHit(JSON.stringify({ fingerprint: freshFingerprint("retrieve") }));
    expect(
      res.status,
      "the counter API must accept a fingerprint-carrying page-load request with 200",
    ).toBe(200);
    expect(
      res.headers.get("content-type") ?? "",
      "the counter API must respond with JSON (the page hydrates from it)",
    ).toContain("application/json");
    const body = (await res.json()) as { count: unknown };
    expect(typeof body.count, "the response must carry a numeric `count`").toBe("number");
    expect(
      Number.isInteger(body.count as number),
      "the hit count is a whole number of visitors",
    ).toBe(true);
    expect(
      body.count as number,
      "after this very request was counted, the count must be at least 1",
    ).toBeGreaterThanOrEqual(1);
  });

  // -- sad paths ------------------------------------------------------------

  test("a request with no fingerprint is rejected as a client error", async () => {
    const res = await postHit(JSON.stringify({}));
    expect(
      res.status,
      "a page-load request without a fingerprint cannot be identified and must be rejected (4xx)",
    ).toBeGreaterThanOrEqual(400);
    expect(res.status, "a missing fingerprint is the client's fault, not a server failure").toBeLessThan(500);
  });

  test("an empty-string fingerprint is rejected as a client error", async () => {
    const res = await postHit(JSON.stringify({ fingerprint: "" }));
    expect(
      res.status,
      "an empty fingerprint cannot identify a visitor and must be rejected (4xx)",
    ).toBeGreaterThanOrEqual(400);
    expect(res.status, "an empty fingerprint is a client error, not a server failure").toBeLessThan(500);
  });

  test("a malformed (non-JSON) body is rejected without harming the service", async () => {
    const res = await postHit("this is not json {", { contentType: "application/json" });
    expect(
      res.status,
      "a malformed body must be rejected as a client error (4xx), not crash the API",
    ).toBeGreaterThanOrEqual(400);
    expect(res.status, "malformed input is a client error, not a server failure").toBeLessThan(500);

    // The API must still serve well-formed requests afterwards (no poisoning).
    const after = await postHit(JSON.stringify({ fingerprint: freshFingerprint("after-bad-body") }));
    expect(
      after.status,
      "after rejecting a malformed request the counter API must keep serving valid ones",
    ).toBe(200);
    await after.arrayBuffer();
  });

  test("an unsupported method on the counter route is rejected", async () => {
    const res = await fetch(app.url(HITS_PATH), { method: "DELETE" });
    expect(
      res.status,
      "the counter API must reject methods it does not support (4xx), and certainly never mutate on DELETE",
    ).toBeGreaterThanOrEqual(400);
    expect(res.status, "an unsupported method is a client error").toBeLessThan(500);
    await res.arrayBuffer();
  });

  // Added in Phase 3A (new surface): the contract asserts only DELETE; GET is
  // the other method a browser can trivially produce against the route.
  test("GET on the counter route is rejected as a client error", async () => {
    const res = await fetch(app.url(HITS_PATH), { method: "GET" });
    expect(
      res.status,
      "the counter API is page-load-shaped (POST); a bare GET cannot carry a fingerprint and must be rejected (4xx)",
    ).toBeGreaterThanOrEqual(400);
    expect(res.status, "a bare GET is a client error, not a server failure").toBeLessThan(500);
    await res.arrayBuffer();
  });
});

describe("hit-counter increment & uniqueness (surface 6)", () => {
  test("a brand-new identity raises the count by exactly one", async () => {
    const before = await hit(freshFingerprint("baseline"));
    const after = await hit(freshFingerprint("newcomer"));
    expect(
      after,
      "a never-before-seen fingerprint+IP identity must raise the count by exactly 1",
    ).toBe(before + 1);
  });

  test("a repeated identity is only ever counted once (bloom-filter behavior)", async () => {
    const fingerprint = freshFingerprint("repeat");
    const first = await hit(fingerprint);
    const second = await hit(fingerprint);
    const third = await hit(fingerprint);
    expect(
      second,
      "the same fingerprint+IP loading the page again must NOT raise the count a second time",
    ).toBe(first);
    expect(
      third,
      "no matter how many repeat loads, a single identity counts once",
    ).toBe(first);
  });

  test("repeat visits still receive the current count (the page can always hydrate)", async () => {
    const fingerprint = freshFingerprint("hydrate");
    const first = await hit(fingerprint);
    // Someone else visits in between:
    const other = await hit(freshFingerprint("intervening"));
    expect(other, "the intervening new visitor must be counted").toBe(first + 1);
    // The original visitor reloads — not re-counted, but still sees the latest count:
    const reload = await hit(fingerprint);
    expect(
      reload,
      "a repeat visitor must still be told the CURRENT count (raised meanwhile by others), just not increment it",
    ).toBe(other);
  });

  test("the same fingerprint from a different IP is a distinct unique visitor", async () => {
    const fingerprint = freshFingerprint("shared-device");
    const first = await hit(fingerprint, "203.0.113.77");
    const second = await hit(fingerprint, "198.51.100.42");
    expect(
      second,
      "identity is fingerprint COMBINED with observed IP (LOOP.md): same fingerprint from a new IP must count as a new unique visitor",
    ).toBe(first + 1);
  });

  test("different fingerprints from the same IP are distinct unique visitors", async () => {
    const ip = "192.0.2.99";
    const first = await hit(freshFingerprint("housemate-a"), ip);
    const second = await hit(freshFingerprint("housemate-b"), ip);
    expect(
      second,
      "two different browsers behind one IP are two unique visitors and must both count",
    ).toBe(first + 1);
  });

  // Added in Phase 3A (new surface): when no x-forwarded-for header is
  // present the server must fall back to the socket address (AD-1 stand-in
  // behavior). Observable contract: such requests are still served, and a
  // repeated fingerprint over the same socket origin is still counted once.
  test("without x-forwarded-for the socket address completes the identity", async () => {
    const fingerprint = freshFingerprint("socket-fallback");
    const call = () =>
      fetch(app.url(HITS_PATH), {
        method: "POST",
        headers: { "content-type": "application/json" }, // deliberately no XFF
        body: JSON.stringify({ fingerprint }),
      });
    const first = await call();
    expect(
      first.status,
      "a request without x-forwarded-for must still be identifiable via the socket address (200)",
    ).toBe(200);
    const firstCount = ((await first.json()) as { count: number }).count;
    const second = await call();
    expect(second.status, "the repeat call must also be served").toBe(200);
    const secondCount = ((await second.json()) as { count: number }).count;
    expect(
      secondCount,
      "the same fingerprint from the same socket address must not be counted twice",
    ).toBe(firstCount);
  });

  // -- sad path -------------------------------------------------------------

  test("a rejected request never consumes a count", async () => {
    const fingerprint = freshFingerprint("guard");
    const baseline = await hit(fingerprint);

    const rejected = await postHit(JSON.stringify({}));
    expect(
      rejected.status,
      "the fingerprint-less request must be rejected",
    ).toBeGreaterThanOrEqual(400);
    await rejected.arrayBuffer();

    const after = await hit(fingerprint);
    expect(
      after,
      "a rejected (unidentifiable) request must not have incremented the count",
    ).toBe(baseline);
  });
});
