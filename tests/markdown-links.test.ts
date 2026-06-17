/**
 * Surface 4 — Markdown link transliteration (docs/todo/2_phase.md, AD-3).
 *
 * content/POST_1.md contains a relative markdown link to ./POST_2.md (link
 * text "second post") and absolute external links (github.com). The build
 * must transliterate the relative .md link into a working HTML link to the
 * published POST_2 route — verified here by actually following it — while
 * leaving external links external.
 *
 * The post pages are discovered through the blog index's own links; no post
 * route shape is assumed.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { startTestApp, type TestApp } from "./harness.ts";
import {
  FIRST_POST,
  SECOND_POST,
  PAGE_CANDIDATES,
  type FetchedPage,
  findAnchorByText,
  followAnchor,
  requireFound,
  resolveInternal,
  resolvePage,
} from "./spec-helpers.ts";

let app: TestApp;
let post1: FetchedPage | null = null;

beforeAll(async () => {
  app = await startTestApp();
  const blogIndex = await resolvePage(app, PAGE_CANDIDATES.blog);
  if (blogIndex) {
    const anchor = findAnchorByText(blogIndex, FIRST_POST.title);
    if (anchor) post1 = await followAnchor(app, blogIndex, anchor);
  }
});

afterAll(async () => {
  await app?.stop();
});

describe("markdown link transliteration", () => {
  test("POST_1's in-content link to its second post is served as a working internal link", async () => {
    const page = requireFound(
      post1,
      `the published page for "${FIRST_POST.title}" (reached via the blog index)`,
    );
    // The markdown reads: "read on to my [second post](./POST_2.md)".
    const anchor = findAnchorByText(page, "second post");
    expect(
      anchor,
      `the post "${FIRST_POST.title}" must render its in-content markdown link with text "second post" as an HTML link`,
    ).not.toBeNull();
    const target = resolveInternal(anchor!.href, page.url);
    expect(
      target,
      `the "second post" link must point at an internal route on this site (got "${anchor!.href}")`,
    ).not.toBeNull();
  });

  test("following the transliterated link lands on the full second post", async () => {
    const page = requireFound(post1, `the published page for "${FIRST_POST.title}"`);
    const anchor = requireFound(
      findAnchorByText(page, "second post"),
      `the in-content "second post" link inside "${FIRST_POST.title}"`,
    );
    const destination = await followAnchor(app, page, anchor);
    expect(
      destination,
      `following the "second post" link must serve an HTML page (the link is dead or external)`,
    ).not.toBeNull();
    expect(
      destination!.page.text,
      `the "second post" link must land on "${SECOND_POST.title}" — the page it serves does not carry that post's title`,
    ).toContain(SECOND_POST.title);
    expect(
      destination!.page.text,
      `the page behind the "second post" link must carry the full post content`,
    ).toContain(SECOND_POST.bodyPhrase);
  });

  test("absolute external links in post content survive untouched", async () => {
    const page = requireFound(post1, `the published page for "${FIRST_POST.title}"`);
    // POST_1.md links to the generator repo: [github repo](https://github.com/oliver-io/personal-site-gen)
    const external = page.page.anchors.find((a) =>
      a.href.startsWith("https://github.com/oliver-io/personal-site-gen"),
    );
    expect(
      external ?? null,
      `external markdown links must come through as absolute external HTML links (expected an anchor to https://github.com/oliver-io/personal-site-gen)`,
    ).not.toBeNull();
  });

  // -- sad paths ------------------------------------------------------------

  test("no anchor on the post page still points at a raw .md path", async () => {
    const page = requireFound(post1, `the published page for "${FIRST_POST.title}"`);
    const mdAnchors = page.page.anchors.filter((a) => {
      const target = resolveInternal(a.href, page.url);
      return target !== null && /\.md$/i.test(target.pathname);
    });
    expect(
      mdAnchors.map((a) => `"${a.text}" -> ${a.href}`),
      "every relative markdown link must be transliterated; none may survive as a .md href",
    ).toEqual([]);
  });

  test("the markdown source path itself is not the link target (un-transliterated leak)", async () => {
    const page = requireFound(post1, `the published page for "${FIRST_POST.title}"`);
    const leaked = page.page.anchors.filter((a) => /POST_2\.md/i.test(a.href));
    expect(
      leaked.map((a) => a.href),
      `the "./POST_2.md" reference from the markdown source must not appear verbatim in any served href`,
    ).toEqual([]);
  });
});
