import { describe, expect, it } from "vitest";
import { findInk, findInkBox, findTilt } from "@/models/alignment";
import { readDpi, setJpegDpi } from "@/models/imageMetadata";

const [W, H] = [400, 300];

/** White paper with four dark lines of "writing", turned clockwise by the given angle. */
function writing(degrees: number, paper = 240): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(W * H * 4).fill(paper);
  const angle = (degrees * Math.PI) / 180;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const along = (x - W / 2) * Math.cos(angle) + (y - H / 2) * Math.sin(angle);
      const across = (y - H / 2) * Math.cos(angle) - (x - W / 2) * Math.sin(angle);
      const onLine = Math.abs(along) < 120 && Math.abs(across) < 45 && Math.abs(across % 25) < 4 && Math.floor(along / 6) % 4 !== 0;
      if (onLine) pixels.fill(30, (y * W + x) * 4, (y * W + x) * 4 + 3);
    }
  }
  return pixels;
}

describe("alignment", () => {
  it.each([-12, -4.5, 0, 2, 7.3, 14])("measures a tilt of %s degrees", (degrees) => {
    expect(Math.abs(findTilt(findInk(writing(degrees), W, H)!) - degrees)).toBeLessThanOrEqual(0.3);
  });

  it("finds the writing on grey paper and ignores specks of dust", () => {
    const pixels = writing(0, 180);
    pixels.fill(0, (10 * W + 10) * 4, (10 * W + 10) * 4 + 3);
    const box = findInkBox(findInk(pixels, W, H)!)!;
    expect(box.x).toBeGreaterThan(60);
    expect(box.x + box.width).toBeLessThan(340);
    expect(box.y).toBeGreaterThan(80);
    expect(box.y + box.height).toBeLessThan(220);
  });

  it("does not treat a dark photo or blank paper as writing", () => {
    expect(findInk(new Uint8ClampedArray(W * H * 4).fill(60), W, H)).toBeNull();
    expect(findInk(new Uint8ClampedArray(W * H * 4).fill(255), W, H)).toBeNull();
  });
});

describe("readDpi", () => {
  it("reads back the DPI our tools write, and reports nothing for other data", () => {
    const plain = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);
    expect(readDpi(setJpegDpi(plain, 300))).toBe(300);
    expect(readDpi(plain)).toBeUndefined();
    expect(readDpi(new Uint8Array(64))).toBeUndefined();
  });
});
