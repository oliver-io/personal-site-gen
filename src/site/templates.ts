/**
 * Page templates. Every visible string is threaded in from `docs/copy.md`
 * (via src/site/copy.ts) or from rendered post content (Standing Order 3).
 * Template-owned visible strings are limited to sanctioned chrome: the AD-6
 * navigation labels (About / Blog / Contact), the site wordmark "oliver-io"
 * (the site's own name/domain, per the concept art), the HTTP reason phrase
 * on the 404 page, and the navigational chrome sanctioned by the Phase 3
 * charter's Workstream C ("Latest post", "Back to all posts", "min read",
 * "Contents", "More posts", "© oliver-io").
 *
 * Markup is deliberately semantic and flat (header / main / aside / footer)
 * so restyles stay in src/site/assets/site.css, not here.
 */
import { escapeHtml, type SectionHeading } from "./markdown.ts";
import type { SiteCopy } from "./copy.ts";

/** Published route shapes (the Phase 2 contract's candidate sets include these). */
export const ROUTES = {
  home: "/",
  about: "/about/",
  blog: "/blog/",
  contact: "/contact/",
} as const;

export function postRoute(slug: string): string {
  return `/blog/${slug}/`;
}

/** AD-1: the counter API path; the client script and markup reference it. */
export const HITS_PATH = "/api/hits";

/** The site wordmark — the public domain's name, split for accent styling. */
const WORDMARK = `oliver<span class="mark-io">-io</span>`;

export interface SitePost {
  /** Source filename in content/, e.g. "POST_1.md". */
  source: string;
  /** Ordinal parsed from the filename (POST_<n>); higher = more recent. */
  ordinal: number;
  slug: string;
  title: string;
  /** Custom-rendered article HTML. */
  html: string;
  /** Plain-text excerpt (first paragraph, truncated). */
  excerpt: string;
  /** Section headings (H1s after the title) for the post's table of contents. */
  sections: SectionHeading[];
  /** Derived read time in whole minutes (word count / ~220wpm, min 1). */
  readMinutes: number;
  /**
   * True when this post's title collides with a lower-ordinal post — a
   * draft/revision artifact. Drafts are published (in-content links to them
   * must resolve) but are unlisted and never featured as the latest post.
   * See "TDD rulings" in docs/todo/_tasks.md.
   */
  draft: boolean;
}

export interface PageSpec {
  /** <title> / og:title text. */
  title: string;
  /** meta description / og:description text (real copy only). */
  description: string;
  ogType: "website" | "article";
  /** Route this page is published at (for nav state). */
  path: string;
  /** Rendered <main> contents. */
  main: string;
  /** HTTP-ish status pages (404) skip the hit counter chrome. */
  statusPage?: boolean;
}

function navLink(href: string, label: string, currentPath: string): string {
  const current = href === currentPath ? ' aria-current="page"' : "";
  return `<li><a href="${href}"${current}>${escapeHtml(label)}</a></li>`;
}

function masthead(currentPath: string, counter: string): string {
  return `      <header class="masthead">
        <a class="wordmark" href="${ROUTES.home}" aria-label="oliver-io — home">${WORDMARK}</a>
        <nav class="site-nav" aria-label="Site">
          <ul>
            ${navLink(ROUTES.about, "About", currentPath)}
            ${navLink(ROUTES.blog, "Blog", currentPath)}
            ${navLink(ROUTES.contact, "Contact", currentPath)}
          </ul>
        </nav>${counter}
      </header>`;
}

function siteFooter(copy: SiteCopy): string {
  const links = copy.selfTile.links
    .map(
      (l) =>
        `<a href="${escapeHtml(l.url)}" rel="noopener noreferrer">${escapeHtml(l.label)}</a>`,
    )
    .join("\n          ");
  return `      <footer class="site-footer">
        <span class="footer-mark">© ${WORDMARK}</span>
        <nav class="footer-links" aria-label="Profiles">
          ${links}
        </nav>
      </footer>`;
}

/**
 * Identity card — the rail's anchor. Monogram tile (first letter of the
 * owner's name, pure CSS — no placeholder imagery), name, role, bio, links.
 */
