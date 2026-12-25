import { test, expect, type Page } from "@playwright/test";

const url = "http://localhost:3000";
const shots = "test-results/refinement";
async function scene(page: Page, index: number) {
  await expect.poll(() => page.locator("main").getAttribute("data-scene"),
    { timeout: 16000, intervals: [100] }).toBe(String(index));
}
async function formed(page: Page, mode: string) {
  await expect.poll(() => page.locator(`[data-art-mode="${mode}"] canvas`).getAttribute("data-formed"),
    { timeout: 18000, intervals: [100] }).toBe("true");
}
async function advance(page: Page) {
  const before = Number(await page.locator("main").getAttribute("data-scene"));
  await page
    .getByRole("button", { name: "Continue to the next scene", exact: true })
    .click();
  await scene(page, before + 1);
}
async function unlock(page: Page) {
  const alternative = page.getByRole("button", {
    name: "Reveal my secret message",
    exact: true,
  });
  await alternative.focus();
  await page.keyboard.press("Enter");
  await scene(page, 3);
}
async function noOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
}
async function visualOnly(page: Page) {
  await expect(page.locator("main img")).toHaveCount(0);
  await expect(
    page.locator(
      "main h1, main h2, main .art-message, main .progress, main .topbar, main .art-caption",
    ),
  ).toHaveCount(0);
  await noOverflow(page);
}
async function portrait(page: Page) {
  await formed(page, "rose");
  await advance(page);
  await formed(page, "eyes");
  await advance(page);
  await formed(page, "heart");
  await unlock(page);
  await formed(page, "portrait");
}
async function photoMean(page: Page) {
  const image = (await page.locator(".final-art").screenshot()).toString(
    "base64",
  );
  return await page.evaluate(
    (data) =>
      new Promise<number>((resolve) => {
        const image = new Image();
        image.onload = () => {
          const c = document.createElement("canvas");
          c.width = 40;
          c.height = 50;
          const ctx = c.getContext("2d")!;
          ctx.drawImage(image, 0, 0, 40, 50);
          const pixels = ctx.getImageData(0, 0, 40, 50).data;
          let sum = 0;
          for (let i = 0; i < pixels.length; i += 4) sum += pixels[i];
          resolve(sum / 2000);
        };
        image.src = "data:image/png;base64," + data;
      }),
    image,
  );
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 390, height: 650 },
  { width: 320, height: 568 },
  { width: 360, height: 800 },
  { width: 375, height: 812 },
  { width: 393, height: 852 },
  { width: 414, height: 896 },
  { width: 430, height: 932 },
  { width: 844, height: 390 },
  { width: 768, height: 1024 },
  { width: 1440, height: 1000 },
]) {
  test(`responsive visual-only story ${viewport.width}x${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(url);
    await portrait(page);
    await visualOnly(page);
    const canvas = page.locator("[data-art-mode=portrait] canvas");
    const b = (await canvas.boundingBox())!;
    expect(b.width).toBeGreaterThanOrEqual(viewport.width * 0.95);
    expect(b.height).toBeLessThanOrEqual(viewport.height + 1);
    expect(b.height).toBeGreaterThan(viewport.height * 0.8);
    const initial = Number(await canvas.getAttribute("data-columns"));
    await page.setViewportSize({
      width: viewport.width < 360 ? 430 : 320,
      height: 360,
    });
    await expect
      .poll(() => canvas.evaluate((el: HTMLCanvasElement) => el.width))
      .not.toBe(0);
    expect(initial).toBeGreaterThan(0);
    await noOverflow(page);
    await advance(page);
    await expect(page.locator(".final-reveal-photo")).toHaveCSS("opacity", "1");
    await expect(page.locator(".letter-section").last()).toHaveCSS(
      "opacity",
      "1",
    );
    await expect(page.locator(".letter")).toContainText("My beautiful wife,");
    await expect(page.locator(".letter")).toContainText(
      "You are not just my wife.",
    );
    await noOverflow(page);
  });
}

test("missing media remain navigable with accessible controls and the heart alternative", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/images/*.jpg", (r) =>
    r.fulfill({ status: 404, body: "" }),
  );
  await page.route("**/audio/*.mp3", (r) =>
    r.fulfill({ status: 404, body: "" }),
  );
  await page.goto(url);
  await formed(page, "rose");
  await advance(page);
  await formed(page, "eyes");
  await visualOnly(page);
  await advance(page);
  await formed(page, "heart");
  await unlock(page);
  await formed(page, "portrait");
  await visualOnly(page);
  await advance(page);
  await expect(page.locator(".photo-frame")).toContainText(
    "My favourite face belongs here",
  );
  await expect(page.getByRole("button", { name: "Mute music" })).toHaveCount(0);
});

test("selected browser: full-screen portrait, slow blink and final photographic reveal", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(url);
  await portrait(page);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  // WebKit applies media changes asynchronously; wait for the new live engine.
  await expect(page.locator("[data-art-mode=portrait] canvas")).toHaveAttribute(
    "data-formed", "false",
  );
  await formed(page, "portrait");
  await visualOnly(page);
  await page.locator("canvas").dispatchEvent("art-gesture");
  await expect
    .poll(
      async () =>
        Number(await page.locator("canvas").getAttribute("data-blink-closure")),
      { intervals: [30, 30], timeout: 3000 },
    )
    .toBeGreaterThan(0.4);
  await page.screenshot({
    path: `${shots}/browser-${process.env.PLAYWRIGHT_WEBKIT ? "webkit" : "chromium"}-portrait.png`,
  });
  await advance(page);
  await expect(page.locator(".art-final canvas")).toHaveAttribute(
    "data-reveal",
    "1",
    { timeout: 12000 },
  );
  expect(await photoMean(page)).toBeGreaterThan(40);
  await noOverflow(page);
});
