/** Native decoded image preprocessing, never a visible photographic layer. */
export function prepareLuminance(
  data: Uint8ClampedArray,
  width: number,
  height: number,
) {
  const n = width * height,
    raw = new Float32Array(n),
    light = new Float32Array(n),
    edge = new Float32Array(n),
    angle = new Float32Array(n),
    integral = new Float64Array((width + 1) * (height + 1));
  for (let i = 0; i < n; i++)
    raw[i] =
      ((data[i * 4] * 0.2126 +
        data[i * 4 + 1] * 0.7152 +
        data[i * 4 + 2] * 0.0722) /
        255) *
      (data[i * 4 + 3] / 255);
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += raw[y * width + x];
      integral[(y + 1) * (width + 1) + x + 1] =
        integral[y * (width + 1) + x + 1] + row;
    }
  }
  const stride = width + 1;
  for (let y = 0; y < height; y++) {
    const row = y * width,
      above = (y > 0 ? y - 1 : 0) * width,
      below = (y + 1 < height ? y + 1 : height - 1) * width,
      ya = y > 4 ? y - 4 : 0,
      yb = y + 5 < height ? y + 5 : height,
      ia = ya * stride,
      ib = yb * stride;
    for (let x = 0; x < width; x++) {
      const i = row + x,
        xa = x > 4 ? x - 4 : 0,
        xb = x + 5 < width ? x + 5 : width,
        left = x > 0 ? x - 1 : 0,
        right = x + 1 < width ? x + 1 : width - 1;
      const mean =
        (integral[ib + xb] - integral[ia + xb] - integral[ib + xa] + integral[ia + xa]) /
        ((xb - xa) * (yb - ya));
      // No global threshold, gamma lift or histogram stretch: retain the supplied tones.
      const value = raw[i] + (raw[i] - mean) * 0.1;
      light[i] = value < 0 ? 0 : value > 1 ? 1 : value;
      // Direct row indexing avoids millions of clamping-function calls in Safari.
      const gx =
        -raw[above + left] + raw[above + right] -
        2 * raw[row + left] + 2 * raw[row + right] -
        raw[below + left] + raw[below + right];
      const gy =
        -raw[above + left] - 2 * raw[above + x] - raw[above + right] +
        raw[below + left] + 2 * raw[below + x] + raw[below + right];
      const magnitude = Math.sqrt(gx * gx + gy * gy) / 2.5;
      edge[i] = magnitude > 1 ? 1 : magnitude;
      angle[i] = Math.atan2(gy, gx);
    }
  }
  return { light, edge, angle };
}
