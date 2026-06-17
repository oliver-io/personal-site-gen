/**
 * Redis/Valkey reachability check: `bun run redis:check`.
 *
 * Connects with Bun's built-in Redis client using REDIS_URL from the
 * environment (Bun auto-loads `.env`; see `.env.example`). Exits nonzero if
 * the store is unreachable. Also reports loaded server modules so bloom-filter
 * availability (AD-2) is visible at a glance.
 */
import { RedisClient } from "bun";

const url = process.env.REDIS_URL ?? "redis://localhost:6379";
const client = new RedisClient(url, { connectionTimeout: 5_000 });

try {
  const pong = await client.send("PING", []);
  console.log(`redis:check ok — ${url} replied ${String(pong)}`);
  const modules = (await client.send("MODULE", ["LIST"])) as unknown;
  console.log("server modules:", JSON.stringify(modules));
} catch (error) {
  console.error(`redis:check FAILED — could not reach ${url}`);
  console.error(error);
  process.exit(1);
} finally {
  client.close();
}
