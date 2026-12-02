// Copies the service worker into public/ with this build's id, so each deploy gets its own cache.
import { readFileSync, writeFileSync } from "node:fs";
const id = (process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.GITHUB_SHA ?? String(Date.now())).slice(0, 8);
writeFileSync("public/sw.js", readFileSync("sw/sw.template.js", "utf8").replaceAll("__BUILD__", id));
