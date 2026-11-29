import { convertClip } from './audio.js';
import { makeRoute, isModelRoute } from './routes.js';
import { locateDestination, writeVerified, zipCallout, download } from './storage.js';

const $ = (id) => document.getElementById(id);
const inputIds = ['kind','method','model','switchId','position','logic','logicState','flightMode','modeState','pot','step','custom'];
const catalogueKinds = ['system', 'track', 'script'];
const canCopy = window.isSecureContext && typeof window.showDirectoryPicker === 'function';
let packs = [['en-GB', 'en', 'English (UK)']];
let catalogue = [];
let catalogueState = 'Loading catalogue…';
let clip, playerUrl, route, replacement;
let fileTicket = 0;
let catalogueTicket = 0;
let busy = false;

function options(select, entries) {
  select.replaceChildren(...entries.map(([value, label]) => new Option(label, value)));
}
function range(count, prefix = '') {
  return Array.from({ length: count }, (_, i) => [i + 1, prefix + (i + 1)]);
}
options($('logic'), range(64, 'L'));
options($('pot'), range(9, 'Pot '));
options($('step'), range(6));
for (const id of ['SA','SB','SC','SD','SE','SF','SG','SH','SI','SJ','SK','SL','SW1','SW2','SW3','SW4','SW5','SW6','FL1','FL2','FL3','FL4']) {
  $('switchIds').append(new Option(id));
}

function showStatus(message, error = false) {
  $('status').textContent = message;
  $('status').classList.toggle('error', error);
}
function clearNotice() {
  replacement = null;
  $('collision').hidden = true;
  showStatus('');
}
function currentFields() {
  return Object.fromEntries(inputIds.map(id => [id, $(id).value]));
}
function selectedRow() {
  return $('prompts').value === '' ? null : catalogue[Number($('prompts').value)];
}
const promptAliases = { 'hello.wav': 'startup start power on welcome', 'bye.wav': 'shutdown power off goodbye', 'telemko.wav': 'telemetry lost disconnected', 'telemok.wav': 'telemetry recovered restored', 'baddata.wav': 'bad data eeprom' };
function filterCatalogue(reset = false) {
  const kind = $('kind').value;
  const previous = reset ? '' : $('prompts').value;
  const query = $('search').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const entries = [];
  catalogue.forEach((row, index) => {
    const [group, filename, label, translation] = row;
    if (kind === 'system' && group !== 'SYSTEM' || kind === 'track' && group !== 'TRACK' ||
        kind === 'script' && !['BETAFLIGHT','INAV','YAAPU'].includes(group)) return;
    const searchable = (row.join(' ') + ' ' + (promptAliases[filename] || '')).toLowerCase();
    if (!query.every(term => searchable.includes(term))) return;
    const tag = kind === 'script' ? group + ' / ' : '';
    entries.push([String(index), tag + (translation && translation !== label ? label + ' · ' + translation : label) + ' — ' + filename]);
  });
  entries.sort((a,b) => a[1].localeCompare(b[1], 'en', { numeric: true }));
  if (!entries.length) {
    options($('prompts'), [['', catalogueState || 'No matching prompts']]);
  } else {
    options($('prompts'), [['', 'Choose a prompt'], ...entries]);
    if (entries.some(([id]) => id === previous)) $('prompts').value = previous;
    else if (entries.length === 1) $('prompts').value = entries[0][0];
  }
  $('matches').textContent = catalogueState || entries.length + (entries.length === 1 ? ' matching prompt' : ' matching prompts');
}

function playbackHint(fields, row) {
  switch (fields.kind) {
    case 'arm': case 'disarm':
      if (fields.method === 'track') return 'On the radio, open Model → Special Functions, select your arm switch position, choose Play Track and select ' + (fields.kind === 'arm' ? 'armed' : 'disarm') + '. Set repeat to 1x and enable the row.';
      return 'Choose the physical position you use to ' + fields.kind + '. This announces the switch position. Actual arm status comes from the flight controller.';
    case 'switch': return 'Use the original switch ID and an available position. EdgeTX plays the clip when the switch moves there.';
    case 'load': return 'EdgeTX plays this after the model loads and its startup checks complete.';
    case 'logical': return 'Choose a logical switch already configured on the model. Use its true or false state as the trigger.';
    case 'mode': return 'Use the flight mode name configured in EdgeTX. Small monochrome radios allow up to six characters for the mode name.';
    case 'pot': return 'Choose a pot configured as a stepped control on this radio and the physical detent that should play the clip.';
    case 'system': return 'EdgeTX looks up this filename when the corresponding event or spoken value is enabled and supported by the radio.';
    case 'script': return row ? 'This file goes in the live sound folder used by the ' + row[0] + ' Lua script. The matching script must be installed.' : 'Choose an installed script’s prompt. The export uses the script’s playback folder.';
    default: return 'Assign the exported track under Model → Special Functions → Play Track. Select the trigger and track, choose 1x and enable the row.';
  }
}

