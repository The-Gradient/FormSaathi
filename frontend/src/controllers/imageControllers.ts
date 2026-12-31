"use client";

import { useState } from "react";
import type { Fit } from "@/models/canvas";
import { UserError } from "@/models/errors";
import { type ImageSource, readLimits, readSize, unreadableImageMessage } from "@/models/imageInput";
import type { ImageResult } from "@/models/imageOps";
import { baseName, fromPixels, toPixels, type Unit } from "@/models/units";
import { callWorker } from "@/models/workerClient";
import { settingWithReset, useBlobUrls, useTask } from "./hooks";

export type ImageOutput = ImageResult & { url: string; name: string };

function useImageSource(clearResult: () => void) {
  const urls = useBlobUrls();
  const [source, setSource] = useState<ImageSource | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function choose(file: File) {
    clearResult();
    setError(null);
    const url = urls.create(file);
    const size = await readSize(url);
    if (!size) {
      urls.revoke(url);
      setSource(null);
      setError(unreadableImageMessage(file));
      return null;
    }
    setSource((previous) => {
      urls.revoke(previous?.url);
      return { file, url, ...size };
    });
    return size;
  }

  function clear() {
    clearResult();
    urls.revoke(source?.url);
    setSource(null);
    setError(null);
  }
  return { source, error, choose, clear, urls };
}

export function useCompressImage() {
  const { state, run, reset } = useTask<ImageOutput>();
  const { source, error, choose, clear, urls } = useImageSource(reset);
  const [maxKb, setMaxKb] = useState("50");
  const [minKb, setMinKb] = useState("");
  const setting = settingWithReset(reset);

  async function start() {
    if (!source) return;
    const { file } = source;
    await run(async (onProgress, signal) => {
      const limits = readLimits(maxKb, minKb);
      if (!limits.maxKb) throw new UserError("Enter the maximum size in KB.");
      const result = await callWorker("image", "compressImage", [file, { maxKb: limits.maxKb, minKb: limits.minKb }], { onProgress, signal });
      return { ...result, url: urls.create(result.blob), name: `${baseName(file.name)}-${limits.maxKb}kb.jpg` };
    });
  }

  return {
    source, error, choose, clear, state, start, cancel: reset,
    maxKb, changeMaxKb: setting(setMaxKb),
    minKb, changeMinKb: setting(setMinKb),
  };
}

export function useResizeImage() {
  const { state, run, reset } = useTask<ImageOutput>();
  const { source, error, choose: chooseSource, clear, urls } = useImageSource(reset);
  const [unit, setUnit] = useState<Unit>("px");
  const [width, setWidth] = useState("");
  const [height, setHeight] = useState("");
  const [dpi, setDpi] = useState("200");
  const [keepShape, setKeepShape] = useState(true);
  const [fit, setFit] = useState<Fit>("cover");
  const [format, setFormat] = useState<"image/jpeg" | "image/png">("image/jpeg");
  const [maxKb, setMaxKb] = useState("");
  const [minKb, setMinKb] = useState("");
  const setting = settingWithReset(reset);

  const dpiNumber = Number(dpi) || 0;
  const outWidth = toPixels(Number(width), unit, dpiNumber);
  const outHeight = toPixels(Number(height), unit, dpiNumber);
  const validSize = outWidth >= 1 && outHeight >= 1;
  const shapeDiffers =
    source !== null && validSize && Math.abs(outWidth / outHeight / (source.width / source.height) - 1) > 0.02;
  const round = (value: number) => String(unit === "px" ? Math.round(value) : Math.round(value * 100) / 100);

  async function choose(file: File) {
    const size = await chooseSource(file);
    if (!size) return;
    setUnit("px");
    setWidth(String(size.width));
    setHeight(String(size.height));
  }
  function changeWidth(value: string) {
    reset();
    setWidth(value);
    if (source && keepShape && Number(value) > 0) setHeight(round((Number(value) * source.height) / source.width));
  }
  function changeHeight(value: string) {
    reset();
    setHeight(value);
    if (source && keepShape && Number(value) > 0) setWidth(round((Number(value) * source.width) / source.height));
  }
  function changeUnit(next: Unit) {
    reset();
    if (validSize && dpiNumber > 0) {
      setWidth(String(fromPixels(outWidth, next, dpiNumber)));
      setHeight(String(fromPixels(outHeight, next, dpiNumber)));
    }
    setUnit(next);
  }

  async function start() {
    if (!source) return;
    const { file } = source;
    await run(async (onProgress, signal) => {
      if (!(dpiNumber >= 30 && dpiNumber <= 1200)) throw new UserError("Enter a DPI between 30 and 1200.");
      if (!validSize) throw new UserError("Enter a width and height greater than zero.");
      const limits = format === "image/jpeg" ? readLimits(maxKb, minKb) : {};
      const result = await callWorker(
        "image", "resizeImage",
        [file, { width: outWidth, height: outHeight, dpi: Math.round(dpiNumber), fit: shapeDiffers ? fit : "stretch", format, ...limits }],
        { onProgress, signal },
      );
      const extension = format === "image/png" ? "png" : "jpg";
      return { ...result, url: urls.create(result.blob), name: `${baseName(file.name)}-${outWidth}x${outHeight}.${extension}` };
    });
  }

  return {
    source, error, choose, clear, state, start, cancel: reset,
    outWidth, outHeight, validSize, shapeDiffers,
    unit, changeUnit, width, changeWidth, height, changeHeight,
    keepShape, setKeepShape,
    dpi, changeDpi: setting(setDpi),
    fit, changeFit: setting(setFit),
    format, changeFormat: setting(setFormat),
    maxKb, changeMaxKb: setting(setMaxKb),
    minKb, changeMinKb: setting(setMinKb),
  };
}
