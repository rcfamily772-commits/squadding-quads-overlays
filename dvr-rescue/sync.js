// Align two recordings of the same feed. Offset is measured from A to B.
// Retain only a compact, contrast-normalised signature of each sampled image.
import { surface } from './io.js';

function descriptor(ctx, frame) {
  const w = 128,
    h = 96;
  frame.draw(ctx, w, h);
  const a = ctx.getImageData(0, 0, w, h).data;
  const features = new Float32Array(92);
  let p = 0,
    mean = 0,
    norm = 0;
  // Skip 12.5% on either side, 16.7% at top and bottom, plus the crosshair.
  for (let y = 2; y < 10; y++)
    for (let x = 2; x < 14; x++) {
      if ((x === 7 || x === 8) && (y === 5 || y === 6)) continue;
      let sum = 0;
      for (let dy = 0; dy < 8; dy++) {
        const start = ((8 * y + dy) * w + x * 8) * 4;
        for (let i = start; i < start + 32; i += 4) sum += a[i] * 77 + a[i + 1] * 150 + a[i + 2] * 29;
      }
      features[p++] = sum / 16384;
      mean += sum / 16384;
    }
  mean /= p;
  for (let i = 0; i < p; i++) {
    features[i] -= mean;
    norm += features[i] ** 2;
  }
  if (norm < p * 36) return null; // blank screens and other ambiguous frames
  const scale = 1 / Math.sqrt(norm);
  for (let i = 0; i < p; i++) features[i] *= scale;
  return { t: frame.t, features };
}

function windows(length, dur, isDonor) {
  // For long flights seek to three windows, with extra margin around donor
  // anchors. This bounds work regardless of recording length.
  if (length <= 24) return [[0, Math.min(dur, length + (isDonor ? 10 : 0))]];
  const margin = isDonor ? 8 : 0;
  const result = [];
  for (const x of [2, length / 2, length - 2]) {
    const start = Math.max(0, x - 2 - margin),
      end = Math.min(dur, x + 2 + margin);
    const last = result[result.length - 1];
    if (last && start <= last[1]) last[1] = end;
    else result.push([start, end]);
  }
  return result;
}

async function collect(m, spans, hz, progress) {
  const context = surface(128, 96);
  const images = [];
  for (let j = 0; j < spans.length; j++) {
    const [start, end] = spans[j];
    let next = start;
    for await (const f of m.video(start, end)) {
      if (f.t < next - 1e-5) continue;
      const descriptorAtTime = descriptor(context, f);
      if (descriptorAtTime) images.push(descriptorAtTime);
      next = f.t + 1 / hz;
      if (images.length % 12 === 0) progress((j + (f.t - start) / (end - start)) / spans.length);
    }
  }
  progress(1);
  return images;
}

function match(a, refs) {
  let best = -Infinity,
    t = 0;
  const sims = new Float32Array(refs.length);
  for (let i = 0; i < refs.length; i++) {
    const u = a.features,
      v = refs[i].features;
    let dot = 0;
    for (let k = 0; k < u.length; k++) dot += u[k] * v[k];
    sims[i] = dot;
    if (dot > best) {
      best = dot;
      t = refs[i].t;
    }
  }
  if (best < 0.8) return null;
  // A static horizon or a repeated logo cannot establish a unique offset.
  let other = -1;
  for (let i = 0; i < refs.length; i++)
    if (Math.abs(refs[i].t - t) > 0.45) other = Math.max(other, sims[i]);
  if (best - other < 0.025) return null;
  return { x: a.t, y: t, best };
}

export async function synchronise(primary, secondary, progress = () => {}) {
  const length = Math.min(primary.dur, secondary.dur);
  if (length < 1.5) throw Error('Choose two longer recordings of the same flight.');
  const hz = Math.min(60, secondary.fps);
  const a = await collect(primary, windows(length, primary.dur, false), Math.min(8, primary.fps), (f) =>
    progress(0.3 * f),
  );
  const b = await collect(secondary, windows(length, secondary.dur, true), hz, (f) =>
    progress(0.3 + 0.6 * f),
  );
  const candidates = a.map((x) => match(x, b)).filter(Boolean);
  const fail = () => {
    throw Error(
      'Could not match the same flight reliably. Use two recordings of the same camera feed with matching start points and visible movement.',
    );
  };
  const need = Math.max(6, Math.ceil(0.28 * a.length));
  if (candidates.length < need) fail();
  progress(0.92);
  // Deterministic two-point consensus rejects unmatched bursts or false peaks.
  const tolerance = Math.max(0.045, 1.25 / hz);
  let bestScore = 0,
    inliers = [];
  for (let i = 0; i < candidates.length; i++) {
    const first = candidates[i];
    for (let j = i + 1; j < candidates.length; j++) {
      const last = candidates[j];
      if (last.x - first.x < 0.32 * length) continue;
      const rate = (last.y - first.y) / (last.x - first.x);
      if (Math.abs(rate - 1) > 0.035) continue;
      const offset = first.y - first.x * rate;
      let score = 0;
      const aligned = [];
      for (const pair of candidates) {
        const error = Math.abs(offset + rate * pair.x - pair.y);
        if (error > tolerance) continue;
        score += pair.best * (1 - 0.5 * (error / tolerance) ** 2);
        aligned.push(pair);
      }
      if (score > bestScore) {
        bestScore = score;
        inliers = aligned;
      }
    }
  }
  if (inliers.length < need || inliers.length < 0.55 * candidates.length) fail();
  // Least-squares fit over reliable inliers maps presentation timestamps,
  // including small differences in the two clocks.
  const count = inliers.length;
  let x = 0,
    y = 0,
    xx = 0,
    xy = 0,
    similarity = 0;
  for (const p of inliers) {
    x += p.x;
    y += p.y;
    xx += p.x * p.x;
    xy += p.x * p.y;
    similarity += p.best;
  }
  const rate = (count * xy - x * y) / (count * xx - x * x);
  const offset = (y - rate * x) / count;
  if (!Number.isFinite(rate) || Math.abs(rate - 1) > 0.035 || similarity / count < 0.86) fail();
  const confidence = Math.min(1, (similarity / count) * Math.sqrt(count / a.length));
  progress(1);
  return { offset, rate, confidence };
}
