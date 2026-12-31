"use client";

import { useEffect, useRef, useState } from "react";
import { isPdf } from "@/models/agentTools";
import { toUserMessage } from "@/models/errors";
import { pdfPagePreview } from "@/models/pdfTools";
import { useBlobUrls } from "./hooks";

type View = { url: string; pageCount: number } | { error: string };

/** Loads one page of a file for the preview window. */
export function useFilePreview(file: File) {
  const { create, revoke } = useBlobUrls();
  const dialog = useRef<HTMLDialogElement>(null);
  const [page, setPage] = useState(1);
  const [view, setView] = useState<View | null>(null);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  useEffect(() => {
    let current = true;
    let url: string | undefined;
    const load = isPdf(file) ? pdfPagePreview(file, page) : Promise.resolve({ pageCount: 1, image: file });
    load.then(
      ({ pageCount, image }) => {
        if (!current) return;
        url = create(image);
        setView({ url, pageCount });
      },
      (error) => { if (current) setView({ error: toUserMessage(error) }); },
    );
    return () => {
      current = false;
      revoke(url);
    };
  }, [file, page, create, revoke]);

  return { dialog, page, setPage, view };
}
