
'use strict';
const families=["SQ01-RealWorld", "SQ02-Karen", "SQ03-Anal-OG", "SQ04-TwoToFly", "SQ05-Sheets"], scenes=['day.webp','night.webp'];
const names=['Squadding Quads','Home of the Angry Karen','I love Anal-og','One stick to walk. Two to fly.','We don’t fly spreadsheets.'];
const geometry=[['Auto',44,30,16],['HD',36,53,20],['UHD',32,60,22]];
const by=id=>document.getElementById(id),hud=by('hud'),ctx=hud.getContext('2d');
const back=by('back'),movie=by('movie');
let edition=0,res=1,night=0,mode=0,atlas=null,timer=0,url='',request=0,playNext=false;
const initial=families.indexOf(location.hash.slice(1));
if(initial>=0)edition=initial;
const chars=s=>[...s].map(x=>x.charCodeAt(0));
function draw(){
 ctx.clearRect(0,0,1920,1080);
 if(!atlas)return;
 const [tag,w,C,R]=geometry[res],h=w*1.5,ox=(1920-C*w)/2,oy=(1080-R*h)/2,M=C>>1,N=R>>1;
 function put(x,y,text,p=0){
  const codes=typeof text==='string'?chars(text):text;
  codes.forEach((code,i)=>ctx.drawImage(atlas,p*w,code*h,w,h,ox+(x+i)*w,oy+y*h,w,h));
 }
 const centre=(row,s,p=0)=>put((C-s.length)>>1,row,s,p);
 const right=(row,s,p=0)=>put(C-s.length-2,row,s,p);
 if(!mode){
  for(let j=0;j<4;j++)put(M-12,N-5+j,Array.from({length:24},(_,k)=>160+24*j+k));
  put(M-2,N,'ARMED');
 }else{
  const page=mode===1?0:mode;
  put(2,1,[123,...chars('2:100')]);put(2,2,[1,...chars('-67')]);
  centre(1,C>30?'SQUADDING QUADS':'SQ FPV');
  right(1,[30,31,...chars('17')]);right(2,[17,49,50,56,12]);
  put(M-1,N,[114,115,116]);put(M,3,[105]);
  put(2,R-3,[112,56,54,158]);put(2,R-2,[[0,146,149,151][mode],...chars(['','3.88','3.45','3.28'][mode]),6],page);
  right(R-3,[127,51,50,12]);right(R-2,[156,...chars(['','01:27','03:42','04:05'][mode])]);
  if(mode>=2)centre(N+3,mode===2?'LOW BATTERY':'LAND NOW',page);
 }
 hud.setAttribute('aria-label',names[edition]+', '+['Arming','In flight','Low battery','Land now'][mode]+', '+(night?'night':'day'));
}
const controls=id=>[...by(id).querySelectorAll('button')];
function highlight(id,n){controls(id).forEach((b,i)=>b.setAttribute('aria-pressed',i===n?'true':'false'))}
function stop(){clearTimeout(timer);playNext=false}
function show(n){mode=n;highlight('states',mode);draw()}
function error(s){by('problem').textContent=s;by('problem').hidden=!s}
async function load(){
 const serial=++request;
 const [suffix,w,C,R]=geometry[res], name=families[edition];
 const file='BTFL_'+name+(night?'_Night':'')+'_'+suffix+'.png';
 by('active').textContent=name;by('num').textContent='0'+(edition+1);
 by('grid').textContent=C+' × '+R+'  /  '+['SD','HD','UHD'][res];
 by('filename').textContent=file;
 highlight('res',res);highlight('light',night);highlight('editions',edition);highlight('states',mode);
 if(!url)back.src=scenes[night];
 atlas=null;draw();error('Loading font…');
 let objectURL;
 try {
  const png=await Collection.font(name,(night?'Night_':'')+suffix);
  if(serial!==request)return;
  objectURL=URL.createObjectURL(png);
 } catch {
  if(serial===request)error('Preview unavailable. Try an up-to-date browser or use the ZIP links beside the logos.');
  return;
 }
 const f=new Image();
 f.onload=()=>{
  URL.revokeObjectURL(objectURL);
  if(serial!==request)return;
  if(f.naturalWidth!==4*w||f.naturalHeight!==384*w)return error('Unexpected font dimensions. Extract the full pack again.');
  atlas=f;error('');draw();if(playNext)play();
 };
 f.onerror=()=>{URL.revokeObjectURL(objectURL);if(serial===request)error('Could not display the font. Use the ZIP links beside the logos.')};
 f.src=objectURL;
}
function play(){
 stop();show(0);
 if(!atlas){playNext=true;return}
 timer=setTimeout(()=>show(1),1000);
}
function bind(id,fn){controls(id).forEach((b,n)=>{b.onclick=()=>{stop();fn(n)}})}
bind('res',i=>{res=i;load()});bind('light',i=>{night=i;load()});
bind('editions',i=>{edition=i;mode=0;load();
 history.replaceState(null,'','#'+families[i]);
 if(innerWidth<=920)by('preview').scrollIntoView({block:'start'})});bind('states',show);
by('test').onclick=play;
function reset(){
 movie.onerror=back.onerror=null;movie.pause();movie.removeAttribute('src');movie.load();
 movie.hidden=by('pause').hidden=by('reset').hidden=true;
 if(url)URL.revokeObjectURL(url);url='';back.hidden=false;back.src=scenes[night];by('file').value='';error('');
}
function badFile(){reset();error('This browser could not open that file. Try a JPEG or an H.264 MP4.')}
by('file').onchange=e=>{
 let file=e.target.files[0];if(!file)return;
 reset();url=URL.createObjectURL(file);by('reset').hidden=false;
 if(file.type.startsWith('video/')||/\.(mov|mp4|webm|m4v)$/i.test(file.name)){
  movie.onerror=badFile;back.hidden=true;movie.hidden=by('pause').hidden=false;
  movie.src=url;movie.play().catch(()=>{by('pause').textContent='Play'});
 }else{back.onerror=badFile;back.src=url}
};
movie.onplay=()=>by('pause').textContent='Pause';movie.onpause=()=>by('pause').textContent='Play';
by('pause').onclick=()=>movie.paused?movie.play().catch(badFile):movie.pause();
by('reset').onclick=reset;
const all=by('all'),ready=by('ready'),notice=by('message');
all.hidden=false;
all.onclick=async()=>{
 all.disabled=true;
 notice.textContent='Preparing all five fonts…';
 try {
  const zip=await Collection.all(n=>{notice.textContent='Verified '+n+' of 5 fonts…'});
  ready.href=URL.createObjectURL(zip);
  ready.hidden=false;all.hidden=true;
  notice.textContent='ZIP verified. Use the save link if the download didn’t start.';
  ready.click();
 } catch {
  all.disabled=false;
  notice.textContent='Could not build the complete ZIP. Retry or use the individual ZIP links.';
 }
};
load();
