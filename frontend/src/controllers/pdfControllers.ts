"use client";

import { useState } from "react";
import { UserError } from "@/models/errors";
import type { CompressLevel } from "@/models/pdfOps";
import { compressPdf, compressPdfToTarget, type CompressPdfResult, pdfPreview, pdfToImages, type PdfToImagesOptions } from "@/models/pdfTools";
import { settingWithReset, useBlobUrls, useTask } from "./hooks";

export interface PdfSource {
  file: File;
  pageCount: number;
  thumbnailUrl: string;
}

function usePdfSource(clearResult: () => void) {
  const urls = useBlobUrls();
  const opening = useTask<PdfSource>();
  const source = opening.state.status === "done" ? opening.state.result : null;
  return {
    urls,
    source,
    openingState: opening.state,
    cancelOpening: opening.reset,
    choose: (file: File) => {
      clearResult();
      void opening.run(async () => {
        const { pageCount, thumbnail } = await pdfPreview(file);
        return { file, pageCount, thumbnailUrl: urls.create(thumbnail) };
      });
    },
    clear: () => {
      clearResult();
      urls.revoke(source?.thumbnailUrl);
      opening.reset();
    },
  };
}

export function usePdfToImages() {
  const { state, run, reset } = useTask<{ url: string; name: string; size: number; count: number }>();
  const { source, openingState, cancelOpening, choose, clear, urls } = usePdfSource(reset);
  const [format, setFormat] = useState<PdfToImagesOptions["format"]>("image/jpeg");
  const [dpi, setDpi] = useState("150");
  const [pages, setPages] = useState("");
  const setting = settingWithReset(reset);

  async function start() {
    if (!source) return;
    await run(async (onProgress, signal) => {
      const { download, count } = await pdfToImages(source.file, { format, dpi: Number(dpi), pages }, onProgress, signal);
      return { url: urls.create(download.blob), name: download.name, size: download.blob.size, count };
    });
  }

  return {
    source, openingState, cancelOpening, choose, clear, state, start, cancel: reset,
    format, changeFormat: setting(setFormat),
    dpi, changeDpi: setting(setDpi),
    pages, changePages: setting(setPages),
  };
}

export function useCompressPdf() {
  const { state, run, reset } = useTask<CompressPdfResult & { url: string }>();
  const { source, openingState, cancelOpening, choose, clear, urls } = usePdfSource(reset);
  const [mode, setMode] = useState<"level" | "target">("level");
  const [level, setLevel] = useState<CompressLevel>("balanced");
  const [maxKb, setMaxKb] = useState("200");
  const setting = settingWithReset(reset);

  async function start() {
    if (!source) return;
    await run(async (onProgress, signal) => {
      let result: CompressPdfResult;
      if (mode === "level") {
        result = await compressPdf(source.file, level, onProgress, signal);
      } else {
        if (!(Number(maxKb) >= 5)) throw new UserError("Enter a maximum size of at least 5 KB.");
        result = await compressPdfToTarget(source.file, Number(maxKb), onProgress, signal);
      }
      return { ...result, url: urls.create(result.blob) };
    });
  }

  return {
    source, openingState, cancelOpening, choose, clear, state, start, cancel: reset,
    mode, changeMode: setting(setMode),
    level, changeLevel: setting(setLevel),
    maxKb, changeMaxKb: setting(setMaxKb),
  };
}
