import { UserError } from "./errors";

export interface ImageSource {
  file: File;
  url: string;
  width: number;
  height: number;
}

/** Reads the size from the browser's own decoder, so EXIF rotation is already taken into account. */
export async function readSize(url: string): Promise<{ width: number; height: number } | null> {
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
    return { width: image.naturalWidth, height: image.naturalHeight };
  } catch {
    return null;
  }
}

export function unreadableImageMessage(file: File): string {
  const heic = /\.hei[cf]$/i.test(file.name) || /hei[cf]/.test(file.type);
  return heic
    ? "This is an iPhone HEIC photo, which your browser cannot open. Save it as JPG first, then try again."
    : "This file could not be opened as a picture. It may be damaged. Use a JPG, PNG or WebP file.";
}

/** Checks the KB limits typed into a form. */
export function readLimits(maxKb: string, minKb: string): { maxKb?: number; minKb?: number } {
  const max = maxKb ? Number(maxKb) : undefined;
  const min = minKb ? Number(minKb) : undefined;
  if (max !== undefined && !(max >= 1)) throw new UserError("Enter a maximum size of at least 1 KB.");
  if (min !== undefined && (max === undefined || !(min < max))) {
    throw new UserError("The minimum size must be smaller than the maximum size.");
  }
  return { maxKb: max, minKb: min };
}
