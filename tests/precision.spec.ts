import { test, expect, type Page } from "@playwright/test";
import sharp from "sharp";
import { mkdir, readFile, writeFile, copyFile } from "node:fs/promises";
import { createHash } from "node:crypto";
const base = "http://localhost:3000",
  out = "test-results/accuracy";
async function stage(p: Page, n: number) {
  await expect.poll(() => p.locator("main").getAttribute("data-scene"), {
    timeout: 18000, intervals: [100],
  }).toBe(String(n));
}
async function formed(p: Page) {
  await p.bringToFront();
  try {
    await expect.poll(() => p.locator("canvas").getAttribute("data-formed"), {
      timeout: 15000, intervals: [100],
    }).toBe("true");
  } catch (error) {
    console.log(
      "Formation diagnostic",
      await p.evaluate(() => ({
        hidden: document.hidden,
        reduce: matchMedia("(prefers-reduced-motion: reduce)").matches,
        stage: document.querySelector("main")?.getAttribute("data-scene"),
        canvas: document.querySelector("canvas")?.dataset,
      })),
    );
    throw error;
  }
}
async function next(p: Page) {
  await p.waitForTimeout(250);
  await p
    .getByRole("button", { name: "Continue to the next scene", exact: true })
    .click();
}
async function face(p: Page) {
  await formed(p);
  await next(p);
  await stage(p, 1);
  await formed(p);
  await next(p);
  await stage(p, 2);
  await formed(p);
  await p
    .getByRole("button", { name: "Reveal my secret message", exact: true })
    .focus();
  await p.keyboard.press("Enter");
  await stage(p, 3);
  await formed(p);
}
async function live(p: Page) {
  await p.emulateMedia({ reducedMotion: "no-preference" });
  await expect(p.locator("canvas")).toHaveAttribute("data-formed", "false");
  await formed(p);
}
async function blink(p: Page, label: string) {
  await p.locator("canvas").dispatchEvent("art-gesture");
  await expect
    .poll(
      async () =>
        Number(await p.locator("canvas").getAttribute("data-blink-closure")),
      { intervals: [20, 20], timeout: 3000 },
    )
    .toBeGreaterThan(0.35);
  await p.screenshot({ path: `${out}/${label}-half.png` });
  await p.waitForTimeout(1100);
  await p.locator("canvas").dispatchEvent("art-gesture");
  await expect
    .poll(
      async () =>
        Number(await p.locator("canvas").getAttribute("data-blink-closure")),
      { intervals: [20, 20], timeout: 3000 },
    )
    .toBeGreaterThan(0.97);
  await p.screenshot({ path: `${out}/${label}-closed.png` });
  await p.waitForTimeout(1100);
}
async function noOverflow(p: Page) {
  expect(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBeTruthy();
}
async function renderedPortrait(p: Page) {
  const camera = JSON.parse(
    (await p.locator("canvas").getAttribute("data-camera"))!,
  ) as { x: number; y: number; w: number; h: number };
  const image = await p.locator("canvas").screenshot();
  const meta = await sharp(image).metadata();
  const dpr = meta.width! / 390;
  return sharp(image)
    .extract({
      left: Math.max(0, Math.round(camera.x * dpr)),
      top: Math.round(camera.y * dpr),
      width: Math.min(meta.width!, Math.floor(camera.w * dpr)),
      height: Math.floor(camera.h * dpr),
    })
    .png()
    .toBuffer();
}
function correlation(a: Buffer, b: Buffer) {
  let ma = 0,
    mb = 0;
  for (let i = 0; i < a.length; i++) {
    ma += a[i];
    mb += b[i];
  }
  ma /= a.length;
  mb /= b.length;
  let cov = 0,
    va = 0,
    vb = 0;
  for (let i = 0; i < a.length; i++) {
    cov += (a[i] - ma) * (b[i] - mb);
    va += (a[i] - ma) ** 2;
    vb += (b[i] - mb) ** 2;
  }
  return cov / Math.sqrt(va * vb);
}

test("wife1 photographic ASCII: sources, six density comparisons, blinking, heart, final photo and replay", async ({
  browser,
}) => {
  test.skip(
    !!process.env.PLAYWRIGHT_WEBKIT,
    "CDP touch recording is Chromium-only",
  );
  test.setTimeout(240000);
  await mkdir(out, { recursive: true });
  const media = [
    "public/images/eyes.jpg",
    "public/images/wife1.jpg",
    "public/images/wife.jpg",
    "public/audio/music.mp3",
  ];
  const hash = async () =>
    Promise.all(
      media.map(async (p) =>
        createHash("sha256")
          .update(await readFile(p))
          .digest("hex"),
      ),
    );
  const before = await hash();
  const c = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
      recordVideo: { dir: `${out}/video`, size: { width: 390, height: 844 } },
    }),
    p = await c.newPage(),
    errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play;
    (window as unknown as { plays: number }).plays = 0;
    HTMLMediaElement.prototype.play = function () {
      (window as unknown as { plays: number }).plays++;
      return play.call(this);
    };
  });
  await p.emulateMedia({ reducedMotion: "reduce" });
  await p.goto(base);
  await p.bringToFront();
  await formed(p);
  await next(p);
  await stage(p, 1);
  await live(p);
  await p.screenshot({ path: `${out}/eyes-open.png` });
  await blink(p, "eyes");
  await next(p);
  await stage(p, 2);
  await formed(p);
  await expect(
    p.getByText("Hold my heart for 3 seconds ♡", { exact: true }),
  ).toBeVisible();
  await p.screenshot({ path: `${out}/heart-instruction.png` });
  const target = p.getByRole("button", {
      name: "Hold my heart for 3 seconds.",
      exact: true,
    }),
    box = (await target.boundingBox())!,
    finger = { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    cdp = await c.newCDPSession(p);
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [finger],
  });
  await p.waitForTimeout(650);
  await expect(
    p.getByText("Keep holding, my love...", { exact: true }),
  ).toBeVisible();
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await p.waitForTimeout(400);
  await stage(p, 2);
  await expect(p.locator(".heart-progress circle")).toHaveCSS(
    "stroke-dashoffset",
    "628px",
  );
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [finger],
  });
  await p.waitForTimeout(3300);
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await stage(p, 3);
  await formed(p);
  await expect(p.locator("canvas")).toHaveAttribute(
    "data-source-image",
    /\/images\/wife1.jpg$/,
  );
  await expect(p.locator("canvas")).toHaveAttribute(
    "data-source-crop",
    JSON.stringify({ x: 0, y: 0, width: 1, height: 1 }),
  );
  expect(
    Number(await p.locator("canvas").getAttribute("data-glyph-palette")),
  ).toBeGreaterThanOrEqual(50);
  await expect(p.locator("img")).toHaveCount(0);
  const src = await sharp("public/images/wife1.jpg")
    .rotate()
    .resize(390)
    .png()
    .toBuffer();
  await writeFile(`${out}/original-wife1.png`, src);
  await copyFile(
    "test-results/precision/02-corresponding-ascii-face.png",
    `${out}/previous-ascii.png`,
  ).catch(() => {});
  const sourceSmall = await sharp(src)
      .resize(64, 61)
      .greyscale()
      .raw()
      .toBuffer(),
    metrics: Record<string, number> = {};
  if (!process.env.PLAYWRIGHT_PRODUCTION) {
    await p.emulateMedia({ reducedMotion: "reduce" });
    await p.waitForTimeout(200);
    for (const columns of [150, 180, 220, 260, 300, 350]) {
      await p
        .locator("canvas")
        .evaluate(
          (el, n) =>
            el.dispatchEvent(
              new CustomEvent("art-density", { detail: { columns: n } }),
            ),
          columns,
        );
      await expect(p.locator("canvas")).toHaveAttribute(
        "data-columns",
        String(columns),
      );
      await p.screenshot({ path: `${out}/portrait-${columns}.png` });
      const crop = await renderedPortrait(p);
      await sharp(crop)
        .resize(390)
        .toFile(`${out}/portrait-${columns}-image.png`);
      metrics[columns] = correlation(
        sourceSmall,
        await sharp(crop).resize(64, 61).greyscale().raw().toBuffer(),
      );
    }
    await writeFile(`${out}/similarity.json`, JSON.stringify(metrics, null, 2));
    await p.emulateMedia({ reducedMotion: "no-preference" });
    await expect(p.locator("canvas")).toHaveAttribute("data-formed", "false");
    await formed(p);
  }
  await p.screenshot({ path: `${out}/portrait-open.png` });
  const portrait = await renderedPortrait(p);
  await sharp({
    create: { width: 780, height: 373, channels: 3, background: "#000" },
  })
    .composite([
      { input: await sharp(src).resize(390, 373).toBuffer(), left: 0, top: 0 },
      {
        input: await sharp(portrait).resize(390, 373).toBuffer(),
        left: 390,
        top: 0,
      },
    ])
    .toFile(`${out}/private-wife1-ascii-comparison.png`);
  await blink(p, "portrait");
  await p.waitForTimeout(2200);
  await p.screenshot({ path: `${out}/hair-motion.png` });
  await next(p);
  await stage(p, 4);
  await expect(p.locator(".art-final canvas")).toHaveAttribute(
    "data-source-image",
    /\/images\/wife.jpg$/,
  );
  await expect(p.locator(".art-final canvas")).toHaveAttribute(
    "data-reveal",
    "1",
    { timeout: 12000 },
  );
  await expect(p.locator("img")).toHaveAttribute("src", /\/images\/wife.jpg$/);
  await p.screenshot({ path: `${out}/final-original.png` });
  await expect(p.locator(".letter-section").last()).toHaveCSS("opacity", "1", {
    timeout: 90000,
  });
  await p.getByRole("button", { name: "Sending You a Virtual Hug" }).click();
  await expect(p.locator(".hug-message")).toBeVisible();
  await p.getByRole("button", { name: "Replay Our Story" }).click();
  await stage(p, 0);
  expect(
    await p.evaluate(() => (window as unknown as { plays: number }).plays),
  ).toBe(1);
  expect(await hash()).toEqual(before);
  expect(errors).toEqual([]);
  await c.close();
});

