import {
  decodePDFRawStream, EncryptedPDFError, PDFArray, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef,
} from "pdf-lib";
import { context, createCanvas, decodeImage, type Drawable, drawScaled, release, toBlob } from "./canvas";
import { UserError } from "./errors";
import { stripExif } from "./imageMetadata";

export type Progress = (done: number, total: number) => void;

const A4 = { width: 595.28, height: 841.89 };
const POINTS_PER_INCH = 72;

export interface PdfImage {
  file: Blob;
  /** Clockwise turn chosen by the user: 0, 90, 180 or 270. */
  rotation: number;
}

export interface ImagesToPdfOptions {
  pageSize: "a4" | "fit";
  marginMm: number;
  quality: "standard" | "high";
}

const IMAGE_QUALITY = {
  standard: { longSide: 2000, jpeg: 0.82 },
  high: { longSide: 3500, jpeg: 0.92 },
};

export async function imagesToPdf(images: PdfImage[], options: ImagesToPdfOptions, onProgress?: Progress): Promise<Blob> {
  const { longSide, jpeg } = IMAGE_QUALITY[options.quality];
  const margin = (options.marginMm / 25.4) * POINTS_PER_INCH;
  const doc = await PDFDocument.create();
  for (const [index, { file, rotation }] of images.entries()) {
    const bitmap = await decodeImage(file);
    const scale = Math.min(1, longSide / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const turned = rotation % 180 !== 0;
    const upright = drawScaled(bitmap, w, h, { background: "#ffffff" });
    bitmap.close();
    const canvas = createCanvas(turned ? h : w, turned ? w : h);
    const ctx = context(canvas);
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.drawImage(upright, -w / 2, -h / 2);
    release(upright);
    const encoded = await toBlob(canvas, "image/jpeg", jpeg);
    const picture = await doc.embedJpg(await encoded.arrayBuffer());
    const [pw, ph] = [canvas.width, canvas.height];
    release(canvas);

    // "Fit" pages take the shape of the picture, sized as if it were printed at A4 height or width.
    const landscape = pw > ph;
    let page: { width: number; height: number };
    if (options.pageSize === "a4") {
      page = landscape ? { width: A4.height, height: A4.width } : A4;
    } else {
      const unit = (A4.height - 2 * margin) / Math.max(pw, ph);
      page = { width: pw * unit + 2 * margin, height: ph * unit + 2 * margin };
    }
    const fit = Math.min((page.width - 2 * margin) / pw, (page.height - 2 * margin) / ph);
    const [dw, dh] = [pw * fit, ph * fit];
    doc.addPage([page.width, page.height]).drawImage(picture, {
      x: (page.width - dw) / 2, y: (page.height - dh) / 2, width: dw, height: dh,
    });
    onProgress?.(index + 1, images.length);
  }
  return new Blob([(await doc.save()) as BlobPart], { type: "application/pdf" });
}

export interface PageImage {
  jpeg: Blob;
  widthPt: number;
  heightPt: number;
}

export async function pageImagesToPdf(pages: PageImage[]): Promise<Blob> {
  const doc = await PDFDocument.create();
  for (const { jpeg, widthPt, heightPt } of pages) {
    const picture = await doc.embedJpg(await jpeg.arrayBuffer());
    doc.addPage([widthPt, heightPt]).drawImage(picture, { x: 0, y: 0, width: widthPt, height: heightPt });
  }
  return new Blob([(await doc.save()) as BlobPart], { type: "application/pdf" });
}

export async function loadPdf(file: Blob): Promise<PDFDocument> {
  try {
    return await PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false });
  } catch (error) {
    if (error instanceof EncryptedPDFError) {
      throw new UserError("This PDF is password-protected. Remove the password first, then try again.");
    }
    throw new UserError("This PDF could not be opened. It may be damaged or not a real PDF file.");
  }
}

export type CompressLevel = "light" | "balanced" | "strong";

const LEVELS: Record<CompressLevel, { longSide: number; jpeg: number }> = {
  light: { longSide: 2400, jpeg: 0.8 },
  balanced: { longSide: 1600, jpeg: 0.65 },
  strong: { longSide: 1100, jpeg: 0.45 },
};

/** Number of colour channels for the simple colour spaces we can safely convert, or null for the rest. */
function channels(doc: PDFDocument, stream: PDFRawStream): 1 | 3 | null {
  const space = stream.dict.lookup(PDFName.of("ColorSpace"));
  if (space === PDFName.of("DeviceRGB")) return 3;
  if (space === PDFName.of("DeviceGray")) return 1;
  if (space instanceof PDFArray && space.lookup(0) === PDFName.of("ICCBased")) {
    const profile = space.lookup(1);
    const n = profile instanceof PDFRawStream ? profile.dict.lookup(PDFName.of("N")) : null;
    const count = n instanceof PDFNumber ? n.asNumber() : 0;
    return count === 1 || count === 3 ? count : null;
  }
  return null;
}

