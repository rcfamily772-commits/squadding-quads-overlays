import {
  colourDrop,
  syncBreak,
  flashMap,
  staticBands,
  reduceInterference,
} from './interference.js';
// SQ DVR Rescue • same deterministic processing in the Web Worker and Android.
// RGBA (full range, gamma encoded), straight alpha, no platform or file APIs.
// Scratch memory is local to a call. Never accumulate a history of decoded frames.
const clamp = (n) => Math.max(0, Math.min(1, n));
const byte = (n) => Math.max(0, Math.min(255, Math.round(n)));
const yAt = (a, i) => (77 * a[i] + 150 * a[i + 1] + 29 * a[i + 2] + 128) >> 8;
const preset = (strength, colour, snow, line, temporal, rainbow, bursts, grain = 0, detail = 0) =>
  Object.freeze({
    strength,
    colour,
    snow,
    line,
    temporal,
    detail,
    rainbow,
    bursts,
    grain,
    osd: true,
    field: 'auto',
  });

export const presets = Object.freeze({
  auto: preset(96, 98, 96, 98, 38, 82, 82),
  indoor: preset(100, 98, 96, 95, 0, 100, 96, 76),
  light: preset(68, 85, 85, 90, 20, 48, 45),
  fast: preset(96, 98, 95, 98, 0, 0, 83),
  heavy: preset(100, 100, 100, 100, 54, 97, 100, 38),
  night: preset(92, 95, 92, 94, 84, 85, 83, 0),
});

function check(a, w, h) {
  if (
    !Number.isSafeInteger(w) ||
    !Number.isSafeInteger(h) ||
    w < 1 ||
    h < 1 ||
    !ArrayBuffer.isView(a) ||
    a.BYTES_PER_ELEMENT !== 1 ||
    a.length !== w * h * 4
  ) {
    throw new RangeError('Expected a complete RGBA frame at the specified width and height');
  }
}

// Search only suspicious row boundaries. Require the opposite shift at the
// far edge of a short strip. Isolated edges or a sloping tree do not qualify.
function findShifts(Y, w, h, starts, streaks) {
  const shift = new Int16Array(h),
    edges = new Int16Array(h);
  const max = Math.min(32, Math.floor(w * 0.055));
  const span = Math.max(2, Math.min(14, Math.round(h * 0.018)));
  const stride = Math.max(1, Math.floor(w / 88));
  if (max < 2) return shift;
  for (let y = 1; y < h; y++) {
    const baseline = ((starts[y - 1] || 0) + (starts[y + 1] || 0)) / 2;
    if (starts[y] < Math.max(2.6, baseline * 1.22 + 0.7)) continue;
    // Test both directions against an identical horizontal sample window.
    const first = (y - 1) * w + max,
      last = y * w - max;
    let best = Infinity,
      bestOffset = 0,
      zero = 0,
      n = 0;
    for (let i = first; i < last; i += stride) {
      zero += Math.min(64, Math.abs(Y[i] - Y[i + w]));
      n++;
    }
    if (zero < 2.6 * n) continue;
    for (let dx = -max; dx <= max; dx++) {
      if (!dx) continue;
      let sum = 0;
      for (let i = first; i < last; i += stride) {
        sum += Math.min(64, Math.abs(Y[i] - Y[i + w + dx]));
      }
      if (sum < best) {
        best = sum;
        bestOffset = dx;
      }
    }
    if (Math.abs(bestOffset) >= 2 && best < zero * 0.71 && zero - best > 1.7 * n) {
      edges[y] = bestOffset;
    }
  }
  for (let a = 1; a < h; a++) {
    if (!edges[a]) continue;
    for (let b = a + 1; b < h && b <= a + span; b++) {
      if (edges[b] && Math.abs(edges[a] + edges[b]) <= 1) {
        shift.fill(edges[a], a, b);
        streaks.fill(0, a, b);
        a = b;
        break;
      }
    }
  }
  return shift;
}

