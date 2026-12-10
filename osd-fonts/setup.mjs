// Betaflight MSPv2. Only the four custom text slots and EEPROM save are written.
export const tileRows = Array.from({length: 4}, (_, row) =>
  Array.from({length: 7}, (_, col) => 160 + 24 * row + col));

export function crc8(bytes) {
  let value = 0;
  for (const byte of bytes) {
    value ^= byte;
    for (let k = 0; k < 8; k++) value = ((value << 1) ^ (value & 128 ? 0xd5 : 0)) & 255;
  }
  return value;
}

export function frame(cmd, body = [], direction = 60) {
  const data = [0, cmd & 255, cmd >> 8, body.length & 255, body.length >> 8, ...body];
  return Uint8Array.from([36, 88, direction, ...data, crc8(data)]);
}

export class Replies {
  bytes = [];
  push(chunk) {
    this.bytes.push(...chunk);
    const out = [];
    while (this.bytes.length >= 3) {
      const b = this.bytes;
      if (b[0] !== 36 || b[1] !== 88 || ![62,33].includes(b[2])) { b.shift(); continue; }
      if (b.length < 8) break;
      const size = b[6] | (b[7] << 8);
      if (size > 1024) { b.shift(); continue; }
      if (b.length < size + 9) break;
      const f = b.splice(0, size + 9);
      if (crc8(f.slice(3,-1)) === f.at(-1)) out.push({ok:f[2] === 62, cmd:f[4] | (f[5]<<8), data:f.slice(8,-1)});
    }
    return out;
  }
}

async function openConnection(port) {
  await port.open({baudRate:115200});
  const reader = port.readable.getReader();
  const writer = port.writable.getWriter();
  const decoder = new Replies();
  let pending = null, closed = false, stopped = false;
  function finish(error, data) {
    if (!pending) return;
    const {resolve,reject,timer} = pending;
    clearTimeout(timer); pending = null;
    if (error) reject(error); else resolve(data);
  }
  const loop = (async () => {
    try {
      while (!closed) {
        const {value,done} = await reader.read();
        if (done) break;
        for (const response of decoder.push(value)) {
          if (response.cmd === pending?.cmd) finish(response.ok ? null : Error('Betaflight rejected command ' + response.cmd + '.'), response.data);
        }
      }
    } catch (e) { finish(e); }
    finally { stopped = true; finish(Error('USB connection ended.')); }
  })();
  return {
    async request(cmd, data = []) {
      if (closed || stopped) throw Error('USB connection ended.');
      if (pending) throw Error('Another command is pending.');
      return new Promise((resolve,reject) => {
        pending = {cmd,resolve,reject,timer:setTimeout(() => finish(Error('No acknowledgement from the flight controller.')),3500)};
        writer.write(frame(cmd,data)).catch(e => finish(e));
      });
    },
    async close() {
      closed = true;
      try { await reader.cancel(); await loop; }
      finally { reader.releaseLock(); writer.releaseLock(); await port.close(); }
    }
  };
}

export async function updateRows(request,clear,report = () => {}) {
  const fc = String.fromCharCode(...await request(2));
  const api = await request(1);
  if (fc !== 'BTFL' || api[1] !== 1 || !(api[2] >= 47)) throw Error('Requires Betaflight MSP API 1.47 or later with four Custom Message elements.');
  const ids = await request(119,[0]);
  const arm = ids.indexOf(0);
  async function disarmed() {
    const s = await request(101);
    if (arm < 0 || arm >= 32 || s.length < 10) throw Error('Cannot verify disarmed state.');
    if (s[6+(arm>>3)] & (1<<(arm%8))) throw Error('Disarm the flight controller first.');
  }
  await disarmed();
  for (let i=0;i<tileRows.length;i++) {
    const row = clear ? [] : tileRows[i];
    report('Writing portrait row '+(i+1)+' of 4…');
    await request(0x3007,[7+i,row.length,...row]);
  }
  await disarmed();
  report('Saving the four rows…');
  await request(250);
}

if (typeof document !== 'undefined') {
  const install=document.querySelector('#write'), clear=document.querySelector('#clear'), status=document.querySelector('#usb-status');
  if (install && clear && status) {
    async function run(clearRows) {
      if (!navigator.serial) { status.textContent='Open this page in desktop Chrome or Edge for USB setup.'; return; }
      let port;
      try { port=await navigator.serial.requestPort(); } catch (e) { status.textContent=e.name==='NotFoundError'?'No device selected.':e.message; return; }
      install.disabled = clear.disabled = true;
      let connection;
      try {
        status.textContent='Checking flight controller…';
        connection=await openConnection(port);
        await updateRows(connection.request,clearRows,t => status.textContent=t);
        status.textContent=clearRows?'Four custom messages cleared and saved.':'Four portrait rows saved. Power-cycle, then check the display in your goggles.';
      } catch (e) {
        status.textContent=e.message+' If a write started, power-cycle before saving other settings. Reconnect and verify the display.';
      } finally {
        if (connection) { try {await connection.close();} catch { /* port may already be disconnected */ } }
        install.disabled = clear.disabled = false;
      }
    }
    install.onclick=()=>run(false);
    clear.onclick=()=>run(true);
  }
}
