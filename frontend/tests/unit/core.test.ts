import { describe, expect, it, vi } from "vitest";
import { placeImage } from "@/models/canvas";
import { isHeic, setJpegDpi, setPngDpi, stripExif } from "@/models/imageMetadata";
import { parsePageRange } from "@/models/pageRange";
import { encodeToTarget } from "@/models/targetSize";
import { baseName, fromPixels, kbRange, toPixels } from "@/models/units";

/** A stand-in for a JPEG encoder: size grows with the pixel count and the quality. */
const fakeEncoder = (bitsPerPixel: number) =>
  vi.fn(async (w: number, h: number, q: number) => new Blob([new Uint8Array(Math.round((w * h * bitsPerPixel * q) / 800) + 300)]));

describe("encodeToTarget", () => {
  it("picks the highest quality that fits without changing dimensions", async () => {
    const encode = fakeEncoder(2);
    const maxBytes = 50_000;
    const best = await encodeToTarget({ width: 500, height: 500, maxBytes, encode, lockDimensions: false });
    expect([best.width, best.height]).toEqual([500, 500]);
    expect(best.blob.size).toBeLessThanOrEqual(maxBytes);
    expect((await encode(500, 500, best.quality + 1)).size).toBeGreaterThan(maxBytes);
  });

  it("reduces dimensions only when the quality floor is still too large, and keeps the shape", async () => {
    const best = await encodeToTarget({ width: 4000, height: 3000, maxBytes: 20_000, encode: fakeEncoder(2), lockDimensions: false });
    expect(best.width).toBeLessThan(4000);
    expect(best.width / best.height).toBeCloseTo(4 / 3, 1);
    expect(best.quality).toBeGreaterThanOrEqual(50);
    expect(best.blob.size).toBeGreaterThan(15_000);
  });

  it("never changes locked dimensions, and lowers quality past the normal floor instead", async () => {
    const encode = fakeEncoder(2);
    const best = await encodeToTarget({ width: 1000, height: 1000, maxBytes: 60_000, encode, lockDimensions: true });
    expect(best.quality).toBeLessThan(50);
    expect(encode.mock.calls.every(([w, h]) => w === 1000 && h === 1000)).toBe(true);
  });

  it("explains when a locked size cannot be reached", async () => {
    await expect(
      encodeToTarget({ width: 1000, height: 1000, maxBytes: 5_000, encode: fakeEncoder(2), lockDimensions: true }),
    ).rejects.toThrow(/smallest possible file is/);
  });
});

describe("units", () => {
  it("converts print sizes to pixels", () => {
    expect(toPixels(3.5, "cm", 200)).toBe(276);
    expect(toPixels(45, "mm", 300)).toBe(531);
    expect(toPixels(2, "inch", 150)).toBe(300);
    expect(toPixels(230, "px", 72)).toBe(230);
    expect(fromPixels(300, "inch", 150)).toBe(2);
  });

  it("chooses a byte range that satisfies both meanings of KB", () => {
    expect(kbRange(50, 20)).toEqual({ minBytes: 20_480, maxBytes: 50_000 });
    expect(kbRange(50, 49)).toEqual({ minBytes: 50_176, maxBytes: 51_200 });
  });

  it("makes safe file names", () => {
    expect(baseName("my.photo.JPG")).toBe("my.photo");
    expect(baseName(".jpg")).toBe("file");
  });
});

describe("parsePageRange", () => {
  it("reads single pages and ranges, sorted without repeats", () => {
    expect(parsePageRange(" 5, 1-3,2 ", 6)).toEqual([1, 2, 3, 5]);
    expect(parsePageRange("", 3)).toEqual([1, 2, 3]);
  });
  it.each(["0", "4-2", "1-9", "a", "1--2", ","])("rejects %s", (text) => {
    expect(() => parsePageRange(text, 5)).toThrow();
  });
});

describe("placeImage", () => {
  it("trims the long side for cover", () => {
    expect(placeImage(400, 200, 100, 100, "cover")).toMatchObject({ sx: 100, sy: 0, sw: 200, sh: 200, dw: 100, dh: 100 });
  });
  it("centres with space around for contain", () => {
    expect(placeImage(400, 200, 100, 100, "contain")).toMatchObject({ dx: 0, dy: 25, dw: 100, dh: 50 });
  });
});

describe("image metadata", () => {
  const jfif = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xda, 7, 7]);

  it("writes DPI into an existing JFIF header without changing the length", () => {
    const out = setJpegDpi(jfif, 300);
    expect([...out.subarray(13, 18)]).toEqual([1, 1, 44, 1, 44]);
    expect(out.length).toBe(jfif.length);
  });
  it("adds a JFIF header when there is none", () => {
    const out = setJpegDpi(Uint8Array.from([0xff, 0xd8, 0xff, 0xda, 1]), 200);
    expect([...out.subarray(0, 4)]).toEqual([0xff, 0xd8, 0xff, 0xe0]);
    expect(out.length).toBe(5 + 18);
  });
  it("adds a PNG pHYs chunk with a valid checksum", () => {
    const png = new Uint8Array(40);
    png.set([0x89, 0x50]);
    const out = setPngDpi(png, 72);
    expect([...out.subarray(33, 54)]).toEqual([0, 0, 0, 9, 0x70, 0x48, 0x59, 0x73, 0, 0, 11, 19, 0, 0, 11, 19, 1, 0, 154, 156, 24]);
  });
  it("removes EXIF and keeps the rest", () => {
    const exif = [0xff, 0xe1, 0, 4, 9, 9];
    const withExif = Uint8Array.from([...jfif.subarray(0, 20), ...exif, ...jfif.subarray(20)]);
    expect([...stripExif(withExif)]).toEqual([...jfif]);
  });
  it("recognises HEIC photos", () => {
    const head = new TextEncoder().encode("\0\0\0\x18ftypheic");
    expect(isHeic(head)).toBe(true);
    expect(isHeic(jfif)).toBe(false);
  });
});
