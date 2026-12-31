// Next.js 16 on Windows exports page-prefetch files as "__next.page/__PAGE__.txt", but the browser asks for
// "__next.page.__PAGE__.txt". This renames them. On Linux the names are already right and nothing changes.
import { readdir, rename, rmdir } from "node:fs/promises";
import path from "node:path";

async function flatten(directory, prefix, destination) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const from = path.join(directory, entry.name);
    const name = `${prefix}.${entry.name}`;
    if (entry.isDirectory()) await flatten(from, name, destination);
    else await rename(from, path.join(destination, name));
  }
  await rmdir(directory);
}

async function visit(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const child = path.join(directory, entry.name);
    if (entry.name.startsWith("__next.")) await flatten(child, entry.name, directory);
    else await visit(child);
  }
}

await visit(path.resolve(import.meta.dirname, "..", "out"));
