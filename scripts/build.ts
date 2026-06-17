/**
 * Build pipeline: `bun run build` (AD-3 in docs/todo/_tasks.md).
 *
 * content/*.md + docs/copy.md + src/site/ templates/assets → self-contained
 * static `dist/`. Markdown is parsed with `marked` (lexer only); the HTML
 * emission is custom (src/site/markdown.ts). Relative `.md` links inside
 * posts are transliterated to published routes; absolute external links pass
 * through untouched.
 *
 * Recency derivation (deterministic, documented per the Phase 2 contract):
 * posts are named `POST_<n>.md` and the numeric suffix is publication order —
 * the HIGHEST ordinal among NON-DRAFT posts is the most recent post. A post
 * whose slugified title collides with a lower-ordinal post is a
 * draft/revision artifact ("TDD rulings" in docs/todo/_tasks.md): it is
 * published at a disambiguated slug so in-content links to it resolve, but it
 * is unlisted and never featured. Today that makes POST_2 ("Nothing New In
 * Software Yet") the latest, matching the Phase 2 suite's recorded assumption
 * (POST_1 calls it "my second post"); POST_3 currently duplicates POST_1's
 * title and is published unlisted. File mtimes are deliberately NOT used:
 * they are not stable across clones/checkouts.
 *
 * Exported as `build()` so the test preload (tests/preload.ts) can produce a
 * fresh dist/ before the integration suite runs; `bun run scripts/build.ts`
 * invokes it directly.
 */
import { mkdir, readdir, rm } from "node:fs/promises";
import path from "node:path";
import { parseCopy, type SiteCopy } from "../src/site/copy.ts";
import { renderMarkdown, truncate } from "../src/site/markdown.ts";
import {
  ROUTES,
  aboutMain,
  blogIndexMain,
  contactMain,
  landingMain,
  notFoundMain,
  postMain,
  postRoute,
  renderPage,
  type ContactChannel,
  type SitePost,
} from "../src/site/templates.ts";

/**
 * AD-6: the Contact page presents the owner's real email address (known from
 * the project session context; docs/copy.md carries only the "[Email]" label).
 */
const CONTACT_EMAIL = "oliver.l.carrillo@gmail.com";

const POST_FILENAME = /^POST_(\d+)\.md$/i;
const EXCERPT_LENGTH = 240;
const DESCRIPTION_LENGTH = 160;

export interface BuildOptions {
  /** Project root (defaults to the repository root). */
  root?: string;
}

export interface BuildResult {
  outDir: string;
  /** dist-relative paths of every file written. */
  files: string[];
}

function slugify(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!slug) throw new Error(`cannot derive a slug from post title "${title}"`);
  return slug;
}

