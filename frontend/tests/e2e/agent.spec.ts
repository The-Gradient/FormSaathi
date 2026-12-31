import AxeBuilder from "@axe-core/playwright";
import type { Page, Request } from "@playwright/test";
import JSZip from "jszip";
import { readFile } from "node:fs/promises";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { BLUE, coloursAt, expect, GREEN, jpegInfo, makeImage, RED, test } from "./helpers";

const API = "/api/v1/agent/sessions";
test.use({ allowedApi: API });

// The same text as NOTIFICATION in backend/tests/fakes.py, so the API can confirm the quotes.
const RULES = [
  "HOW TO UPLOAD DOCUMENTS",
  "Photograph: JPG/JPEG, 3.5 cm x 4.5 cm, file size 20 KB to 50 KB, white background.",
  "Signature: JPG, 140 x 60 pixels, size not more than 20 KB, in black ink.",
  "Class 10 certificate: PDF only, not exceeding 200 KB.",
  "OBC certificate (for OBC candidates only): PDF only, not exceeding 200 KB.",
];

async function notification(lines = RULES): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage([595, 842]).drawText("STATE CLERK EXAM 2027. Applications open on 5 January 2027.", { x: 40, y: 780, font, size: 12 });
  const page = doc.addPage([595, 842]);
  lines.forEach((line, i) => page.drawText(line, { x: 40, y: 780 - i * 20, font, size: 11 }));
  return Buffer.from(await doc.save());
}

/** A signature-like drawing on a large sheet of paper, turned clockwise. */
async function makeSignature(page: Page, degrees: number): Promise<Buffer> {
  const base64 = await page.evaluate((degrees) => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 1600, height: 1200 });
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#f4f2ee";
    ctx.fillRect(0, 0, 1600, 1200);
    ctx.translate(800, 600);
    ctx.rotate((degrees * Math.PI) / 180);
    ctx.fillStyle = "#141c50";
    for (let x = -300; x < 300; x += 40) ctx.fillRect(x, x % 80 ? -60 : -20, 14, x % 80 ? 100 : 60);
    ctx.fillRect(-320, 50, 640, 12);
    return canvas.toDataURL("image/jpeg", 0.95).split(",")[1]!;
  }, degrees);
  return Buffer.from(base64, "base64");
}

const jpeg = (name: string, buffer: Buffer) => ({ name, buffer, mimeType: "image/jpeg" });

async function openNotification(page: Page, buffer: Buffer): Promise<void> {
  await page.goto("/form-agent");
  await page.locator('input[type="file"]').setInputFiles({ name: "notice.pdf", buffer, mimeType: "application/pdf" });
}

const slot = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

async function save(page: Page, name: string): Promise<{ name: string; bytes: Buffer }> {
  const link = page.getByRole("link", { name, exact: true });
  const [event] = await Promise.all([page.waitForEvent("download"), link.click()]);
  return { name: event.suggestedFilename(), bytes: await readFile(await event.path()) };
}

async function expectAccessible(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
}

