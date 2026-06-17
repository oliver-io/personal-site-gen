/**
 * Test preload (wired via bunfig.toml [test].preload).
 *
 * The integration suite asserts on the BUILT site served by the real server
 * (AD-4), so `bun test` must always exercise a fresh build artifact — a stale
 * or missing dist/ would make failures lie about product behavior. Building
 * here keeps `bun test` a one-command truth, exactly like production assembly.
 */
import { build } from "../scripts/build.ts";

const result = await build();
console.log(`[preload] built ${result.files.length} files into dist/ before the suite`);
