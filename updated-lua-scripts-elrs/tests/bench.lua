-- SPDX-License-Identifier: GPL-3.0
-- Host integration checks only. From updated-lua-scripts-elrs, run
-- SQ_REAL_ART=1 lua5.3 tests/bench.lua TOOLS/*.lua
-- Stock Lua 5.4 omits the radio's bit32 library. Simulate just the
-- two-argument operations used by the EdgeTX tools in this host process.
bit32 = bit32 or {
  band=function(a,b) return (a & b) & 0xffffffff end,
  btest=function(a,b) return (a & b & 0xffffffff) ~= 0 end,
  lshift=function(a,n) return (a << n) & 0xffffffff end,
  rshift=function(a,n) return (a & 0xffffffff) >> n end
}
-- Set SQ_ONLY=1 for an extracted single-design ZIP. Other designs use lists.
local only = os.getenv("SQ_ONLY") == "1"
local themes={"Black Label","Angry Karen","Full on Wild","Wild West","Grand Theft FPV"}
local realArt=os.getenv("SQ_REAL_ART")
local tracing=os.getenv("SQ_TRACE")
local total=0
local function expect(val, msg) total=total+1 assert(val,msg) end
local function bytes(...)
  local out={}
  for i=1,select('#',...) do
    local v=select(i,...)
    if type(v)=='number' then out[#out+1]=v
    elseif type(v)=='string' then for j=1,#v do out[#out+1]=string.byte(v,j) end
    elseif type(v)=='table' then for _,b in ipairs(v) do out[#out+1]=b end
    else error('invalid synthetic frame') end
  end
  return out
end
local START={ELBlack=1, ELKaren=2, ELWild=3, ELWest=4, ELVice=5}
local voices={
  [4]="/SCRIPTS/TOOLS/SQART/west.wav",
  [5]="/SCRIPTS/TOOLS/SQART/vice.wav"
}
local function check(file,w,h,mode,scenario,target)
  local f=assert(io.open(file,"rb"))
  local header=f:read("*l")
  f:close()
  local initial=assert(START[file:match("([^/]+)%.lua$")])
  local label=initial==5 and "SQ GrandTheftFPV" or "SQ "..themes[initial]
  expect(#label<=16 and header=="-- TNS|"..label.."|TNE",header)
  local art=mode=="art"
  local mono=mode=="mono"
  local tick=0
  local active=false
  local connected=false
  local shown,screen,attempts,queue,writes=nil,{},{},{},{}
  local command,power,armed,drop=0,1,false,false
  local CMD_ID, PWR_ID=5,7
  local sentStatus=0
  local seen={}
  local cursor
  local refuse=false
  local plays={}
  local expectedSound=voices[initial]
  playFile=nil
  if scenario~="noaudio" then
    function playFile(path,...)
      -- The launcher uses pcall. Collect evidence here, assert outside it.
      plays[#plays+1]={time=tick,path=path}
      if scenario=="noaudiofile" then error("simulated missing sound file") end
    end
  end
  local function checkAudio(previous)
    if previous==#plays then return end
    expect(#plays==previous+1,"multiple audio cues in a single frame")
    local event=plays[#plays]
    expect(expectedSound and not armed and scenario~="hiddenbind","unexpected audio while silent or locked")
    expect(event.path==expectedSound,"unexpected sound "..tostring(event.path))
    expect(previous==0 or event.time-plays[previous].time>=500,"under five seconds since last audio cue")
    expect(screen[1]=="TX Bind","cue outside the TX Bind review")
  end
  local function emit(code,...)
    queue[#queue+1]={code,bytes(...)}
  end
  local function selection(parent,name,options,index,last,unit)
    return bytes(parent,9,name,0,options,0,index,0,last,0,unit or "",0)
  end
  local function entry(id,chunk)
    local fields={
      [0]=bytes(0,11,"Root",0,1,2,3,4,5,255),
      [1]=selection(0,"Packet Rate","50Hz;100Hz;250Hz;500Hz",2,3),
      [2]=bytes(0,11,"TX Power (Max)",0,7,6,255),
      [3]=selection(0,"Telem Ratio","Std;1:32;1:64",2,2),
      [4]=selection(0,"Model Match","Off;On",1,1),
      [5]=bytes(0,scenario=="hiddenbind" and 141 or 13,"Bind",0,command,10,command==3 and "Proceed?" or command==2 and "Binding" or "",0),
      [6]=selection(2,"Dynamic","Off;On",0,1),
      [7]=selection(2,"Max Power","10;25;50;100;250;500;1000",power,6,"mW")
    }
    local data=assert(fields[id],"unexpected field request")
    -- Deliberately split a selection inside an option.
    if id==7 and chunk==0 then
      emit(0x2B,0xEA,0xEE,id,1,{table.unpack(data,1,20)})
    elseif id==7 and chunk==1 then
      emit(0x2B,0xEA,0xEE,id,0,{table.unpack(data,21)})
    else
      expect((chunk or 0)==0,"unexpected chunk")
      emit(0x2B,0xEA,0xEE,id,0,data)
    end
  end
  function crossfireTelemetryPush(code,p)
    if tracing then print("TX",tick,code,table.concat(p,",")) end
    expect(p[2]==0xEA and (p[1]==0xEE or (code==0x28 and p[1]==0)),"bad destination")
    if code==0x28 then
      active=true
      if not drop then emit(0x29,0xEA,0xEE,"BenchTX",0,"ELRS",0,0,0,1,0,3,5,scenario=="oldtx" and 3 or 4,7,0) end
    elseif code==0x2C then
      expect(active,"no discovery")
      seen[p[3]]=(seen[p[3]] or 0)+1
      entry(p[3],p[4])
    elseif code==0x2D and p[3]==0 then
      sentStatus=sentStatus+1
      if not drop then emit(0x2E,0xEA,0xEE,0,0,44,connected and 1 or 0,0) end
    elseif code==0x2D then
      if refuse then return false end
      expect(not armed,"write issued while armed")
      writes[#writes+1]=p[3].."="..p[4]
      if p[3]==PWR_ID then
        expect(#p==4 and p[4]==2,"expected 50mW")
        power=p[4]
      elseif p[3]==CMD_ID then
        local step=p[4]
        if step==1 then expect(command==0,"repeat click") command=3
        elseif step==4 then expect(command==3,"unasked confirmation") command=2
        elseif step==5 then expect(command==3 or command==2,"unexpected cancel") command=0
        elseif step==6 then expect(command==2,"out of order poll") command=0
        else error("unexpected command") end
        entry(5)
      else error("unknown write") end
    else error("unexpected frame "..code) end
    return true
  end
  function crossfireTelemetryPop()
    local packet=table.remove(queue,1)
    if packet then return table.unpack(packet) end
  end
  function getTime() return tick end
  function getVersion()
    if scenario=="oldradio" then return "2.12.0","t22",2,12,0 end
    if w==480 and h==320 then return "3.0.0","t22",3,0,0 end
    return "2.12.1","unknown",2,12,1
  end
  model={getModule=function(index) if index==0 then return {Type=scenario=="nocr" and 1 or 5} end end}
  function getFieldInfo(id) if id=="RQly" then return {id=1} end end
  function getValue(id) return connected and 100 or 0 end
  function getOutputValue(idx) expect(idx==4,"expected CH5") return armed and 1024 or -1024 end
  LCD_W,LCD_H=w,h
  lvgl=not mono and {} or nil
  EVT_VIRTUAL_ENTER,EVT_VIRTUAL_NEXT,EVT_VIRTUAL_PREV,EVT_VIRTUAL_EXIT,EVT_VIRTUAL_NEXT_PAGE,EVT_TOUCH_TAP=1,2,3,4,5,6
  XLSIZE,DBLSIZE,MIDSIZE,BOLD,SMLSIZE,RIGHT,INVERS=1,2,3,4,5,6,7
  local function noop() end
  lcd={
    clear=function() shown=nil screen={} cursor=nil end,
    drawText=function(x,y,s,flags)
      expect(type(s)=="string" and flags,"bad LCD value")
      screen[#screen+1]=s
    end,
    drawBitmap=function(img,x,y) shown=img.name end,
    drawCircle=function(x,y) cursor={x=x,y=y} end,
    drawRectangle=function(x,y,a,b) cursor={x=math.floor(x+a/2),y=math.floor(y+b/2)} expect(x>=0 and y>=0 and x+a<=w and y+b<=h,"focus outside display") end,
    drawFilledRectangle=noop
  }
  if not mono then
    lcd.RGB=function(r,g,b) return (r*65536+g*256+b)*256 end
    lcd.sizeText=function(s,font)
      local height=({48,32,24,16,13})[font] or 16
      height=math.floor(height*(w==800 and 1.38 or h==240 and .8 or 1))
      return math.ceil(#s*height*.58),height
    end
  end
  Bitmap={
    open=function(path)
      attempts[#attempts+1]=path
      if mode=="missing" then return nil end
      if mode=="wrongsize" then return {name=path,w=w+1,h=h} end
      if only and not path:find("/SQART/"..initial.."-",1,true) then return nil end
      local name=assert(path:match("^/SCRIPTS/TOOLS/SQART/(.*)$"))
      local a,b=w,h
      if realArt then
        local fd=assert(io.open(file:match("^(.*/)").."SQART/"..name,"rb"))
        local magic=fd:read(24)
        fd:close()
        expect(magic:sub(1,8)=="\137PNG\r\n\26\n" and magic:sub(13,16)=="IHDR","invalid PNG header")
        a,b=string.unpack(">I4I4",magic,17)
      end
      return {name=name,w=a,h=b}
    end,
    getSize=function(img) return img.w,img.h end
  }
  local mod=assert(loadfile(file))()
  expect(type(mod.init)=="function" and type(mod.run)=="function","missing entry")
  mod.init()
  local function dump() return table.concat(screen," | ").."  <"..tostring(shown)..">" end
  local function step(event,t,expected)
    tick=tick+5
    local previous=#plays
    local code=mod.run(event or 0,t)
    checkAudio(previous)
    if tracing then print("LCD",tick,event,dump()) end
    expect(code==(expected or 0),"run result "..tostring(code))
  end
  local function idle(n) for _=1,n do step() end end
  local function contains(s)
    expect(dump():find(s,1,true),string.format("%s %dx%d %s %d expected '%s', got %s",file,w,h,mode,tick,s,dump()))
  end
  local function nextKey(n) for i=1,(n or 1) do step(2) end end
  local function verifyTheme(index)
    if art and (not only or index==initial) then
      expect(shown==string.format("%d-%dx%d.png",index,w,h),"wrong or missing asset "..dump().." "..table.concat(attempts,","))
    else
      expect(not shown,"fallback used bitmap")
      -- The mono title fits floor(W / 6) - 1 characters, even if the
      -- value column for an individual Theme row is narrower.
      local title=themes[index]
      if mono then title=title:sub(1,math.floor(w/6)-1) end
      contains(title)
    end
  end
  local function checkWrites(s) expect(table.concat(writes,",")==s,"expected "..s.." got "..table.concat(writes,",")) end
  step()
  if scenario=="nocr" or scenario=="oldradio" then
    expect(not active,"unexpected discovery")
    contains(scenario=="nocr" and "Select CRSF" or "EdgeTX 2.12.1")
    step(4,nil,2) return
  end
  contains("Looking for ELRS")
  idle(26)
  if scenario=="oldtx" then contains("ExpressLRS 3.5.4") checkWrites("") step(4,nil,2) return end
  expect(active and sentStatus>0,"missing TX discovery/status")
  for i=0,7 do expect(seen[i],"missing field "..i) end
  expect(seen[7]==2,"power should be reassembled from two chunks")
  verifyTheme(initial)
  contains("250Hz") contains("25mW") contains("1:64") contains("Off") contains("On")
  if art then
    contains("BenchTX")
    if w==480 and h==320 then contains("T22") end
  end
  expect(#plays==0,"unexpected audio on startup")
  if target then
    -- Selecting either voiced design must work from any of the five
    -- launchers. Move the focus to Theme and wrap as needed.
    local current=initial
    local function selectTheme(index)
      while current~=index do
        current=current%#themes+1
        expectedSound=voices[current]
        step(1)
        verifyTheme(current)
      end
    end
    step(3)
    selectTheme(target)
    expect(#plays==0,"cue while switching themes")
    nextKey(6) -- Theme -> Bind
    if scenario=="noaudiofile" then
      step(1)
      contains("TX Bind") expect(#plays==1,"expected playFile attempt") checkWrites("")
      step(1) step() contains("Confirm?") checkWrites("5=1")
      step(4) checkWrites("5=1,5=5")
      return
    end
    local wanted=0
    local function silent() expect(#plays==wanted,("cue count: wanted %d got %d at tick %d"):format(wanted,#plays,tick)) end
    local function cue()
      if scenario~="noaudio" then wanted=wanted+1 end
      silent()
    end
    armed=true step(1) contains("Armed / CH5 high") silent()
    step(4) armed=false step()
    step(1) contains("TX Bind") cue()
    -- A rejected double tap and repeated opens in the next 4.95 s must be quiet.
    step(6,{x=w*0.78,y=h-8,tapCount=2})
    contains("TX Bind") silent() checkWrites("")
    step(4) step(1) contains("TX Bind") silent()
    step(4) idle(94) step(1) contains("TX Bind") silent()
    step(4) step(1) contains("TX Bind") cue()
    idle(105) silent() checkWrites("")
    step(4) nextKey(2)
    local function openBind()
      if only and current~=initial then
        nextKey(6) step(1) -- The list fallback has different touch targets.
      else
        step(6,{x=w*0.16,y=h-8})
      end
      contains("TX Bind")
    end
    -- After the cooldown the other voiced design must use its own WAV.
    selectTheme(target==4 and 5 or 4)
    openBind() cue() checkWrites("")
    step(4) idle(105) nextKey(2)
    -- All three original designs remain silent, including after a switch.
    for i=1,3 do
      selectTheme(i)
      openBind() silent() checkWrites("")
      step(4) nextKey(2)
    end
    step(4,nil,2)
    return
  end
  if scenario=="hiddenbind" then
    nextKey(5) step(1)
    contains("Unavailable on this TX") checkWrites("")
    step(4,nil,2)
    return
  end
  if art then
    local fieldNames={"Packet Rate","Max Power","Telem Ratio","Dynamic","Model Match"}
    local taps={}
    for i=1,5 do
      taps[i]=assert(cursor,"missing field highlight")
      nextKey()
    end
    for i=1,5 do
      step(6,taps[i])
      contains(fieldNames[i])
      step(4)
      verifyTheme(initial)
    end
    nextKey(4)
    checkWrites("")
  end
  step(3)
  for j=1,#themes do
    step(1)
    verifyTheme((initial+j-1)%#themes+1)
  end
  step(2)
  if art then
    step(6,{x=w*0.5,y=h-8})
    contains("All settings")
    step(4)
    step(6,{x=w*0.16,y=h-8})
    contains("TX Bind")
    step(6,{x=w*0.78,y=h-8,tapCount=2})
    contains("TX Bind") checkWrites("")
    step(6,{x=w*0.25,y=h-8})
    verifyTheme(initial)
    step(6,{x=w*0.85,y=h-8})
    verifyTheme(initial%#themes+1)
    for i=2,#themes do step(1) end
    verifyTheme(initial)
    step(2)
  end
  step(5)
  contains("All settings") contains("TX Power")
  step(2) step(1)
  contains("Max Power") contains("25mW") contains("Dynamic")
  step(4) step(4)
  nextKey() step(1) contains("Max Power") contains("25mW")
  nextKey() contains("50mW")
  step(1) contains("Save Max Power?") checkWrites("")
  step(4) checkWrites("") contains("25mW")
  step(1) nextKey() step(1) step(1)
  contains("Verifying") checkWrites("7=2")
  idle(14)
  contains("Read back: 50mW") contains("50mW")
  expect(seen[7]==4,"must reread power")
  nextKey(4)
  armed=true
  step() contains("ARMED")
  step(1) contains("Armed / CH5 high") checkWrites("7=2")
  step(4) armed=false step()
  step(1) contains("TX Bind") checkWrites("7=2")
  step(4) checkWrites("7=2")
  step(1) step(1) step() contains("Confirm?") checkWrites("7=2,5=1")
  step(4) checkWrites("7=2,5=1,5=5")
  idle(19)
  step(1) contains("TX Bind") step(1) step() contains("Confirm?")
  step(1) step() contains("Running")
  idle(17)
  contains("Bind mode ended")
  checkWrites("7=2,5=1,5=5,5=1,5=4,5=6")
  step(4)
  verifyTheme(initial)
  -- Simulate a blocked outbound slot and arming in between attempts.
  step(1) refuse=true step(1)
  armed=true step() refuse=false
  armed=false idle(18) step(4)
  checkWrites("7=2,5=1,5=5,5=1,5=4,5=6")
  -- Lose and re-acquire TX status.
  drop=true idle(100)
  contains("Waiting for TX")
  drop=false idle(48)
  if not art then step(2) step(2) step(2) end
  verifyTheme(initial)
  contains("50mW")
  step(4,nil,2)
end
assert(arg[1],"pass at least one path to a launcher")
for _,file in ipairs(arg) do
  local before=total
  for _,dim in ipairs({{480,320},{480,272},{320,240},{320,480},{800,480}}) do check(file,dim[1],dim[2],"art") end
  check(file,480,320,"missing")
  check(file,480,320,"wrongsize")
  check(file,128,64,"mono")
  check(file,212,64,"mono")
  for _,s in ipairs({"nocr","oldradio","oldtx","hiddenbind"}) do check(file,480,320,"art",s) end
  for _,target in ipairs({4,5}) do
    check(file,480,320,"art","audio",target)
    check(file,480,320,"art","noaudio",target)
    check(file,480,320,"art","noaudiofile",target)
  end
  print("PASS "..file.." (5 colour sizes, 2 fallback cases, 2 mono sizes, 4 rejection tests, 6 voice tests, "..(total-before).." checks)")
end
print("All checks passed using ".._VERSION..". Artwork: "..(realArt and "PNG header+dimensions" or "mocked")..". Hardware and RF are simulated.")
