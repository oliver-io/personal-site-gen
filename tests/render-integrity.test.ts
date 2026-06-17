/**
 * Surface 2 — Render integrity (docs/todo/2_phase.md).
 *
 * Served pages must be structurally sound HTML: parseable, carrying required
 * document plumbing (title, charset, viewport, social-preview metadata for
 * the landing page and posts), and free of dead local references — every
 * internal href/src a page emits must itself resolve against the server.
 *
 * Assertions are behavioral: they check that plumbing EXISTS and that links
 * RESOLVE, never the exact markup shape, ordering, or styling.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { startTestApp, type TestApp } from "./harness.ts";
import {
  PAGE_CANDIDATES,
  POSTS,
  type FetchedPage,
  fetchPage,
  findAnchorByText,
  followAnchor,
  requireFound,
  resolveInternal,
  resolvePage,
} from "./spec-helpers.ts";

let app: TestApp;

/** Site-map pages (AD-6) discovered up front; null = not served yet. */
let landing: FetchedPage | null = null;
let about: FetchedPage | null = null;
let blogIndex: FetchedPage | null = null;
let contact: FetchedPage | null = null;
const postPages = new Map<string, FetchedPage>(); // post title -> page

beforeAll(async () => {
  app = await startTestApp();
  landing = await fetchPage(app, "/");
  about = await resolvePage(app, PAGE_CANDIDATES.about);
  blogIndex = await resolvePage(app, PAGE_CANDIDATES.blog);
  contact = await resolvePage(app, PAGE_CANDIDATES.contact);
  if (blogIndex) {
    for (const post of POSTS) {
      const anchor = findAnchorByText(blogIndex, post.title);
      if (!anchor) continue;
      const page = await followAnchor(app, blogIndex, anchor);
      if (page) postPages.set(post.title, page);
    }
  }
});

afterAll(async () => {
  await app?.stop();
});

/** Every site-map page that resolved, labeled for failure messages. */
function discoveredPages(): Array<{ label: string; page: FetchedPage }> {
  const out: Array<{ label: string; page: FetchedPage }> = [];
  if (landing) out.push({ label: "landing page (/)", page: landing });
  if (about) out.push({ label: "about page", page: about });
  if (blogIndex) out.push({ label: "blog index", page: blogIndex });
  if (contact) out.push({ label: "contact page", page: contact });
  for (const [title, page] of postPages) out.push({ label: `post "${title}"`, page });
  return out;
}

/** The full site map, required to exist (feature-absent failure otherwise). */
function requiredSiteMap(): Array<{ label: string; page: FetchedPage }> {
  const pages = [
    { label: "landing page (/)", page: requireFound(landing, "the landing page") },
    { label: "about page", page: requireFound(about, "the about page") },
    { label: "blog index", page: requireFound(blogIndex, "the blog index page") },
    { label: "contact page", page: requireFound(contact, "the contact page") },
  ];
  for (const post of POSTS) {
    pages.push({
      label: `post "${post.title}"`,
      page: requireFound(postPages.get(post.title), `the post page for "${post.title}"`),
    });
  }
  return pages;
}

describe("render integrity", () => {
  test("every site-map page is well-formed HTML with a doctype and a non-empty <title>", async () => {
    for (const { label, page } of requiredSiteMap()) {
      expect(page.page.hasDoctype, `${label} must declare a doctype`).toBe(true);
      expect(
        page.page.title.length,
        `${label} must carry a non-empty <title>`,
      ).toBeGreaterThan(0);
    }
  });

  test("every site-map page declares a character set and a viewport", async () => {
    for (const { label, page } of requiredSiteMap()) {
      const hasCharset =
        page.page.metas.some((m) => m.charset !== "" || /content-type/i.test(m.httpEquiv)) ||
        /charset=/i.test(page.contentType);
      expect(
        hasCharset,
        `${label} must declare a character set (meta charset, http-equiv, or a charset in the Content-Type header)`,
      ).toBe(true);
      const viewport = page.page.metas.find((m) => m.name.toLowerCase() === "viewport") ?? null;
      expect(viewport, `${label} must declare a viewport meta tag`).not.toBeNull();
      expect(
        viewport?.content ?? "",
        `${label}'s viewport must configure layout width`,
      ).toMatch(/width/i);
    }
  });

  test("the landing page and each post carry social-preview metadata", async () => {
    const pages = [
      { label: "landing page (/)", page: requireFound(landing, "the landing page") },
      ...POSTS.map((post) => ({
        label: `post "${post.title}"`,
        page: requireFound(postPages.get(post.title), `the post page for "${post.title}"`),
      })),
    ];
    for (const { label, page } of pages) {
      const metas = page.page.metas;
      const previewTitle =
        metas.find(
          (m) =>
            (m.property.toLowerCase() === "og:title" ||
              m.name.toLowerCase() === "twitter:title") &&
            m.content.trim() !== "",
        ) ?? null;
      expect(
        previewTitle,
        `${label} must carry a social-preview title (og:title or twitter:title) for link embeds`,
      ).not.toBeNull();
      const description =
        metas.find(
          (m) =>
            (m.name.toLowerCase() === "description" ||
              m.property.toLowerCase() === "og:description") &&
            m.content.trim() !== "",
        ) ?? null;
      expect(
        description,
        `${label} must carry a non-empty description (meta description or og:description)`,
      ).not.toBeNull();
    }
  });

  // -- dead-reference sweep (sad-path oriented: asserts the absence of rot) --

  test("no site-map page emits a dead internal href or src", async () => {
    const pages = requiredSiteMap();
    const dead: string[] = [];
    const checked = new Map<string, number>();
    for (const { label, page } of pages) {
      const refs = [
        ...page.page.anchors.map((a) => a.href),
        ...page.page.resources,
      ];
      for (const ref of refs) {
        const target = resolveInternal(ref, page.url);
        if (!target) continue; // external / mailto / fragment — out of scope
        const key = target.toString();
        let status = checked.get(key);
        if (status === undefined) {
          const res = await fetch(key);
          await res.arrayBuffer();
          status = res.status;
          checked.set(key, status);
        }
        if (status >= 400) dead.push(`${label}: "${ref}" -> ${target.pathname} (${status})`);
      }
    }
    expect(
      dead,
      "every internal href/src a page emits must resolve against the server (no dead local references)",
    ).toEqual([]);
  }, 30_000);

  test("internal references never point at raw markdown files", async () => {
    const offenders: string[] = [];
    for (const { label, page } of discoveredPages()) {
      for (const anchor of page.page.anchors) {
        const target = resolveInternal(anchor.href, page.url);
        if (target && /\.md$/i.test(target.pathname)) {
          offenders.push(`${label}: "${anchor.text}" -> ${anchor.href}`);
        }
      }
    }
    // Trivially passes while nothing is served; becomes a real guard in Phase 3.
    expect(
      offenders,
      "served pages must link to published HTML routes, never to .md sources",
    ).toEqual([]);
  });
});