function identityCard(copy: SiteCopy): string {
  const tile = copy.selfTile;
  const initial = tile.name.trim().charAt(0).toUpperCase();
  const tileLinks = tile.links
    .map(
      (l) =>
        `<a class="tile-link" href="${escapeHtml(l.url)}" rel="noopener noreferrer">${escapeHtml(l.label)}</a>`,
    )
    .join("\n            ");
  return `<section class="rail-card identity-card" aria-label="${escapeHtml(tile.name)}">
          <div class="identity-head">
            <span class="monogram" aria-hidden="true">${escapeHtml(initial)}</span>
            <div class="identity-id">
              <p class="tile-name"><a href="${ROUTES.home}">${escapeHtml(tile.name)}</a></p>
              <p class="tile-role">${escapeHtml(tile.role)}</p>
            </div>
          </div>
          <p class="tile-bio">${escapeHtml(tile.bio)}</p>
          <p class="tile-links">
            ${tileLinks}
          </p>
        </section>`;
}

function techCard(copy: SiteCopy): string {
  const techItems = copy.tech.map((t) => `<li>${escapeHtml(t)}</li>`).join("\n            ");
  return `<section class="rail-card tech-list">
          <h2 class="rail-title">Tech</h2>
          <ul>
            ${techItems}
          </ul>
        </section>`;
}

/** Default right rail: who this is + what they work with. */
function identityRail(copy: SiteCopy): string {
  return `${identityCard(copy)}
        ${techCard(copy)}`;
}

/** Content-left / rail-right page body. */
function pageGrid(content: string, rail: string): string {
  return `          <div class="page-grid">
            <div class="content-col">
${content}
            </div>
            <aside class="rail">
        ${rail}
            </aside>
          </div>`;
}

export function renderPage(copy: SiteCopy, spec: PageSpec): string {
  const counter = spec.statusPage
    ? ""
    : `
        <div class="hit-counter-pill"><span class="hit-counter" id="hit-counter" data-endpoint="${HITS_PATH}"></span></div>`;
  const counterScript = spec.statusPage
    ? ""
    : `\n    <script src="/assets/counter.js" defer></script>`;
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(spec.title)}</title>
    <meta name="description" content="${escapeHtml(spec.description)}" />
    <meta property="og:title" content="${escapeHtml(spec.title)}" />
    <meta property="og:description" content="${escapeHtml(spec.description)}" />
    <meta property="og:type" content="${spec.ogType}" />
    <meta property="og:site_name" content="${escapeHtml(copy.selfTile.name)}" />
    <meta name="theme-color" content="#05080e" />
    <link rel="icon" href="/assets/favicon.svg" type="image/svg+xml" />
    <link rel="preload" href="/assets/hanken-grotesk-latin.woff2" as="font" type="font/woff2" crossorigin />
    <link rel="preload" href="/assets/plex-mono-400-latin.woff2" as="font" type="font/woff2" crossorigin />
    <link rel="stylesheet" href="/assets/site.css" />${counterScript}
  </head>
  <body>
    <div class="frame">
${masthead(spec.path, counter)}
      <main>
${spec.main}
      </main>
${siteFooter(copy)}
    </div>
  </body>
</html>
`;
}

// ---------------------------------------------------------------------------
// Per-page <main> content
// ---------------------------------------------------------------------------

export function landingMain(copy: SiteCopy, latest: SitePost, prior: SitePost[]): string {
  // Hero: the wordmark at display scale (the art's title), the subtitle as
  // its deck, and a text-free CSS rendition of the art's stacked panels.
  const featured = `              <section class="feed">
                <h2 class="eyebrow">Latest post</h2>
                <article class="post-card featured">
                  <h3 class="card-title"><a href="${postRoute(latest.slug)}">${escapeHtml(latest.title)}</a></h3>
                  <p class="card-excerpt">${escapeHtml(latest.excerpt)}</p>
                  <p class="card-meta"><span class="read-time">${latest.readMinutes} min read</span></p>
                </article>
              </section>`;
  // Prior posts: a deliberately distinct, recessed archive list (NOT more
  // featured cards) so the column reads full without echoing the top post.
  // Omitted entirely when there is nothing prior to show.
  const archive =
    prior.length > 0
      ? `
              <section class="feed archive">
                <h2 class="eyebrow">More posts</h2>
                <ol class="post-rows">