for (const viewport of [
  { width: 390, height: 844 },
  { width: 375, height: 812 },
  { width: 393, height: 852 },
  { width: 414, height: 896 },
  { width: 430, height: 932 },
  { width: 844, height: 390 },
  { width: 1440, height: 1000 },
]) {
  test(`complete wife1 contain and rose safety ${viewport.width}x${viewport.height}`, async ({
    page: p,
  }) => {
    p.on("pageerror", (e) => console.log("RENDER ERROR", e.message));
    await p.setViewportSize(viewport);
    await p.emulateMedia({ reducedMotion: "reduce" });
    await p.goto(base);
    await p.bringToFront();
    await formed(p);
    const bounds = JSON.parse(
        (await p.locator("canvas").getAttribute("data-projected-bounds"))!,
      ),
      safe = JSON.parse(
        (await p.locator("canvas").getAttribute("data-safety-bounds"))!,
      );
    expect(bounds.top).toBeGreaterThanOrEqual(safe.top - 1);
    expect(bounds.bottom).toBeLessThanOrEqual(safe.bottom + 1);
    expect(bounds.left).toBeGreaterThanOrEqual(safe.left - 1);
    expect(bounds.right).toBeLessThanOrEqual(safe.right + 1);
    const shot = `${out}/viewport-${viewport.width}x${viewport.height}-${process.env.PLAYWRIGHT_WEBKIT ? "webkit" : "chromium"}`;
    await p.screenshot({ path: `${shot}-rose.png` });
    await face(p);
    const camera = JSON.parse(
      (await p.locator("canvas").getAttribute("data-camera"))!,
    );
    expect(camera.w / camera.h).toBeCloseTo(1206 / 1152, 4);
    expect(camera.x).toBeGreaterThanOrEqual(-0.01);
    expect(camera.y).toBeGreaterThanOrEqual(-0.01);
    expect(camera.x + camera.w).toBeLessThanOrEqual(viewport.width + 0.1);
    expect(camera.y + camera.h).toBeLessThanOrEqual(viewport.height + 0.1);
    await noOverflow(p);
    const faceShot = await p.screenshot({ path: `${shot}-portrait.png` });
    expect((await sharp(faceShot).stats()).channels[0].mean).toBeGreaterThan(2);
    await next(p);
    await stage(p, 4);
    await expect(p.locator("img")).toBeVisible();
    await noOverflow(p);
    await p.screenshot({ path: `${shot}-final.png` });
  });
}

