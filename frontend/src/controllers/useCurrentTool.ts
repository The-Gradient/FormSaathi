"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

/** The open page's path, and a ref for the scrolling list that keeps that page's link in view. */
export function useCurrentTool() {
  const pathname = usePathname();
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const link = list.current?.querySelector('[aria-current="page"]');
    if (!list.current || !link) return;
    // Moves only the list. scrollIntoView could also move the page.
    const outer = list.current.getBoundingClientRect();
    const inner = link.getBoundingClientRect();
    list.current.scrollLeft += inner.left + inner.width / 2 - (outer.left + outer.width / 2);
  }, [pathname]);
  return { pathname, list };
}
