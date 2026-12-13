// Built-in faces share the SQ telemetry symbols. Lower-case addresses contain flight icons.
const base = 'downloads/SQ-Full-Send-Analogue-v1.mcm';
const baseHash = '91944e95adeda55771c75e84e92ae34db46d84c4ff82affe70195fa1ef65f84f';
export const catalogue = [
  {id:'full-send', name:'Full Send', kind:'Freestyle', sample:'FULL SEND', description:'Forward-leaning letters and outlined numerals from the original SQ flight font.', file:base, hash:baseHash},
  {id:'pit-board', name:'Pit Board', kind:'Race', sample:'PIT BOARD', description:'Broad, square strokes give lap times and flight numbers the look of a pit board.', file:base, hash:baseHash},
  {id:'dot-matrix', name:'Dot Matrix', kind:'Retro', sample:'DOT MATRIX', description:'An open dot grid gives the capitals and digits the texture of an old timing display.', file:base, hash:baseHash},
  {id:'caa-bandit', name:'CAA Bandit', kind:'Civil service', sample:'FORM 01', description:'A monochrome flight form with fixed-width lettering. On each successful arm, the helpline caller appears on Form SQ/01 for one second.', file:'downloads/SQ-CAA-Bandit.mcm', hash:'4346092d08a574a47c5b4d3313cf6d3fd9cc5609d5b21e86fa1dbbdff25ce039'},
  {id:'angry-karen', name:'Angry Karen', kind:'v0.0.2 · Analogue', sample:'ANGRY KAREN', description:'At 75% throttle you get the stare. At 90% you get the full face. This font includes a fixed SQ boot screen. Complete the profile and radio setup below after uploading.', file:'downloads/SQ-Angry-Karen-v0.0.2.mcm', hash:'cf5295b7435e7941768f3b8b1666d3004f4594e578ebbeabf1473ff24600bfd6'},
];

// Seven rows of five bits, authored for the SQ grid faces.
const rows = {
  A:[14,17,17,31,17,17,17], B:[30,17,17,30,17,17,30], C:[15,16,16,16,16,16,15], D:[30,17,17,17,17,17,30],
  E:[31,16,16,30,16,16,31], F:[31,16,16,30,16,16,16], G:[15,16,16,19,17,17,15], H:[17,17,17,31,17,17,17],
  I:[31,4,4,4,4,4,31], J:[7,2,2,2,2,18,12], K:[17,18,20,24,20,18,17], L:[16,16,16,16,16,16,31],
  M:[17,27,21,21,17,17,17], N:[17,25,25,21,19,19,17], O:[14,17,17,17,17,17,14], P:[30,17,17,30,16,16,16],
  Q:[14,17,17,17,21,18,13], R:[30,17,17,30,20,18,17], S:[15,16,16,14,1,1,30], T:[31,4,4,4,4,4,4],
  U:[17,17,17,17,17,17,14], V:[17,17,17,17,17,10,4], W:[17,17,17,21,21,27,17], X:[17,17,10,4,10,17,17],
  Y:[17,17,10,4,4,4,4], Z:[31,1,2,4,8,16,31], 0:[14,17,19,21,25,17,14], 1:[4,12,4,4,4,4,14],
  2:[14,17,1,2,4,8,31], 3:[30,1,1,14,1,1,30], 4:[2,6,10,18,31,2,2], 5:[31,16,16,30,1,1,30],
  6:[14,16,16,30,17,17,14], 7:[31,1,2,4,4,8,8], 8:[14,17,17,14,17,17,14], 9:[14,17,17,15,1,1,14],
};
export const glyphCount = 256, recordSize = 64, visibleSize = 54;
export function readMcm(text) {
  const lines = text.trimEnd().split(/\r?\n/);
  if (lines.shift() !== 'MAX7456' || lines.length !== glyphCount * recordSize || !lines.every(line => /^[01]{8}$/.test(line))) {
    throw Error('Invalid font file. A complete 256-character MAX7456 font is required.');
  }
  return Uint8Array.from(lines, line => parseInt(line, 2));
}
export function writeMcm(bytes) {
  const lines = Array.from(bytes, value => value.toString(2).padStart(8, '0'));
  return 'MAX7456\r\n' + lines.join('\r\n') + '\r\n';
}
export function buildFont(id, original) {
  const bytes = original.slice();
  if (id === 'full-send' || id === 'angry-karen' || id === 'caa-bandit') return bytes;
  if (id !== 'pit-board' && id !== 'dot-matrix') throw Error('Unknown font style.');
  for (const [character, bitmap] of Object.entries(rows)) {
    const ink = new Uint8Array(12 * 18);
    bitmap.forEach((bits, row) => {
      for (let column = 0; column < 5; column++) {
        if (!(bits & (16 >> column))) continue;
        const start = (2 + row * 2) * 12 + 1 + column * 2;
        ink[start] = 1;
        if (id === 'pit-board') ink[start + 1] = ink[start + 12] = ink[start + 13] = 1;
      }
    });
    const offset = character.charCodeAt(0) * recordSize;
    for (let y = 0; y < 18; y++) {
      for (let x = 0; x < 12; x++) {
        const p = y * 12 + x;
        const adjacent = (x && ink[p-1]) || (x<11 && ink[p+1]) || ink[p-12] || ink[p+12];
        const colour = ink[p] ? 2 : adjacent ? 0 : 1;
        const shift = (3 - (p % 4)) * 2;
        const index = offset + (p >> 2);
        bytes[index] = (bytes[index] & ~(3 << shift)) | (colour << shift);
      }
    }
  }
  return bytes;
}
const sources = new Map();
export async function loadFont(style) {
  if (!sources.has(style.file)) {
    const loading = (async () => {
      const response = await fetch(new URL(style.file, import.meta.url));
      if (!response.ok) throw Error('The font download failed. Try again.');
      const bytes = readMcm(await response.text());
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
      if (Array.from(hash, v => v.toString(16).padStart(2,'0')).join('') !== style.hash) throw Error('Font integrity check failed. Reload the page.');
      return bytes;
    })();
    sources.set(style.file, loading);
    loading.catch(() => sources.delete(style.file));
  }
  return buildFont(style.id, await sources.get(style.file));
}
