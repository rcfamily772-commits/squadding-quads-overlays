import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {catalogue, readMcm, writeMcm, buildFont} from '../catalogue.mjs';
import {uploadFont} from '../upload.mjs';
import {frame, Replies} from '../serial.mjs';

const sets = new Map();
for (const style of catalogue) {
  const raw = await readFile(new URL('../'+style.file,import.meta.url),'ascii');
  const original = readMcm(raw);
  assert.equal(createHash('sha256').update(original).digest('hex'),style.hash);
  sets.set(style.id,buildFont(style.id,original));
}
const stock = sets.get('full-send');
test('each edition round-trips and the two text faces preserve all other symbol slots', () => {
  assert.equal(new Set([...sets.values()].map(data => createHash('sha256').update(data).digest('hex'))).size,catalogue.length);
  for (const [id,data] of sets) {
    assert.deepEqual(readMcm(writeMcm(data)),data);
    if (id !== 'pit-board' && id !== 'dot-matrix') continue;
    for (let i=0;i<256;i++) {
      const old = stock.subarray(i*64,(i+1)*64), updated = data.subarray(i*64,(i+1)*64);
      assert.equal(Buffer.compare(old,updated)!==0, /^[A-Z0-9]$/.test(String.fromCharCode(i)));
      assert.deepEqual(old.subarray(54),updated.subarray(54));
    }
  }
  assert.throws(()=>readMcm(writeMcm(stock).slice(0,-11)));
});
function fake({fc='BTFL', flags=0x31, video=0, ids=[7,8,0], armed=false, fail=-1, reboot=true}={}) {
  const calls = [];
  async function request(cmd, data=[]) {
    calls.push([cmd,data]);
    switch (cmd) {
      case 2: return Array.from(fc,c=>c.charCodeAt(0));
      case 119: return ids;
      case 101: return [0,0,0,0,0,0,armed?4:0,0,0,0];
      case 84: return [flags,video];
      case 87: if(data[0]===fail)throw Error('USB disconnected.'); return [];
      case 99: return [];
      case 68: if(!reboot)throw Error('Reboot ACK lost');return [0];
      default: throw Error('Unexpected MSP command '+cmd);
    }
  }
  return {calls,request};
}
test('write real glyph payloads sequentially and reboot only after 256 ACKs',async()=>{
  for(const data of sets.values()) {
    const fc=fake();let lastDone=0;
    assert.match(await uploadFont(fc.request,data,done=>{assert.equal(done,lastDone+1);lastDone=done;}),/restarting/);
    assert.equal(lastDone,256);
    assert.deepEqual(fc.calls.slice(0,6).map(c=>c[0]),[2,119,101,84,99,101]);
    assert.deepEqual(fc.calls[4],[99,[1,0]]);assert.deepEqual(fc.calls.at(-1),[68,[0]]);
    const writes=fc.calls.filter(c=>c[0]===87);
    writes.forEach(([,payload],i)=>assert.deepEqual(payload,[i,...data.subarray(i*64,i*64+54)]));
  }
});
test('reject armed, digital, missing or unready hardware before any writes',async()=>{
  for(const options of [{fc:'INAV'},{armed:true},{ids:[7,8]},{flags:0},{flags:0x11},{flags:0x61},{flags:0x31,video:3}]) {
    const fc=fake(options);await assert.rejects(uploadFont(fc.request,stock));
    assert.equal(fc.calls.some(([cmd])=>[99,87,68].includes(cmd)),false);
  }
});
test('interruption stops at the first error and a lost reboot ACK has its own result',async()=>{
  const fc=fake({fail:12});await assert.rejects(uploadFont(fc.request,stock),/12\/256/);
  assert.equal(fc.calls.filter(([cmd])=>cmd===87).length,13);assert.deepEqual(fc.calls.at(-1),[99,[0,0]]);
  assert.match(await uploadFont(fake({reboot:false}).request,stock),/Power-cycle/);
});
test('serial decoder accepts split frames, ignores bad checksums and recognises an error reply',()=>{
  const replies=new Replies(), good=frame(87,[],62), corrupt=good.slice();corrupt[corrupt.length-1]^=1;
  assert.deepEqual(replies.push([...corrupt,...good.slice(0,4)]),[]);
  assert.deepEqual(replies.push([...good.slice(4),...frame(87,[],33)]).map(r=>[r.cmd,r.ok]),[[87,true],[87,false]]);
});
