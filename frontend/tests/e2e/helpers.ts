import { readFile } from "node:fs/promises";
import { type Locator, type Page, test as base, expect } from "@playwright/test";
import { PDFDocument, PDFName, type PDFRawStream, StandardFonts } from "pdf-lib";

export { expect };

/**
 * Every test also proves that nothing is sent anywhere: only GET and HEAD requests, which
 * cannot carry a file, to our own address are allowed. The Form Agent tests also allow its API.
 */
export const test = base.extend<{ allowedApi: string | null; noUploads: void }>({
  allowedApi: [null, { option: true }],
  noUploads: [
    async ({ page, allowedApi }, use) => {
      const bad: string[] = [];
      page.on("request", (request) => {
        const url = new URL(request.url());
        const local = url.hostname === "localhost" || ["blob:", "data:"].includes(url.protocol);
        const safe = ["GET", "HEAD"].includes(request.method()) || (allowedApi && url.pathname.startsWith(allowedApi));
        if (!local || !safe) bad.push(`${request.method()} ${request.url()}`);
      });
      page.on("pageerror", (error) => bad.push(`page error: ${error.message}`));
      page.on("console", (message) => {
        if (message.type() === "error") bad.push(`console error: ${message.text()} ${message.location().url}`);
      });
      await use();
      expect(bad).toEqual([]);
    },
    { auto: true },
  ],
});

export type Rgb = [number, number, number];
export const RED: Rgb = [200, 30, 30];
export const GREEN: Rgb = [30, 150, 60];
export const BLUE: Rgb = [30, 60, 200];

/**
 * Draws a JPEG or PNG in the page. The top half is `top`, the bottom half `bottom`, and noise makes it
 * compress like a real camera photo instead of a flat drawing.
 */
export async function makeImage(
  page: Page, width: number, height: number, top: Rgb, bottom: Rgb,
  { noise = 60, type = "image/jpeg" }: { noise?: number; type?: string } = {},
): Promise<Buffer> {
  const base64 = await page.evaluate(
    async ({ width, height, top, bottom, noise, type }) => {
      const canvas = Object.assign(document.createElement("canvas"), { width, height });
      const ctx = canvas.getContext("2d")!;
      const image = ctx.createImageData(width, height);
      let seed = 1;
      for (let i = 0; i < image.data.length; i += 4) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        const shift = ((seed >> 16) % (noise + 1)) - noise / 2;
        const colour = i / 4 / width < height / 2 ? top : bottom;
        for (let c = 0; c < 3; c++) image.data[i + c] = colour[c]! + shift;
        image.data[i + 3] = 255;
      }
      ctx.putImageData(image, 0, 0);
      return canvas.toDataURL(type, 0.95).split(",")[1]!;
    },
    { width, height, top, bottom, noise, type },
  );
  return Buffer.from(base64, "base64");
}

/** Adds an EXIF block saying "turn this picture clockwise to view it", as phone cameras do. */
export function withExifRotation(jpeg: Buffer): Buffer {
  const tiff = [0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0];
  const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  return Buffer.concat([jpeg.subarray(0, 2), Buffer.from([0xff, 0xe1, 0, body.length + 2, ...body]), jpeg.subarray(2)]);
}

export function jpegInfo(bytes: Buffer): { width: number; height: number; dpi: number } {
  expect([bytes[0], bytes[1]]).toEqual([0xff, 0xd8]);
  let dpi = 0;
  for (let pos = 2; pos < bytes.length; ) {
    const marker = bytes[pos + 1]!;
    if (marker === 0xe0) dpi = bytes[pos + 11] === 1 ? bytes.readUInt16BE(pos + 12) : 0;
    if (marker >= 0xc0 && marker <= 0xc2) {
      return { height: bytes.readUInt16BE(pos + 5), width: bytes.readUInt16BE(pos + 7), dpi };
    }
    pos += 2 + bytes.readUInt16BE(pos + 2);
  }
  throw new Error("No JPEG size found");
}