// Work in brightness Y and two chroma differences (R-Y and B-Y). Seek
// outliers between matching shoulders at increasing vertical distances.
// This catches multi-line bands even if each row within a band is uniform.
function inspect(a, w, h, previous) {
  check(a, w, h);
  if (previous) check(previous, w, h);
  const Y = new Uint8Array(w * h);
  for (let p = 0; p < Y.length; p++) Y[p] = yAt(a, p * 4);

  const colour = new Uint8Array(h),
    streak = new Uint8Array(h);
  const starts = new Float32Array(h);
  const stride = Math.max(1, Math.floor(w / 95));
  const reach = Math.min(32, Math.max(4, Math.round(h / 30)));
  let motion = 0,
    black = 0,
    blue = 0,
    white = 0,
    count = 0;
  let snow = 0,
    textured = 0,
    chromaRows = 0,
    strongest = 0,
    comb = 0,
    combRows = 0;
  let peakSnow = 0,
    streaks = 0;
  for (let y = 1; y < h - 1; y++) {
    const start = y * w + 1 + (y % stride),
      end = (y + 1) * w - 1;
    let n = 0,
      rowSnow = 0,
      rowComb = 0,
      vertical = 0,
      impulse = 0;
    for (let p = start; p < end; p += stride) {
      const l = Y[p],
        i = p * 4;
      const u = Y[p - w],
        d = Y[p + w];
      n++;
      if (l <= 18) black++;
      if (l > 245) white++;
      if (a[i + 2] > 150 && a[i] < 50 && a[i + 1] < 80) blue++;
      if (previous) motion += Math.max(0, Math.abs(l - yAt(previous, i)) - 4);
      if (Math.abs(l - Y[p - 1]) > 35) textured++;
      vertical += Math.min(64, Math.abs(l - u));
      if (Math.abs(l - u) < 29 || Math.abs(u - d) > 34 || Math.abs(l - d) < 29) continue;
      if ((l - u) * (l - d) <= 0) continue;
      impulse++;
      if (Math.abs(l - Y[p - 1]) > 42 && Math.abs(l - Y[p + 1]) > 42 && Math.abs(l - u) > 48)
        rowSnow++;
      if (
        y > 1 &&
        y < h - 2 &&
        Math.abs(l - Y[p - w * 2]) < 13 &&
        Math.abs(l - Y[p + w * 2]) < 13 &&
        Math.abs(l - Y[p + 1]) < 20
      )
        rowComb++;
    }
    if (!n) continue;
    starts[y] = vertical / n;
    snow += rowSnow;
    if (rowComb > n * 0.012) combRows++;
    comb += rowComb;
    count += n;
    peakSnow = Math.max(peakSnow, rowSnow / n);
    if (impulse > n * 0.32 && rowSnow < impulse * 0.6) streak[y] = 1;
    let best = 0;
    for (let r = 1; r <= reach && y >= r && y + r < h; r *= 2) {
      let votes = 0;
      const t = r * w;
      for (let p = start; p < end; p += stride) {
        const i = p * 4,
          j = (p - t) * 4,
          k = (p + t) * 4;
        const cr = a[i] - Y[p],
          cb = a[i + 2] - Y[p];
        const ur = a[j] - Y[p - t],
          ub = a[j + 2] - Y[p - t];
        if (Math.max(Math.abs(cr - ur), Math.abs(cb - ub)) < 30) continue;
        const dr = a[k] - Y[p + t],
          db = a[k + 2] - Y[p + t];
        const dev = Math.max(Math.abs(cr - dr), Math.abs(cb - db));
        if (dev < 30 || Math.max(Math.abs(ur - dr), Math.abs(ub - db)) > 0.7 * dev + 6) continue;
        votes++;
      }
      const fraction = votes / n;
      if (fraction >= 0.4 && fraction > best + 0.035) {
        best = fraction;
        colour[y] = r;
      }
      if (best > 0.9) break;
    }
    if (best) {
      chromaRows += best;
      strongest = Math.max(strongest, best);
    }
  }
  count = Math.max(1, count);
  // Uncorrelated full-screen noise or a common DVR blank screen. Always
  // leave it in the recording, even when another source is available.
  const loss =
    Math.max(black, blue, white) > count * 0.925 ||
    (textured > count * 0.48 && snow > count * 0.032)
      ? 1
      : 0;
  const interlaced = comb > count * 0.009 && combRows > h * 0.1;
  // Alternating fields can imitate a run of horizontal streaks. Delegate
  // these rows to the field control, including its progressive override.
  if (interlaced) streak.fill(0);
  const shifts = loss ? new Int16Array(h) : findShifts(Y, w, h, starts, streak);
  let torn = 0;
  for (let y = 0; y < h; y++) {
    if (shifts[y]) torn++;
    if (streak[y]) streaks++;
  }
  const flash = loss ? null : flashMap(a, Y, w, h, previous);
  const bands = loss ? null : staticBands(Y, w, h);
  const scores = {
    mono: !loss && colourDrop(a, Y, w, h, previous) ? 1 : 0,
    roll: !loss && syncBreak(Y, starts, w, h, previous) ? 1 : 0,
    colour: loss ? 0 : clamp(strongest * 0.47 + (chromaRows * 12) / h),
    snow: loss ? 0 : clamp((snow / count) * 32 + Math.max(0, peakSnow - 0.055) * 1.05),
    line: loss
      ? 0
      : clamp((torn ? 0.45 + (14 * torn) / h : 0) + (streaks ? 0.25 + (16 * streaks) / h : 0)),
    loss,
    motion: clamp(motion / count / 45),
  };
  scores.colour = Math.max(scores.colour, flash?.score || 0);
  scores.snow = Math.max(scores.snow, bands?.score || 0);
  return { scores, Y, shifts, colour, streak, interlaced, bands, flash };
}

