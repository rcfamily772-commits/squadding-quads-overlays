local toolName = "TNS|SQ Angry Karen|TNE"
-- Squadding Quads / Quad Finder / Angry Karen 1.5. Colour EdgeTX Tools script.
-- Disarm before starting. RF trend or walking-relative dual GPS.
-- Independent implementation. Concept credit: Kraken Finder by KrakenFPVRC.
-- No writes, MSP commands, extra files or background scripts.
-- Touch a button, or select with the wheel/+/- and press ENTER. EXIT goes back.

local W, H = LCD_W, LCD_H
local floor, min, max, abs = math.floor, math.min, math.max, math.abs
if H <= 64 or not lcd.RGB or not lcd.sizeText then
  return {run=function(e)
    lcd.clear()
    lcd.drawText(1,2,"SQ ANGRY KAREN")
    lcd.drawText(1,18,"Use SQKMono.lua")
    return e==EVT_VIRTUAL_EXIT and 1 or 0
  end}
end
local compact, tall, large = W < 400, H > W, W >= 700
local bg, panel, line = lcd.RGB(25,14,26), lcd.RGB(54,24,41), lcd.RGB(95,50,63)
local ink, grey, amber = lcd.RGB(255,245,222), lcd.RGB(218,192,200), lcd.RGB(255,190,91)
local mint, ice, red = lcd.RGB(104,235,172), lcd.RGB(103,198,255), lcd.RGB(255,111,92)
local small = large and MIDSIZE or (compact and SMLSIZE or 0)
local middle = large and DBLSIZE or (compact and 0 or MIDSIZE)
local big = (W >= 480 or tall) and XXLSIZE or DBLSIZE
local sizes = {SMLSIZE, 0, MIDSIZE, DBLSIZE, XXLSIZE}
local STEP, N = 20, 36  -- 5 Hz, about 7.2 seconds drawn, in 10 ms ticks
local GAP, RETRY = 60, 4  -- expire 600 ms after last good data, retry after 40 ms
local sensors, s
local function signed(n)
  return (n > 0 and "+" or "") .. n
end
local function clock(t)
  local sec = floor(max(0,t)/100)
  return string.format("%02d:%02d",floor(sec/60),sec%60)
end

-- A quad's home point and Hdg are NOT the pilot's current position/course.
-- Only a second, independent GPS on the radio can enable turn directions.
local sectors={"AHEAD","FWD R","RIGHT","BACK R","BEHIND","BACK L","LEFT","FWD L"}
local function valid(p,n)
  return type(n)=="number" and n>=6 and n<=100 and type(p)=="table" and
    type(p.lat)=="number" and type(p.lon)=="number" and
    abs(p.lat)<=90 and abs(p.lon)<=180 and (p.lat~=0 or p.lon~=0)
end
local function offset(a,b)
  -- Local tangent plane, metres. Subtract first on radios using float32.
  local lon=b.lon-a.lon
  if lon>180 then lon=lon-360 elseif lon< -180 then lon=lon+360 end
  local x=lon*111195.0*math.cos((a.lat+b.lat)*0.00872664626)
  local y=(b.lat-a.lat)*111195.0
  return x,y,math.sqrt(x*x+y*y)
end
local function resetWalk()
  s.track,s.goal,s.range,s.sector,s.angle,s.near=nil,nil,nil,nil,nil,nil
end
-- Preserve the mark and peak across brief outages, never the previous arrow.
local function clearWindow()
  resetWalk()
  s.vote,s.rf=0,0
  s.raw1, s.raw2, s.avg, s.level, s.delta = nil,nil,nil,nil,nil
  s.trend, s.count, s.head, s.trace = 0,0,0,{}
end
local function start(now, muted)
  s = {mode="scan", selected=1, start=now, tick=now-STEP,
       gaps=0, losses=0, nextTone=now, muted=muted, lastGPS=now-100, reason="NO LINK"}
  clearWindow()
