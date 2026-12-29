// Optional corrections for two measurable composite-video defects.
// These work on accepted samples only and leave the main repair mask intact.
const y = (a, i) => (77 * a[i] + 150 * a[i + 1] + 29 * a[i + 2] + 128) >> 8;

function strobe(a, b, c, w, h, mask) {
  if (!b || !c) return 0;
  const bins = new Uint32Array(129);
  let total = 0;
  for (let j = 1; j < h; j += 4)
    for (let x = 1; x < w; x += 5) {
      const p = j * w + x,
        i = 4 * p;
      if (mask[p]) continue;
      total++;
      const l = y(a, i),
        middle = y(b, i),
        other = y(c, i),
        jump = l - middle;
      if (
        l < 22 ||
        l > 231 ||
        middle < 20 ||
        middle > 235 ||
        Math.abs(l - other) > 5 ||
        Math.abs(jump) > 52 ||
        Math.abs(jump) < 7
      )
        continue;
      // Consistent chroma and opposite brightness swings reduce false positives on turns.
      if (Math.abs(a[i] - b[i] - jump) > 9 || Math.abs(a[i + 2] - b[i + 2] - jump) > 9) continue;
      bins[64 + jump]++;
    }
  let best = 0,
    n = 0;
  for (let k = 10; k <= 118; k++) {
    let votes = 0;
    for (let d = -2; d <= 2; d++) votes += bins[k + d];
    if (votes > n) {
      n = votes;
      best = 0;
      for (let d = -2; d <= 2; d++) best += (bins[k + d] * (k + d - 64)) / n;
    }
  }
  return n > Math.max(90, 0.7 * total) ? best / 2 : 0;
}
function colourDelay(a, w, h, mask) {
  // Look for a consistent offset between the chroma and brightness edges across
  // many lines. Flat colours alone provide no registration evidence.
  const votes = new Float64Array(9);
  let edges = 0,
    rows = 0;
  for (let j = 2; j < h - 2; j += 3) {
    let hit = false;
    for (let x = 6; x < w - 6; x++) {
      const p = j * w + x,
        i = 4 * p;
      if (mask[p] || mask[p - 1] || Math.abs(y(a, i) - y(a, i - 4)) < 25) continue;
      let total = 0;
      for (let off = -4; off <= 4; off++) {
        if (mask[p + off] || mask[p + off - 1]) continue;
        const k = i + 4 * off,
          dy = y(a, k) - y(a, k - 4);
        const edge = Math.min(
          65,
          Math.max(Math.abs(a[k] - a[k - 4] - dy), Math.abs(a[k + 2] - a[k - 2] - dy)),
        );
        votes[off + 4] += edge;
        total += edge;
      }
      if (total > 20) {
        edges++;
        hit = true;
      }
    }
    if (hit) rows++;
  }
  const best = votes.indexOf(Math.max(...votes)),
    v = votes[best];
  if (rows < h / 13 || edges < 40 || v < edges * 12 || v <= 1.6 * votes[4]) return 0;
  for (let k = 0; k < 9; k++) if (Math.abs(k - best) > 1 && votes[k] > 0.72 * v) return 0;
  return best - 4;
}
export function analogue(a, w, h, settings, b, c, result) {
  if (result.scores.loss || !settings.strength) return;
  const { mask, data } = result;
  const lift = settings.flicker
    ? (strobe(a, b, c, w, h, mask) * settings.flicker * settings.strength) / 10000
    : 0;
  const shift = settings.bleed ? colourDelay(a, w, h, mask) : 0,
    gain = (settings.bleed * settings.strength) / 10000;
  if (!lift && !shift) return;
  for (let j = 0; j < h; j++)
    for (let x = 0; x < w; x++) {
      const p = j * w + x,
        i = p * 4;
      if (mask[p]) continue;
      const k = i + 4 * shift;
      const lum = y(a, i);
      let r = 0,
        g = 0,
        blue = 0;
      if (shift && x + shift >= 0 && x + shift < w && !mask[p + shift]) {
        const delta = y(a, k) - lum;
        r = (a[k] - a[i] - delta) * gain;
        g = (a[k + 1] - a[i + 1] - delta) * gain;
        blue = (a[k + 2] - a[i + 2] - delta) * gain;
      }
      const offset =
        lift && Math.abs(lum - y(b, i) - (2 * lift * 10000) / (settings.flicker * settings.strength)) < 7
          ? lift
          : 0;
      data[i] = a[i] + r - offset;
      data[i + 1] = a[i + 1] + g - offset;
      data[i + 2] = a[i + 2] + blue - offset;
      if (data[i] !== a[i] || data[i + 1] !== a[i + 1] || data[i + 2] !== a[i + 2]) {
        mask[p] = 1;
        result.repaired++;
      }
    }
}
