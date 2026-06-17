/**
 * Surface 1 — Static serving (docs/todo/2_phase.md).
 *
 * The local server (AD-4) serves the landing page and every page in the
 * site map (AD-6: about, blog index, each post, contact). Unknown paths
 * produce a sensible error. Pages are addressed directly here only via the
 * spec-fixed top-level set; posts are discovered from the blog index's own
 * links, never assumed.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { startTestApp, type TestApp } from "./harness.ts";
import {
  PAGE_CANDIDATES,
  POSTS,
  findAnchorByText,
  followAnchor,
  requireFound,
  resolvePage,
} from "./spec-helpers.ts";

let app: TestApp;

beforeAll(async () => {
  app = await startTestApp();
});

afterAll(async () => {
  await app?.stop();
});

describe("static serving", () => {
  test("GET / serves the landing page as HTML", async () => {
    const res = await fetch(app.url("/"));
    expect(
      res.status,
      "the landing page is not served: GET / must return the built index page",
    ).toBe(200);
    expect(
      res.headers.get("content-type") ?? "",
      "the landing page must be served with an HTML content type",
    ).toContain("text/html");
    const body = await res.text();
    expect(body.length, "the landing page body must not be empty").toBeGreaterThan(0);
  });

  test("the About page is served as HTML at a top-level route", async () => {
    const page = await resolvePage(app, PAGE_CANDIDATES.about);
    expect(
      page,
      `no route serves the About page (tried: ${PAGE_CANDIDATES.about.join(", ")})`,
    ).not.toBeNull();
  });

  test("the blog index page is served as HTML at a top-level route", async () => {
    const page = await resolvePage(app, PAGE_CANDIDATES.blog);
    expect(
      page,
      `no route serves the blog index page (tried: ${PAGE_CANDIDATES.blog.join(", ")})`,
    ).not.toBeNull();
  });

  test("the Contact page is served as HTML at a top-level route", async () => {
    const page = await resolvePage(app, PAGE_CANDIDATES.contact);
    expect(
      page,
      `no route serves the Contact page (tried: ${PAGE_CANDIDATES.contact.join(", ")})`,
    ).not.toBeNull();
  });

  test("every blog post in content/ is served via the blog index's own links", async () => {
    const blogIndex = requireFound(
      await resolvePage(app, PAGE_CANDIDATES.blog),
      "the blog index page",
    );
    for (const post of POSTS) {
      const anchor = findAnchorByText(blogIndex, post.title);
      expect(
        anchor,
        `the blog index must link to the post titled "${post.title}" (${post.source})`,
      ).not.toBeNull();
      const postPage = await followAnchor(app, blogIndex, anchor!);
      expect(
        postPage,
        `following the blog-index link for "${post.title}" must serve that post as HTML`,
      ).not.toBeNull();
      expect(
        postPage!.page.text,
        `the served page for "${post.title}" must actually contain the post title`,
      ).toContain(post.title);
    }
  });

  // Added in Phase 3A (new surface — see "TDD rulings" in docs/todo/_tasks.md):
  // the draft-unlisting rule says a post whose title DUPLICATES an earlier
  // post is published (so in-content links resolve) but UNLISTED. No post
  // collides today (POST_3 has its own title), so the rule is dormant; this
  // behavioral guard still holds it: the blog index never offers two
  // different destinations under the same visible title.
  test("the blog index lists each post title exactly once", async () => {
    const blogIndex = requireFound(
      await resolvePage(app, PAGE_CANDIDATES.blog),
      "the blog index page",
    );
    const seen = new Map<string, string>(); // anchor text -> href
    const duplicated: string[] = [];
    for (const anchor of blogIndex.page.anchors) {
      if (anchor.text === "") continue;
      const previous = seen.get(anchor.text);
      if (previous !== undefined && previous !== anchor.href) {
        duplicated.push(`"${anchor.text}" -> ${previous} AND ${anchor.href}`);
      }
      seen.set(anchor.text, anchor.href);
    }
    expect(
      duplicated,
      "the blog index must not list two different pages under the same visible title (draft/revision posts are unlisted)",
    ).toEqual([]);
  });

  // -- sad paths ------------------------------------------------------------

  test("an unknown path produces a sensible 404", async () => {
    const res = await fetch(app.url("/definitely-not-a-real-page-xyz"));
    expect(
      res.status,
      "requests for unknown paths must be answered with 404, not a success or a crash",
    ).toBe(404);
    const body = await res.text();
    expect(body.length, "the 404 response should carry some body, not be empty").toBeGreaterThan(0);
  });

  test("the 404 response does not leak server internals", async () => {
    const res = await fetch(app.url("/definitely-not-a-real-page-xyz"));
    const body = await res.text();
    expect(
      body,
      "error responses must not leak filesystem paths or stack traces",
    ).not.toMatch(/C:\\|\bsrc[\\/]server\b|\n\s+at /);
  });

  test("project files outside the built site are not served", async () => {
    for (const path of ["/package.json", "/tsconfig.json", "/docker-compose.yml", "/.env"]) {
      const res = await fetch(app.url(path));
      const body = await res.text();
      const servedProjectFile =
        res.status === 200 && /cc-personal-site-gen|compilerOptions|valkey/.test(body);
      expect(
        servedProjectFile,
        `the server must not expose project file ${path} — only the built site is servable`,
      ).toBe(false);
    }
  });

  test("raw markdown sources are not the published representation of posts", async () => {
    // The content lives in content/*.md; the site must publish rendered HTML
    // routes, not hand out the raw markdown files at their source paths.
    for (const path of ["/content/POST_1.md", "/POST_1.md", "/content/POST_2.md", "/POST_2.md"]) {
      // Either the path 404s or, if the implementer chose to serve something
      // there, it must be a rendered HTML page — never the raw markdown body.
      const res = await fetch(app.url(path));
      const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
      const body = await res.text();
      const rawMarkdownServed =
        res.status === 200 &&
        (contentType.includes("markdown") ||
          (!contentType.includes("text/html") && /^#\s/m.test(body)));
      expect(
        rawMarkdownServed,
        `${path} must not be published as raw markdown — posts are published as rendered HTML routes`,
      ).toBe(false);
    }
  });
});
