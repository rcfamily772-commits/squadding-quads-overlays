import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {readMcm} from '../catalogue.mjs';
import {applyLetters} from '../retro.mjs';
import {withBoot} from '../boot.mjs';

const read = name => readFile(new URL('../'+name, import.meta.url));
const styles = JSON.parse(await read('retro/index.json'));
const bank = await read('retro/letters.bin');
const base = readMcm(String(await read('downloads/SQ-Full-Send-Analogue-v1.mcm')));
const edition = readMcm(String(await read('downloads/SQ-Angry-Karen.mcm')));

test('the catalogue has unique IDs and each local face overlays only its declared letters', () => {
  assert.equal(new Set(styles.map(s => s.id)).size, styles.length);
  for (const style of styles) {
    if (style.sheet) continue;
    const length = Math.ceil(style.width*style.height*style.codes.length/8);
    const bits = bank.subarray(style.offset, style.offset+length);
    assert.equal(createHash('sha256').update(bits).digest('base64'), style.digest, style.id);
    const font = applyLetters(base, style, bits);
    assert.notDeepEqual(font,base,style.name);
    for (let code=0; code<256; code++) {
      const start = code*64 + (style.codes.includes(String.fromCharCode(code)) ? 54 : 0);
      assert.deepEqual(font.subarray(start,(code+1)*64), base.subarray(start,(code+1)*64), style.name);
    }
  }
});
test('boot selection preserves flight glyphs, padding and all 28 throttle portrait tiles', async t => {
  const tiles = await read('karen-boot.bin');
  t.mock.method(globalThis, 'fetch', async () => new Response(tiles));
  for (const original of [base,edition]) {
    assert.deepEqual(await withBoot(original,'sq'),original);
    const boot = await withBoot(original,'karen');
    assert.deepEqual(boot.subarray(0,160*64),original.subarray(0,160*64));
    for (let i=0;i<96;i++) {
      const start=(160+i)*64;
      assert.deepEqual(boot.subarray(start+54,start+64),original.subarray(start+54,start+64));
      if(i%24<7) assert.deepEqual(boot.subarray(start,start+54),edition.subarray(start,start+54));
    }
    assert.notDeepEqual(boot,original);
  }
});
