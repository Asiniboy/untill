import sharp from "sharp";
import { writeFile } from "node:fs/promises";
const W = 160,
  H = 213,
  TW = 40,
  TH = 38;
const source = await sharp("public/images/wife.jpg")
  .resize(W, H)
  .greyscale()
  .raw()
  .toBuffer();
const target = await sharp("public/images/wife1.jpg")
  .rotate()
  .resize(TW, TH)
  .greyscale()
  .raw()
  .toBuffer();
const points = [];
let tm = 0;
for (let y = 1; y < TH - 1; y += 2)
  for (let x = 1; x < TW - 1; x += 2) {
    points.push([x, y, target[y * TW + x]]);
    tm += target[y * TW + x];
  }
tm /= points.length;
let tv = 0;
for (const p of points) tv += (p[2] - tm) ** 2;
function evaluate(x, y, w) {
  const h = (w * 1152) / 1206;
  let sum = 0,
    sq = 0,
    cross = 0;
  for (const [tx, ty, t] of points) {
    const sx = x + (tx / TW) * w,
      sy = y + (ty / TH) * h,
      ix = Math.floor(sx),
      iy = Math.floor(sy),
      fx = sx - ix,
      fy = sy - iy;
    if (ix < 0 || iy < 0 || ix + 1 >= W || iy + 1 >= H) return -1;
    const a = source[iy * W + ix] * (1 - fx) + source[iy * W + ix + 1] * fx,
      b =
        source[(iy + 1) * W + ix] * (1 - fx) +
        source[(iy + 1) * W + ix + 1] * fx,
      v = a * (1 - fy) + b * fy;
    sum += v;
    sq += v * v;
    cross += (t - tm) * v;
  }
  return (
    cross / Math.sqrt(tv * Math.max(0.1, sq - (sum * sum) / points.length))
  );
}
let best = { x: 0, y: 0, w: 0, score: -1 };
for (let w = 80; w <= 160; w += 2)
  for (let y = 0; y < H - (w * 1152) / 1206 - 1; y += 2)
    for (let x = 0; x < W - w - 1; x += 2) {
      const score = evaluate(x, y, w);
      if (score > best.score) best = { x, y, w, score };
    }
const initial = { ...best };
for (let w = initial.w - 3; w <= initial.w + 3; w += 0.25)
  for (let y = initial.y - 3; y <= initial.y + 3; y += 0.25)
    for (let x = initial.x - 3; x <= initial.x + 3; x += 0.25) {
      const score = evaluate(x, y, w);
      if (score > best.score) best = { x, y, w, score };
    }
const result = {
  x: best.x / W,
  y: best.y / H,
  width: best.w / W,
  height: (best.w * 1152) / 1206 / H,
  correlation: best.score,
};
await writeFile(
  "test-results/accuracy/registration.json",
  JSON.stringify(result, null, 2),
);
console.log(result);
