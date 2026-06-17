/**
 * Surface 3 — Landing-page composition (docs/todo/2_phase.md).
 *
 * Per LOOP.md: the landing page introduces the site (copy from docs/copy.md),
 * embeds an abridged version of the MOST RECENT blog post, and that abridged
 * block links to the full post. It also hosts the hit counter, hydrated by
 * calling the counter API on page load.
 *
 * Behavioral posture: we assert the abridged post's identity (title text) and
 * that its link, followed over real HTTP, lands on the full post. We never
 * assert markup shape, CSS, or where on the page the block sits.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { startTestApp, type TestApp } from "./harness.ts";
import {
  COPY,
  HITS_PATH,
  LATEST_POST,
  type FetchedPage,
  fetchPage,
  findAnchorByText,
  followAnchor,
  requireFound,
  resolveInternal,
} from "./spec-helpers.ts";

let app: TestApp;
let landing: FetchedPage | null = null;

beforeAll(async () => {
  app = await startTestApp();
  landing = await fetchPage(app, "/");
});

afterAll(async () => {
  await app?.stop();
});

describe("landing-page composition", () => {
  test("the landing page presents the site's own copy (docs/copy.md subtitle)", async () => {
    const page = requireFound(landing, "the landing page");
    expect(
      page.page.text,
      `the landing page must carry the site subtitle from docs/copy.md (looked for "${COPY.landingSubtitlePhrase}")`,
    ).toContain(COPY.landingSubtitlePhrase);
  });

  test("the landing page embeds an abridged block of the most recent post", async () => {
    const page = requireFound(landing, "the landing page");
    expect(
      page.page.text,
      `the landing page must embed the most recent post — its title "${LATEST_POST.title}" should appear on the page`,
    ).toContain(LATEST_POST.title);
  });

  test("the abridged block links to the full post, and following it serves that post", async () => {
    const page = requireFound(landing, "the landing page");
    // Find every internal anchor associated with the latest post, either by
    // carrying its title in the link text or by being any internal link; the
    // requirement is satisfied if at least one of them serves the full post.
    const candidates = page.page.anchors.filter(
      (a) => resolveInternal(a.href, page.url) !== null,
    );
    expect(
      candidates.length,
      "the landing page must emit at least one internal link (the abridged post block is clickable)",
    ).toBeGreaterThan(0);

    let fullPost: FetchedPage | null = null;
    for (const anchor of candidates) {
      const target = await followAnchor(app, page, anchor);
      if (
        target &&
        target.path !== page.path &&
        target.page.text.includes(LATEST_POST.title) &&
        target.page.text.includes(LATEST_POST.bodyPhrase)
      ) {
        fullPost = target;
        break;
      }
    }
    expect(
      fullPost,
      `no link on the landing page leads to the full "${LATEST_POST.title}" post page — the abridged block must be clickable through to the full post`,
    ).not.toBeNull();
  });

  test("the abridged post link is a published HTML route, not a markdown reference", async () => {
    const page = requireFound(landing, "the landing page");
    const titled = findAnchorByText(page, LATEST_POST.title);
    // The link may carry the title or be a generic "read more" — when we can
    // identify it by title, hold it to the no-raw-markdown rule directly.
    if (titled) {
      const target = resolveInternal(titled.href, page.url);
      expect(
        target,
        "the abridged post's link must be an internal, requestable URL",
      ).not.toBeNull();
      expect(
        /\.md$/i.test(target!.pathname),
        `the abridged post's link must target a published HTML route, not a markdown file (got "${titled.href}")`,
      ).toBe(false);
    }
    // And in all cases, the landing page must emit no .md links at all:
    const mdLinks = page.page.anchors.filter((a) => {
      const t = resolveInternal(a.href, page.url);
      return t !== null && /\.md$/i.test(t.pathname);
    });
    expect(
      mdLinks.map((a) => a.href),
      "the landing page must not emit links to raw .md files",
    ).toEqual([]);
  });

  test("the landing page wires up the hit counter against the counter API", async () => {
    const page = requireFound(landing, "the landing page");
    // The counter hydrates by the page calling the counter API on load
    // (LOOP.md). Without running a browser, the observable contract is that
    // the delivered page — its inline markup or one of its served scripts —
    // references the counter API path.
    let delivered = page.html;
    for (const ref of page.page.resources) {
      const target = resolveInternal(ref, page.url);
      if (!target || !/\.m?js$/i.test(target.pathname)) continue;
      const res = await fetch(target.toString());
      if (res.ok) delivered += "\n" + (await res.text());
      else await res.arrayBuffer();
    }
    expect(
      delivered,
      `the landing page (markup or its scripts) must reference the counter API ${HITS_PATH} so the hit counter can hydrate on load`,
    ).toContain(HITS_PATH);
  });
});