test("prepares every file from a notification, and sends only the notification", async ({ page }) => {
  const posts: Request[] = [];
  page.on("request", (request) => { if (request.method() === "POST") posts.push(request); });
  await page.setViewportSize({ width: 320, height: 640 });
  await openNotification(page, await notification());

  await expect(page.getByRole("heading", { name: "Files for State Clerk Exam 2027" })).toBeFocused();
  await expect(slot(page, "Photograph")).toContainText("JPG, 3.5 × 4.5 cm, 20 to 50 KB");
  await expect(slot(page, "OBC certificate")).toContainText("Only for some applicants: OBC candidates");
  await expect(page.getByText("Please verify")).toBeHidden();
  await expect(page.getByText("scanned page")).toBeHidden();
  await expect(page.getByText("AI-generated summary. Verify with the official notification before applying.")).toBeVisible();
  await slot(page, "Signature").getByText("See the source or change these rules").click();
  await expect(slot(page, "Signature").getByText(/140 x 60 pixels/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Prepare my files" })).toBeDisabled();

  await slot(page, "Photograph").locator('input[type="file"]').setInputFiles(jpeg("ravi-private.jpg", await makeImage(page, 1200, 1600, RED, BLUE)));
  await slot(page, "Signature").locator('input[type="file"]').setInputFiles(jpeg("ravi-sign.jpg", await makeSignature(page, 6)));
  await expect(page.getByText("Still needed: Class 10 certificate.")).toBeVisible();
  await slot(page, "Class 10 certificate").locator('input[type="file"]').setInputFiles([
    jpeg("one.jpg", await makeImage(page, 1000, 1400, GREEN, GREEN, { noise: 20 })),
    jpeg("two.jpg", await makeImage(page, 1000, 1400, BLUE, BLUE, { noise: 20 })),
  ]);
  await expect(slot(page, "Class 10 certificate").getByRole("listitem")).toHaveCount(2);
  await expectAccessible(page);
  await page.getByRole("button", { name: "Prepare my files" }).click();
  await expect(page.getByRole("heading", { name: "Your files pass every check" })).toBeFocused({ timeout: 45_000 });
  await expect(page.getByText(/Photograph: resized to 413 × 531 px. Check by eye: White background/)).toBeVisible();
  await expectAccessible(page);

  const photo = await save(page, "Download Photograph");
  expect(photo.name).toBe("photograph.jpg");
  expect(jpegInfo(photo.bytes)).toEqual({ width: 413, height: 531, dpi: 300 });
  expect(photo.bytes.length).toBeGreaterThanOrEqual(20 * 1024);
  expect(photo.bytes.length).toBeLessThanOrEqual(50 * 1000);

  const signature = await save(page, "Download Signature");
  expect(jpegInfo(signature.bytes)).toMatchObject({ width: 140, height: 60 });
  expect(signature.bytes.length).toBeLessThanOrEqual(20 * 1000);
  // The writing now fills the frame, and its underline is level.
  const [left, right] = await coloursAt(page, signature.bytes, [[0.25, 0.9], [0.75, 0.9]]);
  expect(Math.abs(left![0] - right![0])).toBeLessThan(45);

  const certificate = await save(page, "Download Class 10 certificate");
  expect((await PDFDocument.load(certificate.bytes)).getPageCount()).toBe(2);
  expect(certificate.bytes.length).toBeLessThanOrEqual(200 * 1024);

  const zip = await JSZip.loadAsync((await save(page, "Download all as ZIP")).bytes);
  expect(Object.keys(zip.files).sort()).toEqual(["class-10-certificate.pdf", "photograph.jpg", "signature.jpg"]);

  await page.getByRole("button", { name: "View Class 10 certificate" }).click();
  const preview = page.getByRole("dialog", { name: /Class 10 certificate/ });
  await expect(preview.getByText("Page 1 of 2")).toBeVisible();
  await preview.getByRole("button", { name: "Next" }).click();
  await expect(preview.getByRole("img", { name: "Class 10 certificate, page 2" })).toBeVisible();
  await expectAccessible(page);
  await page.keyboard.press("Escape");
  await expect(preview).toBeHidden();

  const [first, ...later] = posts;
  expect(first!.headers()["content-type"]).toContain("multipart/form-data");
  expect(later.length).toBeGreaterThanOrEqual(3);
  for (const request of later) {
    // Measurements only: small JSON, with no file content and no file names.
    expect(request.headers()["content-type"]).toBe("application/json");
    const body = request.postData()!;
    expect(body.length).toBeLessThan(3000);
    expect(body).not.toMatch(/ravi|base64/);
  }
});

test("says plainly when a file cannot meet the rules, and lets the user fix it", async ({ page }) => {
  await openNotification(page, await notification());
  await slot(page, "Signature").locator('input[type="file"]').setInputFiles(jpeg("s.jpg", await makeImage(page, 800, 600, RED, BLUE)));
  await slot(page, "Signature").getByText("See the source or change these rules").click();
  await slot(page, "Signature").getByLabel("Width").fill("1400");
  await slot(page, "Signature").getByLabel("Height").fill("600");
  await slot(page, "Signature").getByLabel("Maximum KB").fill("2");
  await page.getByRole("button", { name: "Prepare my files" }).click();
  await expect(page.getByRole("heading", { name: "0 of 1 file pass every check" })).toBeVisible({ timeout: 45_000 });
  await expect(page.getByText("Needs attention")).toBeVisible();
  await expect(page.getByText(/Signature: these dimensions do not fit the size limit/)).toBeVisible();
  await expect(page.getByRole("img", { name: "Failed" }).first()).toBeVisible();

  await page.getByRole("button", { name: "Change files or rules" }).click();
  await slot(page, "Signature").getByText("See the source or change these rules").click();
  await slot(page, "Signature").getByLabel("Maximum KB").fill("300");
  await page.getByRole("button", { name: "Prepare my files" }).click();
  await expect(page.getByRole("heading", { name: "Your files pass every check" })).toBeVisible({ timeout: 45_000 });
});

test("asks the AI when the usual steps are not enough", async ({ page }) => {
  await openNotification(page, await notification());
  const photo = slot(page, "Photograph");
  const png = await makeImage(page, 600, 800, RED, BLUE, { type: "image/png" });
  await photo.locator('input[type="file"]').setInputFiles({ name: "p.png", buffer: png, mimeType: "image/png" });
  await photo.getByText("See the source or change these rules").click();
  await photo.getByRole("checkbox", { name: "JPG" }).uncheck();
  await photo.getByRole("checkbox", { name: "PNG" }).check();
  for (const label of ["Width", "Height", "Minimum KB"]) await photo.getByLabel(label).fill("");
  await photo.getByLabel("Maximum KB").fill(String(Math.round(png.length / 2048)));
  await page.getByRole("button", { name: "Prepare my files" }).click();
  await expect(page.getByText("The AI made the picture smaller.")).toBeVisible({ timeout: 45_000 });
  await expect(page.getByRole("heading", { name: "Your files pass every check" })).toBeVisible();
});

test("turns a sideways picture and refuses files it cannot open", async ({ page }) => {
  await openNotification(page, await notification());
  const photo = slot(page, "Photograph");
  await photo.locator('input[type="file"]').setInputFiles(jpeg("wide.jpg", await makeImage(page, 800, 500, RED, BLUE)));
  await expect(photo.getByText(/800 × 500 px/)).toBeVisible();
  await photo.getByRole("button", { name: "Rotate wide.jpg" }).click();
  await expect(photo.getByText(/500 × 800 px/)).toBeVisible();
  await photo.getByRole("button", { name: "Remove wide.jpg" }).click();
  await photo.locator('input[type="file"]').setInputFiles(jpeg("broken.jpg", Buffer.from("not a picture")));
  await expect(photo.getByRole("alert")).toBeVisible();
});

test("reads a scanned notification and warns that digits may be wrong", async ({ page }) => {
  await openNotification(page, await readFile("../backend/tests/fixtures/scanned-notification.pdf"));
  await expect(slot(page, "Photograph")).toContainText("Compare them with page 2 of the notification", { timeout: 30_000 });
  await expect(slot(page, "Photograph")).toContainText("JPG, 3.5 × 4.5 cm, 20 to 50 KB");
});

test("explains problems with the notification", async ({ page }) => {
  await openNotification(page, Buffer.from("%PDF-1.4 broken"));
  await expect(page.getByText("This PDF could not be opened. It may be damaged.")).toBeVisible();
  // The rules on this page do not match what the AI claims, so nothing is confirmed.
  await openNotification(page, await notification(["Upload your photo and signature. Sizes are in the information bulletin."]));
  await expect(slot(page, "Photograph").getByText(/Please verify: width, height, minimum size, maximum size, file type/)).toBeVisible();
});