end
local function init()
  sensors = {}
  if getSourceValue then
    for _,name in ipairs({"TRSS","1RSS","2RSS","TQly","TPWR","GPS","Sats"}) do
      local field = getFieldInfo(name)
      if field then sensors[name] = field.id end
    end
  end
  start(getTime(),false)
end
local function fresh(name)
  if sensors[name] then
    local v, current, recent = getSourceValue(sensors[name])
    if current and recent then return v end
  end
end
local function signal(name)
  local r = fresh(name)
  -- Some profiles give a magnitude. Reject zero and out-of-range sentinels.
  if type(r) == "number" and abs(r) >= 2 and abs(r) <= 127 then return -abs(r) end
end
local function readLink(now)
  if not getSourceValue then return nil,"UPDATE EDGETX" end
  if not sensors.TRSS and not sensors["1RSS"] and not sensors["2RSS"] then
    return nil,"NO SENSOR"
  end
  if getRSSI() <= 0 then return nil,"NO LINK" end
  if sensors.TQly then
    local q = fresh("TQly")
    if type(q) ~= "number" then return nil,"NO DATA" end
    if q <= 0 then return nil,"LINK LOST" end
  end
  local t = signal("TRSS")
  if t then return t,"TRSS" end
  -- A late report should not cost a mark by switching sensors or antennas.
  local wait = s.last and now-s.last < GAP
  if wait and s.source=="TRSS" then return nil,"NO DATA" end
  local a,b = signal("1RSS"), signal("2RSS")
  if wait and ((s.source=="1RSS" and not a) or (s.source=="2RSS" and not b)) then
    return nil,"NO DATA"
  end
  if not a and not b then return nil,"NO DATA" end
  -- Stay on the same antenna while it works. Never blend antennas.
  if a and (s.source=="1RSS" or not b or (s.source~="2RSS" and a>=b)) then
    return a,"1RSS"
  end
  return b,"2RSS"
end
local function walk(now,tx,quad)
  -- Ten roughly one-second snapshots. A frozen fix cannot renew a heading.
  local t=s.track
  if not t then t={} s.track=t end
  local prev=t[1]
  if prev then
    local _,_,jump=offset(prev,tx)
    if jump>5 or now-prev.time>180 then resetWalk() return end
  end
  if not prev or now-prev.time>=100 then
    for i=10,2,-1 do t[i]=t[i-1] end
    t[1]={lat=tx.lat,lon=tx.lon,time=now}
  end
  -- Do not direct a search to an isolated jump in the model position.
  if s.goal then
    local _,_,jump=offset(s.goal,quad)
    if jump>12 then resetWalk() return end
  end
  s.goal=quad
  local east,north,distance=offset(tx,quad)
  if distance>50000 then resetWalk() return end
  s.range=floor(distance+.5)
  s.near=distance<10 or (s.near and distance<13)
  local last=s.sector
  s.sector,s.angle=nil,nil
  if s.near then return end
  -- Use the shortest recent baseline >=6 m with a plausible walking speed.
  -- Check its direction against the last ~2 seconds to reject stops/turns.
  local recentX,recentY,recent
  -- Fit the course through the intermediate positions too. Include the
  -- current radio as (0,0) at age zero, avoiding large absolute float values.
  local n,sum,sx,sy,ex,ny=1,0,0,0,0,0
  for i=1,#t do
    local age=now-t[i].time
    if age>=60 and age<=1000 then
      local x,y,d=offset(t[i],tx)
      n,sum=n+1,sum+age
      sx,sy=sx+x,sy+y
      ex,ny=ex+age*x,ny+age*y
      if not recent and age>=200 then
        recentX,recentY,recent=x,y,d
        if d<1.1 then return end
      end
      if d>=6 and age>=300 then
        if d>age*.032 or (x*recentX+y*recentY)<.8*d*recent then return end
        x,y=ex-sx*sum/n,ny-sy*sum/n
        if x*recentX+y*recentY<=0 then return end
        -- Signed angle from the walking line to the target, clockwise positive.
        local a=math.atan(y*east-x*north,x*east+y*north)
        local u=a*(4/math.pi)
        local k=floor(u+.5)%8
        if last and abs((u-last+4)%8-4)<.60 then k=last end
        s.sector,s.angle=k,a
        return
      end
    end
  end
