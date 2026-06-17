/**
 * Build-time markdown rendering (AD-3 in docs/todo/_tasks.md).
 *
 * `marked` is used strictly as a PARSER (its lexer produces a token tree);
 * the HTML emission below is custom, so the blog's markup/visual structure is
 * ours — no markdown-rendering framework output ships to the site.
 *
 * Responsibilities:
 *   - render content tokens into semantic HTML (headings, paragraphs, lists,
 *     emphasis, inline code, links, code blocks, blockquotes),
 *   - transliterate relative `.md` links to published routes via the
 *     caller-supplied resolver (POST_1 links to ./POST_2.md today),
 *   - leave absolute/external links untouched,
 *   - extract the post title (first H1) and a plain-text excerpt for the
 *     landing page and meta descriptions.
 */
import { Lexer, type Token, type Tokens } from "marked";

export interface RenderOptions {
  /**
   * Maps a relative markdown link target (e.g. "./POST_2.md") to its
   * published route. Must throw if the target is unknown — a silent dead
   * link is a build defect.
   */
  resolveMdLink(href: string): string;
}

export interface RenderedMarkdown {
  /** Custom-rendered HTML for the full document. */
  html: string;
  /** Plain text of the first level-1 heading. */
  title: string;
  /** Plain text of the first paragraph (for excerpts/descriptions). */
  firstParagraph: string;
  /** Section headings (every H1 after the title), for tables of contents. */
  sections: SectionHeading[];
  /** Word count of the document's plain text (for derived read time). */
  wordCount: number;
}

export interface SectionHeading {
  /** The id attribute emitted on the heading element. */
  id: string;
  /** Plain text of the heading. */
  text: string;
}

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

