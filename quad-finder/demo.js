'use strict';
const $ = id => document.getElementById(id);
const lcd = $('lcd'), ctx = lcd.getContext('2d');
const presets = [...document.querySelectorAll('[data-scene]')];
const notes = {
  weak: 'Weak signal. Mark this spot, then walk a short line with the radio held steady.',
  warmer: 'The signal is rising. Keep walking this line and compare it with your mark.',
  colder: 'The signal is falling. Retrace a few steps, then try another line.',
  steady: 'Little change. Mark this spot and try a different direction.',
  strong: 'Slow down and look around. Only press Found once you can see the quad.',
  lost: 'The beeps stop. Go back to the last good spot. Info holds any GPS reading captured during this search.'
};
let run, audio, timer, index=0, scene='warmer', muted=true, labels=[], controls=[], keySet='', lastMode='';
const path = [[0,-100],[14,-98],[43,-68],[55,-68],[80,-90],[90,-90],[111,-77],[119,0],[127,0],[128,-71],[154,-44],[166,-44]];
function font(height) {
  ctx.font = (height>=30?'800 ':height>=20?'700 ':'600 ')+Math.floor(height*.85)+'px Arial, sans-serif';
}
function measure(str,height) {
  font(height);
  return Math.ceil(ctx.measureText(str).width);
}
function paint(op,x,y,a,b,c) {
  ctx.fillStyle='#'+c.toString(16).padStart(6,'0');
  if(op==='clear') { labels=[]; controls=[]; }
  if(op!=='text') { ctx.fillRect(x,y,a,b); return; }
  labels.push(a);
  if(y>=Math.floor(lcd.height/2*.815)) controls.push(a);
  font(b);
  ctx.textBaseline='middle';
  ctx.fillText(a,x,y+b/2+1);
}
function beep(hz,ms) {
  if(!audio || audio.state!=='running') return;
  const osc=audio.createOscillator(), gain=audio.createGain(), start=audio.currentTime;
  osc.frequency.value=hz;
  gain.gain.setValueAtTime(0,start);
  gain.gain.linearRampToValueAtTime(.042,start+.005);
  gain.gain.exponentialRampToValueAtTime(.0001,start+ms/1000);
  osc.connect(gain); gain.connect(audio.destination);
  osc.start(); osc.stop(start+ms/1000+.01);
}
function sound() {
  const Audio=window.AudioContext || window.webkitAudioContext;
  if(!Audio) return;
  if(!audio) audio=new Audio();
  if(audio.state==='suspended') audio.resume().catch(()=>{});
}
function display(action,v,w,h) {
  if(!run) return;
  if(run(action,v,w,h,muted)===1) { preset('warmer'); return; }
  const summary=labels.join(' · ');
  lcd.setAttribute('aria-label',summary);
  if(controls.length===4) muted=controls.includes('SOUND');
  const key=controls.join('/');
  if(key!==keySet) {
    keySet=key;
    $('buttons').replaceChildren(...controls.map((label,i)=>{
      const button=document.createElement('button');
      button.setAttribute('aria-label',label);
      button.onclick=()=>{
        if(label==='SOUND') sound();
        if(label==='FOUND' || label==='INFO') pause();
        if(label==='NEW SEARCH' || label==='EXIT') { preset('weak'); return; }
        display('tap',i+1,lcd.width/2,controls.length);
        if(label==='SOUND' && !labels.includes('-- dBm')) beep(850,65);
      };
      return button;
    }));
  }
  const mode=labels[4];
  if(mode==='QUAD FOUND') { index=0; pause(); }
  if(mode!==lastMode || action!=='walk') {
    lastMode=mode;
    let current=presets.find(p=>p.dataset.scene===mode?.toLowerCase())?.dataset.scene;
    if(mode==='LINK LOST') current='lost';
    presets.forEach(p=>p.setAttribute('aria-pressed',p.dataset.scene===current));
    const note=notes[current] || (mode==='SAMPLING'?'Hold the radio steady while it rebuilds the trend.':
      mode==='Quad in sight?'?'A strong reading alone cannot confirm a recovery.':
      mode==='QUAD FOUND'?'Quad recovered. The timer has stopped. Try another search.':
      'This simulated quad has no GPS. The signal finder works without it.');
    $('cue').textContent=note;
  }
}
function pause(){
  clearInterval(timer); timer=undefined;
  $('playText').textContent=index?'Resume walk':'Play walk';
  $('play').setAttribute('aria-pressed','false');
}
function preset(name){
  index=0; pause(); scene=name;
  const [w,h]=$('size').value.split('x').map(Number);
  lcd.width=w*2; lcd.height=h*2;
  ctx.setTransform(2,0,0,2,0,0);
  $('glass').style.aspectRatio=w+'/'+h;
  $('unit').classList.toggle('portrait',h>w);
  display('preset',name,w,h);
}
function advance(){
  index++;
  const j=path.findIndex(pt=>pt[0]>=index);
  const [a,x]=path[j-1], [b,y]=path[j];
  const r=(y===0 && index>=119)?0:Math.round(x+(y===0?0:(y-x)*(index-a)/(b-a))+Math.sin(index*1.25)*2);
  display('walk',r);
  if(index===path.at(-1)[0]){ index=0; pause(); }
}
async function boot(){
  try {
    const [src,adapter]=await Promise.all(['SCRIPTS/TOOLS/SQFind.lua','demo.lua'].map(async path=>{
      const res=await fetch(path);
      if(!res.ok) throw new Error(path);
      return res.text();
    }));
    run=fengari.load(adapter,'@demo.lua')()(src,paint,measure,beep);
    preset(scene);
    $('loading').hidden=true;
    $('play').disabled=false;
    $('size').disabled=false;
    presets.forEach(p=>{p.disabled=false;p.onclick=()=>preset(p.dataset.scene);});
    $('size').onchange=()=>preset(scene);
    $('play').onclick=()=>{
      if(timer){ pause(); return; }
      if(!index || controls.length!==4) preset('weak');
      $('playText').textContent='Pause walk';
      $('play').setAttribute('aria-pressed','true');
      timer=setInterval(advance,200);
    };
    document.addEventListener('visibilitychange',()=>{if(document.hidden)pause();});
    $('glass').addEventListener('keydown',e=>{
      if(e.target!==$('glass')) return;
      const key={ArrowRight:1,ArrowLeft:2,Enter:3,Escape:5}[e.key];
      if(!key) return;
      e.preventDefault();
      if(key===3) { sound(); pause(); }
      const wasDone=lastMode==='QUAD FOUND';
      display('key',key);
      if(wasDone && key===3 && labels[4]==='NO LINK') preset('weak');
    });
  } catch(err) {
    console.error(err);
    $('loading').textContent='Preview unavailable. Use the download or read the field guide below.';
  }
}
boot();
