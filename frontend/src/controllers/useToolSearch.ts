"use client";

import { useEffect, useRef, useState } from "react";
import { searchTools, searchWords } from "@/models/tools";

export function useToolSearch() {
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  // Keeps anything typed before the page's scripts were ready.
  useEffect(() => {
    const early = input.current?.value;
    if (early) setQuery(early);
  }, []);
  return { input, query, setQuery, searching: searchWords(query).length > 0, matches: searchTools(query) };
}
