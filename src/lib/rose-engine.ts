import { story } from "@/config/story";
/** A sampled, articulated rose surface rasterized into a depth-buffered glyph grid. */
let cachedEnvelope: {
  left: number;
  right: number;
  top: number;
  bottom: number;
} | null = null;
type RoseOptions = { onReady: () => void; onMissing?: () => void };
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const ease = (x: number) => {
  const p = clamp(x);
  return p * p * (3 - 2 * p);
};
const random = (i: number) => {
  const n = Math.sin(i * 127.1 + 19.7) * 43758.545;
  return n - Math.floor(n);
};
type Point = {
  closed: number[];
  open: number[];
  nc: number[];
  no: number[];
  layer: number;
  kind: number;
  seed: number;
  growth: number;
};

export class RoseEngine {
  private ctx: CanvasRenderingContext2D;
  private observer: ResizeObserver;
  private atlas: HTMLCanvasElement;
  private points: Point[] = [];
  private chars = " .,:;i1tfLCG08@#$%&MW{}[]/\\|+=*";
  private frame = 0;
  private start = 0;
  private elapsed = 0;
  private last = 0;
  private hiddenAt = 0;
  private dead = false;
  private ready = false;
  private releaseAt = -1;
  private w = 0;
  private h = 0;
  private cw = 0;
  private ch = 0;
  private cols = 0;
  private rows = 0;
  private fps = story.ascii.fps;
  private sampleStride = 1;
  private slow = 0;
  private depths = new Float32Array(0);
  private light = new Float32Array(0);
  private palette = new Uint8Array(0);
  private glyph = new Uint8Array(0);
  private lastX = new Float32Array(0);
  private lastY = new Float32Array(0);
  private lastCount = 0;
  private fit = { scale: 1, x: 0, y: 0 };
  constructor(
    private canvas: HTMLCanvasElement,
    private reduced: boolean,
    private options: RoseOptions,
  ) {
    this.ctx = canvas.getContext("2d")!;
    this.atlas = this.buildAtlas();
    this.buildGeometry();
    this.measureEnvelope();
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas);
    document.addEventListener("visibilitychange", this.visibility);
    window.addEventListener("story-release", this.release);
    if (process.env.NODE_ENV === "development")
      canvas.addEventListener("rose-time", this.seek);
    this.resize();
    this.run();
  }
  private buildAtlas() {
    const a = document.createElement("canvas");
    a.width = this.chars.length * 24;
    a.height = 36 * 24;
    const c = a.getContext("2d")!;
    c.font = "30px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    c.textBaseline = "top";
    const reds = [
      "#310710",
      "#470916",
      "#600b1d",
      "#780b25",
      "#8f0c2e",
      "#a70f37",
      "#bf1743",
      "#d52950",
      "#df3c61",
      "#eb5074",
      "#f26789",
      "#f885a0",
      "#ffadbf",
      "#ffd0db",
      "#ffe4ea",
      "#fff1f4",
    ];
    const greens = [
      "#0d291b",
      "#123d25",
      "#185130",
      "#20653b",
      "#2d7e48",
      "#47965b",
      "#6dab75",
      "#9fc497",
    ];
    [...reds, ...greens].forEach((color, row) => {
      c.fillStyle = color;
      for (let i = 0; i < this.chars.length; i++)
        c.fillText(this.chars[i], i * 24, row * 36);
    });
    return a;
  }
  private surface(
    layer: number,
    petal: number,
    u: number,
    v: number,
    opened: boolean,
  ) {
    const count = 6 + layer;
    const a =
      (petal * Math.PI * 2) / count +
      layer * 2.39996 +
      0.1 * Math.sin(petal * 4.7);
    const r = 0.32 + layer * 0.235;
    const spread = opened ? 1 : 0;
    const radius =
      0.045 +
      layer * 0.022 +
      (0.17 + 0.12 * Math.sin(v * Math.PI)) *
        (1 - spread) *
        (1 - 0.55 * v * v * v) +
      spread * r * Math.pow(v, 0.88);
    const width =
      (opened ? r * 0.67 : 0.19 + layer * 0.012) *
      Math.pow(Math.sin(Math.PI * (0.08 + v * 0.87)), 0.7);
    const tipCurl =
      (0.08 + layer * 0.025) *
      Math.pow(Math.abs(u), 3) *
      Math.sin(v * Math.PI * 0.8);
    const y =
      1.28 +
      (1 - spread) * (v * 1.2 - 0.26) +
      spread *
        (0.85 * Math.sin(v * Math.PI * 0.86) +
          (4 - layer) * 0.15 -
          (0.12 + layer * 0.045) * v * v * v -
          0.12) +
      tipCurl;
    const angle =
      a +
      (1 - v) * (0.18 + (4 - layer) * 0.15) +
      (opened ? 0.06 : 0) * Math.sin(v * 2 + petal);
    const tangent = width * u * (0.82 + 0.18 * Math.cos(u * 2));
    return [
      Math.cos(angle) * radius - Math.sin(angle) * tangent,
      y,
      Math.sin(angle) * radius + Math.cos(angle) * tangent,
    ];
  }
  private normal(
    layer: number,
    petal: number,
    u: number,
    v: number,
    opened: boolean,
  ) {
    const e = 0.004,
      a = this.surface(layer, petal, u - e, v, opened),
      b = this.surface(layer, petal, u + e, v, opened),
      c = this.surface(layer, petal, u, v - e, opened),
      d = this.surface(layer, petal, u, v + e, opened);
    const ux = b[0] - a[0],
      uy = b[1] - a[1],
      uz = b[2] - a[2],
      vx = d[0] - c[0],
      vy = d[1] - c[1],
      vz = d[2] - c[2];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const len = Math.hypot(...n) || 1;
    return n.map((x) => x / len);
  }
  private add(point: Point) {
    this.points.push(point);
  }
  private buildGeometry() {
    // Five overlapping cups; their bases share a receptacle while the rims curl independently.
    for (let layer = 4; layer >= 0; layer--)
      for (let p = 0; p < 6 + layer; p++)
        for (let j = 0; j <= 28 + layer * 5; j++)
          for (let k = 0; k <= 24 + layer * 4; k++) {
            const u = (k / (24 + layer * 4)) * 2 - 1,
              v = j / (28 + layer * 5);
            this.add({
              closed: this.surface(layer, p, u, v, false),
              open: this.surface(layer, p, u, v, true),
              nc: this.normal(layer, p, u, v, false),
              no: this.normal(layer, p, u, v, true),
              layer,
              kind: 0,
              seed: p * 0.9 + v * 2 + u,
              growth: v,
            });
          }
    // A curved cylindrical stem: its growth follows its arc rather than scaling the flower.
    for (let j = 0; j <= 165; j++)
      for (let k = 0; k < 13; k++) {
        const v = j / 165,
          y = -4.05 + v * 5.25,
          a = (k / 13) * Math.PI * 2,
          x = 0.11 * Math.sin(y * 0.93) + 0.045 * y,
          z = 0.06 * Math.cos(y * 0.6),
          radius = 0.045 + 0.015 * v;
        const pos = [x + Math.cos(a) * radius, y, z + Math.sin(a) * radius],
          n = [Math.cos(a), 0.05, Math.sin(a)];
        this.add({
          closed: pos,
          open: pos,
          nc: n,
          no: n,
          layer: 0,
          kind: 1,
          seed: v,
          growth: v,
        });
      }
    // Blade-shaped leaves, central ridges and fine side veins sampled into the same glyph buffer.
    for (let leaf = 0; leaf < 3; leaf++)
      for (let j = 0; j <= 45; j++)
        for (let k = 0; k <= 24; k++) {
          const v = j / 45,
            u = (k / 24) * 2 - 1,
            side = leaf % 2 ? -1 : 1,
            y0 = -2.55 + leaf * 1.12;
          const width = Math.sin(Math.PI * v) ** 0.85 * (0.26 + leaf * 0.035),
            length = 1.05 + leaf * 0.06;
          const baseX = 0.11 * Math.sin(y0 * 0.93) + 0.045 * y0;
          const pos = [
            baseX + side * v * length,
            y0 + v * 0.5 + Math.abs(u) * width * 0.28,
            Math.sin(Math.PI * v) * 0.16 + u * width,
          ];
          const closed = [
            baseX + side * v * 0.12,
            y0 + v * 0.55,
            u * width * 0.15,
          ];
          const normal = [side * 0.18, 0.78, 0.62];
          const vein =
            Math.abs(u) < 0.055 ||
            Math.abs(((v * 7 + Math.abs(u) * 1.9) % 1) - 0.5) < 0.09;
          this.add({
            closed,
            open: pos,
            nc: normal,
            no: normal,
            layer: leaf,
            kind: vein ? 3 : 2,
            seed: v * 3 + leaf,
            growth: v,
          });
        }
    // Narrow sepals under the bud; these remain visible around the opened receptacle.
    for (let sepal = 0; sepal < 5; sepal++)
      for (let j = 0; j <= 25; j++)
        for (let k = 0; k <= 8; k++) {
          const v = j / 25,
            u = (k / 8) * 2 - 1,
            a = (sepal * Math.PI * 2) / 5;
          const r = 0.11 + v * 0.47,
            width = Math.sin(Math.PI * v) * 0.075;
          const pos = [
            Math.cos(a) * r - Math.sin(a) * u * width,
            1.13 - v * 0.29 + Math.sin(v * Math.PI) * 0.1,
            Math.sin(a) * r + Math.cos(a) * u * width,
          ];
          const n = [Math.cos(a) * 0.4, 0.8, Math.sin(a) * 0.4];
          this.add({
            closed: pos,
            open: pos,
            nc: n,
            no: n,
            layer: sepal,
            kind: 4,
            seed: v,
            growth: v,
          });
        }
  }
  private measureEnvelope() {
    if (cachedEnvelope) return;
    let left = Infinity,
      right = -Infinity,
      top = Infinity,
      bottom = -Infinity;
    const cx = Math.cos(0.58),
      sx = Math.sin(0.58);
    // Endpoint surfaces bound every independent petal-opening interpolation.
    // Sweep the full rotation interval and every corner of the flutter/sway envelope.
    const groups = new Map<
      string,
      { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }
    >();
    // Tight spatial boxes conservatively bound all sampled surfaces while avoiding
    // millions of projection operations during the first mobile frame.
    for (const pt of this.points)
      for (const pos of [pt.closed, pt.open]) {
        const dx =
            Math.abs(pos[0]) * 0.006 +
            0.022 * (Math.abs(pos[1] + 4.05) + 0.012),
          dy = pt.kind === 0 ? 0.012 : 0,
          dz =
            pt.kind === 0
              ? 0.0072
              : pt.kind === 2 || pt.kind === 3
                ? 0.035 * pt.growth
                : 0;
        const key =
          Math.floor(pos[1] * 4) +
          ":" +
          Math.floor(((Math.atan2(pos[2], pos[0]) + Math.PI) * 6) / Math.PI);
        let box = groups.get(key);
        if (!box) {
          box = {
            x0: Infinity,
            x1: -Infinity,
            y0: Infinity,
            y1: -Infinity,
            z0: Infinity,
            z1: -Infinity,
          };
          groups.set(key, box);
        }
        box.x0 = Math.min(box.x0, pos[0] - dx);
        box.x1 = Math.max(box.x1, pos[0] + dx);
        box.y0 = Math.min(box.y0, pos[1] - dy);
        box.y1 = Math.max(box.y1, pos[1] + dy);
        box.z0 = Math.min(box.z0, pos[2] - dz);
        box.z1 = Math.max(box.z1, pos[2] + dz);
      }
    for (let step = 0; step <= 8; step++) {
      const turn = 0.1 + step * 0.045,
        cy = Math.cos(turn),
        sy = Math.sin(turn);
      for (const box of groups.values())
        for (let corner = 0; corner < 8; corner++) {
          const x = corner & 1 ? box.x1 : box.x0,
            y = corner & 2 ? box.y1 : box.y0,
            z = corner & 4 ? box.z1 : box.z0;
          const xr = x * cy - z * sy,
            zr = x * sy + z * cy,
            yr = y * cx - zr * sx,
            zz = y * sx + zr * cx,
            p = 10 / (10 - zz),
            u = xr * p,
            v = -(yr + 0.7) * p;
          left = Math.min(left, u);
          right = Math.max(right, u);
          top = Math.min(top, v);
          bottom = Math.max(bottom, v);
        }
    }
    const padX = (right - left) * 0.025,
      padY = (bottom - top) * 0.025;
    cachedEnvelope = {
      left: left - padX,
      right: right + padX,
      top: top - padY,
      bottom: bottom + padY,
    };
  }
  private resize() {
    const r = this.canvas.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    this.w = r.width;
    this.h = r.height;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(r.width * dpr);
    this.canvas.height = Math.round(r.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.cols = Math.max(
      42,
      Math.min(this.w < 600 ? 94 : 132, Math.floor(this.w / 3.5)),
    );
    this.cw = this.w / this.cols;
    this.ch = this.cw / 0.6;
    this.rows = Math.ceil(this.h / this.ch);
    const n = this.cols * this.rows;
    this.depths = new Float32Array(n);
    this.light = new Float32Array(n);
    this.palette = new Uint8Array(n);
    this.glyph = new Uint8Array(n);
    this.lastX = new Float32Array(n);
    this.lastY = new Float32Array(n);
    const b = cachedEnvelope!,
      left = this.w * 0.06 + this.cw * 1.5,
      right = this.w * 0.94 - this.cw * 1.5,
      top = this.h * 0.09 + this.ch * 1.5,
      bottom = this.h * 0.93 - this.ch * 1.5;
    const scale = Math.min(
      (right - left) / (b.right - b.left),
      (bottom - top) / (b.bottom - b.top),
    );
    this.fit = {
      scale,
      x: (left + right) / 2 - ((b.left + b.right) * scale) / 2,
      y: (top + bottom) / 2 - ((b.top + b.bottom) * scale) / 2,
    };
    this.canvas.dataset.safetyBounds = JSON.stringify({
      left: this.w * 0.06,
      right: this.w * 0.94,
      top: this.h * 0.09,
      bottom: this.h * 0.93,
    });
    this.canvas.dataset.renderer = "depth-buffered-glyph-rose";
    this.canvas.dataset.columns = String(this.cols);
    if (this.start) this.run();
  }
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
  private seek = (e: Event) => {
    this.start = performance.now() - (e as CustomEvent).detail.seconds * 1000;
    this.run();
  };
  private release = () => {
    if (this.releaseAt < 0) this.releaseAt = this.elapsed;
    this.run();
  };
  private run() {
    if (this.dead || document.hidden) return;
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(this.tick);
  }
  private tick = (now: number) => {
    if (this.dead || document.hidden) return;
    if (!this.start) this.start = now;
    if (now - this.last < 1000 / this.fps - 0.5) {
      this.frame = requestAnimationFrame(this.tick);
      return;
    }
    this.last = now;
    this.elapsed = (now - this.start) / 1000;
    const before = performance.now();
    this.draw(
      this.reduced ? 14 : (this.elapsed * 12) / story.rose.bloomDuration,
    );
    const cost = performance.now() - before;
    if (cost > 16) {
      if (++this.slow > 20) {
        if (this.fps !== story.ascii.fallbackFps)
          this.fps = story.ascii.fallbackFps;
        else if (cost > 28)
          this.sampleStride = Math.min(3, this.sampleStride + 1);
        this.slow = 0;
      }
    } else this.slow = Math.max(0, this.slow - 1);
    this.canvas.dataset.fps = String(this.fps);
    if (!this.reduced || this.elapsed < 0.15 || this.releaseAt >= 0)
      this.frame = requestAnimationFrame(this.tick);
  };
  private draw(t: number) {
    const ctx = this.ctx,
      w = this.w,
      h = this.h;
    if (!w || !h) return;
    ctx.clearRect(0, 0, w, h);
    this.depths.fill(-Infinity);
    this.light.fill(0);
    this.lastCount = 0;
    const stem = ease((t - 2) / 2),
      leaves = ease((t - 2.5) / 1.6),
      bud = ease((t - 4) / 1.8);
    const bloom = ease((t - 6) / 6);
    this.canvas.dataset.phase =
      t < 2
        ? "assembling"
        : t < 4
          ? "stem"
          : t < 6
            ? "bud"
            : t < 12
              ? "blooming"
              : "bloomed";
    this.canvas.dataset.stage =
      t < 4 ? "growing" : t < 6 ? "bud" : t < 12 ? "partial" : "bloom";
    this.canvas.dataset.bloom = String(bloom);
    this.canvas.dataset.formed = String(t >= 12);
    if (t >= 12 && !this.ready) {
      this.ready = true;
      this.options.onReady();
    }
    const turn = this.reduced ? 0.28 : 0.28 + Math.sin(t * 0.1) * 0.18;
    const tilt = 0.58;
    const cy = Math.cos(turn),
      sy = Math.sin(turn),
      cx = Math.cos(tilt),
      sx = Math.sin(tilt);
    const sway = this.reduced ? 0 : Math.sin(t * 0.43) * 0.022;
    const scale = this.fit.scale;
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    const lx = -0.38 + Math.sin(t * 0.12) * 0.08,
      ly = 0.68,
      lz = 0.73;
    const release =
      this.releaseAt < 0 ? 0 : ease((this.elapsed - this.releaseAt) / 1.15);
    for (let i = 0; i < this.points.length; i += this.sampleStride) {
      const pt = this.points[i];
      let opening = 0,
        visible = true;
      if (pt.kind === 0) {
        opening = ease(
          (t - (6 + (4 - pt.layer) * 0.46)) / (3.7 + (4 - pt.layer) * 0.18),
        );
        visible = bud > pt.growth * 0.15;
        if (t < 6) opening = 0;
      } else if (pt.kind === 1) {
        visible = pt.growth <= stem;
      } else if (pt.kind === 2 || pt.kind === 3) {
        opening = leaves;
        visible = leaves > 0 && stem > 0.3 + pt.layer * 0.2;
      } else {
        visible = bud > 0.1;
        opening = bloom;
      }
      if (!visible) continue;
      let x = pt.closed[0] * (1 - opening) + pt.open[0] * opening,
        y = pt.closed[1] * (1 - opening) + pt.open[1] * opening,
        z = pt.closed[2] * (1 - opening) + pt.open[2] * opening;
      const nx = pt.nc[0] * (1 - opening) + pt.no[0] * opening,
        ny = pt.nc[1] * (1 - opening) + pt.no[1] * opening,
        nz = pt.nc[2] * (1 - opening) + pt.no[2] * opening;
      if (pt.kind === 0) {
        const flutter = this.reduced
          ? 0
          : Math.sin(t * 0.8 + pt.seed + pt.layer) *
            0.012 *
            pt.growth *
            opening;
        y += flutter;
        z += flutter * 0.6;
        x *= 1 + (this.reduced ? 0 : Math.sin(t * 0.55) * 0.006);
        if (t < 6) {
          const assembly = ease((t - 4) / 1.8);
          x *= assembly;
          y = 1.05 + (y - 1.05) * assembly;
          z *= assembly;
        }
      }
      if (pt.kind === 2 || pt.kind === 3) {
        z +=
          (this.reduced ? 0 : Math.sin(t * 0.58 + pt.layer) * 0.035) *
          pt.growth;
      }
      x += sway * (y + 4.05);
      const xr = x * cy - z * sy,
        zr = x * sy + z * cy,
        yr = y * cx - zr * sx,
        zz = y * sx + zr * cx;
      const perspective = 10 / (10 - zz);
      let px = this.fit.x + xr * scale * perspective,
        py = this.fit.y - (yr + 0.7) * scale * perspective;
      const nrx = nx * cy - nz * sy,
        nrz = nx * sy + nz * cy,
        nry = ny * cx - nrz * sx,
        nrz2 = ny * sx + nrz * cx;
      const normalLength = Math.hypot(nrx, nry, nrz2) || 1;
      const diffuse = Math.abs(
        (nrx * lx + nry * ly + nrz2 * lz) / normalLength,
      );
      const rim =
        pt.kind === 0
          ? Math.pow(Math.max(0, nrz2 / normalLength), 7) * 0.18
          : 0;
      let light = 0.24 + diffuse * 0.65 + rim;
      if (pt.kind === 0) {
        light *= 0.83 + 0.17 * opening;
        light += Math.sin(pt.seed * 2) * 0.025;
      }
      if (pt.kind === 3) light += 0.19;
      light = clamp(light);
      if (release) {
        const tx =
            w * 0.06 + this.cw * 1.5 + random(i) * (w * 0.88 - this.cw * 3),
          ty =
            h * 0.09 +
            this.ch * 1.5 +
            random(i + 30) * (h * 0.84 - this.ch * 3);
        px = px * (1 - release) + tx * release;
        py = py * (1 - release) + ty * release;
      }
      minX = Math.min(minX, px - this.cw * 1.1);
      maxX = Math.max(maxX, px + this.cw * 1.1);
      minY = Math.min(minY, py - this.ch * 1.1);
      maxY = Math.max(maxY, py + this.ch * 1.1);
      const col = Math.floor(px / this.cw),
        row = Math.floor(py / this.ch);
      if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) continue;
      const cell = row * this.cols + col;
      if (zz > this.depths[cell]) {
        this.depths[cell] = zz;
        this.light[cell] = light;
        this.palette[cell] =
          pt.kind === 0
            ? Math.min(15, Math.floor(light * 15))
            : 16 + Math.min(7, Math.floor(light * 7));
        this.glyph[cell] = Math.min(
          this.chars.length - 1,
          Math.max(3, Math.floor(light * (" .,:;i1tfLCG08@#$%&MW".length - 1))),
        );
      }
    }
    this.canvas.dataset.projectedBounds = JSON.stringify({
      left: minX,
      right: maxX,
      top: minY,
      bottom: maxY,
    });
    for (let i = 0; i < this.depths.length; i++)
      if (this.depths[i] > -Infinity) {
        const x = ((i % this.cols) + 0.5) * this.cw,
          y = (Math.floor(i / this.cols) + 0.5) * this.ch;
        ctx.globalAlpha = this.releaseAt < 0 ? 1 : 1 - release * 0.25;
        ctx.drawImage(
          this.atlas,
          this.glyph[i] * 24,
          this.palette[i] * 36,
          24,
          36,
          x - this.cw * 0.58,
          y - this.ch * 0.53,
          this.cw * 1.16,
          this.ch * 1.06,
        );
        this.lastX[this.lastCount] = x / w;
        this.lastY[this.lastCount] = y / h;
        this.lastCount++;
      }
    // The seed characters gather low in the frame before the stem becomes visible.
    if (t < 2) {
      ctx.font = `${Math.max(7, this.cw * 1.5)}px ui-monospace,monospace`;
      for (let i = 0; i < 100; i++) {
        const p = ease(t / 2);
        const x = w / 2 + (random(i) - 0.5) * w * (1 - p) * 0.84;
        const y = h * 0.81 + (random(i + 30) - 0.5) * h * 0.15 * (1 - p);
        ctx.fillStyle = i % 3 ? "#80243e" : "#30533b";
        ctx.globalAlpha = p * 0.7;
        ctx.fillText(this.chars[10 + (i % (this.chars.length - 10))], x, y);
      }
    }
    if (t > 16 && !this.reduced) {
      for (let j = 0; j < 3; j++) {
        const age = (t - 16 + j * 8) % 22;
        if (age > 7) continue;
        const x = w * 0.5 + Math.sin(age * 0.5 + j) * w * 0.26,
          y = h * 0.2 + age * h * 0.085;
        ctx.globalAlpha = Math.sin((age / 7) * Math.PI) * 0.6;
        ctx.drawImage(
          this.atlas,
          (18 + j) * 24,
          7 * 36,
          24,
          36,
          x,
          y,
          this.cw * 1.5,
          this.ch * 1.6,
        );
      }
    }
    ctx.globalAlpha = 1;
  }
  destroy() {
    this.dead = true;
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    document.removeEventListener("visibilitychange", this.visibility);
    window.removeEventListener("story-release", this.release);
    this.canvas.removeEventListener("rose-time", this.seek);
    window.dispatchEvent(
      new CustomEvent("rose-handoff", {
        detail: {
          x: this.lastX.slice(0, this.lastCount),
          y: this.lastY.slice(0, this.lastCount),
          count: this.lastCount,
        },
      }),
    );
    this.atlas.width = 0;
  }
}