end
local function gps(now)
  if not sensors.GPS or not sensors.Sats then return end
  local p,pc,pf=getSourceValue(sensors.GPS)
  local n,nc,nf=getSourceValue(sensors.Sats)
  if not pc or not nc or (nf and (type(n)~="number" or n<6 or n>100)) then
    resetWalk()
    return
  end
  if s.when and now-s.when>=150 then resetWalk() end
  if not pf or not nf then return end
  if not valid(p,n) then resetWalk() return end
  if now-s.lastGPS<40 then return end
  s.lastGPS=now
  s.lat,s.lon=string.format("%.5f",p.lat),string.format("%.5f",p.lon)
  s.when=now
  if not getTxGPS then resetWalk() return end
  local tx=getTxGPS()
  if type(tx)~="table" or tx.fix~=true or not valid(tx,tx.numsat)
    or (type(tx.hdop)=="number" and tx.hdop>250) then
    resetWalk()
    return
  end
  walk(now,tx,p)
end
local function past(k)
  return s.trace[(s.head-1-k)%N+1]
end
-- Confirm a short, clear trend or slower progress across six one-second
-- averages. The latter fits a line to the averages and checks both ends.
local function confirmRF(d)
  local sign=s.trend
  local recent=past(0)-past(5)
  local travel=0
  for k=0,14 do travel=travel+abs(past(k)-past(k+1)) end
  if sign*recent<-.7 or abs(d)*1.7+1<travel then sign=0 end
  if s.count>=30 and abs(d)>1 then
    local gain,old,new,first,prev=0,0,0,0,0
    for j=0,5 do
      local k=j*5
      local v=(past(k)+past(k+1)+past(k+2)+past(k+3)+past(k+4))*.2
      gain=gain+(5-2*j)*v
      if j==0 then first=v elseif j==2 then new=first-v
      elseif j==3 then prev=v elseif j==5 then old=prev-v end
    end
    -- Slope times 5 s is gain/7. Require agreement with the latest window.
    local dir=gain>0 and 1 or -1
    if dir*d>1 and abs(gain)>=25 and min(dir*new,dir*old)>.5
      and travel<abs(gain)*.30+1 and dir*recent>=-1.2 then sign=dir end
  end
  if sign==0 or s.vote*sign<=0 then s.vote,s.rf=0,0 end
  s.vote=sign*min(3,abs(s.vote)+1)
  if abs(s.vote)==3 then s.rf=sign end
