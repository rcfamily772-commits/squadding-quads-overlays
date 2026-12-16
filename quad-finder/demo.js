'use strict';
const $ = id => document.getElementById(id);
const lcd = $('lcd'), ctx = lcd.getContext('2d');
const presets = [...document.querySelectorAll('[data-scene]')];
const notes = {
  weak: 'Weak signal. Mark this spot, then walk a short line with the radio held steady.',
  warmer: 'A steady gain gives an up arrow. Keep walking the same line and compare the reading with your mark.',
  colder: 'A sustained drop gives a down arrow. Retrace your last few steps, then try another line.',
  steady: 'No clear direction yet. Mark this spot and try a different line.',
  strong: 'Slow down and look around. Only press Found once you can see the quad.',
  lost: 'The beeps stop. Go back to the last good spot. Info holds any GPS reading captured during this search.'
};
const gpsNotes = {
  WALK: 'Walk steadily to establish your direction of travel.',
  'FWD R': 'The pilot is walking north. The quad is ahead on the right.',
  RIGHT: 'The pilot is passing the quad. It’s now to the right.',
  'BACK R': 'The pilot has passed the quad. It’s now behind on the right.'
};
const url=new URL(location.href);
let run, audio, timer, index=0, scene=url.searchParams.get('gps')==='1'?'gps':'warmer';
let muted=true, labels=[], controls=[], keySet='', lastMode='';
const path = [[0,-100],[14,-98],[43,-68],[55,-68],[80,-90],[90,-90],[111,-77],[119,0],[127,0],[128,-71],[154,-44],[166,-44]];
// Five columns of seven pixels per character. The radio uses its own fonts.
const glyphs={
  A:'7e0909097e',B:'7f49494936',C:'3e41414122',D:'7f4141221c',E:'7f49494941',F:'7f09090901',
  G:'3e4141497a',H:'7f0808087f',I:'00417f4100',J:'2040413f01',K:'7f08142241',L:'7f40404040',
  M:'7f020c027f',N:'7f0408107f',O:'3e4141413e',P:'7f09090906',Q:'3e4151215e',R:'7f09192946',
  S:'4649494931',T:'01017f0101',U:'3f4040403f',V:'1f2040201f',W:'7f2018207f',X:'6314081463',
  Y:'0304780403',Z:'6151494543',
  a:'2054545478',b:'7f48444438',c:'3844444420',d:'384444487f',e:'3854545418',f:'087e090102',
  g:'0c5252523e',h:'7f08040478',i:'00447d4000',j:'2040443d00',k:'7f10284400',l:'00417f4000',
  m:'7c04180478',n:'7c08040478',o:'3844444438',p:'7e1212120c',q:'0c1212147e',r:'7c08040408',
  s:'4854545424',t:'043f444020',u:'3c4040207c',v:'1c2040201c',w:'3c4030403c',x:'4428102844',
  y:'0c5050503c',z:'4464544c44',
  0:'3e5149453e',1:'00427f4000',2:'4261514946',3:'2141454b31',4:'1814127f10',
  5:'2745454539',6:'3e49494932',7:'0109710503',8:'3649494936',9:'264949493e',
  ' ':'0000000000','-':'0808080808','+':'08083e0808',':':'0036360000','?':'0201510906',
  '!':'00005f0000',"'":'0005030000','.':'0060600000',',':'0040300000','/':'2010080402'
};
for (const k in glyphs) glyphs[k]=glyphs[k].match(/../g).map(v=>parseInt(v,16));
const paper='#b8caa5', dark='#152321';
function monoText(x,y,str,flags) {
  const size=flags%8, step=size===3?11:size===2?9:6, height=size===3?14:size===2?11:7;
  const full=step*str.length, inv=flags&32;
  if(flags&8) x-=Math.floor(full/2);
  if(flags&16) x-=full;
  if(inv){
    ctx.fillStyle=dark;
    ctx.fillRect(x-1,y-1,full+1,height+2);
  }
  ctx.fillStyle=inv?paper:dark;
  for(const ch of str) {
    const ink=glyphs[ch]||glyphs['?'];
    for(let col=0;col<step-1;col++){
      const mask=ink[Math.floor(col*5/(step-1))];
      for(let row=0;row<height;row++) if(mask & (1<<Math.floor(row*7/height))) ctx.fillRect(x+col,y+row,1,1);
    }
    x+=step;
  }
}
let mono=false, W=480, H=272, karen=false;
const cards=['colour','mono','kcolour','kmono'];
function chooseRadio(){
  const opt=$('size').selectedOptions[0];
  [W,H]=opt.dataset.screen.split('x').map(Number);
  mono=H===64;
  const dims=W+' × '+H;
  $('layout').textContent=dims;
  $('format').textContent=(mono?'Mono':'Colour')+' · '+dims;
  const card=(karen?'k':'')+(mono?'mono':'colour');
  $('edition').textContent=(karen?'Get Karen ':'Get ')+(mono?'mono ZIP':'colour ZIP');
  document.querySelector('.intro .download').href=document.querySelector('#'+card+' .zip').href;
  cards.forEach(id=>$(id).classList.toggle('chosen',id===card));
  $('unit').classList.toggle('mono',mono);
  $('keys').hidden=!mono;
  $('unit').classList.toggle('portrait',H>W);
  $('glass').style.aspectRatio=W+'/'+H;
  const preview=new URL(url);
  preview.searchParams.set('radio',opt.value);
  preview.hash='demo';
  preview.searchParams.set('gps','1');
  $('gpsPreview').href=preview.href;
  preview.searchParams.delete('gps');
  preview.searchParams.set('edition','karen');
  $('karenPreview').href=preview.href;
}

