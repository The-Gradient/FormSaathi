// Serves the exported site locally with the same URL rules and security policy as nginx.conf.
import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import http from "node:http";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..", "out");
const port = Number(process.env.PORT ?? 3000);
const nginx = await readFile(path.resolve(import.meta.dirname, "..", "nginx.conf"), "utf8");
const csp = nginx.match(/Content-Security-Policy "([^"]+)"/)?.[1];
// Where to forward /api/ requests, as nginx does. Without it, only the browser tools work.
const api = process.env.API_URL;
if (!csp) throw new Error("Content-Security-Policy not found in nginx.conf");

const types = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript",
  ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".wasm": "application/wasm",
  ".txt": "text/plain; charset=utf-8", ".woff2": "font/woff2", ".ico": "image/x-icon",
};

async function resolveFile(urlPath) {
  const clean = path.normalize(decodeURIComponent(urlPath)).replace(/^([/\\])+/, "");
  for (const name of clean ? [clean, `${clean}.html`] : ["index.html"]) {
    const file = path.join(root, name);
    if (file.startsWith(root + path.sep) && (await stat(file).catch(() => null))?.isFile()) return file;
  }
  return null;
}

function forward(req, res) {
  const unavailable = () => {
    if (!res.headersSent) res.writeHead(502, { "Content-Type": "application/json" });
    res.end("{}");
  };
  if (!api) return unavailable();
  const upstream = http.request(new URL(req.url, api), { method: req.method, headers: req.headers }, (answer) => {
    res.writeHead(answer.statusCode, answer.headers);
    answer.pipe(res);
  });
  upstream.on("error", unavailable);
  req.pipe(upstream);
}

http
  .createServer(async (req, res) => {
    if (req.url?.startsWith("/api/")) return forward(req, res);
    const file = await resolveFile(new URL(req.url ?? "/", "http://localhost").pathname).catch(() => null);
    const served = file ?? path.join(root, "404.html");
    res.writeHead(file ? 200 : 404, {
      "Content-Type": types[path.extname(served)] ?? "application/octet-stream",
      "Content-Security-Policy": csp,
      "X-Content-Type-Options": "nosniff",
    });
    createReadStream(served).pipe(res);
  })
  .listen(port, () => console.log(`Serving ${root} on http://localhost:${port}`));
