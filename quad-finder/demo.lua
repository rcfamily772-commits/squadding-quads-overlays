-- Browser only. Provide EdgeTX calls to the same single-file tools as the ZIPs.
return function(_,colourSrc,monoSrc,paint,widthOf,tone)
  local radio, inputs, now, render, liveSound, mono, selected, count
  local heights = {[0]=18,15,23,34,49}
  local lcd={}
  local env={math=math,string=string,ipairs=ipairs,type=type,pcall=pcall,lcd=lcd,
    SMLSIZE=1,MIDSIZE=2,DBLSIZE=3,XXLSIZE=4,
    EVT_VIRTUAL_NEXT=1, EVT_VIRTUAL_PREV=2, EVT_VIRTUAL_ENTER=3,
    EVT_VIRTUAL_EXIT=5,EVT_VIRTUAL_INC=6,EVT_VIRTUAL_DEC=7,
    getTime=function() return now end,
    getRSSI=function() return inputs.TQly end,
    getFieldInfo=function(k) if inputs[k] then return {id=k} end end,
    getSourceValue=function(k) return inputs[k],true,inputs.TQly>0 end,
    playTone=function(f,ms) if liveSound then tone(nil,f,ms) end end
  }
  local function rgb(r,g,b) return ((r*256+g)*256+b)*8 end
  local function metrics(s,flag)
    local h=heights[flag]
    return widthOf(nil,s,h),h
  end
  function lcd.clear(c)
    count=0
    if render then paint(nil,"clear",0,0,env.LCD_W,env.LCD_H,mono and 0 or c/8) end
  end
  function lcd.drawFilledRectangle(x,y,w,h,c)
    if render then paint(nil,"rect",x,y,w,h,mono and 1 or c/8) end
  end
  local function triangle(x1,y1,x2,y2,x3,y3,c)
    if render then paint(nil,"triangle",x1,y1,x2,y2,c/8,x3,y3) end
  end
  function lcd.drawText(x,y,str,flags)
    flags=flags or 0
    if mono and y==56 then
      count=count+1
      if flags>=32 then selected=count end
    end
    if not render then return end
    if mono then paint(nil,"mono",x,y,str,flags,0)
    else
      local flag=flags%8
      paint(nil,"text",x,y,str,heights[flag],(flags-flag)/8)
    end
  end
  -- Fictional pilot and quad. Feed the radio script fresh positions rather
  -- than drawing a preset arrow in JavaScript. No browser location is used.
  local lat,lon,metres=52,-1.5,111320
  local function pilot()
    local north=1.4*math.floor(now/100) -- one GPS update per second
    return {lat=lat+north/metres,lon=lon,numsat=10,fix=true,hdop=1}
  end
  local function step(v,key,elapsed)
    now=now+elapsed
    if inputs.GPS then v=-76+math.floor(1.5*math.sin(now/47)+.5) end
    inputs.TRSS=v
    inputs.TQly=v==0 and 0 or 98
    return radio.run(key or 0)
  end
  return function(_,action,value,w,h,muted)
    if action=="preset" then
      env.LCD_W,env.LCD_H=w,h
      mono=h==64
      if mono then
        lcd.RGB,lcd.sizeText,lcd.drawFilledTriangle,env.EVT_TOUCH_TAP=nil,nil,nil,nil
        env.CENTER,env.RIGHT,env.INVERS=8,16,32
      else
        lcd.RGB,lcd.sizeText,lcd.drawFilledTriangle,env.EVT_TOUCH_TAP=rgb,metrics,triangle,4
      end
      inputs={TRSS=-95,TQly=98}
      env.getTxGPS=nil
      if value=="gps" then
        env.getTxGPS=pilot
        inputs.Sats=12
        inputs.GPS={lat=lat+30.8/metres,lon=lon+25/(metres*math.cos(math.rad(lat)))}
      end
      now,render,liveSound=0,false,false
      radio=assert(load(mono and monoSrc or colourSrc,"@finder.lua","t",env))()
      radio.init()
      if muted then radio.run(1) radio.run(3) radio.run(2) end
      local endpoints={
        weak={-104,-99,-97}, warmer={-99,-85,-61}, colder={-67,-70,-96},
        strong={-87,-73,-45}, lost={-88,-77,-72}, steady={-82,-78,-78}
      }
      local path=endpoints[value]
      if value=="gps" then
        -- Pre-roll ten seconds to establish the direction of travel.
        for i=1,50 do step(nil,i==9 and 3 or 0,20) end
      else
        for i=1,42 do
          local a,b,k=path[1],path[2],(i-1)/21
          if i>22 then a,b,k=path[2],path[3],(i-22)/20 end
          local r=math.floor(a+(b-a)*k+math.sin(i*.83)*2.6+math.sin(i*.35)*2.1)
          step(r,i==9 and 3 or 0,20)
        end
      end
      if value=="lost" then for i=1,12 do step(0,0,20) end end
      render,liveSound=true,true
      return radio.run(0)
    end
    if action=="walk" then return step(value,0,20) end
    if action=="tap" then
      if mono then
        render=false
        for i=1,(value-selected)%count do radio.run(1) end
        render=true
        return radio.run(3)
      end
      return radio.run(4,{x=(value-.5)*w/h,y=env.LCD_H-8})
    end
    return radio.run(value)
  end
end