end
local function sample(now)
  if now-s.tick < STEP then return end
  local age = s.last and now-s.last
  if s.retry and now<s.retry and age<GAP then return end
  local v,src = readLink(now)
  -- EdgeTX can drop isFresh between ELRS handset reports (typically 240 ms).
  -- Retry the same slot. Never feed old dBm into the filter or renew s.last.
  -- Explicit stream loss and a reported zero TQly always bypass this grace.
  if not v and src=="NO DATA" and s.raw1 and age<GAP then
    s.retry=now+RETRY
    return
  end
  if now-s.tick >= 2*STEP then s.tick=now else s.tick=s.tick+STEP end
  if s.retry and v and age<GAP then s.gaps=s.gaps+1 end
  s.retry=nil
  if not v then
    if s.raw1 then
      s.losses=s.losses+1
      clearWindow()
    end
    s.reason = src
    if s.last and (src=="NO LINK" or src=="NO DATA") then s.reason="LINK LOST" end
    return
  end
  if s.raw1 and age>=GAP then clearWindow() end  -- long pause between run calls
  local power
  if src~="TRSS" then
    power=fresh("TPWR")
    if power then s.powerTime=now
    elseif src==s.source and s.powerTime and now-s.powerTime<GAP then power=s.power end
  end
  if src~=s.source or power~=s.power then
    if s.source then s.resetUntil=now+250 end
    s.peak,s.mark=nil,nil
    clearWindow()
  end
  s.source,s.power,s.last=src,power,now
  gps(now)
  local b,c=s.raw1,s.raw2
  s.raw1,s.raw2=v,b
  s.reason="SAMPLING"
  if not c then return end
  -- Reject isolated spikes before smoothing. Only filtered values set peaks.
  local mid = v+b+c-min(v,b,c)-max(v,b,c)
  s.avg = s.avg and (s.avg*0.60 + mid*0.40) or mid
  s.level = floor(s.avg+0.5)
  s.peak = max(s.peak or s.level,s.level)
  s.head,s.count = s.head%N+1,min(N,s.count+1)
  s.trace[s.head] = s.avg
  if s.count>=18 then
    -- Window centres are about 3 seconds apart at the target cadence.
    local d = (past(0)+past(1)+past(2)-past(15)-past(16)-past(17))/3
    s.delta = floor(d+0.5)
    if d>=4 then s.trend=1
    elseif d<=-4 then s.trend=-1
    elseif (s.trend==1 and d<2) or (s.trend==-1 and d>-2) then s.trend=0 end
    confirmRF(d)
  end
  if not s.muted and s.mode=="scan" and now>=s.nextTone and playTone then
    local k = min(1,max(0,(s.avg+110)/65))
    playTone(floor(430+1270*k),55,0,0)
    s.nextTone = now+floor(18+128*(1-k))
  end
end

local function status(now)
  if not s.level then return s.reason end
  if s.resetUntil and now<s.resetUntil then return "NEW BASE" end
  if s.range then return s.near and "NEAR" or (s.sector and sectors[s.sector+1] or "WALK") end
  if s.rf<0 then return "COLDER" end
  if s.level>=-55 then return "STRONG" end
  if s.rf>0 then return "WARMER" end
  if not s.delta then return "SAMPLING" end
  if s.level<=-92 then return "WEAK" end
  return "STEADY"
end
-- Sector 0 is straight up. Hardware-independent pixels for small displays.
local function pointer(x,y,r,k,c)
  local sx=k>=5 and -1 or 1
  local sy=(k>=3 and k<=5) and -1 or 1
  local bar=lcd.drawFilledRectangle
  local a=max(1,floor(r*.24))
  if k%2==0 then
    if k%4==0 then
      for i=0,r do bar(x-i,y+sy*(i-r),2*i+1,1,c) end
      bar(x-a,sy==1 and y+1 or y-r,2*a+1,r,c)
    else
      for i=0,r do bar(x+sx*(r-i),y-i,1,2*i+1,c) end
      bar(sx==1 and x-r or x+1,y-a,r,2*a+1,c)
    end
  else
    -- Diagonal triangle with a stepped shaft. Use disjoint runs on mono LCDs.
    local tip=floor(.86*r+.5)
    for i=-tip,tip do
      local lo,hi=max(-tip,i-a),min(tip,i+a)
      if hi< -i-1 then
        bar(x+(sx==1 and lo or -hi),y-sy*i,hi-lo+1,1,c)
        lo=-i
      else lo=min(lo,-i) end
      bar(x+(sx==1 and lo or -tip),y-sy*i,tip-lo+1,1,c)
    end
  end
end
local function guide(now)
  if not s.level or (s.resetUntil and now<s.resetUntil) then return end
  if s.range then
    return s.sector,"GPS",s.range.."m"
  end
  if s.rf>0 then return 0,"RF AHEAD" end
  if s.rf<0 then return 4,"RF BACK" end
  return nil,"RF SCAN"
