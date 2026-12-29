// Detect faults that occupy multiple rows. Work on the untouched frame so that
// a repair never becomes evidence for another repair or for a later frame.
const luma = (a, i) => (77 * a[i] + 150 * a[i + 1] + 29 * a[i + 2] + 128) >> 8;
const limit = (n) => Math.max(0, Math.min(1, n));
const magnitude = (r, b) => Math.max(Math.abs(r), Math.abs(b));

// Colour unlock can sweep down entire columns, unlike the thin horizontal
// chroma streaks in core.js. Require a widespread, abrupt gain in chroma
// on a largely unchanged luminance image. Returning to normal is not a fault.
export function flashMap(a, Y, w, h, prev) {
  if (!prev || w < 40 || h < 28) return null;
  const step = Math.max(2, Math.round(w / 150));
  const bins = Math.ceil(w / step);
  const hit = new Uint8Array(bins);
  let steady = 0,
    total = 0;
  for (let k = 0; k < bins; k++) {
    const x = Math.min(w - 1, k * step + (step >> 1));
    let count = 0,
      regions = 0,
      seen = 0;
    for (let section = 0; section < 6; section++) {
      let votes = 0;
      for (let j = 0; j < 8; j++) {
        const y = Math.floor(h * (0.06 + (0.88 * (section * 8 + j + 0.5)) / 48));
        const p = y * w + x,
          i = p * 4,
          v = Y[p],
          u = luma(prev, i);
        total++;
        if (Math.abs(v - u) <= 12) steady++;
        if (v < 14 || v > 225 || Math.abs(v - u) > 20) continue;
        seen++;
        const curr = magnitude(a[i] - v, a[i + 2] - v);
        const old = magnitude(prev[i] - u, prev[i + 2] - u);
        if (curr > 21 && curr > old + 14 && old < 36) votes++;
      }
      if (votes >= 3) regions++;
      count += votes;
    }
    if (regions >= 4 && count >= 17 && count > 0.5 * seen) hit[k] = 1;
  }
  if (steady < total * 0.56) return null;
  const weights = new Float32Array(w);
  let columns = 0;
  for (let k = 0; k < bins; k++) {
    if (!hit[k] || (!hit[k - 1] && !hit[k + 1])) continue;
    columns++;
    for (let x = Math.max(0, (k - 1) * step); x < Math.min(w, (k + 2) * step); x++) {
      const d = Math.abs(x + 0.5 - (k + 0.5) * step) / step;
      weights[x] = Math.max(weights[x], limit(1.5 - d));
    }
  }
  return columns < bins * 0.64 && columns >= Math.max(2, bins * 0.018)
    ? { weights, score: Math.min(1, 0.42 + (3 * columns) / bins) }
    : null;
}

// Alternating high-frequency noise across consecutive lines often survives
// MJPEG compression, but no individual pixel reaches pure black or white.
// Require a narrow peak relative to BOTH shoulders. Grass, brickwork and
// floor texture normally continue beyond the suspect rows.
export function staticBands(Y, w, h) {
  if (w < 48 || h < 36) return null;
  const noise = new Float32Array(h);
  const step = Math.max(1, Math.floor(w / 260)),
    dx = Math.max(1, Math.round(w / 420));
  const span = Math.max(4, Math.min(32, Math.round(h * 0.065)));
  let peak = 0;
  for (let y = 1; y < h - 1; y++) {
    let n = 0,
      sum = 0,
      sectors = 0;
    for (let p = y * w + dx + (y % step); p < (y + 1) * w - dx; p += step) {
      n++;
      const d1 = Y[p] - Y[p - dx],
        d2 = Y[p] - Y[p + dx];
      if (d1 * d2 <= 0) continue;
      const diff = Math.min(Math.abs(d1), Math.abs(d2));
      if (diff < 10) continue;
      const vertical = Math.min(Math.abs(Y[p] - Y[p - w]), Math.abs(Y[p] - Y[p + w]));
      if (vertical > 8) {
        sum += Math.min(1, (diff - 6) / 21);
        sectors |= 1 << Math.floor(((p - y * w) * 8) / w);
      }
    }
    let coverage = 0;
    while (sectors) {
      coverage += sectors & 1;
      sectors >>>= 1;
    }
    noise[y] = coverage >= 6 ? sum / Math.max(n, 1) : 0;
    peak = Math.max(peak, noise[y]);
  }
  if (peak < 0.165) return null;
  const bounds = new Int16Array(h * 2);
  let score = 0,
    height = 0;
  for (let y = 2; y < h - 2; y++) {
    if (noise[y] < 0.072) continue;
    const first = y;
    let high = noise[y];
    while (
      y + 1 < h - 1 &&
      (noise[y + 1] >= 0.06 || (noise[y + 1] > 0.025 && noise[y + 2] > 0.12))
    ) {
      high = Math.max(high, noise[++y]);
    }
    const len = y - first + 1;
    const upper = first - 1,
      lower = y + 1;
    if (len < 2 || len > span || high < 0.165 || lower >= h - 1) continue;
    // Timers and stats are often concentrated at the ends of each row.
    // A narrow strip of text is missing the broad middle of a noise burst.
    let noisyRows = 0;
    for (let j = first; j <= y; j++) if (noise[j] > 0.128) noisyRows++;
    if (noisyRows < 2 || ((first < 0.11 * h || lower > 0.89 * h) && high < 0.235)) continue;
    const base = (noise[upper] + noise[upper - 1] + noise[lower] + noise[lower + 1]) * 0.25;
    if (high < base * 3.1 + 0.046) continue;
    for (let j = first; j <= y; j++) {
      bounds[j * 2] = upper;
      bounds[j * 2 + 1] = lower;
    }
    height += len;
    score = Math.max(score, Math.min(1, high * 2.5 + (len / h) * 5));
  }
  return height && height < h * 0.28 ? { bounds, score } : null;
}

