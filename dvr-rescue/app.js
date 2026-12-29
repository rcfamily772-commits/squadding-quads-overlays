import { presets } from './core.js';
import { dimensions, openMedia } from './io.js';
import { destination, sweep } from './save.js';
const $ = (id) => document.getElementById(id),
  q = (s) => document.querySelectorAll(s),
  android = window.SQAndroid;
const icons = {
  folder: 'M3 7V5h6l2 2h10v3M3 7v12h16l3-9H6l-3 9',
  shield: 'M12 2L4 5v6q0 7 8 11 8-4 8-11V5z M8 12l3 3 5-6',
  play: 'M7 4l12 8-12 8Z',
  pause: 'M7 5h3v14H7zM14 5h3v14h-3z',
  next: 'M5 5l11 7-11 7zM19 5v14',
  back: 'M19 5L8 12l11 7zM5 5v14',
  eye: 'M2 12Q12-2 22 12Q12 26 2 12zM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  repeat: 'M17 2l4 4-4 4M21 6H7a4 4 0 0 0-4 4M7 22l-4-4 4-4M3 18h14a4 4 0 0 0 4-4',
  zoom: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6M7 10h6m-3-3v6',
  expand: 'M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6',
  bolt: 'M14 2L4 14h7l-1 8 10-12h-7z',
  speed: 'M3 18a10 10 0 1 1 18 0H3zM12 14l5-6',
  check: 'M3 12l6 6 12-12',
  spark: 'M10 4q0 8 8 8-8 0-8 9 0-9-8-9 8 0 8-8zM19 2v6m-3-3h6',
  download: 'M12 3v12M7 10l5 5 5-5M4 15v5h16v-5',
};
function icon(key) {
  return (
    '<svg width="20" height="20" viewBox="0 0 24 24" fill="' +
    (['play', 'pause'].includes(key) ? 'currentColor' : 'none') +
    '" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="' +
    icons[key] +
    '"/></svg>'
  );
}
q('[data-i]').forEach((el) => (el.innerHTML = icon(el.dataset.i)));
const fmt = (v) => {
  let n = Math.max(0, Math.round(v * 100));
  return (
    String(Math.floor(n / 6000)).padStart(2, '0') +
    ':' +
    ((n % 6000) / 100).toFixed(2).padStart(5, '0')
  );
};
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const tell = (t) => {
  $('notice').textContent = t || '';
  $('notice').hidden = !t;
};
const storage = 'sq-profiles-v1',
  labels = {
    strength: 'Strength',
    colour: 'Colour streaks',
    snow: 'Snow reduction',
    line: 'Line correction',
    temporal: 'Temporal strength',
    rainbow: 'Rainbow flashes',
    bursts: 'Static bands',
    grain: 'Fine noise',
    detail: 'Detail recovery',
    bleed: 'Chroma alignment',
    flicker: 'Alternating flicker',
  };
const tips = {
  auto: 'Repairs likely interference while preserving clean detail.',
  indoor:
    'For LED gates and dim interiors. Reduces colour speckle without blending moving objects.',
  light: 'Gentle corrections for a mostly clear feed.',
  fast: 'Avoids borrowing from previous frames during fast moves.',
  heavy: 'Stronger repairs for dense static and colour streaks.',
  night: 'Reduces noise in dark, low-motion areas.',
  custom: 'Your current repair settings.',
};
let file,
  meta,
  scanWorker,
  previewWorker,
  pairWorker,
  saver,
  latest,
  playing = false,
  timer,
  held = false,
  loop = false,
  split = 0.5,
  view = 'split',
  time = 0,
  start = 0,
  end = 0,
  zoom = 1,
  cx = 0.5,
  cy = 0.5;
let sections = {},
  settings = {},
  boxes = [],
  drawing = '',
  skip = [],
  pair = null,
  sync = null,
  queue = [],
  profiles = {},
  progressID = 0;
const work = () => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
const sound = new Audio();
sound.preload = 'metadata';
let soundStart = false;
function soundSync(t) {
  if (!soundStart || !playing || $('listen').hidden) return;
  if (sound.paused || Math.abs(sound.currentTime - t) > 0.24) sound.currentTime = t;
  if (sound.paused)
    sound.play().catch((e) => {
      if (e.name !== 'AbortError') {
        $('listen').hidden = true;
        tell(
          'Audio preview unavailable. The original audio will still be included when exporting.',
        );
      }
    });
}
$('listen').onclick = () => {
  soundStart = !soundStart;
  $('listen').classList.toggle('on', soundStart);
  $('listen').setAttribute('aria-pressed', String(soundStart));
  if (soundStart) soundSync(time);
  else sound.pause();
};
const track = $('seek'),
  display = $('display'),
  ctx = display.getContext('2d', { alpha: false });
