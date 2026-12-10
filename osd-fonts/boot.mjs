import {recordSize, visibleSize} from './catalogue.mjs';

export const bootNames = {sq: 'Squadding Quads', karen: 'Angry Karen'};
let karen;
async function readKarenBoot() {
  const response = await fetch(new URL('karen-boot.bin', import.meta.url));
  if (!response.ok) throw Error('Could not load the Angry Karen boot screen.');
  const tiles = new Uint8Array(await response.arrayBuffer());
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', tiles));
  const hex = Array.from(digest, v => v.toString(16).padStart(2,'0')).join('');
  if (tiles.length !== 96*visibleSize || hex !== '98f373a74afdde7ca2227a4dd73cddd925c52abfa0c48fc840e375e67dc1279e') {
    throw Error('Boot screen integrity check failed.');
  }
  return tiles;
}
export async function withBoot(original, choice) {
  // The SQ fonts already contain the SQ wordmark. The Karen edition also
  // reserves the first seven tiles of each logo row for its in-flight portrait.
  if (choice === 'sq') return original;
  if (choice !== 'karen') throw Error('Unknown boot screen.');
  karen ??= readKarenBoot().catch(error => { karen = undefined; throw error; });
  const tiles = await karen;
  const font = original.slice();
  for (let i = 0; i < 96; i++) {
    font.set(tiles.subarray(i*visibleSize,(i+1)*visibleSize), (160+i)*recordSize);
  }
  return font;
}
