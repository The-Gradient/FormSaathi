"use client";

import { useRef, useState } from "react";
import type { ImagesToPdfOptions } from "@/models/pdfOps";
import { callWorker } from "@/models/workerClient";
import { settingWithReset, useBlobUrls, useTask } from "./hooks";

export interface PageItem {
  id: number;
  file: File;
  url: string;
  rotation: number;
}

export function useImagesToPdf() {
  const urls = useBlobUrls();
  const nextId = useRef(1);
  const { state, run, reset } = useTask<{ url: string; size: number; count: number }>();
  const [items, setItems] = useState<PageItem[]>([]);
  const [pageSize, setPageSize] = useState<ImagesToPdfOptions["pageSize"]>("a4");
  const [margin, setMargin] = useState("5");
  const [quality, setQuality] = useState<ImagesToPdfOptions["quality"]>("standard");
  const [announcement, setAnnouncement] = useState("");
  const setting = settingWithReset(reset);

  function update(next: PageItem[]) {
    reset();
    setItems(next);
  }
  function add(files: File[]) {
    update([...items, ...files.map((file) => ({ id: nextId.current++, file, url: urls.create(file), rotation: 0 }))]);
  }
  function move(index: number, by: -1 | 1) {
    const next = [...items];
    [next[index], next[index + by]] = [next[index + by]!, next[index]!];
    update(next);
    setAnnouncement(`${items[index]!.file.name} is now page ${index + by + 1}`);
  }
  function rotate(item: PageItem) {
    update(items.map((other) => (other === item ? { ...item, rotation: (item.rotation + 90) % 360 } : other)));
  }
  function remove(item: PageItem) {
    urls.revoke(item.url);
    update(items.filter((other) => other !== item));
  }
  function clear() {
    items.forEach((item) => urls.revoke(item.url));
    update([]);
  }
  const start = () =>
    run(async (onProgress, signal) => {
      const blob = await callWorker(
        "pdf", "imagesToPdf",
        [items.map(({ file, rotation }) => ({ file, rotation })), { pageSize, marginMm: Number(margin), quality }],
        { onProgress, signal },
      );
      return { url: urls.create(blob), size: blob.size, count: items.length };
    });

  return {
    items, add, move, rotate, remove, clear, announcement, state, start, cancel: reset,
    pageSize, changePageSize: setting(setPageSize),
    margin, changeMargin: setting(setMargin),
    quality, changeQuality: setting(setQuality),
  };
}
