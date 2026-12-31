import type { ToolSlug } from "@/models/tools";

const PATHS: Record<ToolSlug, string> = {
  "compress-image": "M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4M9 12h6M12 9v6",
  "resize-image": "M4 4h9v9H4zM17 8h3v12H8v-3M13 13l4 4M17 14v3h-3",
  "images-to-pdf": "M3 5h8v7H3zM3 10l2.5-2 3 4M13 8h5l3 3v9H9v-4M12 16h5M15 14l2 2-2 2",
  "pdf-to-images": "M4 3h7l3 3v4M4 3v14h4M12 13h9v8h-9zM12 19l3-3 4 5",
  "compress-pdf": "M5 3h9l5 5v13H5zM14 3v5h5M12 10v3M10.5 12l1.5 1.5 1.5-1.5M12 19v-3M10.5 17l1.5-1.5 1.5 1.5",
};

export function ToolIcon({ slug }: { slug: ToolSlug }) {
  return (
    <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-sunken text-brand">
      <svg viewBox="0 0 24 24" className="size-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={PATHS[slug]} />
      </svg>
    </span>
  );
}
