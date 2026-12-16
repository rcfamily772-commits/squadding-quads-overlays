-- Run from quad-finder/. No colour APIs, no touch, deliberately conservative font widths.
local time, api, values, seen, regions, old, strength, tones, selected
local checks,frames=0,0
EVT_VIRTUAL_NEXT,EVT_VIRTUAL_PREV,EVT_VIRTUAL_ENTER,EVT_VIRTUAL_EXIT=1,2,3,5
EVT_VIRTUAL_INC,EVT_VIRTUAL_DEC=6,7
CENTER,RIGHT,INVERS,MIDSIZE,DBLSIZE=4,8,16,1,2
local function flag(f,n) return math.floor(f/n)%2==1 end
local function add(x,y,w,h,what)
  assert(x>=0 and y>=0 and x+w<=LCD_W and y+h<=64 and h>0 and w>0,
    table.concat({LCD_W,what,x,y,w,h}," "))
  for _,r in ipairs(regions) do
    assert(x+w<=r[1] or x>=r[3] or y+h<=r[2] or y>=r[4],what.." overlaps "..r[5])
  end
  regions[#regions+1]={x,y,x+w,y+h,what}
end
lcd={
  clear=function(c) assert(c==nil) seen,regions,selected={},{},nil end,
  drawText=function(x,y,t,f)
    f=f or 0
    local w=({[0]=6,9,11})[f%4]*#t
    local h=({[0]=8,12,16})[f%4]
    if flag(f,RIGHT) then x=x-w elseif flag(f,CENTER) then x=x-math.floor(w/2) end
    add(x,y,w,h,t)
    if flag(f,INVERS) and y==56 then selected=t end
    seen[t]=true
  end,
  drawFilledRectangle=function(x,y,w,h,c) assert(c==nil) add(x,y,w,h,"bar") end
}
function getRSSI() return strength end
function getTime() return time end
function getFieldInfo(n) if values[n] then return {id=n} end end
local function read(id) return values[id],true,not old[id] end
getSourceValue=read
function playTone(hz,ms) assert(hz<=1800 and ms<=140) tones=tones+1 end
local function start(t)
  time,values,old,tones,strength=0,t,{},0,98
  api=dofile('SCRIPTS/TOOLS/SQMono.lua')
  api.init()
end
local function key(k)
  time=time+20
  frames=frames+1
  return api.run(k or 0)
end
local function tick(n)
  for i=1,n do assert(key()==0) end
end
local function check(...)
  for _,label in ipairs({...}) do
    checks=checks+1
    assert(seen[label],"Missing "..label)
  end
end
local function doAction(label)
  for i=1,4 do
    if selected==label then return key(3) end
    key(1)
  end
  error("Cannot reach "..label)
end
for _,width in ipairs({128,212}) do
  LCD_W,LCD_H=width,64
  start({TRSS=-103,TQly=90,GPS={lat=-89.98765,lon=-178.12345},Sats=10,["1RSS"]=-42})
  key() check("SAMPLING","TRSS","-- dBm")
  tick(23) check("WEAK","-103 dBm","Best -103")
  assert(selected=="MARK")
  key(2) assert(selected=="FOUND")
  key(6) assert(selected=="MARK")
  doAction("MARK")
  check(width==128 and "Mark 0dB" or "Mark -103 / 0dB")
  values.TRSS=-10
  key() check("-103 dBm")
  values.TRSS=-70
  tick(10) check("WARMER","Keep going")
  tick(21) check("STEADY",width==128 and "Mark +33dB" or "Mark -103 / +33dB")
  values.TRSS=-42
  tick(20) check("STRONG","-42 dBm")
  assert(tones>0)
  values.TRSS=-90
  tick(10) check("COLDER","Go back")
  local before=tones
  old.TRSS=true
  key() check("COLDER") -- still current, between reports
  strength=0
  key() check("LINK LOST","-- dBm")
  tick(17) check("LINK LOST","Best -42")
  assert(before==tones)
  doAction("INFO") check("Lat -89.98765","Lon -178.12345","Mark -103 dBm","v0.2.1","Gaps 0 / Lost 1")
  key(5) check("LINK LOST")
  old.TRSS,strength=nil,90
  tick(4) check("SAMPLING","-90 dBm")
  doAction("MUTE")
  before=tones
  tick(24) check("SOUND","STEADY")
  doAction("FOUND") check("Quad in sight?")
  assert(selected=="BACK")
  doAction("BACK") check("STEADY")
  doAction("FOUND") doAction("YES, FOUND") check("QUAD FOUND")
  assert(before==tones)
  doAction("NEW SEARCH") check("Best --","No mark","SOUND")
  assert(key(5)==1)
  start({["1RSS"]=-127,["2RSS"]=83,TPWR=25})
  tick(20) check("2RSS","-83 dBm")
  key(3)
  values.TPWR=250
  tick(4) check("NEW BASE","No mark")
  old["2RSS"]=true
  tick(23) check("1RSS","-127 dBm","Best -127")
  key(3)
  values["1RSS"]=-2
  tick(25) check("STRONG")
  key(3)
  values["1RSS"]=-127
  tick(27) check("WEAK")
  start({TRSS=-64,TQly=94})
  tick(5)
  values.TQly=0
  tick(12) check("LINK LOST")
  doAction("INFO") check("No GPS this session")
  key(5)
  start({TRSS=0}) tick(4) check("NO DATA")
  start({TRSS=-65}) strength=0 key() check("NO LINK")
  start({}) key() check("NO SENSOR")
  doAction("FOUND") doAction("YES, FOUND") check("QUAD FOUND","Recovered by sight")
  assert(doAction("EXIT")==1)
  getSourceValue=nil
  start({TRSS=-30}) key() check("UPDATE EDGETX")
  getSourceValue=read
  print(width.."x64 mono passed")
end
print(checks.." mono checks across "..frames.." frames, including bounds and overlaps")