function font(height) {
  ctx.font = (height>=30?'800 ':height>=20?'700 ':'600 ')+Math.floor(height*.85)+'px Arial, sans-serif';
}
function measure(str,height) {
  font(height);
  return Math.ceil(ctx.measureText(str).width);
}
function paint(op,x,y,a,b,c,x3,y3) {
  ctx.fillStyle=mono?(c?dark:paper):'#'+c.toString(16).padStart(6,'0');
  if(op==='clear') { labels=[]; controls=[]; }
  if(op==='triangle'){
    if(!ctx.beginPath) return;
    ctx.beginPath();
    ctx.moveTo(x,y);
    ctx.lineTo(a,b);
    ctx.lineTo(x3,y3);
    ctx.fill();
    return;
  }
  if(op!=='text' && op!=='mono') { ctx.fillRect(x,y,a,b); return; }
  labels.push(a);
  if(y>=(mono?56:Math.floor(H*.815))) controls.push(a);
  if(mono){ monoText(x,y,a,b); return; }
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
        display('tap',i+1,W,controls.length);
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
      scene==='gps'?'Simulated GPS. '+(gpsNotes[mode] || 'The two positions in this demo are fictional.'):
      'This simulated quad has no GPS. The signal finder works without it.');
    $('cue').textContent=note;
  }
}
function pause(){
  clearInterval(timer); timer=undefined;
  $('playText').textContent=index && scene!=='gps'?'Resume walk':'Play walk';
  $('gpsText').textContent=index && scene==='gps'?'Resume GPS':'GPS walk';
  $('play').setAttribute('aria-pressed','false');
  $('gps').setAttribute('aria-pressed','false');
}
function preset(name){
  index=0; pause();
  if((scene==='gps')!==(name==='gps')) {
    if(name==='gps') { url.searchParams.set('gps','1'); url.hash='demo'; }
    else url.searchParams.delete('gps');
    history.replaceState(null,'',url);
  }
  scene=name;
  const w=W,h=H;
  const ratio=mono?1:2;
  lcd.width=w*ratio; lcd.height=h*ratio;
  ctx.setTransform(ratio,0,0,ratio,0,0);

  display('preset',name,w,h);
}
function advance(){
  index++;
  if(scene==='gps'){
    display('walk',0); // demo.lua moves the simulated pilot every second
    if(index===120){ index=0; pause(); }
    return;
  }
  const j=path.findIndex(pt=>pt[0]>=index);
  const [a,x]=path[j-1], [b,y]=path[j];
  const r=(y===0 && index>=119)?0:Math.round(x+(y===0?0:(y-x)*(index-a)/(b-a))+Math.sin(index*1.25)*2);
  display('walk',r);
  if(index===path.at(-1)[0]){ index=0; pause(); }
}
function play(gps){
  const same=(scene==='gps')===gps;
  if(timer && same){ pause(); return; }
  if(!same || !index || controls.length!==4) preset(gps?'gps':'weak');
  $(gps?'gpsText':'playText').textContent=gps?'Pause GPS':'Pause walk';
  $(gps?'gps':'play').setAttribute('aria-pressed','true');
  timer=setInterval(advance,200);
}
function press(key){
  const before=muted;
  if(key===3) sound();
  const wasDone=lastMode==='QUAD FOUND';
  display('key',key);
  if(controls.length!==4) pause();
  if(wasDone && key===3 && labels[4]==='NO LINK') preset('weak');
  if(key===3 && before && !muted && !labels.includes('-- dBm')) beep(850,65);
}
// Load each edition independently. A radio selection never changes the edition.
const players=new Map();
let request=0;
async function loadPlayer(isKaren) {
  const files=isKaren?['SQKaren','SQKMono']:['SQFind','SQMono'];
  const paths=files.map(name=>'SCRIPTS/TOOLS/'+name+'.lua').concat('demo.lua');
  const [colour,bw,adapter]=await Promise.all(paths.map(async path=>{
    const res=await fetch(path+'?v=150');
    if(!res.ok) throw new Error(path);
    return res.text();
  }));
  return fengari.load(adapter,'@demo.lua')()(colour,bw,paint,measure,beep);
}
async function chooseEdition(isKaren){
  const current=++request;
  karen=isKaren;
  document.body.classList.toggle('karen',karen);
  $('standard').setAttribute('aria-pressed',!karen);
  $('angry').setAttribute('aria-pressed',karen);
  chooseRadio();
  index=0; pause();
  run=null; keySet=''; lastMode='';
  $('buttons').replaceChildren();
  lcd.width=lcd.width;
  lcd.setAttribute('aria-label','Loading radio preview');
  $('loading').textContent='Loading the radio script…';
  $('loading').hidden=false;
  $('play').disabled=$('gps').disabled=true;
  presets.forEach(p=>{p.disabled=true;});
  try {
    if(!players.has(isKaren)) players.set(isKaren,loadPlayer(isKaren));
    const player=await players.get(isKaren);
    if(current!==request) return;
    run=player;
    preset(scene);
    $('loading').hidden=true;
    $('play').disabled=$('gps').disabled=false;
    presets.forEach(p=>{p.disabled=false;});
  } catch(err) {
    if(current!==request) return;
    players.delete(isKaren);
    run=null;
    console.error(err);
    $('loading').textContent='Preview unavailable. The downloads and guide are still available.';
    $('cue').textContent='Select an edition to retry the preview.';
  }
}
async function boot(){
  const option=url.searchParams.get('radio');
  if([...$('size').options].some(o=>o.value===option)) $('size').value=option;
  function updateAddress(){
    url.hash=scene==='gps'?'demo':'';
    history.replaceState(null,'',url);
  }
  $('size').onchange=()=>{
    chooseRadio();
    url.searchParams.set('radio',$('size').value);
    updateAddress();
    if(run) preset(scene);
  };
  function change(isKaren){
    if(karen===isKaren && run) return;
    if(isKaren) url.searchParams.set('edition','karen');
    else url.searchParams.delete('edition');
    updateAddress();
    return chooseEdition(isKaren);
  }
  $('standard').onclick=()=>change(false);
  $('angry').onclick=()=>change(true);
  presets.forEach(p=>p.onclick=()=>preset(p.dataset.scene));
  document.querySelectorAll('[data-key]').forEach(b=>b.onclick=()=>press(Number(b.dataset.key)));
  $('play').onclick=()=>play(false);
  $('gps').onclick=()=>play(true);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)pause();});
  $('glass').addEventListener('keydown',e=>{
    if(e.target!==$('glass')) return;
    const key={ArrowRight:1,ArrowLeft:2,Enter:3,Escape:5}[e.key];
    if(!key) return;
    e.preventDefault();
    press(key);
  });
  await chooseEdition(url.searchParams.get('edition')==='karen');
}
boot();
