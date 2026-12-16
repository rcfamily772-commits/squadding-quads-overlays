-- Run with lua tests/replay.lua from quad-finder/. No radio or third-party modules.
local tick, sensors, link, stale, sounds, text, api, checks, runs
checks, runs=0,0
EVT_VIRTUAL_NEXT, EVT_VIRTUAL_PREV, EVT_VIRTUAL_ENTER, EVT_TOUCH_TAP, EVT_VIRTUAL_EXIT=1,2,3,4,5
EVT_VIRTUAL_INC,EVT_VIRTUAL_DEC=6,7
SMLSIZE,MIDSIZE,DBLSIZE,XXLSIZE=1,2,3,4
local heights={[0]=18,15,23,34,48}
function getTime() return tick end
function getRSSI() return link end
function getFieldInfo(name) if sensors[name]~=nil then return {id=name} end end
local function read(id) return sensors[id],not stale[id],not stale[id] end
getSourceValue=read
function playTone(f,d) assert(f>=430 and f<=1800 and d<=140) sounds=sounds+1 end
local function inBounds(x,y,w,h)
  assert(x>=0 and y>=0 and x+w<=LCD_W and y+h<=LCD_H, table.concat({LCD_W,LCD_H,x,y,w,h}," "))
end
lcd={
  RGB=function() return 0 end, clear=function() text={} end, drawFilledRectangle=inBounds,
  sizeText=function(str,flags) local h=heights[flags] return math.ceil(#str*h*.55),h end,
  drawText=function(x,y,str,flags)
    inBounds(x,y,lcd.sizeText(str,flags))
    text[#text+1]=str
  end
}
local function boot(values)
  sensors,link,tick,stale,sounds=values,99,0,{},0
  api=dofile("SCRIPTS/TOOLS/SQFind.lua")
  api.init()
end
local function frame(key,x,dt)
  tick=tick+(dt or 20)
  runs=runs+1
  return api.run(key or 0,x and {x=math.floor(x*LCD_W),y=LCD_H-10})
end
local function expect(...)
  for _,word in ipairs({...}) do
    local ok=false
    for _,v in ipairs(text) do if v==word then ok=true break end end
    assert(ok,word.." missing in "..table.concat(text," | "))
    checks=checks+1
  end
end
local function repeatFrames(n)
  for i=1,n do assert(frame()==0) end
end
local function replay(w,h)
  LCD_W,LCD_H=w,h
  boot({TRSS=-94,TQly=95,["1RSS"]=-25,TPWR=25,GPS={lat=51.5,lon=-1.25},Sats=12})
  frame() expect("SAMPLING","TRSS")
  repeatFrames(21) expect("WEAK","-94 dBm",w>=700 and "3s trend  0 dB" or "0 dB")
  frame(3) expect("Mark -94  /  0 dB")
  sensors.TRSS=-5
  frame() expect("-94 dBm","Best -94 dBm")
  sensors.TRSS=-94
  repeatFrames(4) expect("Best -94 dBm")
  sensors.TRSS=-70
  repeatFrames(10) expect("WARMER","Mark -94  /  +24 dB")
  repeatFrames(20) expect("STEADY")
  sensors.TRSS=-44
  repeatFrames(18) expect("STRONG","-44 dBm","FOUND")
  frame(4,.05) expect("Mark -44  /  0 dB")
  api.run(4,{x=8,y=8}) expect("STRONG")
  sensors.TRSS=-68
  repeatFrames(9) expect("COLDER","Best -44 dBm")
  assert(sounds>0)
  local before=sounds
  stale.TRSS=true
  frame() expect("COLDER","-68 dBm") -- wait for a late TRSS, ignore live 1RSS
  link=0
  frame() expect("LINK LOST","-- dBm")
  repeatFrames(11) expect("LINK LOST")
  assert(sounds==before)
  frame(4,.65) expect("51.50000, -1.25000")
  frame(5) expect("LINK LOST")
  link,stale.TRSS=98,nil
  repeatFrames(3) expect("SAMPLING","-68 dBm","Mark -44  /  -24 dB")
  sensors.TQly=0
  frame() expect("LINK LOST","-- dBm")
  repeatFrames(9) expect("LINK LOST")
  sensors.TQly=100
  repeatFrames(26) expect("STEADY")
  frame(1) frame(3) expect("SOUND")
  before=sounds
  repeatFrames(12)
  frame(4,.9) expect("Quad in sight?")
  frame(3) expect("STEADY")
  frame(2) frame(3) frame(1) frame(3) expect("QUAD FOUND")
  assert(before==sounds)
  frame(3) expect("Best --","No mark","SOUND")
  assert(frame(5)==1)
  boot({["1RSS"]=-92,["2RSS"]=79,TPWR=25})
  repeatFrames(23) expect("2RSS","-79 dBm")
  frame(3)
  sensors["1RSS"]=-60
  repeatFrames(5) expect("2RSS","Mark -79  /  0 dB")
  sensors.TPWR=100
  repeatFrames(4) expect("NEW BASE","No mark")
  stale["2RSS"]=true
  repeatFrames(5) expect("1RSS","-60 dBm","NEW BASE","Best -60 dBm")
  sensors["1RSS"]=0
  repeatFrames(5) expect("LINK LOST")
  boot({TRSS=-90,["1RSS"]=-55})
  repeatFrames(10) frame(3)
  stale.TRSS=true
  repeatFrames(8) expect("1RSS","No mark","NEW BASE")
  stale.TRSS=false
  repeatFrames(5) expect("TRSS","No mark","NEW BASE")
  boot({TRSS=-50,GPS={lat=0,lon=0},Sats=12})
  repeatFrames(23) expect("STRONG")
  frame(4,.54) expect("No GPS this session")
  sensors.GPS.lat=45
  sensors.Sats=3
  repeatFrames(6) expect("No GPS this session")
  frame(4,.3)
  frame(0,nil,300) expect("SAMPLING","-- dBm")
  boot({TRSS=0})
  repeatFrames(4) expect("NO DATA")
  sensors.TRSS=-128
  repeatFrames(5) expect("NO DATA")
  boot({})
  frame() expect("NO SENSOR")
  frame(4,.91) frame(4,.81) expect("QUAD FOUND","Recovered by sight")
  assert(frame(4,.8)==1)
  getSourceValue=nil
  boot({TRSS=-50})
  frame() expect("UPDATE EDGETX")
  getSourceValue=read
  print(w.."x"..h.." passed")
end
for _,d in ipairs({{320,240},{480,272},{480,320},{320,480},{800,480}}) do replay(d[1],d[2]) end
print(checks.." display assertions across "..runs.." frames")
