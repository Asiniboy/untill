import type { EyeContour, Point } from "@/config/face";
/** Local motion only: photo samples stay anatomically fixed while eyelids cover them. */
const clamp = (value: number, min = 0, max = 1) =>
  Math.min(max, Math.max(min, value));
const smooth = (value: number) => {
  const x = clamp(value);
  return x * x * (3 - 2 * x);
};
const mix = (a: number, b: number, amount: number) => a + (b - a) * amount;

export type BlinkState = {
  left: number;
  right: number;
  phase: "open" | "closing" | "closed" | "opening";
};
export type BlinkSettings = {
  firstInterval: readonly [number, number];
  interval: readonly [number, number];
  slowInterval: readonly [number, number];
  winkInterval: readonly [number, number];
  close: number;
  hold: number;
  reopen: number;
  slowDuration: number;
  seed: number;
};

/** Seconds. Optional overrides let story.ts remain the single personalization entry point. */
export const tenderBlinkDefaults = {
  firstInterval: [6, 8] as const,
  interval: [7, 12] as const,
  slowInterval: [20, 30] as const,
  winkInterval: [32, 48] as const,
  close: 0.2,
  hold: 0.08,
  reopen: 0.3,
  slowDuration: 0.92,
};

/**
 * A frame-clock state machine, rather than a repeated sine wave. All random decisions
 * happen at event boundaries; update() never requires wall-clock timers. Supplying a
 * seed makes captures reproducible. Hidden-tab time is excluded by the caller's clock.
 */
export class TenderBlink {
  private settings: BlinkSettings;
  private seed: number;
  private nextNormal: number;
  private nextSlow: number;
  private nextWink: number;
  private activeAt = -Infinity;
  private activeClose = 0.19;
  private activeHold = 0.07;
  private activeReopen = 0.27;
  private activeAmplitude = 1;
  private wink = false;

  constructor(formationSeconds: number, settings: Partial<BlinkSettings> = {}) {
    this.settings = {
      ...tenderBlinkDefaults,
      seed: Math.floor(Math.random() * 0x7fffffff),
      ...settings,
    };
    this.seed = this.settings.seed >>> 0;
    this.nextNormal =
      formationSeconds + this.interval(this.settings.firstInterval);
    this.nextSlow =
      formationSeconds + this.interval(this.settings.slowInterval);
    this.nextWink =
      formationSeconds + this.interval(this.settings.winkInterval);
  }

  private random() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 0x100000000;
  }

  private interval(range: readonly [number, number]) {
    return range[0] + this.random() * (range[1] - range[0]);
  }

  private begin(t: number, slow: boolean, wink: boolean, amplitude = 1) {
    this.activeAt = t;
    this.wink = wink;
    this.activeAmplitude = amplitude;
    this.activeClose = slow ? 0.35 : this.settings.close;
    this.activeHold = slow ? 0.14 : this.settings.hold;
    this.activeReopen = slow ? 0.43 : this.settings.reopen;
    // A fresh open interval follows a gesture too, avoiding two blinks back to back.
    this.nextNormal = t + this.interval(this.settings.interval);
  }

  /** A deliberate slow full blink, useful for an affectionate gesture or QA capture. */
  request(t: number) {
    this.begin(t, true, false);
    this.nextSlow = t + this.interval(this.settings.slowInterval);
  }

  update(t: number): BlinkState {
    const duration = this.activeClose + this.activeHold + this.activeReopen;
    if (t - this.activeAt >= duration) {
      if (t >= this.nextSlow) {
        // Some affectionate gestures stop at a half blink; ordinary blinks remain full.
        this.begin(t, true, false, this.random() < 0.22 ? 0.48 : 1);
        this.nextSlow = t + this.interval(this.settings.slowInterval);
      } else if (t >= this.nextNormal) {
        this.begin(t, false, false);
      }
    }

    const elapsed = t - this.activeAt;
    let closure = 0;
    let phase: BlinkState["phase"] = "open";
    if (elapsed >= 0 && elapsed < this.activeClose) {
      closure = smooth(elapsed / this.activeClose);
      phase = "closing";
    } else if (
      elapsed >= this.activeClose &&
      elapsed < this.activeClose + this.activeHold
    ) {
      closure = 1;
      phase = "closed";
    } else if (
      elapsed >= this.activeClose + this.activeHold &&
      elapsed < duration
    ) {
      closure =
        1 -
        smooth(
          (elapsed - this.activeClose - this.activeHold) / this.activeReopen,
        );
      phase = "opening";
    }
    closure *= this.activeAmplitude;
    return { left: closure, right: this.wink ? 0 : closure, phase };
  }
}

