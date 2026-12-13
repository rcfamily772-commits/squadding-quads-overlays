import {openConnection, disarmCheck} from './serial.mjs';
export {crc8, frame, Replies} from './serial.mjs';
// Betaflight MSPv2. Portrait text and Profile 3 placement are separate actions.
export const tileRows = Array.from({length: 4}, (_, row) =>
  Array.from({length: 7}, (_, col) => 160 + 24 * row + col));

export async function checkController(request) {
  const fc = String.fromCharCode(...await request(2));
  const api = await request(1);
  if (fc !== 'BTFL' || api[1] !== 1 || !(api[2] >= 47)) throw Error('Requires Betaflight MSP API 1.47 or later with four Custom Message elements.');
  return disarmCheck(request);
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
export const messageItemIds = [81,82,83,84];

export function readLayout(data) {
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

if (typeof document !== "undefined" && document.querySelector("#centre")) {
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
