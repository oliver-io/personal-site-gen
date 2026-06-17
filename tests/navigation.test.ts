/**
 * Surface 8 — Navigation (docs/todo/2_phase.md).
 *
 * The link structure the HTML actually emits must let a client walk
 * index → about, index → blog index → each post, index → contact, and back.
 * Every step here is performed by extracting real hrefs from served HTML and
 * requesting them — no route is ever assumed.
 *
 * Sad-path side: the site must emit no dead navigation links anywhere a
 * crawler can reach, and no links to pages that have no copy (Projects /
 * Resume — omitted per Standing Order 3 / AD-6).
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { startTestApp, type TestApp } from "./harness.ts";
import {
  COPY,
  POSTS,
  type FetchedPage,
  crawlSite,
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

/**
 * Follow every landing-page link whose visible text matches `label` and
 * return the served pages. Tolerant of multiple matching anchors (the nav
 * link plus incidental ones) — the tests assert that at least one of the
 * followed pages behaves as specified.
 */
async function pagesBehindLandingLinks(label: RegExp, what: string): Promise<FetchedPage[]> {
  const home = requireFound(landing, "the landing page");
  const anchors = home.page.anchors.filter((a) => label.test(a.text));
  expect(
    anchors.length,
    `the landing page must emit a navigation link matching ${label} (${what})`,
  ).toBeGreaterThan(0);
  const pages: FetchedPage[] = [];
  const seen = new Set<string>();
  for (const anchor of anchors) {
    const target = resolveInternal(anchor.href, home.url);
    if (!target || seen.has(target.toString())) continue;
    seen.add(target.toString());
    const page = await followAnchor(app, home, anchor);
    if (page) pages.push(page);
  }
  expect(
    pages.length,
    `at least one landing-page link matching ${label} must serve an HTML page (${what})`,
  ).toBeGreaterThan(0);
  return pages;
}

/** The first followed page carrying `identityText`, or null. */
function pageCarrying(pages: FetchedPage[], identityText: string): FetchedPage | null {
  return pages.find((p) => p.page.text.includes(identityText)) ?? null;
}

/** The page behind the landing's Blog link that links to every post. */
async function findBlogIndexFromLanding(): Promise<FetchedPage | null> {
  const pages = await pagesBehindLandingLinks(/blog/i, "the blog index");
  return (
    pages.find((p) => POSTS.every((post) => findAnchorByText(p, post.title) !== null)) ?? null
  );
}

/**
 * "...and back": some internal link on `page` must lead to a page carrying
 * the landing page's identifying copy — i.e. you can get home again.
 */
async function canReturnHome(page: FetchedPage): Promise<boolean> {
  const seen = new Set<string>();
  for (const anchor of page.page.anchors) {
    const target = resolveInternal(anchor.href, page.url);
    if (!target || seen.has(target.toString())) continue;
    seen.add(target.toString());
    const dest = await fetchPage(app, target.toString());
    if (dest && dest.page.text.includes(COPY.landingSubtitlePhrase)) return true;
  }
  return false;
}