/**
 * Sample an eye's original photograph through two curved eyelid occlusion masks.
 * There is no vertical iris scaling: the pupil remains fixed until covered. Skin and
 * the moving upper lash are sampled from the same source beside its actual eyelid.
 * region = [centerX, centerY, radiusX, radiusY, rotationRadians].
 */
export function eyeSample(
  u: number,
  v: number,
  region: number[],
  closure: number,
  gaze: number,
  sample: (u: number, v: number) => number,
  contour?: EyeContour,
): number {
  if (contour) return contourEyeSample(u, v, closure, sample, contour);
  const [cx, cy, rx, ry, angle] = region;
  if (!rx || !ry) return sample(u, v);
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  const dx = u - cx;
  const dy = v - cy;
  const localX = dx * cosine + dy * sine;
  const localY = -dx * sine + dy * cosine;
  const nx = localX / rx;
  const ny = localY / ry;
  const radius = Math.hypot(nx, ny);
  const edge = 1 - smooth((radius - 0.9) / 0.28);
  if (!edge || Math.abs(nx) >= 1.12) return sample(u, v);

  const arc = Math.sqrt(Math.max(0, 1 - clamp(Math.abs(nx), 0, 1) ** 2));
  const originalTop = -ry * 0.9 * arc;
  const originalBottom = ry * 0.8 * arc;
  const aperture = Math.max(ry * 0.1, originalBottom - originalTop);
  const insideOpening =
    smooth((localY - originalTop + ry * 0.08) / (ry * 0.18)) *
    (1 - smooth((localY - originalBottom + ry * 0.08) / (ry * 0.18)));
  const shifted = sample(
    u - clamp(gaze, -rx * 0.08, rx * 0.08) * insideOpening * edge,
    v,
  );
  const closing = clamp(closure);
  if (closing < 0.001) return shifted;

  const upper = originalTop + aperture * 0.8 * closing;
  const lower = originalBottom - aperture * 0.2 * closing;
  const feather = ry * 0.075;
  const openingWeight =
    smooth((localY - originalTop + feather) / (feather * 2)) *
    (1 - smooth((localY - originalBottom - feather) / (feather * 2)));
  const upperCover =
    (1 - smooth((localY - upper + feather) / (feather * 2))) *
    openingWeight *
    edge;
  const lowerCover =
    smooth((localY - lower + feather) / (feather * 2)) * openingWeight * edge;
  const worldSample = (x: number, y: number) =>
    sample(cx + x * cosine - y * sine, cy + x * sine + y * cosine);

  const upperSkin = worldSample(localX, -ry * (1.16 + arc * 0.13));
  const lowerSkin = worldSample(localX, ry * 1.18);
  let result = mix(shifted, upperSkin, clamp(upperCover));
  result = mix(result, lowerSkin, clamp(lowerCover));

  // Reuse the photographed upper lash at the moving edge, rather than inventing a
  // black graphic line or a new eye shape. This becomes the closed-eyelid crease.
  const sourceLash = Math.min(
    worldSample(localX, originalTop),
    worldSample(localX, originalTop + ry * 0.07),
    worldSample(localX, originalTop - ry * 0.07),
  );
  const crease = Math.exp(-(((localY - upper) / (ry * 0.11)) ** 2));
  result = mix(result, sourceLash, crease * closing * 0.46 * edge);
  return clamp(result);
}

