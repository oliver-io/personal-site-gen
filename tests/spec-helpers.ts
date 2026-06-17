/**
 * Shared helpers for the Phase 2 behavioral suite. Read tests/README.md (the
 * testing charter) first.
 *
 * Design notes (charter compliance):
 *   - Everything here observes the system the way a browser would: real HTTP
 *     via `fetch`, real HTML parsed with Bun's built-in HTMLRewriter. No mocks.
 *   - Page discovery is link-driven wherever possible (extract real hrefs and
 *     follow them). Where a test must address a page directly, it anchors on
 *     the spec-fixed top-level site map (AD-6: index, about, blog index,
 *     per-post pages, contact) via a small set of conventional path candidates
 *     rather than one hardcoded shape.
 *   - Content-identity constants below quote `docs/copy.md` / `content/*.md`
 *     only as far as needed to guarantee copy fidelity (Standing Order 3).
 */
import { expect } from "bun:test";
import type { TestApp } from "./harness.ts";

// ---------------------------------------------------------------------------
// Spec constants (content identity — quoted from content/ and docs/copy.md)
// ---------------------------------------------------------------------------

export interface PostSpec {
  /** Markdown source file in content/ (never requested over HTTP). */
  source: string;
  /** The post's H1 title — must appear wherever the post is presented. */
  title: string;
  /** A distinctive phrase from the post body proving the full content is served. */
  bodyPhrase: string;
}

export const POSTS: PostSpec[] = [
  {
    source: "POST_1.md",
    title: "What is Changing?",
    bodyPhrase: "real-industry adoption of AI and the discourse online",
  },
  {
    source: "POST_2.md",
    title: "Nothing New In Software Yet",
    bodyPhrase: "still grinding them to a halt",
  },
  {
    source: "POST_3.md",
    title: "How To Code Good With AI",
    bodyPhrase: "Run it all in a loop",
  },
];

/**
 * Publication order is the POST_<n> ordinal. POST_3 is the most recent post
 * (featured on the landing); POST_1 is the earliest. Distinct fact: POST_1's
 * in-content "second post" link points specifically at POST_2 (SECOND_POST) —
 * which is no longer the same thing as "the latest post" now that POST_3
 * exists. (POST_3 previously duplicated POST_1's title and was an unlisted
 * draft; it now has its own title and is a normal, listed, latest post.)
 */
export const LATEST_POST: PostSpec = POSTS[2]!;
export const SECOND_POST: PostSpec = POSTS[1]!;
export const FIRST_POST: PostSpec = POSTS[0]!;

/** Distinctive copy from docs/copy.md, used to assert content identity only. */
export const COPY = {
  /** From "# subtitle" — identifies the landing page. */
  landingSubtitlePhrase: "thinking and writing about software things",
  /** From "# About" — identifies the about page. */
  aboutPhrase: "founding engineer of a startup",
  /** From "# Contact" — identifies the contact page. */
  contactPhrase: "Trying to get in touch?",
  /** AD-6: the contact email is the owner's real address. */
  contactEmail: "oliver.l.carrillo@gmail.com",
} as const;

/** AD-1: the counter API path is fixed by the architecture record. */
export const HITS_PATH = "/api/hits";

/**
 * Conventional path candidates for the spec-fixed top-level pages (AD-6).
 * Tests that must address a page directly try these in order and use the
 * first that serves HTML — the exact shape is left to the implementer.
 */
export const PAGE_CANDIDATES = {
  about: ["/about", "/about/", "/about.html", "/about/index.html"],
  blog: ["/blog", "/blog/", "/blog.html", "/blog/index.html", "/posts", "/posts/"],
  contact: ["/contact", "/contact/", "/contact.html", "/contact/index.html"],
} as const;

// ---------------------------------------------------------------------------
// HTML parsing (Bun built-in HTMLRewriter — no extra dependencies)
// ---------------------------------------------------------------------------

export interface MetaTag {
  name: string;
  property: string;
  content: string;
  charset: string;
  httpEquiv: string;
}

export interface Anchor {
  href: string;
  /** Whitespace-normalized text content of the anchor (descendants included). */
  text: string;
}

export interface ParsedPage {
  /** Whitespace-normalized <title> text. */
  title: string;
  metas: MetaTag[];
  anchors: Anchor[];
  /** href/src values of link/script/img/source elements (page resources). */
  resources: string[];
  /** Whitespace-normalized text of the whole document (for "contains" checks). */
  text: string;
  hasDoctype: boolean;
}

