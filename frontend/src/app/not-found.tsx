import Link from "next/link";

export default function NotFound() {
  return (
    <div className="py-16">
      <h1 className="text-3xl font-bold">Page not found</h1>
      <p className="mt-3 text-muted">The link may be old or mistyped.</p>
      <Link href="/" className="mt-6 inline-flex min-h-12 items-center rounded-xl bg-brand px-6 font-semibold text-on-brand">
        See all tools
      </Link>
    </div>
  );
}