const activeSync = () =>
  $('mode').value === 'master' && sync ? { ...sync, offset: Number($('offset').value) } : null;
function options() {
  return {
    software: $('software').checked,
    mode: $('mode').value,
    start,
    end,
    settings: { ...settings, boxes: boxes.filter((x) => !x.privacy) },
    privacy: boxes.filter((x) => x.privacy),
    skip,
    lite: $('lite').checked,
    aspect: $('aspect').value,
    sync: activeSync(),
    showMask: view === 'mask',
  };
}
function updateInfo() {
  if (!meta) return;
  const { ow, oh, bitrate } = dimensions(meta, options());
  const mb = ((end - start) * (bitrate + (meta.ac ? 128000 : 0))) / 8e6;
  $('estimate').textContent =
    ow +
    ' × ' +
    oh +
    '  ·  ' +
    fmt(end - start) +
    '  ·  ~' +
    Math.max(0.1, mb).toFixed(1) +
    ' MB · ' +
    (meta.ac ? 'AAC' : 'Silent');
  $('interval').textContent =
    !start && end === meta.dur ? 'Whole flight' : fmt(start) + ' – ' + fmt(end);
  $('range').style.left = (start / meta.dur) * 100 + '%';
  $('range').style.width = ((end - start) / meta.dur) * 100 + '%';
  $('pair').disabled = $('mode').value !== 'master';
  $('offset').disabled = $('pair').disabled;
  if (pair)
    $('matchstatus').textContent = activeSync()
      ? 'Matched · ' +
        (sync.confidence * 100).toFixed(0) +
        '% similarity score · ' +
        ((sync.rate - 1) * 100).toFixed(2) +
        '% drift. Exports labelled Dual DVR composite.'
      : 'Merging disabled for review.';
}
function stop() {
  playing = false;
  sound.pause();
  clearTimeout(timer);
  previewWorker?.terminate();
  previewWorker = null;
  $('play').innerHTML = icon('play');
  $('busy').hidden = true;
}
function closeFrame() {
  if (latest) {
    latest.raw.close();
    latest.fixed.close();
    latest.mask?.close();
    latest = null;
  }
}
function setTime(t) {
  time = clamp(t, 0, meta.dur);
  $('clock').textContent = fmt(time);
  track.value = time;
}
function fit() {
  if (!latest) return;
  const W = latest.raw.width,
    H = latest.raw.height,
    wrap = $('screen'),
    k = Math.min(wrap.clientWidth / W, wrap.clientHeight / H);
  $('frame').style.width = Math.round(W * k) + 'px';
  $('frame').style.height = Math.round(H * k) + 'px';
  if (display.width !== W || display.height !== H) {
    display.width = W;
    display.height = H;
  }
  paint();
}
new ResizeObserver(fit).observe($('screen'));
function paint() {
  if (!latest) return;
  const W = display.width,
    H = display.height,
    v = held ? 'raw' : view;
  function draw(src) {
    ctx.drawImage(
      src,
      (cx - 0.5 / zoom) * W,
      (cy - 0.5 / zoom) * H,
      W / zoom,
      H / zoom,
      0,
      0,
      W,
      H,
    );
  }
  $('splitter').hidden = v !== 'split' || $('edit').checked;
  $('sides').hidden = $('splitter').hidden || split < 0.21 || split > 0.79;
  $('sides').lastElementChild.textContent = activeSync() ? 'Composite' : 'Cleaned';
  if (v === 'split') {
    draw(latest.fixed);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W * split, H);
    ctx.clip();
    draw(latest.raw);
    ctx.restore();
    $('splitter').style.left = split * 100 + '%';
  } else draw(latest[v] || latest.fixed);
}
function preview(play = false) {
  stop();
  if (!meta) return;
  if (play && (time >= end - 0.0001 || time < start)) setTime(start);
  const opt = options();
  opt.start = Math.min(time, meta.dur - 0.5 / meta.fps);
  opt.end = play ? end : Math.min(meta.dur, opt.start + 1.2 / meta.fps);
  opt.play = play;
  playing = play;
  if (play) $('play').innerHTML = icon('pause');
  const w = (previewWorker = work());
  w.onerror = (e) => {
    stop();
    tell(e.message || 'Worker unavailable. Open the site over HTTPS or localhost.');
  };
  w.onmessage = ({ data: r }) => {
    if (w !== previewWorker) return;
    if (r.type === 'failure') {
      stop();
      tell(r.message);
      return;
    }
    if (r.type === 'ended') {
      if (loop && play) {
        setTime(start);
        preview(true);
      } else {
        if (play) setTime(end);
        stop();
      }
      return;
    }
    if (r.type !== 'frame') return;
    closeFrame();
    latest = r;
    $('busy').hidden = true;
    setTime(r.t);
    soundSync(r.t);
    fit();
    $('repairs').textContent = r.bypass
      ? 'Bypassed'
      : r.loss > 0.5
        ? 'Signal loss · unchanged'
        : r.borrow
          ? 'Borrowed ' + r.borrow.toLocaleString() + ' px at ' + fmt(r.t)
          : r.repair.toLocaleString() +
            ' px adjusted' +
            (r.roll
              ? ' · check sync'
              : r.mono
                ? ' · colour loss'
                : r.flash
                  ? ' · rainbow flash'
                  : r.staticBand
                    ? ' · static band'
                    : r.comb
                      ? ' · combing detected'
                      : '');
    if (!play) stop();
  };
  w.postMessage({ cmd: 'preview', file, opt, donor: opt.sync ? pair : null });
}
function seek(t) {
  if (!meta) return;
  stop();
  setTime(clamp(t, 0, meta.dur - 0.5 / meta.fps));
  timer = setTimeout(() => preview(), 55);
}
function refresh() {
  if (!meta) return;
  updateInfo();
  seek(time);
}
function repaint() {
  paint();
  showZones();
}
function setView(v) {
  view = v;
  $('key').hidden = v !== 'mask';
  q('[data-view]').forEach((el) => el.classList.toggle('on', el.dataset.view === view));
  if (v === 'mask' && !latest?.mask) refresh();
  else paint();
}
q('[data-view]').forEach((el) => (el.onclick = () => setView(el.dataset.view)));
track.oninput = () => seek(Number(track.value));
$('play').onclick = () => {
  if (playing) stop();
  else {
    editMode(false);
    preview(true);
  }
};
$('repeat').onclick = () => {
  $('repeat').classList.toggle('on', (loop = !loop));
};
$('back').onclick = () => meta && seek(time - 1 / meta.fps);
$('next').onclick = () => meta && seek(time + 1 / meta.fps);
$('full').onclick = async () => {
  try {
    document.fullscreenElement
      ? await document.exitFullscreen()
      : await document.querySelector('.viewer').requestFullscreen();
  } catch {
    tell('Full screen is unavailable in this viewer. Rotate your phone for a larger preview.');
  }
};
$('hold').onpointerdown = (e) => {
  $('hold').setPointerCapture(e.pointerId);
  held = true;
  paint();
};
$('hold').onlostpointercapture = () => {
  held = false;
  paint();
};
$('zoom').onclick = () => {
  editMode(false);
  zoom = zoom === 1 ? 2 : zoom === 2 ? 4 : 1;
  cx = cy = 0.5;
  $('zoom').classList.toggle('on', zoom > 1);
  paint();
};
document.addEventListener('keydown', (e) => {
  if (/INPUT|SELECT|BUTTON|SUMMARY/.test(e.target.tagName) || $('progress').open) return;
  const id = { ' ': 'play', ArrowLeft: 'back', ArrowRight: 'next' }[e.key];
  if (id) {
    e.preventDefault();
    $(id).click();
  }
});
function trim(a, b) {
  if (!meta) return;
  if (b - a < 0.9 / meta.fps) {
    tell('The out point must follow the in point.');
    return;
  }
  start = clamp(a, 0, meta.dur);
  end = clamp(b, 0, meta.dur);
  updateInfo();
}
$('markin').onclick = () => trim(time, end);
$('markout').onclick = () => meta && trim(start, Math.min(meta.dur, time + 1 / meta.fps));
$('resettrim').onclick = () => meta && trim(0, meta.dur);
for (const k of ['worst', 'fast', 'clean'])
  $(k).onclick = () => {
    if (sections[k] == null) return;
    const t = sections[k];
    trim(t, Math.min(t + 5, meta.dur));
    seek(t);
    if (!loop) $('repeat').click();
  };
