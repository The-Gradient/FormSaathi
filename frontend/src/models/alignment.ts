/** Finds and fixes tilted or loosely framed writing, such as signatures and scanned pages. */
import { type AnyCanvas, context, createCanvas, decodeImage, drawScaled, fitWithinPixels, release, toBlob } from "./canvas";
import { UserError } from "./errors";

export interface InkMap {
  width: number;
  height: number;
  /** 1 where there is writing, 0 where there is paper. */
  ink: Uint8Array;
}

export interface Alignment {
  width: number;
  height: number;
  /** Clockwise tilt of the writing. Missing when the picture does not look like writing on paper. */
  tiltDegrees?: number;
  blankMarginPercent?: number;
}

const MAX_TILT = 15;
const JPEG_QUALITY = 0.95;

/** Separates dark writing from lighter paper. Returns null for ordinary photos. */
export function findInk(pixels: Uint8ClampedArray, width: number, height: number): InkMap | null {
  const count = width * height;
  const grey = new Uint8Array(count);
  const histogram = new Uint32Array(256);
  for (let i = 0; i < count; i++) {
    grey[i] = (pixels[i * 4]! * 299 + pixels[i * 4 + 1]! * 587 + pixels[i * 4 + 2]! * 114) / 1000;
    histogram[grey[i]!]!++;
  }
  let paper = 0;
  for (let level = 0, seen = 0; level < 256 && seen < count / 2; level++) {
    seen += histogram[level]!;
    paper = level;
  }
  const limit = paper - 50;
  if (paper < 120) return null;
  const ink = new Uint8Array(count);
  let marks = 0;
  for (let i = 0; i < count; i++) {
    if (grey[i]! < limit) {
      ink[i] = 1;
      marks++;
    }
  }
  const share = marks / count;
  return share > 0.0005 && share < 0.25 ? { width, height, ink } : null;
}

/** Level lines of writing give rows that are either full or empty, so the best angle has the sharpest rows. */
export function findTilt({ width, height, ink }: InkMap): number {
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < ink.length; i++) {
    if (!ink[i]) continue;
    xs.push((i % width) - width / 2);
    ys.push(Math.floor(i / width) - height / 2);
  }
  const reach = Math.ceil(Math.hypot(width, height) / 2) + 1;
  const sharpness = (degrees: number) => {
    const sin = Math.sin((degrees * Math.PI) / 180);
    const cos = Math.cos((degrees * Math.PI) / 180);
    const rows = new Float64Array(reach * 2 + 1);
    for (let i = 0; i < xs.length; i++) rows[Math.round(ys[i]! * cos - xs[i]! * sin) + reach]!++;
    return rows.reduce((sum, value) => sum + value * value, 0);
  };
  let best = 0;
  let bestScore = sharpness(0) * 1.05; // small gains are noise
  const search = (from: number, to: number, step: number) => {
    for (let angle = from; angle <= to + 1e-9; angle += step) {
      const score = sharpness(angle);
      if (score > bestScore) [best, bestScore] = [angle, score];
    }
  };
  search(-MAX_TILT, MAX_TILT, 1);
  if (best !== 0) search(best - 0.9, best + 0.9, 0.1);
  return Math.round(best * 10) / 10;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The area that holds the writing, ignoring single specks of dust. */
export function findInkBox({ width, height, ink }: InkMap): Box | null {
  const columns = new Uint32Array(width);
  const rows = new Uint32Array(height);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      if (!ink[i]) continue;
      const neighbours =
        ink[i - 1]! + ink[i + 1]! + ink[i - width]! + ink[i + width]! +
        ink[i - width - 1]! + ink[i - width + 1]! + ink[i + width - 1]! + ink[i + width + 1]!;
      if (neighbours < 2) continue;
      columns[x]!++;
      rows[y]!++;
    }
  }
  const left = columns.findIndex(Boolean);
  const top = rows.findIndex(Boolean);
  if (left < 0 || top < 0) return null;
  const right = columns.findLastIndex(Boolean);
  const bottom = rows.findLastIndex(Boolean);
  const pad = Math.max(2, Math.round(Math.max(right - left, bottom - top) * 0.04));
  const x = Math.max(0, left - pad);
  const y = Math.max(0, top - pad);
  return { x, y, width: Math.min(width, right + pad + 1) - x, height: Math.min(height, bottom + pad + 1) - y };
}

