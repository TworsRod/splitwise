// Fails the build when the app's JavaScript grows past a budget (gzipped, all pages together), so a heavy library can't sneak in.
// Raise BUDGET_KB on purpose, in the same change that adds the weight.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join } from "node:path";

const BUDGET_KB = Number(process.env.BUDGET_KB ?? 0) || 400;
const dir = ".next/static/chunks";
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
const files = walk(dir).filter((f) => f.endsWith(".js"));
const kb = files.reduce((a, f) => a + gzipSync(readFileSync(f)).length, 0) / 1024;
console.log(`JavaScript, gzipped: ${kb.toFixed(0)} KB in ${files.length} files (budget ${BUDGET_KB} KB)`);
if (kb > BUDGET_KB) { console.error("Over budget. Check what was added, or raise BUDGET_KB deliberately."); process.exit(1); }
