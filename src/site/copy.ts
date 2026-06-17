/**
 * Parser for `docs/copy.md` — the single source of truth for every visible
 * string on the site (Standing Order 3 in docs/todo/_tasks.md). Nothing in
 * the templates invents prose; it all flows through this module.
 *
 * The parser is deliberately strict: if copy.md's structure drifts from what
 * the templates consume, the build fails loudly instead of shipping a page
 * with missing copy.
 */

export interface CopyLink {
  /** Bracketed label as written in copy.md, e.g. "GitHub". */
  label: string;
  url: string;
}

export interface SelfTile {
  name: string;
  role: string;
  bio: string;
  links: CopyLink[];
}

export interface SiteCopy {
  /** "# subtitle" — the landing-page tagline. */
  subtitle: string;
  /** "# Side-widget Self-tile". */
  selfTile: SelfTile;
  /** "# Tech" — one entry per line. */
  tech: string[];
  /** "# About" — paragraphs, in order. */
  aboutParagraphs: string[];
  /** "# Contact" — the intro line and the bracketed channel labels. */
  contact: {
    intro: string;
    /** Channel labels as written, e.g. ["Email", "LinkedIn"]. */
    channels: string[];
  };
}

/** Split a markdown document into `# heading` → body-text sections. */
function sections(md: string): Map<string, string> {
  const out = new Map<string, string>();
  const parts = md.split(/^#\s+(.+)$/m);
  // parts[0] is any preamble; then [heading, body, heading, body, ...]
  for (let i = 1; i < parts.length; i += 2) {
    const heading = parts[i]!.trim();
    const body = (parts[i + 1] ?? "").trim();
    out.set(heading.toLowerCase(), body);
  }
  return out;
}

function required(map: Map<string, string>, heading: string): string {
  const body = map.get(heading.toLowerCase());
  if (body === undefined || body === "") {
    throw new Error(`docs/copy.md is missing the "# ${heading}" section the site templates need`);
  }
  return body;
}

const LINK_LINE = /^\[(.+?)\]\s*(\S+)?\s*$/;

export function parseCopy(md: string): SiteCopy {
  const map = sections(md);

  // --- subtitle ---
  const subtitle = required(map, "subtitle").replace(/\s+/g, " ").trim();

  // --- self tile ---
  const tileLines = required(map, "Side-widget Self-tile")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== "");
  const links: CopyLink[] = [];
  const proseLines: string[] = [];
  for (const line of tileLines) {
    const m = line.match(LINK_LINE);
    if (m && m[2]) links.push({ label: m[1]!, url: m[2]! });
    else proseLines.push(line);
  }
  if (proseLines.length < 3) {
    throw new Error("docs/copy.md self-tile must carry name, role, and bio lines");
  }
  const selfTile: SelfTile = {
    name: proseLines[0]!,
    role: proseLines[1]!,
    bio: proseLines.slice(2).join(" "),
    links,
  };

  // --- tech ---
  const tech = required(map, "Tech")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== "");

  // --- about ---
  const aboutParagraphs = required(map, "About")
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter((p) => p !== "");

  // --- contact ---
  const contactLines = required(map, "Contact")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== "");
  const channels: string[] = [];
  const introLines: string[] = [];
  for (const line of contactLines) {
    const m = line.match(LINK_LINE);
    if (m) channels.push(m[1]!);
    else introLines.push(line);
  }
  if (introLines.length === 0 || channels.length === 0) {
    throw new Error("docs/copy.md contact section must carry an intro line and channel labels");
  }

  return {
    subtitle,
    selfTile,
    tech,
    aboutParagraphs,
    contact: { intro: introLines.join(" "), channels },
  };
}