function render() {
  const fields = currentFields();
  const isArm = ['arm','disarm'].includes(fields.kind);
  const modelBased = isModelRoute(fields.kind, fields.method);
  const visibility = {
    methodField: isArm, modelField: modelBased,
    switchFields: fields.kind === 'switch' || isArm && modelBased,
    logicFields: fields.kind === 'logical', modeFields: fields.kind === 'mode', potFields: fields.kind === 'pot',
    customField: fields.kind === 'custom', catalogueFields: catalogueKinds.includes(fields.kind)
  };
  for (const [id, visible] of Object.entries(visibility)) $(id).hidden = !visible;
  const pack = packs.find(([locale]) => locale === $('language').value);
  const row = selectedRow();
  let hint = playbackHint(fields, row);
  if (pack?.[1] === 'ar') hint += ' The Arabic pack requires EdgeTX 3.0 or later.';
  if (pack?.[1] === 'ka') hint += ' Check that your firmware offers Georgian as a voice language.';
  $('hint').textContent = hint;
  try {
    route = makeRoute(fields, pack?.[1] || '', row);
    $('destination').textContent = route.path;
  } catch (error) {
    route = null;
    $('destination').textContent = error.message;
  }
  const enabled = Boolean(clip && route && !busy);
  $('ready').textContent = busy ? 'Working…' : !clip ? 'Awaiting clip' : !route ? 'Choose trigger' : 'Ready to export';
  $('copy').disabled = !enabled || !canCopy;
  $('wav').disabled = $('zip').disabled = !enabled;
  $('browse').disabled = busy;
  document.querySelector('.form').inert = busy;
  $('collision').inert = busy;
}
async function loadCatalogue() {
  const ticket = ++catalogueTicket;
  catalogue = [];
  catalogueState = 'Loading catalogue…';
  filterCatalogue(true);
  render();
  try {
    const locale = $('language').value;
    const response = await fetch(new URL('catalogues/' + encodeURIComponent(locale) + '.json', import.meta.url));
    if (!response.ok) throw new Error('Catalogue unavailable');
    const { rows, firmware } = await response.json();
    if (ticket !== catalogueTicket) return;
    catalogue = [...rows, ...firmware];
    catalogueState = '';
  } catch {
    if (ticket !== catalogueTicket) return;
    catalogueState = 'Could not load this catalogue. Reload to try again.';
  }
  filterCatalogue(true);
  render();
}
$('language').onchange = () => { clearNotice(); loadCatalogue(); };
$('kind').onchange = () => {
  clearNotice();
  if (['arm','disarm','switch'].includes($('kind').value)) $('position').value = '';
  $('search').value = '';
  filterCatalogue(true);
  render();
};
$('search').oninput = () => { clearNotice(); filterCatalogue(); render(); };
for (const id of [...inputIds.filter(id => id !== 'kind'), 'prompts']) {
  $(id).addEventListener($(id).tagName === 'INPUT' ? 'input' : 'change', () => { clearNotice(); render(); });
}

function drawScope() {
  const canvas = $('wave');
  const rect = canvas.getBoundingClientRect();
  const ratio = Math.min(window.devicePixelRatio || 1, 3);
  canvas.width = Math.max(1, Math.round(rect.width * ratio));
  canvas.height = Math.max(1, Math.round(rect.height * ratio));
  const ctx = canvas.getContext('2d');
  ctx.scale(ratio,ratio);
  const middle = rect.height * .56;
  ctx.strokeStyle = '#87916f';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0,middle);
  ctx.lineTo(rect.width,middle);
  ctx.stroke();
  if (!clip) return;
  const width = rect.width / clip.peaks.length;
  ctx.fillStyle = '#ffcf73';
  clip.peaks.forEach((peak, i) => {
    const height = Math.max(1, peak * rect.height * .7);
    ctx.fillRect(i * width, middle - height / 2, Math.max(1,width * .73), height);
  });
}
new ResizeObserver(drawScope).observe($('wave'));