export function analyse(input, width, height, previous = null) {
  return inspect(input, width, height, previous).scores;
}

function protect(a, Y, w, h, boxes, automatic, previous) {
  const mask = new Uint8Array(w * h);
  const rect = (x1, y1, x2, y2) => {
    x1 = Math.max(0, Math.floor(x1));
    x2 = Math.min(w, Math.ceil(x2));
    if (x2 <= x1) return;
    for (let y = Math.max(0, Math.floor(y1)); y < Math.min(y2, h); y++) {
      mask.fill(3, y * w + x1, y * w + x2);
    }
  };
  // Explicit protection is unconditional. Auto adds conservative candidates
  // with the familiar bright strokes and dark outline of analogue fonts.
  for (const b of boxes || []) {
    if (b && [b.x, b.y, b.w, b.h].every(Number.isFinite)) {
      rect(b.x * w, b.y * h, (b.x + b.w) * w, (b.y + b.h) * h);
    }
  }
  if (!automatic || w < 8 || h < 8) return mask;
  const cell = Math.max(7, Math.min(24, Math.round(h / 42)));
  const step = Math.max(1, Math.floor(cell / 5));
  const pad = Math.ceil(cell / 3);
  for (let y = 0; y < h; y += cell) {
    for (let x = 0; x < w; x += cell) {
      const border = y < h * 0.23 || y + cell > h * 0.77 || x < w * 0.22 || x + cell > w * 0.78;
      const centre =
        Math.abs(x + cell / 2 - w / 2) < w * 0.115 && Math.abs(y + cell / 2 - h / 2) < h * 0.12;
      if (!border && !centre && !previous) continue;
      let strokes = 0,
        stable = 0;
      for (let j = Math.max(step, y); j < Math.min(h - step, y + cell); j++) {
        for (let i = Math.max(step, x); i < Math.min(w - step, x + cell); i++) {
          const p = j * w + i;
          if (Y[p] < 185 || Math.abs(a[p * 4] - a[p * 4 + 2]) > 46) continue;
          if (Math.min(Y[p - step], Y[p + step], Y[p - step * w], Y[p + step * w]) > 65) continue;
          strokes++;
          if (previous && Math.abs(yAt(previous, p * 4) - Y[p]) < 20) stable++;
        }
      }
      const threshold = Math.max(3, Math.round(cell * cell * 0.038));
      if (
        stable >= threshold ||
        ((border || centre) &&
          strokes >= threshold &&
          (!previous || stable > 0 || strokes >= threshold * 1.9))
      ) {
        rect(x - pad, y - pad, x + cell + pad, y + cell + pad);
      }
    }
  }
  return mask;
}

