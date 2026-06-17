/**
 * The one local application server (AD-4 in docs/todo/_tasks.md).
 *
 * This single server is the dev server, the integration-test target, and the
 * smoke-test target. It serves the built static `dist/` and mounts the
 * Lambda-shaped counter handler (src/counter/handler.ts) at /api/hits
 * (AD-1). Production never runs this file: CloudFront+S3 serve the static
 * site and the Lambda runs the same counter handler — this server exists so
 * integration tests exercise the real thing.
 *
 * Phase 2 contract notes honored here:
 *   - REDIS_URL is resolved at app creation (createApp), never at module
 *     import, so test apps booted under a mutated environment see it.
 *   - Static pages never depend on Redis; a counter outage cannot affect them.
 *   - Unknown paths get the built 404 page (no internals leaked).
 */
import path from "node:path";
import { createCounterHandler, type CounterHandler } from "../counter/handler.ts";
import { HITS_PATH } from "../site/templates.ts";

export interface AppOptions {
  /** Port to bind. Use 0 for an ephemeral OS-assigned port (tests do this). */
  port?: number;
  /** Directory of the built site (defaults to <repo>/dist). */
  distDir?: string;
  /** Redis connection string (defaults to env REDIS_URL at creation time). */
  redisUrl?: string;
  /**
   * CloudFront origin-verify secret (AD-1). Production injects it via the
   * Lambda; the local dev server leaves it unset so the counter is reachable
   * without the header. The integration suite sets it explicitly to exercise
   * the gate.
   */
  originVerifySecret?: string;
}

interface RequestIpSource {
  requestIP?(req: Request): { address: string } | null;
}

export interface App {
  fetch(req: Request, server?: RequestIpSource): Promise<Response>;
  /** Releases held resources (the counter's Redis connection). */
  close(): void;
}

/**
 * Candidate dist-relative file paths for a URL pathname. Conventional static
 * shapes: exact file, `<path>.html`, `<path>/index.html`.
 */
function candidatePaths(pathname: string): string[] {
  const trimmed = pathname.replace(/^\/+/, "");
  if (trimmed === "") return ["index.html"];
  const candidates: string[] = [];
  if (trimmed.endsWith("/")) {
    candidates.push(`${trimmed}index.html`);
  } else {
    candidates.push(trimmed, `${trimmed}.html`, `${trimmed}/index.html`);
  }
  return candidates;
}

export function createApp(options: Omit<AppOptions, "port"> = {}): App {
  const distDir = path.resolve(
    options.distDir ?? path.join(import.meta.dir, "..", "..", "dist"),
  );
  // Resolved NOW, at app creation — never at module import (Phase 2 contract).
  const redisUrl = options.redisUrl ?? process.env.REDIS_URL ?? "redis://localhost:6379";
  const counter: CounterHandler = createCounterHandler({
    redisUrl,
    originVerifySecret: options.originVerifySecret,
  });

  async function notFound(): Promise<Response> {
    const page = Bun.file(path.join(distDir, "404.html"));
    if (await page.exists()) {
      return new Response(page, {
        status: 404,
        headers: { "content-type": "text/html;charset=utf-8" },
      });
    }
    return new Response("Not Found", {
      status: 404,
      headers: { "content-type": "text/plain;charset=utf-8" },
    });
  }

  async function serveStatic(req: Request, url: URL): Promise<Response> {
    if (req.method !== "GET" && req.method !== "HEAD") {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: { "content-type": "text/plain;charset=utf-8", allow: "GET, HEAD" },
      });
    }

    let pathname: string;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      return notFound();
    }

    for (const candidate of candidatePaths(pathname)) {
      const resolved = path.resolve(distDir, candidate);
      // Traversal guard: only files inside dist/ are ever servable.
      if (resolved !== distDir && !resolved.startsWith(distDir + path.sep)) continue;
      const file = Bun.file(resolved);
      if (!(await file.exists())) continue;
      if (req.method === "HEAD") {
        return new Response(null, {
          headers: { "content-type": file.type, "content-length": String(file.size) },
        });
      }
      return new Response(file, { headers: { "content-type": file.type } });
    }
    return notFound();
  }

  return {
    async fetch(req: Request, server?: RequestIpSource): Promise<Response> {
      const url = new URL(req.url);

      if (url.pathname === HITS_PATH) {
        const headers: Record<string, string> = {};
        req.headers.forEach((value, key) => {
          headers[key.toLowerCase()] = value;
        });
        const hasBody = req.method !== "GET" && req.method !== "HEAD";
        const result = await counter.handle({
          method: req.method,
          headers,
          body: hasBody ? await req.text() : null,
          sourceIp: server?.requestIP?.(req)?.address ?? null,
        });
        return new Response(result.body, { status: result.statusCode, headers: result.headers });
      }

      return serveStatic(req, url);
    },
    close() {
      counter.close();
    },
  };
}

/** Starts the real HTTP server and returns the Bun server handle. */
export function startServer(options: AppOptions = {}): ReturnType<typeof Bun.serve> {
  const app = createApp(options);
  return Bun.serve({
    port: options.port ?? Number(process.env.PORT ?? 3000),
    fetch(req, server) {
      return app.fetch(req, server);
    },
  });
}
