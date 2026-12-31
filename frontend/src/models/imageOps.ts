import {
  decodeImage, drawScaled, fitWithinPixels, type Fit, jpegEncoder, MAX_PIXELS, placeImage, release, toBlob,
} from "./canvas";
import { UserError } from "./errors";
import { setJpegDpi, setPngDpi } from "./imageMetadata";
import { encodeToTarget } from "./targetSize";
import { kbRange } from "./units";

export interface ImageResult {
  blob: Blob;
  width: number;
  height: number;
  /** True when the pixel size had to shrink to reach the KB limit. */
  shrunk: boolean;
  /** True when the best possible file is still under the minimum the form asks for. */
  belowMinimum: boolean;
}

export interface CompressOptions {
  maxKb: number;
  minKb?: number;
}

export interface ResizeOptions {
  width: number;
  height: number;
  dpi: number;
  fit: Fit;
  format: "image/jpeg" | "image/png";
  maxKb?: number;
  minKb?: number;
}

export async function compressImage(file: Blob, { maxKb, minKb = 0 }: CompressOptions): Promise<ImageResult> {
  const { minBytes, maxBytes } = kbRange(maxKb, minKb);
  const bitmap = await decodeImage(file);
  const [width, height] = fitWithinPixels(bitmap.width, bitmap.height);
  const encoder = jpegEncoder(bitmap);
  try {
    const best = await encodeToTarget({ width, height, maxBytes, encode: encoder.encode, lockDimensions: false });
    return {
      blob: best.blob,
      width: best.width,
      height: best.height,
      shrunk: best.width < bitmap.width,
      belowMinimum: best.blob.size < minBytes,
    };
  } finally {
    encoder.dispose();
    bitmap.close();
  }
}

export async function resizeImage(file: Blob, options: ResizeOptions): Promise<ImageResult> {
  const { width, height, dpi, fit, format, maxKb, minKb = 0 } = options;
  if (width * height > MAX_PIXELS) {
    throw new UserError("That size is too large for a phone or browser to create. Choose smaller dimensions or a lower DPI.");
  }
  const bitmap = await decodeImage(file);
  const canvas = drawScaled(bitmap, width, height, {
    placement: placeImage(bitmap.width, bitmap.height, width, height, fit),
    background: format === "image/jpeg" || fit === "contain" ? "#ffffff" : undefined,
  });
  bitmap.close();
  try {
    let blob: Blob;
    let minBytes = 0;
    if (format === "image/png") {
      blob = await toBlob(canvas, format);
    } else if (maxKb) {
      const range = kbRange(maxKb, minKb);
      minBytes = range.minBytes;
      // 18 bytes are reserved in case the DPI block has to be added.
      const best = await encodeToTarget({
        width, height, maxBytes: range.maxBytes - 18, lockDimensions: true,
        encode: (_w, _h, quality) => toBlob(canvas, "image/jpeg", quality / 100),
      });
      blob = best.blob;
    } else {
      blob = await toBlob(canvas, format, 0.92);
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const tagged = format === "image/png" ? setPngDpi(bytes, dpi) : setJpegDpi(bytes, dpi);
    blob = new Blob([tagged as BlobPart], { type: format });
    return { blob, width, height, shrunk: false, belowMinimum: blob.size < minBytes };
  } finally {
    release(canvas);
  }
}
