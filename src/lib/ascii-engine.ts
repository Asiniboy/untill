import {
  faceCalibration,
  portraitRegistration,
  originalPortraitContours,
} from "@/config/face";
import { story } from "@/config/story";
import { prepareLuminance } from "./image-detail";
import { TenderBlink, eyeSample, hairDisplacement } from "./portrait-motion";

export type ArtMode = "eyes" | "heart" | "portrait" | "final";
type RegionMap = typeof story.ascii.regions.eyes;
type Snapshot = {
  x: Float32Array;
  y: Float32Array;
  light: Float32Array;
  glyph: Uint16Array;
  count: number;
};
// Only the last visible character positions cross a scene boundary. No photographic layer.
let handoff: Snapshot | null = null;
let handoffGeneration = 0;
export function resetArtHandoff() {
  handoff = null;
  handoffGeneration++;
}
export function acceptRoseHandoff(data: {
  x: Float32Array;
  y: Float32Array;
  count: number;
}) {
  handoff = {
    ...data,
    light: new Float32Array(data.count),
    glyph: new Uint16Array(data.count),
  };
}
const clamp = (n: number, min = 0, max = 1) => Math.max(min, Math.min(max, n));
const smooth = (n: number) => {
  const p = clamp(n);
  return p * p * (3 - 2 * p);
};
const hash = (i: number) => {
  const n = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return n - Math.floor(n);
};
function ellipse(x: number, y: number, r: number[]) {
  const [cx, cy, rx, ry, angle] = r;
  if (!rx || !ry) return 0;
  const dx = x - cx,
    dy = y - cy,
    c = Math.cos(angle),
    s = Math.sin(angle);
  return (
    1 -
    smooth(
      (Math.hypot((dx * c + dy * s) / rx, (-dx * s + dy * c) / ry) - 0.65) /
        0.55,
    )
  );
}
function inPolygon(x: number, y: number, polygon: number[][]) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i],
      b = polygon[j];
    if (
      a[1] > y !== b[1] > y &&
      x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]
    )
      inside = !inside;
  }
  return inside;
}
export function heartPoint(i: number, count: number) {
  // Rejection sampling gives the lobes an even density, avoiding a bright central spine.
  let x = 0,
    y = 0;
  for (let attempt = 0; attempt < 50; attempt++) {
    const seed = i * 53 + attempt * 2 + count;
    x = (hash(seed + 1) * 2 - 1) * 1.18;
    y = (hash(seed + 2) * 2 - 1) * 1.23;
    if ((x * x + y * y - 1) ** 3 - x * x * y * y * y <= 0) break;
  }
  return [
    x * 13,
    y * 13,
    (hash(i + count + 700) - 0.5) *
      7 *
      Math.sqrt(Math.max(0.05, 1 - x * x * 0.45 - y * y * 0.35)),
  ];
}

