import { UserError } from "./errors";

/** Parses "1-3, 5" into sorted unique page numbers. An empty string means every page. */
export function parsePageRange(input: string, pageCount: number): number[] {
  const text = input.trim();
  if (!text) return Array.from({ length: pageCount }, (_, i) => i + 1);
  const pages = new Set<number>();
  for (const part of text.split(",").map((p) => p.trim()).filter(Boolean)) {
    const match = /^(\d+)(?:\s*[-–]\s*(\d+))?$/.exec(part);
    if (!match) throw new UserError(`"${part}" is not a page or range. Use a format like 1-3, 5.`);
    const from = Number(match[1]);
    const to = Number(match[2] ?? match[1]);
    if (from < 1 || to < from || to > pageCount) {
      throw new UserError(`"${part}" does not fit this PDF, which has ${pageCount} page${pageCount === 1 ? "" : "s"}.`);
    }
    for (let page = from; page <= to; page++) pages.add(page);
  }
  if (!pages.size) throw new UserError("Enter at least one page number, or leave the box empty for all pages.");
  return [...pages].sort((a, b) => a - b);
}
