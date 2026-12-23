'use strict';
function makeScreen(canvas){
  const ctx=canvas.getContext('2d',{alpha:false});
  const mono=()=>canvas.height<=64;
  const fg=()=>mono()?'#172320':'#f6f3ec';
  const bg=()=>mono()?'#b7c9a5':'#151a20';
  const colour=(bits,fallback=fg())=>{
    if(!(bits&0x1000000))return fallback;
    if(mono()){
      const y=((bits>>16&255)*3+(bits>>8&255)*6+(bits&255))/10;
      return y>117?fg():bg();
    }
    return '#'+(bits&0xffffff).toString(16).padStart(6,'0');
  };
  function text(x,y,str,f){
    const n=mono()?(f&0x8000000?14:8):f&0x10000000?44:f&0x8000000?32:f&0x4000000?22:f&0x2000000?13:16;
    ctx.font=(mono()?'bold ':'600 ')+n+'px '+(mono()?'monospace':'Arial, sans-serif');
    ctx.textBaseline='top';
    const width=ctx.measureText(str).width;
    if(f&0x40000000)x-=width/2;
    else if(f&0x20000000)x-=width;
    ctx.fillStyle=colour(f);
    if(f&0x80000000){ctx.fillRect(x-1,y-1,width+2,n+2);ctx.fillStyle=bg()}
    ctx.fillText(str,x,y);
    return n+2;
  }
  function paint(commands,images){
    for(const [op,x,y,a,b,c,d,e] of commands){
      switch(op){
        case 'clear':ctx.fillStyle=colour(x,bg());ctx.fillRect(0,0,canvas.width,canvas.height);break;
        case 'drawBitmap':{
          const bmp=images.get(a);
          if(bmp&&b>0&&b<=2000)ctx.drawImage(bmp,x,y,bmp.width*b/100,bmp.height*b/100);
          break;
        }
        case 'drawText':text(x,y,a,b);break;
        case 'drawTextLines':{
          ctx.save();ctx.beginPath();ctx.rect(x,y,a,b);ctx.clip();
          let v=y;
          for(const p of String(c).split('\n')){
            let row='';
            text(x,v,'',d);
            for(const word of p.split(' ')){
              const t=row?row+' '+word:word;
              if(row&&ctx.measureText(t).width>a){v+=text(x,v,row,d);row=word}else row=t;
              if(v>y+b)break;
            }
            v+=text(x,v,row,d);
            if(v>y+b)break;
          }
          ctx.restore();break;
        }
        case 'drawPoint':ctx.fillStyle=colour(a);ctx.fillRect(x,y,1,1);break;
        case 'drawLine':
          ctx.save();ctx.strokeStyle=colour(d);ctx.lineWidth=1;
          if(c===1)ctx.setLineDash([1,2]);
          ctx.beginPath();ctx.moveTo(x+.5,y+.5);ctx.lineTo(a+.5,b+.5);ctx.stroke();ctx.restore();break;
        case 'drawRectangle':{
          let thick=Math.max(1,Math.min(32,d||1));
          ctx.save();ctx.strokeStyle=colour(c);ctx.lineWidth=thick;
          ctx.strokeRect(x+thick/2,y+thick/2,a-thick,b-thick);ctx.restore();break;
        }
        case 'drawFilledRectangle':ctx.fillStyle=colour(c);ctx.fillRect(x,y,a,b);break;
        case 'drawFilledCircle':case 'drawCircle':
          ctx.beginPath();ctx.arc(x,y,Math.max(0,Math.min(a,8192)),0,2*Math.PI);
          if(op==='drawCircle'){ctx.strokeStyle=colour(b);ctx.stroke()}
          else{ctx.fillStyle=colour(b);ctx.fill()}break;
        case 'drawFilledTriangle':case 'drawTriangle':
          ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(a,b);ctx.lineTo(c,d);ctx.closePath();
          if(op==='drawTriangle'){ctx.strokeStyle=colour(e);ctx.stroke()}
          else{ctx.fillStyle=colour(e);ctx.fill()}break;
      }
    }
  }
  return paint;
}
