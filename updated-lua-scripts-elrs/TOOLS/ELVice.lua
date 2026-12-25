-- TNS|SQ GrandTheftFPV|TNE
-- SQ ExpressLRS v0.1.3 | 25 December 2026 | SPDX-License-Identifier: GPL-3.0
-- Put this file in /SCRIPTS/TOOLS. The optional SQART folder goes alongside it.
-- All code is included here. The program can send live CRSF configuration commands.
-- Squadding Quads and ExpressLRS/Lua contributors. See SQART/LICENSE.txt.
-- Derived from github.com/ExpressLRS/Lua v1.2.0. Local functions replace
-- external imports. Simulator hook removed. SQ UI and radio controls added.
local theme=5

local function make_shim(...)
---------------------------------------------------------------------------
-- B&W Compatibility Layer                                               --
-- B&W radios have no table library.                                     --
---------------------------------------------------------------------------

local shim = {}

if table and table.concat then
  shim.tableConcat = table.concat
else
  shim.tableConcat = function(t, sep, i, j)
    i = i or 1
    j = j or #t
    if i > j then
      return ""
    end
    local r = t[i] or ""
    for k = i + 1, j do
      if sep then
        r = r .. sep
      end
      r = r .. (t[k] or "")
    end
    return r
  end
end

return shim
end

local function make_sensors(...)
---------------------------------------------------------------------------
-- Telemetry Sensor Reader                                               --
---------------------------------------------------------------------------

local Sensors = {}

Sensors._vCache = {}

--- Call on model change: field IDs are per-model sensor slots.
function Sensors.resetCache()
  Sensors._vCache = {}
end

--- Unknown sensors are retried each call until discovered.
function Sensors.getSensorValue(id)
  local cid = Sensors._vCache[id]
  if cid == nil then
    local info = getFieldInfo(id)
    if info == nil then
      return nil
    end
    cid = info.id
    Sensors._vCache[id] = cid
  end
  return getValue(cid)
end

return Sensors
end

local function make_crsf(...)
---------------------------------------------------------------------------
-- CRSF Protocol Singleton                                               --
--                                                                       --
-- Protocol constants, pop/push and       --
-- link-layer decoders. Each script instance has its own frame queue on  --
-- colour radios; B&W radios have one, shared through a log here.        --
-- Consumers drain with CRSF.drain().                                    --
---------------------------------------------------------------------------

local shim = make_shim()
local sensors = make_sensors()

local CRSF = {}

-- ============================================================================
-- Named protocol constants
-- ============================================================================

CRSF.CONST = {
  -- Addresses
  ADDRESS_BROADCAST = 0x00,
  ADDRESS_HANDSET = 0xEA, -- EdgeTX's official handset address
  ADDRESS_RX = 0xEC,
  ADDRESS_TX = 0xEE,

  -- Frame types
  FRAMETYPE_DEVICE_PING = 0x28,
  FRAMETYPE_DEVICE_INFO = 0x29,
  FRAMETYPE_PARAMETER_SETTINGS_ENTRY = 0x2B,
  FRAMETYPE_PARAMETER_READ = 0x2C,
  FRAMETYPE_PARAMETER_WRITE = 0x2D,
  FRAMETYPE_ELRS_STATUS = 0x2E,
  FRAMETYPE_COMMAND = 0x32,
  FRAMETYPE_MSP_REQ = 0x7A,
  FRAMETYPE_MSP_RESP = 0x7B,
  FRAMETYPE_MSP_WRITE = 0x7C,

  -- COMMAND (0x32) subcommands (crsf_command_e / crsf_subcommand_e)
  COMMAND_SUBCMD_RX = 0x10,
  COMMAND_SUBCMD_RX_BIND = 0x01,

  -- Field types (for parsing PARAMETER_SETTINGS_ENTRY responses)
  FIELD_UINT8 = 0,
  FIELD_INT8 = 1,
  FIELD_UINT16 = 2,
  FIELD_INT16 = 3,
  FIELD_UINT32 = 4,
  FIELD_INT32 = 5,
  FIELD_UINT64 = 6,
  FIELD_INT64 = 7,
  FIELD_FLOAT = 8,
  FIELD_TEXT_SELECTION = 9,
  FIELD_STRING = 10,
  FIELD_FOLDER = 11,
  FIELD_INFO = 12,
  FIELD_COMMAND = 13,
  FIELD_VTX = 15,

  -- Command steps (commandStep_e in ExpressLRS CRSFParameters.h)
  CMD_IDLE = 0,
  CMD_CLICK = 1, -- user has clicked the command to execute
  CMD_EXECUTING = 2, -- command is executing
  CMD_ASKCONFIRM = 3, -- command pending user OK
  CMD_CONFIRMED = 4, -- user has confirmed
  CMD_CANCEL = 5, -- user has requested cancel
  CMD_QUERY = 6, -- UI is requesting status update

  -- ELRS identification (serial number field in DEVICE_INFO)
  ELRS_SERIAL_ID = 0x454C5253,

  -- ELRS flags: bits 0-1 are status (connected, status1),
  -- bits 2-4 are warnings (model match, armed, warning1),
  -- bits 5-7 are critical errors (error connected, error baudrate, critical2)
  ELRS_FLAGS_STATUS_MASK = 0x03, -- bits 0-1: status flags only
  ELRS_FLAGS_WARNING_THRESHOLD = 0x1F, -- bits 5+: critical error flags

  -- Folder child list terminator
  FIELD_LIST_END = 0xFF,

  -- Module type for model.getModule() check
  MODULE_TYPE_CROSSFIRE = 5,
}

-- Refreshed each time a drain empties the queue
CRSF.hasTelemetry = false

-- ============================================================================
-- Transport
-- ============================================================================

-- B&W firmware has one queue for every script: consumers read a log of it
-- through their own cursor, new ones from the tail
local SHARED_QUEUE = lvgl == nil
local LOG_MAX = 8 -- frames kept for a consumer that stopped draining
local frameLog = {}
local logHead = 0
local logTail = 1
local cursors = setmetatable({}, { __mode = "k" })

local function pruneLog()
  local oldest = logHead + 1
  for _, nextIdx in pairs(cursors) do
    if nextIdx < oldest then
      oldest = nextIdx
    end
  end
  oldest = math.max(oldest, logHead - LOG_MAX + 1)
  for i = logTail, oldest - 1 do
    frameLog[i] = nil
  end
  logTail = math.max(logTail, oldest)
end

local function sharedPop(consumer)
  local nextIdx = math.max(cursors[consumer] or (logHead + 1), logTail)
  if nextIdx > logHead then
    local command, data = CRSF._popImpl(frameLog)
    if command == nil then
      cursors[consumer] = nextIdx
      return nil
    end
    logHead = logHead + 1
    frameLog[logHead] = { command, data }
  end
  cursors[consumer] = nextIdx + 1
  local frame = frameLog[nextIdx]
  pruneLog()
  -- Copy: decoders convert strings in place
  local data = {}
  for i = 1, #frame[2] do
    data[i] = frame[2][i]
  end
  return frame[1], data
end

--- Pop one frame for consumer.
-- Link state refreshes only on an empty pop, so frames land before the flip.
-- The TX zeroes RQly on disconnect.
function CRSF.pop(consumer)
  local command, data
  if SHARED_QUEUE then
    command, data = sharedPop(consumer)
  else
    command, data = CRSF._popImpl(consumer)
  end
  if command == nil then
    CRSF.hasTelemetry = (CRSF.getSensorValue("RQly") or 0) > 0
  end
  return command, data
end

function CRSF._popImpl(_consumer)
  return crossfireTelemetryPop()
end

--- Calls onFrame(consumer, command, data) for every queued frame,
-- e.g. CRSF.drain(self, self._onFrame).
function CRSF.drain(consumer, onFrame)
  local command, data
  repeat
    command, data = CRSF.pop(consumer)
    if command then
      onFrame(consumer, command, data)
    end
  until command == nil
end

function CRSF.push(command, data)
  return crossfireTelemetryPush(command, data)
end

CRSF.getSensorValue = sensors.getSensorValue

-- Call on model change: sensor IDs are per model
CRSF.resetSensorCache = sensors.resetCache

function CRSF.hasCrsfModule()
  for modIdx = 0, 1 do
    local mod = model.getModule(modIdx)
    if mod and (mod.Type == nil or mod.Type == CRSF.CONST.MODULE_TYPE_CROSSFIRE) then
      return true
    end
  end
  return false
end

-- ============================================================================
-- Shared helpers
-- ============================================================================

--- Read a null-terminated string, converting bytes to chars in place.
-- Safe because each pop returns a fresh table; decode a frame only once.
-- @param data   array of byte values
-- @param off    1-based start offset
-- @return string, nextOffset
local function readString(data, off)
  local startOff = off
  local b = data[off]
  while b and b ~= 0 do
    data[off] = string.char(b)
    off = off + 1
    b = data[off]
  end
  return shim.tableConcat(data, nil, startOff, off - 1), off + 1
end

--- Decode a DEVICE_INFO (0x29) frame.
-- Payload after [dest, src]: name (null-terminated), serial (4B BE),
-- hwVer (4B), swVer (4B, low three bytes are maj.min.rev), fieldCount (1B),
-- parameter protocol version (1B). No address gate: callers gate on the
-- returned id.
-- @param data  array of byte values
-- @return table with id (source address), name, isElrs (true/nil), fieldCount,
--         vMaj, vMin, vRev -- or nil if the frame is shorter than the layout
function CRSF:decodeDeviceInfo(data)
  local id = data[2]
  local name, off = readString(data, 3)
  if data[off + 12] == nil then
    return nil -- shorter than the fixed layout; the caller's ping retries
  end
  local serial = ((data[off] * 256 + data[off + 1]) * 256 + data[off + 2]) * 256 + data[off + 3]
  return {
    id = id,
    name = name,
    isElrs = (serial == CRSF.CONST.ELRS_SERIAL_ID) or nil,
    fieldCount = data[off + 12],
    vMaj = data[off + 9],
    vMin = data[off + 10],
    vRev = data[off + 11],
  }
end

--- Decode an ELRS_STATUS (0x2E) frame (the answer to requestElrsStatus()).
-- No address gate: callers gate on the returned id.
-- @param data  array of byte values
-- @return table with id (source address), lostPackets, receivedPackets, flags
--         (raw byte, for threshold checks), connected / modelMismatch /
--         criticalError (true/nil), warning (always a string, "" when the
--         module sends none) -- or nil if the frame is shorter than the
--         flags byte
function CRSF:decodeElrsStatus(data)
  if data[6] == nil then
    return nil
  end
  local flags = data[6]
  local warning = readString(data, 7)
  return {
    id = data[2],
    lostPackets = data[3],
    receivedPackets = data[4] * 256 + data[5],
    flags = flags,
    connected = bit32.btest(flags, 1) or nil,
    modelMismatch = bit32.btest(flags, 4) or nil,
    criticalError = (flags > CRSF.CONST.ELRS_FLAGS_WARNING_THRESHOLD) or nil,
    warning = warning,
  }
end

