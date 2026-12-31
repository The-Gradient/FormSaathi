"use client";

import Link from "next/link";
import { useCurrentTool } from "@/controllers/useCurrentTool";
import { TOOLS } from "@/models/tools";

export function ToolNav() {
  const { pathname, list } = useCurrentTool();
  const links = [{ slug: "form-agent", name: "Form Agent" }, ...TOOLS];
  return (
    <nav aria-label="Tools" className="border-t border-line">
      <ul ref={list} className="mx-auto flex max-w-5xl overflow-x-auto px-1">
        {links.map(({ slug, name }) => (
          <li key={slug} className="shrink-0">
            <Link
              href={`/${slug}`}
              aria-current={pathname === `/${slug}` ? "page" : undefined}
              className="flex min-h-12 items-center border-b-2 border-transparent px-3 font-medium whitespace-nowrap text-muted -outline-offset-3 hover:text-brand aria-[current=page]:border-brand aria-[current=page]:text-brand"
            >
              {name}
              {slug === "form-agent" && <span className="ml-2 rounded-md bg-brand px-1.5 text-sm font-semibold text-on-brand">AI</span>}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
