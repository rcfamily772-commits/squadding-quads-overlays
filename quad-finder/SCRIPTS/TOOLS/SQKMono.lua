local toolName = "TNS|SQ Karen Mono|TNE"
-- Squadding Quads / Quad Finder / Angry Karen 1.5. EdgeTX 128x64 or 212x64.
-- Disarm before use. Select with wheel or +/- then ENTER. EXIT goes back.
-- Independent implementation. Concept credit: Kraken Finder by KrakenFPVRC.
local W, H = LCD_W, LCD_H
local floor, min, max, abs = math.floor, math.min, math.max, math.abs
if H~=64 or (W~=128 and W~=212) then
  return {run=function(e)
    lcd.clear()
    lcd.drawText(2,2,"SQ Karen Mono: use 128x64 or 212x64")
    lcd.drawText(2,24,"Colour radio? Use SQKaren.lua")
    return e==EVT_VIRTUAL_EXIT and 1 or 0
  end}
end
local wide=W==212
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
-- A full-size mono glyph needs at most six pixels. Each line has 21 or 35 cells.
local text=lcd.drawText
local function centred(y,str,flag)
  text(floor(W/2),y,str,CENTER+(flag or 0))
end
local function header(now)
  lcd.clear()
  text(1,0,"SQ",INVERS)
  text(16,0,s.mode=="info" and "v1.5" or (wide and "ANGRY KAREN" or "KAREN"))
  text(wide and 113 or 59,0,s.source or "----")
  text(W-1,0,clock((s.finish or now)-s.start),RIGHT)
  lcd.drawFilledRectangle(0,8,W,1)
end
local hints={
  WALK="Walk, mate!", NEAR="Beat Karen!", AHEAD="Beat Karen!",
  ["FWD R"]="Right, quick!", RIGHT="Right, quick!", ["BACK R"]="Back right!",
  ["FWD L"]="Left, quick!", LEFT="Left, quick!", ["BACK L"]="Back left!", BEHIND="Turn, quick!",
  ["NO SENSOR"]="Scan model sensors", ["NO DATA"]="Waiting for data",
  ["UPDATE EDGETX"]="Needs fresh RSSI", ["NO LINK"]="Check telemetry",
  ["LINK LOST"]="Retrace your steps", ["NEW BASE"]="Mark again",
  SAMPLING="Hold still. Karen!"
}
-- Keep space for +/-125 dB. No scrolling needed on the Boxer or Pocket.
local banter=wide and {
  WARMER={"Closer. So is Karen!","Karen's gaining!","Quick! She's seen you!"},
  STRONG={"Karen's on your tail!","Beat Karen to it!","Check the hedge!","Karen's got a net!"},
  COLDER={"Wrong way! Go back!","That's Karen's car!","U-turn! Her house!"},
  WEAK={"Nowhere near it!","Wrong field, Sherlock?","Even Karen's lost you."},
  STEADY={"Pick a line. Karen has.","Still here? Karen went!","Mark it. Quick!"}
} or {
  WARMER={"So is Karen!","Keep going!","She's gaining"},
  STRONG={"Beat Karen!","Move faster!","She's here!","Hedge check!"},
  COLDER={"Wrong way!","Go back!","Karen leads!"},
  WEAK={"Miles off!","Wrong field?","Karen's ahead"},
  STEADY={"New line!","Still here?","Mark it!"}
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
local function scan(now)
  local key=status(now)
  local hint=lineFor(key,now) or hints[key]
  if s.level and key=="SAMPLING" then hint="Walk. Act natural." end
  local large=wide and DBLSIZE or MIDSIZE
  text(1,wide and 9 or 10,key,(wide or #key<=8) and large or 0)
  text(W-1,wide and 10 or 12,(s.level or "--").." dBm",RIGHT+(wide and MIDSIZE or 0))
  local cueY=wide and 25 or 24
  text(1,cueY,hint)
  if s.delta then text(W-1,cueY,(wide and "3s " or "")..signed(s.delta).." dB",RIGHT) end
  if s.count>0 then
    local k,tag,dist=guide(now)
    if k then pointer(5,38,5,k) end
    local left=0
    if tag then
      local word=dist and ("GPS "..dist) or tag
      text(13,35,word)
      left=16+#word*6
    end
    local full=wide and 10 or 12
    for i=1,s.count do
      local h=1+floor((full-1)*min(1,max(0,(past(i-1)+115)/75)))
      local x=left+floor((N-i)*(W-left)/N)
      local span=floor((N-i+1)*(W-left)/N)+left-x
      lcd.drawFilledRectangle(x,44-h,max(1,span-1),h)
    end
  elseif s.last and key=="LINK LOST" then
    centred(35,"Last "..clock(now-s.last).." ago")
  else
    lcd.drawFilledRectangle(0,42,W,1)
  end
  local ref="No mark"
  if s.mark then
    local d=s.level and (signed(s.level-s.mark).."dB") or "--"
    ref=wide and ("Mark "..s.mark.." / "..d) or ("Mark "..d)
  end
  text(1,45,"Best "..(s.peak or "--"))
  text(W-1,45,ref,RIGHT)
end
local function detail(now)
  if s.mode=="info" then
    centred(10,s.lat and ("Last GPS "..clock(now-s.when).." ago") or "No GPS this session")
    centred(19,s.lat and ("Lat "..s.lat) or "GPS optional")
    centred(28,s.lon and ("Lon "..s.lon) or "6+ sats for capture")
    centred(37,"Gaps "..min(s.gaps,9999).." / Lost "..min(s.losses,9999))
    centred(46,s.mark and ("Mark "..s.mark.." dBm") or "Keep disarmed")
  elseif s.mode=="ask" then
    centred(12,"Quad in sight?",MIDSIZE)
    centred(29,"Confirm by sight")
    centred(41,"Keep disarmed")
  else
    centred(11,"QUAD FOUND",MIDSIZE)
    centred(26,"You beat Karen!")
    centred(35,"Time "..clock(s.finish-s.start))
    centred(44,s.peak and ("Best "..s.peak.." dBm") or "Recovered by sight")
  end
end
local options = {
  scan={"MARK","MUTE","INFO","FOUND"}, info={"BACK"},
  ask={"BACK","YES, FOUND"}, done={"NEW SEARCH","EXIT"}
}
local function buttons()
  local set=options[s.mode]
  lcd.drawFilledRectangle(0,54,W,1)
  for i,t in ipairs(set) do
    if s.mode=="scan" and i==2 and s.muted then t="SOUND" end
    text(floor((i-0.5)*W/#set),56,t,CENTER+(s.selected==i and INVERS or 0))
  end
end
local function mode(name)
  s.mode,s.selected=name,1
end
local function run(event)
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