test("full rose motion envelope: bud, opening, peak rotation, sway and release remain inside safe rectangle", async ({
  page: p,
}) => {
  test.skip(
    !!process.env.PLAYWRIGHT_PRODUCTION,
    "Timeline seeking is development-only",
  );
  test.setTimeout(90000);
  await mkdir(out, { recursive: true });
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto(base);
  await p.bringToFront();
  await expect(p.locator("canvas")).toHaveAttribute(
    "data-renderer",
    "depth-buffered-glyph-rose",
  );
  // Inspect painted pixels independently of the geometry's diagnostic bounds.
  const paintedBounds = async () => {
    const bounds = await p.locator("canvas").evaluate((el) => {
      const canvas = el as HTMLCanvasElement;
      const data = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
      let left = canvas.width, top = canvas.height, right = 0, bottom = 0;
      for (let y = 0; y < canvas.height; y++)
        for (let x = 0; x < canvas.width; x++) {
          const i = (y * canvas.width + x) * 4;
          if (data[i + 3] < 3 || data[i] + data[i + 1] + data[i + 2] < 4) continue;
          left = Math.min(left, x); right = Math.max(right, x + 1);
          top = Math.min(top, y); bottom = Math.max(bottom, y + 1);
        }
      const dpr = canvas.width / canvas.getBoundingClientRect().width;
      return { left: left / dpr, top: top / dpr, right: right / dpr, bottom: bottom / dpr };
    });
    const safe = JSON.parse((await p.locator("canvas").getAttribute("data-safety-bounds"))!);
    expect(bounds.left).toBeGreaterThanOrEqual(safe.left - 1);
    expect(bounds.top).toBeGreaterThanOrEqual(safe.top - 1);
    expect(bounds.right).toBeLessThanOrEqual(safe.right + 1);
    expect(bounds.bottom).toBeLessThanOrEqual(safe.bottom + 1);
  };
  for (const seconds of [0.5, 1.5, 2.9, 5.6, 8.5, 12.5, 16, 25, 40, 55, 80, 120]) {
    await p
      .locator("canvas")
      .evaluate(
        (el, s) =>
          el.dispatchEvent(
            new CustomEvent("rose-time", { detail: { seconds: s } }),
          ),
        seconds,
      );
    await p.waitForTimeout(150);
    const b = JSON.parse(
        (await p.locator("canvas").getAttribute("data-projected-bounds"))!,
      ),
      s = JSON.parse(
        (await p.locator("canvas").getAttribute("data-safety-bounds"))!,
      );
    if (seconds >= 2.9) {
      expect(b.top).toBeGreaterThanOrEqual(s.top - 1);
      expect(b.bottom).toBeLessThanOrEqual(s.bottom + 1);
      expect(b.left).toBeGreaterThanOrEqual(s.left - 1);
      expect(b.right).toBeLessThanOrEqual(s.right + 1);
    }
    await paintedBounds();
    if ([5.6, 8.5, 12.5, 40, 80].includes(seconds))
      await p.screenshot({ path: `${out}/rose-${seconds}s.png` });
  }
  await p
    .locator("canvas")
    .evaluate(() => window.dispatchEvent(new Event("story-release")));
  await p.waitForTimeout(650);
  await paintedBounds();
  await p.screenshot({ path: `${out}/rose-release.png` });
});
