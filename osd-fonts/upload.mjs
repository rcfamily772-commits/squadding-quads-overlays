import {disarmCheck} from './serial.mjs';
import {glyphCount, recordSize, visibleSize} from './catalogue.mjs';

// Commands and OSD capability bits follow Betaflight src/main/msp/msp.c.
export async function uploadFont(request, font, progress = () => {}) {
  if (!(font instanceof Uint8Array) || font.length !== glyphCount * recordSize) throw Error('Font data is incomplete.');
  if (String.fromCharCode(...await request(2)) !== 'BTFL') throw Error('Select a Betaflight flight controller.');
  const disarmed = await disarmCheck(request);
  const [flags, video] = await request(84);
  if ((flags & 64) || video === 3) throw Error('Digital OSD detected. Use the goggles installation guide below.');
  if ((flags & 0x31) !== 0x31 || ![0,1,2].includes(video)) {
    throw Error('No powered MAX7456-compatible analogue OSD detected. If this board needs battery power for OSD, remove the props, power the quad and reconnect.');
  }
  await request(99,[1,0]); // Hold Betaflight’s USB arming inhibit throughout the write.
  let acknowledged = 0;
  try {
    await disarmed();
    for (let address = 0; address < glyphCount; address++) {
      const start = address * recordSize;
      await request(87, [address, ...font.subarray(start, start + visibleSize)]);
      acknowledged++;
      progress(acknowledged, glyphCount);
    }
  } catch (error) {
    throw Error(`${error.message} ${acknowledged}/256 glyphs acknowledged. Power-cycle the quad, then upload the complete font again.`);
  } finally {
    // On a lost cable or power, a power cycle clears the inhibit.
    if (acknowledged !== glyphCount) { try { await request(99,[0,0]); } catch {} }
  }
  try { await request(68,[0]); }
  catch { return 'All 256 glyphs acknowledged. Power-cycle the quad to finish, then check the goggles.'; }
  return 'All 256 glyphs acknowledged. The quad is restarting. Check the font in your goggles.';
}
