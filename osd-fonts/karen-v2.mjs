// Angry Karen v0.0.2, analogue. One shared MAX7456 font, four text slots.
// The eyes occupy the gap above the SQ boot logo. The portrait is at its left.
import {checkController, messageItemIds, readLayout} from './setup.mjs?v=4';

const six = first => Array.from({length:6}, (_,i) => first+i);
export const eyeStrip = six(173);
export const portrait = [six(160),six(184),six(208)];
export const messages = [eyeStrip,...portrait];
export function profileAt(throttle) {
  return throttle >= 90 ? 3 : throttle >= 75 ? 2 : 1;
}
export function stageRows(profile) {
  return profile === 3 ? portrait : profile === 2 ? [eyeStrip] : [];
}
export function positionsFor(standard, previous) {
  if (!['pal','ntsc'].includes(standard)) throw Error('Choose the camera’s actual PAL or NTSC signal.');
  const centre = standard === 'pal' ? 7 : 6;  // upper middle for a 16-row PAL screen
  const y = [centre,centre-1,centre,centre+1];
  // Preserve type. Clear old visibility, x6 and coordinates. Rows 1 and 3
  // share a position but can never be visible on the same profile.
  return previous.map((old,i) => (old & 0xc000) | (i ? 0x2000 : 0x1000) | (y[i]<<5) | 12);
}
export async function inspectKaren(request) {
  const disarmed = await checkController(request);
  const data = await request(84);
  if ((data[0]&0x40) || data[1] === 3) throw Error('This edition needs an analogue OSD. For digital, open Karen Classic.');
  if ((data[0]&0x31)!==0x31 || ![0,1,2].includes(data[1])) throw Error('No powered MAX7456-compatible OSD found. Check the board and its power supply.');
  const layout = readLayout(data);
  return {disarmed, layout};
}

export async function writeKaren(request, format, report=()=>{}) {
  // Verify capabilities and camera format before changing a single message.
  const {disarmed,layout} = await inspectKaren(request);
  const configured = ['auto','pal','ntsc'][layout.video];
  const standard = format === 'auto' ? configured : format;
  if (configured !== 'auto' && standard !== configured) throw Error('The selected camera format differs from the FC setting.');
  const next = positionsFor(standard,layout.positions);
  await disarmed();
  for (const [i,row] of messages.entries()) {
    report(i ? 'Writing face row '+i+' of 3…' : 'Writing the eyes…');
    await request(0x3007,[7+i,row.length,...row]);
  }
  await disarmed();
  report('Placing the eyes on Profile 2 and the face on Profile 3…');
  for (const [i,v] of next.entries()) {
    if (v !== layout.positions[i]) await request(85,[messageItemIds[i],v&255,v>>8,1]);
  }
  const check=readLayout(await request(84));
  if (check.video !== layout.video || !next.every((v,i)=>check.positions[i]===v)) {
    throw Error('The FC did not confirm the profile positions. Changes were not saved.');
  }
  await disarmed();
  report('Positions verified. Saving…');
  await request(250);
  return standard.toUpperCase()+' saved. Power-cycle, then check the eyes on Profile 2 and the full face on Profile 3.';
}