// Estimate global registration on undamaged picture detail excluding the HUD.
// Refuse blank, unrelated or substantially rescaled images instead of guessing.
function register(a, b, w, h, frame, mask) {
  const { Y, shifts, colour, streak } = frame;
  const radius = Math.max(1, Math.min(7, Math.floor(Math.min(w, h) / 56)));
  const dx = Math.max(1, Math.floor(w / 43)),
    dy = Math.max(1, Math.floor(h / 31));
  const samples = [];
  let sum = 0,
    squares = 0;
  for (let y = radius + 1; y < h - radius; y += dy) {
    if (shifts[y] || colour[y] || streak[y]) continue;
    for (let x = radius + 1; x < w - radius; x += dx) {
      const p = y * w + x;
      if (mask[p] === 3) continue;
      samples.push(p);
      sum += Y[p];
      squares += Y[p] ** 2;
    }
  }
  const n = samples.length;
  if (n < 48 || squares / n - (sum / n) ** 2 < 64) return null;
  let best = Infinity,
    offset = null;
  for (let y = -radius; y <= radius; y++) {
    for (let x = -radius; x <= radius; x++) {
      const shift = (y * w + x) * 4;
      let cost = 0,
        bad = 0;
      for (let k = 0; k < n; k++) {
        const i = samples[k] * 4,
          j = i + shift;
        const e =
          Math.abs(a[i] - b[j]) + Math.abs(a[i + 1] - b[j + 1]) + Math.abs(a[i + 2] - b[j + 2]);
        cost += Math.min(90, e);
        if (e > 60) bad++;
      }
      cost = cost / (3 * n) + (Math.abs(x) + Math.abs(y)) * 0.08;
      if (cost < best && cost < 10 && bad < n * 0.18) {
        best = cost;
        offset = { x, y };
      }
    }
  }
  return offset;
}

// Lazy block motion estimation. Never try to align damaged rows themselves.
// Local confidence supplements whole-image registration for dual mode.
// The temporal source is the previous ORIGINAL frame, never a filtered frame.
function makeMatcher(other, w, h, frame, mask, donorOffset) {
  const { Y, shifts, colour, streak } = frame;
  const tile = 24,
    cols = Math.ceil(w / tile);
  const cache = new Int32Array(cols * Math.ceil(h / tile));
  const unset = -2147483648,
    reject = -2147483647;
  cache.fill(unset);
  const radius = donorOffset ? 0 : Math.min(4, Math.ceil(w / 220));
  const ox = donorOffset?.x || 0,
    oy = donorOffset?.y || 0;
  const margin = Math.max(Math.abs(ox), Math.abs(oy)) + radius;
  const points = new Int32Array(64);
  return function match(x, y, p) {
    const tx = Math.floor(x / tile),
      ty = Math.floor(y / tile);
    const index = ty * cols + tx;
    if (x < margin || x >= w - margin || y < margin || y >= h - margin) return -1;
    if (cache[index] === unset) {
      const x0 = Math.max(margin, tx * tile - 6),
        x1 = Math.min(w - margin, tx * tile + tile + 6);
      const y0 = Math.max(margin, ty * tile - 6),
        y1 = Math.min(h - margin, ty * tile + tile + 6);
      let n = 0;
      for (let j = y0; j < y1; j += 5) {
        if (colour[j] || shifts[j] || streak[j]) continue;
        for (let i = x0; i < x1; i += 5) {
          const q = j * w + i;
          if (mask[q] !== 3) points[n++] = q;
        }
      }
      let best = donorOffset ? 11 : 8;
      cache[index] = reject;
      if (n >= 12) {
        for (let dy = oy - radius; dy <= oy + radius; dy++) {
          for (let dx = ox - radius; dx <= ox + radius; dx++) {
            const offset = dy * w + dx;
            let score = 0,
              bad = 0;
            for (let k = 0; k < n; k++) {
              const q = points[k];
              const d = Math.abs(Y[q] - yAt(other, (q + offset) * 4));
              if (d > 18 && ++bad >= n * 0.18) break;
              score += Math.min(d, 30);
            }
            const residual = score / n + 0.12 * (Math.abs(dx) + Math.abs(dy));
            if (bad < n * 0.18 && residual < best) {
              best = residual;
              cache[index] = offset;
            }
          }
        }
      }
    }
    const value = cache[index];
    if (value === reject || mask[p + value] === 3) return -1;
    return (p + value) * 4;
  };
}

const middle = (a, b, c, d) => (a + b + c + d - Math.max(a, b, c, d) - Math.min(a, b, c, d)) / 2;

/**
 * Restore one frame, preserving its dimensions, source alpha and protected pixels.
 * Mask values are 0 unchanged, 1 repaired, 2 donor used, 3 protected.
 * Source, optional previous and synchronised donor must share geometry.
 */
