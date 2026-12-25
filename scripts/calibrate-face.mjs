import sharp from "sharp";
import { mkdir } from "node:fs/promises";
import { faceCalibration } from "../src/config/face.ts";
const out = "test-results/accuracy";
await mkdir(out, { recursive: true });
for (const [name, path] of [
  ["portrait", "public/images/wife1.jpg"],
  ["eyes", "public/images/eyes.jpg"],
]) {
  const meta = await sharp(path).metadata();
  const w = name === "eyes" ? 1200 : 900,
    h = Math.round((w * meta.height) / meta.width);
  const points = faceCalibration.contours[name];
  let marks = "";
  for (const [i, c] of points.entries()) {
    for (const [label, line, color] of [
      ["upper", c.upper, "#00ffb7"],
      ["lower", c.lower, "#ffbf00"],
      ["brow", c.brow, "#65b5ff"],
    ]) {
      marks += `<polyline points="${line.map((p) => `${p[0] * w},${p[1] * h}`).join(" ")}" fill="none" stroke="${color}" stroke-width="2"/>`;
      marks += line
        .map(
          (p, j) =>
            `<circle cx="${p[0] * w}" cy="${p[1] * h}" r="3" fill="${color}"/><text x="${p[0] * w + 5}" y="${p[1] * h - 5}" fill="${color}" font-size="12">${i + 1}:${label[0]}${j}</text>`,
        )
        .join("");
    }
    marks += `<circle cx="${c.pupil[0] * w}" cy="${c.pupil[1] * h}" r="5" fill="none" stroke="#fb78e3" stroke-width="2"/>`;
  }
  if (name === "portrait") {
    const c = faceCalibration.crop;
    marks += `<rect x="${c.x * w}" y="${c.y * h}" width="${c.width * w}" height="${c.height * h}" fill="none" stroke="#ff73ab" stroke-width="3"/>`;
    await sharp(path)
      .extract({
        left: Math.round(c.x * meta.width),
        top: Math.round(c.y * meta.height),
        width: Math.round(c.width * meta.width),
        height: Math.round(c.height * meta.height),
      })
      .resize(780)
      .toFile(`${out}/01-original-face-crop.png`);
  }
  const svg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${marks}</svg>`,
  );
  await sharp(path)
    .resize(w, h)
    .composite([{ input: svg }])
    .toFile(`${out}/private-${name}-calibration.png`);
}
console.log(
  "Private calibration images generated under test-results/accuracy. No original files modified.",
);
