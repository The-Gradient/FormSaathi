import type { Metadata } from "next";
import Link from "next/link";
import { getTool, type ToolSlug } from "@/models/tools";

export function toolMetadata(slug: ToolSlug): Metadata {
  const tool = getTool(slug);
  return { title: tool.metaTitle, description: tool.metaDescription };
}

export function ToolPage({ slug, children }: { slug: ToolSlug; children: React.ReactNode }) {
  const tool = getTool(slug);
  return (
    <div className="mx-auto max-w-3xl">
      <Link href="/#tools" className="mt-2 inline-flex min-h-12 items-center text-brand underline underline-offset-4">All tools</Link>
      <h1 className="text-3xl font-bold tracking-tight">{tool.name}</h1>
      <p className="mt-2 text-lg text-muted">{tool.summary}</p>
      <div className="mt-6">{children}</div>
      <p className="mt-4 text-sm text-muted">Your files are processed on this device. They are not uploaded.</p>
      <section className="mt-12">
        <h2 className="text-xl font-bold">How it works</h2>
        <ol className="mt-3 list-decimal space-y-2 pl-6 marker:font-semibold">
          {tool.steps.map((step) => <li key={step}>{step}</li>)}
        </ol>
      </section>
      <section className="mt-10">
        <h2 className="text-xl font-bold">Common questions</h2>
        <div className="mt-3 divide-y divide-line border-y border-line">
          {tool.faqs.map(({ question, answer }) => (
            <details key={question} className="group">
              <summary className="flex min-h-12 items-center py-3 font-medium">{question}</summary>
              <p className="pb-4 text-muted">{answer}</p>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}
