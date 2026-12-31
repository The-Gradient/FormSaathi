import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { ThemeToggle } from "@/views/ThemeToggle";
import { ToolNav } from "@/views/ToolNav";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "FormSaathi: photo, signature and PDF tools for application forms", template: "%s | FormSaathi" },
  description:
    "Free tools for Indian students and exam aspirants to prepare photos, signatures and PDFs for online application forms. No login and no watermark.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

// Runs before the first paint so the page does not flash in the wrong theme.
const themeScript = `try{var t=localStorage.getItem("theme")}catch(e){}
document.documentElement.dataset.theme=t||(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light")`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" data-theme="light" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="flex min-h-dvh flex-col">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-10 focus:rounded-lg focus:bg-surface focus:p-3">
          Skip to content
        </a>
        <header className="border-b border-line bg-surface">
          <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-2">
            <Link href="/" className="flex min-h-12 items-center gap-2 text-lg font-bold">
              <svg viewBox="0 0 32 32" className="size-8" aria-hidden="true">
                <rect x="3" y="3" width="26" height="26" rx="8" className="fill-brand" />
                <path d="M10 11h12M10 16h5" className="stroke-on-brand" strokeWidth="2.5" strokeLinecap="round" />
                <path d="m14 21 3 3 6-7" className="stroke-on-brand" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" fill="none" />
              </svg>
              FormSaathi
            </Link>
            <ThemeToggle />
          </div>
          <ToolNav />
        </header>
        <main id="main" className="mx-auto w-full max-w-5xl flex-1 px-4 pb-16">{children}</main>
        <footer className="border-t border-line bg-surface">
          <div className="mx-auto max-w-5xl space-y-2 px-4 py-6 text-sm text-muted">
            <p>
              FormSaathi is an independent website. It is not connected to, approved by or run by any government body,
              exam authority or recruitment board.
            </p>
            <p>Always check the size and format rules in the official notification before you submit a form.</p>
          </div>
        </footer>
      </body>
    </html>
  );
}