export function reduceInterference(a, w, h, s, prev, frame, out) {
  const { Y, flash, bands } = frame;
  const { mask, data } = out;
  const strength = limit(s.strength / 100);
  const chroma = strength * limit(s.rainbow / 100);
  const stripe = strength * limit(s.bursts / 100);
  const smooth = strength * limit(s.grain / 100);
  const useFlash = flash && chroma && prev;
  const useBands = bands && stripe;
  if (!useFlash && !useBands && !smooth) return;
  const stride = Math.max(1, Math.min(4, Math.round(Math.min(w, h) / 210)));
  const offsets = [
    -stride,
    stride,
    -w * stride,
    w * stride,
    -w * stride - stride,
    -w * stride + stride,
    w * stride - stride,
    w * stride + stride,
  ];
  let flashPixels = 0,
    staticPixels = 0,
    finePixels = 0;
  for (let y = 1; y < h - 1; y++) {
    const top = useBands && !frame.shifts[y] ? bands.bounds[2 * y] : 0,
      bottom = top ? bands.bounds[2 * y + 1] : 0;
    if (!useFlash && !top && !smooth) continue;
    const mix = top ? (y - top) / (bottom - top) : 0;
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (mask[p]) continue;
      const i = 4 * p,
        v = Y[p],
        cr = a[i] - v,
        cb = a[i + 2] - v;
      const sat = magnitude(cr, cb);
      let dr = 0,
        db = 0,
        dy = 0,
        type = 0;
      if (top) {
        const u = top * w + x,
          d = bottom * w + x;
        const spread = Math.abs(Y[u] - Y[d]);
        // Keep contoured edges, gate lights, HUD and thin features that
        // continue across the noisy strip. Do not smear across a jump.
        if (spread < 41 && mask[u] !== 3 && mask[d] !== 3 && sat < 65) {
          const estimate = Y[u] + (Y[d] - Y[u]) * mix;
          const excursion = Math.abs(v - estimate);
          const local = Math.max(
            Math.abs(v - Y[p - w]),
            Math.abs(v - Y[p + w]),
            x > 0 ? Math.abs(v - Y[p - 1]) : 0,
            x < w - 1 ? Math.abs(v - Y[p + 1]) : 0,
          );
          const ur = a[4 * u] - Y[u],
            ub = a[4 * u + 2] - Y[u],
            lr = a[4 * d] - Y[d],
            lb = a[4 * d + 2] - Y[d];
          if (local > 9 && excursion > 6 + spread * 0.18 && magnitude(ur - lr, ub - lb) < 31) {
            const gain = stripe * limit((local - 6) / 18) * (1 - spread / 70);
            dy = (estimate - v) * gain;
            dr = (ur + mix * (lr - ur) - cr) * gain;
            db = (ub + mix * (lb - ub) - cb) * gain;
            type = 1;
          }
        }
      }
      if (!type && useFlash && flash.weights[x] && sat > 15) {
        const u = luma(prev, i),
          r = prev[i] - u,
          b = prev[i + 2] - u;
        const old = magnitude(r, b);
        const gap = Math.abs(v - u);
        // Retain all current-frame brightness detail. Only accept the
        // previous colour where the two luminances still agree locally.
        if (gap < 22 && old < 38 && sat > old + 10 && v > 10 && v < 229) {
          const gain =
            chroma * flash.weights[x] * limit((sat - old - 9) / 13) * limit((22 - gap) / 9);
          dr = (r - cr) * gain;
          db = (b - cb) * gain;
          type = 2;
        }
      }
      // Low-contrast, compressed rainbow speckle in flat areas. Filter
      // chroma more strongly than luma, without averaging adjacent frames.
      if (
        !type &&
        smooth &&
        sat < 52 &&
        v > 14 &&
        v < 212 &&
        x >= stride &&
        y >= stride &&
        x < w - stride &&
        y < h - stride
      ) {
        let n = 0,
          r = 0,
          b = 0,
          l = 0,
          near = 0;
        for (let k = 0; k < 8; k++) {
          const q = p + offsets[k],
            d = Y[q] - v;
          if (Math.abs(d) > 21 || mask[q] === 3) continue;
          const u = a[q * 4] - Y[q],
            z = a[q * 4 + 2] - Y[q];
          if (magnitude(u, z) > 52 || magnitude(u - cr, z - cb) > 49) continue;
          if (Math.abs(d) < 6) near++;
          n++;
          r += u;
          b += z;
          l += d;
        }
        if (n >= 6) {
          const rr = r / n - cr,
            bb = b / n - cb;
          const e = magnitude(rr, bb);
          if (e > 3) {
            const gain = smooth * limit((55 - sat) / 20) * limit((e - 1) / 6);
            dr = rr * gain;
            db = bb * gain;
          }
          if (near >= 3 && Math.abs(l / n) < 12 && Math.abs(l / n) > 3)
            dy = ((smooth * l) / n) * 0.47;
          type = 3;
        }
      }
      if (!type) continue;
      data[i] = a[i] + dy + dr;
      data[i + 1] = a[i + 1] + dy - (77 * dr + 29 * db) / 150;
      data[i + 2] = a[i + 2] + dy + db;
      if (data[i] === a[i] && data[i + 1] === a[i + 1] && data[i + 2] === a[i + 2]) continue;
      out.repaired++;
      mask[p] = 1;
      if (type === 1) staticPixels++;
      else if (type === 2) flashPixels++;
      else finePixels++;
    }
  }
  out.flashPixels = flashPixels;
  out.staticPixels = staticPixels;
  out.finePixels = finePixels;
}

