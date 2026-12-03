// Checks every supabase.rpc("name", { args }) call in the app against the functions the migrations really create.
// Catches a mistyped function name or argument before it becomes a failed tap on a phone.
// Usage: node scripts/check-rpc.mjs <file with lines "function_name|{arg,arg}" from pg_proc>
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const known = new Map(); // function name -> every argument name any version accepts
for (const line of readFileSync(process.argv[2], "utf8").split("\n").filter(Boolean)) {
  const [name, args] = line.split("|");
  const set = known.get(name) ?? new Set();
  for (const a of args.replace(/[{}]/g, "").split(",").filter(Boolean)) set.add(a);
  known.set(name, set);
}

const files = [];
const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (f === "node_modules" || f.startsWith(".")) continue; if (statSync(p).isDirectory()) walk(p); else if (/\.(ts|tsx)$/.test(f) && !/\.test\./.test(f)) files.push(p); } };
walk("app"); walk("lib");

let bad = 0, checked = 0;
for (const f of files) {
  const src = readFileSync(f, "utf8");
  for (const m of src.matchAll(/\.rpc\(\s*"([a-z_0-9]+)"\s*(?:,\s*\{([^}]*)\})?/g)) {
    checked++;
    const [, name, body = ""] = m;
    const accepted = known.get(name);
    if (!accepted) { console.error(`${f}: rpc "${name}" does not exist in the database`); bad++; continue; }
    // top-level keys only: "p_a: x, p_b, ...rest" -> p_a, p_b
    for (const part of body.split(/,(?![^([]*[)\]])/)) {
      const key = part.trim().match(/^([a-z_][a-z_0-9]*)\s*(?::|$)/i)?.[1];
      if (key && !accepted.has(key)) { console.error(`${f}: rpc "${name}" has no argument "${key}" (it takes: ${[...accepted].join(", ")})`); bad++; }
    }
  }
}
if (bad) process.exit(1);
console.log(`rpc check: ${checked} calls match the database`);
