-- Web-only EdgeTX adapter. The finder itself is the unmodified download.
return function(_,src,paint,widthOf,tone)
  local radio, inputs, now, render, liveSound
  local heights = {[0]=18,15,23,34,49}
  local lcd={}
  local env={math=math,string=string,ipairs=ipairs,type=type,lcd=lcd,
    SMLSIZE=1,MIDSIZE=2,DBLSIZE=3,XXLSIZE=4,
    EVT_VIRTUAL_NEXT=1, EVT_VIRTUAL_PREV=2, EVT_VIRTUAL_ENTER=3, EVT_TOUCH_TAP=4,
    EVT_VIRTUAL_EXIT=5,EVT_VIRTUAL_INC=6,EVT_VIRTUAL_DEC=7,
    getTime=function() return now end,
    getRSSI=function() return inputs.TQly end,
    getFieldInfo=function(k) if inputs[k] then return {id=k} end end,
    getSourceValue=function(k) return inputs[k],true,inputs.TQly>0 end,
    playTone=function(f,ms) if liveSound then tone(nil,f,ms) end end
  }
  function lcd.RGB(r,g,b) return ((r*256+g)*256+b)*8 end
  function lcd.sizeText(s,flag)
    local h=heights[flag]
    return widthOf(nil,s,h),h
  end
  function lcd.clear(c) if render then paint(nil,"clear",0,0,env.LCD_W,env.LCD_H,c/8) end end
  function lcd.drawFilledRectangle(x,y,w,h,c)
    if render then paint(nil,"rect",x,y,w,h,c/8) end
  end
  function lcd.drawText(x,y,str,flags)
    local flag=flags%8
    if render then paint(nil,"text",x,y,str,heights[flag],(flags-flag)/8) end
  end
  local function step(v,key,elapsed)
    now=now+elapsed
    inputs.TRSS=v
    inputs.TQly=v==0 and 0 or 98
    return radio.run(key or 0)
  end
  return function(_,action,value,w,h,muted)
    if action=="preset" then
      env.LCD_W,env.LCD_H=w,h
      inputs={TRSS=-95,TQly=98}
      now,render,liveSound=0,false,false
      radio=assert(load(src,"@SQFind.lua","t",env))()
      radio.init()
      if muted then radio.run(4,{x=w*.375,y=h-4}) end
      local endpoints={
        weak={-104,-99,-97}, warmer={-99,-85,-61}, colder={-67,-70,-96},
        strong={-87,-73,-45}, lost={-88,-77,-72}, steady={-82,-78,-78}
      }
      local path=endpoints[value]
      for i=1,42 do
        local a,b,k=path[1],path[2],(i-1)/21
        if i>22 then a,b,k=path[2],path[3],(i-22)/20 end
        local r=math.floor(a+(b-a)*k+math.sin(i*.83)*2.6+math.sin(i*.35)*2.1)
        step(r,i==9 and 3 or 0,20)
      end
      if value=="lost" then for i=1,12 do step(0,0,20) end end
      render,liveSound=true,true
      return radio.run(0)
    end
    if action=="walk" then return step(value,0,20) end
    if action=="tap" then
      return radio.run(4,{x=(value-.5)*w/h,y=env.LCD_H-8})
    end
    return radio.run(value)
  end
end