--- ELRS 1.x signature: a PARAMETER_WRITE from the TX to the handset.
-- 3.x+ never writes to the handset.
-- @param data  array of byte values
-- @return true when the frame matches the 1.x signature, nil otherwise
function CRSF:isElrsV1Frame(data)
  return (data[1] == CRSF.CONST.ADDRESS_HANDSET and data[2] == CRSF.CONST.ADDRESS_TX) or nil
end

--- Send a DEVICE_PING. A broadcast is also forwarded over the air to the
-- RX; address a device directly unless discovering remote ones.
-- @param dest  CRSF device address (use CRSF.CONST.ADDRESS_*); nil broadcasts
function CRSF:pingDevices(dest)
  CRSF.push(CRSF.CONST.FRAMETYPE_DEVICE_PING, { dest or CRSF.CONST.ADDRESS_BROADCAST, CRSF.CONST.ADDRESS_HANDSET })
end

--- Request ELRS status from the TX module (PARAMETER_WRITE with fieldId=0).
-- The module answers with an ELRS_STATUS frame carrying its warning flags.
function CRSF:requestElrsStatus()
  CRSF.push(CRSF.CONST.FRAMETYPE_PARAMETER_WRITE, { CRSF.CONST.ADDRESS_TX, CRSF.CONST.ADDRESS_HANDSET, 0, 0 })
end

--- Send a COMMAND bind request: to the TX it enters bind mode, to the RX
-- it unbinds the receiver.
-- @param dest  CRSF device address (use CRSF.CONST.ADDRESS_*); nil targets the TX
function CRSF:sendBindCommand(dest)
  CRSF.push(CRSF.CONST.FRAMETYPE_COMMAND, {
    dest or CRSF.CONST.ADDRESS_TX,
    CRSF.CONST.ADDRESS_HANDSET,
    CRSF.CONST.COMMAND_SUBCMD_RX,
    CRSF.CONST.COMMAND_SUBCMD_RX_BIND,
  })
end

return CRSF
end

local function make_crsf_params(...)
---------------------------------------------------------------------------
-- CRSF Parameter Codec                                                  --
--                                                                       --
-- PARAMETER_SETTINGS_ENTRY (0x2B) decoding, chunk reassembly and        --
-- parameter frame encoders. Never mutates frame data: reassemble() may  --
-- hand the caller's frame back as the decode buffer.                    --
--                                                                       --
---------------------------------------------------------------------------

local crsf = ...

local shim = make_shim()

local Params = {}

-- ============================================================================
-- Byte getters
-- ============================================================================

--- Read a big-endian unsigned integer from a byte array.
-- @param data    array of byte values
-- @param offset  1-based start offset
-- @param size    width in bytes
-- @return number
function Params.readValue(data, offset, size)
  local result = 0
  for i = 0, size - 1 do
    result = bit32.lshift(result, 8) + data[offset + i]
  end
  return result
end

