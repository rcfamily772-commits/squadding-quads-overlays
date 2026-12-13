import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {profileAt,stageRows,messages,writeKaren} from '../karen-v2.mjs';
import {readMcm} from '../catalogue.mjs';

const load = async file=>readMcm(await readFile(new URL('../downloads/'+file,import.meta.url),'ascii'));
test('75 inclusive, 90 inclusive, no latch on the way down',()=>{
  for (const [value,p] of [[0,1],[74.999,1],[75,2],[89.999,2],[90,3],[100,3],[90,3],[89,2],[75,2],[74,1],[0,1]]) {
    assert.equal(profileAt(value),p);
    assert.equal(stageRows(p).length,[0,0,1,3][p]);
  }
  for(let n=0;n<=1000;n++){
    const channel=(n-500)/5;
    const aux=(channel<50?-50:50)+(channel<80?-50:50);
    assert.equal(profileAt(n/10),2+aux/100);
  }
});
test('flight glyphs match Full Send, eyes and face have distinct intact slots',async()=>{
  const a=await load('SQ-Angry-Karen-v0.0.2.mcm'), b=await load('SQ-Full-Send-Analogue-v1.mcm');
  assert.deepEqual(a.slice(0,160*64),b.slice(0,160*64));
  assert.equal(new Set(messages.flat()).size,24);
  assert.deepEqual(messages.map(row=>row[0]),[173,160,184,208]);
  for (const code of messages.flat()){
    assert.ok(code>=160 && code<255);
    const pixels = new Set([...a.slice(code*64,code*64+54)].flatMap(b=>[0,2,4,6].map(n=>(b>>n)&3)));
    assert.ok(pixels.has(0),String(code));
    if (code!==165 && code!==213) assert.ok(pixels.has(2),String(code));
  }
  // Nothing may spill into the fourth boot row, which is never drawn in flight.
  for (let code=232; code<238; code++) {
    assert.ok(a.slice(code*64,code*64+54).every(v=>v===0x55));
  }
  // Both the hairline and the chin must fit inside the three displayed rows.
  for (let row=0;row<53;row++) {
    const slots = stageRows(3)[Math.floor(row/18)];
    const start = (row%18)*3;
    assert.ok(slots.some(id=>a.slice(id*64+start,id*64+start+3).some(v=>v!==0x55)),String(row));
  }
});

function fake({video=1, profiles=3, count=88, flags=0x31, api=47, armedAt=Infinity, badRead=false, fail=0, truncated=false}={}) {
  const calls=[], config=Array(10+2*count).fill(0);
  config[0]=flags;config[1]=video;config[7]=count;
  for(let n=0;n<4&&81+n<count;n++) config[11+(81+n)*2]=n*64+0x3f;
  if(!truncated)config.push(3,0,1,1,2,0,0,0,0,0,0,18,0,0,0,0,profiles,1,0,0,0,0,0,0,0);
  let statuses=0, reads=0;
  async function request(cmd,data=[]){
    calls.push([cmd,data]);
    if(cmd===fail)throw Error('Lost cable');
    switch(cmd){
      case 1:return [0,1,api];
      case 2:return [66,84,70,76];
      case 119:return [5,0];
      case 101:return [0,0,0,0,0,0,++statuses>=armedAt?2:0,0,0,0];
      case 84:{
        const copy=config.slice();
        if(++reads>1 && badRead) copy[172]^=1;
        return copy;
      }
      case 85:{
        const [id,lo,hi,screen]=data;
        assert.equal(screen,1);assert.ok(id>=81&&id<=84);
        config[10+id*2]=lo; config[11+id*2]=hi;
        return [];
      }
      case 0x3007:case 250:return [];
      default:throw Error('Unknown command '+cmd);
    }
  }
  return {calls,request};
}
test('PAL and NTSC place one strip and three rows, preserving type and excluding Profile 1',async()=>{
  for(const [video,format,y] of [[0,'pal',7],[0,'ntsc',6],[1,'auto',7],[2,'auto',6]]){
    const fc=fake({video});
    await writeKaren(fc.request,format);
    assert.deepEqual(fc.calls.filter(([cmd])=>cmd===0x3007).map(([,data])=>data),messages.map((row,i)=>[7+i,6,...row]));
    const writes=fc.calls.filter(([cmd])=>cmd===85).map(([,v])=>v);
    assert.equal(writes.length,4);
    writes.forEach(([id,lo,hi],i)=>{
      const pos=lo|(hi<<8);
      assert.equal(id,81+i);
      assert.equal(pos>>14,i);
      assert.equal((pos>>11)&7,i?4:2);
      assert.equal(pos&31,12);
      assert.equal(pos&1024,0);
      assert.equal((pos>>5)&31,[y,y-1,y,y+1][i]);
    });
    assert.deepEqual(fc.calls.slice(-3).map(([c])=>c),[84,101,250]);
    fc.calls.length=0;
    await writeKaren(fc.request,format);
    assert.equal(fc.calls.some(([cmd])=>cmd===85),false);
    assert.equal(fc.calls.at(-1)[0],250);
  }
});
test('no writes on incompatible or unconfirmed hardware, disarm failure or unknown video standard',async()=>{
  for(const cfg of [{armedAt:1},{armedAt:2},{api:46},{count:84},{profiles:1},{truncated:true},{flags:0x11},{flags:0x71},{video:3},{video:0},{video:1,format:'ntsc'},{video:2,format:'pal'}]){
    const fc=fake(cfg);
    await assert.rejects(writeKaren(fc.request,cfg.format||'auto'));
    assert.equal(fc.calls.some(([cmd])=>[85,0x3007,250].includes(cmd)),false);
  }
});
test('no save on write failure, changed arm state or incorrect readback',async()=>{
  for(const cfg of [{armedAt:3},{armedAt:4},{fail:0x3007},{fail:85},{badRead:true}]){
    const fc=fake(cfg);
    await assert.rejects(writeKaren(fc.request,'auto'));
    assert.equal(fc.calls.some(([cmd])=>cmd===250),false);
  }
});
