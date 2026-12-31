"use client";

import Link from "next/link";
import { useToolSearch } from "@/controllers/useToolSearch";
import { ToolIcon } from "./ToolIcon";

const GROUPS = [
  { id: "image", title: "Photo and signature" },
  { id: "pdf", title: "PDF" },
] as const;

export function ToolFinder() {
  const { input, query, setQuery, searching, matches } = useToolSearch();
  return (
    <section id="tools" aria-labelledby="tools-title" className="scroll-mt-4">
      <h2 id="tools-title" className="text-2xl font-bold">Tools</h2>
      <label className="mt-4 block max-w-xl">
        <span className="font-medium">Search tools</span>
        <input
          ref={input} type="search" value={query} onChange={(event) => setQuery(event.target.value)}
          placeholder="For example, 50kb or pdf to jpg"
          className="mt-1 min-h-12 w-full rounded-xl border border-control bg-surface px-4 text-base placeholder:text-muted"
        />
      </label>
      <p role="status" className={matches.length ? "sr-only" : "mt-4 text-muted"}>
        {matches.length ? (searching ? `${matches.length} tools found` : "") : "No tool matches that search. Try a shorter word, such as pdf or photo."}
      </p>
      {GROUPS.map(({ id, title }) => {
        const tools = matches.filter((tool) => tool.group === id);
        if (!tools.length) return null;
        return (
          <div key={id} className="mt-8">
            <h3 className="font-semibold text-muted">{title}</h3>
            <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {tools.map((tool) => (
                <li key={tool.slug}>
                  <Link href={`/${tool.slug}`} className="flex h-full items-start gap-4 rounded-2xl border border-line bg-surface p-4 hover:border-brand">
                    <ToolIcon slug={tool.slug} />
                    <span>
                      <span className="block text-lg font-semibold">{tool.name}</span>
                      <span className="mt-1 block text-muted">{tool.summary}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}
