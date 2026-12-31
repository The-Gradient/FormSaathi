import { UserError } from "./errors";
import { isHeic } from "./imageMetadata";

export type AnyCanvas = OffscreenCanvas | HTMLCanvasElement;
type Context2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
export type Drawable = ImageBitmap | AnyCanvas;

/** iOS Safari refuses canvases above about 16.7 million pixels, and low-end phones run out of memory. */
export const MAX_PIXELS = 16_000_000;

export function createCanvas(width: number, height: number): AnyCanvas {
  if (typeof document === "undefined") return new OffscreenCanvas(width, height);
  return Object.assign(document.createElement("canvas"), { width, height });
}

export function context(canvas: AnyCanvas): Context2D {
  const ctx = canvas.getContext("2d") as Context2D | null;
  if (!ctx) throw new UserError("Your browser ran out of memory. Close other tabs and try again.");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  return ctx;
}

/** Frees the pixel memory now instead of waiting for garbage collection. */
export function release(canvas: AnyCanvas): void {
  canvas.width = 0;
  canvas.height = 0;
}

export async function toBlob(canvas: AnyCanvas, type: string, quality?: number): Promise<Blob> {
  const blob =
    "convertToBlob" in canvas
      ? await canvas.convertToBlob({ type, quality })
      : await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  if (!blob) throw new UserError("Your browser ran out of memory. Close other tabs and try again.");
  return blob;
}

/** Decodes a picture with its EXIF rotation applied. */
export async function decodeImage(file: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file);
  } catch {
    const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    throw new UserError(
      isHeic(head)
        ? "This is an iPhone HEIC photo, which your browser cannot open. Save it as JPG first, then try again."
        : "This file could not be opened as a picture. It may be damaged. Use a JPG, PNG or WebP file.",
    );
  }
}

export interface Placement {
  /** Part of the source to use. */
  sx: number; sy: number; sw: number; sh: number;
  /** Where it lands on the output. */
  dx: number; dy: number; dw: number; dh: number;
}

export type Fit = "cover" | "contain" | "stretch";

export function placeImage(srcW: number, srcH: number, outW: number, outH: number, fit: Fit): Placement {
  const full = { sx: 0, sy: 0, sw: srcW, sh: srcH, dx: 0, dy: 0, dw: outW, dh: outH };
  if (fit === "stretch") return full;
  if (fit === "cover") {
    const scale = Math.max(outW / srcW, outH / srcH);
    const sw = Math.min(srcW, outW / scale);
    const sh = Math.min(srcH, outH / scale);
    return { ...full, sw, sh, sx: (srcW - sw) / 2, sy: (srcH - sh) / 2 };
  }
  const scale = Math.min(outW / srcW, outH / srcH);
  const dw = srcW * scale;
  const dh = srcH * scale;
  return { ...full, dw, dh, dx: (outW - dw) / 2, dy: (outH - dh) / 2 };
}

/** Draws with repeated halving, which keeps thin lines such as signatures sharp when shrinking a lot. */
export function drawScaled(
  source: Drawable, width: number, height: number,
  options: { placement?: Placement; background?: string } = {},
): AnyCanvas {
  const p = options.placement ?? placeImage(source.width, source.height, width, height, "stretch");
  let current: Drawable = source;
  let { sx, sy, sw, sh } = p;
  while (sw > p.dw * 2 && sh > p.dh * 2) {
    const nextW = Math.max(1, Math.round(sw / 2));
    const nextH = Math.max(1, Math.round(sh / 2));
    const step = createCanvas(nextW, nextH);
    context(step).drawImage(current, sx, sy, sw, sh, 0, 0, nextW, nextH);
    if (current !== source) release(current as AnyCanvas);
    current = step;
    [sx, sy, sw, sh] = [0, 0, nextW, nextH];
  }
  const out = createCanvas(width, height);
  const ctx = context(out);
  if (options.background) {
    ctx.fillStyle = options.background;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(current, sx, sy, sw, sh, p.dx, p.dy, p.dw, p.dh);
  if (current !== source) release(current as AnyCanvas);
  return out;
}

/** Returns an encoder that redraws only when the requested size changes. */
export function jpegEncoder(source: Drawable) {
  let canvas: AnyCanvas | null = null;
  return {
    encode: (width: number, height: number, quality: number): Promise<Blob> => {
      if (!canvas || canvas.width !== width || canvas.height !== height) {
        if (canvas) release(canvas);
        canvas = drawScaled(source, width, height, { background: "#ffffff" });
      }
      return toBlob(canvas, "image/jpeg", quality / 100);
    },
    dispose: () => {
      if (canvas) release(canvas);
      canvas = null;
    },
  };
}

export function fitWithinPixels(width: number, height: number, maxPixels = MAX_PIXELS): [number, number] {
  const scale = Math.min(1, Math.sqrt(maxPixels / (width * height)));
  return [Math.max(1, Math.floor(width * scale)), Math.max(1, Math.floor(height * scale))];
}
