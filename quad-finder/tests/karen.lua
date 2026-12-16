-- Run from quad-finder/ with lua tests/karen.lua. No radio or external modules.
EVT_VIRTUAL_NEXT,EVT_VIRTUAL_PREV,EVT_VIRTUAL_ENTER,EVT_VIRTUAL_EXIT=1,2,3,5
EVT_VIRTUAL_INC,EVT_VIRTUAL_DEC=6,7
CENTER,RIGHT,INVERS=8,16,32
local mono,tool,now,sensors,stream,late,tones,labels,boxes,hint
local frames=0
local function check(ok,msg)
  assert(ok,LCD_W.."x"..LCD_H.." at "..now.." ticks: "..msg)
end
local function region(x,y,w,h,t)
  check(x>=0 and y>=0 and x+w<=LCD_W and y+h<=LCD_H and w>=0 and h>0,
        "out of bounds "..t)
  -- Colour labels intentionally sit on filled backgrounds. Mono uses no backgrounds.
  if t=="rectangle" and not mono then return end
  for _,r in ipairs(boxes) do
    check(x+w<=r[1] or x>=r[3] or y+h<=r[2] or y>=r[4],t.." overlaps "..r[5])
  end
  boxes[#boxes+1]={x,y,x+w,y+h,t}
end
local heights={[0]=18,15,23,34,48}
local function measure(t,f)
  if mono then return ({[0]=6,9,11})[f%4]*#t,({[0]=8,12,16})[f%4] end
  local h=heights[f]
  return math.ceil(#t*h*.55),h
end
local function draw(x,y,t,f)
  f=f or 0
  local w,h=measure(t,f)
  if mono then
    if math.floor(f/RIGHT)%2==1 then x=x-w
    elseif math.floor(f/CENTER)%2==1 then x=x-math.floor(w/2) end
  end
  region(x,y,w,h,t)
  labels[#labels+1]=t
  -- Pick out the left-hand cue independently of the changing clock and dB values.
  if x<LCD_W*.2 and y>=math.floor(LCD_H*.35) and y<LCD_H*.5 then hint=t end
end
function getTime() return now end
function getRSSI() return stream end
function getFieldInfo(name) if sensors[name] then return {id=name} end end
function getSourceValue(id) return sensors[id],true,not late[id] end
function playTone() tones=tones+1 end
local function boot(values)
  now,stream,tones,sensors,late=0,99,0,values,{}
  lcd={
    clear=function() labels,boxes,hint={},{},nil end,
    drawText=draw,
    drawFilledRectangle=function(x,y,w,h) region(x,y,w,h,"rectangle") end
  }
  if mono then
    SMLSIZE,MIDSIZE,DBLSIZE,XXLSIZE,EVT_TOUCH_TAP=nil,1,2,nil,nil
  else
    SMLSIZE,MIDSIZE,DBLSIZE,XXLSIZE,EVT_TOUCH_TAP=1,2,3,4,4
    lcd.RGB,lcd.sizeText=function() return 0 end,measure
  end
  tool=dofile("SCRIPTS/TOOLS/"..(mono and "SQKMono.lua" or "SQKaren.lua"))
  tool.init()
end
local function step(event,x)
  now=now+20
  frames=frames+1
  check(tool.run(event or 0,x and {x=math.floor(x*LCD_W),y=LCD_H-5})==0,"early exit")
end
local function expect(...)
  local screen=table.concat(labels," | ")
  for _,s in ipairs({...}) do check(screen:find(s,1,true),"missing "..s.." in "..screen) end
end
local function hold(dbm,n)
  sensors.TRSS=dbm
  for i=1,n do step() end
end
local function replay(w,h)
  LCD_W,LCD_H,mono=w,h,h==64
  boot({TRSS=-96,TQly=100,GPS={lat=-89.98765,lon=-178.12345},Sats=10})
  step() expect("KAREN","SAMPLING","TRSS")
  hold(-96,100) expect("WEAK","-96 dBm")
  step(3) expect("Mark ")
  hold(-70,10) expect("WARMER")
  hold(-70,100) expect("STEADY","-70 dBm","+26")
  hold(-16,24) expect("STRONG","-16 dBm")
  local first,rotated,named=hint,false,false
  for i=1,75 do
    step() expect("STRONG","-16 dBm")
    check(hint and #hint>0,"missing cue")
    rotated=rotated or hint~=first
    named=named or hint:upper():find("KAREN",1,true)
  end
  check(rotated and named,"expected rotating Karen hints within 15 seconds")
  check(tones>0,"no tones")
  late.TQly=true
  local before=tones
  step() expect("STRONG","-16 dBm")
  check(tones==before,"tone during a gap")
  late.TQly=nil
  step() expect("STRONG")
  hold(-96,10) expect("COLDER")
  stream=0
  before=tones
  step() expect("LINK LOST","-- dBm")
  if mono then step(1) step(1) step(3) else step(4,.625) end
  expect("v0.2.2","Gaps 1","Lost 1","-89.98765","-178.12345")
  check(tones==before,"tone during loss")
  step(5) expect("LINK LOST")
  stream=99
  hold(-70,24) expect("STEADY","Mark ")
  step(1) step(3) expect("SOUND")
  before=tones
  hold(-16,30) expect("STRONG")
  step(1) step(1) step(3) expect("BACK","YES, FOUND")
  step(3) expect("STRONG") -- Back is the default, never confirm accidentally.
  step(2) step(3) step(1) step(3) expect("QUAD FOUND","NEW SEARCH")
  check(tones==before,"tone while muted")
  step(3) expect("No mark","SOUND")
  check(tool.run(5)==1,"EXIT did not close the tool")

  -- Stress the longest signed deltas beside the cues on the smallest screens.
  boot({TRSS=-127})
  hold(-127,25) step(3)
  hold(-2,25) expect("STRONG","+125")
  hold(-127,30) expect("WEAK")
  -- Long, gradual changes let both directional cues cycle through their lines.
  for i=1,130 do hold(-127+math.floor(i/2),1) end
  expect("WARMER")
  for i=1,130 do hold(-62-math.floor(i/2),1) end
  expect("COLDER")
  boot({}) step() expect("NO SENSOR")
  boot({TRSS=0}) step() expect("NO DATA")
  stream=0 step() expect("NO LINK")
  print(w.."x"..h.." Angry Karen passed")
end
for _,size in ipairs({{320,240},{480,272},{480,320},{320,480},{800,480},{128,64},{212,64}}) do
  replay(size[1],size[2])
end
print(frames.." frames checked for bounds, overlaps, cue rotation and controls")
