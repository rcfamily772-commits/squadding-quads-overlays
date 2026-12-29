import { analogue } from './analogue.js';
import { openMedia, surface, dimensions, checkExport, createWriter } from './io.js';
import { repair, analyse } from './core.js';
const send = (type, payload = {}, transfer = []) => postMessage({ type, ...payload }, transfer);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ack;
function write({ data, position }) {
  return new Promise((resolve, reject) => {
    ack = (msg) => (msg ? reject(Error(msg)) : resolve());
    const copy = data.slice();
    send('write', { position, data: copy }, [copy.buffer]);
  });
}
const get = (c, w, h) => c.getImageData(0, 0, w, h).data;
const clamp = (x) => Math.min(1, Math.max(0, x));
const grade = (s) => (s.loss > 0.5 ? 0 : Math.max(s.colour, s.snow, s.line, s.mono, s.roll));
function intervals(samples, length) {
  const win = Math.min(length, 5);
  let best = -1,
    worst = 0,
    fast = 0,
    most = -1,
    min = Infinity,
    clean = 0;
  let r = 0,
    err = 0,
    motion = 0,
    lost = 0;
  for (let i = 0; i < samples.length; i++) {
    const start = samples[i].t;
    if (start > length - win + 0.02) break;
    while (r < samples.length && samples[r].t < start + win) {
      let x = samples[r++];
      err += grade(x);
      motion += x.loss > 0.5 ? 0 : x.motion;
      lost += x.loss > 0.5 ? 1 : 0;
    }
    if (err - lost > best) {
      best = err - lost;
      worst = start;
    }
    if (motion - lost > most) {
      most = motion - lost;
      fast = start;
    }
    if (err + lost * 2 < min) {
      min = err + lost * 2;
      clean = start;
    }
    const x = samples[i];
    err -= grade(x);
    motion -= x.loss > 0.5 ? 0 : x.motion;
    lost -= x.loss > 0.5 ? 1 : 0;
  }
  return { worst, fast, clean };
}
async function scan(m) {
  const width = Math.min(m.w, 240),
    height = Math.max(16, Math.round((width * m.h) / m.w));
  const c = surface(width, height),
    samples = [],
    interval = Math.max(0.082, m.dur / 32000);
  let last = -1,
    prev = null,
    report = 0;
  for await (const f of m.video(0, m.dur, interval)) {
    if (f.t - last < interval - 0.00001) continue;
    last = f.t;
    f.draw(c, width, height);
    const pixels = get(c, width, height),
      s = analyse(pixels, width, height, prev);
    samples.push({
      t: f.t,
      colour: s.colour,
      snow: s.snow,
      line: s.line,
      motion: s.motion,
      loss: s.loss,
      mono: s.mono,
      roll: s.roll,
    });
    prev = pixels;
    if (performance.now() - report > 190) {
      send('scanning', { p: (0.88 * f.t) / m.dur });
      report = performance.now();
    }
  }
  // Recheck the strongest candidates at full size. Keep the low-res motion
  // estimate because the single-frame refinement has no predecessor.
  const top = [...samples].sort((a, b) => grade(b) - grade(a)),
    picks = [];
  // Keep a dense run of colour errors from consuming the entire
  // full-size check budget at the expense of short static bursts.
  for (const s of top) {
    if (picks.length >= 3 || grade(s) < 0.25) break;
    if (s.snow >= 0.25 && s.snow > s.colour && picks.every((x) => Math.abs(x.t - s.t) > 0.25))
      picks.push(s);
  }
  for (const s of top) {
    if (grade(s) < 0.1 || picks.length >= 8) break;
    if (picks.every((x) => Math.abs(x.t - s.t) > 0.25)) picks.push(s);
  }
  if (picks.length) {
    const full = surface(m.w, m.h);
    for (let i = 0; i < picks.length; i++) {
      const s = picks[i];
      send('scanning', { p: 0.88 + (0.12 * i) / picks.length });
      for await (const f of m.video(s.t, s.t + 0.03)) {
        f.draw(full, m.w, m.h);
        const q = analyse(get(full, m.w, m.h), m.w, m.h);
        Object.assign(s, {
          colour: q.loss ? 0 : Math.max(s.colour, q.colour),
          snow: q.snow,
          line: q.line,
          loss: q.loss,
        });
        break;
      }
    }
  }
  send('scan', { samples, sections: intervals(samples, m.dur) });
}
async function* pairedFrames(donor, opt, w, h) {
  const { offset, rate } = opt.sync;
  const ctx = surface(w, h),
    from = Math.max(0, opt.start * rate + offset - 0.16),
    to = Math.min(donor.dur, opt.end * rate + offset + 0.16);
  if (to <= from) return;
  for await (const f of donor.video(from, to)) {
    f.draw(ctx, w, h);
    yield { t: f.t, data: get(ctx, w, h) };
  }
}
function redactions(c, rects, w, h) {
  c.fillStyle = '#080808';
  for (const b of rects || [])
    c.fillRect(
      Math.floor(b.x * w),
      Math.floor(b.y * h),
      Math.ceil(b.w * w) + 1,
      Math.ceil(b.h * h) + 1,
    );
}
// A five-second test holds each view for 1.25 s. Longer clips alternate
// direction, with an odd number of passes so each export ends on Cleaned.
function wipe(ctx, raw, clean, opt, t) {
  const W = ctx.canvas.width,
    H = ctx.canvas.height;
  const duration = opt.end - opt.start;
  const passes = 1 + 2 * Math.floor(duration / 8);
  const phase = clamp((t - opt.start) / duration) * passes;
  const u = clamp(2 * (1 - Math.abs((phase % 2) - 1)) - 0.5);
  const reveal = u * u * (3 - 2 * u);
  const k = Math.min(W / raw.width, H / raw.height);
  const w = raw.width * k,
    h = raw.height * k;
  const x = (W - w) / 2,
    y = (H - h) / 2;
  const edge = Math.round(x + (1 - reveal) * w);

  // Both canvases have already been redacted. The same transform on
  // each side keeps gates, wires and OSD registered at the seam.
  ctx.save();
  ctx.fillStyle = '#0b0d10';
  ctx.fillRect(0, 0, W, H);
  if (reveal < 1) ctx.drawImage(raw, x, y, w, h);
  if (reveal > 0) {
    ctx.save();
    if (reveal < 1) {
      ctx.beginPath();
      ctx.rect(edge, 0, W - edge, H);
      ctx.clip();
    }
    ctx.drawImage(clean, x, y, w, h);
    ctx.restore();
  }
  if (edge > x + 2 && edge < x + w - 2) {
    // Leave a small gap across the pilot's centre reticle.
    const gap = Math.abs(edge - W / 2) < w * 0.06 ? h * 0.06 : 0;
    const length = h / 2 - gap;
    for (const [width, colour] of [
      [4, 'rgba(0,0,0,.55)'],
      [2, '#ffcc62'],
    ]) {
      ctx.fillStyle = colour;
      ctx.fillRect(edge - width / 2, y, width, length);
      ctx.fillRect(edge - width / 2, H / 2 + gap, width, length);
    }
  }

  // Put the labels in the side margins when available (including 4:3
  // footage). On wider inputs avoid the corner voltage and timer readouts.
  ctx.font = 'bold 22px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const inMargins = x >= 144;
  const top = Math.max(12, y + h * 0.1 - 20);
  for (const original of [true, false]) {
    const label = original ? 'Original' : 'Cleaned';
    const width = ctx.measureText(label).width + 32;
    const inset = inMargins ? x / 2 : x + w * 0.32;
    const cx = original ? inset : W - inset;
    const room = inMargins
      ? (original ? 1 - reveal : reveal) * w
      : (original ? edge - cx : cx - edge) - width / 2;
    if (room <= 8) continue;
    ctx.globalAlpha = clamp((room - 8) / 46);
    ctx.fillStyle = 'rgba(9,12,16,.86)';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(cx - width / 2, top, width, 40, 8);
    else ctx.rect(cx - width / 2, top, width, 40);
    ctx.fill();
    ctx.fillStyle = original ? '#f5f7fa' : '#ffcf62';
    ctx.fillText(label, cx, top + 21);
  }
  ctx.restore();
}
function compare(ctx, raw, clean, opt, t) {
  if (opt.mode === 'wipe') return wipe(ctx, raw, clean, opt, t);
  const W = ctx.canvas.width,
    H = ctx.canvas.height,
    vertical = opt.mode === 'short';
  const tag = opt.sync ? 'Dual DVR composite' : 'Cleaned';
  if (opt.mode === 'master' && !opt.sync) {
    ctx.drawImage(clean, 0, 0, W, H);
    return;
  }
  const n = opt.mode === 'master' ? 1 : 2;
  ctx.fillStyle = '#0b0d10';
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < n; i++) {
    const isRaw = n === 2 && !i,
      src = isRaw ? raw : clean;
    const a = vertical ? W : W / n,
      b = vertical ? H / n : H,
      x = vertical ? 0 : i * a,
      y = vertical ? i * b : 0;
    const fsize = Math.max(11, Math.min(24, Math.round(a * 0.036))),
      bar = n === 1 ? 0 : fsize + 18;
    const k = Math.min(a / src.width, (b - bar) / src.height),
      w = src.width * k,
      h = src.height * k;
    const cy = y + (b - h - bar) / 2;
    ctx.drawImage(src, x + (a - w) / 2, cy + bar, w, h);
    ctx.font = 'bold ' + fsize + 'px sans-serif';
    const name = isRaw ? 'Original DVR' : tag;
    ctx.fillStyle = 'rgba(10,11,13,.88)';
    ctx.fillRect(x, cy, Math.min(a, ctx.measureText(name).width + 32), fsize + 18);
    ctx.fillStyle = isRaw ? '#f5f7fa' : '#ffcf62';
    ctx.fillText(name, x + 14, cy + fsize + 5);
  }
}
async function render(m, opt, donor, exporting) {
  const { w, h } = dimensions(m, opt);
  const orig = surface(w, h),
    clean = surface(w, h),
    writer = exporting ? await createWriter(m, opt, write) : null;
  let older = null,
    prev = null,
    played = 0,
    borrowedFrames = 0,
    borrowedPixels = 0,
    pct = 0,
    lastSent = 0;
  let clock = 0,
    firstTime = null,
    before = null,
    after = null;
  const iter = donor && opt.sync ? pairedFrames(donor, opt, w, h) : null;
  const duration = opt.end - opt.start,
    begin = performance.now();
  let maskCanvas;
  try {
    for await (const f of m.video(
      Math.max(0, opt.start - (opt.settings?.flicker ? 2.6 : 1.6) / m.fps),
      Math.min(m.dur, opt.end),
    )) {
      if (f.t >= opt.end - 1e-6) break;
      f.draw(orig, w, h);
      const pixels = get(orig, w, h);
      if (f.t + f.d <= opt.start + 0.00001) {
        older = prev;
        prev = pixels;
        continue;
      }
      if (firstTime == null) {
        firstTime = Math.max(opt.start, f.t);
        clock = performance.now();
      }
      if (
        !exporting &&
        opt.play &&
        played > 0 &&
        performance.now() > clock + (f.t + f.d - firstTime) * 1000 + 25
      ) {
        older = prev;
        prev = pixels;
        continue;
      }
      const bypass = opt.skip?.some(([a, b]) => f.t >= a && f.t < b);
      let other = null;
      if (iter && !bypass) {
        const target = f.t * opt.sync.rate + opt.sync.offset;
        while (!after || after.t < target) {
          before = after;
          after = (await iter.next()).value || { t: Infinity };
        }
        const near = before && target - before.t < after.t - target ? before : after;
        if (Math.abs(near.t - target) < 0.74 / donor.fps) other = near.data;
      }
      const r = bypass
        ? { data: pixels, mask: new Uint8Array(w * h) }
        : repair(pixels, w, h, opt.settings, prev, other);
      if (!bypass && (opt.settings?.bleed || opt.settings?.flicker))
        analogue(pixels, w, h, opt.settings, prev, older, r);
      older = opt.settings?.flicker ? prev : null;
      prev = pixels;
      if (r.borrowed) {
        borrowedFrames++;
        borrowedPixels += r.borrowed;
      }
      clean.putImageData(new ImageData(r.data, w, h), 0, 0);
      redactions(orig, opt.privacy, w, h);
      redactions(clean, opt.privacy, w, h);
      if (exporting) {
        compare(writer.canvas, orig.canvas, clean.canvas, opt, f.t);
        const t = Math.max(0, f.t - opt.start),
          d = Math.min(duration - t, f.t + f.d - opt.start, f.d);
        if (d > 1e-6) await writer.add(t, d);
        pct = clamp((t + d) / duration);
        if (performance.now() - lastSent > 160) {
          send('rendering', {
            p: pct,
            eta: (((performance.now() - begin) / 1000) * (1 - pct)) / Math.max(0.0001, pct),
            borrowedFrames,
          });
          lastSent = performance.now();
        }
      } else {
        if (opt.play) {
          let wait = clock + (f.t - firstTime) * 1000 - performance.now();
          if (wait > 0) await sleep(wait);
        }
        const raw = orig.canvas.transferToImageBitmap(),
          fixed = clean.canvas.transferToImageBitmap();
        let mask = null,
          tr = [raw, fixed];
        if (opt.showMask) {
          maskCanvas ??= surface(w, h);
          const out = new ImageData(w, h),
            buf = new Uint32Array(out.data.buffer);
          for (let i = 0; i < r.mask.length; i++)
            buf[i] = [0xff131110, 0xff58cfff, 0xffafd44d, 0xffdeb475][r.mask[i]];
          maskCanvas.putImageData(out, 0, 0);
          redactions(maskCanvas, opt.privacy, w, h);
          mask = maskCanvas.canvas.transferToImageBitmap();
          tr.push(mask);
        }
        send(
          'frame',
          {
            raw,
            fixed,
            mask,
            t: f.t,
            repair: r.repaired || 0,
            flash: r.flashPixels || 0,
            staticBand: r.staticPixels || 0,
            borrow: r.borrowed || 0,
            loss: r.scores?.loss || 0,
            mono: r.scores?.mono || 0,
            roll: r.scores?.roll || 0,
            bypass,
            comb: r.interlaced,
          },
          tr,
        );
        if (!opt.play) return;
      }
      played++;
    }
    if (exporting) {
      if (!played || pct < 0.999 - 1 / m.fps / duration)
        throw Error('The video ended early. Check the recording or trim the end.');
      await writer.finish();
      send('done', {
        played,
        borrowedFrames,
        borrowedPixels,
        elapsed: (performance.now() - begin) / 1000,
      });
    } else send('ended');
  } finally {
    await iter?.return();
  }
}
onmessage = async ({ data: o }) => {
  if (o.cmd === 'ack') {
    ack?.(o.error);
    return;
  }
  let m, donor;
  try {
    m = await openMedia(o.file);
    if (o.donor) donor = await openMedia(o.donor);
    if (o.cmd === 'sync') {
      const { synchronise } = await import('./sync.js');
      const sync = await synchronise(m, donor, (p) => send('syncing', { p }));
      send('matched', { sync });
    } else if (o.cmd === 'scan') {
      const { video, audio, dispose, ...meta } = m;
      let issue = '';
      try {
        await checkExport(m, {});
      } catch (e) {
        issue = e.message;
      }
      send('ready', { meta, issue });
      await scan(m);
    } else await render(m, o.opt, donor, o.cmd === 'export');
  } catch (e) {
    send('failure', { message: e.message || String(e), stack: e.stack });
  } finally {
    m?.dispose?.();
    donor?.dispose?.();
  }
};
