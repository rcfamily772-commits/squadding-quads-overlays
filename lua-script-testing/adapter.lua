-- SQ Lua Script Testing · simulated, read-only EdgeTX subset. No radio I/O.
local w, h, images, emit = ...
local floor, min, max, fmt = math.floor, math.min, math.max, string.format
local tostr, kindof, raise = tostring, type, error
local function log(text) emit("log", tostr(text):sub(1,1024)) end
function print(...)
  local t = {}
  for i = 1, min(32, select("#",...)) do
    t[i] = tostr(select(i, ...)):sub(1,1024)
  end
  log(table.concat(t, "\t"))
end
-- Fengari cannot ask a browser process for a hard memory quota.
-- Bound large single-call string allocations in addition to the worker watchdog.
local originalRep = string.rep
function string.rep(text,n,sep)
  if (#text + #(sep or "") + 1) * (n+0.0) > 262144 then
    raise("string.rep exceeds the preview limit",2)
  end
  return originalRep(text,n,sep)
end
string.dump = nil
LCD_W, LCD_H = w,h
SMLSIZE, MIDSIZE, DBLSIZE, XXLSIZE = 0x02000000,0x04000000,0x08000000,0x10000000
LEFT, RIGHT, CENTER, INVERS = 0,0x20000000,0x40000000,0x80000000
TINSIZE, BOLD, BLINK, SHADOWED, VCENTER = SMLSIZE,0,0,0,0
SOLID, DOTTED = 0,1
PREC1, PREC2, TIMEHOUR = 4294967296.0,8589934592.0,17179869184.0
VALUE, SOURCE, BOOL, COLOR, STRING, SLIDER, CHOICE = 1,2,3,4,5,6,7
PLAY_NOW, PLAY_BACKGROUND = 0,1
local events = {
  NONE=0, EVT_VIRTUAL_PREV=1, EVT_VIRTUAL_NEXT=2, EVT_VIRTUAL_ENTER=3,
  EVT_VIRTUAL_EXIT=4, EVT_TOUCH_TAP=5, EVT_TOUCH_FIRST=6, EVT_TOUCH_BREAK=7,
  EVT_TOUCH_SLIDE=8, EVT_VIRTUAL_ENTER_LONG=9, EVT_VIRTUAL_NEXT_PAGE=10,
  EVT_VIRTUAL_PREV_PAGE=11, EVT_VIRTUAL_MENU=12, EVT_VIRTUAL_MENU_LONG=13,
  EVT_VIRTUAL_EXIT_LONG=14, EVT_VIRTUAL_TELEM=15, EVT_VIRTUAL_SYS=16,
  EVT_VIRTUAL_INC=2, EVT_VIRTUAL_DEC=1, EVT_ROT_RIGHT=2, EVT_ROT_LEFT=1,
  EVT_ENTER_BREAK=3, EVT_ENTER_LONG=9, EVT_EXIT_BREAK=4, EVT_EXIT_LONG=14,
  EVT_PAGE_BREAK=10, EVT_PAGE_LONG=11, EVT_PLUS_FIRST=2, EVT_MINUS_FIRST=1,
  EVT_VIRTUAL_INC_REPT=2, EVT_VIRTUAL_DEC_REPT=1, EVT_VIRTUAL_NEXT_REPT=2,
  EVT_VIRTUAL_PREV_REPT=1, EVT_MENU_BREAK=12, EVT_MENU_LONG=13
}
for key, value in pairs(events) do _G[key]=value end
function killEvents() end

local clock, values, names, ids = 0, {}, {}, {}
function getTime() return clock end
function getVersion() return "SQ Lua Script Testing", "simulator", 2,12,0, "simulator" end
local function sensor(key)
  if kindof(key)=="number" then return names[key] end
  return tostr(key):lower()
end
function getValue(key) return values[sensor(key)] or 0 end
function getSourceValue(key) return getValue(key), values[sensor(key)]~=nil end
function getSourceIndex(key) return ids[sensor(key)] end
function getFieldInfo(key)
  local id=getSourceIndex(key)
  if id then return {id=id,name=names[id],desc=names[id]} end
end
function getRSSI() return getValue("RSSI"),45,42 end
model = {getInfo=function() return {name="SQ Demo", id=0, bitmap=""} end}
function playTone(hz,ms) log("Tone  "..tostr(hz).." Hz / "..tostr(ms).." ms") end
function playFile(path) log("Audio  "..tostr(path)) end
function playNumber(n) log("Speak  "..tostr(n)) end
function playHaptic(ms) log("Haptic  "..tostr(ms).." ms") end
function playDuration(seconds) log("Duration  "..tostr(seconds).." s") end
local function offline() raise("CRSF communication needs a physical radio and is unavailable in the preview.",2) end
crossfireTelemetryPush, crossfireTelemetryPop = offline, offline

local paths, basenames, warned = {},{},{}
local function normal(path)
  return (tostr(path):lower():gsub("\\","/"):gsub("/+","/"):gsub("^%./",""):gsub("^/",""))
end
for _,image in ipairs(images) do
  local key=normal(image.path)
  local file=key:match("[^/]+$")
  paths[key]=image
  if basenames[file]==nil then basenames[file]=image else basenames[file]=false end
end
Bitmap={}
function Bitmap.open(path)
  local key=normal(path)
  local image=paths[key] or basenames[key:match("[^/]+$")]
  if image then return image end
  if not warned[key] then
    warned[key]=true
    log("Bitmap missing or ambiguous  "..key)
  end
  return nil
end
function Bitmap.getSize(image)
  if image then return image.width,image.height end
  return 0,0
end
bitmap=Bitmap

lcd={}
local RGB=0x01000000
local function channel(x) return max(0,min(255,floor(x))) end
function lcd.RGB(r,g,b) return RGB | (channel(r)<<16) | (channel(g)<<8) | channel(b) end
BLACK,WHITE,RED,GREEN,BLUE=RGB,RGB+0xffffff,RGB+0xff0000,RGB+0x00ff00,RGB+0x0000ff
YELLOW,ORANGE,CYAN,MAGENTA,GREY=RGB+0xffff00,RGB+0xff9900,RGB+0x00ffff,RGB+0xff00ff,RGB+0x888888
LIGHTGREY,DARKGREY,BRIGHTGREEN,DARKGREEN=RGB+0xcccccc,RGB+0x444444,RGB+0x76ff63,RGB+0x007000
DARKRED,DARKBLUE,LIGHTBLUE=RGB+0x990000,RGB+0x003366,RGB+0x77ccee
TEXT_COLOR, TEXT_BGCOLOR, TEXT_INVERTED_COLOR, TEXT_INVERTED_BGCOLOR = WHITE,RGB+0x151a20,BLACK,WHITE
TITLE_COLOR,TITLE_BGCOLOR,WARNING_COLOR,ALARM_COLOR,LINE_COLOR,SCROLLBOX_COLOR = WHITE,DARKGREY,ORANGE,RED,GREY,WHITE
COLOR_THEME_PRIMARY1, COLOR_THEME_PRIMARY2, COLOR_THEME_PRIMARY3 = TEXT_BGCOLOR, WHITE, ORANGE
COLOR_THEME_SECONDARY1, COLOR_THEME_SECONDARY2, COLOR_THEME_SECONDARY3 = GREY, LIGHTGREY, DARKGREY
CUSTOM_COLOR=0x00000100
local palette={[CUSTOM_COLOR]=WHITE}
function lcd.setColor(slot,col) palette[slot]=col end
function lcd.getColor(slot) return palette[slot] or slot end
local function flags(f)
  local bits = floor((f or 0) % 4294967296.0)
  if bits>2147483647 then bits=bits-4294967296.0 end
  if (bits & 0x1ffffff) == CUSTOM_COLOR then
    return (bits & ~0x1ffffff) | palette[CUSTOM_COLOR]
  end
  return palette[bits] or bits
end
function lcd.clear(f) emit("clear",flags(f)) end
function lcd.drawBitmap(image,x,y,scale)
  if image and image.path then emit("drawBitmap",x,y,image.path,scale or 100) end
end
function lcd.sizeText(text,f)
  local b=flags(f)
  local n=(b & XXLSIZE)~=0 and 44 or (b & DBLSIZE)~=0 and 32 or (b & MIDSIZE)~=0 and 22 or (b & SMLSIZE)~=0 and 13 or 16
  if h<=64 then n=(b & DBLSIZE)~=0 and 14 or 8 end
  return math.ceil((utf8.len(tostr(text)) or #tostr(text))*n*0.58),n
end
lcd.getTextSize=lcd.sizeText
local lastX,lastY=0,0
function lcd.getLastPos() return lastX end
function lcd.getLastRightPos() return lastX end
function lcd.getLastLeftPos() return lastY end
function lcd.drawText(x,y,text,f)
  local b=flags(f)
  emit("drawText",x,y,tostr(text),b)
  local width,height=lcd.sizeText(text,b)
  local start=x-((b & CENTER)~=0 and width//2 or (b & RIGHT)~=0 and width or 0)
  lastX,lastY=start+width,start
  return lastX,y+height
end
function lcd.drawTextLines(x,y,width,height,text,f)
  emit("drawTextLines",x,y,width,height,tostr(text),flags(f))
  return x+width,y+height
end
local function option(f,bit)
  return f~=nil and f>0 and floor(f/bit)%2==1
end
function lcd.drawNumber(x,y,n,f)
  local text=option(f,PREC2) and fmt("%.2f",n/100) or option(f,PREC1) and fmt("%.1f",n/10) or tostr(n)
  return lcd.drawText(x,y,text,f)
end
function lcd.drawTimer(x,y,seconds,f)
  local s=floor(math.abs(seconds))
  local t=(s>=3600 or option(f,TIMEHOUR)) and fmt("%d:%02d:%02d",s//3600,(s//60)%60,s%60) or fmt("%02d:%02d",s//60,s%60)
  return lcd.drawText(x,y,(seconds<0 and "-" or "")..t,f)
end
function lcd.drawSource(x,y,id,f) return lcd.drawText(x,y,sensor(id) or id,f) end
function lcd.drawChannel(x,y,id,f) return lcd.drawNumber(x,y,getValue(id),f) end
function lcd.drawLine(x,y,x2,y2,p,f) emit("drawLine",x,y,x2,y2,p or SOLID,flags(f)) end
function lcd.drawRectangle(x,y,w0,h0,f,t) emit("drawRectangle",x,y,w0,h0,flags(f),t or 1) end
function lcd.drawFilledRectangle(x,y,w0,h0,f) emit("drawFilledRectangle",x,y,w0,h0,flags(f)) end
function lcd.drawPoint(x,y,f) emit("drawPoint",x,y,flags(f)) end
function lcd.drawCircle(x,y,r,f) emit("drawCircle",x,y,r,flags(f)) end
function lcd.drawFilledCircle(x,y,r,f) emit("drawFilledCircle",x,y,r,flags(f)) end
function lcd.drawTriangle(x,y,x2,y2,x3,y3,f) emit("drawTriangle",x,y,x2,y2,x3,y3,flags(f)) end
function lcd.drawFilledTriangle(x,y,x2,y2,x3,y3,f) emit("drawFilledTriangle",x,y,x2,y2,x3,y3,flags(f)) end
function lcd.drawGauge(x,y,gw,gh,value,total,f)
  lcd.drawRectangle(x,y,gw,gh,f)
  if total>0 then lcd.drawFilledRectangle(x+1,y+1,floor((gw-2)*max(0,min(1,value/total))),gh-2,f) end
end
function lcd.refresh() end
function lcd.lock() end

local script,widget,kind
return function(entry,eventName,touch,inputs,time)
  clock,values = floor(time),{}
  for name,value in pairs(inputs) do
    local key=tostr(name):lower()
    values[key]=value
    if not ids[key] then names[#names+1]=key; ids[key]=#names end
  end
  if entry then
    script=entry()
    if kindof(script)~="table" then
      if script~=nil then log(script) end
      return "Script",true
    elseif kindof(script.run)=="function" then
      kind="Tool"
      if script.init then script.init() end
    elseif kindof(script.create)=="function" and kindof(script.refresh)=="function" then
      kind="Widget"
      local options={}
      for _,option in ipairs(script.options or {}) do options[option[1]]=option[3] end
      widget=script.create({x=0,y=0,w=w,h=h},options)
    else
      raise("Expected a tool with run(event, touch), or a widget with create and refresh.",0)
    end
  end
  local event=events[eventName] or 0
  if kind=="Widget" then
    script.refresh(widget,event,touch)
    return kind,false
  end
  local result=script.run(event,touch)
  if kindof(result)=="string" then raise("Launching another script is unavailable in the preview.",0) end
  return kind,result~=nil and result~=0
end