/** Reads the colour at points given as fractions of the width and height. */
export async function coloursAt(page: Page, image: Buffer, points: [number, number][], type = "image/jpeg"): Promise<Rgb[]> {
  return page.evaluate(
    async ({ base64, points, type }) => {
      const img = new Image();
      img.src = `data:${type};base64,${base64}`;
      await img.decode();
      const canvas = Object.assign(document.createElement("canvas"), { width: 100, height: 100 });
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(img, 0, 0, 100, 100);
      return points.map(([x, y]) => {
        const area = ctx.getImageData(x * 100 - 3, y * 100 - 3, 6, 6).data;
        const sum = [0, 0, 0];
        for (let i = 0; i < area.length; i += 4) for (let c = 0; c < 3; c++) sum[c]! += area[i + c]!;
        return sum.map((value) => Math.round(value / (area.length / 4))) as [number, number, number];
      });
    },
    { base64: image.toString("base64"), points, type },
  );
}

export function expectColour(actual: Rgb | undefined, expected: Rgb): void {
  const distance = Math.max(...expected.map((value, i) => Math.abs(value - actual![i]!)));
  expect(distance, `expected about ${expected}, got ${actual}`).toBeLessThan(40);
}

/** Two A4 pages of text, each with a large photo. Page 2 uses a grey picture with a transparency mask. */
export async function makePhotoPdf(page: Page): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const colour = await doc.embedJpg(withExifRotation(await makeImage(page, 1800, 1400, RED, BLUE)));
  const first = doc.addPage([595, 842]);
  first.drawText("Certificate number 4821", { x: 50, y: 780, font, size: 18 });
  first.drawImage(colour, { x: 50, y: 100, width: 495, height: 600 });

  const second = doc.addPage([595, 842]);
  second.drawText("Second page text", { x: 50, y: 780, font, size: 18 });
  const [w, h] = [900, 900];
  const grey = new Uint8Array(w * h).map((_, i) => (i < (w * h) / 2 ? 60 : 190) + ((i * 7919) % 23));
  const mask = doc.context.register(
    doc.context.flateStream(new Uint8Array(w * h).fill(255), {
      Type: "XObject", Subtype: "Image", Width: w, Height: h, ColorSpace: "DeviceGray", BitsPerComponent: 8,
    }),
  );
  const image = doc.context.register(
    doc.context.flateStream(grey, {
      Type: "XObject", Subtype: "Image", Width: w, Height: h, ColorSpace: "DeviceGray", BitsPerComponent: 8, SMask: mask,
    }),
  );
  second.node.setXObject(PDFName.of("Grey"), image);
  second.node.addContentStream(doc.context.register(doc.context.stream("q 495 0 0 600 50 100 cm /Grey Do Q")));
  return Buffer.from(await doc.save());
}

export async function makeTextPdf(pages: number, text = "Notification paragraph"): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pages; i++) {
    const page = doc.addPage([595, 842]);
    for (let line = 0; line < 40; line++) page.drawText(`${text} ${i}.${line}`, { x: 50, y: 790 - line * 18, font, size: 11 });
  }
  return Buffer.from(await doc.save());
}

export async function pdfText(bytes: Buffer): Promise<string> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
  const pdf = await task.promise;
  let text = "";
  for (let i = 1; i <= pdf.numPages; i++) {
    const content = await (await pdf.getPage(i)).getTextContent();
    text += content.items.map((item) => ("str" in item ? item.str : "")).join(" ") + "\n";
  }
  await task.destroy();
  return text.trim();
}

export async function pdfImages(bytes: Buffer): Promise<{ page: { width: number; height: number }; jpeg: Buffer }[]> {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((page) => {
    const xObjects = page.node.normalizedEntries().XObject;
    const stream = xObjects.lookup(xObjects.keys()[0]!) as PDFRawStream;
    return { page: page.getSize(), jpeg: Buffer.from(stream.getContents()) };
  });
}

export async function upload(page: Page, files: { name: string; buffer: Buffer }[]): Promise<void> {
  const mime = (name: string) => (name.endsWith(".pdf") ? "application/pdf" : name.endsWith(".png") ? "image/png" : "image/jpeg");
  await page.locator('input[type="file"]').first().setInputFiles(files.map((file) => ({ ...file, mimeType: mime(file.name) })));
}

export async function download(page: Page): Promise<{ name: string; bytes: Buffer }> {
  const link: Locator = page.getByRole("link", { name: "Download" });
  await expect(link).toBeVisible({ timeout: 45_000 });
  const [event] = await Promise.all([page.waitForEvent("download"), link.click()]);
  return { name: event.suggestedFilename(), bytes: await readFile(await event.path()) };
}
