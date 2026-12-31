/** Switches between light and dark mode and remembers the choice. */
export function toggleTheme(): void {
  const root = document.documentElement;
  const next = root.dataset.theme === "dark" ? "light" : "dark";
  root.dataset.theme = next;
  try {
    localStorage.setItem("theme", next);
  } catch {
    // Private browsing may block storage. The theme still changes for this visit.
  }
}
