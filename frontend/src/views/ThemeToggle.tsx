"use client";

import { toggleTheme } from "@/controllers/toggleTheme";

export function ThemeToggle() {
  return (
    <button type="button" onClick={toggleTheme} aria-label="Switch between light and dark mode" className="grid size-12 place-items-center rounded-xl hover:bg-sunken">
      <svg viewBox="0 0 24 24" className="size-6 dark:hidden" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
        <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z" />
      </svg>
      <svg viewBox="0 0 24 24" className="hidden size-6 dark:block" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
      </svg>
    </button>
  );
}