async function loadPosts(contentDir: string): Promise<SitePost[]> {
  const entries = await readdir(contentDir);
  const sources = entries
    .map((name) => ({ name, match: name.match(POST_FILENAME) }))
    .filter((e): e is { name: string; match: RegExpMatchArray } => e.match !== null)
    .map((e) => ({ name: e.name, ordinal: Number(e.match[1]) }))
    .sort((a, b) => a.ordinal - b.ordinal);
  if (sources.length === 0) {
    throw new Error(`no POST_<n>.md files found in ${contentDir}`);
  }

  // Pass 1 — titles/slugs (needed to resolve cross-post .md links in pass 2).
  const drafts = await Promise.all(
    sources.map(async ({ name, ordinal }) => {
      const source = await Bun.file(path.join(contentDir, name)).text();
      const probe = renderMarkdown(source, { resolveMdLink: (href) => href });
      if (!probe.title) throw new Error(`${name} has no H1 title — every post needs one`);
      return { name, ordinal, source, title: probe.title };
    }),
  );
  // Slug assignment in ordinal order. A title collision marks the LATER post
  // as a draft/revision artifact: published at a disambiguated slug, unlisted,
  // never featured (see module doc + "TDD rulings" in docs/todo/_tasks.md).
  const slugByFilename = new Map<string, string>();
  const draftByFilename = new Map<string, boolean>();
  const taken = new Set<string>();
  for (const d of drafts) {
    const base = slugify(d.title);
    const isDraft = taken.has(base);
    const slug = isDraft ? `${base}-${d.ordinal}` : base;
    if (taken.has(slug)) {
      throw new Error(`post slug "${slug}" (${d.name}) collides even after disambiguation`);
    }
    taken.add(slug);
    slugByFilename.set(d.name.toLowerCase(), slug);
    draftByFilename.set(d.name.toLowerCase(), isDraft);
  }

  // Pass 2 — full render with strict .md-link transliteration.
  return drafts.map((d) => {
    const rendered = renderMarkdown(d.source, {
      resolveMdLink(href: string): string {
        const file = href.split(/[?#]/, 1)[0]!.split("/").pop() ?? "";
        const slug = slugByFilename.get(file.toLowerCase());
        if (!slug) {
          throw new Error(
            `${d.name} links to "${href}" but no post matches "${file}" ` +
              `(known: ${[...slugByFilename.keys()].join(", ")})`,
          );
        }
        return postRoute(slug);
      },
    });
    return {
      source: d.name,
      ordinal: d.ordinal,
      slug: slugByFilename.get(d.name.toLowerCase())!,
      title: rendered.title,
      html: rendered.html,
      excerpt: truncate(rendered.firstParagraph, EXCERPT_LENGTH),
      sections: rendered.sections,
      readMinutes: Math.max(1, Math.round(rendered.wordCount / 220)),
      draft: draftByFilename.get(d.name.toLowerCase())!,
    };
  });
}

function contactChannels(copy: SiteCopy): ContactChannel[] {
  return copy.contact.channels.map((label) => {
    if (/^e-?mail$/i.test(label)) {
      return { label, href: `mailto:${CONTACT_EMAIL}`, display: CONTACT_EMAIL };
    }
    const tileLink = copy.selfTile.links.find(
      (l) => l.label.toLowerCase() === label.toLowerCase(),
    );
    if (tileLink) return { label, href: tileLink.url, display: tileLink.url };
    throw new Error(
      `docs/copy.md contact channel "[${label}]" has no known destination ` +
        `(not Email, and no matching self-tile link)`,
    );
  });
}

export async function build(options: BuildOptions = {}): Promise<BuildResult> {
  const root = path.resolve(options.root ?? path.join(import.meta.dir, ".."));
  const outDir = path.join(root, "dist");
  const assetsDir = path.join(root, "src", "site", "assets");

  const [posts, copyMd] = await Promise.all([
    loadPosts(path.join(root, "content")),
    Bun.file(path.join(root, "docs", "copy.md")).text(),
  ]);
  const copy = parseCopy(copyMd);

  // Most recent = highest POST_<n> ordinal among non-draft posts (module doc).
  const featurable = posts.filter((p) => !p.draft);
  if (featurable.length === 0) throw new Error("no non-draft posts to feature on the landing page");
  const latest = featurable.reduce((a, b) => (b.ordinal > a.ordinal ? b : a));
  // Prior posts for the landing archive: every other non-draft post, newest first.
  const priorPosts = featurable
    .filter((p) => p.slug !== latest.slug)
    .sort((a, b) => b.ordinal - a.ordinal);

  const siteName = copy.selfTile.name;
  const pages = new Map<string, string>();

  pages.set(
    "index.html",
    renderPage(copy, {
      title: `${siteName} — ${copy.selfTile.role}`,
      description: copy.subtitle,
      ogType: "website",
      path: ROUTES.home,
      main: landingMain(copy, latest, priorPosts),
    }),
  );
  pages.set(
    "about/index.html",
    renderPage(copy, {
      title: `About — ${siteName}`,
      description: truncate(copy.aboutParagraphs[0] ?? copy.subtitle, DESCRIPTION_LENGTH),
      ogType: "website",
      path: ROUTES.about,
      main: aboutMain(copy),
    }),
  );
  pages.set(
    "blog/index.html",
    renderPage(copy, {
      title: `Blog — ${siteName}`,
      description: copy.subtitle,
      ogType: "website",
      path: ROUTES.blog,
      main: blogIndexMain(copy, posts),
    }),
  );
  for (const post of posts) {
    pages.set(
      `blog/${post.slug}/index.html`,
      renderPage(copy, {
        title: `${post.title} — ${siteName}`,
        description: truncate(post.excerpt, DESCRIPTION_LENGTH),
        ogType: "article",
        path: postRoute(post.slug),
        main: postMain(
          post,
          posts.filter((p) => !p.draft && p.slug !== post.slug),
        ),
      }),
    );
  }
  pages.set(
    "contact/index.html",
    renderPage(copy, {
      title: `Contact — ${siteName}`,
      description: truncate(copy.contact.intro, DESCRIPTION_LENGTH),
      ogType: "website",
      path: ROUTES.contact,
      main: contactMain(copy, contactChannels(copy)),
    }),
  );
  pages.set(
    "404.html",
    renderPage(copy, {
      title: `404 — ${siteName}`,
      description: "Not Found",
      ogType: "website",
      path: "/404.html",
      main: notFoundMain(),
      statusPage: true,
    }),
  );

  // Assemble dist/ from scratch so removed pages never linger.
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });

  const files: string[] = [];
  for (const [relPath, html] of pages) {
    await Bun.write(path.join(outDir, relPath), html);
    files.push(relPath);
  }
  for (const asset of await readdir(assetsDir)) {
    const content = Bun.file(path.join(assetsDir, asset));
    await Bun.write(path.join(outDir, "assets", asset), content);
    files.push(`assets/${asset}`);
  }

  return { outDir, files: files.sort() };
}

if (import.meta.main) {
  try {
    const result = await build();
    console.log(`build: wrote ${result.files.length} files to ${result.outDir}`);
    for (const file of result.files) console.log(`  ${file}`);
  } catch (err) {
    console.error(`build failed: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
