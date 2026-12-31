import { readFile } from "node:fs/promises";
import path from "node:path";
import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import { BLUE, coloursAt, download, expect, expectColour, jpegInfo, makePhotoPdf, makeTextPdf, pdfText, RED, test, upload } from "./helpers";

test("converts chosen pages to JPG in a ZIP", async ({ page }) => {
  await page.goto("/pdf-to-images");
  await upload(page, [{ name: "notice.pdf", buffer: await makeTextPdf(12) }]);
  await expect(page.getByText("12 pages")).toBeVisible();
  await page.getByLabel("Pages (optional)").fill("1-2, 11");
  await page.getByRole("button", { name: "Convert" }).click();
  const { name, bytes } = await download(page);
  expect(name).toBe("notice-images.zip");
  const zip = await JSZip.loadAsync(bytes);
  expect(Object.keys(zip.files)).toEqual(["notice-page-01.jpg", "notice-page-02.jpg", "notice-page-11.jpg"]);
  const first = jpegInfo(await zip.file("notice-page-01.jpg")!.async("nodebuffer"));
  expect(first.dpi).toBe(150);
  expect(Math.abs(first.width - 1240)).toBeLessThanOrEqual(1);
});

test("downloads one page directly as PNG", async ({ page }) => {
  await page.goto("/pdf-to-images");
  await upload(page, [{ name: "one.pdf", buffer: await makeTextPdf(1) }]);
  await page.getByText("PNG", { exact: true }).click();
  await page.getByRole("button", { name: "Convert" }).click();
  const { name, bytes } = await download(page);
  expect(name).toBe("one-page-1.png");
  expect(bytes.subarray(1, 4).toString()).toBe("PNG");
});

test("explains a wrong page range", async ({ page }) => {
  await page.goto("/pdf-to-images");
  await upload(page, [{ name: "short.pdf", buffer: await makeTextPdf(2) }]);
  await page.getByLabel("Pages (optional)").fill("1-9");
  await page.getByRole("button", { name: "Convert" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "which has 2 pages" })).toBeVisible();
});

test("converts a 120-page PDF", async ({ page }) => {
  await page.goto("/pdf-to-images");
  await upload(page, [{ name: "long.pdf", buffer: await makeTextPdf(120) }]);
  await page.getByLabel("Resolution").selectOption("96");
  await page.getByRole("button", { name: "Convert" }).click();
  const zip = await JSZip.loadAsync((await download(page)).bytes);
  expect(Object.keys(zip.files)).toHaveLength(120);
});

test("makes a PDF smaller, keeps its text and keeps its pictures correct", async ({ page }) => {
  await page.goto("/compress-pdf");
  const original = await makePhotoPdf(page);
  await upload(page, [{ name: "certificate.pdf", buffer: original }]);
  await page.getByRole("button", { name: "Compress" }).click();
  const { name, bytes } = await download(page);
  await expect(page.getByText("Text can still be selected.")).toBeVisible();
  expect(name).toBe("certificate-compressed.pdf");
  expect(bytes.length).toBeLessThan(original.length * 0.5);
  const text = await pdfText(bytes);
  expect(text).toContain("Certificate number 4821");
  expect(text).toContain("Second page text");

  // Render the smaller PDF and check that colours and orientation survived.
  await page.goto("/pdf-to-images");
  await upload(page, [{ name: "out.pdf", buffer: bytes }]);
  await page.getByRole("button", { name: "Convert" }).click();
  const zip = await JSZip.loadAsync((await download(page)).bytes);
  const [one, two] = await Promise.all(["out-page-1.jpg", "out-page-2.jpg"].map((file) => zip.file(file)!.async("nodebuffer")));
  const [top, bottom] = await coloursAt(page, one!, [[0.5, 0.3], [0.5, 0.75]]);
  expectColour(top, RED);
  expectColour(bottom, BLUE);
  const [dark, light] = await coloursAt(page, two!, [[0.5, 0.3], [0.5, 0.75]]);
  expectColour(dark, [71, 71, 71]);
  expectColour(light, [201, 201, 201]);
});

test("reaches a KB limit by turning pages into images, and says so", async ({ page }) => {
  await page.goto("/compress-pdf");
  await upload(page, [{ name: "certificate.pdf", buffer: await makePhotoPdf(page) }]);
  await page.getByText("A PDF under a KB limit").click();
  await expect(page.getByText("pages will be turned into images")).toBeVisible();
  await page.getByRole("spinbutton", { name: "Maximum size" }).fill("60");
  await page.getByRole("button", { name: "Compress" }).click();
  const { bytes } = await download(page);
  expect(bytes.length).toBeLessThanOrEqual(60_000);
  await expect(page.getByText("text cannot be selected or searched")).toBeVisible();
  const doc = await PDFDocument.load(bytes);
  expect(doc.getPages().map((p) => p.getSize())).toEqual([{ width: 595, height: 842 }, { width: 595, height: 842 }]);
  expect(await pdfText(bytes)).toBe("");
});

test("keeps text when shrinking the pictures is enough for the limit", async ({ page }) => {
  await page.goto("/compress-pdf");
  const original = await makePhotoPdf(page);
  await upload(page, [{ name: "certificate.pdf", buffer: original }]);
  await page.getByText("A PDF under a KB limit").click();
  const limit = Math.floor(original.length / 1000 / 2);
  await page.getByRole("spinbutton", { name: "Maximum size" }).fill(String(limit));
  await page.getByRole("button", { name: "Compress" }).click();
  const { bytes } = await download(page);
  expect(bytes.length).toBeLessThanOrEqual(limit * 1000);
  expect(await pdfText(bytes)).toContain("Certificate number 4821");
});

for (const tool of ["compress-pdf", "pdf-to-images"]) {
  test(`${tool} explains protected and damaged PDFs`, async ({ page }) => {
    await page.goto(`/${tool}`);
    await upload(page, [{ name: "locked.pdf", buffer: await readFile(path.join(__dirname, "../fixtures/password-protected.pdf")) }]);
    await expect(page.getByRole("alert").filter({ hasText: "password-protected" })).toBeVisible();
    await upload(page, [{ name: "broken.pdf", buffer: Buffer.from("not a pdf at all") }]);
    await expect(page.getByRole("alert").filter({ hasText: "could not be opened" })).toBeVisible();
  });
}
