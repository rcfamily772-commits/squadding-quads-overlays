-- Run from quad-finder/ with lua tests/direction.lua. Replay the installed tools
-- through their public EdgeTX interface, including screens with no radio GPS.
EVT_VIRTUAL_NEXT,EVT_VIRTUAL_PREV,EVT_VIRTUAL_ENTER,EVT_VIRTUAL_EXIT=1,2,3,5
EVT_VIRTUAL_INC,EVT_VIRTUAL_DEC=6,7
CENTER,RIGHT,INVERS=8,16,32
local now,signals,stale,link,tx,api,name,screen,shapes,labels,mono
local frames,checks=0,0
local function check(ok,why)
  checks=checks+1
  if not ok then
    error(("%s %dx%d t=%.2fs: %s\n%s"):format(name,LCD_W,LCD_H,now/100,why,table.concat(screen," | ")),2)
  end
end
function getTime() return now end
function getRSSI() return link end
function getFieldInfo(k) if signals[k]~=nil then return {id=k} end end
function getSourceValue(k) return signals[k],true,not stale[k] end

local function size(t,f)
  if mono then return #t*({[0]=6,9,11})[f%4],({[0]=8,12,16})[f%4] end
  local h=({[0]=18,15,23,34,48})[f]
  return math.ceil(#t*h*.55),h
end
local function text(x,y,t,f)
  f=f or 0
  local w,h=size(t,f)
  if mono then
    if f & RIGHT ~= 0 then x=x-w
    elseif f & CENTER ~= 0 then x=x-math.floor(w/2) end
  end
  check(x>=0 and y>=0 and x+w<=LCD_W and y+h<=LCD_H,"label out of bounds: "..t)
  for _,r in ipairs(labels) do
    if x<r[3] and x+w>r[1] and y<r[4] and y+h>r[2] then
      check(false,t.." overlaps "..r[5])
    end
  end
  labels[#labels+1]={x,y,x+w,y+h,t}
  screen[#screen+1]=t
end
local function rect(x,y,w,h)
  check(x>=0 and y>=0 and x+w<=LCD_W and y+h<=LCD_H and w>0 and h>0,"shape out of bounds")
  shapes[#shapes+1]={x,y,w,h}
end
local function boot(inputs,radio)
  now,signals,stale,link,tx=0,inputs,{},99,radio
  getTxGPS=radio and function() return tx end or nil
  lcd={clear=function() screen,shapes,labels={},{},{} end,drawText=text,drawFilledRectangle=rect}
  if mono then
    SMLSIZE,MIDSIZE,DBLSIZE,XXLSIZE,EVT_TOUCH_TAP=nil,1,2,nil,nil
  else
    SMLSIZE,MIDSIZE,DBLSIZE,XXLSIZE,EVT_TOUCH_TAP=1,2,3,4,4
    lcd.RGB,lcd.sizeText=function() return 0 end,size
  end
  api=dofile("SCRIPTS/TOOLS/"..name..".lua")
  api.init()
end
local function step(key,dt)
  now=now+(dt or 20)
  frames=frames+1
  check(api.run(key or 0)==0,"unexpected exit")
end
local function repeatSteps(n)
  for _=1,n do step() end
end
local function expect(t)
  check(table.concat(screen," | "):find(t,1,true),"missing "..t)
end

-- Inspect the actual filled arrow as well as its textual instruction.
local function centre()
  if mono then return 5,38,5 end
  local top=math.floor(LCD_H*.14)
  local area=math.floor(LCD_H*.815)-top
  local r=math.floor(area*.13)
  return math.floor(LCD_W/32)+r,math.floor(top+area*.645),r
end
local function arrow(dx,dy)
  local x0,y0,r=centre()
  local head,tail=0,0
  for _,v in ipairs(shapes) do
    local x,y,w,h=table.unpack(v)
    if x>=x0-r and x+w-1<=x0+r and y>=y0-r and y+h-1<=y0+r then
      for i=x,x+w-1 do
        for j=y,y+h-1 do
          local d=(i-x0)*dx+(j-y0)*dy
          if d>0 then head=head+1 elseif d<0 then tail=tail+1 end
        end
      end
    end
  end
  return head,tail
end
local function neutral()
  local h,t=arrow(0,-1)
  check(h+t==0,"arrow without reliable direction")
end
local vectors={
  up={0,-1,"AHEAD"},down={0,1,"BEHIND"},left={-1,0,"LEFT"},right={1,0,"RIGHT"},
  ne={1,-1,"FWD R"},nw={-1,-1,"FWD L"},se={1,1,"BACK R"},sw={-1,1,"BACK L"}
}
local function direction(id,rf)
  local v=vectors[id]
  if rf then
    expect(id=="up" and "RF AHEAD" or "RF BACK")
  else
    expect("GPS")
    expect(v[3])
  end
  local head,tail=arrow(v[1],v[2])
  check(head>tail and tail>0,("expected %s arrow, got %d front and %d rear pixels"):format(id,head,tail))
end

local function ramp(id,start,delta)
  for i=1,40 do
    signals[id]=start+delta*math.floor(i/2)
    step()
  end
end
local function testRF()
  -- No getTxGPS at all. A quad fix alone must never produce a bearing.
  boot({TRSS=-94,TQly=98,GPS={lat=52.51,lon=-1.03},Sats=12})
  step() neutral()
  for i=1,55 do
    signals.TRSS=i==30 and -12 or (-94+(i%3)-1)
    step() neutral()
  end
  expect("WEAK")
  ramp("TRSS",-94,1)
  expect("WARMER") direction("up",true)
  ramp("TRSS",-74,-1)
  expect("COLDER") direction("down",true)
  repeatSteps(32)
  expect("WEAK") neutral()

  -- A gradual 1 dB/second change can be clear even if the displayed
  -- three-second change stays below the fast filter's 4 dB threshold.
  boot({TRSS=-90,TQly=99})
  for i=1,55 do signals.TRSS=-90+math.floor(i/5) step() end
  direction("up",true)
  for i=1,55 do signals.TRSS=-79-math.floor(i/5) step() end
  direction("down",true)
  repeatSteps(35) neutral()
  -- Equal and opposite fades must not turn into a persistent arrow.
  for i=1,100 do
    signals.TRSS=-90+(i%4<2 and -4 or 4)
    step()
    if i>30 then neutral() end
  end

  -- An outage, a stale data timeout or a long gap between script calls
  -- must not leave directional guidance over a missing signal.
  ramp("TRSS",-94,1)
  direction("up",true)
  link=0
  step() expect("LINK LOST") neutral()
  link=99
  step() expect("SAMPLING") neutral()
  ramp("TRSS",-74,-1)
  direction("down",true)
  stale.TRSS=true
  repeatSteps(4) expect("LINK LOST") neutral()
  stale.TRSS=false
  ramp("TRSS",-94,1)
  direction("up",true)
  step(0,300) expect("SAMPLING") neutral()
  ramp("TRSS",-74,-1)
  direction("down",true)
  signals.TQly=0
  step() expect("LINK LOST") neutral()

  -- The comparison must restart on either an uplink power change or a switch
  -- between receiver antennas. Deliberately use two very different levels.
  boot({["1RSS"]=-94,["2RSS"]=-101,TPWR=25,TQly=99})
  ramp("1RSS",-94,1)
  expect("1RSS") direction("up",true)
  signals.TPWR=250
  repeatSteps(4) expect("NEW BASE") neutral()
  ramp("1RSS",-74,-1)
  direction("down",true)
  stale["1RSS"]=true
  repeatSteps(7) expect("2RSS") expect("NEW BASE") neutral()
  ramp("2RSS",-101,1)
  direction("up",true)
  step(2) step(3) step(1) step(3) expect("QUAD FOUND")
  step(3) expect("No mark") neutral()
  repeatSteps(25) expect("STEADY") neutral()
end

-- Local test grid in metres at 52 degrees north. Independent constants for
-- latitude and longitude stop a missed cos(latitude) going unnoticed.
local function pos(east,north)
  return {lat=52+north/111267,lon=-1+east/68678}
end
local function walk(east,north,dx,dy)
  local p=pos(0,0)
  p.fix,p.numsat,p.hdop=true,10,1
  boot({TRSS=-80,TQly=99,GPS=pos(east,north),Sats=12},p)
  -- One fixed report each second, five radio refreshes per second.
  for i=0,12 do
    local a=pos(i*dx,i*dy)
    tx.lat,tx.lon=a.lat,a.lon
    repeatSteps(5)
    if i<2 then neutral() end
  end
end
-- Some colour radios also offer native triangles. On the same GPS frame
-- enable that API, then verify a non-cardinal tip within one display pixel.
local function nativeTip(east,north)
  local x,y,r=centre()
  local range=math.sqrt(east*east+north*north)
  local count=0
  lcd.drawFilledTriangle=function(ax,ay,bx,by,cx,cy,colour)
    count=count+1
    check(type(colour)=="number","missing triangle colour")
    for _,p in ipairs({{ax,ay},{bx,by},{cx,cy}}) do
      check(math.abs(p[1]-x)<=r and math.abs(p[2]-y)<=r,"triangle outside indicator")
    end
    if count==1 then
      check(math.abs(ax-x-r*east/range)<=1 and math.abs(ay-y+r*north/range)<=1,
            "native pointer does not match the walking-relative bearing")
    end
  end
  step(0,0)
  check(count==3,"native head or shaft missing")
  lcd.drawFilledTriangle=nil
end
local function testGPS()
  -- At 12s the pilot is 18m north of the start. The quad is due east.
  walk(60,18,0,1.5)
  direction("right")
  expect("60m")
  -- Reverse the walking line with an unchanged target.
  for i=1,12 do
    tx.lat=pos(0,18-1.5*i).lat
    repeatSteps(5)
  end
  direction("left")
  -- The radio can return a frozen last fix even while the link is healthy.
  repeatSteps(40) neutral()
  walk(-42,18,0,1.5)
  direction("left")
  tx.fix=false
  repeatSteps(15) neutral()
  -- For an eastbound pilot, north is left and south is right.
  walk(18,40,1.5,0)
  direction("left")
  signals.Sats=3
  repeatSteps(15) neutral()
  walk(18,-40,1.5,0)
  direction("right")
  stale.GPS=true
  repeatSteps(15) neutral()
  walk(0,65,0,1.5)
  direction("up")
  link=0
  step() expect("LINK LOST") neutral()
  link=99
  step() neutral()
  walk(0,-50,0,1.5)
  direction("down")
  tx=nil
  repeatSteps(15) neutral()
  -- All four diagonal directions, then a drop in radio satellite count.
  walk(35,53,0,1.5) direction("ne")
  walk(-35,53,0,1.5) direction("nw")
  walk(35,-17,0,1.5) direction("se")
  walk(-35,-17,0,1.5) direction("sw")
  tx.numsat=2
  repeatSteps(15) neutral()
  -- A single position spike at either end invalidates the walking line.
  walk(0,70,0,1.5) direction("up")
  tx.lat=tx.lat+.001
  repeatSteps(3) neutral()
  walk(0,70,0,1.5) direction("up")
  signals.GPS=pos(80,-20)
  repeatSteps(3) neutral()
  -- A stationary pilot with valid positions cannot establish a course.
  walk(40,0,0,0) neutral()
  -- A series of small GPS jitters must not add up to a walking direction.
  for i=1,16 do
    local p=pos(i%3-1,(i%2)*2-1)
    tx.lat,tx.lon=p.lat,p.lon
    repeatSteps(5) neutral()
  end
  -- Below the position tolerance, the user searches by sight.
  walk(0,19,0,1.5) expect("NEAR") neutral()
  if not mono then
    walk(18,78,0,1.5) nativeTip(18,60)
    walk(-18,-42,0,1.5) nativeTip(-18,-60)
  end
end

for _,size in ipairs({{320,240},{480,272},{480,320},{320,480},{800,480},{128,64},{212,64}}) do
  LCD_W,LCD_H,mono=size[1],size[2],size[2]==64
  for _,script in ipairs(mono and {"SQMono","SQKMono"} or {"SQFind","SQKaren"}) do
    name=script
    testRF()
    testGPS()
  end
end
print(("Live guidance passed across 14 layouts and editions, %d frames and %d checks"):format(frames,checks))