export class AsciiEngine {
  private generation = handoffGeneration;
  private heartPoints = new Float32Array(0);
  private ctx: CanvasRenderingContext2D;
  private staticLayer: HTMLCanvasElement;
  private staticReady = false;
  private image: HTMLImageElement | null = null;
  private frame = 0;
  private disposed = false;
  private observer: ResizeObserver;
  private width = 0;
  private height = 0;
  private devColumns: number | null = null;
  private layoutKey = "";
  private cols = 0;
  private rows = 0;
  private cell = 0;
  private line = 0;
  private ox = 0;
  private oy = 0;
  private sourceW = 0;
  private sourceH = 0;
  private projection = { w: 1, h: 1, x: 0, y: 0 };
  private initialFrame = { x: 0, y: 0, w: 1, h: 1 };
  private coverage: number[] = [];
  private patterns: Float32Array[] = [];
  private maxCoverage = 1;
  private matchedGlyph = new Uint16Array(0);
  private matchedMean = new Float32Array(0);
  private faceProjection = { w: 1, h: 1, x: 0, y: 0 };
  private fullProjection = { w: 1, h: 1, x: 0, y: 0 };
  private silhouette = new Float32Array(0);
  private lum = new Float32Array(0);
  private edges = new Float32Array(0);
  private edgeAngles = new Float32Array(0);
  private density: number[] = [];
  private densityValue: number[] = [];
  private blinkClock = new TenderBlink(story.duration.formation, {
    interval: story.ascii.blinkInterval as [number, number],
    close: 0.2,
    hold: 0.08,
    reopen: 0.3,
    slowDuration: story.ascii.slowBlinkDuration,
    winkInterval: [story.ascii.winkInterval, story.ascii.winkInterval + 16],
  });
  private masks = new Float32Array(0);
  private seeds = new Float32Array(0);
  private output: Snapshot = {
    x: new Float32Array(0),
    y: new Float32Array(0),
    light: new Float32Array(0),
    glyph: new Uint16Array(0),
    count: 0,
  };
  private previous = handoff;
  private atlas: HTMLCanvasElement;
  private chars = Array.from(
    new Set(story.ascii.ramp + story.ascii.code + "_♡<>"),
  );
  private start = 0;
  private last = 0;
  private elapsed = 0;
  private hiddenAt = 0;
  private releaseAt = -1;
  private lastCost = 0;
  private fps = story.ascii.fps;
  private slowFrames = 0;
  private quality = 1;
  private gestureAt = -10;
  private interaction = "";
  private reveal = 0;
  private heartBurstAt = -1;
  private ready = false;
  private region: RegionMap;
  constructor(
    private canvas: HTMLCanvasElement,
    private mode: ArtMode,
    private reduced: boolean,
    private options: {
      onMissing: () => void;
      onReady: () => void;
      photoLayer?: HTMLElement | null;
      getIntensity?: () => number;
    },
  ) {
    canvas.dataset.enginePhase = "loading";
    this.ctx = canvas.getContext("2d", { alpha: true })!;
    this.staticLayer = document.createElement("canvas");
    this.region =
      mode === "eyes" ? story.ascii.regions.eyes : story.ascii.regions.portrait;
    this.atlas = this.makeAtlas();
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas);
    window.visualViewport?.addEventListener("resize", this.viewportResize);
    document.addEventListener("visibilitychange", this.visibility);
    canvas.addEventListener("art-gesture", this.gesture);
    if (process.env.NODE_ENV === "development")
      canvas.addEventListener("art-density", this.changeDensity);
    window.addEventListener("story-release", this.release);
    if (mode === "heart") {
      this.resize();
      this.run();
    } else {
      this.image = new Image();
      this.image.onload = () => {
        if (this.disposed) return;
        this.canvas.dataset.enginePhase = "processing";
        this.resize();
        this.canvas.dataset.enginePhase = "decoded";
        this.run();
      };
      this.image.onerror = () => {
        if (!this.disposed) {
          if (options.photoLayer) {
            options.photoLayer.style.opacity = "1";
            options.photoLayer.style.setProperty("--photo-reveal", "125%");
          }
          options.onMissing();
        }
      };
      this.image.src =
        mode === "eyes"
          ? story.images.eyes
          : mode === "final"
            ? story.images.final
            : story.images.portrait;
    }
  }
  private makeAtlas() {
    const atlas = document.createElement("canvas");
    atlas.width = this.chars.length * 28;
    atlas.height = 44 * 6;
    const c = atlas.getContext("2d")!;
    c.font = "36px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    c.textBaseline = "top";
    [
      "#f4f4f5",
      "#bfc0c8",
      story.colors.accent,
      "#b92c51",
      "#66172e",
      "#ffc2d5",
    ].forEach((color, row) => {
      c.fillStyle = color;
      this.chars.forEach((char, i) => c.fillText(char, i * 28, row * 44));
    });
    const probe = document.createElement("canvas");
    probe.width = 8 * this.chars.length;
    probe.height = 12;
    const p = probe.getContext("2d", { willReadFrequently: true })!;
    // Rasterize every isolated tile first, then read the atlas once. Per-glyph
    // getImageData forces repeated GPU synchronization, particularly in WebKit.
    this.chars.forEach((_, index) => {
      p.save();
      p.beginPath();
      p.rect(index * 8, 0, 8, 12);
      p.clip();
      p.drawImage(atlas, index * 28, 0, 28, 44, index * 8 - 0.88, -0.6, 9.76, 13.2);
      p.restore();
    });
    const pixels = p.getImageData(0, 0, probe.width, probe.height).data;
    const measured = this.chars
      .map((char, index) => {
        const pattern = new Float32Array(24);
        let sum = 0;
        for (let y = 0; y < 6; y++)
          for (let x = 0; x < 4; x++) {
            let value = 0;
            for (let dy = 0; dy < 2; dy++)
              for (let dx = 0; dx < 2; dx++)
                value += pixels[((y * 2 + dy) * probe.width + index * 8 + x * 2 + dx) * 4 + 3] / 1020;
            pattern[y * 4 + x] = value;
            sum += value;
          }
        const mean = sum / 24;
        this.coverage[index] = mean;
        let variance = 0;
        for (const value of pattern) variance += (value - mean) ** 2;
        const deviation = Math.sqrt(variance / 24) || 1;
        for (let i = 0; i < 24; i++)
          pattern[i] = (pattern[i] - mean) / deviation;
        this.patterns[index] = pattern;
        return { index, coverage: mean };
      })
      .filter((e) => e.coverage > 0.002);
    measured.sort((a, b) => a.coverage - b.coverage);
    this.density = measured.map((e) => e.index);
    this.maxCoverage = measured.at(-1)!.coverage;
    this.densityValue = measured.map((e) => e.coverage / this.maxCoverage);
    return atlas;
  }
  private initialCamera() {
    // wife1 is supplied complete; this registration is used ONLY to align Scene 5.
    const r = portraitRegistration,
      aspect = 1206 / 1152,
      w = Math.min(this.width, this.height * aspect),
      h = w / aspect;
    this.initialFrame = {
      x: (this.width - w) / 2,
      y: (this.height - h) / 2,
      w,
      h,
    };
    return {
      w: w / r.width,
      h: h / r.height,
      x: this.initialFrame.x - (r.x * w) / r.width,
      y: this.initialFrame.y - (r.y * h) / r.height,
    };
  }
  private cameraAt(t: number) {
    if (this.mode !== "final") return this.projection;
    const q = this.reduced ? 1 : smooth((t - 0.35) / 2.8),
      a = this.faceProjection,
      b = this.fullProjection;
    return {
      w: a.w + (b.w - a.w) * q,
      h: a.h + (b.h - a.h) * q,
      x: a.x + (b.x - a.x) * q,
      y: a.y + (b.y - a.y) * q,
    };
  }
  private resize() {
    const box = this.canvas.getBoundingClientRect();
    if (box.width < 1 || box.height < 1) return;
    const dpr = Math.min(devicePixelRatio || 1, story.ascii.maxDpr);
    const key = [box.width, box.height, dpr, this.image?.naturalWidth || 0,
      this.devColumns, this.quality].join(":");
    if (this.layoutKey === key) return;
    this.layoutKey = key;
    this.width = box.width;
    this.height = box.height;
    this.canvas.width = Math.round(box.width * dpr);
    this.canvas.height = Math.round(box.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.staticLayer.width = this.canvas.width;
    this.staticLayer.height = this.canvas.height;
    this.staticLayer.getContext("2d")!.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.staticReady = false;
    if (this.mode !== "heart" && (!this.image || !this.image.naturalWidth))
      return;
    const ratio = this.image
      ? this.image.naturalHeight / this.image.naturalWidth
      : 1;
    const containW = Math.min(this.width, this.height / ratio),
      containH = containW * ratio;
    const contain = {
      w: containW,
      h: containH,
      x: (this.width - containW) / 2,
      y: (this.height - containH) / 2,
    };
    if (this.image) {
      this.faceProjection =
        this.mode === "final" ? this.initialCamera() : contain;
      this.projection = this.mode === "final" ? this.faceProjection : contain;
      const rect = this.options.photoLayer?.getBoundingClientRect();
      if (rect) {
        const canvasRect = this.canvas.getBoundingClientRect(),
          w = Math.min(rect.width, rect.height / ratio),
          h = w * ratio;
        this.fullProjection = {
          w,
          h,
          x: rect.left - canvasRect.left + (rect.width - w) / 2,
          y: rect.top - canvasRect.top + (rect.height - h) / 2,
        };
      } else this.fullProjection = contain;
      if (!this.sourceW) {
        const sample = document.createElement("canvas");
        this.sourceW = this.mode === "final" ? 768 : this.image.naturalWidth;
        this.sourceH =
          this.mode === "final"
            ? Math.round(768 * ratio)
            : this.image.naturalHeight;
        sample.width = this.sourceW;
        sample.height = this.sourceH;
        const c = sample.getContext("2d", { willReadFrequently: true })!;
        c.drawImage(this.image, 0, 0, this.sourceW, this.sourceH);
        const pixels = c.getImageData(0, 0, this.sourceW, this.sourceH).data;
        const prepared = prepareLuminance(
          pixels,
          this.sourceW,
          this.sourceH,
        );
        this.lum = prepared.light;
        this.edges = prepared.edge;
        this.edgeAngles = prepared.angle;
      }
    }
    const cap =
      this.devColumns ||
      (this.width < 600
        ? this.mode === "portrait" || this.mode === "final"
          ? story.ascii.faceColumns
          : story.ascii.mobileColumns
        : story.ascii.columns);
    this.cols = Math.max(
      this.devColumns ? 40 : this.mode === "portrait" ? 180 : 40,
      Math.floor(cap * this.quality),
    );
    this.cell = this.width / this.cols;
    this.line = this.cell / 0.6;
    this.rows = Math.ceil(this.height / this.line);
    this.ox = 0;
    this.oy = 0;
    const n =
      this.mode === "heart"
        ? Math.min(
            this.width < 600 ? story.particles.mobile : story.particles.desktop,
            Math.round((this.width * this.height) / 120),
          )
        : this.cols * this.rows;
    this.heartPoints = new Float32Array(n * 3);
    if (this.mode === "heart" || (!this.reduced && !this.previous && this.mode === "portrait"))
      for (let i = 0; i < n; i++) this.heartPoints.set(heartPoint(i, n), i * 3);
    this.masks = new Float32Array(n * 8);
    this.silhouette = new Float32Array(n);
    this.matchedGlyph = new Uint16Array(n);
    this.matchedMean = new Float32Array(n);
    this.seeds = new Float32Array(n * 4);
    this.output = {
      x: new Float32Array(n),
      y: new Float32Array(n),
      light: new Float32Array(n),
      glyph: new Uint16Array(n),
      count: n,
    };
    if (this.image)
      for (let i = 0; i < n; i++) {
        const x =
            (((i % this.cols) + 0.5) * this.cell - this.projection.x) /
            this.projection.w,
          y =
            ((Math.floor(i / this.cols) + 0.5) * this.line -
              this.projection.y) /
            this.projection.h,
          r = this.region,
          o = i * 8;
        const contours =
          this.mode === "eyes"
            ? faceCalibration.contours.eyes
            : this.mode === "final"
              ? originalPortraitContours
              : faceCalibration.contours.portrait;
        for (let eye = 0; eye < 2; eye++) {
          const c = contours[eye],
            left = c.upper[0][0],
            right = c.upper.at(-1)![0];
          this.masks[o + eye] =
            x >= left - 0.004 &&
            x <= right + 0.004 &&
            y >= Math.min(...c.upper.map((p) => p[1])) - 0.015 &&
            y <= Math.max(...c.lower.map((p) => p[1])) + 0.015
              ? 1
              : 0;
        }
        this.masks[o + 2] = ellipse(x, y, r.leftBrow);
        this.masks[o + 3] = ellipse(x, y, r.rightBrow);
        let hair = 0;
        for (const polygon of faceCalibration.hair) {
          if (!inPolygon(x, y, polygon)) continue;
          let distance = 1;
          for (let j = 0; j < polygon.length; j++) {
            const a = polygon[j],
              b = polygon[(j + 1) % polygon.length],
              dx = b[0] - a[0],
              dy = b[1] - a[1],
              q = clamp(
                ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy),
              );
            distance = Math.min(
              distance,
              Math.hypot(x - a[0] - dx * q, y - a[1] - dy * q),
            );
          }
          hair = Math.max(hair, smooth(distance / 0.012));
        }
        this.masks[o + 4] = this.mode === "eyes" ? 0 : hair;
        this.masks[o + 5] = ellipse(x, y, r.lips);
        this.masks[o + 6] = inPolygon(x, y, faceCalibration.faceBoundary)
          ? 1
          : 0;
        this.masks[o + 7] = 1 - this.masks[o + 6];
        const px = ((i % this.cols) + 0.5) * this.cell,
          py = (Math.floor(i / this.cols) + 0.5) * this.line,
          f = this.initialFrame;
        this.silhouette[i] =
          this.mode === "final"
            ? px >= f.x && px <= f.x + f.w && py >= f.y && py <= f.y + f.h
              ? 1
              : 0
            : 1;
        if (x >= 0 && x <= 1 && y >= 0 && y <= 1) {
          const match = this.matchCell(
            x,
            y,
            this.cell / this.projection.w,
            this.line / this.projection.h,
          );
          this.matchedGlyph[i] = match.glyph;
          this.matchedMean[i] = match.mean;
        }
      }
    for (let i = 0; i < n; i++)
      this.seeds.set(
        [hash(i + 1), hash(i + 31), hash(i + 99), hash(i + 400)],
        i * 4,
      );
    this.canvas.dataset.columns = String(this.cols);
    this.canvas.dataset.glyphCount = String(n);
    this.canvas.dataset.renderer = "glyph-atlas";
    this.canvas.dataset.sourceCrop = JSON.stringify({
      x: 0,
      y: 0,
      width: 1,
      height: 1,
    });
    this.canvas.dataset.sourceImage = this.image?.src || "";
    this.canvas.dataset.glyphPalette = String(this.density.length);
    this.canvas.dataset.sourceResolution = JSON.stringify({
      width: this.sourceW,
      height: this.sourceH,
    });
    this.canvas.dataset.sourceView = JSON.stringify({
      x: -this.projection.x / this.projection.w,
      y: -this.projection.y / this.projection.h,
      width: this.width / this.projection.w,
      height: this.height / this.projection.h,
    });
    // Commit even static/reduced artwork inside a browser animation frame.
    if (this.start) this.run();
  }
  private changeDensity = (e: Event) => {
    this.devColumns = clamp((e as CustomEvent).detail.columns, 150, 350);
    this.quality = 1;
    this.resize();
  };
  private viewportResize = () => this.resize();
  private visibility = () => {
    if (document.hidden) {
      this.hiddenAt = performance.now();
      cancelAnimationFrame(this.frame);
    } else {
      if (this.hiddenAt && this.start)
        this.start += performance.now() - this.hiddenAt;
      this.hiddenAt = 0;
      this.last = 0;
      this.run();
    }
  };
  private release = () => {
    if (this.releaseAt < 0) this.releaseAt = this.elapsed;
    this.run();
  };
  private gesture = () => {
    this.gestureAt = this.elapsed;
    this.blinkClock.request(this.elapsed);
    this.interaction =
      this.mode === "eyes"
        ? story.artInteraction.eyes
        : story.artInteraction.portrait;
    this.run();
  };
  private run() {
    if (this.disposed || document.hidden) return;
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(this.tick);
  }
  private tick = (now: number) => {
    if (this.disposed || document.hidden) return;
    if (!this.start) this.start = now;
    if (now - this.last < 1000 / this.fps - 0.5) {
      this.frame = requestAnimationFrame(this.tick);
      return;
    }
    this.last = now;
    this.elapsed = (now - this.start) / 1000;
    const before = performance.now();
    this.paint(this.elapsed);
    this.lastCost = performance.now() - before;
    // Prefer a stable 30fps and then a smaller grid to severe frame drops. Never upscale a desktop grid.
    if (this.lastCost > 14) {
      this.slowFrames++;
      if (this.slowFrames > 25) {
        this.fps = story.ascii.fallbackFps;
        if (this.lastCost > 40 && this.quality > 0.72) {
          this.quality *= 0.85;
          this.resize();
        }
        this.slowFrames = 0;
      }
    } else this.slowFrames = Math.max(0, this.slowFrames - 1);
    this.canvas.dataset.fps = String(this.fps);
    if (
      (!this.reduced && !(this.mode === "final" && this.reveal === 1)) ||
      this.elapsed < (this.mode === "final" ? 0.2 : 0.15) ||
      this.elapsed - this.gestureAt < 0.25 ||
      this.releaseAt >= 0
    )
      this.frame = requestAnimationFrame(this.tick);
  };
  private sample(u: number, v: number) {
    if (u < 0 || u > 1 || v < 0 || v > 1) return 0;
    const x = u * (this.sourceW - 1),
      y = v * (this.sourceH - 1),
      x0 = Math.floor(x),
      y0 = Math.floor(y),
      x1 = Math.min(x0 + 1, this.sourceW - 1),
      y1 = Math.min(y0 + 1, this.sourceH - 1),
      fx = x - x0,
      fy = y - y0;
    return (
      (this.lum[y0 * this.sourceW + x0] * (1 - fx) +
        this.lum[y0 * this.sourceW + x1] * fx) *
        (1 - fy) +
      (this.lum[y1 * this.sourceW + x0] * (1 - fx) +
        this.lum[y1 * this.sourceW + x1] * fx) *
        fy
    );
  }
  private matchCell(u: number, v: number, du: number, dv: number) {
    const patch = new Float32Array(24);
    let sum = 0;
    for (let y = 0; y < 6; y++)
      for (let x = 0; x < 4; x++) {
        const value = this.sample(
          u + ((x + 0.5) / 4 - 0.5) * du,
          v + ((y + 0.5) / 6 - 0.5) * dv,
        );
        patch[y * 4 + x] = value;
        sum += value;
      }
    const mean = sum / 24;
    let variance = 0;
    for (const value of patch) variance += (value - mean) ** 2;
    const sd = Math.sqrt(variance / 24);
    let near = 0;
    while (
      near < this.densityValue.length - 1 &&
      this.densityValue[near] < mean
    )
      near++;
    let glyph = this.density[near];
    if (sd > 0.025) {
      let best = -Infinity;
      for (
        let d = Math.max(0, near - 2);
        d < Math.min(this.density.length, near + 16);
        d++
      ) {
        const candidate = this.density[d],
          coverage = this.coverage[candidate] / this.maxCoverage;
        if (coverage < mean * 0.94) continue;
        let dot = 0;
        for (let j = 0; j < 24; j++)
          dot += ((patch[j] - mean) / sd) * this.patterns[candidate][j];
        const score = dot / 24 - Math.abs(coverage - mean) * 0.12;
        if (score > best) {
          best = score;
          glyph = candidate;
        }
      }
    }
    return { glyph, mean };
  }
  private paint(t: number) {
    const ctx = this.ctx,
      w = this.width,
      h = this.height;
    if (!w || !h) return;
    ctx.clearRect(0, 0, w, h);
    const forming =
      this.reduced || this.mode === "final"
        ? 1
        : clamp(t / story.duration.formation);
    const closure = this.blinkClock.update(t);
    const blink = this.reduced ? 0 : Math.max(closure.left, closure.right);
    this.canvas.dataset.blinkClosure = String(blink);
    this.canvas.dataset.blink =
      blink > 0.85 ? "closed" : blink > 0.1 ? "half" : "open";
    const gaze = this.reduced ? 0 : 0;
    const p = this.options.getIntensity?.() || 0;
    if (this.mode === "heart" && p === 1 && this.heartBurstAt < 0)
      this.heartBurstAt = t;
    const phase = (t * 1.1) % 1;
    const doublePulse =
      Math.exp(-(((phase - 0.13) / 0.055) ** 2)) +
      0.58 * Math.exp(-(((phase - 0.32) / 0.075) ** 2));
    const beat = this.reduced ? 1 : 1 + doublePulse * (0.019 + p * 0.009);
    const release =
      this.releaseAt < 0
        ? 0
        : smooth((t - this.releaseAt) / story.duration.transition);
    const reveal =
      this.mode === "final"
        ? this.reduced
          ? 1
          : smooth((t - 2.8) / (story.duration.photoReveal - 2.8))
        : 0;
    this.reveal = reveal;
    if (this.options.photoLayer) {
      this.options.photoLayer.style.setProperty(
        "--photo-reveal",
        `${reveal * 150 - 25}%`,
      );
      this.options.photoLayer.style.opacity = reveal === 0 ? "0" : "1";
    }
    this.canvas.dataset.reveal = String(reveal);
    const camera = this.cameraAt(t);
    this.canvas.dataset.camera = JSON.stringify(camera);
    const zoom =
      this.mode === "final" ? (this.reduced ? 1 : smooth((t - 0.35) / 2.8)) : 0;
    const cacheable =
      (this.mode === "eyes" || this.mode === "portrait") &&
      forming === 1 &&
      this.releaseAt < 0;
    const buildCache = cacheable && !this.staticReady,
      cacheCtx = this.staticLayer.getContext("2d")!;
    if (buildCache) cacheCtx.clearRect(0, 0, w, h);
    if (cacheable && this.staticReady) {
      ctx.globalAlpha = 1;
      ctx.drawImage(this.staticLayer, 0, 0, w, h);
    }
    const n = this.output.count,
      turn = this.reduced ? 0 : Math.sin(t * 0.27) * 0.26 + gaze * 6;
    for (let i = 0; i < n; i++) {
      const a = i * 4,
        m = i * 8,
        s = this.seeds[a],
        seedY = this.seeds[a + 1];
      const animated =
        this.masks[m] > 0 || this.masks[m + 1] > 0 || this.masks[m + 4] > 0.001;
      if (cacheable && this.staticReady && !animated) continue;
      let x = 0,
        y = 0,
        light = 1,
        depth = 0,
        glyph = 0;
      if (this.mode === "heart") {
        const pointX = this.heartPoints[i * 3],
          pointY = this.heartPoints[i * 3 + 1],
          pointZ = this.heartPoints[i * 3 + 2],
          c = Math.cos(turn),
          sn = Math.sin(turn);
        depth = pointX * sn + pointZ * c;
        const perspective = 48 / (48 - depth);
        const scale = Math.min(w / 32, h / 37) * 0.95;
        const burst =
          p === 1 && !this.reduced
            ? Math.sin(clamp((t - this.heartBurstAt) / 2.2) * Math.PI) * 0.07
            : 0;
        x =
          w / 2 +
          (pointX * c - pointZ * sn) * scale * perspective * beat * (1 + burst);
        y = h / 2 - pointY * scale * perspective * beat * (1 + burst);
        light = 0.45 + 0.5 * clamp((depth + 8) / 16);
        glyph = this.chars.indexOf(
          story.ascii.code[(i + Math.floor(t * 0.2)) % story.ascii.code.length],
        );
      } else {
        const px = ((i % this.cols) + 0.5) * this.cell,
          py = (Math.floor(i / this.cols) + 0.5) * this.line;
        const u = (px - camera.x) / camera.w,
          v = (py - camera.y) / camera.h;
        if (u < 0 || u > 1 || v < 0 || v > 1) {
          this.output.x[i] = px / w;
          this.output.y[i] = py / h;
          continue;
        }
        if (
          (this.mode === "portrait" || this.mode === "final") &&
          this.silhouette[i] === 0 &&
          zoom === 0
        )
          continue;
        let sampleU = u,
          sampleV = v;
        const le = this.masks[m],
          re = this.masks[m + 1],
          hair = this.masks[m + 4],
          face = this.masks[m + 6];
        const eye = Math.max(le, re),
          closing = le > re ? closure.left : closure.right;
        const settle = this.mode === "final" ? 1 - smooth(t / 1.2) : 1;
        const hairMove =
          this.reduced || this.mode === "final"
            ? { dx: 0, dy: 0 }
            : hairDisplacement(u, v, t, hair, face);
        sampleU -= hairMove.dx * settle;
        sampleV -= hairMove.dy * settle;
        const browMove = 0;
        sampleV += browMove;
        const original = this.sample(u, v);
        // Final camera coordinates change during the aligned zoom-out. Its cells
        // must sample that moving image, rather than reuse Scene 4's fixed grid.
        light = this.mode === "final"
          ? original
          : clamp(this.matchedMean[i] + this.sample(sampleU, sampleV) - original);
        if (eye > 0 && !this.reduced && this.mode !== "final") {
          const r = le > re ? this.region.leftEye : this.region.rightEye;
          const lid = eyeSample(
            u,
            v,
            r,
            closing,
            gaze,
            (a, b) => this.sample(a, b),
            (this.mode === "eyes"
              ? faceCalibration.contours.eyes
              : faceCalibration.contours.portrait)[le > re ? 0 : 1],
          );
          light = clamp(this.matchedMean[i] + (lid - original) * eye);
        }
        const breath = 0;
        x = px + hairMove.dx * camera.w * 0.12 * settle;
        y = py + breath * camera.h;
        const shimmer = this.reduced
          ? 0
          : Math.sin(t * 0.5 + u * 8) * 0.002 * eye * light;
        const target = clamp(light + shimmer);
        let lo = 0,
          hi = this.densityValue.length - 1;
        while (lo < hi) {
          const mid = (lo + hi) >>> 1;
          if (this.densityValue[mid] < target) lo = mid + 1;
          else hi = mid;
        }
        const closest =
          lo > 0 &&
          target - this.densityValue[lo - 1] < this.densityValue[lo] - target
            ? lo - 1
            : lo;
        glyph = this.density[closest] || 0;
        if (this.mode !== "final" && Math.abs(light - this.matchedMean[i]) < 0.025)
          glyph = this.matchedGlyph[i];
      }
      const local = smooth(clamp((forming - this.seeds[a + 2] * 0.28) / 0.72));
      if (local < 1) {
        let fromX = s * w,
          fromY = seedY * h;
        if (this.previous?.count) {
          const j = i % this.previous.count;
          fromX = this.previous.x[j] * w;
          fromY = this.previous.y[j] * h;
        } else if (this.mode === "portrait" || this.mode === "final") {
          fromX = w / 2 + (this.heartPoints[i * 3] * w) / 42;
          fromY = h / 2 - (this.heartPoints[i * 3 + 1] * h) / 38;
        }
        x = fromX * (1 - local) + x * local;
        y = fromY * (1 - local) + y * local;
        if (local < 0.75)
          glyph = this.chars.indexOf(
            story.ascii.code[(i + Math.floor(t * 8)) % story.ascii.code.length],
          );
      }
      if (release) {
        x = x * (1 - release) + (w / 2 + (s - 0.5) * w * 0.13) * release;
        y = y * (1 - release) + (h / 2 + (seedY - 0.5) * h * 0.13) * release;
      }
      this.output.x[i] = x / w;
      this.output.y[i] = y / h;
      this.output.light[i] = light;
      this.output.glyph[i] = glyph;
      if (light < 0.001 && local === 1 && this.mode !== "heart") continue;
      const diagonal =
        ((x - camera.x) / camera.w + (y - camera.y) / camera.h) * 0.5;
      if (reveal > 0 && diagonal < reveal * 1.5 - 0.12) continue;
      const progressLit = this.mode === "heart" && p > 0 && y / h > 1 - p;
      const tileRow =
        this.mode === "heart"
          ? progressLit
            ? 5
            : depth < -0.5
              ? 4
              : depth < 1.5
                ? 3
                : 2
          : 0;
      ctx.globalAlpha =
        this.mode === "heart"
          ? clamp(0.65 + light * 0.35 + p * 0.18)
          : clamp(light / (this.coverage[glyph] / this.maxCoverage || 1)) *
            (this.mode === "final"
              ? this.silhouette[i] + (1 - this.silhouette[i]) * zoom
              : 1);
      const size =
        this.mode === "heart"
          ? clamp(5 + depth * 0.08 + p * 0.5, 4.5, 7.5)
          : this.cell * 1.22;
      const height = this.mode === "heart" ? size * 1.57 : this.line * 1.1;
      ctx.drawImage(
        this.atlas,
        Math.max(0, glyph) * 28,
        tileRow * 44,
        28,
        44,
        x - size / 2,
        y - height / 2,
        size,
        height,
      );
      if (buildCache && !animated) {
        cacheCtx.globalAlpha = ctx.globalAlpha;
        cacheCtx.drawImage(
          this.atlas,
          Math.max(0, glyph) * 28,
          tileRow * 44,
          28,
          44,
          x - size / 2,
          y - height / 2,
          size,
          height,
        );
      }
      if (this.mode === "final" && reveal > 0 && reveal < 0.8 && i % 3 === 0) {
        ctx.globalAlpha *= 0.4;
        const shrink = 1 - reveal * 0.4;
        ctx.drawImage(
          this.atlas,
          Math.max(0, glyph) * 28,
          tileRow * 44,
          28,
          44,
          x + this.cell * 0.36,
          y - height / 2,
          size * shrink,
          height * shrink,
        );
      }
    }
    if (buildCache) this.staticReady = true;
    this.canvas.dataset.localizedCache = String(cacheable && this.staticReady);
    if (this.mode === "final" && this.image && reveal > 0 && reveal < 1) {
      ctx.save();
      ctx.globalCompositeOperation = "source-atop";
      ctx.globalAlpha = reveal * 0.75;
      ctx.drawImage(this.image, camera.x, camera.y, camera.w, camera.h);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    this.canvas.dataset.gesture =
      t - this.gestureAt < story.ascii.interactionDuration
        ? this.interaction
        : "";
    this.canvas.dataset.formed = String(forming === 1);
    this.canvas.dataset.enginePhase = forming === 1 ? "formed" : "forming";
    if (forming === 1 && !this.ready) {
      this.ready = true;
      this.options.onReady();
    }
  }
  destroy() {
    this.disposed = true;
    if (this.generation === handoffGeneration) handoff = this.output;
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    window.visualViewport?.removeEventListener("resize", this.viewportResize);
    document.removeEventListener("visibilitychange", this.visibility);
    window.removeEventListener("story-release", this.release);
    this.canvas.removeEventListener("art-gesture", this.gesture);
    this.canvas.removeEventListener("art-density", this.changeDensity);
    if (this.image) {
      this.image.onload = null;
      this.image.onerror = null;
    }
    this.atlas.width = 0;
    this.staticLayer.width = 0;
  }
}
