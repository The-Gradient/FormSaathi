// Copies the pdf.js worker and its support files into public/ so they are served from our own origin.
import { cp, mkdir, rm } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const source = path.join(root, "node_modules", "pdfjs-dist");
const target = path.join(root, "public", "pdfjs");

await rm(target, { recursive: true, force: true });
await mkdir(target, { recursive: true });
await Promise.all([
  cp(path.join(source, "legacy/build/pdf.worker.min.mjs"), path.join(target, "pdf.worker.min.mjs")),
  cp(path.join(source, "legacy/build/pdf.renderer.min.mjs"), path.join(target, "pdf.renderer.min.mjs")),
  ...["cmaps", "standard_fonts", "wasm", "iccs"].map((dir) =>
    cp(path.join(source, dir), path.join(target, dir), { recursive: true }),
  ),
]);
