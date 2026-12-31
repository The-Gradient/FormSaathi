import { UserError } from "./errors";
import { formatSize } from "./units";

export type Encoder = (width: number, height: number, quality: number) => Promise<Blob>;

export interface TargetOptions {
  width: number;
  height: number;
  maxBytes: number;
  encode: Encoder;
  /** True when the exact pixel size matters, for example when a form asks for 200 x 230 px. */
  lockDimensions: boolean;
  /** Lowest JPEG quality (percent) to accept before making the picture smaller. */
  minQuality?: number;
}

export interface Encoded {
  blob: Blob;
  width: number;
  height: number;
  quality: number;
}

const MAX_QUALITY = 95;
const LOCKED_FLOOR = 5;
const SMALLEST_SIDE = 24;

/**
 * Finds the best-looking JPEG that is no larger than maxBytes. Quality is searched first. Pixel size is
 * reduced only when even minQuality is too large and the dimensions are not locked.
 */
export async function encodeToTarget(options: TargetOptions): Promise<Encoded> {
  const { maxBytes, encode, lockDimensions } = options;
  let { width, height } = options;
  let floor = options.minQuality ?? 50;

  let best: Encoded | null = null;
  let smallest = Infinity;
  const attempt = async (quality: number): Promise<boolean> => {
    const blob = await encode(width, height, quality);
    smallest = Math.min(smallest, blob.size);
    if (blob.size > maxBytes) return false;
    best = { blob, width, height, quality };
    return true;
  };

  while (!(await attempt(floor))) {
    if (lockDimensions) {
      if (floor === LOCKED_FLOOR) {
        throw new UserError(
          `At ${width} × ${height} px the smallest possible file is ${formatSize(smallest)}. ` +
            "Choose a larger KB limit or smaller dimensions.",
        );
      }
      floor = LOCKED_FLOOR;
      continue;
    }
    const scale = Math.min(0.95, Math.max(0.25, Math.sqrt(maxBytes / smallest) * 0.98));
    const next = [Math.round(width * scale), Math.round(height * scale)] as const;
    if (Math.min(...next) < SMALLEST_SIDE) {
      throw new UserError(`This file cannot be made that small. The smallest we reached was ${formatSize(smallest)}.`);
    }
    [width, height] = next;
    smallest = Infinity;
  }

  let low = floor + 1;
  let high = MAX_QUALITY;
  if (await attempt(MAX_QUALITY)) return best!;
  high--;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (await attempt(middle)) low = middle + 1;
    else high = middle - 1;
  }
  return best!;
}
