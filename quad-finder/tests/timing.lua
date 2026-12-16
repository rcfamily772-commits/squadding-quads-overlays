-- Run with lua tests/timing.lua in quad-finder/. Model handset reports, not RF packets.
EVT_VIRTUAL_NEXT,EVT_VIRTUAL_PREV,EVT_VIRTUAL_ENTER,EVT_VIRTUAL_EXIT=1,2,3,5
EVT_VIRTUAL_INC,EVT_VIRTUAL_DEC,EVT_TOUCH_TAP=6,7,4
SMLSIZE,MIDSIZE,DBLSIZE,XXLSIZE=1,2,3,4
CENTER,RIGHT,INVERS=8,16,32
local now,offset,inputs,late,display,stream,tones,tool
local runs,edition=0,nil
function getTime() return now end
function getRSSI() return stream end
function getFieldInfo(id) if inputs[id] then return {id=id} end end
function getSourceValue(id)
  -- Model isCurrent=true even when isFresh expires before the next report.
  local recent = not offset or ((now+offset)%24)<20
  return inputs[id],true,recent and not late[id]
end
function playTone() tones=tones+1 end
lcd={clear=function() display={} end,
     drawText=function(x,y,s) display[s]=true end,
     drawFilledRectangle=function() end,
     sizeText=function(s,f) return #s*6,10 end,
     RGB=function() return 0 end}

local function boot(values,phase)
  now,inputs,offset,late,stream,tones=0,values,phase,{},99,0
  tool=dofile("SCRIPTS/TOOLS/"..(LCD_H==64 and edition.mono or edition.colour)..".lua")
  tool.init()
end
local function step(dt,k)
  now=now+dt
  assert(tool.run(k or 0)==0)
end
local function check(...)
  for _,s in ipairs({...}) do assert(display[s],s.." missing at "..now.." ticks") end
end
local function info(gaps,lost)
  step(0,1) step(0,1) step(0,3)
  if LCD_H==64 then check("Gaps "..gaps.." / Lost "..lost)
  else check(edition.version.."  /  Gaps "..gaps.."  /  Lost "..lost) end
  step(0,5)
end
local function sweep(dbm,dt,phase)
  boot({TQly=100,TRSS=dbm},phase)
  local i=1
  while now<1200 do
    step(0)
    assert(not display["LINK LOST"],"false loss at "..now.." ticks, phase "..phase)
    if now>=600 then check(dbm<=-92 and "WEAK" or "STRONG",dbm.." dBm","0 dB") end
    now=now+dt[i]
    i=i%#dt+1
  end
  runs=runs+1
end
local function steady(values)
  boot(values)
  for i=1,24 do step(20) end
end
local function outages()
  for _,id in ipairs({"TRSS","TQly"}) do
    steady({TQly=100,TRSS=-16})
    local before=tones
    late[id]=true
    step(20,3) check("STRONG","-16 dBm","No mark","0 dB")
    step(3) check("STRONG")
    assert(tones==before)
    late[id]=nil
    step(1) check("STRONG","-16 dBm","0 dB")
    info(1,0)
    step(16,3) check("STRONG")
    before=tones
    late[id]=true
    step(20) step(20) step(19)
    assert(not display["LINK LOST"])
    step(1) check("LINK LOST","-- dBm") -- expiry measured from last good read
    step(20) step(20) check("LINK LOST")
    assert(tones==before)
    info(1,1)
    late[id]=nil
    step(20) check("SAMPLING","-- dBm")
    step(20) check("SAMPLING","-- dBm")
    step(20) check("STRONG","-16 dBm")
    assert(not display["0 dB"]) -- no trend across an outage
    stream=0
    step(20) check("LINK LOST","-- dBm")
    info(1,2)
  end
  steady({TQly=98,TRSS=-16})
  inputs.TQly=0
  step(20) check("LINK LOST","-- dBm")
  info(0,1)
  steady({["1RSS"]=-72,["2RSS"]=-94,TPWR=25})
  step(0,3)
  late["1RSS"]=true
  step(20) check("1RSS","STEADY")
  late["1RSS"],late.TPWR=nil,true
  step(4) check("1RSS","STEADY")
  late.TPWR=nil
  step(16) check("1RSS","STEADY")
  assert(not display["No mark"])
  inputs.TPWR=100
  step(20) check("SAMPLING","No mark")
end
for _,variant in ipairs({
  {colour="SQFind",mono="SQMono",version="v0.2.1"},
  {colour="SQKaren",mono="SQKMono",version="v0.2.2"}
}) do
  edition=variant
  for _,size in ipairs({{480,320},{128,64}}) do
    LCD_W,LCD_H=size[1],size[2]
    for _,dbm in ipairs({-16,-98}) do
      for _,dt in ipairs({{5},{10},{20},{3,5,7,8,2,9,4,6}}) do
        for phase=0,23 do sweep(dbm,dt,phase) end
      end
    end
    outages()
  end
end
print(runs.." timing replays passed, plus expiry, loss, recovery and fallback checks")