end
-- End of shared telemetry
-- Keep technical messages plain. The short form covers small or wide-font radios.
local warnings={
  WALK={"Walk 6m+. Act natural!",amber},NEAR={"Look! Beat Karen to it!",amber},
  AHEAD={"Straight on! Beat Karen!",mint},BEHIND={"U-turn! Karen's gaining!",ice},
  ["FWD R"]={"Bear right. Lose Karen!",mint},["FWD L"]={"Bear left. Lose Karen!",mint},
  LEFT={"Left! She's on your tail!",ice},RIGHT={"Right! She's gaining!",ice},
  ["BACK R"]={"Back right! Beat Karen!",ice},["BACK L"]={"Back left! Beat Karen!",ice},
  ["NO SENSOR"]={"Discover sensors",amber},
  ["UPDATE EDGETX"]={"Needs getSourceValue",amber},
  ["LINK LOST"]={"Back to last good spot",red},
  ["NO DATA"]={"Waiting for signal",ice},
  ["NO LINK"]={"Check RX and telemetry",ice},
  ["NEW BASE"]={"Power or source changed",amber}
}
local colours={COLDER=ice,STRONG=amber,WARMER=mint,WEAK=ice,SAMPLING=amber,STEADY=ink}
local banter={
  WARMER={
    {"You're closer. So is Karen!", "Closer. So is Karen!"},
    {"Move faster! She's gaining!", "Karen's gaining!"},
    {"Quick! She's seen you!", "She's seen you!"}
  },
  STRONG={
    {"Karen's on your tail. Move!", "Karen's on your tail!"},
    {"Quick! Beat her to it!", "Beat Karen to it!"},
    {"Check that hedge. She is!", "Check the hedge!"},
    {"Angry Karen's got a net!", "Karen's got a net!"}
  },
  COLDER={
    {"Wrong way! Karen's winning!", "Wrong way, mate!"},
    {"Go back! That's Karen's car!", "That's Karen's car!"},
    {"U-turn! That's her house!", "That's her house!"}
  },
  WEAK={
    {"You're nowhere near it!", "Nowhere near it!"},
    {"Wrong field, Sherlock?", "Wrong field?"},
    {"Even Karen's lost you.", "Karen's lost you."}
  },
  STEADY={
    {"Pick a line. Karen has.", "Karen's on the move!"},
    {"Still here? Karen isn't!", "Still here, mate?"},
    {"Mark it. She's got a pen.", "Mark it. Quick!"}
  },
  SAMPLING={{"Walk. Act natural.", "Act natural!"}}
}
-- Rotate only while searching. Each status has its own place in the list.
local function lineFor(key,now)
  local lines=banter[key]
  if not lines then
    s.cueKey=nil
    return
  end
  if key~=s.cueKey or now>=s.nextLine then
    s.cueKey,s.nextLine=key,now+500
    s[key]=(s[key] or 0)%#lines+1
  end
  return lines[s[key]]
end
local function cue(now)
  local key=status(now)
  local words=lineFor(key,now)
  if not words then return key,warnings[key][1],warnings[key][2] end
  if key=="SAMPLING" and not s.level then return key,"Hold still. She's looking!",amber end
  -- Prefer the full punchline if the radio can show it without tiny lettering.
  local hint=words[1]
  if lcd.sizeText(hint,0)>(W-2*floor(W/32))*.77 then hint=words[2] end
  return key,hint,colours[key]
end

-- Fit text to each radio's actual font metrics, including portrait screens.
local function rect(x,y,w,h,c)
  lcd.drawFilledRectangle(floor(x),floor(y),floor(w),floor(h),c)
end
local function label(x,y,w,h,t,font,c,align)
  local tw,th = lcd.sizeText(t,font)
  if tw>w or th>h then
    for i=#sizes,1,-1 do
      font=sizes[i]
      tw,th=lcd.sizeText(t,font)
      if tw<=w and th<=h then break end
    end
  end
  if align==1 then x=x+(w-tw)/2 elseif align==2 then x=x+w-tw end
  lcd.drawText(floor(x),floor(y+(h-th)/2),t,font+c)
