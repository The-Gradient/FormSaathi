"use client";

import { useFilePreview } from "@/controllers/useFilePreview";
import { formatSize } from "@/models/units";
import { Button, Notice } from "./ui";

/** A full-screen look at a finished file. PDFs show one page at a time. */
export function FilePreview({ file, title, onClose }: { file: File; title: string; onClose: () => void }) {
  const { dialog, page, setPage, view } = useFilePreview(file);
  const pageCount = view && "url" in view ? view.pageCount : 1;
  return (
    <dialog
      ref={dialog} onClose={onClose} aria-label={`Preview of ${title}`}
      className="m-auto max-h-[94dvh] w-[min(94vw,56rem)] rounded-2xl border border-line bg-surface p-4 text-ink backdrop:bg-black/60"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-xl font-bold">{title}</h2>
          <p className="text-muted">{file.name}, {formatSize(file.size)}</p>
        </div>
        <Button secondary onClick={() => dialog.current?.close()}>Close</Button>
      </div>
      <div className="mt-4 grid min-h-40 place-items-center overflow-auto rounded-lg bg-sunken p-2">
        {!view && <p role="status">Loading preview…</p>}
        {view && "error" in view && <Notice tone="danger">{view.error}</Notice>}
        {view && "url" in view && (
          // eslint-disable-next-line @next/next/no-img-element -- a local blob URL cannot be optimised
          <img src={view.url} alt={`${title}, page ${page}`} className="max-h-[68dvh] max-w-full bg-white" />
        )}
      </div>
      {pageCount > 1 && (
        <div className="mt-4 flex items-center justify-between gap-3">
          <Button secondary disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</Button>
          <p role="status">Page {page} of {pageCount}</p>
          <Button secondary disabled={page === pageCount} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      )}
    </dialog>
  );
}
