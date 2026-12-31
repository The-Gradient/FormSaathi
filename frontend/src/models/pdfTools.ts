/** PDF jobs that need pdf.js page rendering. pdf.js runs its own workers, so these start on the main thread. */
import { drawScaled, jpegEncoder, release, toBlob } from "./canvas";
import { UserError } from "./errors";
import { setJpegDpi, setPngDpi } from "./imageMetadata";
import { parsePageRange } from "./pageRange";
import type { CompressLevel, PageImage, Progress } from "./pdfOps";
import { openPdf, renderPage } from "./pdfRender";
import { encodeToTarget } from "./targetSize";
import { baseName, formatSize, kbRange } from "./units";
import { callWorker } from "./workerClient";

export interface PdfToImagesOptions {
  format: "image/jpeg" | "image/png";
  dpi: number;
  pages: string;
}

export interface NamedFile {
  name: string;
  blob: Blob;
}

export async function pdfToImages(
  file: File, options: PdfToImagesOptions, onProgress: Progress, signal: AbortSignal,
): Promise<{ download: NamedFile; count: number }> {
  const pdf = await openPdf(file);
  try {
    const pages = parsePageRange(options.pages, pdf.numPages);
    const extension = options.format === "image/png" ? "png" : "jpg";
    const digits = String(pdf.numPages).length;
    const images: NamedFile[] = [];
    for (const [index, pageNumber] of pages.entries()) {
      signal.throwIfAborted();
      onProgress(index, pages.length);
      const { canvas } = await renderPage(pdf, pageNumber, options.dpi);
      const bytes = new Uint8Array(await (await toBlob(canvas, options.format, 0.9)).arrayBuffer());
      release(canvas);
      const tagged = extension === "png" ? setPngDpi(bytes, options.dpi) : setJpegDpi(bytes, options.dpi);
      images.push({
        name: `${baseName(file.name)}-page-${String(pageNumber).padStart(digits, "0")}.${extension}`,
        blob: new Blob([tagged as BlobPart], { type: options.format }),
      });
    }
    onProgress(pages.length, pages.length);
    if (images.length === 1) return { download: images[0]!, count: 1 };
    const { default: JSZip } = await import("jszip");
    const zip = new JSZip();
    for (const image of images) zip.file(image.name, image.blob);
    const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
    return { download: { name: `${baseName(file.name)}-images.zip`, blob }, count: images.length };
  } finally {
    await pdf.loadingTask.destroy();
  }
}

export interface CompressPdfResult {
  blob: Blob;
  /** "unchanged" means the original was already as small as we could make it, or within the limit. */
  outcome: "text-kept" | "images-only" | "unchanged";
  /** True when pages had to be shrunk so much that small print may be hard to read. */
  hardToRead: boolean;
}

export async function compressPdf(
  file: File, level: CompressLevel, onProgress: Progress, signal: AbortSignal,
): Promise<CompressPdfResult> {
  const blob = await callWorker("pdf", "compressPdfKeepText", [file, level], { onProgress, signal });
  return blob.size < file.size
    ? { blob, outcome: "text-kept", hardToRead: false }
    : { blob: file, outcome: "unchanged", hardToRead: false };
}

const PAGE_OVERHEAD = 700;
const FILE_OVERHEAD = 1500;
const READABLE_LONG_SIDE = 900;

export async function compressPdfToTarget(
  file: File, maxKb: number, onProgress: Progress, signal: AbortSignal,
): Promise<CompressPdfResult> {
  const { maxBytes } = kbRange(maxKb);
  if (file.size <= maxBytes) {
    await callWorker("pdf", "checkPdf", [file], { signal });
    return { blob: file, outcome: "unchanged", hardToRead: false };
  }
  // Shrinking only the pictures keeps text selectable, so use that whenever it is enough.
  for (const level of ["balanced", "strong"] as const) {
    const blob = await callWorker("pdf", "compressPdfKeepText", [file, level], { signal });
    if (blob.size <= maxBytes) return { blob, outcome: "text-kept", hardToRead: false };
  }

  const pdf = await openPdf(file);
  try {
    const total = pdf.numPages;
    let budget = maxBytes - FILE_OVERHEAD - total * PAGE_OVERHEAD;
    if (budget / total < 2000) {
      throw new UserError(
        `${formatSize(maxBytes)} is too small for ${total} pages. Choose a larger limit or use fewer pages.`,
      );
    }
    const pages: PageImage[] = [];
    let hardToRead = false;
    for (let number = 1; number <= total; number++) {
      signal.throwIfAborted();
      onProgress(number - 1, total);
      const { canvas, widthPt, heightPt } = await renderPage(pdf, number, 150);
      const encoder = jpegEncoder(canvas);
      const best = await encodeToTarget({
        width: canvas.width, height: canvas.height, encode: encoder.encode, lockDimensions: false, minQuality: 35,
        // Space a simple page does not use is passed on to the pages after it.
        maxBytes: Math.floor(budget / (total - number + 1)),
      });
      encoder.dispose();
      const renderedLongSide = Math.max(canvas.width, canvas.height);
      release(canvas);
      budget -= best.blob.size;
      hardToRead ||= Math.max(best.width, best.height) < Math.min(READABLE_LONG_SIDE, renderedLongSide);
      pages.push({ jpeg: best.blob, widthPt, heightPt });
    }
    onProgress(total, total);
    const blob = await callWorker("pdf", "pageImagesToPdf", [pages], { signal });
    if (blob.size > maxBytes) throw new UserError("This PDF could not be brought under that limit. Choose a larger limit.");
    return { blob, outcome: "images-only", hardToRead };
  } finally {
    await pdf.loadingTask.destroy();
  }
}

/** One page as a picture for the preview window. */
export async function pdfPagePreview(file: File, pageNumber: number): Promise<{ pageCount: number; image: Blob }> {
  const pdf = await openPdf(file);
  try {
    const { canvas } = await renderPage(pdf, pageNumber, 110);
    const image = await toBlob(canvas, "image/jpeg", 0.85);
    release(canvas);
    return { pageCount: pdf.numPages, image };
  } finally {
    await pdf.loadingTask.destroy();
  }
}

export async function pdfPreview(file: File): Promise<{ pageCount: number; thumbnail: Blob }> {
  const pdf = await openPdf(file);
  try {
    const { canvas } = await renderPage(pdf, 1, 72);
    const scale = Math.min(1, 480 / canvas.height);
    const small = drawScaled(canvas, Math.max(1, Math.round(canvas.width * scale)), Math.max(1, Math.round(canvas.height * scale)));
    const thumbnail = await toBlob(small, "image/jpeg", 0.8);
    release(canvas);
    release(small);
    return { pageCount: pdf.numPages, thumbnail };
  } finally {
    await pdf.loadingTask.destroy();
  }
}
