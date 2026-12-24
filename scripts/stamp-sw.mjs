// Copies the service worker into public/ with this build's id, so each deploy gets its own cache.
// The scanner's cache is named after the scanner's own versions instead, so its big files survive deploys.
import { readFileSync, writeFileSync } from "node:fs";
const id = (process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.GITHUB_SHA ?? String(Date.now())).slice(0, 8);
const scanner = ["tesseract.js", "tesseract.js-core", "@tesseract.js-data/eng"].map((p) => JSON.parse(readFileSync(`node_modules/${p}/package.json`, "utf8")).version).join("-");
writeFileSync("public/sw.js", readFileSync("sw/sw.template.js", "utf8").replaceAll("__BUILD__", id).replaceAll("__SCANNER__", scanner));