// Monotonic cubic interpolation follows the actual independently calibrated lid points.
export function contourY(points: Point[], x: number) {
  let k = 0;
  while (k < points.length - 2 && x > points[k + 1][0]) k++;
  const a = points[k],
    b = points[k + 1],
    p = clamp((x - a[0]) / (b[0] - a[0]));
  const prev = points[Math.max(0, k - 1)],
    next = points[Math.min(points.length - 1, k + 2)];
  const m0 = (b[1] - prev[1]) / (b[0] - prev[0]),
    m1 = (next[1] - a[1]) / (next[0] - a[0]);
  return (
    (2 * p ** 3 - 3 * p * p + 1) * a[1] +
    (p ** 3 - 2 * p * p + p) * (b[0] - a[0]) * m0 +
    (-2 * p ** 3 + 3 * p * p) * b[1] +
    (p ** 3 - p * p) * (b[0] - a[0]) * m1
  );
}
function contourEyeSample(
  u: number,
  v: number,
  closure: number,
  sample: (u: number, v: number) => number,
  c: EyeContour,
) {
  const left = c.upper[0][0],
    right = c.upper[c.upper.length - 1][0];
  if (u <= left || u >= right || closure <= 0) return sample(u, v);
  const top = contourY(c.upper, u),
    bottom = contourY(c.lower, u),
    aperture = Math.max(0.0001, bottom - top),
    feather = aperture * 0.09;
  if (v < top - feather || v > bottom + feather) return sample(u, v);
  const cornerFade =
      smooth(((u - left) / (right - left)) * 10) *
      smooth(((right - u) / (right - left)) * 10),
    close = clamp(closure);
  const upper = top + aperture * 0.85 * close,
    lower = bottom - aperture * 0.15 * close;
  const upperWeight =
    (1 - smooth((v - upper + feather) / (2 * feather))) *
    smooth((v - top + feather) / (2 * feather));
  const lowerWeight =
    smooth((v - lower + feather) / (2 * feather)) *
    (1 - smooth((v - bottom + feather) / (2 * feather)));
  const upperSkin = sample(u, top - aperture * 0.42 - (upper - v) * 0.14),
    lowerSkin = sample(u, bottom + aperture * 0.35);
  let value = mix(sample(u, v), upperSkin, upperWeight * cornerFade);
  value = mix(value, lowerSkin, lowerWeight * cornerFade);
  // Transport the photographed upper-lash texture; no synthetic dark line is drawn.
  const lashBand =
    Math.exp(-(((v - upper) / Math.max(0.00035, aperture * 0.075)) ** 2)) *
    close *
    cornerFade;
  const photographedLash = sample(u, top + (v - upper));
  return clamp(mix(value, photographedLash, lashBand * 0.58));
}

function valueNoise(value: number) {
  const index = Math.floor(value);
  const hash = (x: number) => {
    const raw = Math.sin(x * 127.1 + 78.233) * 43758.5453;
    return raw - Math.floor(raw);
  };
  return mix(hash(index), hash(index + 1), smooth(value - index));
}

/**
 * Inverse-sample and render using this same normalized displacement. The root fade
 * anchors the forehead; a fixed rightward breeze reaches the loose lower ends. At a
 * 390px image width the usual ends excursion is about 2–4px, with rare gusts under 7px.
 * A soft caller-provided polygon mask prevents gaps at the hair/skin boundary.
 */
export function hairDisplacement(
  u: number,
  v: number,
  t: number,
  mask: number,
  faceMask: number,
): { dx: number; dy: number } {
  if (mask <= 0 || faceMask > 0.75) return { dx: 0, dy: 0 };
  const root = smooth((v - 0.07) / 0.48);
  const skinProtection = 1 - smooth((faceMask - 0.25) / 0.5);
  const weight = clamp(mask) * skinProtection;
  const gust = smooth((valueNoise(t * 0.035 + 8.2) - 0.64) / 0.36);
  const amplitude =
    0.18 + 1.3 * root + 2.4 * root * root + 2.2 * root * root * gust;
  const strandPhase = u * 7.3 + v * 3.2;
  const flow = 0.28 + 0.72 * (0.5 + 0.5 * Math.sin(t * 0.37 + strandPhase));
  const fine = (valueNoise(v * 7 + u * 11 + t * 0.045) - 0.5) * root * 0.3;
  const pixels = clamp(amplitude * flow + fine, 0, 6.8) * weight;
  return {
    dx: pixels / 900,
    dy: (pixels * Math.sin(t * 0.28 + strandPhase) * 0.16) / 900,
  };
}
