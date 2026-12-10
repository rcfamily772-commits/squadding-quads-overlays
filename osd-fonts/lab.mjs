import {catalogue, loadFont, writeMcm, glyphCount, recordSize} from './catalogue.mjs';
import {openConnection} from './serial.mjs';
import {uploadFont} from './upload.mjs';

const byId = id => document.getElementById(id);
const list = byId('font-list'), canvas = byId('monitor-canvas'), status = byId('install-status');
const upload = byId('install-font'), save = byId('save-mcm'), progress = byId('progress');
const available = window.isSecureContext && !!navigator.serial;
let selected, activeFont, downloadUrl, mode = byId('display').dataset.mode, busy = false;
const prepared = new Map();

function makeAtlas(font) {
  const atlas = document.createElement('canvas');
  atlas.width = 16 * 12; atlas.height = 16 * 18;
  const ctx = atlas.getContext('2d');
  const im = ctx.createImageData(atlas.width, atlas.height);
  for (let id = 0; id < glyphCount; id++) {
    for (let p = 0; p < 216; p++) {
      const pair = (font[id * recordSize + (p >> 2)] >> (6 - 2 * (p % 4))) & 3;
      if (pair & 1) continue;
      const x = (id % 16) * 12 + p % 12, y = (id >> 4) * 18 + Math.floor(p / 12);
      const offset = (y * atlas.width + x) * 4;
      im.data.set(pair === 2 ? [255,255,255,255] : [0,0,0,255], offset);
    }
  }
  ctx.putImageData(im,0,0);
  return atlas;
}
function glyph(ctx, atlas, id, x, y, scale = 1) {
  ctx.drawImage(atlas, (id % 16)*12, (id >> 4)*18, 12,18, x,y, 12*scale,18*scale);
}
function word(ctx, atlas, value, x, y, scale = 1) {
  Array.from(value).forEach((letter, i) => glyph(ctx, atlas, letter.charCodeAt(0), x + i * 12 * scale, y, scale));
}
function portrait(ctx, atlas, x, y, scale = 1) {
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 7; col++) glyph(ctx, atlas, 160 + row * 24 + col, x + col*12*scale, y + row*18*scale, scale);
  }
}
const field = new Image();
field.onload = render;
field.src = '../reviews/visor-v0-3-120-vs-hdzero-boxpro-vs-rapidfire/images/field-visor.webp';
function render() {
  if (!activeFont) return;
  const w = 360;
  const h = Math.max(88, Math.round(w * canvas.clientHeight / (canvas.clientWidth || w)));
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d'); ctx.imageSmoothingEnabled = false;
  const atlas = activeFont.atlas, karen = selected.id === 'angry-karen';
  if (mode === 'flight') {
    if (field.naturalWidth) ctx.drawImage(field, 116,0,286,132,0,0,w,h);
    word(ctx,atlas,'24.1V',12,8); word(ctx,atlas,'LQ 99',w-72,8);
    word(ctx,atlas,'02:46',12,h-26); word(ctx,atlas,'ACRO',w-60,h-26);
    if (karen) portrait(ctx,atlas,138,Math.floor((h-72)/2));
    else { ctx.strokeStyle = '#ffffff'; ctx.strokeRect(176,Math.floor(h/2)-3,7,6); }
  } else {
    const scale = karen ? 1 : 2;
    const centre = Math.floor(h/2);
    if (karen) portrait(ctx,atlas,138,centre-45);
    else word(ctx,atlas,selected.sample,Math.floor((w-12*scale*selected.sample.length)/2),centre-29,scale);
    const sample = karen ? 'ANGRY KAREN' : '0123456789';
    word(ctx,atlas,sample,Math.floor((w-12*sample.length)/2),centre+(karen?31:18));
    ctx.strokeStyle = '#87987a';
    for (const [x,y,dx,dy] of [[8,8,1,1],[w-8,8,-1,1],[8,h-8,1,-1],[w-8,h-8,-1,-1]]) {
      ctx.beginPath();ctx.moveTo(x+dx*7,y);ctx.lineTo(x,y);ctx.lineTo(x,y+dy*7);ctx.stroke();
    }
  }
  canvas.setAttribute('aria-label', `${selected.name} ${mode === 'flight' ? 'flight telemetry' : 'font specimen'} preview`);
}
function previewMode(next) {
  mode = next;
  byId('display').dataset.mode = mode;
  byId('specimen').setAttribute('aria-pressed',mode === 'specimen');
  byId('flight').setAttribute('aria-pressed',mode === 'flight');
  byId('monitor-caption').textContent = mode === 'flight' ? 'SQ field footage · simulated telemetry' : '12 × 18 px per glyph';
  render();
}
function loadStyle(style) {
  if (!prepared.has(style.id)) {
    const result = loadFont(style).then(bytes => ({bytes, atlas:makeAtlas(bytes)}));
    prepared.set(style.id,result);
    result.catch(() => prepared.delete(style.id));
  }
  return prepared.get(style.id);
}
async function select(style) {
  if (busy) return;
  selected = style; activeFont = null;
  canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);
  list.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.font === style.id));
  byId('selected-name').textContent = style.name;
  byId('selected-kind').textContent = style.kind.toUpperCase() + ' / ANALOGUE';
  byId('description').textContent = style.description;
  byId('trigger-link').hidden = style.id !== 'angry-karen';
  const extra = byId('style-extra');
  extra.hidden = !['full-send','angry-karen'].includes(style.id);
  extra.href = style.id === 'angry-karen' ? 'downloads/SQ-Angry-Karen-Pack.zip' : 'downloads/SQ-Full-Send-Analogue-Pack-v1.zip';
  extra.textContent = style.id === 'angry-karen' ? 'Digital + analogue pack ↓' : 'Full Send pack ↓';
  upload.disabled = true; progress.hidden = true; progress.value = 0; save.removeAttribute('href');
  if (downloadUrl) { URL.revokeObjectURL(downloadUrl); downloadUrl = null; }
  status.textContent = 'Loading font…';
  try {
    const data = await loadStyle(style);
    if (selected !== style) return;
    activeFont = data;
    downloadUrl = URL.createObjectURL(new Blob([writeMcm(data.bytes)],{type:'application/octet-stream'}));
    save.href = downloadUrl; save.download = `SQ-${style.id}.mcm`;
    upload.disabled = !available;
    status.textContent = available ? 'Choose your FC’s USB port when prompted.' : 'For USB upload, open this page in desktop Chrome or Edge. You can download the font here.';
    render();
  } catch (error) { if (selected === style) status.textContent = error.message + ' Select the font to retry.'; }
}
function addChoice(style) {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'font-choice'; b.dataset.font = style.id;
  b.setAttribute('aria-label',style.name + ', ' + style.kind); b.setAttribute('aria-pressed','false');
  const specimen = document.createElement('canvas'); specimen.width = 126; specimen.height = 36; specimen.setAttribute('aria-hidden','true');
  const title = document.createElement('strong'); title.textContent = style.name;
  const kind = document.createElement('span'); kind.className = 'font-kind'; kind.textContent = style.kind;
  const mark = document.createElement('i'); mark.className = 'choice-mark'; mark.setAttribute('aria-hidden','true');
  b.append(specimen,title,kind,mark); list.append(b); b.onclick = () => select(style);
  loadStyle(style).then(({atlas}) => {
    const ctx = specimen.getContext('2d'); ctx.imageSmoothingEnabled = false;
    if (style.id === 'angry-karen') { portrait(ctx,atlas,0,0,.5); word(ctx,atlas,'95%',54,9); }
    else word(ctx,atlas,'AB09',0,0,2);
  }).catch(() => { /* The main panel reports a failed load and supports retry. */ });
}
const leaveWarning = event => { event.preventDefault(); event.returnValue = ''; };
upload.onclick = async () => {
  if (!activeFont || busy || !available) return;
  if (document.querySelector('#write:disabled')) { status.textContent = 'Finish the Karen setup operation first.'; return; }
  busy = true; const font = activeFont;
  const controls = [upload,...list.querySelectorAll('button'),...document.querySelectorAll('#write,#clear,#centre')];
  controls.forEach(b => b.disabled = true);
  status.textContent = 'Select your flight controller…'; progress.hidden = true; progress.value = 0;
  let connection;
  window.addEventListener('beforeunload',leaveWarning);
  try {
    const port = await navigator.serial.requestPort();
    status.textContent = 'Checking Betaflight, armed state and OSD hardware…';
    connection = await openConnection(port);
    status.textContent = await uploadFont(connection.request,font.bytes,(done,total) => {
      progress.hidden = false; progress.value = done;
      if (done === 1 || done % 16 === 0) status.textContent = `Writing ${selected.name} · ${done}/${total} glyphs`;
    });
  } catch (error) {
    status.textContent = error.name === 'NotFoundError' ? 'No port selected. Choose Upload font to try again.' : error.message;
  } finally {
    if (connection) { try { await connection.close(); } catch { /* A reboot closes USB on some boards. */ } }
    controls.forEach(b => b.disabled = false); busy = false;
    window.removeEventListener('beforeunload',leaveWarning);
  }
};
byId('specimen').onclick = () => previewMode('specimen');
byId('flight').onclick = () => previewMode('flight');
new ResizeObserver(render).observe(byId('display'));
byId('font-count').textContent = `${catalogue.length} styles`;
catalogue.forEach(addChoice);
select(catalogue.find(style => '#'+style.id === location.hash) || catalogue[0]);
for (const link of document.querySelectorAll('a[href="#install-system"],a[href="#centre-portrait"]')) {
  link.addEventListener('click', () => { document.querySelector(link.hash).open = true; });
}
if (['#install-system','#centre-portrait'].includes(location.hash)) document.querySelector(location.hash).open = true;
