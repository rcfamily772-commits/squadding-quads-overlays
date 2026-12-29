// All input is local. Track metadata and compressed packet offsets are indexed,
// but only a small window of decoded samples is ever live.
import * as M from './vendor/media.js';
export const surface = (w, h) =>
  new OffscreenCanvas(w, h).getContext('2d', { alpha: false, willReadFrequently: true });
const text = (b, i, n = 4) => String.fromCharCode(...b.subarray(i, i + n));
const assert = (ok, msg) => {
  if (!ok) throw Error(msg);
};
export const even = (x) => Math.max(2, Math.round(x / 2) * 2);
const bytes = async (f, i, n) => new Uint8Array(await f.slice(i, i + n).arrayBuffer());

async function avi(file) {
  let page = new Uint8Array(),
    start = 0,
    streams = [],
    frames = [],
    audio = [],
    total = 0,
    video = null,
    sound = null;
  async function read(p, n) {
    if (p < start || p + n > start + page.length) {
      page = await bytes(file, p, Math.max(n, 262144));
      start = p;
    }
    const b = page.subarray(p - start, p - start + n);
    assert(b.length === n, 'Truncated AVI header');
    return { b, v: new DataView(b.buffer, b.byteOffset, b.length) };
  }
  async function walk(p, end, stream, depth = 0) {
    assert(depth < 8, 'Invalid AVI nesting');
    while (p + 8 <= end) {
      const { b, v } = await read(p, 8),
        id = text(b, 0),
        len = v.getUint32(4, true),
        a = p + 8,
        z = a + len;
      assert(
        z <= end && z <= file.size,
        'Incomplete AVI chunk. Repair the container before opening.',
      );
      if (id === 'LIST' || id === 'RIFF') {
        const type = text((await read(a, 4)).b, 0);
        let s = stream;
        if (type === 'strl') {
          s = { index: streams.length };
          streams.push(s);
        }
        if (['AVI ', 'AVIX', 'hdrl', 'rec ', 'strl', 'movi'].includes(type))
          await walk(a + 4, z, s, depth + 1);
      } else if (id === 'strh' && stream) {
        const { b: h, v: d } = await read(a, 32);
        Object.assign(stream, {
          kind: text(h, 0),
          codec: text(h, 4),
          scale: d.getUint32(20, true),
          rate: d.getUint32(24, true),
          first: d.getUint32(28, true),
        });
        if (stream.kind === 'vids' && !video) video = stream;
        if (stream.kind === 'auds' && !sound) sound = stream;
      } else if (id === 'strf' && stream) {
        const { b: h, v: d } = await read(a, Math.min(40, len));
        if (stream.kind === 'vids')
          Object.assign(stream, {
            w: d.getInt32(4, true),
            h: Math.abs(d.getInt32(8, true)),
            codec: text(h, 16),
          });
        if (stream.kind === 'auds')
          Object.assign(stream, {
            fmt: d.getUint16(0, true),
            channels: d.getUint16(2, true),
            hz: d.getUint32(4, true),
            block: d.getUint16(12, true),
            bits: d.getUint16(14, true),
          });
      } else if (/^\d\d(dc|db)$/.test(id) && Number(id.slice(0, 2)) === video?.index) {
        frames.push([a, len]);
      } else if (/^\d\dwb$/.test(id) && Number(id.slice(0, 2)) === sound?.index && len) {
        audio.push([a, len, total]);
        total += len;
      }
      p = z + (len % 2);
    }
  }
  await walk(0, file.size, null);
  assert(
    video && frames.length && /MJPG|JPEG|MJPA/i.test(video.codec),
    'AVI support requires MJPEG video.',
  );
  const { w, h } = video,
    fps = video.rate / video.scale,
    dur = frames.length / fps;
  const aud = sound && total ? sound : null;
  if (aud)
    assert(
      aud.fmt === 1 &&
        [8, 16].includes(aud.bits) &&
        [1, 2].includes(aud.channels) &&
        aud.hz > 0 &&
        aud.block === (aud.channels * aud.bits) / 8,
      'This AVI audio is unsupported. Use mono or stereo PCM.',
    );
  const shift = (aud?.first ? (aud.first * aud.scale) / aud.rate : 0) - (video.first || 0) / fps;
  return {
    w,
    h,
    fps,
    dur,
    codec: 'MJPEG',
    ac: aud ? 'PCM' : '',
    hz: aud?.hz,
    ch: aud?.channels,
    space: 'JPEG',
    aspect: '1:1',
    async *video(from, to, step = 0) {
      const stride = Math.max(1, Math.round(fps * step));
      for (
        let i = Math.max(0, Math.floor((from + 1e-6) * fps));
        i < frames.length && i / fps < to - 1e-6;
        i += stride
      ) {
        const [p, n] = frames[i];
        let im;
        if (n) im = await createImageBitmap(file.slice(p, p + n, 'image/jpeg'));
        try {
          yield {
            t: i / fps,
            d: 1 / fps,
            draw: (c, x, y) => {
              if (im) c.drawImage(im, 0, 0, x, y);
              else c.clearRect(0, 0, x, y);
            },
          };
        } finally {
          im?.close();
        }
      }
    },
    async *audio(from, to) {
      if (!aud) return;
      const { block, hz, channels, bits } = aud;
      const l = Math.round((from - shift) * hz),
        r = Math.round((to - shift) * hz);
      for (const [p, len, off] of audio) {
        const j = off / block;
        for (let k = Math.max(j, l); k < Math.min(j + len / block, r); ) {
          const m = Math.min(k + 4096, j + len / block, r);
          yield new M.AudioSample({
            data: await bytes(file, p + (k - j) * block, (m - k) * block),
            format: bits === 16 ? 's16' : 'u8',
            sampleRate: hz,
            numberOfChannels: channels,
            timestamp: (k - l) / hz,
          });
          k = m;
        }
      }
    },
  };
}