describe("navigation", () => {
  test("index → about, by following the landing page's own link", async () => {
    const pages = await pagesBehindLandingLinks(/about/i, "the about page");
    expect(
      pageCarrying(pages, COPY.aboutPhrase),
      `a page behind the landing's About link must carry the about copy from docs/copy.md (looked for "${COPY.aboutPhrase}")`,
    ).not.toBeNull();
  });

  test("index → blog index, and the index lists every post", async () => {
    const pages = await pagesBehindLandingLinks(/blog/i, "the blog index");
    const blogPage = pages.find((p) => POSTS.every((post) => p.page.text.includes(post.title)));
    expect(
      blogPage ?? null,
      `a page behind the landing's Blog link must list every post title (${POSTS.map((p) => `"${p.title}"`).join(", ")})`,
    ).not.toBeNull();
  });

  test("index → blog index → each post, following only emitted hrefs", async () => {
    const blogPage = requireFound(
      await findBlogIndexFromLanding(),
      "a blog index page (behind the landing's Blog link, linking every post)",
    );
    for (const post of POSTS) {
      const anchor = requireFound(
        findAnchorByText(blogPage, post.title),
        `a blog-index link to "${post.title}"`,
      );
      const postPage = requireFound(
        await followAnchor(app, blogPage, anchor),
        `the page behind the blog-index link to "${post.title}"`,
      );
      expect(
        postPage.page.text,
        `the page behind the "${post.title}" link must carry that post's content`,
      ).toContain(post.bodyPhrase);
    }
  }, 15_000);

  test("index → contact, and the contact page carries the real contact details", async () => {
    const pages = await pagesBehindLandingLinks(/contact/i, "the contact page");
    const contactPage = pageCarrying(pages, COPY.contactPhrase);
    expect(
      contactPage,
      `a page behind the landing's Contact link must carry the contact copy from docs/copy.md (looked for "${COPY.contactPhrase}")`,
    ).not.toBeNull();
    expect(
      contactPage!.html,
      `the contact page must present the owner's real email address (${COPY.contactEmail}, per AD-6)`,
    ).toContain(COPY.contactEmail);
  });

  test("...and back: every section page links back to the landing page", async () => {
    const destinations: Array<{ what: string; page: FetchedPage }> = [
      {
        what: "about page",
        page: requireFound(
          pageCarrying(await pagesBehindLandingLinks(/about/i, "the about page"), COPY.aboutPhrase),
          "the about page (carrying its copy)",
        ),
      },
      {
        what: "blog index",
        page: requireFound(await findBlogIndexFromLanding(), "the blog index page"),
      },
      {
        what: "contact page",
        page: requireFound(
          pageCarrying(
            await pagesBehindLandingLinks(/contact/i, "the contact page"),
            COPY.contactPhrase,
          ),
          "the contact page (carrying its copy)",
        ),
      },
    ];
    for (const { what, page } of destinations) {
      expect(
        await canReturnHome(page),
        `from the ${what}, some emitted link must lead back to the landing page`,
      ).toBe(true);
    }
  }, 30_000);

  test("...and back from a post: a reader deep in a post can return home", async () => {
    const blogPage = requireFound(await findBlogIndexFromLanding(), "the blog index page");
    const firstPost = POSTS[0]!;
    const anchor = requireFound(
      findAnchorByText(blogPage, firstPost.title),
      `a blog-index link to "${firstPost.title}"`,
    );
    const postPage = requireFound(
      await followAnchor(app, blogPage, anchor),
      `the page behind the blog-index link to "${firstPost.title}"`,
    );
    expect(
      await canReturnHome(postPage),
      `from the post "${firstPost.title}", some emitted link must lead back to the landing page`,
    ).toBe(true);
  }, 30_000);

  // -- sad paths ------------------------------------------------------------

  test("a full crawl from the landing page finds no dead internal links", async () => {
    requireFound(landing, "the landing page");
    const { visited } = await crawlSite(app, 50);
    const dead = [...visited.entries()]
      .filter(([, status]) => status >= 400)
      .map(([url, status]) => `${new URL(url).pathname} -> ${status}`);
    expect(
      dead,
      "every internal URL reachable by following emitted hrefs from the landing page must resolve",
    ).toEqual([]);
  }, 60_000);

  test("the site emits no navigation to pages that have no copy (Projects, Resume)", async () => {
    requireFound(landing, "the landing page");
    const { pages } = await crawlSite(app, 50);
    const forbidden: string[] = [];
    for (const page of pages) {
      for (const anchor of page.page.anchors) {
        if (/^(projects?|resume|résumé)$/i.test(anchor.text)) {
          forbidden.push(`${page.path}: "${anchor.text}" -> ${anchor.href}`);
        }
      }
    }
    expect(
      forbidden,
      "docs/copy.md has no Projects or Resume copy, so the site must emit no such navigation (Standing Order 3 / AD-6)",
    ).toEqual([]);
  }, 60_000);
});
