import { loadPdf } from "@/models/pdfOps";

export { compressPdfKeepText, imagesToPdf, pageImagesToPdf } from "@/models/pdfOps";

/** Fails with a clear message when the file is not a PDF we can open. */
export async function checkPdf(file: Blob): Promise<void> {
  await loadPdf(file);
}