export function normalizeText(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Anchor whose visible text contains the given literal (e.g. a post title). */
export function findAnchorByText(page: FetchedPage, literal: string): Anchor | null {
  return findAnchor(page, new RegExp(escapeRegExp(literal)));
}

export async function parseHtml(html: string): Promise<ParsedPage> {
  const metas: MetaTag[] = [];
  const anchors: Anchor[] = [];
  const resources: string[] = [];
  let title = "";
  let docText = "";
  let hasDoctype = false;

  const collectResource = (attr: string) => ({
    element(el: HTMLRewriterTypes.Element) {
      const value = el.getAttribute(attr);
      if (value) resources.push(value);
    },
  });

  const rewriter = new HTMLRewriter()
    .on("title", {
      text(t) {
        title += t.text;
      },
    })
    .on("meta", {
      element(el) {
        metas.push({
          name: el.getAttribute("name") ?? "",
          property: el.getAttribute("property") ?? "",
          content: el.getAttribute("content") ?? "",
          charset: el.getAttribute("charset") ?? "",
          httpEquiv: el.getAttribute("http-equiv") ?? "",
        });
      },
    })
    .on("a", {
      element(el) {
        anchors.push({ href: el.getAttribute("href") ?? "", text: "" });
      },
      text(t) {
        const current = anchors[anchors.length - 1];
        if (current) current.text += t.text;
      },
    })
    .on("img[src]", collectResource("src"))
    .on("script[src]", collectResource("src"))
    .on("source[src]", collectResource("src"))
    .on("link[href]", collectResource("href"))
    .onDocument({
      doctype() {
        hasDoctype = true;
      },
      text(t) {
        docText += t.text;
      },
    });

  await rewriter.transform(new Response(html)).text();

  return {
    title: normalizeText(title),
    metas,
    anchors: anchors.map((a) => ({ href: a.href, text: normalizeText(a.text) })),
    resources,
    text: normalizeText(docText),
    hasDoctype,
  };
}

// ---------------------------------------------------------------------------
// Fetching & link resolution
// ---------------------------------------------------------------------------

export interface FetchedPage {
  /** Absolute URL that served this page. */
  url: string;
  /** Pathname component of `url`. */
  path: string;
  status: number;
  contentType: string;
  html: string;
  page: ParsedPage;
}

/**
 * Resolves an href/src against the page it appeared on. Returns null for
 * fragments, non-HTTP schemes (mailto:, tel:, ...), and external origins —
 * i.e. only same-origin, requestable references come back.
 */
export function resolveInternal(ref: string, pageUrl: string): URL | null {
  const trimmed = ref.trim();
  if (!trimmed || trimmed.startsWith("#")) return null;
  if (/^(mailto:|tel:|javascript:|data:)/i.test(trimmed)) return null;
  let resolved: URL;
  try {
    resolved = new URL(trimmed, pageUrl);
  } catch {
    return null;
  }
  if (resolved.origin !== new URL(pageUrl).origin) return null;
  resolved.hash = "";
  return resolved;
}

/**
 * GETs a path (or absolute URL) and returns a parsed page if — and only if —
 * the server answered 2xx with an HTML content type. Anything else → null.
 */
export async function fetchPage(app: TestApp, pathOrUrl: string): Promise<FetchedPage | null> {
  const url = /^https?:\/\//i.test(pathOrUrl) ? pathOrUrl : app.url(pathOrUrl);
  const res = await fetch(url);
  const contentType = res.headers.get("content-type") ?? "";
  if (!res.ok || !contentType.toLowerCase().includes("text/html")) {
    await res.arrayBuffer(); // drain the body so connections recycle cleanly
    return null;
  }
  const html = await res.text();
  return {
    url,
    path: new URL(url).pathname,
    status: res.status,
    contentType,
    html,
    page: await parseHtml(html),
  };
}

/** Tries candidate paths in order; returns the first that serves HTML. */
export async function resolvePage(
  app: TestApp,
  candidates: readonly string[],
): Promise<FetchedPage | null> {
  for (const candidate of candidates) {
    const page = await fetchPage(app, candidate);
    if (page) return page;
  }
  return null;
}

/** Finds the first anchor on a page whose visible text matches `pattern`. */
export function findAnchor(page: FetchedPage, pattern: RegExp): Anchor | null {
  return page.page.anchors.find((a) => pattern.test(a.text)) ?? null;
}

/** Follows an anchor from the page it appeared on (real GET, parsed result). */
export async function followAnchor(
  app: TestApp,
  from: FetchedPage,
  anchor: Anchor,
): Promise<FetchedPage | null> {
  const target = resolveInternal(anchor.href, from.url);
  if (!target) return null;
  return fetchPage(app, target.toString());
}

/**
 * Asserts a discovery step succeeded, with a self-describing feature-absent
 * message when it didn't. Returns the value, narrowed.
 */
export function requireFound<T>(value: T | null | undefined, what: string): T {
  expect(value ?? null, `${what} — feature absent: the implementation does not provide this yet`).not.toBeNull();
  return value as T;
}

// ---------------------------------------------------------------------------
// Site crawling (navigation by real hrefs, never assumed routes)
// ---------------------------------------------------------------------------

export interface CrawlResult {
  /** Every HTML page reached, keyed by absolute URL. */
  pages: FetchedPage[];
  /** Final status of every internal URL requested during the walk. */
  visited: Map<string, number>;
}

/**
 * Breadth-first walk of the site starting at `/`, following only the internal
 * anchors each served page actually emits. Bounded by `limit` URLs.
 */
export async function crawlSite(app: TestApp, limit = 50): Promise<CrawlResult> {
  const visited = new Map<string, number>();
  const pages: FetchedPage[] = [];
  const queue: string[] = [app.url("/")];

  while (queue.length > 0 && visited.size < limit) {
    const url = queue.shift()!;
    if (visited.has(url)) continue;
    const res = await fetch(url);
    visited.set(url, res.status);
    const contentType = res.headers.get("content-type") ?? "";
    if (res.ok && contentType.toLowerCase().includes("text/html")) {
      const html = await res.text();
      const parsed = await parseHtml(html);
      pages.push({
        url,
        path: new URL(url).pathname,
        status: res.status,
        contentType,
        html,
        page: parsed,
      });
      for (const anchor of parsed.anchors) {
        const next = resolveInternal(anchor.href, url);
        if (next && !visited.has(next.toString())) queue.push(next.toString());
      }
    } else {
      await res.arrayBuffer();
    }
  }
  return { pages, visited };
}