--- Read a null-terminated string. Arrow bytes only occur in options.
-- @param data    array of byte values
-- @param offset  1-based start offset
-- @param last    cached previous result: when given, decoding is skipped and
--                it is returned as-is (the offset still advances past the
--                terminator). Only safe while no reload has flagged the
--                content as possibly changed.
-- @return string result (or last as-is), number nextOffset
function Params.readString(data, offset, last)
  if last then
    local b = data[offset]
    while b and b ~= 0 do
      offset = offset + 1
      b = data[offset]
    end
    return last, offset + 1
  end
  local parts = {}
  local b = data[offset]
  while b and b ~= 0 do
    parts[#parts + 1] = string.char(b)
    offset = offset + 1
    b = data[offset]
  end
  return shim.tableConcat(parts), offset + 1
end

--- Refill values in place from a ';'-separated option list. Empty options
-- stay as "" (disabled slots). Maps legacy arrow bytes 0xC0/0xC1 to
-- CHAR_UP/CHAR_DOWN.
-- @param data    array of byte values
-- @param offset  1-based start offset
-- @param values  the caller-owned option table to refill
-- @return number nextOffset, number optCount (count of non-empty options),
--         boolean changed (any slot differs from the previous contents)
function Params.readOptions(data, offset, values)
  local n = 0
  local vcnt = 0
  local changed = false
  local optParts = {}
  local b = data[offset]
  while b do
    offset = offset + 1
    if b == 59 or b == 0 then
      local opt = shim.tableConcat(optParts)
      n = n + 1
      if values[n] ~= opt then
        values[n] = opt
        changed = true
      end
      if #optParts > 0 then
        vcnt = vcnt + 1
        optParts = {}
      end
      if b == 0 then
        break
      end
    elseif b == 192 and CHAR_UP then
      optParts[#optParts + 1] = CHAR_UP
    elseif b == 193 and CHAR_DOWN then
      optParts[#optParts + 1] = CHAR_DOWN
    else
      optParts[#optParts + 1] = string.char(b)
    end
    b = data[offset]
  end
  for i = #values, n + 1, -1 do
    values[i] = nil
    changed = true
  end
  return offset, vcnt, changed
end

-- ============================================================================
-- Per-type field loaders
-- ============================================================================

local function fieldUnsignedLoad(field, data, offset, size, unitoffset)
  field.value = Params.readValue(data, offset, size)
  field.min = Params.readValue(data, offset + size, size)
  field.max = Params.readValue(data, offset + 2 * size, size)
  local unit = Params.readString(data, offset + (unitoffset or (4 * size)), field.unit)
  field.unit = (unit ~= "") and unit or nil
  if size ~= 1 then
    field.size = size
  end
end

local function fieldUnsignedToSigned(field, size)
  local bandval = bit32.lshift(0x80, (size - 1) * 8)
  field.value = field.value - bit32.band(field.value, bandval) * 2
  field.min = field.min - bit32.band(field.min, bandval) * 2
  field.max = field.max - bit32.band(field.max, bandval) * 2
end

local function fieldSignedLoad(field, data, offset, size, unitoffset)
  fieldUnsignedLoad(field, data, offset, size, unitoffset)
  fieldUnsignedToSigned(field, size)
  field.size = -size
end

local function fieldIntLoad(field, data, offset)
  local loadFn = (field.type % 2 == 0) and fieldUnsignedLoad or fieldSignedLoad
  return loadFn(field, data, offset, math.floor(field.type / 2) + 1)
end

local function fieldFloatLoad(field, data, offset)
  fieldSignedLoad(field, data, offset, 4, 21)
  field.prec = data[offset + 16]
  if field.prec > 3 then
    field.prec = 3
  end
  field.step = Params.readValue(data, offset + 17, 4)
  field.fmt = shim.tableConcat({ "%.", tostring(field.prec), "f" })
  field.prec = 10 ^ field.prec
end

local function fieldTextSelLoad(field, data, offset)
  local cached = field.dirty == nil and field.values or nil
  if cached then
    cached, offset = Params.readString(data, offset, cached)
  else
    local values = field.values
    if values == nil then
      values = {}
      field.values = values
    end
    local vcnt, changed
    offset, vcnt, changed = Params.readOptions(data, offset, values)
    field.disabled = (vcnt <= 1) or nil
    if changed then
      -- values keeps its identity; consumers watch this instead
      field.valuesRev = (field.valuesRev or 0) + 1
    end
  end
  field.value = data[offset]
  local unit = Params.readString(data, offset + 4)
  field.unit = (unit ~= "") and unit or nil
  field.dirty = nil
end

local function fieldStringLoad(field, data, offset)
  field.value, offset = Params.readString(data, offset)
  if #data >= offset then
    field.maxlen = data[offset]
  end
end

local function fieldCommandLoad(field, data, offset)
  field.status = data[offset]
  field.timeout = data[offset + 1]
  local info = Params.readString(data, offset + 2)
  field.info = (info ~= "") and info or nil
end

local function fieldFolderLoad(field, data, offset)
  field.children = {}
  while data[offset] and data[offset] ~= crsf.CONST.FIELD_LIST_END do
    field.children[#field.children + 1] = data[offset]
    offset = offset + 1
  end
end

-- Keyed by wire type + 1; UINT32..INT64 unsupported, as in ELRS firmware
local handlers = {
  [crsf.CONST.FIELD_UINT8 + 1] = fieldIntLoad,
  [crsf.CONST.FIELD_INT8 + 1] = fieldIntLoad,
  [crsf.CONST.FIELD_UINT16 + 1] = fieldIntLoad,
  [crsf.CONST.FIELD_INT16 + 1] = fieldIntLoad,
  [crsf.CONST.FIELD_FLOAT + 1] = fieldFloatLoad,
  [crsf.CONST.FIELD_TEXT_SELECTION + 1] = fieldTextSelLoad,
  [crsf.CONST.FIELD_STRING + 1] = fieldStringLoad,
  [crsf.CONST.FIELD_FOLDER + 1] = fieldFolderLoad,
  [crsf.CONST.FIELD_INFO + 1] = fieldStringLoad,
  [crsf.CONST.FIELD_COMMAND + 1] = fieldCommandLoad,
}

-- ============================================================================
-- Chunk reassembly
--
-- PARAMETER_SETTINGS_ENTRY payloads larger than the handset link's frame
-- limit arrive in chunks (CRSFEndpoint::sendParameter). Reassembly state
-- lives in a caller-owned rx table with these keys:
--   chunk   next chunk index to request (readable; do not write)
--   data    reassembly buffer for the in-flight entry
--   dataId  the field id the buffer belongs to
--   expect  duplicate-frame guard (chunks expected to remain)
--   done    field whose multi-chunk entry just completed, to swallow the
--           other consumers' trailing final chunks
-- Consumers initialize rx = { chunk = 0, expect = -1 }.
-- ============================================================================

--- Abandon any in-flight reassembly.
-- @param rx  the reassembly-state table
function Params.resetChunks(rx)
  rx.chunk = 0
  rx.data = nil
  rx.dataId = nil
  rx.done = nil
end

--- Feed one PARAMETER_SETTINGS_ENTRY frame into the reassembly.
-- expectedFieldId selects the consumption model: a caller waiting on one
-- specific field passes its id (nil while idle drops everything), a passive
-- caller (acceptUnsolicited) passes data[3] to accept any field from
-- deviceId -- the dataId gate then keeps a sibling-elicited entry for
-- another field out of an in-flight buffer.
-- Never mutates data, and never retains it: the single-frame fast path
-- returns data itself as the buffer, valid only for the current call.
-- @param rx               the reassembly-state table
-- @param deviceId         the device address answers must come from
-- @param data             the frame's byte array
-- @param expectedFieldId  the field id to accept
-- @return fieldId, buffer, offset  entry complete; buffer[offset] is the
--         parent byte, ready for decodeEntry
-- @return fieldId                  chunk consumed, more expected -- send the
--         next read, which carries the updated rx.chunk
-- @return nil                      frame dropped (wrong device or field,
--         cross-field continuation, duplicate chunk)
function Params.reassemble(rx, deviceId, data, expectedFieldId)
  if data[2] ~= deviceId or data[3] ~= expectedFieldId then
    Params.resetChunks(rx)
    return nil
  end
  -- An in-flight buffer only accepts continuation frames for its own field
  if rx.data and rx.dataId ~= data[3] then
    return nil
  end
  local chunksRemain = data[4]
  -- Other consumers' copies of the final chunk look like a fresh
  -- single-frame entry; drop them until the next request cycle
  if rx.done then
    if rx.done == data[3] then
      if chunksRemain == 0 and not rx.data then
        return nil
      end
    else
      rx.done = nil
    end
  end
  if rx.data and chunksRemain ~= rx.expect then -- duplicate chunk
    return nil
  end

  local buffer
  local offset
  if chunksRemain > 0 or rx.chunk > 0 then
    rx.data = rx.data or {}
    rx.dataId = data[3]
    buffer = rx.data
    for i = 5, #data do
      buffer[#buffer + 1] = data[i]
    end
    offset = 1
  else
    buffer = data
    offset = 5
  end

  if chunksRemain > 0 then
    rx.chunk = rx.chunk + 1
    rx.expect = chunksRemain - 1
    return data[3]
  end

  local wasChunked = rx.chunk > 0
  Params.resetChunks(rx)
  if wasChunked then
    rx.done = data[3]
  end
  return data[3], buffer, offset
end

-- ============================================================================
-- Entry decode
-- ============================================================================

--- Decode a complete PARAMETER_SETTINGS_ENTRY payload into the caller-owned
-- field table. Sets field.id, parent (0 -> nil), type (0x7F-masked), hidden
-- (0x80 bit, true/nil), name, and dispatches the per-type loader, which fills
-- value/min/max/unit (ints, floats), prec/step/fmt (floats), values/disabled
-- (text selections), maxlen (strings), status/timeout/info (commands) or
-- children (folders). min/max of 0 are normalized to nil.
-- @param field       the caller-owned field table to decode into
-- @param fieldId     the field id the payload belongs to
-- @param buffer      byte array holding the payload
-- @param offset      1-based offset of the parent byte within buffer
-- @param cachedName  pass the previous name to skip its decode (see
--                    readString); nil decodes it fresh
-- @return field, or nil when the entry is shorter than parent + type + one
--         name byte (the caller should still drop it from its queue)
function Params.decodeEntry(field, fieldId, buffer, offset, cachedName)
  if #buffer <= offset + 2 then -- parent + type + one name byte
    return nil
  end
  field.id = fieldId
  field.parent = (buffer[offset] ~= 0) and buffer[offset] or nil
  field.type = bit32.band(buffer[offset + 1], 0x7f)
  field.hidden = bit32.btest(buffer[offset + 1], 0x80) or nil
  field.name, offset = Params.readString(buffer, offset + 2, cachedName)
  local load = handlers[field.type + 1]
  if load then
    load(field, buffer, offset)
  end
  if field.min == 0 then
    field.min = nil
  end
  if field.max == 0 then
    field.max = nil
  end
  return field
end

-- ============================================================================
-- Frame encoders
--
-- Each returns (frameType, payload) for crsf.push(). deviceId is the
-- target, handsetId the reply-to address. Layouts per CRSFParameters.h.
-- ============================================================================

--- Encode a request for one chunk of a field's PARAMETER_SETTINGS_ENTRY.
-- Starts a new request cycle on rx; sends rx.chunk (0 = fresh entry).
-- @param rx         the reassembly-state table
-- @param fieldId    the field id to read
function Params.encodeRead(rx, deviceId, handsetId, fieldId)
  rx.done = nil
  return crsf.CONST.FRAMETYPE_PARAMETER_READ, { deviceId, handsetId, fieldId, rx.chunk }
end

--- Encode a PARAMETER_WRITE carrying a field's integer value, big-endian at
-- the field's width. field.size < 0 marks a signed field |size| bytes wide
-- (decodeEntry's convention), sent as two's complement. Default 1 byte.
-- @param field      table with id, value and optional size
function Params.encodeWriteInt(deviceId, handsetId, field)
  local value = field.value
  local size = field.size or 1
  if size < 0 then
    size = -size
    if value < 0 then
      value = bit32.lshift(0x100, (size - 1) * 8) + value
    end
  end

  local frame = { deviceId, handsetId, field.id }
  for i = size - 1, 0, -1 do
    frame[#frame + 1] = bit32.rshift(value, 8 * i) % 256
  end
  return crsf.CONST.FRAMETYPE_PARAMETER_WRITE, frame
end

--- Encode a PARAMETER_WRITE carrying a field's string value, clamped to
-- field.maxlen (default 32), inner NULs stripped, null-terminated.
-- @param field      table with id, value and optional maxlen
function Params.encodeWriteString(deviceId, handsetId, field)
  local frame = { deviceId, handsetId, field.id }
  local val = field.value or ""
  local maxlen = field.maxlen or 32
  if #val > maxlen then
    val = string.sub(val, 1, maxlen)
  end
  for i = 1, #val do
    local b = string.byte(val, i)
    if b ~= 0 then
      frame[#frame + 1] = b
    end
  end
  frame[#frame + 1] = 0
  return crsf.CONST.FRAMETYPE_PARAMETER_WRITE, frame
end

--- Encode a command-step PARAMETER_WRITE: one byte from the commandStep_e
-- machine (crsf.CONST.CMD_CLICK / CMD_CONFIRMED / CMD_CANCEL / CMD_QUERY).
-- @param fieldId    the command field's id
-- @param step       the command step byte
function Params.encodeCommandStep(deviceId, handsetId, fieldId, step)
  return crsf.CONST.FRAMETYPE_PARAMETER_WRITE, { deviceId, handsetId, fieldId, step }
end

-- Pseudo-field: TXModuleEndpoint.cpp calls supressCriticalErrors() on 0x2E
local FIELD_ID_SUPPRESS_CRITICAL_ERRORS = 0x2E

--- Encode the write that asks the module to stop reporting its critical
-- error flags (the bits above crsf.CONST.ELRS_FLAGS_WARNING_THRESHOLD in
-- the ELRS status byte).
function Params.encodeSuppressCriticalErrors(deviceId, handsetId)
  return crsf.CONST.FRAMETYPE_PARAMETER_WRITE, { deviceId, handsetId, FIELD_ID_SUPPRESS_CRITICAL_ERRORS, 0 }
end

return Params
end

local function make_crsf_session(...)
---------------------------------------------------------------------------
-- CRSF Parameter Session                                                --
-- Field store, load/write queues and command state for one device.      --
-- One instance per consumer (config tool, each VTX Admin widget).       --
---------------------------------------------------------------------------

local crsf, params = ...

-- Scheduler constants (ticks, 10 ms each)
local STATUS_PERIOD = 100 -- link-status cadence (1 s)
local PING_PERIOD = 100 -- discovery ping cadence while no device answered
local WRITE_SPACING = 5 -- minimum gap between parameter writes (50 ms)
local WRITE_SETTLE = 20 -- post-write quiet time before the next read
local CANCEL_GRACE = 200 -- wait for CMD_IDLE after a requested cancel (2 s)
local QUERY_PERIOD = 100 -- command poll cadence without a device timeout (1 s)

local ELRS_MIN_VERSION = 0x030504 -- 3.5.4: spec-compliant folders (ExpressLRS#3123)

local CRSFSession = {}
CRSFSession.__index = CRSFSession

--- opts: deviceId, handsetId, responseTimeout (ticks; 50 local TX, 500
--- remote), acceptUnsolicited (any field; default only the awaited one),
--- discovery (fills .devices), trackStatus (.status at 1 Hz),
--- detectUnsupported (latches .unsupported on ELRS 1.x or a TX below
--- ELRS_MIN_VERSION), preload (queue subfolders after root load),
--- onFieldUpdate(field), onDeviceUpdate(device, isNew)
function CRSFSession.new(opts)
  opts = opts or {}
  return setmetatable({
    deviceId = opts.deviceId or crsf.CONST.ADDRESS_TX,
    handsetId = opts.handsetId or crsf.CONST.ADDRESS_HANDSET,
    deviceName = nil,
    isElrsTx = nil,
    fieldsCount = 0,
    devices = {},
    command = nil, -- the command field driving the active popup
    commandAt = 0, -- click tick; UIs time grace periods from it
    commandResult = nil, -- { name, info } closing text of a finished command
    status = { flags = 0, warning = "" }, -- identity stable; safe to cache
    fieldHiddenChanged = nil,
    unsupported = nil,
    rx = { chunk = 0, expect = -1 },

    _acceptUnsolicited = opts.acceptUnsolicited,
    _discovery = opts.discovery,
    _trackStatus = opts.trackStatus,
    _detectUnsupported = opts.detectUnsupported,
    _preload = opts.preload,
    _respTimeout = opts.responseTimeout,
    _onFieldUpdate = opts.onFieldUpdate,
    _onDeviceUpdate = opts.onDeviceUpdate,

    _fields = {}, -- get-or-create: UI closures hold field tables

    _loadQueue = {}, -- LIFO
    _nextReadAt = 0,
    _nextQueryAt = 0,
    _nextStatusAt = 0,
    _nextPingAt = 0,
    _lastWriteAt = 0,
    _pendingFrame = nil,

    _writeQueue = {},
    _writeHead = 1,
    _writeTail = 0,

    _refreshId = nil,
    _refreshAt = 0,
    _refreshLeft = 0,
    _refreshAttempts = 0,

    _hadTelemetry = false,
    _preloadArmed = nil,
    _preloading = nil,
    _retainedOnly = nil, -- set by retainFields(): ignore fields not kept
  }, CRSFSession)
end

-- Remote devices answer over the air link: 5 s vs 0.5 s locally
function CRSFSession:_responseTimeout()
  if self._respTimeout then
    return self._respTimeout
  end
  return self.isElrsTx and 50 or 500
end

-- Some devices send timeout 0; never poll every tick
function CRSFSession:_queryPeriod()
  local timeout = self.command.timeout
  if timeout and timeout > 0 then
    return timeout
  end
  return QUERY_PERIOD
end

-- ============================================================================
-- Lifecycle
-- ============================================================================

--- Returns true when the device changed.
function CRSFSession:setDevice(device)
  if not device then
    return false
  end
  if self.deviceId == device.id and self.fieldsCount == device.fieldCount then
    return false
  end

  self.deviceId = device.id
  self.deviceName = device.name
  self.fieldsCount = device.fieldCount
  self.isElrsTx = device.isElrs and device.id == crsf.CONST.ADDRESS_TX or nil
  local st = self.status
  st.flags = 0
  st.connected = nil
  st.modelMismatch = nil
  st.criticalError = nil

  self:reloadAll()
  return true
end

function CRSFSession:drain()
  crsf.drain(self, self._onFrame)
end

function CRSFSession:discoverDevices()
  crsf:pingDevices()
end

-- ============================================================================
-- Frame handlers
-- ============================================================================

function CRSFSession:_onFrame(command, data)
  if command == crsf.CONST.FRAMETYPE_PARAMETER_SETTINGS_ENTRY then
    self:_onEntry(data)
  elseif command == crsf.CONST.FRAMETYPE_DEVICE_INFO then
    if self._discovery then
      self:_onDeviceInfo(data)
    end
  elseif command == crsf.CONST.FRAMETYPE_ELRS_STATUS then
    if self._trackStatus then
      self:_onStatus(data)
    end
  elseif command == crsf.CONST.FRAMETYPE_PARAMETER_WRITE then
    if self._detectUnsupported then
      self:_onWrite(data)
    end
  end
end

function CRSFSession:_onDeviceInfo(data)
  local info = crsf:decodeDeviceInfo(data)
  if not info then
    return
  end
  local device = self:getDevice(info.id)
  local isNew = device == nil
  if isNew then
    device = { id = info.id }
    self.devices[#self.devices + 1] = device
  end
  device.name = info.name
  device.fieldCount = info.fieldCount
  device.isElrs = info.isElrs
  if
    self._detectUnsupported
    and info.isElrs
    and info.id == crsf.CONST.ADDRESS_TX
    and (info.vMaj * 256 + info.vMin) * 256 + info.vRev < ELRS_MIN_VERSION
  then
    self.unsupported = true
  end
  if self._onDeviceUpdate then
    self._onDeviceUpdate(device, isNew)
  end
end

function CRSFSession:_onStatus(data)
  local status = crsf:decodeElrsStatus(data)
  if not status then
    return
  end
  if status.id ~= self.deviceId then
    -- Another device's status interrupts our chunk stream
    params.resetChunks(self.rx)
    return
  end
  local st = self.status
  st.lostPackets = status.lostPackets
  st.receivedPackets = status.receivedPackets
  st.flags = status.flags
  st.connected = status.connected
  st.modelMismatch = status.modelMismatch
  st.criticalError = status.criticalError
  st.warning = status.warning
end

function CRSFSession:_onWrite(data)
  if crsf:isElrsV1Frame(data) then
    self.unsupported = true
  end
end

function CRSFSession:_onEntry(data)
  -- Before reassembly, so dropped fields' chunks are skipped too
  if self._retainedOnly and not self._fields[data[3]] then
    return
  end
  local expectedId
  if self._acceptUnsolicited then
    expectedId = data[3]
  else
    expectedId = (self.command and self.command.id) or self._loadQueue[#self._loadQueue] or self._refreshId
  end
  local fieldId, buffer, offset = params.reassemble(self.rx, self.deviceId, data, expectedId)
  if not fieldId then
    return
  end
  local now = getTime()
  if not buffer then
    -- Request the next chunk now; commands continue only on CMD_QUERY
    if self.command and self.command.id == fieldId then
      self._nextQueryAt = 0
    elseif self._loadQueue[#self._loadQueue] == fieldId then
      self._nextReadAt = 0
    elseif self._refreshId == fieldId then
      self._refreshAt = now
      self._refreshLeft = self._refreshAttempts
    end
    return
  end

  -- Pop only if this answers the head; command answers arrive mid-load
  local answeredHead = self._loadQueue[#self._loadQueue] == fieldId
  if answeredHead then
    self._loadQueue[#self._loadQueue] = nil
  end
  if self._refreshId == fieldId then
    self._refreshId = nil
  end

  local field = self._fields[fieldId]
  if not field then
    field = {}
    self._fields[fieldId] = field
  end

  local wasHidden = field.hidden
  -- Strict: reuse the name unless flagged stale. Passive: only folder
  -- names embed values
  local cachedName
  if not self._acceptUnsolicited then
    cachedName = (not field.nameStale and not field.reloading) and field.name or nil
  elseif field.type ~= crsf.CONST.FIELD_FOLDER then
    cachedName = field.name
  end
  if params.decodeEntry(field, fieldId, buffer, offset, cachedName) then
    field.nameStale = nil
    field.reloading = nil
    if field.hidden ~= wasHidden then
      self.fieldHiddenChanged = true
    end

    if field.type == crsf.CONST.FIELD_COMMAND and field.status == crsf.CONST.CMD_IDLE and self.command == field then
      -- Command finished: re-read what it may have changed. Only the active
      -- command; idle command fields also load while browsing
      self.commandResult = field.info and { name = field.name, info = field.info } or nil
      self:_reloadRelated(field)
      self.command = nil
      self._pendingFrame = nil
    end

    -- Only off our own read; siblings see every root answer
    if
      answeredHead
      and field.type == crsf.CONST.FIELD_FOLDER
      and field.children
      and (fieldId == 0 or self._preloading)
    then
      for i = #field.children, 1, -1 do
        self._loadQueue[#self._loadQueue + 1] = field.children[i]
      end
    end

    if self._onFieldUpdate then
      self._onFieldUpdate(field)
    end
  end

  if self.command then
    self._nextQueryAt = now + self:_queryPeriod()
  end
  if self._loadQueue[1] then
    self._nextReadAt = 0
  elseif self._preloadArmed and self:isFolderLoaded(nil) then
    self._preloadArmed = nil
    self:preloadAll()
  end
end

-- ============================================================================
-- Store queries
-- ============================================================================

function CRSFSession:getDevice(id)
  for _, device in ipairs(self.devices) do
    if device.id == id then
      return device
    end
  end
end

--- folderId nil means root.
function CRSFSession:fieldsInFolder(folderId)
  local folder = self._fields[folderId or 0]
  if not folder or not folder.children then
    return {}
  end
  local result = {}
  for _, childId in ipairs(folder.children) do
    local child = self._fields[childId]
    if child and child.name then
      result[#result + 1] = child
    end
  end
  return result
end

function CRSFSession:isFolderLoaded(folderId)
  local folder = self._fields[folderId or 0]
  if not folder or not folder.children then
    return false
  end
  for _, childId in ipairs(folder.children) do
    local child = self._fields[childId]
    if not child or not child.name or child.nameStale then
      return false
    end
  end
  return true
end

--- Returns loaded, total; nil while the children are unknown.
function CRSFSession:folderLoadProgress(folderId)
  local folder = self._fields[folderId or 0]
  if not folder or not folder.children then
    return nil
  end
  local total = #folder.children
  local loaded = 0
  for _, childId in ipairs(folder.children) do
    local child = self._fields[childId]
    if child and child.name and not child.reloading then
      loaded = loaded + 1
    end
  end
  return loaded, total
end

function CRSFSession:isLoading()
  return self._loadQueue[1] ~= nil
end

function CRSFSession:isReceivingChunks()
  return self.rx.chunk > 0
end

function CRSFSession:isWriting()
  return self._writeHead <= self._writeTail
end

-- ============================================================================
-- Loading
-- ============================================================================

function CRSFSession:reloadAll()
  self._fields = {}
  self._retainedOnly = nil
  self._loadQueue = { 0 }
  self._nextReadAt = 0
  self._preloadArmed = self._preload
  self._preloading = nil
  params.resetChunks(self.rx)
end

--- Drop all stored fields except the given ids; frees discovery leftovers.
function CRSFSession:retainFields(ids)
  local kept = {}
  for _, id in ipairs(ids) do
    kept[id] = self._fields[id]
  end
  self._fields = kept
  self._retainedOnly = true
end

function CRSFSession:reloadField(field)
  self._nextReadAt = 0
  params.resetChunks(self.rx)
  self._loadQueue[#self._loadQueue + 1] = field.id
end

function CRSFSession:loadFolder(folderId)
  local folder = self._fields[folderId]
  if not folder or not folder.children then
    return
  end
  for i = #folder.children, 1, -1 do
    local childId = folder.children[i]
    local child = self._fields[childId]
    if not (child and child.name) then
      self._loadQueue[#self._loadQueue + 1] = childId
    end
  end
  if self._loadQueue[1] then
    self._nextReadAt = 0
  end
end

function CRSFSession:preloadAll()
  self._preloading = true
  for id = 1, self.fieldsCount do
    local field = self._fields[id]
    if field and field.type == crsf.CONST.FIELD_FOLDER and field.children then
      for j = #field.children, 1, -1 do
        local childId = field.children[j]
        local child = self._fields[childId]
        if not (child and child.name) then
          self._loadQueue[#self._loadQueue + 1] = childId
        end
      end
    end
  end
  if self._loadQueue[1] then
    self._nextReadAt = 0
  end
end

--- One-off re-read after delay ticks, attempts default 3; not for polling.
function CRSFSession:refreshField(fieldId, delay, attempts)
  self._refreshId = fieldId
  self._refreshAt = getTime() + (delay or 0)
  self._refreshAttempts = attempts or 3
  self._refreshLeft = self._refreshAttempts
  params.resetChunks(self.rx) -- don't inherit an interrupted read's chunks
end

-- ============================================================================
-- Writing
-- ============================================================================

-- Parent name may embed values; siblings can hide or change options
function CRSFSession:_reloadRelated(field)
  if field.parent and self._fields[field.parent] then
    self._fields[field.parent].nameStale = true
    self._loadQueue[#self._loadQueue + 1] = field.parent
  end

  for fieldId = self.fieldsCount, 1, -1 do
    local sibling = self._fields[fieldId]
    if sibling and fieldId ~= field.id and sibling.parent == field.parent then
      local siblingType = sibling.type or 99
      if
        siblingType < crsf.CONST.FIELD_FOLDER
        or siblingType == crsf.CONST.FIELD_INFO
        or siblingType == crsf.CONST.FIELD_COMMAND
      then
        sibling.dirty = true
        sibling.reloading = true
        self._loadQueue[#self._loadQueue + 1] = fieldId
      end
    end
  end

  field.dirty = true
  field.reloading = true
  self._loadQueue[#self._loadQueue + 1] = field.id
  self:_afterWrite()
end

function CRSFSession:_afterWrite()
  local now = getTime()
  self._nextReadAt = now + WRITE_SETTLE
  local statusAt = now + WRITE_SETTLE + STATUS_PERIOD
  if self._nextStatusAt < statusAt then
    self._nextStatusAt = statusAt
  end
end

--- Each push replaces an RC-channels frame, so writes are paced.
--- Strict sessions re-read related fields; passive ones must refreshField().
function CRSFSession:writeField(field)
  local frameType, payload
  if field.type == crsf.CONST.FIELD_STRING then
    frameType, payload = params.encodeWriteString(self.deviceId, self.handsetId, field)
  else
    frameType, payload = params.encodeWriteInt(self.deviceId, self.handsetId, field)
  end

  self:_write(frameType, payload)

  if not self._acceptUnsolicited then
    self:_reloadRelated(field)
  end
end

-- The radio's one Lua outbound slot may be busy; tick() retries from the queue
function CRSFSession:_write(frameType, payload)
  local now = getTime()
  if
    self._writeHead > self._writeTail
    and now - self._lastWriteAt >= WRITE_SPACING
    and crsf.push(frameType, payload)
  then
    self._lastWriteAt = now
  else
    self._writeTail = self._writeTail + 1
    self._writeQueue[self._writeTail] = { frameType, payload }
  end
end

-- ============================================================================
-- Commands
-- ============================================================================

-- The radio's one Lua outbound slot may be busy; tick() retries
function CRSFSession:_sendStep(fieldId, step)
  local frameType, payload = params.encodeCommandStep(self.deviceId, self.handsetId, fieldId, step)
  if crsf.push(frameType, payload) then
    self._pendingFrame = nil
    self:_onStepSent(step)
  else
    self._pendingFrame = payload -- a newer step (e.g. cancel) replaces an unsent one
  end
end

-- Device restarts its answer at chunk 0 unless we are mid-entry. The reset
-- also clears rx.done, or a 1-chunk CMD_IDLE after a 2-chunk EXECUTING is
-- dropped as a duplicate
function CRSFSession:_onStepSent(step)
  if step ~= crsf.CONST.CMD_QUERY or self.rx.chunk == 0 then
    params.resetChunks(self.rx)
  end
end

function CRSFSession:execCommand(field)
  -- self.command is the guard; field.status is stale after a cancel
  if self.command or field.status == nil then
    return
  end
  field.status = crsf.CONST.CMD_CLICK
  self.command = field
  self.commandAt = getTime()
  self:_sendStep(field.id, crsf.CONST.CMD_CLICK)
  -- Re-query, never re-click: that would run Bind twice
  self._nextQueryAt = self.commandAt + self:_responseTimeout()
end

function CRSFSession:confirmCommand()
  if self.command then
    self.command.status = crsf.CONST.CMD_CONFIRMED
    self:_sendStep(self.command.id, crsf.CONST.CMD_CONFIRMED)
    self._nextQueryAt = getTime() + self:_responseTimeout()
  end
end

function CRSFSession:cancelCommand()
  if self.command then
    self:_sendStep(self.command.id, crsf.CONST.CMD_CANCEL)
    self.command = nil
  end
end

--- Keeps the popup until the device reports CMD_IDLE.
function CRSFSession:requestCancelCommand()
  if self.command then
    self:_sendStep(self.command.id, crsf.CONST.CMD_CANCEL)
    self._nextQueryAt = getTime() + CANCEL_GRACE
  end
end

-- ============================================================================
-- Status
-- ============================================================================

function CRSFSession:suppressCriticalErrors()
  self.status.flags = 0
  self:_write(params.encodeSuppressCriticalErrors(self.deviceId, self.handsetId))
end

-- ============================================================================
-- Scheduler
-- ============================================================================

--- At most one frame per call: parked step > command > writes > status >
--- reads.
function CRSFSession:tick()
  local now = getTime()

  if self._discovery then
    -- Device may have changed
    local connected = self.status.connected
    if connected and not self._hadTelemetry then
      crsf:pingDevices()
    end
    self._hadTelemetry = connected
    if #self.devices == 0 and now > self._nextPingAt then
      crsf:pingDevices()
      self._nextPingAt = now + PING_PERIOD
    end
  end

  -- Even with no live command: a cancel must still go out
  if self._pendingFrame then
    if crsf.push(crsf.CONST.FRAMETYPE_PARAMETER_WRITE, self._pendingFrame) then
      local step = self._pendingFrame[4]
      self._pendingFrame = nil
      self:_onStepSent(step)
    end
    return
  end

  if self.command then
    if now > self._nextQueryAt and self.command.status ~= crsf.CONST.CMD_ASKCONFIRM then
      self:_sendStep(self.command.id, crsf.CONST.CMD_QUERY)
      self._nextQueryAt = now + self:_queryPeriod()
    end
    return -- reads starve while a command runs, by design
  end

  if self._writeHead <= self._writeTail then
    local write = self._writeQueue[self._writeHead]
    if now - self._lastWriteAt >= WRITE_SPACING and crsf.push(write[1], write[2]) then
      self._writeQueue[self._writeHead] = nil
      self._writeHead = self._writeHead + 1
      if self._writeHead > self._writeTail then
        self._writeHead = 1
        self._writeTail = 0
      end
      self._lastWriteAt = now
      -- Settle from the actual send, not from when it was queued
      if not self._acceptUnsolicited then
        self:_afterWrite()
      end
    end
    return
  end

  if self._trackStatus and now > self._nextStatusAt then
    if self.isElrsTx then
      -- Hardcodes ADDRESS_TX, which isElrsTx implies
      crsf:requestElrsStatus()
    else
      self.status.receivedPackets = nil
      self.status.lostPackets = nil
    end
    self._nextStatusAt = now + STATUS_PERIOD
    return
  end

  if self._refreshId then
    if now >= self._refreshAt then
      if self._refreshLeft > 0 then
        self._refreshLeft = self._refreshLeft - 1
        self._refreshAt = now + self:_responseTimeout()
        crsf.push(params.encodeRead(self.rx, self.deviceId, self.handsetId, self._refreshId))
      else
        self._refreshId = nil
      end
    end
    return
  end

  if now > self._nextReadAt then
    if self._loadQueue[1] then
      crsf.push(params.encodeRead(self.rx, self.deviceId, self.handsetId, self._loadQueue[#self._loadQueue]))
      self._nextReadAt = now + self:_responseTimeout()
    else
      self._preloading = nil
    end
  end
end

return CRSFSession
end

local function make_edgetx_version(...)
---------------------------------------------------------------------------
-- EdgeTX Version Gate                                                   --
-- Keep edgetx.yml min_edgetx_version in step.                           --
---------------------------------------------------------------------------

-- Keep in step with isSupported
local REQUIRED_VERSIONS = {
  "- 2.12.1 or later",
  "- 3.0 or later",
}

local function isSupported()
  local _ver, _radio, maj, minor, rev = getVersion()

  if maj >= 3 then
    return true
  elseif maj == 2 and minor == 12 and rev >= 1 then
    return true
  end

  return false
end

return isSupported, REQUIRED_VERSIONS
end

local function make_radio(...)
-- SQ ExpressLRS 0.1.3 | GPL-3.0
-- Thin adapter for the upstream ExpressLRS/Lua v1.2.0 CRSF session.
local crsf=make_crsf()
local C=crsf.CONST
local params=make_crsf_params(crsf)
local Session=make_crsf_session(crsf,params)
local TX=C.ADDRESS_TX
local R={C=C,tx=TX,rev=0,status={},last=nil}
local s, nextStatus, nextPing, awaiting, commandName
local function changed() R.rev=R.rev+1 end

-- Observe TX status even while browsing a remote device. Decode each
-- status payload once because CRSF string decoding mutates the input.
local decode=crsf.decodeElrsStatus
function crsf:decodeElrsStatus(data)
  local result=decode(self,data)
  if result and result.id==TX then
    R.status=result
    R.last=getTime()
  end
  return result
end

local function isArmed()
  return bit32.btest(R.status.flags or 0,8)
    or (getOutputValue and (getOutputValue(4) or 0)>0)
end
local function stale()
  return not R.last or getTime()-R.last>350
end
local function simple(name)
  local key=string.gsub(string.lower(name or ""),"%s*%b()","")
  return (string.gsub(key,"[^a-z0-9]",""))
end
local function deny(f)
  if isArmed() then return "Armed / CH5 high" end
  if not R.txOK or s.unsupported or R.fault then return "No compatible TX" end
  if stale() then return "Waiting for TX status" end
  if R.status.criticalError then return R.status.warning~="" and R.status.warning or "Module error" end
  if s.deviceId~=TX and not R.status.connected then return "Receiver link lost" end
  if not f then return end
  if s._fields[f.id]~=f then return "Menu updated. Reopen." end
  if f.reloading or f.nameStale then return "Refreshing. Try again." end
  if f.hidden or f.disabled then return "Read only" end
  local name=simple(f.name)
  if R.status.connected and (name=="switchmode" or name=="linkmode") then
    return "Disconnect RX first"
  end
end
R.deny=deny

function R.banner()
  if isArmed() then return "ARMED / CH5 HIGH - LOCKED" end
  if stale() then return "Waiting for TX status" end
  if R.status.criticalError then return R.status.warning~="" and R.status.warning or "TX error" end
  if R.status.modelMismatch then return "MODEL MISMATCH" end
  if R.status.warning and R.status.warning~="" then return R.status.warning end
  if s.deviceId~=TX and not R.status.connected then return "Receiver link lost" end
end

function R.value(f,v,short)
  if not f or f.hidden or f.reloading then return "--" end
  if v==nil then v=f.value end
  local unit=f.unit or ""
  if v==nil then return "--" end
  local t=f.type
  local text
  if t==C.FIELD_TEXT_SELECTION then
    text=(f.values and f.values[v+1]) or ""
    if text=="" then return "--" end
  elseif t==C.FIELD_FLOAT then
    text=string.format(f.fmt,v/f.prec)
  else text=tostring(v) end
  if short then
    text=string.gsub(text,"%s*%([%-+]?%d+%s*dBm%)","")
    if string.find(unit,"(",1,true) then unit="" end
  end
  return text..unit
end

local function onDevice(d)
  if d.id==TX then
    if not d.isElrs then R.fault="TX is not ExpressLRS" return end
    if R.txName and R.txName~=d.name then
      R.fault="TX changed. Reopen tool." return
    end
    R.txOK=true
    R.txName=d.name
    if R.rescan then
      R.rescan=nil
      R.reset=true
      s:setDevice(d)
      s:reloadAll()
      s._nextStatusAt=0
    end
  end
  if d.id==s.deviceId and s:setDevice(d) then
    R.reset=true
  end
  changed()
end

local function completed(field)
  changed()
  if awaiting and awaiting.id==field.id and awaiting.dev==s.deviceId then
    local item=awaiting
    awaiting=nil
    if field.value==item.value then
      R.note="Read back: "..R.value(field)
    else
      R.note="Device returned "..R.value(field)
    end
    -- A band/mode change can alter descendants below the root.
    local key=simple(field.name)
    if key=="rfband" or key=="linkmode" or key=="packetrate" or key=="antennamode" then R.refresh=true end
  end
end
s=Session.new({discovery=true,trackStatus=true,detectUnsupported=true,preload=true,
  onDeviceUpdate=onDevice,onFieldUpdate=completed})
R.s=s
R.available=crsf.hasCrsfModule

-- Do not replay a queued write after an arming transition, a module
-- fault, a stale status report, a lost remote link or a timeout.
local function abandon(reason)
  s._writeQueue={}
  s._writeHead=1
  s._writeTail=0
  s._pendingFrame=nil
  s.command=nil
  s.commandResult=nil
  awaiting=nil
  commandName=nil
  R.note=reason
  s:reloadAll()
  changed()
end
function R.busy()
  return awaiting~=nil or s:isWriting() or s.command~=nil or s._pendingFrame~=nil
end
function R.abort()
  if s.command then
    s:cancelCommand()
    commandName=nil
    R.note="Command closed. Check device."
    s:reloadAll()
    changed()
  elseif awaiting or s:isWriting() then abandon("Unverified. Check device.") end
end
function R.reload()
  if R.busy() then return end
  s:reloadAll()
  s:discoverDevices()
  changed()
end
function R.setDevice(id)
  local d=s:getDevice(id)
  if not d or R.busy() then return false end
  s:setDevice(d)
  changed()
  return true
end
function R.openFolder(id)
  -- A folder can be opened mid-chunk. Keep the in-flight read intact.
  if not s:isLoading() then s:loadFolder(id) end
  changed()
end
function R.discover()
  s:discoverDevices()
end
function R.ack()
  if s.deviceId==TX and not isArmed() and not stale() and R.status.criticalError and not R.busy() then
    s:suppressCriticalErrors()
    s._nextStatusAt=getTime()+12
    R.last=nil
  end
end
function R.begin(f,v)
  local why=deny(f)
  if why then return why end
  if R.busy() then return "Device busy" end
  if f.type==C.FIELD_COMMAND then
    if f.status==nil then return "Command unavailable" end
    if simple(f.name)=="bind" and s.deviceId~=TX then return "Bind requires TX" end
    commandName=f.name
    s:execCommand(f)
  else
    if f.type==C.FIELD_TEXT_SELECTION then
      if not f.values[v+1] or f.values[v+1]=="" then return "Choice unavailable" end
    elseif f.type==C.FIELD_STRING then
      if type(v)~="string" or #v>(f.maxlen or 32) then return "Invalid text" end
    elseif f.type<=3 or f.type==C.FIELD_FLOAT then
      if v<(f.min or 0) or v>(f.max or 0) then return "Outside device range" end
    else return "Read only" end
    if v==f.value then return "Unchanged" end
    awaiting={dev=s.deviceId,id=f.id,value=v,start=getTime(),field=f}
    local old=f.value
    f.value=v
    s:writeField(f)
    f.value=old -- no optimistic value shown before device readback
  end
  changed()
end
function R.confirm()
  if not s.command or s.command.status~=C.CMD_ASKCONFIRM then return end
  local why=deny(s.command)
  if why then R.abort() R.note=why return end
  s:confirmCommand()
end
function R.waiting()
  return awaiting and awaiting.field.name
end

function R.tick()
  local now=getTime()
  -- Re-identify the transmitter after a status gap. A different device
  -- may be using the same address, with different parameter numbers.
  if R.txOK and R.last and stale() then
    if R.busy() then abandon("TX status lost. Check device.") end
    R.txOK=nil
    R.rescan=true
    R.last=nil
    R.status={}
    R.reset=true
    nextPing=nil
    s:reloadAll()
    changed()
  end
  s:drain()
  if s.unsupported then R.fault="ExpressLRS 3.5.4+ required" end
  if R.fault then return end
  if R.rescan then
    if not nextPing or now>=nextPing then
      crsf:pingDevices(TX)
      nextPing=now+100
    end
    return
  end
  if R.refresh then
    R.refresh=nil
    s:reloadAll()
    changed()
  end
  if R.busy() and (isArmed() or (R.status.criticalError and (awaiting or s.command))
      or (s.deviceId~=TX and not R.status.connected)) then
    abandon("Stopped. Check device.")
  elseif awaiting and (now-awaiting.start>1000 or (s:isWriting() and (stale() or now-awaiting.start>120))) then
    abandon("No readback. Check device.")
  elseif s._pendingFrame and stale() and s._pendingFrame[4]~=C.CMD_QUERY and s._pendingFrame[4]~=C.CMD_CANCEL then
    abandon("TX status lost")
  elseif s.command and now-s.commandAt>6000 then
    R.abort()
  end

  if commandName and not s.command then
    local result=s.commandResult
    R.finished={name=commandName,text=(result and result.info) or
      (simple(commandName)=="bind" and "Bind mode ended. Check the receiver link." or "Command ended. Check device.")}
    commandName=nil
    s.commandResult=nil
  end

  if not R.txOK and #s.devices>0 and (not nextPing or now>=nextPing) then
    crsf:pingDevices(TX)
    nextPing=now+100
  elseif (s.deviceId~=TX or s.command) and not s._pendingFrame and not s:isReceivingChunks()
      and (not nextStatus or now>=nextStatus) then
    crsf:requestElrsStatus()
    nextStatus=now+100
  else
    s:tick()
  end
end

-- Only the TX's own root command is a Bind shortcut. The module assigns
-- the IDs and option indices. Never guess the ID of a missing control.
function R.shortcuts()
  local a={}
  if s.deviceId~=TX then return a end
  for _,f in ipairs(s:fieldsInFolder()) do
    if not f.hidden then
      local key=simple(f.name)
      if key=="packetrate" then a[1]=f
      elseif key=="telemratio" or key=="telemetryratio" then a[3]=f
      elseif key=="modelmatch" then a[5]=f
      elseif key=="bind" and f.type==C.FIELD_COMMAND then a[6]=f
      elseif key=="txpower" and f.type==C.FIELD_FOLDER then
        for _,sub in ipairs(s:fieldsInFolder(f.id)) do
          if not sub.hidden then
            local subkey=simple(sub.name)
            if subkey=="maxpower" then a[2]=sub
            elseif subkey=="dynamic" or subkey=="dynamicpower" then a[4]=sub end
          end
        end
      end
    end
  end
  return a
end
return R
end

local function make_home(...)
-- SQ ExpressLRS | GPL-3.0
-- Colour dashboard. The values always come from the device fields.
local home = {}
local W, H = LCD_W, LCD_H
local tall = H > W
local w, h = tall and 320 or 480, tall and 480 or 320
local function X(n) return math.floor(n*W/w + 0.5) end
local function Y(n) return math.floor(n*H/h + 0.5) end
local bitmap, theme, boxes, slots, accent, white, black, alert
local fonts = {XLSIZE or DBLSIZE or 0, DBLSIZE or 0, MIDSIZE or 0, BOLD or 0, SMLSIZE or 0}
local sizes = {48,32,24,16,13}
local scale = W == 800 and 1.38 or H == 240 and 0.8 or 1
local measure = lcd.sizeText or lcd.getTextSize
local function dimensions(s, i)
  if measure then
    local a,b = measure(s,fonts[i])
    if a and b then return a,b end
  end
  local px = sizes[i]*scale
  return math.ceil(#s*px*0.65), math.ceil(px*1.25)
end
local function slot(i,x,y,width,height,first,color)
  slots[i] = {x=X(x),y=Y(y),w=X(width),h=Y(height),first=first,color=color}
end
local function box(i,x,y,width,height)
  boxes[i] = {X(x),Y(y),X(x+width)-X(x),Y(y+height)-Y(y)}
end

local function layout()
  boxes, slots = {}, {}
  local rgb = lcd.RGB
  black, white, alert = rgb(8,6,16), rgb(255,250,242), rgb(155,12,33)
  local gold, yellow = rgb(255,205,121), rgb(255,226,15)
  local pink, cyan, lime = rgb(255,77,189), rgb(41,247,255), rgb(223,255,33)
  accent = theme == 1 and gold or theme == 2 and yellow or theme == 4 and rgb(255,193,68) or theme == 5 and rgb(73,255,227) or cyan
  local foot = tall and 435 or 279
  for j=0,2 do box(6+j,j*w/3,foot,w/3,h-foot) end
  slot(11,w/2,22,w-12,36,4,white)
  if tall then
    slot(9,144,22,67,27,4,white)
    slot(10,248,22,133,27,4,accent)
    if theme == 4 or theme == 5 then
      for i=1,5 do
        local y = 207+(i-1)*45
        box(i,4,y,312,45)
        slot(i,243,y+22,126,35,3,white)
      end
    elseif theme == 1 then
      box(1,0,45,320,206)
      slot(1,160,151,113,47,2,gold)
      for i=2,5 do
        local y = 251+(i-2)*46
        box(i,0,y,320,46)
        slot(i,233,y+23,144,38,3,i<4 and white or gold)
      end
    elseif theme == 2 then
      for i=1,5 do
        local y = 207+(i-1)*45
        box(i,6,y,308,45)
        slot(i,237,y+21,116,35,3,white)
      end
    else
      for i=1,2 do
        local x = 4+(i-1)*156
        box(i,x,181,156,99)
        slot(i,x+78,241,135,51,2,i == 1 and pink or cyan)
      end
      for i=3,5 do
        local y = 281+(i-3)*50
        box(i,6,y,308,50)
        slot(i,227,y+25,147,36,3,i==3 and cyan or i==4 and lime or pink)
      end
    end
  elseif theme == 4 or theme == 5 then
    slot(9,236,22,88,28,4,white)
    slot(10,389,22,168,28,4,accent)
    for i=1,5 do
      local y = 49+(i-1)*46
      box(i,4,y,264,46)
      slot(i,208,y+23,104,36,3,white)
    end
  elseif theme == 1 then
    slot(9,238,22,80,28,4,gold)
    slot(10,378,22,182,28,4,white)
    box(1,2,46,232,232)
    slot(1,118,160,H==272 and 108 or W==800 and 114 or 128,55,1,gold)
    for i=2,5 do
      local y = 50+(i-2)*56
      box(i,236,y,244,56)
      slot(i,421,y+27,99,42,3,i<4 and white or gold)
    end
  elseif theme == 2 then
    slot(9,245,22,74,27,4,white)
    slot(10,379,23,164,26,4,black)
    for i=1,5 do
      local y = 51+(i-1)*46
      box(i,6,y,268,i==5 and 44 or 46)
      slot(i,211,y+22,94,35,3,white)
    end
  else
    slot(9,237,21,80,27,4,pink)
    slot(10,382,21,172,27,4,cyan)
    for i=1,2 do
      local x = 3+(i-1)*326
      box(i,x,54,148,132)
      slot(i,x+74,125,120,54,2,i==1 and pink or cyan)
    end
    for i=3,5 do
      local x = (i-3)*160
      box(i,x,198,160,80)
      slot(i,x+80,248,131,37,3,i==3 and cyan or i==4 and lime or pink)
    end
  end
end

local function open(path)
  local img = Bitmap.open(path)
  if img then
    local a,b = Bitmap.getSize(img)
    if a==W and b==H then return img end
  end
end
function home.start(number)
  if bitmap and number==theme then return true end
  bitmap, boxes, slots = nil, nil, nil
  if collectgarbage then collectgarbage("collect") end
  if not (Bitmap and Bitmap.open and Bitmap.getSize and lcd.drawBitmap and lcd.RGB) then return false end
  local file = string.format("%d-%dx%d.png",number,W,H)
  -- Only artwork is external. A missing image uses the coloured list.
  -- The two old locations support in-place upgrades from the root ZIP.
  for _,dir in ipairs({"/SCRIPTS/TOOLS/SQART/", "/SCRIPTS/SQELRS/art/", "/SCRIPTS/TOOLS/SCRIPTS/SQELRS/art/"}) do
    if pcall then
      local ok,res = pcall(open,dir..file)
      if ok then bitmap = res end
    else
      bitmap = open(dir..file)
    end
    if bitmap then break end
  end
  if not bitmap then return false end
  theme = number
  layout()
  return true
end

-- Cache font fitting and alignment until a live field changes.
local function label(i,s,color)
  local p = slots[i]
  if p.raw ~= s then
    p.raw = s
    local j,a,b = p.first
    while true do
      a,b = dimensions(s,j)
      if (a <= p.w and b <= p.h) or j == #fonts then break end
      j = j+1
    end
    if a > p.w then
      -- Bound the number of LCD measurements even for long module names.
      local lo,hi = 0,#s
      while hi-lo>1 do
        local n = math.floor((lo+hi)/2)
        if dimensions(string.sub(s,1,n).."...",j) <= p.w then lo=n else hi=n end
      end
      s = string.sub(s,1,lo).."..."
      a,b = dimensions(s,j)
    end
    p.str,p.font = s,fonts[j]
    p.tx,p.ty = p.x-math.floor(a/2),p.y-math.floor(b/2)
  end
  lcd.drawText(p.tx,p.ty,p.str,p.font + (color or p.color))
end

function home.draw(values,focus,handset,moduleName,banner)
  if not bitmap then return false end
  lcd.clear()
  lcd.drawBitmap(bitmap,0,0)
  if banner and banner ~= "" then
    lcd.drawFilledRectangle(0,0,W,Y(44),alert)
    label(11,banner)
  else
    label(9,handset or "")
    label(10,moduleName or "")
  end
  for i=1,5 do
    local s = values[i]
    label(i,s and s~="" and s or "--",(theme==2 or theme==4 or theme==5) and i==focus and accent or nil)
  end
  local r = boxes[focus]
  if theme==1 and focus==1 and lcd.drawCircle then
    local x,y = tall and 160 or X(118),tall and 151 or Y(162)
    local radius = tall and 98 or math.min(X(112),Y(112))
    for d=0,(W==800 and 3 or 2) do lcd.drawCircle(x,y,radius+d,accent) end
  elseif r then
    local x,y,a,b = r[1],r[2],r[3],r[4]
    lcd.drawRectangle(x,y,a,b,black,3)
    lcd.drawRectangle(x+1,y+1,a-2,b-2,accent,2)
  end
  return true
end
function home.hit(x,y)
  if not boxes or not x or not y then return end
  for i=1,8 do
    local r = boxes[i]
    if x>=r[1] and x<r[1]+r[3] and y>=r[2] and y<r[2]+r[4] then return i end
  end
end
return home
end

local function make_panel(...)
-- SQ ExpressLRS 0.1.3 | GPL-3.0
-- Native colour LCD settings, editor, command and confirmation views.
local P={}
local w,h=LCD_W,LCD_H
local floor=math.floor
local unit=w>=800 and 60 or h<=240 and 33 or 42
local pad=floor(unit*0.36)
local count=floor((h-unit*2)/unit+0.3)
local rowH=floor((h-unit*2)/count)
local rgb=lcd.RGB
local panel,ink,light,muted,accent,water,head
local top,first,nRows,buttons,dialog
local fill=lcd.drawFilledRectangle

function P.start(i)
  ink,light,muted=rgb(9,10,17),rgb(250,248,244),rgb(178,185,205)
  if i==5 then
    ink,light,muted=rgb(17,9,37),rgb(255,250,254),rgb(215,197,247)
    panel,water,accent,head=rgb(17,10,38),rgb(50,25,81),rgb(73,255,227),rgb(112,21,89)
  elseif i==4 then
    ink,light,muted=rgb(27,18,12),rgb(255,244,212),rgb(222,198,160)
    panel,water,accent,head=rgb(28,21,17),rgb(58,43,31),rgb(255,193,68),rgb(110,40,21)
  elseif i==1 then
    panel,water,accent,head=rgb(17,18,21),rgb(31,31,34),rgb(255,206,126),rgb(52,42,34)
  elseif i==2 then
    panel,water,accent,head=rgb(25,13,18),rgb(55,22,31),rgb(255,224,20),rgb(145,14,40)
  else
    panel,water,accent,head=rgb(14,10,33),rgb(37,21,66),rgb(51,245,248),rgb(77,25,107)
  end
end

local function text(x,y,s,flags,col,space,align)
  if not s or s=="" then return end
  local m=lcd.sizeText
  local a,b=m(s,flags)
  if a>space and flags~=SMLSIZE then
    flags=SMLSIZE
    a,b=m(s,flags)
  end
  if a>space then
    local n=math.max(1,floor(#s*space/a)-2)
    local original=s
    repeat
      s=string.sub(original,1,n).."..."
      a,b=m(s,flags)
      n=n-1
    until a<=space or n<=0
  end
  if align==1 then x=x-floor(a/2) elseif align==2 then x=x-a end
  lcd.drawText(x,floor(y-b/2),s,flags+col)
end

local function base(title,notice,side)
  lcd.clear()
  fill(0,0,w,h,panel)
  fill(0,0,w,unit,notice and rgb(142,21,36) or head)
  local size=side and unit*1.6 or 0
  text(pad,unit/2,notice or title,BOLD,light,w-2*pad-size)
  if side then text(w-pad,unit/2,side,SMLSIZE,notice and light or accent,size,2) end
  fill(0,unit-2,w,2,accent)
end
local function footer(t,primary)
  buttons=t
  for j=1,#t do
    local x=floor((j-1)*w/#t)
    local a=floor(j*w/#t)-x
    local sel=j==primary
    fill(x+1,h-unit,a-2,unit,sel and accent or water)
    text(x+floor(a/2),h-unit/2,t[j][1],BOLD,sel and ink or light,a-8,1)
  end
end
local nav={{"Back","exit"},{"Up","prev"},{"Down","next"},{"Open","enter"}}
function P.list(title,rows,idx,notice)
  dialog=false
  base(title,notice,idx.."/"..#rows)
  first=floor((idx-1)/count)*count+1
  nRows=math.min(count,#rows-first+1)
  for k=0,nRows-1 do
    local i=first+k
    local item=rows[i]
    local y=unit+k*rowH
    local sel=idx==i
    fill(0,y,w,rowH-1,sel and accent or (k%2==0 and panel or water))
    local right=item[2] or ""
    local len=right=="" and 0 or math.min(floor(w*.50),lcd.sizeText(right,BOLD)+pad)
    local cy=y+rowH/2
    text(pad,cy,item[1],sel and BOLD or 0,sel and ink or light,w-2*pad-len)
    text(w-pad,cy,right,BOLD,sel and ink or accent,len,2)
  end
  if #rows>count then
    local span=h-unit*2
    fill(w-4,unit+floor(span*(first-1)/#rows),4,floor(span*nRows/#rows),muted)
  end
  footer(nav,4)
end

local sets={
  edit={{"Cancel","exit"},{"-","prev"},{"+","next"},{"Review","enter"}},
  chars={{"Back","exit"},{"-","prev"},{"+","next"},{"Char","page"},{"Check","enter"}},
  save={{"Cancel","exit"},{"Save to device","enter"}},
  run={{"Cancel","exit"},{"Run command","enter"}},
  ask={{"Cancel","exit"},{"Confirm","enter"}},
  stop={{"Cancel","exit"}},
  wait={{"Back","exit"}},
  quit={{"Exit","exit"}},
  info={{"OK","enter"}},
  ack={{"Exit","exit"},{"Acknowledge","enter"}}
}
function P.dialog(title,device,value,detail,mode)
  dialog=true
  base(title)
  local mid=(h-unit*2)
  local x=floor(w/2)
  local function center(f,s,font,color)
    text(x,unit+mid*f,s,font,color,w-2*pad,1)
  end
  center(.17,device,BOLD,muted)
  center(.45,value,(#value<=12 and w>330) and DBLSIZE or MIDSIZE,accent)
  if detail and detail~="" then
    local a=lcd.sizeText(detail,0)
    if a>w-2*pad then
      local n=math.ceil(#detail/2)
      local j=n
      while j>n-8 and j>1 and string.sub(detail,j,j)~=" " do j=j-1 end
      if j<=n-8 or j<2 then j=n end
      center(.71,string.sub(detail,1,j),SMLSIZE,light)
      center(.85,string.sub(detail,j+1),SMLSIZE,light)
    else center(.78,detail,0,light) end
  end
  local t=sets[mode] or sets.info
  footer(t,(#t>1 or mode=="info") and #t or 0)
end
function P.hit(x,y)
  if x<0 or y<0 or x>=w or y>=h then return end
  if y>=h-unit and buttons then return buttons[1+floor(x*#buttons/w)][2] end
  if not dialog and first and y>=unit and y<unit+nRows*rowH then
    return first+floor((y-unit)/rowH)
  end
end
return P
end

local function make_mono(...)
-- SQ ExpressLRS 0.1.3 | GPL-3.0 | compact monochrome interface
local P={}
local n=math.floor(LCD_W/6)-1
local count=math.floor(LCD_H/9)-1
local labels={edit="+/-  ENT review",chars="PAGE char ENT review",save="ENT save / RTN back",
  run="ENT run / RTN back",ask="ENT yes / RTN cancel",stop="RTN cancel",wait="RTN back",
  quit="RTN exit",info="ENT OK",ack="ENT ack / RTN exit"}
function P.start() end
local function put(y,s,inv)
  lcd.drawText(1,y,string.sub(s or "",1,n),inv and INVERS or 0)
end
function P.list(title,rows,idx,notice)
  lcd.clear()
  put(0,notice or title,true)
  local first=math.floor((idx-1)/count)*count+1
  for i=first,math.min(first+count-1,#rows) do
    local row=rows[i]
    local s=row[2] or ""
    local y=10+(i-first)*9
    local k=math.max(5,n-#s-1)
    put(y,string.sub(row[1],1,k),i==idx)
    lcd.drawText(LCD_W-1,y,string.sub(s,1,n-k),RIGHT+(i==idx and INVERS or 0))
  end
end
function P.dialog(title,device,value,detail,mode)
  lcd.clear()
  put(0,title,true)
  put(10,device)
  put(20,value,true)
  local rest=#value>n and (string.sub(value,n+1).." "..detail) or detail
  for i=1,math.floor((LCD_H-39)/8) do
    put(22+8*i,string.sub(rest,n*(i-1)+1,n*i))
  end
  put(LCD_H-9,labels[mode])
end
function P.hit() end
return P
end

-- SQ control loop
local color=LCD_H>96 and lcd.RGB and lcd.sizeText
local P=color and make_panel() or make_mono()
local supported=make_edgetx_version()
local R,s,C,home,art,handset
local themes={"Black Label","Angry Karen","Full on Wild","Wild West","Grand Theft FPV"}
local nextVoiceAt=0
local labels={"Packet Rate","Max Power","Telem Ratio","Dynamic","Model Match","Bind","All settings","Theme"}
local focus,rev,short,values=1,-1,{},{}
local view,edit,message,toast,untilTime,lock
local rows,cache,drawType
local function skin()
  P.start(theme)
  art=home and home.start(theme)
  rev=-1
end
local function init()
  local _,id=getVersion()
  handset="EdgeTX"
  if type(id)=="string" and #id>0 and #id<=22 and string.match(id,"^[%w_%-]+$") then
    id=string.gsub(id,"%-simu$","")
    if #id>0 and string.lower(id)~="unknown" then handset=string.upper(id) end
  end
  if supported() and crossfireTelemetryPush and crossfireTelemetryPop then
    R=make_radio()
    s,C=R.s,R.C
    if color then home=make_home() end
  end
  skin()
  if collectgarbage then collectgarbage("collect") end
end

local function inform(title,value,extra)
  message={title,value,extra or ""}
end
local function say(text)
  toast=text
  untilTime=getTime()+230
end
local function row(t,a,b,f,action)
  t[#t+1]={a,b,f,action}
end
local function enter(title,folder,devices)
  view={parent=view,title=title,id=folder,devices=devices,index=1}
  if devices then R.discover() elseif folder then R.openFolder(folder) end
end
local function back()
  if view.remote and not R.setDevice(R.tx) then say("Device busy") return end
  view=view.parent
  cache=nil
end
local function getRows()
  if cache==view and view.rev==R.rev then return end
  rows={}
  cache=view
  view.rev=R.rev
  if view.devices then
    for _,d in ipairs(s.devices) do
      if d.id~=R.tx and d.fieldCount>0 then row(rows,d.name,"Open",d,"device") end
    end
    row(rows,"Scan again",">",nil,"scan")
  else
    for _,f in ipairs(s:fieldsInFolder(view.id)) do
      if not f.hidden then
        local v=f.type==C.FIELD_FOLDER and ">" or f.type==C.FIELD_COMMAND and "Run" or R.value(f)
        row(rows,f.name,v,f)
      end
    end
    if not view.id then
      if s.deviceId==R.tx then
        row(rows,"Other devices",">",nil,"devices")
        row(rows,"Link status",">",nil,"status")
      end
      row(rows,"Reload settings",">",nil,"reload")
    end
  end
  row(rows,"Back","<",nil,"back")
  view.index=math.min(view.index,#rows)
end
local function dashboard()
  if rev==R.rev then return end
  rev=R.rev
  short=R.shortcuts()
  values={}
  for i=1,5 do values[i]=R.value(short[i],nil,true) end
  if not art then
    rows={}
    for i=1,8 do row(rows,labels[i],values[i] or (i==8 and themes[theme] or ">")) end
  end
end
local function openField(f)
  if not f then
    say(s:isLoading() and "Loading module fields" or "Unavailable on this TX")
    return
  end
  if f.type==C.FIELD_FOLDER then enter(f.name,f.id) return end
  if f.type==C.FIELD_INFO or f.disabled then inform(f.name,R.value(f),"Read only") return end
  local why=R.deny(f)
  if why then inform(f.name,why,"Changes locked") return end
  local run=f.type==C.FIELD_COMMAND
  if not run and (f.value==nil or (f.type>3 and f.type~=C.FIELD_TEXT_SELECTION and f.type~=C.FIELD_STRING and f.type~=C.FIELD_FLOAT)) then
    inform(f.name,R.value(f),"Read only") return
  end
  edit={f=f,old=f.value,v=f.value,options=f.valuesRev,run=run,review=run,pos=1,name=f.name,kind=f.type}
  -- Cosmetic cue on opening the TX prompt only. No command until confirmation.
  if (theme==4 or theme==5) and run and s.deviceId==R.tx and string.lower(f.name)=="bind"
      and playFile and getTime()>=nextVoiceAt then
    nextVoiceAt=getTime()+500
    local path=theme==5 and "/SCRIPTS/TOOLS/SQART/vice.wav" or "/SCRIPTS/TOOLS/SQART/west.wav"
    if pcall then pcall(playFile,path) else playFile(path) end
  end
end
local function choose(item)
  if not item then return end
  local f,action=item[3],item[4]
  if action=="back" then back()
  elseif action=="reload" then R.reload() view.index=1
  elseif action=="devices" then enter("Other devices",nil,true)
  elseif action=="scan" then R.discover() say("Scanning for devices")
  elseif action=="device" then
    local why=R.deny()
    if why or not R.status.connected then say(why or "No receiver link")
    elseif R.setDevice(f.id) then enter(f.name) view.remote=true end
  elseif action=="status" then
    local st=R.status
    inform(handset.." / "..R.txName,R.banner() or (st.connected and "RX connected" or "No RX link"),
      "Bad / good packets   "..(st.lostPackets or "-").." / "..(st.receivedPackets or "-"))
  else openField(f) end
end
local function adjust(d)
  local f=edit.f
  local v=edit.v
  if f.type==C.FIELD_TEXT_SELECTION then
    repeat v=v+d until not f.values[v+1] or f.values[v+1]~=""
    if f.values[v+1] then edit.v=v end
  elseif f.type==C.FIELD_STRING then
    local pos=edit.pos
    local ch=(string.byte(v,pos) or 31)+d
    if ch>126 then ch=31 elseif ch<31 then ch=126 end
    if ch==31 then edit.v=string.sub(v,1,pos-1)..string.sub(v,pos+1)
    else edit.v=string.sub(v,1,pos-1)..string.char(ch)..string.sub(v,pos+1) end
  else
    local step=math.max(f.step or 1,1)
    local speed=getRotEncSpeed and getRotEncSpeed() or 1
    if speed>1 then
      local cap=math.floor(((f.max or 0)-(f.min or 0))/(20*step))
      step=step*math.max(1,math.min(speed,cap))
    end
    edit.v=math.min(f.max or 0,math.max(f.min or 0,v+d*step))
  end
end
local function editKey(key)
  local f=edit.f
  local why=R.deny(f)
  if why or edit.options~=f.valuesRev or edit.old~=f.value or edit.kind~=f.type or edit.name~=f.name then
    inform("Edit closed",why or "Field changed","Reopen the field to check its current value.")
    edit=nil
  elseif key=="exit" then edit=nil
  elseif edit.review then
    if key=="enter" then
      why=R.begin(f,edit.v)
      if why then inform(f.name,why) end
      edit=nil
    end
  elseif key=="enter" then
    if edit.v==edit.old then say("Unchanged") edit=nil
    else edit.review=true end
  elseif key=="next" or key=="prev" then
    adjust(key=="next" and 1 or -1)
  elseif f.type==C.FIELD_STRING and (key=="page" or key=="prevpage") then
    local last=math.min(f.maxlen or 32,#edit.v+1)
    edit.pos=1+(edit.pos-1+(key=="page" and 1 or -1))%math.max(1,last)
  end
end

local function control(key)
  if s.command or R.busy() then
    if key=="exit" then R.abort()
    elseif key=="enter" and s.command and s.command.status==C.CMD_ASKCONFIRM and drawType=="ask" then R.confirm() end
  elseif message then
    if key=="exit" or key=="enter" then message=nil end
  elseif edit then editKey(key)
  elseif view then
    getRows()
    if type(key)=="number" then
      if rows[key] then view.index=key choose(rows[key]) end
    elseif key=="enter" then choose(rows[view.index])
    elseif key=="next" then view.index=view.index%#rows+1
    elseif key=="prev" then view.index=(view.index-2)%#rows+1
    elseif key=="exit" then back() end
    if not view then rev=-1 end
  else
    dashboard()
    if key=="page" then enter("All settings")
    elseif key=="exit" then return 2
    elseif key=="next" then focus=focus%8+1
    elseif key=="prev" then focus=(focus-2)%8+1
    elseif key=="enter" or type(key)=="number" then
      if type(key)=="number" then focus=key end
      if focus==8 then theme=theme%#themes+1 skin()
      elseif focus==7 then enter("All settings")
      else openField(short[focus]) end
    end
  end
end

local function keyFor(e,t)
  if e==EVT_VIRTUAL_EXIT then return "exit"
  elseif e==EVT_VIRTUAL_ENTER then return "enter"
  elseif e==EVT_VIRTUAL_PREV or e==EVT_VIRTUAL_PREV_REPT then return "prev"
  elseif e==EVT_VIRTUAL_NEXT or e==EVT_VIRTUAL_NEXT_REPT then return "next"
  elseif e==EVT_VIRTUAL_NEXT_PAGE or e==EVT_PAGE_BREAK then return "page"
  elseif e==EVT_VIRTUAL_PREV_PAGE then return "prevpage"
  elseif e==EVT_TOUCH_TAP and t and t.x and t.y then
    if (t.tapCount or 1)>1 and (edit and edit.review or drawType=="ask" or drawType=="error") then return end
    if drawType=="art" then return home.hit(t.x,t.y) end
    return P.hit(t.x,t.y)
  end
end

local function drawEdit(name)
  local f=edit.f
  local old=R.value(f,edit.old)
  if edit.run then
    local bind=string.lower(f.name)=="bind"
    P.dialog(bind and "TX Bind" or "Run command?",name,f.name,
      bind and "Start TX binding? Put the receiver in bind mode." or "This action may interrupt the link.","run")
  elseif edit.review then
    local warn=string.find(string.lower(f.name),"packet",1,true) and "Rate change may drop the link." or "Confirm to write."
    P.dialog("Save "..f.name.."?",name,R.value(f,edit.v),"Was "..old.."  /  "..warn,"save")
  elseif f.type==C.FIELD_STRING then
    local v,pos=edit.v,edit.pos
    P.dialog(f.name,name,string.sub(v,1,pos-1).."["..(string.sub(v,pos,pos)~="" and string.sub(v,pos,pos) or "_").."]"..string.sub(v,pos+1),
      "Character "..pos.." / PAGE moves cursor","chars")
  else
    P.dialog(f.name,name,R.value(f,edit.v),"Current   "..old,"edit")
  end
end
local function draw()
  local banner=R.banner() or toast
  local name=(s.deviceId==R.tx and "TX   " or "Device   ")..(s.deviceName or "")
  drawType="panel"
  if s.command then
    local cmd=s.command
    local ask=cmd.status==C.CMD_ASKCONFIRM
    if ask then drawType="ask" end
    P.dialog(cmd.name,name,ask and "Confirm?" or "Running",cmd.info or "Waiting for device",ask and "ask" or "stop")
  elseif R.busy() then
    P.dialog("Verifying",name,R.waiting() or "Waiting", "Reading the setting back from the device.","wait")
  elseif message then
    P.dialog(message[1],name,message[2],message[3],"info")
  elseif edit then drawEdit(name)
  elseif view then
    getRows()
    if not banner and not view.devices and not s:isFolderLoaded(view.id) then
      local a,b=s:folderLoadProgress(view.id)
      banner=a and "Loading "..a.."/"..b or "Loading settings"
    end
    P.list(view.title,rows,view.index,banner)
  else
    dashboard()
    if art then
      drawType="art"
      home.draw(values,focus,handset,R.txName,banner)
    else P.list(themes[theme].." / "..R.txName,rows,focus,banner) end
  end
end

local function run(e,t)
  if e==nil then return 2 end
  local key=keyFor(e,t)
  if toast and (key or getTime()>untilTime) then toast=nil end
  local issue
  if not R then issue=supported() and "CRSF API unavailable" or "EdgeTX 2.12.1+ required"
  elseif not R.available() then issue="Select CRSF in model"
  else
    R.tick()
    if R.fault then issue=R.fault
    elseif R.rescan then issue="Waiting for TX status"
    elseif not R.txOK then issue="Looking for ELRS TX" end
  end
  if issue then
    if key=="exit" then return 2 end
    drawType="wait"
    P.dialog("SQ ELRS 0.1.3",handset,issue,"Check the model and transmitter module.","quit")
    return 0
  end
  if R.reset then
    R.reset=nil
    view,edit,message,cache=nil,nil,nil,nil
    if s.deviceId~=R.tx then
      enter("All settings")
      enter("Other devices",nil,true)
      enter(s.deviceName)
      view.remote=true
    end
    key=nil
  end
  if R.status.criticalError and s.deviceId==R.tx and not R.busy() then
    if key=="exit" then return 2 end
    if key=="enter" and lock then R.ack() end
    edit,message=nil,nil
    lock=true
    drawType="error"
    P.dialog("Module warning",R.txName,R.status.warning or "Module error","Acknowledge only when disarmed.","ack")
    return 0
  end
  if lock then key=nil lock=nil end
  if R.note then
    if string.sub(R.note,1,10)=="Read back:" then say(R.note)
    elseif string.sub(R.note,1,15)=="Command closed." then say(R.note)
    else inform("Check the device",R.note,"Reload the settings before continuing.") end
    R.note=nil
    key=nil
  end
  if R.finished then
    inform(R.finished.name,R.finished.text,"Verify the result on the device.")
    R.finished=nil
    key=nil
  end
  local result=control(key)
  if result then return result end
  draw()
  return 0
end
return {init=init,run=run,useLvgl=false}
