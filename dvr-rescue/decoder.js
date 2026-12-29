// OpenH264 fallback for AVC-in-MP4 when a WebCodecs decoder is unavailable.
// Uses local assets only. Each stream owns its decoder; no worker messaging,
// shared memory, WebCodecs types or external resource lookups are required.
import { EncodedPacketSink } from './vendor/media.js';

let compiled;
function check(value, message = 'Malformed H.264 data. Check the recording or try a different file.') {
  if (!value) throw new Error(message);
}
async function decoder() {
  if (!compiled) {
    const response = await fetch(new URL('./vendor/openh264.wasm', import.meta.url));
    check(response.ok, 'The offline H.264 decoder was not installed.');
    compiled = await WebAssembly.compile(await response.arrayBuffer());
  }
  let mod;
  const view = () => new DataView(mod.memory.buffer);
  const instance = await WebAssembly.instantiate(compiled, {
    env: { emscripten_notify_memory_growth() {} },
    wasi_snapshot_preview1: {
      fd_close() {
        return 0;
      },
      fd_seek() {
        return 0;
      },
      fd_write(fd, ptr, count, out) {
        // Suppress decoder diagnostic output, which can contain private metadata.
        const v = view();
        let n = 0;
        for (let i = 0; i < count; i++) n += v.getUint32(ptr + 8 * i + 4, true);
        v.setUint32(out, n, true);
        return 0;
      },
      clock_time_get(id, precision, out) {
        view().setBigUint64(out, BigInt(Math.floor(performance.now() * 1e6)), true);
        return 0;
      },
    },
  });
  mod = instance.exports;
  mod._initialize();
  return mod;
}

// ISO/IEC 14496-15 AVC configuration record. Convert each length-prefixed
// access unit to Annex B. Prepend the SPS and PPS again at seek points.
function parseConfig(config) {
  const a = new Uint8Array(config.description);
  check(
    a.length >= 7 && a[0] === 1 && [66, 77, 100].includes(a[1]),
    'Software decoding needs length-prefixed H.264 Baseline, Main or High (8-bit 4:2:0).',
  );
  const lengthSize = (a[4] & 3) + 1,
    parameterSets = [];
  let pos = 6;
  for (let group = 0; group < 2; group++) {
    const count = group ? a[pos++] : a[5] & 31;
    check(count > 0);
    for (let i = 0; i < count; i++) {
      const n = a[pos] * 256 + a[pos + 1];
      pos += 2;
      check(n > 0 && pos + n <= a.length);
      parameterSets.push(a.subarray(pos, pos + n));
      pos += n;
    }
  }
  return { lengthSize, parameterSets };
}

function feed(mod, ctx, packet, config) {
  const { lengthSize, parameterSets } = config;
  const units = packet.type === 'key' ? parameterSets.slice() : [];
  const a = packet.data;
  check(a.length && a.length <= 67108864);
  for (let pos = 0; pos < a.length;) {
    check(pos + lengthSize <= a.length && units.length < 65536);
    let n = 0;
    for (let i = 0; i < lengthSize; i++) n = n * 256 + a[pos++];
    check(n > 0 && pos + n <= a.length);
    units.push(a.subarray(pos, pos + n));
    pos += n;
  }
  const bytes = units.reduce((n, unit) => n + unit.length + 4, 0);
  const ptr = mod.ok_alloc(bytes);
  check(ptr, 'Not enough memory to decode this H.264 packet.');
  try {
    const memory = new Uint8Array(mod.memory.buffer);
    let cursor = ptr;
    for (const unit of units) {
      memory.set([0, 0, 0, 1], cursor);
      memory.set(unit, cursor + 4);
      cursor += unit.length + 4;
    }
    return mod.ok_decoder_decode(ctx, ptr, bytes, BigInt(Math.round(packet.timestamp * 1e6)));
  } finally {
    mod.ok_free(ptr);
  }
}