// Classification only. An abrupt change to monochrome cannot justify
// painting an earlier colour frame over a different camera position.
export function colourDrop(a, Y, w, h, prev) {
  if (!prev || w < 40 || h < 28) return false;
  let n = 0,
    faded = 0,
    prior = 0,
    mono = 0;
  const sy = Math.max(1, Math.floor(h / 30)),
    sx = Math.max(1, Math.floor(w / 48));
  for (let y = sy; y < h - sy; y += sy)
    for (let x = sx; x < w - sx; x += sx) {
      const p = y * w + x,
        i = p * 4,
        u = luma(prev, i);
      const c = magnitude(a[i] - Y[p], a[i + 2] - Y[p]);
      if (c < 6) mono++;
      faded += Math.min(c, 40);
      prior += Math.min(40, magnitude(prev[i] - u, prev[i + 2] - u));
      n++;
    }
  return n > 0 && mono > 0.95 * n && prior > n * 6 && faded < Math.min(2.8 * n, prior * 0.31);
}

// A rolling sync break has multiple abnormally large cross-frame boundaries
// close together. A fixed letterbox or the edges of an ordinary strip light
// are poor evidence, so require a third edge and compare to the prior image.
export function syncBreak(Y, starts, w, h, prev) {
  if (!prev || w < 48 || h < 50) return false;
  const span = Math.round(h * 0.13),
    margin = Math.max(3, Math.round(h * 0.035));
  const step = Math.max(1, Math.floor(w / 90));
  let count = 0,
    last = -h,
    strong = 0;
  for (let y = margin; y < h - margin; y++) {
    if (starts[y] < 22) continue;
    let n = 0,
      fresh = 0;
    for (let x = 2; x < w - 2; x += step) {
      const p = y * w + x;
      n++;
      if (
        Math.abs(Y[p] - Y[p - w]) > 21 &&
        Math.abs(luma(prev, 4 * p) - luma(prev, 4 * (p - w))) < 17
      )
        fresh++;
    }
    if (fresh < 0.44 * n) continue;
    if (y - last > span) {
      count = 0;
      strong = 0;
    }
    count++;
    last = y;
    if (fresh > 0.66 * n && starts[y] > 30) strong++;
    if (count >= 3 && strong) return true;
  }
  return false;
}
