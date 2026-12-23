'use strict';
const $ = id=>document.getElementById(id);
const src=$('source'), lcd=$('lcd'), paint=makeScreen(lcd),log=$('log');
const keys=[...document.querySelectorAll('[data-key]')], looks=[...document.querySelectorAll('[data-look]')];
const sensors=[
  ['RSSI',-115,-20,1,-63,'dBm'],['RQly',0,100,1,97,'%'],['1RSS',-115,-20,1,-64,'dBm'],
  ['tx-voltage',5,9,0.1,8.2,'V'],['RxBt',0,26,0.1,16.2,'V'],
  ['thr',-1024,1024,1,-1024,''],['ail',-1024,1024,1,0,''],['ele',-1024,1024,1,0,''],['rud',-1024,1024,1,0,'']
];
const values={}, reset=[];
let pack={scripts:[],images:[]},images=new Map(),filename='NewTool.lua',original='',selected=0,design=false;
let generation=0,adapter='',worker=null,timer,deadline,elapsed=0,startTime=0,active=false,busy=false,queue=[],theme=0,frameKind='',paused=false,currentEvent='',lastWall=0;

function message(label,content,cls='',line=0){
  const follow=log.scrollHeight-log.scrollTop-log.clientHeight<45;
  const row=document.createElement('div');
  row.dataset.label=label;row.className=cls;
  if(line){
    const b=document.createElement('button');b.textContent='Line '+line;
    b.onclick=()=>jump(line);row.append(b);
  }
  row.append(document.createTextNode(String(content).slice(0,2048)));
  log.append(row);
  while(log.children.length>120)log.firstElementChild.remove();
  if(follow||cls==='error')log.scrollTop=log.scrollHeight;
}
function note(msg){
  $('notice').textContent=msg;
  $('notice').hidden=!msg;
}
function state(name,text){
  $('state').dataset.state=name;$('state').textContent=text;
  $('stop').disabled=$('pause').disabled=$('step').disabled=!worker;
  $('pause').title=paused?'Resume':'Pause';
  $('pause').setAttribute('aria-label',$('pause').title);
  $('pause').querySelector('use').setAttribute('href',paused?'#i-run':'#i-pause');
  for(const b of keys)b.disabled=!worker;
  $('themes').hidden=!(worker&&theme&&design&&$('size').value==='480x320');
}
function stop(label='Stopped'){
  if(worker)worker.terminate();
  worker=null;active=busy=paused=false;clearTimeout(timer);clearTimeout(deadline);
  queue=[];state('idle',label);
}
function fail(err){
  const detail=String(err.message||err);
  stop();state('error','Error');
  const line=detail.match(/\.lua:(\d+):/i);
  message('error',detail,'error',line?+line[1]:0);
  note(detail.slice(0,145));
}
function resizeZoom(){
  const room=innerHeight-(innerHeight<=540&&innerWidth>innerHeight?112:270);
  $('bezel').style.setProperty('--zoom-width',Math.max(130,room*lcd.width/lcd.height)+'px');
}
function screenSize(){
  const [w,h]=$('size').value.split('x').map(Number);
  lcd.width=w;lcd.height=h;lcd.classList.toggle('mono',h===64);
  $('bezel').classList.toggle('tall',h>w);
  $('pixels').textContent=w+' × '+h;
  $('radioname').textContent=$('size').selectedOptions[0].textContent.split(' · ')[0];
  paint([['clear',0]],images);resizeZoom();
}
function setClock(){
  const s=Math.floor(elapsed/100);
  $('time').textContent=String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0');
}
function schedule(){
  clearTimeout(timer);
  if(!worker||busy)return;
  if(queue.length)send(queue.shift());
  else if(!paused&&!document.hidden)timer=setTimeout(()=>send({}),80);
}
function send(item,init){
  if(!worker||busy)return;
  clearTimeout(timer);busy=true;
  const now=performance.now();
  if(!init)elapsed+=paused?8:Math.min(50,Math.max(0,Math.round((now-lastWall)/10)));
  lastWall=now;
  currentEvent=item.event||'NONE';
  deadline=setTimeout(()=>fail('No response from Lua. Check the script for a loop, then press Run.'),init?8000:1800);
  worker.postMessage({...init,event:currentEvent,touch:item.touch||null,values,time:elapsed});
}
function act(event,touch){
  if(!worker||queue.length>=16)return;
  queue.push({event,touch});schedule();
}
function reply({data}){
  clearTimeout(deadline);busy=false;
  if(data.error){fail(data.error);return}
  try{
    paint(data.commands,images);
    if(!active){
      active=true;frameKind=data.kind;$('kind').textContent=frameKind;
      state('running','Running');
      message('run',filename+' · '+frameKind+' · '+$('pixels').textContent,'ok');
      if(design&&$('size').value!=='480x320')note('Choose the 480 × 320 colour display for this demo.');
      else note(design?'Preview only. No binding or transmitter power changes.':'');
    }
    if(design){
      const cmd=data.commands.find(row=>row[0]==='drawBitmap');
      const t=cmd&&String(cmd[3]).match(/\/([123])\.png$/i);
      if(t&&theme!==+t[1]){
        theme=+t[1];
        for(const b of looks)b.setAttribute('aria-pressed',String(+b.dataset.look===theme));
        $('themes').hidden=false;
      }
    }
    if(currentEvent!=='NONE'&&currentEvent!=='EVT_TOUCH_FIRST'&&currentEvent!=='EVT_TOUCH_SLIDE'){
      message('key',currentEvent.replace(/^EVT_(VIRTUAL_)?/,''));
    }
    for(const text of data.logs||[])message('lua',text,'output');
    setClock();
    if(data.done){stop('Finished');message('done',frameKind+' finished. Press Run to restart.','ok');note(data.commands.length||frameKind==='Tool'?'Finished. Press Run to restart.':'See the console for output.');return}
    schedule();
  }catch(e){fail(e)}
}
async function run(){
  const gen=++generation;
  stop();theme=0;frameKind='';elapsed=0;setClock();screenSize();$('kind').textContent='';
  const source=src.value;
  if(!source.trim()){fail('Paste some Lua or open a script first.');return}
  if(new Blob([source]).size>524288){fail('Keep the Lua source under 512 KiB.');return}
  state('loading','Starting');note('Starting Lua…');
  try{
    if(!adapter){
      const response=await fetch('adapter.lua');
      if(!response.ok)throw Error('Could not load the EdgeTX adapter. Reload the page to try again.');
      adapter=await response.text();
    }
    if(gen!==generation)return;
    worker=new Worker('worker.js');
    worker.onmessage=event=>{if(gen===generation&&worker)reply(event)};
    worker.onerror=event=>{if(gen===generation)fail(event.message||'Lua engine unavailable. Reload the page and try again.')};
    send({}, {source,adapter,filename,width:lcd.width,height:lcd.height,
      images:pack.images.map(({width,height,path})=>({width,height,path}))});
  }catch(err){if(gen===generation)fail(err)}
}
function pause(flag){
  if(!worker||!active)return;
  paused=flag;lastWall=performance.now();
  state(flag?'paused':'running',flag?'Paused':'Running');
  schedule();
}
function setTab(inputs){
  $('editor').hidden=inputs;$('inputs').hidden=!inputs;
  $('editTab').setAttribute('aria-pressed',String(!inputs));
  $('inputTab').setAttribute('aria-pressed',String(inputs));
  if(!inputs)alignText();
}
function jump(line){
  setTab(false);
  const rows=src.value.split('\n'),pos=rows.slice(0,line-1).join('\n').length+(line>1?1:0);
  src.focus();src.setSelectionRange(pos,pos+(rows[line-1]||'').length);
  src.scrollTop=Math.max(0,(line-3)*22);alignText();
}
function position(){
  const s=src.value.slice(0,src.selectionStart);
  $('line').textContent='Ln '+s.split('\n').length+', Col '+(s.length-s.lastIndexOf('\n'));
}
function alignText(){
  const h=$('highlight');
  h.style.width=src.clientWidth+'px';h.style.height=src.clientHeight+'px';
  $('gutter').style.height=src.clientHeight+'px';
  h.scrollLeft=src.scrollLeft;
  h.scrollTop=$('gutter').scrollTop=src.scrollTop;
}
const tokens=/--[^\n]*|"(?:\\[^\n]|[^"\\\n])*"|'(?:\\[^\n]|[^'\\\n])*'|\b(?:and|break|do|else|elseif|end|false|for|function|goto|if|in|local|nil|not|or|repeat|return|then|true|until|while)\b|\b(?:0x[\da-fA-F]+|\d+(?:\.\d+)?)\b|\b(?:[A-Z][A-Z0-9_]+|[a-zA-Z_]\w*(?=[.(]))\b/g;
function highlight(){
  const s=src.value;
  const esc=t=>t.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  let output='',last=0;
  if(s.length<80000)for(const m of s.matchAll(tokens)){
    const t=m[0],cls=t.startsWith('--')?'com':/^["']/.test(t)?'str':/^\d/.test(t)?'num':/^[A-Z]/.test(t)||/[.(]/.test(s.charAt(m.index+t.length))?'api':'kw';
    output+=esc(s.slice(last,m.index))+'<span class="'+cls+'">'+esc(t)+'</span>';last=m.index+t.length;
  }
  $('highlight').innerHTML=output+esc(s.slice(last))+'\n';
  $('gutter').textContent=Array.from({length:Math.min(50000,s.split('\n').length)},(_,i)=>i+1).join('\n')+'\n';
  $('change').hidden=s===original;
  position();alignText();
}
function dirty(){return src.value!==original}
function canReplace(){return !dirty()||confirm('Discard the unsaved editor changes? Choose Cancel to save your Lua first.')}
function showScript(index){
  selected=index;
  const script=pack.scripts[index];filename=script.name;
  $('filename').textContent=filename;$('entry').value=String(index);
  src.value=script.source;src.scrollTop=src.scrollLeft=0;
  src.setSelectionRange(0,0);original=src.value;setTab(false);highlight();
}
async function load(kind,file){
  if(!canReplace())return;
  const gen=++generation;
  stop();state('loading','Opening');note('Opening script…');
  const before=src.value;
  try{
    let next;
    if(kind==='elrs'){
      const response=await fetch('SQ-ELRS-Preview.zip?display=2');
      if(!response.ok)throw Error('The ELRS pack did not load. Choose another example or open a local file.');
      next=await readPack(new File([await response.blob()],'SQ-ELRS-Preview.zip'));
    }else if(kind==='user')next=await readPack(file);
    else{
      const [name,source]=examples[kind];
      next={scripts:[{name,path:name,source}],images:[]};
    }
    if(gen!==generation||src.value!==before){
      for(const i of next.images)i.image.close();
      if(gen===generation){stop();note('Kept your editor changes. Press Run to test.')}
      return;
    }
    if(!next.scripts.length)throw Error('No Lua script found.');
    for(const item of pack.images)item.image.close();
    pack=next;images=new Map(pack.images.map(i=>[i.path,i.image]));
    design=kind==='elrs'||(pack.scripts[0].name.toLowerCase()==='sqlook.lua'&&images.size>=33);
    if(design)$('size').value='480x320';
    $('entry').replaceChildren(...pack.scripts.map((s,i)=>new Option(s.path,String(i))));
    $('entry').hidden=pack.scripts.length<=1;$('filename').hidden=!$('entry').hidden;
    showScript(0);log.replaceChildren();screenSize();
    message('load',filename+(images.size?' · '+images.size+' images':'')+(pack.scripts.length>1?' · '+pack.scripts.length+' scripts':''));
    if(kind==='user'){
      stop('Ready');note('Review the source, then press Run.');
      message('info','File opened locally. Press Run to test it.');
    }else run();
  }catch(err){if(gen===generation)fail(err)}
}
function download(name,blob){
  if(!blob)return;
  const link=document.createElement('a');
  link.href=URL.createObjectURL(blob);link.download=name;document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}
for(const [name,min,max,step,initial,unit] of sensors){
  const tag=document.createElement('label'),input=document.createElement('input'),out=document.createElement('output');
  input.type='range';input.min=min;input.max=max;input.step=step;input.setAttribute('aria-label',name);
  input.oninput=()=>{values[name]=+input.value;out.textContent=input.value+(unit?' '+unit:'')};
  reset.push(()=>{input.value=initial;input.oninput()});tag.append(name,input,out);$('sliders').append(tag);
}
$('resetInputs').onclick=()=>reset.forEach(f=>f());$('resetInputs').click();
$('editTab').onclick=()=>setTab(false);$('inputTab').onclick=()=>setTab(true);
$('run').onclick=run;$('stop').onclick=()=>{stop();message('stop','Execution stopped.');note('Stopped. Press Run to restart.')};
$('pause').onclick=()=>pause(!paused);$('step').onclick=()=>{if(active){pause(true);act('NONE');message('step','Advanced one frame.')}};
$('clear').onclick=()=>log.replaceChildren();
$('help').onclick=()=>$('guide').showModal();
$('download').onclick=()=>{
  if(!src.value)return;
  download(filename,new Blob([src.value],{type:'text/plain;charset=utf-8'}));
  original=src.value;$('change').hidden=true;
};
$('capture').onclick=()=>lcd.toBlob(blob=>download(filename.replace(/\.lua$/i,'')+'-'+$('size').value+'.png',blob));
$('open').onclick=()=>$('upload').click();
$('upload').onchange=()=>{const f=$('upload').files[0];$('upload').value='';if(f)load('user',f)};
$('examples').onchange=function(){const choice=this.value;this.value='';if(choice)load(choice)};
$('entry').onchange=function(){
  if(!canReplace()){this.value=selected;return}
  generation++;stop('Ready');showScript(+this.value);screenSize();note('Press Run to test '+filename+'.');
};
$('size').onchange=()=>{
  if(worker)run();else{screenSize();note('Press Run to start on this display.')}
};
src.oninput=highlight;src.onscroll=alignText;src.onkeyup=src.onclick=src.onselect=position;
src.onkeydown=e=>{
  if(e.key==='Tab'&&!e.shiftKey){e.preventDefault();src.setRangeText('  ',src.selectionStart,src.selectionEnd,'end');highlight()}
};
function expand(){
  const on=document.body.classList.toggle('zoom');
  const b=$('expand');b.setAttribute('aria-pressed',String(on));b.title=on?'Restore workspace':'Expand display';
  b.setAttribute('aria-label',b.title);b.querySelector('use').setAttribute('href',on?'#i-close':'#i-expand');
  resizeZoom();if(!on)alignText();
}
$('expand').onclick=expand;
window.onresize=()=>{alignText();resizeZoom()};
window.onbeforeunload=e=>{if(dirty()){e.preventDefault();e.returnValue=''}};
for(const b of keys)b.onclick=()=>act('EVT_VIRTUAL_'+b.dataset.key);
for(const b of looks)b.onclick=()=>{
  const target=+b.dataset.look;
  if(theme!==target)act('EVT_VIRTUAL_'+(theme%3+1===target?'NEXT':'PREV'));
};
const mapping={ArrowLeft:'PREV',ArrowUp:'PREV',ArrowRight:'NEXT',ArrowDown:'NEXT',Enter:'ENTER',Escape:'EXIT',PageDown:'NEXT_PAGE',PageUp:'PREV_PAGE'};
window.addEventListener('keydown',e=>{
  if($('guide').open)return;
  if(e.key==='Escape'&&document.body.classList.contains('zoom')){expand();return}
  if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();run();return}
  if(e.target.closest('textarea,input,select,button,a')&&!(e.target.closest('button')&&e.key!=='Enter'))return;
  if(mapping[e.key]&&worker){e.preventDefault();act('EVT_VIRTUAL_'+mapping[e.key])}
});
let wheelTime=-Infinity,first=null;
lcd.onwheel=e=>{
  if(e.ctrlKey||!worker)return;
  e.preventDefault();
  if(performance.now()-wheelTime<130)return;
  wheelTime=performance.now();act(e.deltaY>0?'EVT_VIRTUAL_NEXT':'EVT_VIRTUAL_PREV');
};
function point(e){
  const r=lcd.getBoundingClientRect();
  return {x:Math.max(0,Math.min(lcd.width-1,Math.floor((e.clientX-r.left)*lcd.width/r.width))),
          y:Math.max(0,Math.min(lcd.height-1,Math.floor((e.clientY-r.top)*lcd.height/r.height)))};
}
lcd.onpointerdown=e=>{
  if(!worker||!e.isPrimary||e.button!==0)return;
  lcd.focus({preventScroll:true});lcd.setPointerCapture(e.pointerId);
  first={...point(e),held:performance.now(),last:point(e),drag:false};
  act('EVT_TOUCH_FIRST',{...point(e),tapCount:0});
};
lcd.onpointermove=e=>{
  if(!first||!e.isPrimary)return;
  const p=point(e);
  if(!first.drag&&Math.hypot(p.x-first.x,p.y-first.y)<7)return;
  first.drag=true;
  act('EVT_TOUCH_SLIDE',{...p,startX:first.x,startY:first.y,slideX:p.x-first.last.x,slideY:p.y-first.last.y,tapCount:0});
  first.last=p;
};
lcd.onpointerup=e=>{
  if(!first||!e.isPrimary)return;
  const tap=!first.drag&&performance.now()-first.held<700;
  act(tap?'EVT_TOUCH_TAP':'EVT_TOUCH_BREAK',{...point(e),tapCount:tap?1:0});first=null;
};
lcd.onpointercancel=()=>{first=null};
document.addEventListener('visibilitychange',()=>{lastWall=performance.now();schedule()});
window.ondragover=e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();document.body.classList.add('drag')}};
window.ondragleave=e=>{if(!e.relatedTarget)document.body.classList.remove('drag')};
window.ondrop=e=>{
  e.preventDefault();document.body.classList.remove('drag');
  if(e.dataTransfer.files[0])load('user',e.dataTransfer.files[0]);
};
load('elrs');