function inkOf(bitmap: ImageBitmap): InkMap | null {
  const scale = Math.min(1, 700 / Math.max(bitmap.width, bitmap.height));
  const canvas = drawScaled(bitmap, Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)), {
    background: "#ffffff",
  });
  const { data } = context(canvas).getImageData(0, 0, canvas.width, canvas.height);
  const ink = findInk(data, canvas.width, canvas.height);
  release(canvas);
  return ink;
}

/** The usual paper colour, so corners exposed by turning a picture blend in. */
function paperColour(bitmap: ImageBitmap): string {
  const sample = drawScaled(bitmap, 32, 32, { background: "#ffffff" });
  const { data } = context(sample).getImageData(0, 0, 32, 32);
  release(sample);
  const middle = [0, 1, 2].map((channel) => {
    const values = Array.from({ length: 1024 }, (_, i) => data[i * 4 + channel]!).sort((a, b) => a - b);
    return values[640]!;
  });
  return `rgb(${middle.join(",")})`;
}

export async function measureAlignment(file: Blob): Promise<Alignment> {
  const bitmap = await decodeImage(file);
  const { width, height } = bitmap;
  const ink = inkOf(bitmap);
  bitmap.close();
  const box = ink && findInkBox(ink);
  if (!ink || !box) return { width, height };
  const filled = (box.width * box.height) / (ink.width * ink.height);
  return { width, height, tiltDegrees: findTilt(ink), blankMarginPercent: Math.round((1 - filled) * 100) };
}

async function turn(bitmap: ImageBitmap, degrees: number, background: string): Promise<Blob> {
  const [w, h] = fitWithinPixels(bitmap.width, bitmap.height, 12_000_000);
  const angle = (degrees * Math.PI) / 180;
  const [sin, cos] = [Math.abs(Math.sin(angle)), Math.abs(Math.cos(angle))];
  const canvas = createCanvas(Math.round(w * cos + h * sin), Math.round(w * sin + h * cos));
  const ctx = context(canvas);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(angle);
  ctx.drawImage(bitmap, -w / 2, -h / 2, w, h);
  return finish(canvas);
}

async function finish(canvas: AnyCanvas): Promise<Blob> {
  const blob = await toBlob(canvas, "image/jpeg", JPEG_QUALITY);
  release(canvas);
  return blob;
}

export async function straightenImage(file: Blob): Promise<Blob> {
  const bitmap = await decodeImage(file);
  try {
    const ink = inkOf(bitmap);
    if (!ink) throw new UserError("No writing was found to straighten.");
    return await turn(bitmap, -findTilt(ink), paperColour(bitmap));
  } finally {
    bitmap.close();
  }
}

export async function rotateImage(file: Blob, degrees: 90 | 180 | 270): Promise<Blob> {
  const bitmap = await decodeImage(file);
  try {
    return await turn(bitmap, degrees, "#ffffff");
  } finally {
    bitmap.close();
  }
}

export async function trimMargins(file: Blob): Promise<Blob> {
  const bitmap = await decodeImage(file);
  try {
    const ink = inkOf(bitmap);
    const box = ink && findInkBox(ink);
    if (!box) throw new UserError("No writing was found, so there are no margins to trim.");
    const scale = bitmap.width / ink.width;
    const [width, height] = [Math.round(box.width * scale), Math.round(box.height * scale)];
    const canvas = drawScaled(bitmap, width, height, {
      background: "#ffffff",
      placement: { sx: box.x * scale, sy: box.y * scale, sw: width, sh: height, dx: 0, dy: 0, dw: width, dh: height },
    });
    return await finish(canvas);
  } finally {
    bitmap.close();
  }
}
