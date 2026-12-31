import Link from "next/link";
import { ToolFinder } from "@/views/ToolFinder";

export default function Home() {
  return (
    <>
      <section className="py-10 sm:py-16">
        <h1 className="max-w-2xl text-3xl font-bold tracking-tight sm:text-5xl">
          Get your photo, signature and PDFs ready for any form
        </h1>
        <p className="mt-4 max-w-xl text-lg text-muted">
          Match the KB limit, dimensions and format your application asks for. No login, no payment, no watermark.
        </p>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <a href="#tools" className="inline-flex min-h-14 items-center justify-center rounded-xl bg-brand px-8 text-lg font-semibold text-on-brand hover:bg-brand-strong">
            Prepare my files
          </a>
          <Link href="/form-agent" className="inline-flex min-h-14 items-center justify-center rounded-xl border border-control bg-surface px-8 text-lg font-semibold hover:bg-sunken">
            Start from a notification
          </Link>
        </div>
        <p className="mt-4 text-sm text-muted">Your photos and documents are processed on this device. They are not uploaded.</p>
      </section>
      <ToolFinder />
    </>
  );
}
