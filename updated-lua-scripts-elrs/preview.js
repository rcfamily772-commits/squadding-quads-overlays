'use strict';
// Match the value slots in the included SQ menus. These examples are display-only.
const themes = {
  '1': {file:'ELBlack.lua', alt:'Black Label menu with a gold packet rate dial'},
  '2': {file:'ELKaren.lua', alt:'Angry Karen menu in red and yellow comic book artwork'},
  '3': {file:'ELWild.lua', alt:'Full on Wild menu with a neon grid and the Squadding Quads logo'},
  '4': {file:'ELWest.lua', alt:'Wild West menu with a cowboy at sunset', name:'Wild West', wav:'west', quote:'Go ahead. Bind the drone. Make my day.'},
  '5': {file:'ELVice.lua', alt:'Grand Theft FPV menu with a racing quad flying above a turquoise getaway car at sunset', name:'Grand Theft FPV', wav:'vice', quote:'Bind the drone. We’ve got company.'}
};
const art = document.getElementById('art');
const overlay = document.getElementById('values');
const size = document.getElementById('display');
const buttons = [...document.querySelectorAll('.switch button')];
const filename = document.getElementById('current');
const caption = document.getElementById('caption');
const stage = document.querySelector('.stage');
const voice = document.getElementById('voice');
const cue = voice.querySelector('audio');
const voiceTitle = document.getElementById('voice-title');
const voiceQuote = document.getElementById('voice-quote');
const voiceLink = document.getElementById('voice-file');
let selected = '5';
const white = '#fffaf2', gold = '#ffcd79', pink = '#ff4dbd', cyan = '#29f7ff', lime = '#dfff21';
const samples = ['250Hz','25mW','1:64','Off','Off','EdgeTX','ELRS'];
const landscape = {
  '1': [[118,160,32,gold],[421,77,23],[421,133,23],[421,189,23,gold],[421,245,23,gold],[238,22,15,gold],[378,22,15]],
  '2': [[211,73,22,'#ffe20f'],[211,119,22],[211,165,22],[211,211,22],[211,257,22],[245,22,15],[379,23,15,'#100e14']],
  '3': [[77,125,31,pink],[403,125,31,cyan],[80,248,26,cyan],[240,248,26,lime],[400,248,26,pink],[237,21,15,pink],[382,21,15,cyan]],
  '4': [[208,72,22,'#ffc144'],[208,118,22],[208,164,22],[208,210,22],[208,256,22],[236,22,15],[389,22,15,'#ffc144']],
  '5': [[208,72,22,'#49ffe3'],[208,118,22],[208,164,22],[208,210,22],[208,256,22],[236,22,15],[389,22,15,'#49ffe3']]
};
const portrait = {
  '1': [[160,151,29,gold],[233,274,21],[233,320,21],[233,366,21,gold],[233,412,21,gold],[144,22,14],[248,22,14,gold]],
  '2': [[237,228,22,'#ffe20f'],[237,273,22],[237,318,22],[237,363,22],[237,408,22],[144,22,14],[248,22,14,'#ffe20f']],
  '3': [[82,241,29,pink],[238,241,29,cyan],[227,306,23,cyan],[227,356,23,lime],[227,406,23,pink],[144,22,14],[248,22,14,cyan]],
  '4': [[243,229,22,'#ffc144'],[243,274,22],[243,319,22],[243,364,22],[243,409,22],[144,22,14],[248,22,14,'#ffc144']],
  '5': [[243,229,22,'#49ffe3'],[243,274,22],[243,319,22],[243,364,22],[243,409,22],[144,22,14],[248,22,14,'#49ffe3']]
};
function render() {
  const tall = size.value === '320x480';
  stage.classList.toggle('portrait',tall);
  const [w,h] = size.value.split('x');
  art.width = Number(w);
  art.height = Number(h);
  art.alt = themes[selected].alt;
  art.src = 'TOOLS/SQART/' + selected + '-' + size.value + '.png';
  overlay.setAttribute('viewBox',tall ? '0 0 320 480' : '0 0 480 320');
  overlay.replaceChildren();
  (tall ? portrait : landscape)[selected].forEach(([x,y,px,colour],i) => {
    const text = document.createElementNS(overlay.namespaceURI,'text');
    text.setAttribute('x', x);
    text.setAttribute('y', y);
    text.setAttribute('fill', colour || white);
    text.setAttribute('font-size', px);
    text.setAttribute('font-weight','bold');
    text.setAttribute('text-anchor','middle');
    text.setAttribute('dominant-baseline','central');
    text.textContent = samples[i];
    overlay.append(text);
  });
  filename.textContent = themes[selected].file;
  const active = themes[selected];
  voice.hidden = !active.wav;
  const track = active.wav && 'TOOLS/SQART/' + active.wav + '.wav';
  if (!track || cue.getAttribute('src') !== track) {
    cue.pause();
    if (cue.currentTime) cue.currentTime = 0;
    if (track) {
      voiceTitle.textContent = active.name + ' · Bind prompt';
      voiceQuote.textContent = active.quote;
      voiceLink.href = track;
      cue.setAttribute('aria-label','Preview the ' + active.name + ' Bind line');
      cue.setAttribute('src',track);
    }
  }
  buttons.forEach(b => b.setAttribute('aria-pressed',String(b.dataset.theme === selected)));
}
art.addEventListener('error', () => {
  caption.textContent = 'Preview unavailable';
  overlay.style.display = 'none';
});
art.addEventListener('load', () => {
  caption.textContent = 'Sample values only';
  overlay.style.display = '';
});
buttons.forEach(button => {
  button.disabled = false;
  button.addEventListener('click', () => { selected = button.dataset.theme; render(); });
});
size.disabled = false;
size.addEventListener('change',render);
render();
