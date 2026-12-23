'use strict';
// Run on a dedicated worker. Use a new Lua state, separate from fengari-web's JS bridge.
self.window = self;
importScripts('../pack-lottery/test-bench/vendor/fengari.js');
const {lua, lauxlib: aux, lualib: libs, to_luastring: str} = self.fengari;
const utf = new TextDecoder();
let L, batch, chars, exhausted;

function fail(message) {
  return aux.luaL_error(L, str(message));
}
function read(i, max = 2048) {
  const b = lua.lua_tolstring(L, i);
  return b ? utf.decode(b.subarray(0, max)) : 'Lua error';
}
function checked(code) {
  if (code !== lua.LUA_OK) throw Error(read(-1));
  if (exhausted) throw Error('Lua frame exceeded its instruction budget.');
}
function compile(source, name) {
  if (typeof source !== 'string' || source.length > 512 * 1024) throw Error('Use a text Lua script under 512 KiB.');
  const bytes = str(source.replace(/^\uFEFF/, ''));
  checked(aux.luaL_loadbufferx(L, bytes, bytes.length, str('@' + name), str('t')));
}
// Copy data into native Lua tables. Never give the script JS objects or JS userdata.
function push(value, depth = 0) {
  if (depth > 5) throw Error('Input table is too deep.');
  if (value == null) lua.lua_pushnil(L);
  else if (typeof value === 'string') lua.lua_pushstring(L, str(value));
  else if (typeof value === 'boolean') lua.lua_pushboolean(L, value);
  else if (typeof value === 'number') {
    if (Number.isInteger(value) && (value|0) === value) lua.lua_pushinteger(L, value);
    else lua.lua_pushnumber(L, value);
  } else {
    lua.lua_newtable(L);
    const list = Array.isArray(value);
    for (const [k,v] of Object.entries(value)) {
      push(v, depth + 1);
      if (list) lua.lua_rawseti(L,-2,Number(k)+1);
      else lua.lua_setfield(L,-2,str(k));
    }
  }
}
function output() {
  const count = lua.lua_gettop(L);
  if (count > 10) return fail('Too many LCD parameters.');
  const row = [];
  for (let i=1; i<=count; i++) {
    const type = lua.lua_type(L,i);
    if (type === lua.LUA_TSTRING) {
      const s = read(i);
      chars += s.length;
      if (chars > 65536) return fail('Too much text in one frame.');
      row.push(s);
    } else if (type === lua.LUA_TNUMBER) {
      const n = lua.lua_tonumber(L,i);
      if (!Number.isFinite(n) || Math.abs(n) > 0xffffffff) return fail('Invalid LCD value.');
      row.push(n);
    } else return fail('Expected a string or number in LCD call.');
  }
  if (row[0] === 'log') {
    if (batch.logs.length < 25) batch.logs.push(row[1]);
    else if (batch.logs.length === 25) batch.logs.push('Further output omitted for this frame.');
  } else {
    if (batch.commands.length >= 2048) return fail('Over 2048 drawing commands in one frame.');
    batch.commands.push(row);
  }
  return 0;
}
function reset(data) {
  if (L) lua.lua_close(L);
  L = aux.luaL_newstate();
  for (const [name, lib] of Object.entries({_G:'base', math:'math', table:'table', string:'string', utf8:'utf8'})) {
    aux.luaL_requiref(L, str(name), libs['luaopen_'+lib], 1);
    lua.lua_pop(L,1);
  }
  for (const name of ['load', 'loadfile', 'dofile', 'collectgarbage', 'print']) {
    lua.lua_pushnil(L);
    lua.lua_setglobal(L, str(name));
  }
  compile(data.adapter, 'adapter.lua');
  push(data.width); push(data.height); push(data.images || []);
  lua.lua_pushcfunction(L, output);
  checked(lua.lua_pcall(L,4,1,0)); // Keep the frame callback on the stack.
}
function frame(data) {
  const init = typeof data.source !== 'undefined';
  if (init) reset(data);
  if (!L || lua.lua_gettop(L) !== 1) throw Error('Run the script again.');
  lua.lua_pushvalue(L,1);
  if (init) compile(data.source, String(data.filename || 'main.lua').slice(-160));
  else lua.lua_pushnil(L);
  push(data.event || 'NONE'); push(data.touch); push(data.values || {}); push(data.time || 0);
  lua.lua_sethook(L, () => {
    exhausted = true;
    return fail('Lua frame exceeded its instruction budget. Check for an infinite loop.');
  },lua.LUA_MASKCOUNT,300000);
  checked(lua.lua_pcall(L,5,2,0));
  batch.kind = read(-2);
  batch.done = lua.lua_toboolean(L,-1);
  lua.lua_pop(L,2);
}
self.onmessage = ({data}) => {
  batch = {commands:[], logs:[]};
  chars = 0;
  exhausted = false;
  try {
    frame(data);
    self.postMessage(batch);
  } catch (e) {
    self.postMessage({error:String(e.message || e).slice(0,2048)});
    if (L) lua.lua_close(L);
    L = null;
  }
};
