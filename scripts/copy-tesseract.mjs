// Puts the receipt scanner's files in public/tesseract/, so scanning runs from this site and not from a public CDN.
// The three .wasm.js files are the same engine for different phones; a phone only downloads the one it can run.
import { copyFileSync, mkdirSync } from "node:fs";
import { basename } from "node:path";

mkdirSync("public/tesseract", { recursive: true });
for (const f of [
  "tesseract.js/dist/worker.min.js",
  "tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js",
  "tesseract.js-core/tesseract-core-simd-lstm.wasm.js",
  "tesseract.js-core/tesseract-core-lstm.wasm.js",
  "@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz",
]) copyFileSync(`node_modules/${f}`, `public/tesseract/${basename(f)}`);