${prior
  .map(
    (post, i) => `                  <li><a class="post-row" href="${postRoute(post.slug)}">
                    <span class="row-index">${String(i + 1).padStart(2, "0")}</span>
                    <span class="row-main">
                      <span class="row-title">${escapeHtml(post.title)}</span>
                      <span class="row-excerpt">${escapeHtml(post.excerpt)}</span>
                    </span>
                    <span class="read-time row-time">${post.readMinutes} min read</span>
                  </a></li>`,
  )
  .join("\n")}
                </ol>
              </section>`
      : "";
  const content = `${featured}${archive}`;
  return `          <section class="hero">
            <div class="hero-copy">
              <h1 class="hero-title">${WORDMARK}</h1>
              <p class="subtitle">${escapeHtml(copy.subtitle)}</p>
            </div>
            <div class="hero-art" aria-hidden="true">
              <div class="hero-glow"></div>
              <div class="panel panel-3"><i></i><i></i><i></i><i></i></div>
              <div class="panel panel-2"><i></i><i></i><i></i><i></i><i></i></div>
              <div class="panel panel-1"><b></b><i></i><i></i><i></i><i></i><i></i><i></i></div>
            </div>
          </section>
${pageGrid(content, identityRail(copy))}`;
}

export function aboutMain(copy: SiteCopy): string {
  const paragraphs = copy.aboutParagraphs
    .map((p) => `                <p>${escapeHtml(p)}</p>`)
    .join("\n");
  const content = `              <article class="prose">
                <h1 class="page-title">About</h1>
${paragraphs}
              </article>`;
  return pageGrid(content, identityRail(copy));
}

export function blogIndexMain(copy: SiteCopy, posts: SitePost[]): string {
  // Most recent first; drafts are unlisted (see SitePost.draft).
  const items = posts
    .filter((p) => !p.draft)
    .sort((a, b) => b.ordinal - a.ordinal)
    .map(
      (post) => `                <article class="post-card">
                  <h2 class="card-title"><a href="${postRoute(post.slug)}">${escapeHtml(post.title)}</a></h2>
                  <p class="card-excerpt">${escapeHtml(post.excerpt)}</p>
                  <p class="card-meta"><span class="read-time">${post.readMinutes} min read</span></p>
                </article>`,
    )
    .join("\n");
  const content = `              <section class="post-list">
                <h1 class="page-title">Blog</h1>
${items}
              </section>`;
  return pageGrid(content, identityRail(copy));
}

export function postMain(post: SitePost, others: SitePost[]): string {
  const toc =
    post.sections.length > 0
      ? `<nav class="rail-card toc" aria-label="Contents">
          <h2 class="rail-title">Contents</h2>
          <ol>
            ${post.sections
              .map((s) => `<li><a href="#${s.id}">${escapeHtml(s.text)}</a></li>`)
              .join("\n            ")}
          </ol>
        </nav>`
      : "";
  const more =
    others.length > 0
      ? `<section class="rail-card more-posts">
          <h2 class="rail-title">More posts</h2>
          <ul>
            ${others
              .map(
                (p) =>
                  `<li><a href="${postRoute(p.slug)}">${escapeHtml(p.title)}</a><span class="read-time">${p.readMinutes} min read</span></li>`,
              )
              .join("\n            ")}
          </ul>
        </section>`
      : "";
  const rail = [toc, more].filter(Boolean).join("\n        ");
  const content = `              <article class="prose post-body">
                <p class="back-link-row"><a class="back-link" href="${ROUTES.blog}">Back to all posts</a></p>
                <p class="post-meta"><span class="read-time">${post.readMinutes} min read</span></p>
${post.html}
              </article>`;
  return pageGrid(content, rail);
}

export interface ContactChannel {
  /** Label from docs/copy.md, e.g. "Email". */
  label: string;
  /** Where the channel goes (mailto: or absolute URL). */
  href: string;
  /** Visible target text (the address/URL itself — real data, per AD-6). */
  display: string;
}

export function contactMain(copy: SiteCopy, channels: ContactChannel[]): string {
  const items = channels
    .map(
      (c) => `                  <li><span class="channel-label">${escapeHtml(c.label)}</span> <a href="${escapeHtml(c.href)}">${escapeHtml(c.display)}</a></li>`,
    )
    .join("\n");
  const content = `              <article class="prose">
                <h1 class="page-title">Contact</h1>
                <p>${escapeHtml(copy.contact.intro)}</p>
                <ul class="contact-channels">
${items}
                </ul>
              </article>`;
  return pageGrid(content, identityRail(copy));
}

export function notFoundMain(): string {
  // "404 Not Found" is the HTTP reason phrase, not site copy; the page leaks
  // no internals (asserted by the static-serving sad-path tests).
  return `          <section class="not-found">
            <h1>404 — Not Found</h1>
          </section>`;
}
