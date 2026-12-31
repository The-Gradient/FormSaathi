import type { PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { type AnyCanvas, createCanvas, fitWithinPixels } from "./canvas";
import { UserError } from "./errors";

/** Opens a PDF with pdf.js, which is downloaded only when this is first called. */
export async function openPdf(file: Blob): Promise<PDFDocumentProxy> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";
  pdfjs.GlobalWorkerOptions.rendererSrc = "/pdfjs/pdf.renderer.min.mjs";
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    cMapUrl: "/pdfjs/cmaps/",
    standardFontDataUrl: "/pdfjs/standard_fonts/",
    wasmUrl: "/pdfjs/wasm/",
    iccUrl: "/pdfjs/iccs/",
  });
  try {
    return await task.promise;
  } catch (error) {
    await task.destroy();
    if (error instanceof pdfjs.PasswordException) {
      throw new UserError("This PDF is password-protected. Remove the password first, then try again.");
    }
    if (error instanceof pdfjs.InvalidPDFException) {
      throw new UserError("This PDF could not be opened. It may be damaged or not a real PDF file.");
    }
    throw error;
  }
}

export interface RenderedPage {
  canvas: AnyCanvas;
  widthPt: number;
  heightPt: number;
}

export async function renderPage(pdf: PDFDocumentProxy, pageNumber: number, dpi: number): Promise<RenderedPage> {
  const page = await pdf.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  const [width] = fitWithinPixels((base.width * dpi) / 72, (base.height * dpi) / 72);
  const viewport = page.getViewport({ scale: width / base.width });
  const canvas = createCanvas(Math.max(1, Math.round(viewport.width)), Math.max(1, Math.round(viewport.height))) as HTMLCanvasElement;
  await page.render({ canvas, viewport, background: "#ffffff" }).promise;
  page.cleanup();
  return { canvas, widthPt: base.width, heightPt: base.height };
}
