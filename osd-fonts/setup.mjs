// Betaflight MSPv2. Portrait text and Profile 3 placement are separate actions.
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

async function checkController(request) {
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
  return disarmed;
}

export async function updateRows(request,clear,report = () => {}) {
  const disarmed = await checkController(request);
  for (let i=0;i<tileRows.length;i++) {
    const row = clear ? [] : tileRows[i];
    report('Writing portrait row '+(i+1)+' of 4…');
    await request(0x3007,[7+i,row.length,...row]);
  }
  await disarmed();
  report('Saving the four rows…');
  await request(250);
}

// Stable OSD item IDs from Betaflight osd_items_e, APIs 1.47 through 1.49.
const messageItemIds = [81,82,83,84];

function readLayout(data) {
  const count = data[7];
  if (!(data[0] & 1) || !(count > messageItemIds[3])) throw Error('The FC must expose four Custom Message elements.');
  const stats = 10 + 2 * count;
  const timers = stats + 1 + data[stats];
  const profiles = timers + 1 + 2 * data[timers] + 7;
  if (!(profiles < data.length) || data[profiles] !== 3) throw Error('Three OSD profiles are required for the throttle trigger.');
  const positions = messageItemIds.map(id => data[10+2*id] | (data[11+2*id] << 8));
  return {video: data[1], positions};
}

function centredRows(cols,rows,old) {
  if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols < 7 || cols > 63 || rows < 4 || rows > 31) {
    throw Error('The FC returned an invalid canvas size. Connect the goggles or use manual placement.');
  }
  const x = Math.floor((cols-7)/2);
  const y = Math.floor((rows-4)/2);
  // x uses five low bits and a sixth at bit 10. Y starts at bit 5,
  // Profile 3 is bit 13, and the two upper bits preserve the element type.
  const positions = old.map((v,i) => (v & 0xc000) | 0x2000 | ((x & 32)<<5) | (x & 31) | ((y+i)<<5));
  return {x,y,positions};
}

export async function centreRows(request,format,report = () => {}) {
  const disarmed = await checkController(request);
  const layout = readLayout(await request(84));
  let dims;
  if (layout.video === 3) {
    if (format !== 'auto') throw Error('The FC is set to HD. Choose FC video setting for its reported canvas.');
    dims = await request(189);
    if (dims.length !== 2) throw Error('No HD canvas dimensions returned.');
  } else if (layout.video === 0 || layout.video === 1 || layout.video === 2) {
    const configured = ['auto','pal','ntsc'][layout.video];
    const standard = format === 'auto' ? configured : format;
    if (configured !== 'auto' && configured !== standard) throw Error('The selected analogue standard differs from the FC setting.');
    if (standard !== 'pal' && standard !== 'ntsc') throw Error('The FC uses AUTO. Select the actual PAL or NTSC camera signal, then try again.');
    dims = [30, standard === 'pal' ? 16 : 13];
  } else throw Error('Unrecognised video system. Use manual placement.');
  const {x,y,positions} = centredRows(dims[0],dims[1],layout.positions);
  if (!positions.every((v,i)=>v === layout.positions[i])) {
    for (let i=0;i<positions.length;i++) {
      if (positions[i] === layout.positions[i]) continue;
      const v = positions[i];
      report('Centring portrait row '+(i+1)+' of 4…');
      await request(85,[messageItemIds[i],v & 255,v >> 8,1]);
    }
    const readback = readLayout(await request(84));
    if (!positions.every((v,i)=>v === readback.positions[i])) throw Error('The FC did not confirm all four positions.');
  }
  // An interrupted earlier attempt can leave correct positions only in RAM.
  // Always persist on this explicit save action, including after a retry.
  await disarmed();
  await request(250);
  return 'Centred on Profile 3, column '+x+', rows '+y+'–'+(y+3)+' ('+dims.join(' × ')+'). Power-cycle to check in the goggles.';
}

if (typeof document !== 'undefined') {
  const buttons = [...document.querySelectorAll('#write,#clear,#centre')];
  const status = document.querySelector('#usb-status');
  const layoutStatus = document.querySelector('#layout-status');
  const format = document.querySelector('#canvas-format');
  async function run(action) {
    const target = action === 'centre' ? layoutStatus : status;
    if (!navigator.serial) { target.textContent='Open this page in desktop Chrome or Edge for USB setup.'; return; }
    buttons.forEach(b=>b.disabled=true);
    let connection;
    try {
      const port = await navigator.serial.requestPort();
      target.textContent='Checking flight controller…';
      connection = await openConnection(port);
      const report = t => target.textContent=t;
      if (action === 'centre') {
        target.textContent=await centreRows(connection.request,format.value,report);
      } else {
        await updateRows(connection.request,action === 'clear',report);
        target.textContent=action === 'clear'?'Four custom messages cleared and saved.':'Four portrait rows saved. Centre them in step 3.';
      }
    } catch (e) {
      target.textContent=e.name==='NotFoundError'?'No device selected.':e.message+' If a write started, power-cycle before saving other settings and retry.';
    } finally {
      if (connection) { try {await connection.close();} catch { /* USB may have disconnected */ } }
      buttons.forEach(b=>b.disabled=false);
    }
  }
  for (const button of buttons) button.onclick=()=>run(button.id);
}