end
local pad=floor(W/32)
local top=floor(H*0.14)
local feet=floor(H*0.815)
local area=feet-top
local function header(now)
  lcd.clear(bg)
  rect(0,0,W,top,panel)
  rect(0,0,top+6,top,amber)
  label(0,0,top+6,top,"SQ",large and DBLSIZE or MIDSIZE,bg,1)
  label(top+pad+6,0,W*.54-top-pad,top,"ANGRY KAREN",middle,ink)
  label(W*.55,0,W*.21,top,s.source or "----",small,not s.level and grey or (s.source=="TRSS" and mint or amber),1)
  label(W*.76,0,W*.24-pad,top,clock((s.finish or now)-s.start),small,ink,2)
end
-- Native colour screens can rotate the pointer to the actual GPS angle.
-- Three filled triangles form a head and a rectangular shaft.
local function compass(x,y,r,angle,c)
  local draw=lcd.drawFilledTriangle
  local u,v=math.sin(angle)*r,-math.cos(angle)*r
  local function point(along,across)
    return floor(x+u*along-v*across+.5),floor(y+v*along+u*across+.5)
  end
  local a,b=point(1,0)
  local g,h=point(0,.92)
  local i,j=point(0,-.92)
  draw(a,b,g,h,i,j,c)
  local p,q=point(.1,-.24)
  local m,n=point(.1,.24)
  local o,z=point(-.94,.24)
  local w,t=point(-.94,-.24)
  draw(p,q,m,n,o,z,c)
  draw(p,q,o,z,w,t,c)
end
local function indicator(now,col)
  local k,tag,dist=guide(now)
  if not tag then return pad end
  local r=floor(area*.13)
  local x,y=pad+r,floor(top+area*.645)
  local topY=floor(top+area*.50)
  local block=2*(y-topY)
  local textX=x+r+6
  local w=max(compact and 74 or 88,floor((W-2*pad)*.21))
  if k then
    if dist and lcd.drawFilledTriangle then compass(x,y,r,s.angle,col)
    else pointer(x,y,r,k,col) end
  else
    textX=pad+r
  end
  if dist then
    label(textX,topY,w,block/2,"GPS",small,ice,1)
    label(textX,y,w,block/2,dist,middle,ink,1)
  else
    label(textX,topY,w,block,tag,small,k and col or grey,1)
  end
  return x+r+6+w+pad
end
local function scan(now)
  local status,hint,col = cue(now)
  local numbers = s.level and (s.level.." dBm") or "-- dBm"
  local center = top+area*.33
  local width = W-2*pad
  if tall then
    label(pad,top,width,area*.2,status,big,col,1)
    label(pad,top+area*.2,width,area*.13,numbers,DBLSIZE,ink,1)
  else
    label(pad,top,width*.60,area*.33,status,big,col)
    label(pad+width*.60,top,width*.40,area*.33,numbers,large and XXLSIZE or DBLSIZE,ink,2)
  end
  label(pad,center,width*.77,area*.17,hint,middle,ink)
  local delta=s.delta and (signed(s.delta).." dB") or ""
  label(pad+width*.77,center,width*.23,area*.17,large and (s.muted and "MUTED" or "SOUND ON") or delta,small,col,2)
  local base = floor(top+area*.79)
  local leftEdge=indicator(now,col)
  local slot = (W-pad-leftEdge)/N
  for i=1,N do
    local x=leftEdge+(N-i)*slot
    local v=i<=s.count and past(i-1)
    local h=v and floor(3+area*.23*min(1,max(0,(v+115)/75))) or 2
    rect(x,base-h,max(2,slot-2),h,v and col or line)
  end
  local left = s.peak and ("Best "..s.peak.." dBm") or "Best --"
  local right = s.mark and ("Mark "..s.mark.."  /  "..(s.level and signed(s.level-s.mark).." dB" or "--")) or "No mark"
  if not s.level and s.last and s.reason~="SAMPLING" then right="Last "..clock(now-s.last).." ago" end
  if large then
    label(pad+width*.34,base,width*.32,feet-base,"3s trend  "..(delta~="" and delta or "--"),small,ink,1)
    label(pad,base,width*.34,feet-base,left,small,grey)
    label(pad+width*.66,base,width*.34,feet-base,right,small,s.mark and amber or grey,2)
    return
  end
  label(pad,base,width*.45,feet-base,left,small,grey)
  label(pad+width*.45,base,width*.55,feet-base,right,small,s.mark and amber or grey,2)
