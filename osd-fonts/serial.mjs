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
    for (const byte of chunk) this.bytes.push(byte);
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

export async function openConnection(port) {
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

export async function disarmCheck(request) {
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
