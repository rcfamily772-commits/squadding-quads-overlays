'use strict';
const examples = {
monitor:['LinkMonitor.lua',`-- Vary RSSI and RQly under Inputs.
local function run(event)
  if event == EVT_VIRTUAL_EXIT then return 2 end

  local quality = getValue("RQly")
  local rssi = getValue("RSSI")
  local w, h = LCD_W, LCD_H
  local mono = h <= 64
  local margin = mono and 4 or 18
  local ink = quality < 75 and ORANGE or
              lcd.RGB(110, 231, 182)

  lcd.clear()
  lcd.drawText(margin, margin, "LINK MONITOR",
               mono and SMLSIZE or MIDSIZE)
  lcd.drawText(margin, math.floor(h * 0.31),
               "LQ " .. quality .. "%",
               (mono and DBLSIZE or XXLSIZE) + ink)
  lcd.drawGauge(margin, math.floor(h * 0.58),
                w - margin * 2, mono and 7 or 18,
                quality, 100, ink)
  lcd.drawText(margin, math.floor(h * 0.78),
               "RSSI  " .. rssi .. " dBm",
               mono and SMLSIZE or MIDSIZE)
  return 0
end

return {run = run}
`],
buttons:['ButtonCheck.lua',`-- Press a key or tap the display.
local last = "Ready"
local events = {
  [EVT_VIRTUAL_NEXT] = "Next",
  [EVT_VIRTUAL_PREV] = "Previous",
  [EVT_VIRTUAL_ENTER] = "Enter",
  [EVT_VIRTUAL_NEXT_PAGE] = "Page",
  [EVT_VIRTUAL_PREV_PAGE] = "Previous page"
}

local function run(event, touch)
  if event == EVT_VIRTUAL_EXIT then return 2 end
  if event == EVT_TOUCH_TAP and touch then
    last = touch.x .. ", " .. touch.y
    print("Tap", last)
  elseif events[event] then
    last = events[event]
    print("Button", last)
  end
  lcd.clear()
  local x = math.floor(LCD_W / 2)
  local size = LCD_H <= 64 and SMLSIZE or MIDSIZE
  lcd.drawText(x, 8, "BUTTON CHECK", CENTER + size)
  lcd.drawText(x, math.floor(LCD_H / 2), last,
               CENTER + size + lcd.RGB(239,203,144))
  return 0
end

return {run = run}
`],
widget:['main.lua',`-- Widget with a full-screen zone.
-- Adjust tx-voltage under Inputs.
local function create(zone, options)
  return {zone = zone}
end

local function refresh(widget, event, touch)
  local z = widget.zone
  local x = math.floor(z.w / 2)
  local small = z.h <= 64
  local volts = getValue("tx-voltage")
  lcd.clear()
  lcd.drawText(x, math.floor(z.h * 0.2),
               "TX BATTERY", CENTER +
               (small and SMLSIZE or MIDSIZE))
  lcd.drawText(x, math.floor(z.h * 0.45),
               string.format("%.1f V", volts),
               CENTER + (small and DBLSIZE or XXLSIZE)
               + lcd.RGB(239, 203, 144))
end

return {name = "Volts", create = create,
        refresh = refresh}
`],
blank:['NewTool.lua',`-- Change the message and press Run.
local function run(event, touch)
  if event == EVT_VIRTUAL_EXIT then return 2 end
  lcd.clear()
  lcd.drawText(6, 8, "Hello, EdgeTX!")
  return 0
end

return {run = run}
`]
};