end
local function row(i,t,c,font)
  label(pad,top+(i-1)*area/5,W-pad*2,area/5,t,font or middle,c or ink,1)
end
local function detail(now)
  if s.mode=="info" then
    local src = "Waiting for RSSI"
    if s.source=="TRSS" then src="TRSS / Downlink"
    elseif s.source then src=s.source.." / Uplink: power varies" end
    row(1,src,amber)
    row(2,s.lat and ("Last GPS / "..clock(now-s.when).." ago") or "No GPS this session",grey,small)
    row(3,s.lat and (s.lat..", "..s.lon) or "GPS optional / 6+ sats",ink,middle)
    row(4,"v1.5  /  Gaps "..s.gaps.."  /  Lost "..s.losses,grey,small)
    row(5,s.range and "GPS / Relative to your walk" or "RF / Follow a rising signal",ink,small)
  elseif s.mode=="ask" then
    row(2,"Quad in sight?",amber,DBLSIZE)
    row(3,"Beat Karen to it?")
    row(4,"Keep the quad disarmed.",grey,small)
  else
    row(1,"QUAD FOUND",mint,DBLSIZE)
    row(2,"You beat Angry Karen!",ink)
    row(3,"Karen's reporting the hedge.",amber,small)
    row(4,"Search time  "..clock(s.finish-s.start),ink,middle)
    row(5,s.peak and ("Best  "..s.peak.." dBm") or "Recovered by sight",grey,small)
  end
end
local options = {
  scan={"MARK","MUTE","INFO","FOUND"}, info={"BACK"},
  ask={"BACK","YES, FOUND"}, done={"NEW SEARCH","EXIT"}
}
local function buttons()
  local set=options[s.mode]
  local step=W/#set
  for i,t in ipairs(set) do
    if s.mode=="scan" and i==2 and s.muted then t="SOUND" end
    local sel=s.selected==i
    local x=(i-1)*step
    rect(x+2,feet,step-4,H-feet-2,sel and amber or panel)
    label(x+3,feet,step-6,H-feet-2,t,middle,sel and bg or ink,1)
  end
end
local function mode(name)
  s.mode,s.selected=name,1
end
local function run(event,touch)
  local now=getTime()
  if event==EVT_VIRTUAL_EXIT then
    if s.mode=="scan" or s.mode=="done" then return 1 end
    mode("scan")
  end
  if s.mode~="done" then sample(now) end
  local n=#options[s.mode]
  local pick
  if event and (event==EVT_VIRTUAL_NEXT or event==EVT_VIRTUAL_INC) then s.selected=s.selected%n+1
  elseif event and (event==EVT_VIRTUAL_PREV or event==EVT_VIRTUAL_DEC) then s.selected=(s.selected-2)%n+1
  elseif event==EVT_VIRTUAL_ENTER then pick=s.selected
  elseif EVT_TOUCH_TAP and event==EVT_TOUCH_TAP and touch and touch.x and touch.y
    and touch.y>=feet and touch.y<H and touch.x>=0 and touch.x<W then
    pick=1+floor(touch.x*n/W)
  end
  if pick then
    if s.mode=="scan" then
      if pick==1 and s.level and not s.retry then s.mark=s.level
      elseif pick==2 then s.muted=not s.muted
      elseif pick==3 then mode("info")
      elseif pick==4 then mode("ask") end
    elseif s.mode=="info" or (s.mode=="ask" and pick==1) then mode("scan")
    elseif s.mode=="ask" then
      s.finish=now
      mode("done")
      if not s.muted and playTone then playTone(1300,140,0,0) end
    elseif pick==1 then start(now,s.muted)
    else return 1 end
  end
  header(now)
  if s.mode=="scan" then scan(now) else detail(now) end
  buttons()
  return 0
end
return {init=init, run=run}