export function escapeHtml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** Is this href a relative markdown-file reference that needs transliterating? */
export function isRelativeMdLink(href: string): boolean {
  if (SCHEME.test(href) || href.startsWith("//")) return false;
  const pathPart = href.split(/[?#]/, 1)[0]!;
  return /\.md$/i.test(pathPart);
}

function plainText(tokens: Token[] | undefined): string {
  if (!tokens) return "";
  let out = "";
  for (const t of tokens) {
    switch (t.type) {
      case "escape":
      case "codespan":
        out += (t as Tokens.Codespan).text;
        break;
      case "text": {
        const tt = t as Tokens.Text;
        out += tt.tokens ? plainText(tt.tokens) : tt.text;
        break;
      }
      case "strong":
      case "em":
      case "del":
      case "link":
        out += plainText((t as Tokens.Strong).tokens);
        break;
      case "br":
        out += " ";
        break;
      default:
        out += "text" in t ? String((t as { text: unknown }).text ?? "") : "";
    }
  }
  return out.replace(/\s+/g, " ").trim();
}

function renderInline(tokens: Token[] | undefined, opts: RenderOptions): string {
  if (!tokens) return "";
  let out = "";
  for (const t of tokens) {
    switch (t.type) {
      case "escape":
        out += escapeHtml((t as Tokens.Escape).text);
        break;
      case "text": {
        const tt = t as Tokens.Text;
        out += tt.tokens ? renderInline(tt.tokens, opts) : escapeHtml(tt.text);
        break;
      }
      case "strong":
        out += `<strong>${renderInline((t as Tokens.Strong).tokens, opts)}</strong>`;
        break;
      case "em":
        out += `<em>${renderInline((t as Tokens.Em).tokens, opts)}</em>`;
        break;
      case "del":
        out += `<del>${renderInline((t as Tokens.Del).tokens, opts)}</del>`;
        break;
      case "codespan":
        out += `<code>${escapeHtml((t as Tokens.Codespan).text)}</code>`;
        break;
      case "br":
        out += "<br />";
        break;
      case "link": {
        const link = t as Tokens.Link;
        const href = isRelativeMdLink(link.href) ? opts.resolveMdLink(link.href) : link.href;
        const external = SCHEME.test(href) || href.startsWith("//");
        const rel = external ? ' rel="noopener noreferrer"' : "";
        out += `<a href="${escapeHtml(href)}"${rel}>${renderInline(link.tokens, opts)}</a>`;
        break;
      }
      case "image": {
        const img = t as Tokens.Image;
        out += `<img src="${escapeHtml(img.href)}" alt="${escapeHtml(img.text)}" />`;
        break;
      }
      default:
        // Unknown inline construct: emit its raw source, escaped, so content
        // is never silently dropped.
        out += escapeHtml((t as { raw?: string }).raw ?? "");
    }
  }
  return out;
}

/** Mutable per-document render state (heading ids, TOC sections). */
interface RenderContext {
  usedIds: Set<string>;
  sections: SectionHeading[];
  seenTitle: boolean;
}

/** Stable heading id from heading text, unique within the document. */
function headingId(text: string, used: Set<string>): string {
  const base =
    text
      .toLowerCase()
      .replace(/['’]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "section";
  let id = base;
  for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
  used.add(id);
  return id;
}

function renderBlocks(tokens: Token[], opts: RenderOptions, ctx: RenderContext): string {
  let out = "";
  for (const t of tokens) {
    switch (t.type) {
      case "space":
        break;
      case "heading": {
        const h = t as Tokens.Heading;
        const text = plainText(h.tokens);
        const id = headingId(text, ctx.usedIds);
        // Posts use H1s as section heads; every H1 after the first (the
        // title) is a TOC section.
        if (h.depth === 1) {
          if (ctx.seenTitle) ctx.sections.push({ id, text });
          else ctx.seenTitle = true;
        }
        out += `<h${h.depth} id="${id}">${renderInline(h.tokens, opts)}</h${h.depth}>\n`;
        break;
      }
      case "paragraph":
        out += `<p>${renderInline((t as Tokens.Paragraph).tokens, opts)}</p>\n`;
        break;
      case "list": {
        const list = t as Tokens.List;
        const tag = list.ordered ? "ol" : "ul";
        const start =
          list.ordered && list.start !== "" && Number(list.start) !== 1
            ? ` start="${Number(list.start)}"`
            : "";
        out += `<${tag}${start}>\n`;
        for (const item of list.items) {
          out += `<li>${renderBlocks(item.tokens, opts, ctx).trim()}</li>\n`;
        }
        out += `</${tag}>\n`;
        break;
      }
      case "code": {
        const code = t as Tokens.Code;
        // The fence's language tag (content-derived) feeds the code-block
        // header treatment in CSS; absent → plain block.
        const lang = (code.lang ?? "").trim().split(/\s+/, 1)[0] ?? "";
        const langAttr = lang ? ` data-lang="${escapeHtml(lang)}"` : "";
        out += `<pre${langAttr}><code>${escapeHtml(code.text)}</code></pre>\n`;
        break;
      }
      case "blockquote":
        out += `<blockquote>\n${renderBlocks((t as Tokens.Blockquote).tokens, opts, ctx)}</blockquote>\n`;
        break;
      case "hr":
        out += "<hr />\n";
        break;
      case "text": {
        // Block-level text appears inside tight list items.
        const tt = t as Tokens.Text;
        out += tt.tokens ? renderInline(tt.tokens, opts) : escapeHtml(tt.text);
        break;
      }
      default:
        out += escapeHtml((t as { raw?: string }).raw ?? "");
    }
  }
  return out;
}

export function renderMarkdown(source: string, opts: RenderOptions): RenderedMarkdown {
  const tokens = new Lexer().lex(source);

  const firstH1 = tokens.find(
    (t): t is Tokens.Heading => t.type === "heading" && (t as Tokens.Heading).depth === 1,
  );
  const firstPara = tokens.find((t): t is Tokens.Paragraph => t.type === "paragraph");

  const ctx: RenderContext = { usedIds: new Set(), sections: [], seenTitle: false };
  const html = renderBlocks(tokens, opts, ctx).trim();
  const words = html
    .replace(/<[^>]+>/g, " ")
    .split(/\s+/)
    .filter(Boolean).length;

  return {
    html,
    title: firstH1 ? plainText(firstH1.tokens) : "",
    firstParagraph: firstPara ? plainText(firstPara.tokens) : "",
    sections: ctx.sections,
    wordCount: words,
  };
}

/** Word-boundary truncation for excerpts; appends an ellipsis when cut. */
export function truncate(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  const cut = text.slice(0, maxLength + 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${cut.slice(0, lastSpace > 0 ? lastSpace : maxLength).trimEnd()}…`;
}
