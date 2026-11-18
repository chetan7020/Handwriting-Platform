import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import process from "node:process";
import { chromium } from "playwright";

const site = "http://127.0.0.1:44122";
const output = resolve(
  process.env.HANDWRITING_WEB_ARTIFACTS ?? "artifacts/web-e2e",
);
const vite = spawn(
  process.execPath,
  [
    "node_modules/vite/bin/vite.js",
    "preview",
    "apps/web",
    "--config",
    "apps/web/vite.config.ts",
    "--host",
    "127.0.0.1",
    "--port",
    "44122",
    "--strictPort",
  ],
  {
    cwd: process.cwd(),
    env: {
      ...process.env,
      HANDWRITING_WEB_API: process.env.HANDWRITING_API_URL,
    },
    stdio: "inherit",
  },
);
let browser;
try {
  await mkdir(output, { recursive: true });
  for (let i = 0; i < 50; i++) {
    if (
      await fetch(site).then(
        (response) => response.ok,
        () => false,
      )
    )
      break;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  browser = await chromium.launch({
    executablePath: process.env.HANDWRITING_CHROMIUM || undefined,
  });
  const page = await browser.newPage({
    viewport: { width: 1365, height: 900 },
    acceptDownloads: true,
  });
  page.setDefaultTimeout(15_000);
  await page.goto(site);
  await page.keyboard.press("Tab");
  assert.equal(
    await page.evaluate(() => globalThis.document.activeElement?.textContent),
    "Skip to notebook",
  );
  await page.keyboard.press("Enter");
  assert.equal(
    await page.evaluate(() => globalThis.document.activeElement?.id),
    "notebook",
  );
  const unlock = async () => {
    await page
      .getByLabel("Local access token")
      .fill(process.env.HANDWRITING_TEST_ALICE);
    await page.getByRole("button", { name: "Unlock workspace" }).click();
  };
  await page.getByLabel("Local access token").fill("incorrect_".repeat(4));
  await page.getByRole("button", { name: "Unlock workspace" }).click();
  await page.getByText(/access token was rejected/).waitFor();
  assert.ok(
    await page.getByRole("button", { name: "Generate preview" }).isDisabled(),
  );
  await unlock();
  await page.getByLabel("Paper color").selectOption("#fffdf7");
  await page.getByLabel("Margin guide").check();
  await page.getByLabel("Page numbers").check();
  await page.getByLabel("Variation seed").fill("123");
  const submitted = page.waitForRequest((request) =>
    request.url().endsWith("/v1/render-jobs"),
  );
  await page.getByRole("button", { name: "Generate preview" }).click();
  const { style } = (await submitted).postDataJSON();
  assert.equal(style.paperColor, "#fffdf7");
  assert.equal(style.marginLine, true);
  assert.equal(style.pageNumbers, true);
  assert.equal(style.seed, 123);
  await page
    .getByRole("img", { name: "Rendered page 1" })
    .waitFor({ timeout: 90_000 });
  await page.getByLabel("Preview page").selectOption("2");
  await page.getByRole("img", { name: "Rendered page 2" }).waitFor();
  await page.getByLabel("Zoom").selectOption("125");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF" }).click();
  const pdf = await download;
  assert.match(pdf.suggestedFilename(), /^[a-zA-Z0-9_-]+\.pdf$/);
  const path = join(output, "demo-export.pdf");
  await pdf.saveAs(path);
  execFileSync("qpdf", ["--check", path], { stdio: "inherit" });
  assert.ok(
    Number(
      execFileSync("qpdf", ["--show-npages", path], {
        encoding: "utf8",
      }).trim(),
    ) >= 2,
  );
  await page.getByLabel("Zoom").selectOption("100");
  await page
    .getByRole("img", { name: "Rendered page 2" })
    .evaluate((img) => img.decode());
  await page.screenshot({
    path: join(output, "desktop-preview.png"),
    fullPage: true,
  });
  const note = page.getByLabel("Note text");
  await note.fill("Retain this text");
  assert.ok(
    await page.getByRole("button", { name: "Download PDF" }).isDisabled(),
  );
  await page.getByLabel("Import UTF-8 text").setInputFiles({
    name: "broken.txt",
    mimeType: "text/plain",
    buffer: Buffer.from([0xc0, 0xaf]),
  });
  await page
    .getByRole("alert")
    .getByText(/valid UTF-8/)
    .waitFor();
  assert.equal(await note.inputValue(), "Retain this text");
  await page.getByLabel("Import UTF-8 text").setInputFiles({
    name: "imported.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Hello!\r\nThank you."),
  });
  await page.waitForFunction(
    () =>
      globalThis.document.querySelector("textarea").value ===
      "Hello!\nThank you.",
  );
  await page.getByLabel("Keep draft in this tab after reload").check();
  await page.reload();
  assert.equal(await note.inputValue(), "Hello!\nThank you.");
  await unlock();

  const templateDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download A4 template" }).click();
  assert.equal(
    (await templateDownload).suggestedFilename(),
    "capture-template.pdf",
  );
  await page.getByLabel("Profile name").fill("Browser synthetic");
  await page
    .getByLabel("Capture image", { exact: true })
    .setInputFiles(process.env.HANDWRITING_SYNTHETIC_CAPTURE);
  await page.getByRole("button", { name: "Build font" }).click();
  await page
    .getByRole("button", { name: "Use this profile" })
    .waitFor({ timeout: 90_000 });
  assert.match(
    await page.getByTestId("capture-coverage").textContent(),
    /76 of 76/,
  );
  await page.getByLabel("Characters to correct").fill("A");
  await page
    .getByLabel("Replacement capture")
    .setInputFiles(process.env.HANDWRITING_SYNTHETIC_CAPTURE);
  await page.getByRole("button", { name: "Save correction" }).click();
  console.log("Browser submitted a selective correction");
  await page
    .getByText("Updated A", { exact: true })
    .waitFor({ timeout: 90_000 });
  await page.getByRole("button", { name: "Use this profile" }).click();
  console.log("Browser selected the corrected profile");
  await page.getByRole("button", { name: "Generate preview" }).click();
  await page
    .getByRole("img", { name: "Rendered page 1" })
    .waitFor({ timeout: 90_000 });
  const customDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF" }).click();
  const custom = join(output, "capture-export.pdf");
  await (await customDownload).saveAs(custom);
  execFileSync("qpdf", ["--check", custom], { stdio: "inherit" });
  assert.match(
    execFileSync("pdffonts", [custom], { encoding: "utf8" }),
    /PrivateHandwriting/,
  );
  assert.match(
    execFileSync("pdftotext", [custom, "-"], { encoding: "utf8" }),
    /Hello!/,
  );
  await page.screenshot({
    path: join(output, "desktop-capture.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  const target = await page
    .getByRole("button", { name: "Previous page" })
    .boundingBox();
  assert.ok(target.width >= 44 && target.height >= 44);
  assert.ok(
    await page.evaluate(
      () =>
        globalThis.document.documentElement.scrollWidth <=
        globalThis.innerWidth,
    ),
  );
  await page.getByRole("button", { name: "Generate preview" }).focus();
  assert.equal(
    await page.evaluate(() => globalThis.document.activeElement?.textContent),
    "Generate preview",
  );
  await page.screenshot({ path: join(output, "mobile.png"), fullPage: true });
  console.log(
    "PASS: browser demo, UTF-8 import/reload, private capture/correction, generated-font export and mobile layout",
  );
} finally {
  await browser?.close();
  if (vite.exitCode === null && vite.signalCode === null) {
    const closed = once(vite, "exit");
    vite.kill();
    await closed;
  }
}