export async function openMedia(file) {
  assert(file?.size > 16, 'Choose a complete DVR recording.');
  const head = await bytes(file, 0, 12);
  let media;
  if (text(head, 0) === 'RIFF' && text(head, 8) === 'AVI ') media = await avi(file);
  else {
    const input = new M.Input({ formats: M.ALL_FORMATS, source: new M.BlobSource(file) });
    const v = await input.getPrimaryVideoTrack(),
      a = await input.getPrimaryAudioTrack();
    assert(v, 'No video track found. Try H.264 MP4 or MJPEG AVI.');
    const codec = await v.getCodec();
    const native = typeof VideoDecoder !== 'undefined' && (await v.canDecode().catch(() => false));
    assert(
      native || codec === 'avc',
      'This device cannot decode ' +
        (codec || 'this format') +
        '. Try H.264 MP4 or MJPEG AVI in current Chrome.',
    );
    const first = await v.getFirstTimestamp(),
      end = await v.computeDuration(),
      sink = native ? new M.VideoSampleSink(v) : null;
    const ac = await a?.getCodec(),
      stats = await v.computePacketStats(150);
    const col = await v.getColorSpace(),
      par = await v.getPixelAspectRatio();
    media = {
      w: await v.getDisplayWidth(),
      h: await v.getDisplayHeight(),
      fps: stats.averagePacketRate || 25,
      dur: end - first,
      codec: codec === 'avc' ? 'H.264' : codec.toUpperCase(),
      ac: a ? ac || 'unknown' : '',
      hz: await a?.getSampleRate(),
      ch: await a?.getNumberOfChannels(),
      space:
        [col.matrix, col.fullRange == null ? '' : col.fullRange ? 'full' : 'limited']
          .filter(Boolean)
          .join(' ') || 'unspecified',
      aspect: par.num + ':' + par.den,
      dispose: () => input.dispose(),
      async *video(from, to) {
        let produced = false;
        if (sink)
          try {
            for await (const f of sink.samples(first + Math.max(0, from), first + to)) {
              produced = true;
              try {
                yield {
                  t: f.timestamp - first,
                  d: f.duration || 1 / media.fps,
                  draw: (c, w, h) => f.draw(c, 0, 0, w, h),
                };
              } finally {
                f.close();
              }
            }
            if (produced) return;
          } catch (err) {
            if (produced || codec !== 'avc') throw err;
          }
        if (codec === 'avc') {
          const { softwareDecode } = await import('./decoder.js');
          yield* softwareDecode(v, first, from, to);
        }
      },
      async *audio(from, to) {
        if (!a) return;
        const begin = first + from,
          last = first + to;
        if (ac === 'aac') {
          const packets = new M.EncodedPacketSink(a),
            cfg = await a.getDecoderConfig();
          const start = (await packets.getPacket(begin)) || (await packets.getFirstPacket());
          if (!start) return;
          for await (const p of packets.packets(start)) {
            if (p.timestamp >= last - 0.00001) break;
            if (p.timestamp + p.duration / 2 < begin - 0.00001) continue;
            yield {
              packet: p.clone({
                timestamp: Math.max(0, p.timestamp - begin),
                duration: Math.min(last - p.timestamp, p.duration),
              }),
              cfg,
            };
          }
        } else {
          if (!(await a.canDecode()))
            throw Error(
              'No decoder for ' + ac + ' audio. Export stopped to protect the soundtrack.',
            );
          for await (const s of new M.AudioSampleSink(a).samples(begin, last)) {
            const start = Math.max(0, Math.round((begin - s.timestamp) * s.sampleRate)),
              stop = Math.min(s.numberOfFrames, Math.round((last - s.timestamp) * s.sampleRate));
            if (stop > start) {
              const sub = s.trim(start, stop);
              sub.setTimestamp(Math.max(0, sub.timestamp - begin));
              yield sub;
            }
            s.close();
          }
        }
      },
    };
  }
  const { w, h, fps, dur } = media;
  assert(
    w > 0 &&
      h > 0 &&
      w * h <= 34000000 &&
      fps > 0 &&
      fps <= 1000 &&
      Number.isFinite(dur) &&
      dur > 0,
    'Invalid recording dimensions, rate or duration.',
  );
  return media;
}

