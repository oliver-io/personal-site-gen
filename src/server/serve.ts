/**
 * Local dev entrypoint: `bun run serve`.
 * Binds the one local application server (AD-4) on PORT (default 3000).
 */
import { startServer } from "./app.ts";

const server = startServer();
console.log(`local app server listening at ${server.url} (serving dist/ + /api/hits — run \`bun run build\` first)`);