function picture(mod, ctx, sizePtr, space, target) {
  const ptr = mod.ok_decoder_frame_blob(ctx, sizePtr);
  const view = new DataView(mod.memory.buffer);
  const len = view.getUint32(sizePtr, true);
  check(ptr && len >= 64 && ptr + len <= view.byteLength);
  const head = (i) => view.getUint32(ptr + i, true);
  const w = head(8),
    h = head(12),
    pixels = w * h;
  // The KMP 1.0.2 HOK1 frame packet has a 64-byte header. Validate every
  // plane before conversion. Do not expose padding or an unfilled frame.
  check(
    head(0) === 0x314b4f48 &&
      head(4) === 1 &&
      head(16) === 1 &&
      w > 0 &&
      h > 0 &&
      !(w % 2 || h % 2) &&
      pixels <= 9437184 &&
      head(20) === w &&
      head(24) === w / 2 &&
      head(28) === w / 2 &&
      head(40) === pixels &&
      head(44) === pixels / 4 &&
      head(48) === pixels / 4 &&
      len === 64 + pixels * 1.5,
    'Unsupported AVC frame layout. Use 8-bit 4:2:0 video.',
  );
  if (!target.image) target.image = new ImageData(w, h);
  check(
    target.image.width === w && target.image.height === h,
    'This H.264 stream changes resolution. Export individual sections at a single resolution.',
  );
  const bytes = new Uint8Array(mod.memory.buffer, ptr + 64, len - 64);
  const rgba = target.image.data;
  // Integer YUV conversion. Default unspecified SD video to BT.601.
  const hd = space?.matrix === 'bt709',
    full = space?.fullRange;
  const bias = full ? 0 : 16,
    gain = full ? 256 : 298;
  const [rv, gu, gv, bu] = full
    ? hd
      ? [403, 48, 120, 475]
      : [359, 88, 183, 454]
    : hd
      ? [459, 55, 136, 541]
      : [409, 100, 208, 516];
  for (let y = 0; y < h; y++) {
    const chromaRow = pixels + (y >> 1) * (w >> 1);
    for (let x = 0; x < w; x++) {
      const p = y * w + x,
        i = p * 4,
        k = chromaRow + (x >> 1);
      const l = (bytes[p] - bias) * gain + 128;
      const u = bytes[k] - 128,
        v = bytes[k + pixels / 4] - 128;
      rgba[i] = (l + rv * v) >> 8;
      rgba[i + 1] = (l - gu * u - gv * v) >> 8;
      rgba[i + 2] = (l + bu * u) >> 8;
      rgba[i + 3] = 255;
    }
  }
  return (c, width, height) => {
    if (width === w && height === h) c.putImageData(target.image, 0, 0);
    else {
      target.stage ??= new OffscreenCanvas(w, h).getContext('2d', { alpha: false });
      target.stage.putImageData(target.image, 0, 0);
      c.drawImage(target.stage.canvas, 0, 0, width, height);
    }
  };
}

// The wrapper's reported PTS belongs to the *input packet*. OpenH264 emits
// pictures in display order, so instead consume the smallest outstanding PTS.
// Store only timings between calls, with one reusable image for drawing.
export async function* softwareDecode(v, first, from, to) {
  const cfg = await v.getDecoderConfig();
  check(cfg && (await v.getCodec()) === 'avc', 'Only H.264 has an offline software decoder.');
  check(!(await v.getRotation()), 'Software decoding does not support rotated H.264 recordings.');
  check(
    cfg.codedWidth > 0 && cfg.codedHeight > 0 && cfg.codedWidth * cfg.codedHeight <= 9437184,
    'This video is too large for the software H.264 decoder.',
  );
  const shape = parseConfig(cfg);
  const sink = new EncodedPacketSink(v);
  const firstPacket =
    (await sink.getKeyPacket(first + Math.max(0, from))) || (await sink.getFirstKeyPacket());
  check(firstPacket, 'No H.264 keyframe found.');
  const mod = await decoder(),
    ctx = mod.ok_decoder_create();
  check(ctx, 'The software H.264 decoder could not start.');
  const size = mod.ok_alloc(4);
  const target = {},
    pending = [];
  let last = -Infinity;
  try {
    check(size, 'Not enough memory to open this recording.');
    function output(status) {
      check(status === 0 || status === 1, 'The software H.264 decoder rejected a picture.');
      if (!mod.ok_decoder_frame_ready(ctx)) return null;
      const next = pending.shift();
      check(next && next.t > last, 'Ambiguous picture order in the recording.');
      last = next.t;
      if (next.t + next.d <= from + 1e-6 || next.t >= to - 1e-6) return null;
      next.draw = picture(mod, ctx, size, cfg.colorSpace, target);
      return next;
    }
    for await (const packet of sink.packets(firstPacket)) {
      check(
        pending.length < 32 && Number.isFinite(packet.timestamp) && packet.duration > 0,
        'Unsupported frame timing or damaged H.264 data.',
      );
      pending.push({ t: packet.timestamp - first, d: packet.duration });
      pending.sort((a, b) => a.t - b.t);
      const f = output(feed(mod, ctx, packet, shape));
      if (f) yield f;
      if (last >= to - 1e-6) return;
    }
    while (pending.length) {
      const old = pending.length;
      const f = output(mod.ok_decoder_flush(ctx));
      check(pending.length < old, 'Incomplete H.264 data. No picture was substituted.');
      if (f) yield f;
      if (last >= to - 1e-6) return;
    }
  } finally {
    if (size) mod.ok_free(size);
    mod.ok_decoder_destroy(ctx);
  }
}