export function repair(input, width, height, settings = {}, previous = null, donor = null) {
  const a = input,
    w = width,
    h = height;
  const frame = inspect(a, w, h, previous);
  const { Y, shifts, colour, streak, scores, interlaced } = frame;
  if (donor) check(donor, w, h);
  const s = { ...presets.auto, ...settings };
  const data = new Uint8ClampedArray(a);
  const mask = protect(a, Y, w, h, s.boxes, s.osd, previous);
  const strength = clamp(s.strength / 100);
  const sc = strength * clamp(s.colour / 100),
    sn = strength * clamp(s.snow / 100);
  const ln = strength * clamp(s.line / 100),
    sharp = strength * clamp(s.detail / 100);
  // Motion gating prevents the previous frame from trailing a roll or a cut.
  const tm = previous ? clamp(s.temporal / 100) * clamp((0.5 - scores.motion) / 0.28) : 0;
  const forced = s.field === 'top' || s.field === 'bottom';
  const deinterlace = forced || (s.field === 'auto' && interlaced);
  const report = {
    data,
    mask,
    scores,
    borrowed: 0,
    repaired: 0,
    flashPixels: 0,
    staticPixels: 0,
    finePixels: 0,
    protected: 0,
    donorAccepted: false,
    donorOffset: null,
    interlaced,
  };
  for (let p = 0; p < mask.length; p++) if (mask[p] === 3) report.protected++;
  if (!strength || scores.loss || w < 3 || h < 3) return report;
  const offset = donor ? register(a, donor, w, h, frame, mask) : null;
  const alt = offset ? makeMatcher(donor, w, h, frame, mask, offset) : null;
  const prev = tm > 0.02 ? makeMatcher(previous, w, h, frame, mask, null) : null;
  report.donorAccepted = !!offset;
  report.donorOffset = offset;
  // Require a cluster or a significant population of outliers to avoid
  // treating an isolated glint, goggle reticle or a distant LED as snow.
  const snowActive = sn && (scores.snow > 0.019 || w * h < 16384);

  for (let y = 1; y < h - 1; y++) {
    const shift = ln ? shifts[y] : 0;
    const band = sc && colour[y];
    const line = ln && streak[y];
    const bob = deinterlace && y % 2 === (s.field === 'bottom' ? 0 : 1);
    if (!band && !line && !shift && !bob && !snowActive && !sharp && tm <= 0.62) continue;
    let top = y - 1,
      bottom = y + 1;
    if (band) {
      while (top > 0 && y - top < colour[y] && colour[top]) top--;
      while (bottom < h - 1 && bottom - y < colour[y] && colour[bottom]) bottom++;
    }
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (mask[p] === 3) continue;
      const i = p * 4;
      const border = x === 0 || x === w - 1;
      const missing = x + shift < 0 || x + shift >= w;
      const q = missing ? p : p + shift;
      if (mask[q] === 3) continue;
      const j = q * 4,
        l = Y[q];
      let r = a[j],
        g = a[j + 1],
        b = a[j + 2];
      let gain = shift ? ln : 0,
        colourOnly = false;
      const u = Y[q - w],
        d = Y[q + w];
      const vertical =
        (l - u) * (l - d) > 0 &&
        Math.abs(u - d) < 39 &&
        Math.min(Math.abs(l - u), Math.abs(l - d)) > 29;
      // Detect isolated bright/dark points. A wire usually has at least
      // one similar neighbour, unlike a salt-and-pepper impulse.
      const impulse =
        snowActive &&
        !border &&
        x + shift > 0 &&
        x + shift < w - 1 &&
        (l < 54 || l > 202) &&
        (l < 12 || l > 243 || (vertical && Math.abs(l - Y[q - 1]) > 50)) &&
        Math.abs(l - Y[q - 1]) > 34 &&
        Math.abs(l - Y[q + 1]) > 34 &&
        Math.abs(l - u) > 34 &&
        Math.abs(l - d) > 34;
      if (impulse) {
        const t = w * 4;
        r = middle(a[j - t], a[j + t], a[j - 4], a[j + 4]);
        g = middle(a[j - t + 1], a[j + t + 1], a[j - 3], a[j + 5]);
        b = middle(a[j - t + 2], a[j + t + 2], a[j - 2], a[j + 6]);
        gain = sn;
      } else if (missing || (line && vertical) || (bob && (forced || vertical))) {
        const m = i - w * 4,
          n = i + w * 4;
        r = (a[m] + a[n]) / 2;
        g = (a[m + 1] + a[n + 1]) / 2;
        b = (a[m + 2] + a[n + 2]) / 2;
        gain = bob ? strength : ln;
      }
      if (band && !missing) {
        const m = top * w + x,
          n = bottom * w + x;
        const cr1 = a[4 * m] - Y[m],
          cb1 = a[4 * m + 2] - Y[m];
        const cr2 = a[4 * n] - Y[n],
          cb2 = a[4 * n + 2] - Y[n];
        const dr = Math.abs(Y[m] - l),
          db = Math.abs(Y[n] - l);
        // Use the shoulder with matching brightness at a high contrast edge.
        const weight = (db + 8) / (dr + db + 16);
        const cr = cr2 + (cr1 - cr2) * weight,
          cb = cb2 + (cb1 - cb2) * weight;
        const dev = Math.max(Math.abs(r - l - cr), Math.abs(b - l - cb));
        const spread = Math.max(Math.abs(cr1 - cr2), Math.abs(cb1 - cb2));
        if (dev > 19 && (spread < 0.87 * dev + 15 || Math.min(dr, db) < 14)) {
          const base = gain && !shift ? (77 * r + 150 * g + 29 * b) / 256 : l;
          r = base + cr;
          b = base + cb;
          g = base - (77 * cr + 29 * cb) / 150;
          colourOnly = !gain;
          gain = Math.max(gain, sc);
        }
      }
      let borrowed = false;
      if (gain) {
        // Compare sources against a current-frame spatial estimate, never
        // against the corrupted target alone. Keep rejected pixels single-source.
        if (alt && (colourOnly || impulse || line || shift)) {
          const k = alt(x, y, p);
          if (k >= 0) {
            const e =
              Math.abs(r - donor[k]) + Math.abs(g - donor[k + 1]) + Math.abs(b - donor[k + 2]);
            const before = Math.abs(r - a[i]) + Math.abs(g - a[i + 1]) + Math.abs(b - a[i + 2]);
            if (e < 105 && e + 9 < before * 0.82) {
              r = donor[k];
              g = donor[k + 1];
              b = donor[k + 2];
              borrowed = true;
            }
          }
        }
        if (!borrowed && prev && !shift && (colourOnly || impulse || line)) {
          const k = prev(x, y, p);
          if (k >= 0) {
            const ly = yAt(previous, k);
            const e = Math.max(
              Math.abs(previous[k] - r),
              Math.abs(previous[k + 1] - g),
              Math.abs(previous[k + 2] - b),
            );
            if (e < 31 && ly > 20 && ly < 234) {
              const adjust = colourOnly ? l - ly : 0,
                mix = tm * (1 - e / 31);
              r += (previous[k] + adjust - r) * mix;
              g += (previous[k + 1] + adjust - g) * mix;
              b += (previous[k + 2] + adjust - b) * mix;
            }
          }
        }
      } else if (!border && tm > 0.62 && prev && l < 112 && l > 17) {
        // Low-light option: bounded blend in flat, dark, well-matched blocks.
        const flat = Math.max(
          Math.abs(l - u),
          Math.abs(l - d),
          Math.abs(l - Y[p - 1]),
          Math.abs(l - Y[p + 1]),
        );
        if (flat > 3 && flat < 17) {
          const k = prev(x, y, p);
          if (
            k >= 0 &&
            Math.max(
              Math.abs(previous[k] - r),
              Math.abs(previous[k + 1] - g),
              Math.abs(previous[k + 2] - b),
            ) < 14
          ) {
            r = previous[k];
            g = previous[k + 1];
            b = previous[k + 2];
            gain = strength * (tm - 0.62);
          }
        }
      }
      if (sharp && !gain && !border) {
        const amount = l - (u + d + Y[p - 1] + Y[p + 1]) / 4;
        if (Math.abs(amount) > 3 && Math.abs(amount) < 44) {
          const add = Math.max(-12, Math.min(12, amount * 0.6));
          r += add;
          g += add;
          b += add;
          gain = sharp;
        }
      }
      if (!gain) continue;
      const red = byte(a[i] + (r - a[i]) * gain);
      const green = byte(a[i + 1] + (g - a[i + 1]) * gain);
      const blue = byte(a[i + 2] + (b - a[i + 2]) * gain);
      if (red === a[i] && green === a[i + 1] && blue === a[i + 2]) continue;
      data[i] = red;
      data[i + 1] = green;
      data[i + 2] = blue;
      if (borrowed) {
        mask[p] = 2;
        report.borrowed++;
      } else {
        mask[p] = 1;
        report.repaired++;
      }
    }
  }
  reduceInterference(a, w, h, s, previous, frame, report);
  return report;
}
