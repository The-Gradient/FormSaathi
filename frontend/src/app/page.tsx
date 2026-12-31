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
        <a href="#tools" className="mt-6 inline-flex min-h-14 w-full items-center justify-center rounded-xl bg-brand px-8 text-lg font-semibold text-on-brand hover:bg-brand-strong sm:w-auto">
          Prepare my files
        </a>
        <p className="mt-4 text-sm text-muted">Your files are processed on this device. They are not uploaded.</p>
      </section>
      <ToolFinder />
    </>
  );
}