async function decodeEmbedded(doc: PDFDocument, stream: PDFRawStream): Promise<{ image: Drawable; done: () => void } | null> {
  const { dict } = stream;
  const number = (key: string) => {
    const value = dict.lookup(PDFName.of(key));
    return value instanceof PDFNumber ? value.asNumber() : 0;
  };
  // Stencils, colour-key masks and unusual decode arrays depend on exact pixel values, so leave them alone.
  if (["ImageMask", "Mask", "Decode", "DecodeParms"].some((key) => dict.has(PDFName.of(key)))) return null;
  const count = channels(doc, stream);
  if (!count || number("BitsPerComponent") !== 8) return null;

  let filter = dict.lookup(PDFName.of("Filter"));
  if (filter instanceof PDFArray) {
    if (filter.size() !== 1) return null;
    filter = filter.lookup(0);
  }
  if (filter === PDFName.of("DCTDecode")) {
    const bitmap = await createImageBitmap(
      new Blob([stripExif(stream.getContents()) as BlobPart], { type: "image/jpeg" }),
      { colorSpaceConversion: "none" },
    );
    return { image: bitmap, done: () => bitmap.close() };
  }
  if (filter === PDFName.of("FlateDecode")) {
    const [width, height] = [number("Width"), number("Height")];
    if (stream.getContents().length < 20_000 || width * height > 16_000_000) return null;
    const raw = decodePDFRawStream(stream).decode();
    if (raw.length < width * height * count) return null;
    const pixels = new ImageData(width, height);
    for (let i = 0, from = 0; i < pixels.data.length; i += 4, from += count) {
      pixels.data[i] = raw[from]!;
      pixels.data[i + 1] = raw[from + (count === 3 ? 1 : 0)]!;
      pixels.data[i + 2] = raw[from + (count === 3 ? 2 : 0)]!;
      pixels.data[i + 3] = 255;
    }
    const canvas = createCanvas(width, height);
    context(canvas).putImageData(pixels, 0, 0);
    return { image: canvas, done: () => release(canvas) };
  }
  return null;
}

/** Shrinks the pictures inside a PDF and leaves text, links and page layout untouched. */
export async function compressPdfKeepText(file: Blob, level: CompressLevel, onProgress?: Progress): Promise<Blob> {
  const doc = await loadPdf(file);
  const { longSide, jpeg } = LEVELS[level];
  const softMasks = new Set<string>();
  const images: [PDFRef, PDFRawStream][] = [];
  for (const [ref, object] of doc.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFRawStream) || object.dict.lookup(PDFName.of("Subtype")) !== PDFName.of("Image")) continue;
    images.push([ref, object]);
    const mask = object.dict.get(PDFName.of("SMask"));
    if (mask instanceof PDFRef) softMasks.add(mask.toString());
  }
  for (const [index, [ref, stream]] of images.entries()) {
    onProgress?.(index, images.length);
    if (softMasks.has(ref.toString())) continue;
    const decoded = await decodeEmbedded(doc, stream).catch(() => null); // an odd picture is kept as it is
    if (!decoded) continue;
    const { image } = decoded;
    const scale = Math.min(1, longSide / Math.max(image.width, image.height));
    const canvas = drawScaled(image, Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale)));
    decoded.done();
    const blob = await toBlob(canvas, "image/jpeg", jpeg);
    if (blob.size < stream.getContents().length * 0.9) {
      const dict = stream.dict.clone(doc.context);
      dict.set(PDFName.of("Filter"), PDFName.of("DCTDecode"));
      dict.set(PDFName.of("Width"), PDFNumber.of(canvas.width));
      dict.set(PDFName.of("Height"), PDFNumber.of(canvas.height));
      // Canvas always writes three-channel JPEGs, so grey pictures need a matching colour space.
      if (channels(doc, stream) === 1) dict.set(PDFName.of("ColorSpace"), PDFName.of("DeviceRGB"));
      doc.context.assign(ref, PDFRawStream.of(dict, new Uint8Array(await blob.arrayBuffer())));
    }
    release(canvas);
  }
  onProgress?.(1, 1);
  return new Blob([(await doc.save({ useObjectStreams: true })) as BlobPart], { type: "application/pdf" });
}