export function dimensions(m, opt) {
  const a = opt.aspect === '4:3' ? 4 / 3 : opt.aspect === '16:9' ? 16 / 9 : m.w / m.h;
  const h = even(opt.lite ? Math.min(480, m.h) : m.h),
    w = even(h * a);
  const [ow, oh] =
    opt.mode === 'short'
      ? [720, 1280]
      : opt.mode === 'wide' || opt.mode === 'wipe'
        ? [1280, 720]
        : [w, h];
  return {
    w,
    h,
    ow,
    oh,
    bitrate: Math.min(35000000, Math.max(600000, Math.round(ow * oh * m.fps * 0.42))),
  };
}

export async function checkExport(m, opt) {
  const { ow: width, oh: height, bitrate } = dimensions(m, opt);
  const soft =
    opt.software || !(await M.canEncodeVideo('avc', { width, height, bitrate }).catch(() => false));
  if (soft) await import('./vendor/mini.js');
  if (
    m.ac &&
    m.ac !== 'aac' &&
    !(await M.canEncodeAudio('aac', { sampleRate: m.hz, numberOfChannels: m.ch, bitrate: 128000 }))
  ) {
    const { registerAacEncoder } = await import('./vendor/aac.js');
    registerAacEncoder();
  }
  return { width, height, bitrate, soft };
}

export async function createWriter(m, opt, write) {
  const { width, height, bitrate, soft } = await checkExport(m, opt),
    canvas = surface(width, height);
  const out = new M.Output({
    format: new M.Mp4OutputFormat({ fastStart: false }),
    target: new M.StreamTarget(new WritableStream({ write }), { chunked: true, chunkSize: 262144 }),
  });
  const vid = soft
    ? await softwareVideo(canvas, width, height, bitrate, m.fps)
    : new M.CanvasSource(canvas.canvas, { codec: 'avc', bitrate, keyFrameInterval: 2 });
  out.addVideoTrack(soft ? vid.track : vid);
  const copy = m.ac === 'aac';
  const aud = !m.ac
    ? null
    : copy
      ? new M.EncodedAudioPacketSource('aac')
      : new M.AudioSampleSource({ codec: 'aac', bitrate: 128000 });
  if (aud) out.addAudioTrack(aud);
  await out.start();
  const audio = m.audio(opt.start, opt.end);
  let chunk = null,
    count = 0;
  async function pump(until) {
    if (!aud) return;
    while (true) {
      if (!chunk) chunk = await audio.next();
      if (chunk.done) return;
      const v = chunk.value;
      if ((copy ? v.packet : v).timestamp > until) return;
      if (copy) await aud.add(v.packet, { decoderConfig: v.cfg });
      else {
        await aud.add(v);
        v.close();
      }
      count++;
      chunk = null;
    }
  }
  return {
    canvas,
    async add(t, d) {
      await pump(t + d);
      await vid.add(t, d);
    },
    async finish() {
      await vid.close();
      await pump(Infinity);
      aud?.close();
      if (aud && !count) throw Error('No audio packets in selection. Select a range with sound.');
      await out.finalize();
    },
  };
}

// For WebViews without an AVC encoder, encode bounded groups in WASM.
// Repackage their access units with the original timestamps and the primary
// soundtrack through the same streaming MP4 writer used by hardware mode.
async function softwareVideo(canvas, width, height, bitrate, fps) {
  const { createH264MP4Encoder } = await import('./vendor/mini.js');
  const track = new M.EncodedVideoPacketSource('avc');
  const stamps = [];
  let enc;
  async function flush() {
    if (!stamps.length) return;
    const bytes = enc.finalize().slice();
    enc.delete();
    enc = null;
    const input = new M.Input({ formats: [M.MP4], source: new M.BufferSource(bytes) });
    try {
      const video = await input.getPrimaryVideoTrack();
      const cfg = await video.getDecoderConfig();
      for await (const p of new M.EncodedPacketSink(video).packets()) {
        const stamp = stamps.shift();
        assert(stamp, 'Extra picture from software encoder');
        await track.add(p.clone(stamp), { decoderConfig: cfg });
      }
      assert(!stamps.length, 'Software encoder returned an incomplete group.');
    } finally {
      input.dispose();
    }
  }
  return {
    track,
    async add(timestamp, duration) {
      if (!enc) {
        enc = await createH264MP4Encoder();
        Object.assign(enc, {
          width,
          height,
          frameRate: fps,
          speed: 3,
          kbps: Math.ceil(bitrate / 1000),
          groupOfPictures: 24,
        });
        enc.initialize();
      }
      enc.addFrameRgba(canvas.getImageData(0, 0, width, height).data);
      stamps.push({ timestamp, duration });
      if (stamps.length >= 24) await flush();
    },
    async close() {
      await flush();
      track.close();
    },
  };
}
