import {
  BLUE, coloursAt, download, expect, expectColour, GREEN, jpegInfo, makeImage, pdfImages, RED, test, upload, withExifRotation,
} from "./helpers";

test("compresses a camera photo to just under the KB limit", async ({ page }) => {
  await page.goto("/compress-image");
  await upload(page, [{ name: "my photo.jpg", buffer: await makeImage(page, 3000, 2000, RED, BLUE) }]);
  await page.getByRole("button", { name: "50 KB" }).click();
  await page.getByRole("button", { name: "Compress" }).click();
  const { name, bytes } = await download(page);
  expect(name).toBe("my photo-50kb.jpg");
  expect(bytes.length).toBeLessThanOrEqual(50_000);
  expect(bytes.length).toBeGreaterThan(40_000);
  const { width, height } = jpegInfo(bytes);
  expect(width / height).toBeCloseTo(1.5, 1);
  await expect(page.getByText("The width and height were reduced")).toBeVisible();
});

test("says when a picture cannot reach the minimum size", async ({ page }) => {
  await page.goto("/compress-image");
  await upload(page, [{ name: "tiny.jpg", buffer: await makeImage(page, 60, 60, RED, BLUE, { noise: 0 }) }]);
  await page.getByLabel("Minimum size").fill("20");
  await page.getByRole("button", { name: "Compress" }).click();
  await expect(page.getByText("This is smaller than the 20 KB minimum")).toBeVisible();
});

test("resizes to exact centimetres, DPI and a KB range", async ({ page }) => {
  await page.goto("/resize-image");
  await upload(page, [{ name: "photo.jpg", buffer: await makeImage(page, 1600, 1200, RED, BLUE) }]);
  await page.getByLabel("Unit").selectOption("cm");
  await page.getByLabel("Keep the original proportions").uncheck();
  await page.getByLabel("Width").fill("3.5");
  await page.getByLabel("Height").fill("4.5");
  await page.getByLabel("Maximum size").fill("50");
  await page.getByLabel("Minimum size").fill("20");
  await expect(page.getByText("The file will be 276 × 354 px.")).toBeVisible();
  await page.getByRole("button", { name: "Resize" }).click();
  const { name, bytes } = await download(page);
  expect(name).toBe("photo-276x354.jpg");
  expect(jpegInfo(bytes)).toEqual({ width: 276, height: 354, dpi: 200 });
  expect(bytes.length).toBeLessThanOrEqual(50_000);
  expect(bytes.length).toBeGreaterThanOrEqual(20 * 1024);
});

test("explains when exact dimensions cannot fit the KB limit", async ({ page }) => {
  await page.goto("/resize-image");
  await upload(page, [{ name: "photo.jpg", buffer: await makeImage(page, 1600, 1200, RED, BLUE) }]);
  await page.getByLabel("Maximum size").fill("5");
  await page.getByRole("button", { name: "Resize" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "smallest possible file" })).toBeVisible();
});

test("keeps proportions and saves PNG", async ({ page }) => {
  await page.goto("/resize-image");
  await upload(page, [{ name: "sign.png", buffer: await makeImage(page, 800, 400, GREEN, BLUE, { type: "image/png" }) }]);
  await page.getByLabel("Width").fill("200");
  await expect(page.getByLabel("Height")).toHaveValue("100");
  await page.getByText("PNG", { exact: true }).click();
  await page.getByRole("button", { name: "Resize" }).click();
  const { name, bytes } = await download(page);
  expect(name).toBe("sign-200x100.png");
  expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([200, 100]);
});

test("applies the camera's rotation", async ({ page }) => {
  await page.goto("/compress-image");
  const sideways = withExifRotation(await makeImage(page, 1200, 800, RED, BLUE));
  await upload(page, [{ name: "phone.jpg", buffer: sideways }]);
  await expect(page.getByText("800 × 1200 px")).toBeVisible();
  await page.getByRole("button", { name: "200 KB", exact: true }).click();
  await page.getByRole("button", { name: "Compress" }).click();
  const { bytes } = await download(page);
  const { width, height } = jpegInfo(bytes);
  expect(width).toBeLessThan(height);
  // A clockwise turn moves the top half (red) to the right.
  const [left, right] = await coloursAt(page, bytes, [[0.2, 0.5], [0.8, 0.5]]);
  expectColour(left, BLUE);
  expectColour(right, RED);
});

test("rejects a file that is not a picture", async ({ page }) => {
  await page.goto("/compress-image");
  await upload(page, [{ name: "notes.jpg", buffer: Buffer.from("this is not a picture") }]);
  await expect(page.getByRole("alert").filter({ hasText: "could not be opened as a picture" })).toBeVisible();
});

test("works in browsers without canvas support in workers", async ({ page }) => {
  await page.addInitScript(() => { Reflect.deleteProperty(window, "OffscreenCanvas"); });
  await page.goto("/compress-image");
  await upload(page, [{ name: "photo.jpg", buffer: await makeImage(page, 1200, 900, RED, BLUE) }]);
  await page.getByRole("button", { name: "Compress" }).click();
  const { bytes } = await download(page);
  expect(bytes.length).toBeLessThanOrEqual(50_000);
});

test("combines pictures into a PDF in the chosen order and rotation", async ({ page }) => {
  await page.goto("/images-to-pdf");
  await upload(page, [
    { name: "a.jpg", buffer: await makeImage(page, 600, 900, RED, RED) },
    { name: "b.jpg", buffer: await makeImage(page, 600, 900, GREEN, BLUE) },
    { name: "c.jpg", buffer: await makeImage(page, 300, 300, BLUE, BLUE) },
  ]);
  await page.getByRole("button", { name: "Move page 2 earlier" }).click();
  await page.getByRole("button", { name: "Rotate page 1" }).click();
  await page.getByRole("button", { name: "Remove page 3" }).click();
  await page.getByRole("button", { name: "Create PDF" }).click();
  const { bytes } = await download(page);
  const pages = await pdfImages(bytes);
  expect(pages.map(({ page: size }) => [Math.round(size.width), Math.round(size.height)])).toEqual([[842, 595], [595, 842]]);
  // Turned clockwise, the green top half ends up on the right.
  const [left, right] = await coloursAt(page, pages[0]!.jpeg, [[0.2, 0.5], [0.8, 0.5]]);
  expectColour(left, BLUE);
  expectColour(right, GREEN);
  expectColour((await coloursAt(page, pages[1]!.jpeg, [[0.5, 0.5]]))[0], RED);
});

test("makes PDF pages in the shape of each picture", async ({ page }) => {
  await page.goto("/images-to-pdf");
  await upload(page, [{ name: "wide.jpg", buffer: await makeImage(page, 1000, 500, RED, BLUE) }]);
  await page.getByText("Fit to image", { exact: true }).click();
  await page.getByLabel("Margin").selectOption("0");
  await page.getByRole("button", { name: "Create PDF" }).click();
  const [only] = await pdfImages((await download(page)).bytes);
  expect(only!.page.width / only!.page.height).toBeCloseTo(2, 2);
});