async function importFile(file) {
  if (!file || busy) return;
  clearNotice();
  const ticket = ++fileTicket;
  clip = null;
  $('player').pause();
  $('player').hidden = true;
  $('player').removeAttribute('src');
  if (playerUrl) URL.revokeObjectURL(playerUrl);
  $('clipName').textContent = file.name;
  $('clipDetails').textContent = 'Preparing your clip…';
  $('audioMessage').textContent = 'Converting audio on this device…';
  $('audioMessage').classList.remove('error');
  $('duration').textContent = '0.00 s';
  $('scopeLabel').textContent = 'INPUT MONITOR';
  drawScope();
  render();
  try {
    const result = await convertClip(file);
    if (ticket !== fileTicket) return;
    clip = result;
    playerUrl = URL.createObjectURL(clip.blob);
    $('player').src = playerUrl;
    $('player').hidden = false;
    $('clipDetails').textContent = clip.channels + (clip.channels === 1 ? ' input channel' : ' input channels') + ' · ' + Math.ceil(clip.blob.size/1024) + ' KB WAV';
    $('audioMessage').textContent = 'Listen to the converted WAV before exporting.';
    $('scopeLabel').textContent = 'CONVERTED WAVEFORM';
    $('duration').textContent = clip.duration.toFixed(2) + ' s';
    $('browse').textContent = 'Change clip';
  } catch {
    if (ticket !== fileTicket) return;
    $('clipDetails').textContent = 'Could not read this clip';
    $('audioMessage').textContent = 'Choose a WAV or MP3, or export the source clip as audio and try again.';
    $('audioMessage').classList.add('error');
  }
  drawScope();
  render();
}
$('browse').onclick = () => $('file').click();
$('file').onchange = () => { const file = $('file').files[0]; $('file').value = ''; importFile(file); };
for (const event of ['dragover','dragleave','drop']) {
  $('drop').addEventListener(event, e => {
    e.preventDefault();
    $('drop').classList.toggle('drag', event === 'dragover');
    if (event === 'drop') importFile(e.dataTransfer.files[0]);
  });
}

async function run(operation) {
  if (busy) return;
  busy = true;
  render();
  try { await operation(); }
  catch (error) {
    if (error.name === 'AbortError') showStatus('Copy cancelled.');
    else if (['NotAllowedError','SecurityError','NoModificationAllowedError'].includes(error.name))
      showStatus('Write access is unavailable. Choose a writable SD folder in a browser tab or download the SD ZIP.', true);
    else showStatus(error.message || 'Could not complete the export. Reconnect the card or use the SD ZIP.', true);
  } finally { busy = false; render(); }
}
$('wav').onclick = () => {
  if (!clip || !route) return;
  clearNotice();
  download(clip.blob,route.filename);
  showStatus('WAV download requested. Place it at ' + route.path + '.');
};
$('zip').onclick = () => run(async () => {
  clearNotice();
  const path = route.path, filename = route.filename;
  download(await zipCallout(path,clip.blob), 'SQ-' + filename.slice(0,-4) + '-SD.zip');
  showStatus('ZIP download requested. Extract it at the radio SD root, keeping the folders inside.');
});
async function save(target) {
  showStatus('Writing and verifying ' + target.path + '…');
  await writeVerified(target,clip.blob);
  clearNotice();
  showStatus('Copied and verified ' + target.path + '. Safely eject the radio and reload the model or restart EdgeTX.');
}
$('copy').onclick = () => run(async () => {
  clearNotice();
  const selected = await window.showDirectoryPicker({ mode: 'readwrite', id: 'sq-callout-radio' });
  const target = await locateDestination(selected, route);
  if (target.original) {
    replacement = target;
    $('collisionName').textContent = target.path + ' already exists.';
    $('collision').hidden = false;
    showStatus('Review the existing file before replacing it.');
    return;
  }
  await save(target);
});
$('backup').onclick = () => {
  if (replacement) download(replacement.original, replacement.filename);
};
$('replace').onclick = () => run(async () => {
  const target = replacement;
  clearNotice();
  if (target) await save(target);
});
$('cancel').onclick = () => { clearNotice(); showStatus('Replacement cancelled.'); };
$('usbHint').textContent = canCopy ? 'For direct copy, connect in USB Storage mode and select the SD card or its SOUNDS folder. An SD card reader also works.' : 'Direct folder access is unavailable in this browser. Download the SD ZIP and extract it to the radio’s SD card, or open this page in desktop Chrome or Edge for USB copy.';
render();
try {
  const response = await fetch(new URL('catalogues/packs.json', import.meta.url));
  if (!response.ok) throw new Error('Pack list unavailable');
  packs = await response.json();
  options($('language'), packs.map(([locale, folder, label]) => [locale, label + ' · ' + folder]));
} catch { showStatus('Only the English pack is available until the language list loads. Reload to try again.', true); }
await loadCatalogue();