const jumps = (show) => ['worst', 'fast', 'clean'].forEach((k) => ($(k).disabled = !show));
// Nearby detections belong to the same incident. Seek to the strongest
// sample without modifying trim points or changing the export range.
let events = [],
  eventIndex = -1;
function indexFaults(samples) {
  events = [];
  eventIndex = -1;
  let last = -Infinity;
  for (const sample of samples) {
    const values = [sample.loss, sample.roll, sample.mono, sample.colour, sample.snow, sample.line];
    if (sample.snow < 0.5) values[4] = 0;
    const score = Math.max(...values);
    if (score < 0.38) continue;
    const tag = ['Loss', 'Sync break', 'Colour loss', 'Colour', 'Static', 'Tear'][
      values.indexOf(score)
    ];
    const item = { t: sample.t, score, tag };
    const prev = events[events.length - 1];
    if (!prev || sample.t - last > 0.38 || prev.tag !== tag || sample.t - prev.start > 2) {
      events.push({ ...item, start: sample.t });
    } else if (score > prev.score) Object.assign(prev, item);
    last = sample.t;
  }
  $('incidents').hidden = !events.length;
  $('eventCount').textContent =
    events.length + (events.length === 1 ? ' suspect section' : ' suspect sections');
}
function goFault(step) {
  if (!events.length || !meta) return;
  if (eventIndex < 0 || Math.abs(events[eventIndex].t - time) > 1 / meta.fps + 0.01) {
    eventIndex =
      step > 0
        ? events.findIndex((e) => e.t >= time - 0.001)
        : events.reduce((idx, e, i) => (e.t <= time + 0.001 ? i : idx), -1);
    if (eventIndex === -1) eventIndex = step > 0 ? 0 : events.length - 1;
  } else eventIndex = (eventIndex + step + events.length) % events.length;
  const e = events[eventIndex];
  $('eventCount').textContent = e.tag + ' · ' + (eventIndex + 1) + ' / ' + events.length;
  seek(e.t);
}
$('prevFault').onclick = () => goFault(-1);
$('nextFault').onclick = () => goFault(1);
function wave(samples) {
  indexFaults(samples);
  const cv = $('wave'),
    g = cv.getContext('2d'),
    W = cv.width,
    H = cv.height;
  g.clearRect(0, 0, W, H);
  let max = 0,
    loss = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i],
      x = Math.floor((W * s.t) / meta.dur),
      next = ((samples[i + 1]?.t ?? meta.dur) * W) / meta.dur;
    const v = Math.max(s.colour, s.snow, s.line, s.mono, s.roll);
    max = Math.max(max, v);
    if (s.loss > 0.5) loss++;
    const width = Math.max(2, Math.ceil(next - x) - 1);
    if (s.loss > 0.5) {
      g.fillStyle = '#f57669';
      g.fillRect(x, 0, width, H);
      continue;
    }
    const lanes = [
      [Math.max(s.colour, s.mono), '#dd8cf2'],
      [s.snow, '#f9c44e'],
      [Math.max(s.line, s.roll), '#65b4ed'],
    ].filter(([n]) => n >= 0.12);
    if (!lanes.length) {
      g.fillStyle = '#464c55';
      g.fillRect(x, H - 6, width, 6);
      continue;
    }
    let bottom = H;
    const total = lanes.reduce((n, [a]) => n + Math.max(0.25, a), 0);
    for (const [n, fill] of lanes) {
      const h = Math.ceil(((H - 2) * Math.max(0.25, n)) / Math.max(1, total));
      g.fillStyle = fill;
      g.fillRect(x, bottom - h, width, h);
      bottom -= h;
    }
  }
  $('summary').textContent = loss
    ? 'Dropout detected'
    : max < 0.25
      ? 'No significant fault'
      : 'Suspected damage';
  $('scanstatus').textContent = max < 0.25 && !loss ? 'No clear faults' : 'Scan complete';
  $('worst').disabled = max < 0.15;
}
function unpair() {
  pairWorker?.terminate();
  pairWorker = null;
  pair = sync = null;
  $('matchstatus').textContent = 'Use a clean master to enable matching.';
  $('offsetlabel').hidden = true;
  $('second').value = '';
}
function load(f, play = false) {
  stop();
  closeFrame();
  unpair();
  scanWorker?.terminate();
  file = f;
  meta = null;
  sections = {};
  skip = [];
  $('skips').textContent = '';
  tell('');
  jumps(false);
  indexFaults([]);
  $('summary').textContent = $('metadata').textContent = $('repairs').textContent = '';
  $('scanstatus').textContent = 'Opening…';
  $('filename').textContent = f.name;
  $('busy').hidden = false;
  $('busy').textContent = 'Opening recording…';
  $('splitter').hidden = true;
  $('sides').hidden = true;
  ctx.clearRect(0, 0, display.width, display.height);
  $('wave').getContext('2d').clearRect(0, 0, 1400, 76);
  $('save').disabled = $('test').disabled = true;
  zoom = 1;
  cx = cy = 0.5;
  editMode(false);
  $('listen').hidden = true;
  if (sound.src) URL.revokeObjectURL(sound.src);
  sound.removeAttribute('src');
  sound.load();
  const w = (scanWorker = work());
  w.onerror = (e) => {
    tell(e.message || 'Video worker failed to start. Check browser support.');
    $('busy').hidden = true;
  };
  w.onmessage = ({ data: r }) => {
    if (w !== scanWorker) return;
    if (r.type === 'failure') {
      tell(r.message);
      $('scanstatus').textContent = 'Scan stopped';
      $('busy').hidden = true;
      w.terminate();
      return;
    }
    if (r.type === 'ready') {
      meta = r.meta;
      const { w: width, h, fps, dur, codec, ac, aspect, space } = meta;
      const norm =
        Math.abs(fps - 25) < 0.1 || Math.abs(fps - 50) < 0.1
          ? 'PAL rate'
          : Math.abs(fps - 29.97) < 0.15 || Math.abs(fps - 59.94) < 0.2
            ? 'NTSC rate'
            : '';
      $('metadata').textContent = [
        width + ' × ' + h,
        +fps.toFixed(3) + ' fps',
        norm,
        codec,
        ac ? ac.toUpperCase() : 'Silent',
        space,
        aspect !== '1:1' ? 'PAR ' + aspect : '',
      ]
        .filter(Boolean)
        .join(' · ');
      if (ac && /\.(mp4|m4v|mov|webm)$/i.test(file.name)) {
        sound.onloadedmetadata = () => {
          if (Number.isFinite(sound.duration)) $('listen').hidden = false;
        };
        sound.onerror = () => {
          $('listen').hidden = true;
        };
        sound.src = URL.createObjectURL(file);
      }
      track.max = dur;
      $('endclock').textContent = '/ ' + fmt(dur);
      start = 0;
      end = dur;
      setTime(0);
      updateInfo();
      if (r.issue) tell(r.issue);
      $('save').disabled = $('test').disabled = false;
      preview(play);
      $('scanstatus').textContent = 'Scanning…';
    }
    if (r.type === 'scanning')
      $('scanstatus').textContent = 'Scanning ' + Math.floor(r.p * 100) + '%';
    if (r.type === 'scan') {
      sections = r.sections;
      jumps(true);
      wave(r.samples);
      w.terminate();
    }
  };
  w.postMessage({ cmd: 'scan', file });
}
window.addEventListener('sq-shared', () => tell('Shared recording ready. Tap Open DVR.'));
function selectFiles(files, play = false) {
  queue = Array.from(files);
  if (!queue.length) return;
  $('batch').hidden = queue.length < 2;
  $('queue').textContent =
    queue.length + ' files · full flights, current settings and privacy zones';
  load(queue[0], play);
}
$('open').onclick = () => $('file').click();
$('file').onchange = () => {
  selectFiles($('file').files);
  $('file').value = '';
};
window.ondragover = (e) => e.preventDefault();
window.ondrop = (e) => {
  e.preventDefault();
  if (!$('progress').open) selectFiles(e.dataTransfer.files);
};
async function sample(play = false) {
  try {
    const res = await fetch('./sample.mp4');
    if (!res.ok) throw Error('Sample unavailable. Open a local recording.');
    const f = new File([await res.blob()], 'Sample flight · Race gates.mp4', { type: 'video/mp4' });
    if (!play && file) return;
    if (play) use('auto');
    selectFiles([f], play);
  } catch (e) {
    tell(e.message);
    $('busy').hidden = true;
  }
}
$('sample').onclick = () => sample(true);
function custom() {
  $('preset').value = 'custom';
  $('hint').textContent = tips.custom;
  refresh();
}
for (const [k, title] of Object.entries(labels)) {
  const label = document.createElement('label');
  label.className = 'control';
  label.innerHTML =
    '<span class="row">' +
    title +
    '<span class="value" id="v-' +
    k +
    '"></span></span><input type="range" id="s-' +
    k +
    '" min="0" max="100">';
  $(k === 'strength' ? 'mainControl' : 'sliders').append(label);
  $('s-' + k).oninput = (e) => {
    settings[k] = +e.target.value;
    $('v-' + k).textContent = settings[k] + '%';
    custom();
  };
}
function use(name, vals = presets[name]) {
  settings = { bleed: 0, flicker: 0, rainbow: 0, bursts: 0, grain: 0, ...vals };
  $('preset').value = name;
  $('hint').textContent = tips[name];
  for (const k of Object.keys(labels)) {
    $('s-' + k).value = settings[k];
    $('v-' + k).textContent = settings[k] + '%';
  }
  $('osd').checked = settings.osd;
  $('field').value = settings.field;
  refresh();
}
$('osd').onchange = () => {
  settings.osd = $('osd').checked;
  custom();
};
$('field').onchange = () => {
  settings.field = $('field').value;
  custom();
};
for (const id of ['aspect', 'lite', 'mode', 'offset']) $(id).onchange = refresh;
$('preset').onchange = (e) => use(e.target.value);
$('auto').onclick = () => {
  use('auto');
  setView('split');
  split = 0.5;
  paint();
};
$('skip').onclick = () => {
  if (!meta) return;
  skip.push([start, end]);
  $('skips').textContent = skip.map((r) => r.map(fmt).join(' – ')).join(' • ');
  refresh();
};
$('noskip').onclick = () => {
  skip = [];
  $('skips').textContent = '';
  refresh();
};
function editMode(on, tool = '') {
  $('edit').checked = on;
  drawing = tool;
  if (on) {
    stop();
    zoom = 1;
    cx = cy = 0.5;
    $('zoom').classList.remove('on');
  } else drawing = '';
  $('protect').classList.toggle('on', drawing === 'protect');
  $('hideZone').classList.toggle('on', drawing === 'redact');
  repaint();
}
function showZones() {
  $('boxlayer').replaceChildren();
  if (!$('edit').checked) return;
  boxes.forEach((b, j) => {
    const el = document.createElement('div');
    el.className = 'zone' + (b.privacy ? ' red' : '');
    el.dataset.j = j;
    Object.assign(el.style, {
      left: b.x * 100 + '%',
      top: b.y * 100 + '%',
      width: b.w * 100 + '%',
      height: b.h * 100 + '%',
    });
    $('boxlayer').append(el);
  });
}
$('edit').onchange = () => editMode($('edit').checked);
$('protect').onclick = () => editMode(true, 'protect');
$('hideZone').onclick = () => editMode(true, 'redact');
$('undo').onclick = () => {
  boxes.pop();
  showZones();
  refresh();
};
$('advanced').ontoggle = () => {
  if (!$('advanced').open) editMode(false);
};
let drag, lastTap;
function pos(e) {
  const b = $('frame').getBoundingClientRect();
  return { x: clamp((e.clientX - b.left) / b.width), y: clamp((e.clientY - b.top) / b.height) };
}
$('frame').onpointerdown = (e) => {
  if (!latest) return;
  const { x, y } = pos(e);
  let b = boxes[e.target.dataset.j];
  let mode = zoom > 1 && Math.abs(x - split) > 0.06 ? 'pan' : 'split';
  if ($('edit').checked) {
    if (b) {
      if (lastTap?.b === b && performance.now() - lastTap.t < 330) {
        boxes.splice(boxes.indexOf(b), 1);
        lastTap = null;
        showZones();
        refresh();
        return;
      }
      lastTap = { b, t: performance.now() };
      mode = x > b.x + b.w - 0.035 && y > b.y + b.h - 0.04 ? 'size' : 'move';
    } else if (drawing) {
      b = { x, y, w: 0, h: 0, privacy: drawing === 'redact' };
      boxes.push(b);
      mode = 'new';
    } else return;
  }
  drag = { x, y, b, old: { ...b }, cx, cy, mode };
  $('frame').setPointerCapture(e.pointerId);
  if (mode === 'split' && view === 'split') {
    split = clamp(x, 0.02, 0.98);
    paint();
  }
};
$('frame').onpointermove = (e) => {
  if (!drag) return;
  const { x, y } = pos(e),
    { b, mode, old } = drag,
    dx = x - drag.x,
    dy = y - drag.y;
  if (mode === 'pan') {
    const z = 0.5 / zoom;
    cx = clamp(drag.cx - dx / zoom, z, 1 - z);
    cy = clamp(drag.cy - dy / zoom, z, 1 - z);
    paint();
  } else if (mode === 'split') {
    split = clamp(x, 0.02, 0.98);
    paint();
  } else {
    if (mode === 'new')
      Object.assign(b, {
        x: Math.min(drag.x, x),
        y: Math.min(drag.y, y),
        w: Math.abs(dx),
        h: Math.abs(dy),
      });
    if (mode === 'move') {
      b.x = clamp(old.x + dx, 0, 1 - b.w);
      b.y = clamp(old.y + dy, 0, 1 - b.h);
    }
    if (mode === 'size') {
      b.w = clamp(x - b.x, 0.01, 1 - b.x);
      b.h = clamp(y - b.y, 0.01, 1 - b.y);
    }
    showZones();
  }
};
$('frame').onlostpointercapture = () => {
  if (drag?.b) {
    boxes = boxes.filter((r) => r.w > 0.004 && r.h > 0.004);
    showZones();
    refresh();
  }
  drag = null;
};
try {
  profiles = JSON.parse(localStorage.getItem(storage) || '{}');
} catch {}
function list() {
  const s = $('load');
  s.length = 1;
  for (const n of Object.keys(profiles)) s.add(new Option(n, n));
}
$('store').onclick = () => {
  const name = $('profileName').value.trim();
  if (!name) {
    tell('Enter a profile name first.');
    return;
  }
  try {
    Object.defineProperty(profiles, name, {
      value: JSON.parse(JSON.stringify({ settings, boxes })),
      configurable: true,
      enumerable: true,
    });
    localStorage.setItem(storage, JSON.stringify(profiles));
    list();
    $('load').value = name;
    tell('');
  } catch {
    tell('Unable to save this layout in local storage.');
  }
};
$('load').onchange = () => {
  const n = $('load').value;
  if (!n) return;
  const p = profiles[n];
  boxes = JSON.parse(JSON.stringify(p.boxes));
  $('profileName').value = n;
  showZones();
  use('custom', p.settings);
};
$('pair').onclick = () => {
  if (meta) $('second').click();
};
$('unpair').onclick = () => {
  unpair();
  refresh();
};
$('second').onchange = () => {
  const f = $('second').files[0];
  if (!f) return;
  stop();
  unpair();
  const w = (pairWorker = work());
  $('matchstatus').textContent = 'Comparing pictures…';
  w.onmessage = ({ data: r }) => {
    if (w !== pairWorker) return;
    if (r.type === 'failure') {
      $('matchstatus').textContent = r.message;
      w.terminate();
    }
    if (r.type === 'syncing')
      $('matchstatus').textContent = 'Matching ' + Math.round(r.p * 100) + '%';
    if (r.type === 'matched') {
      pair = f;
      sync = r.sync;
      $('offsetlabel').hidden = false;
      $('offset').value = sync.offset.toFixed(5);
      w.terminate();
      refresh();
    }
  };
  w.postMessage({ cmd: 'sync', file, donor: f });
};
const results = [];
function addResult(res, stats) {
  const result = document.createElement('p');
  if (res.blob) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(res.blob);
    link.download = res.name;
    link.textContent = 'Download ' + res.name;
    result.append(link);
    results.push({ ...res, url: link.href });
    link.click();
  } else result.textContent = 'Saved in Movies/SQ DVR Rescue · ' + res.name + ' ';
  result.append(
    stats.played +
      ' frames · ' +
      stats.elapsed.toFixed(1) +
      ' s' +
      (stats.borrowedFrames ? ' · ' + stats.borrowedFrames + ' frames used the second feed' : ''),
  );
  $('results').prepend(result);
}
window.addEventListener('pagehide', (e) => {
  if (!e.persisted)
    for (const r of results) {
      URL.revokeObjectURL(r.url);
      r.remove?.();
    }
});
function renderOne(f, m, opt, token) {
  return new Promise((resolve, reject) => {
    const w = work();
    let sink,
      closed = false;
    const abort = async (e) => {
      if (closed) return;
      closed = true;
      w.terminate();
      try {
        await sink?.abort();
      } catch {}
      reject(e);
    };
    saver = { abort: () => abort(Error('Export cancelled.')) };
    const { bitrate } = dimensions(m, opt),
      size = Math.ceil((((bitrate + 192000) * (opt.end - opt.start)) / 8) * 1.35) + 1048576;
    const name =
      f.name
        .replace(/\.[^.]+$/, '')
        .replace(/[^A-Za-z0-9-]+/g, '-')
        .slice(0, 52) +
      '-SQ-' +
      (opt.sync ? 'dual' : opt.mode) +
      '-' +
      Date.now() +
      '.mp4';
    w.onerror = (e) => abort(Error(e.message || 'Encoder stopped.'));
    w.onmessage = async ({ data: r }) => {
      if (closed || token !== progressID) return;
      try {
        if (r.type === 'failure') throw Error(r.message);
        if (r.type === 'write') {
          await sink.write(r);
          w.postMessage({ cmd: 'ack' });
        }
        if (r.type === 'rendering') {
          const eta = Number.isFinite(r.eta) ? '~' + fmt(r.eta) + ' left' : 'Finishing…',
            pct = Math.floor(r.p * 100);
          $('meter').value = r.p;
          $('percent').textContent = pct + '% · ' + eta;
          if (android && android.progress(pct, eta) === false) throw Error('Export cancelled.');
        }
        if (r.type === 'done') {
          w.terminate();
          $('percent').textContent = 'Finalising…';
          const res = await sink.close();
          closed = true;
          addResult(res, r);
          resolve();
        }
      } catch (e) {
        abort(e);
      }
    };
    destination(name, size)
      .then(async (d) => {
        if (closed) {
          await d.abort();
          return;
        }
        sink = d;
        w.postMessage({ cmd: 'export', file: f, opt, donor: opt.sync ? pair : null });
      })
      .catch(abort);
  });
}
async function save(kind) {
  if (!meta || $('progress').open) return;
  stop();
  tell('');
  editMode(false);
  if (kind === 'batch' && (activeSync() || skip.length)) {
    tell('Remove the second feed and clear any bypass ranges before batch export.');
    return;
  }
  const token = ++progressID,
    files = kind === 'batch' ? queue : [file];
  let wake;
  $('progress').showModal();
  $('meter').value = 0;
  $('percent').textContent = 'Starting…';
  try {
    try {
      wake = await navigator.wakeLock?.request('screen');
    } catch {}
    for (let i = 0; i < files.length; i++) {
      const f = files[i],
        m = f === file ? meta : await openMedia(f),
        opt = options();
      if (token !== progressID) throw Error('Export cancelled.');
      if (kind === 'test') {
        opt.start = clamp(time, start, Math.max(start, end - 5));
        opt.end = Math.min(opt.start + 5, end);
      }
      if (kind === 'batch') {
        opt.start = 0;
        opt.end = m.dur;
      }
      $('job').textContent =
        kind === 'batch' ? 'Saving ' + (i + 1) + ' of ' + files.length : 'Saving copy';
      $('jobname').textContent = f.name;
      $('meter').value = 0;
      $('percent').textContent = 'Starting…';
      try {
        await renderOne(f, m, opt, token);
      } finally {
        m.dispose?.();
      }
    }
  } catch (e) {
    tell(e.message);
    if (!android) $('notice').scrollIntoView({ block: 'nearest' });
  } finally {
    wake?.release();
    saver = null;
    $('progress').close();
  }
}
$('cancel').onclick = () => {
  progressID++;
  saver?.abort();
};
$('progress').oncancel = (e) => {
  e.preventDefault();
  $('cancel').click();
};
window.addEventListener('sq-cancel', () => $('cancel').click());
$('save').onclick = () => save('copy');
$('test').onclick = () => save('test');
$('batchsave').onclick = () => save('batch');
list();
use('auto');
jumps(false);
if (android?.lowMemory?.()) $('lite').checked = true;
if (!android && 'serviceWorker' in navigator)
  navigator.serviceWorker
    .register('./sw.js')
    .catch(() => tell('Offline cache unavailable. Keep this tab open.'));
if (!window.isSecureContext || !window.OffscreenCanvas) {
  tell('Open this app over HTTPS or localhost in a current browser.');
  $('busy').hidden = true;
} else if (android?.hasShared?.()) {
  tell('Shared recording ready. Tap Open DVR.');
  $('busy').hidden = true;
} else sample();
sweep().catch(() => {});
