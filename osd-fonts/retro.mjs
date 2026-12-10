// Glyph shapes and per-font credits come from RotorDeck's live catalogue.
// SQ supplies the flight symbols, boot artwork and the finished MAX7456 records.
import {recordSize} from './catalogue.mjs';

const archives = 'https://raw.githubusercontent.com/rotordeck/osd-fonts/1a4353c5713b44ccd8ab9eef319545e943bb8497/fonts/demoscene/';
export const collections = {
  pc: 'IBM PC ROM fonts', vault: 'Terminal & game fonts',
  cc0: 'OpenGameArt fonts', demoscene: 'Demoscene archive'
};
export async function getRetroStyles() {
  const response = await fetch(new URL('retro/index.json', import.meta.url));
  if (!response.ok) throw Error('Could not load the retro catalogue.');
  const fonts = await response.json();
  return fonts.map(font => ({
    ...font, kind: collections[font.collection], sample: 'SQUADDING QUADS',
    description: [font.width + ' × ' + font.height + ' px lettering', font.author || 'Unknown author', font.license].join(' · ')
  })).sort((a,b) => a.name.localeCompare(b.name, 'en-GB', {numeric:true}));
}
let bank;
async function loadBank() {
  const response = await fetch(new URL('retro/letters.bin', import.meta.url));
  if (!response.ok) throw Error('Could not load the lettering.');
  return new Uint8Array(await response.arrayBuffer());
}
async function readSheet(style) {
  const sheet = style.sheet;
  const response = await fetch(archives + encodeURIComponent(sheet.file), {signal: AbortSignal.timeout(20000)});
  if (!response.ok) throw Error('The RotorDeck archive sheet is unavailable.');
  const bitmap = await createImageBitmap(await response.blob(), {colorSpaceConversion:'none'});
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width; canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ff00ff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const packed = new Uint8Array(Math.ceil(style.codes.length * style.width * style.height / 8));
  let bit = 0;
  for (const char of style.codes) {
    const cell = char.charCodeAt(0) - sheet.first;
    const left = cell % sheet.cols * sheet.cellWidth + sheet.left;
    const top = Math.floor(cell / sheet.cols) * sheet.cellHeight + sheet.top;
    for (let y = 0; y < style.height; y++) {
      for (let x = 0; x < style.width; x++, bit++) {
        if (cell < 0) continue;
        const i = ((top+y) * canvas.width + left+x) * 4;
        const r = pixels[i], g = pixels[i+1], b = pixels[i+2];
        if (r*65536+g*256+b !== sheet.background && 299*r+587*g+114*b >= sheet.threshold*1000) {
          packed[bit >> 3] |= 128 >> (bit % 8);
        }
      }
    }
  }
  return packed;
}
export async function getLetters(style) {
  let packed;
  if (style.sheet) {
    packed = await readSheet(style);
  } else {
    bank ??= loadBank().catch(error => { bank = undefined; throw error; });
    const bytes = await bank;
    const size = Math.ceil(style.codes.length * style.width * style.height / 8);
    packed = bytes.subarray(style.offset, style.offset + size);
  }
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', packed));
  if (btoa(String.fromCharCode(...digest)) !== style.digest) throw Error('Lettering integrity check failed.');
  return packed;
}
export function applyLetters(original, style, packed) {
  const {codes, width, height} = style;
  if (width < 1 || height < 1 || width > 10 || height > 16 ||
      packed.length !== Math.ceil(codes.length*width*height/8)) throw Error('Invalid lettering dimensions.');
  const font = original.slice();
  const left = Math.floor((12-width)/2), top = Math.floor((18-height)/2);
  let bit = 0;
  for (const char of codes) {
    const code = char.charCodeAt(0);
    if (code < 32 || code > 95 || code === 36) throw Error('Lettering overlaps a reserved OSD symbol.');
    const ink = new Uint8Array(216);
    const cell = new Uint8Array(216).fill(1);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++, bit++) {
        if (!(packed[bit >> 3] & (128 >> (bit % 8)))) continue;
        const p = (y+top)*12 + left+x;
        ink[p] = 1;
        for (const delta of [-13,-12,-11,-1,0,1,11,12,13]) cell[p+delta] = 0;
      }
    }
    for (let i = 0; i < 216; i += 4) {
      let value = 0;
      for (let j = 0; j < 4; j++) value = value*4 + (ink[i+j] ? 2 : cell[i+j]);
      font[code*recordSize+i/4] = value;
    }
  }
  return font;
}
