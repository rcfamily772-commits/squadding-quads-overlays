import {profileAt,stageRows,inspectKaren,writeKaren} from './karen-v2.mjs?v=2';
import {catalogue, loadFont, writeMcm, glyphCount, recordSize} from './catalogue.mjs?v=4';
import {getRetroStyles, getLetters, applyLetters, collections} from './retro.mjs';
import {withBoot, bootNames} from './boot.mjs';
import {openConnection} from './serial.mjs';
import {uploadFont} from './upload.mjs';

const byId = id => document.getElementById(id);
const list = byId('font-list'), canvas = byId('monitor-canvas'), status = byId('install-status');
const upload = byId('install-font'), save = byId('save-mcm'), progress = byId('progress');
const available = window.isSecureContext && !!navigator.serial;
let selected, activeFont, downloadUrl, mode = byId('display').dataset.mode, busy = false;
const originals = new Map();
const search = byId('retro-search'), picker = byId('retro-font'), bootChoice = byId('boot-choice');
let retroStyles = [], revision = 0, lastRetro;
const captions = {flight:'SQ field footage · simulated telemetry', specimen:'12 × 18 px per glyph', boot:'Betaflight startup logo · 288 × 72 px'};
const karenFont = catalogue.find(style=>style.id==='angry-karen');
const throttle = byId('throttle'), writeButton = byId('write');
let extraAtlas;
let armPreviewTimer;
const initial = new URLSearchParams(location.search);
if (Object.hasOwn(bootNames, initial.get('boot'))) bootChoice.value = initial.get('boot');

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
function showStage(ctx, atlas, profile, centreX, centreY, scale=1) {
  const rows = stageRows(profile);
  const x=centreX-36*scale, y=centreY-rows.length*9*scale;
  rows.forEach((row,r)=>row.forEach((code,c)=>glyph(ctx,atlas,code,x+c*12*scale,y+r*18*scale,scale)));
}
function showThrottle() {
  const level = Number(throttle.value), p = profileAt(level);
  const label = ['Normal OSD','Eyes only','Full face'][p-1];
  byId('throttle-value').textContent=level+'%';
  byId('stage-label').textContent='Profile '+p+' · '+label;
  byId('aux-value').textContent='AUX ≈ '+(500+500*p)+' µs';
  throttle.setAttribute('aria-valuetext',level+'%, '+label+', Profile '+p);
  for(const btn of document.querySelectorAll('[data-level]')) {
    btn.setAttribute('aria-pressed',profileAt(Number(btn.dataset.level))===p);
  }
  const overlay = byId('overlay'), ctx=overlay.getContext('2d');
  overlay.setAttribute('aria-label','Simulated NTSC view at '+level+'% throttle. '+label);
  ctx.clearRect(0,0,360,234);
  if (extraAtlas) showStage(ctx,extraAtlas,p,180,117);
  if (selected?.id==='angry-karen' && mode==='flight') render();
}
async function loadDemo() {
  byId('demo-error').hidden=true;
  try {
    extraAtlas=makeAtlas(await loadStyle(karenFont));
    showThrottle();
  } catch {
    byId('demo-error').hidden=false;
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
  const bandit = selected.id === 'caa-bandit';
  if (mode === 'flight' || mode === 'boot' || mode === 'arm') {
    if (field.naturalWidth) ctx.drawImage(field, 116,0,286,132,0,0,w,h);
  }
  if (mode === 'boot' || mode === 'arm') {
    // Betaflight draws the four logo rows above the ARMED row.
    const scale = mode === 'arm' ? Math.min(1, h / 145) : 1;
    const top = mode === 'arm' ? Math.max(0, Math.floor(h/2 - 90*scale)) : Math.floor((h-72)/2);
    const left = (w - 288*scale) / 2;
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 24; col++) {
        glyph(ctx,atlas,160+row*24+col,left+col*12*scale,top+row*18*scale,scale);
      }
    }
    if (mode === 'arm') word(ctx,atlas,'ARMED',(w-60*scale)/2,top+90*scale,scale);
  } else if (mode === 'flight') {
    word(ctx,atlas,'24.1V',12,8); word(ctx,atlas,'LQ 99',w-72,8);
    word(ctx,atlas,'02:46',12,h-26); word(ctx,atlas,'ACRO',w-60,h-26);
    if (karen) showStage(ctx,atlas,profileAt(Number(throttle.value)),180,Math.floor(h/2));
    else if (!bandit) { ctx.strokeStyle = '#ffffff'; ctx.strokeRect(176,Math.floor(h/2)-3,7,6); }
  } else {
    const scale = karen ? 1 : 2;
    const centre = Math.floor(h/2);
    if (karen) showStage(ctx,atlas,3,180,centre-9);
    else word(ctx,atlas,selected.sample,Math.floor((w-12*scale*selected.sample.length)/2),centre-29,scale);
    const sample = karen ? 'ANGRY KAREN' : '0123456789';
    word(ctx,atlas,sample,Math.floor((w-12*sample.length)/2),centre+(karen?31:18));
    ctx.strokeStyle = '#87987a';
    for (const [x,y,dx,dy] of [[8,8,1,1],[w-8,8,-1,1],[8,h-8,1,-1],[w-8,h-8,-1,-1]]) {
      ctx.beginPath();ctx.moveTo(x+dx*7,y);ctx.lineTo(x,y);ctx.lineTo(x,y+dy*7);ctx.stroke();
    }
  }
  canvas.setAttribute('aria-label', `${selected.name} ${mode === 'boot' ? (karen?'SQ':bootNames[bootChoice.value])+' boot screen' : mode} preview`);
}
function previewMode(next) {
  clearTimeout(armPreviewTimer);
  mode = next;
  byId('display').dataset.mode = mode;
  byId('specimen').setAttribute('aria-pressed',mode === 'specimen');
  byId('flight').setAttribute('aria-pressed',mode === 'flight');
  byId('boot').setAttribute('aria-pressed',mode === 'boot' || mode === 'arm');
  byId('monitor-caption').textContent = mode === 'arm' ? 'Successful arm · Form SQ/01 · 1 second' : captions[mode];
  render();
}
function loadStyle(style) {
  if (style.collection) {
    if (lastRetro?.id === style.id) return lastRetro.result;
    const result = Promise.all([loadFont(catalogue[0]), getLetters(style)])
      .then(([base, letters]) => applyLetters(base, style, letters));
    lastRetro = {id:style.id, result};
    result.catch(() => { if (lastRetro?.result === result) lastRetro = undefined; });
    return result;
  }
  if (!originals.has(style.id)) {
    const result = loadFont(style);
    originals.set(style.id,result);
    result.catch(() => originals.delete(style.id));
  }
  return originals.get(style.id);
}
async function select(style) {
  if (busy) return;
  const bandit = style.id === 'caa-bandit', karen = style.id === 'angry-karen';
  const ticket = ++revision, boot = bootChoice.value;
  if (mode === 'arm' || (bandit && mode === 'boot')) previewMode('flight');
  selected = style; activeFont = null;
  canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);
  list.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.font === style.id));
  picker.value = style.collection ? style.id : '';
  byId('retry-font').hidden = true;
  byId('font-credit').hidden = !style.collection;
  byId('source-page').href = 'https://rotordeck.com/osd-fonts/#' + style.id;
  byId('selected-name').textContent = style.name;
  byId('selected-kind').textContent = style.kind.toUpperCase() + ' / ANALOGUE';
  byId('description').textContent = style.description;
  byId('trigger-link').hidden = style.id !== 'angry-karen';
  byId('bandit-setup').hidden = !bandit;
  bootChoice.closest('label').hidden = bandit || karen;
  byId('pick-karen').textContent = karen ? 'Go to the font uploader ↑' : 'Select Angry Karen and go to uploader ↑';
  byId('install-font').lastChild.textContent=karen?' Upload Karen v0.0.2 to quad':' Upload font to quad';
  const bootButton = byId('boot');
  bootButton.textContent = bandit ? 'Simulate arm' : 'Boot screen';
  bootButton.disabled = bandit;
  const packs = {
    'caa-bandit':['SQ-CAA-Bandit-Pack-v0.0.1.zip','CAA Bandit pack ↓'],
    'angry-karen':['SQ-Angry-Karen-v0.0.2.zip','Karen v0.0.2 pack ↓'],
    'full-send':['SQ-Full-Send-Analogue-Pack-v1.zip','Full Send pack ↓']
  };
  const extra = byId('style-extra'), pack = packs[style.id];
  extra.hidden = !pack;
  if (pack) { extra.href = 'downloads/'+pack[0]; extra.textContent = pack[1]; }
  upload.disabled = true; progress.hidden = true; progress.value = 0; save.removeAttribute('href');
  if (downloadUrl) { URL.revokeObjectURL(downloadUrl); downloadUrl = null; }
  status.textContent = 'Loading font…';
  try {
    const original = await loadStyle(style);
    const bytes = bandit || karen ? original : await withBoot(original, boot);
    if (ticket !== revision) return;
    activeFont = {bytes, atlas:makeAtlas(bytes)};
    downloadUrl = URL.createObjectURL(new Blob([writeMcm(bytes)],{type:'application/octet-stream'}));
    save.href = downloadUrl;
    save.download = karen ? 'SQ-Angry-Karen-v0.0.2.mcm' : bandit ? 'SQ-CAA-Bandit.mcm' : `SQ-${style.id}${boot === 'sq' ? '' : '-karen-boot'}.mcm`;
    bootButton.disabled = false;
    upload.disabled = !available;
    status.textContent = available ? 'Choose your FC’s USB port when prompted.' : 'For USB upload, open this page in desktop Chrome or Edge. You can download the font here.';
    render();
  } catch (error) {
    if (ticket !== revision) return;
    status.textContent = style.sheet ? 'Could not load the verified archive lettering. Check your connection and retry.' : error.message;
    byId('retry-font').hidden = false;
  }
}
function addChoice(style) {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'font-choice'; b.dataset.font = style.id;
  b.setAttribute('aria-label',style.name + ', ' + style.kind); b.setAttribute('aria-pressed','false');
  const specimen = document.createElement('canvas'); specimen.width = 126; specimen.height = 36; specimen.setAttribute('aria-hidden','true');
  const title = document.createElement('strong'); title.textContent = style.name;
  const kind = document.createElement('span'); kind.className = 'font-kind'; kind.textContent = style.kind;
  const mark = document.createElement('i'); mark.className = 'choice-mark'; mark.setAttribute('aria-hidden','true');
  b.append(specimen,title,kind,mark); list.append(b); b.onclick = () => select(style);
  loadStyle(style).then(bytes => {
    const atlas = makeAtlas(bytes);
    const ctx = specimen.getContext('2d'); ctx.imageSmoothingEnabled = false;
    if (style.id === 'angry-karen') { showStage(ctx,atlas,2,36,18); }
    else if (style.id === 'caa-bandit') word(ctx,atlas,'SQ/01',0,0,2);
    else word(ctx,atlas,'AB09',0,0,2);
  }).catch(() => { /* The main panel reports a failed load and supports retry. */ });
}
const leaveWarning = event => { event.preventDefault(); event.returnValue = ''; };
upload.onclick = async () => {
  if (!activeFont || busy || !available) return;
  if (document.querySelector('#write:disabled')) { status.textContent = 'Finish the Karen setup operation first.'; return; }
  busy = true; const font = activeFont;
  const controls = [upload,search,picker,bootChoice,byId('pick-karen'),byId('camera-standard'),...list.querySelectorAll('button'),...document.querySelectorAll('#write,#clear,#centre')].filter(b => !b.disabled);
  controls.forEach(b => b.disabled = true);
  status.textContent = 'Select your flight controller…'; progress.hidden = true; progress.value = 0;
  let connection;
  window.addEventListener('beforeunload',leaveWarning);
  try {
    const port = await navigator.serial.requestPort();
    status.textContent = 'Checking Betaflight, armed state and OSD hardware…';
    connection = await openConnection(port);
    if (selected === karenFont) await inspectKaren(connection.request);
    status.textContent = await uploadFont(connection.request,font.bytes,(done,total) => {
      progress.hidden = false; progress.value = done;
      if (done === 1 || done % 16 === 0) status.textContent = `Writing ${selected.name} · ${done}/${total} glyphs`;
    });
    if (selected === karenFont) status.textContent += ' Continue with step 2 below.';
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
byId('boot').onclick = () => {
  if (selected.id !== 'caa-bandit') { previewMode('boot'); return; }
  previewMode('arm');
  armPreviewTimer = setTimeout(() => previewMode('flight'), 1000);
};
bootChoice.onchange = () => { select(selected); previewMode('boot'); };
byId('retry-font').onclick = () => select(selected);

function filterRetro() {
  const query = search.value.trim().toLocaleLowerCase().replaceAll('×','x');
  const matches = retroStyles.filter(style => (style.name+' '+style.id+' '+style.kind+' '+(style.author || '')).toLocaleLowerCase().includes(query));
  picker.replaceChildren(new Option(matches.length ? 'Choose a retro font…' : 'No matching fonts', ''));
  for (const [collection, label] of Object.entries(collections)) {
    const styles = matches.filter(style => style.collection === collection);
    if (!styles.length) continue;
    const group = document.createElement('optgroup'); group.label = label;
    for (const style of styles) group.append(new Option(style.name, style.id));
    picker.append(group);
  }
  picker.value = matches.some(style => style === selected) ? selected.id : '';
  picker.disabled = busy || !matches.length;
  byId('retro-count').textContent = `(${matches.length})`;
  return matches;
}
picker.onchange = () => {
  const style = retroStyles.find(font => font.id === picker.value);
  if (style) select(style);
};
search.oninput = filterRetro;
search.onkeydown = event => {
  if (event.key === 'Enter') {
    const [first] = filterRetro();
    if (first) select(first);
  }
};
async function populateRetro() {
  const before = revision;
  byId('catalogue-error').hidden = true;
  try {
    retroStyles = await getRetroStyles();
    byId('font-count').textContent = `${catalogue.length+retroStyles.length} styles`;
    filterRetro();
    const linked = retroStyles.find(style => '#'+style.id === location.hash);
    if (linked && before === revision) select(linked);
  } catch {
    byId('catalogue-error').hidden = false;
    picker.replaceChildren(new Option('Catalogue unavailable', ''));
  }
}
new ResizeObserver(render).observe(byId('display'));
byId('font-count').textContent = `${catalogue.length} SQ originals`;
catalogue.forEach(addChoice);
const startKaren = initial.get('font')==='angry-karen' || ['#preview','#setup','#centre-portrait','#install-system'].includes(location.hash);
select(startKaren ? karenFont : catalogue.find(style => '#'+style.id === location.hash) || catalogue[0]);
if (initial.get('view') === 'boot' && selected.id !== 'caa-bandit') previewMode('boot');
byId('retry-catalogue').onclick = populateRetro;
populateRetro();
for (const btn of document.querySelectorAll('[data-level]')) btn.onclick=()=>{
  throttle.value=btn.dataset.level;
  showThrottle();
};
throttle.oninput=showThrottle;
showThrottle();
byId('retry-demo').onclick=loadDemo;
loadDemo();
byId('pick-karen').onclick = () => {
  if (busy) return;
  select(karenFont);
  previewMode('flight');
  byId('uploader').scrollIntoView({block:'center'});
};
writeButton.onclick = async () => {
  const output=byId('usb-status');
  if (busy) return;
  if (!available) { output.textContent='Use desktop Chrome or Edge over HTTPS to write the profiles.'; return; }
  const format=byId('camera-standard').value;
  const controls=[writeButton,byId('camera-standard'),upload,search,picker,bootChoice,byId('pick-karen'),...list.querySelectorAll('button')].filter(b=>!b.disabled);
  busy=true;
  controls.forEach(b=>b.disabled=true);
  let connection;
  window.addEventListener('beforeunload',leaveWarning);
  try {
    const port=await navigator.serial.requestPort();
    output.textContent='Checking the flight controller and OSD…';
    connection=await openConnection(port);
    output.textContent=await writeKaren(connection.request,format,t=>output.textContent=t);
  } catch(e) {
    output.textContent=e.name==='NotFoundError'?'No device selected.':e.message+' If writing started, power-cycle before saving anything else, then retry.';
  } finally {
    if (connection) { try { await connection.close(); } catch {} }
    controls.forEach(b=>b.disabled=false);
    upload.disabled=!available || !activeFont;
    picker.disabled=!retroStyles.length || !picker.querySelector('optgroup');
    busy=false;
    window.removeEventListener('beforeunload',leaveWarning);
  }
};
if (!available) {
  writeButton.disabled=true;
  byId('usb-status').textContent='Open this page in desktop Chrome or Edge over HTTPS for USB setup.';
}
