function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// A stored ZIP entry keeps the SD-relative folder structure on browsers without folder access.
export async function zipCallout(path, blob) {
  const name = new TextEncoder().encode(path);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const checksum = crc32(bytes);
  function header(length, signature) {
    const view = new DataView(new ArrayBuffer(length));
    view.setUint32(0, signature, true);
    return view;
  }
  const local = header(30, 0x04034b50);
  local.setUint16(4, 20, true);
  local.setUint16(6, 0x800, true);
  local.setUint16(12, 33, true);
  local.setUint32(14, checksum, true);
  local.setUint32(18, bytes.length, true);
  local.setUint32(22, bytes.length, true);
  local.setUint16(26, name.length, true);
  const central = header(46, 0x02014b50);
  central.setUint16(4, 20, true);
  central.setUint16(6, 20, true);
  central.setUint16(8, 0x800, true);
  central.setUint16(14, 33, true);
  central.setUint32(16, checksum, true);
  central.setUint32(20, bytes.length, true);
  central.setUint32(24, bytes.length, true);
  central.setUint16(28, name.length, true);
  const end = header(22, 0x06054b50);
  end.setUint16(8, 1, true);
  end.setUint16(10, 1, true);
  end.setUint32(12, 46 + name.length, true);
  end.setUint32(16, 30 + name.length + bytes.length, true);
  return new Blob([local, name, bytes, central, name, end], { type: 'application/zip' });
}

async function lookup(parent, name, method) {
  try { return await parent[method](name); }
  catch (error) { if (error.name === 'NotFoundError') return null; throw error; }
}

export async function locateDestination(selected, route) {
  const dirs = [...route.dirs];
  let dir = selected;
  if (selected.name.toUpperCase() === 'SOUNDS') {
    if (dirs.shift() !== 'SOUNDS') throw new Error('This Lua prompt goes in SCRIPTS. Choose the radio SD root or use the SD ZIP.');
  } else {
    if (!await lookup(selected, 'SOUNDS', 'getDirectoryHandle')) {
      throw new Error('Choose the radio’s SOUNDS folder or the SD card that contains it.');
    }
  }
  const resolved = [];
  for (const part of dirs) {
    let name = part;
    let next = await lookup(dir, name, 'getDirectoryHandle');
    if (!next && route.modelName && part === route.dirs.at(-1) && route.modelName !== part) {
      next = await lookup(dir, route.modelName, 'getDirectoryHandle');
      if (next) name = route.modelName;
    }
    dir = next || await dir.getDirectoryHandle(name, { create: true });
    resolved.push(name);
  }
  if (selected.name.toUpperCase() === 'SOUNDS') resolved.unshift('SOUNDS');
  const handle = await lookup(dir, route.filename, 'getFileHandle');
  return { dir, filename: route.filename, path: [...resolved, route.filename].join('/'), original: handle && await handle.getFile() };
}

export async function writeVerified(target, blob) {
  const current = await lookup(target.dir, target.filename, 'getFileHandle');
  if (Boolean(current) !== Boolean(target.original)) throw new Error('The destination changed. Select it again before copying.');
  if (current) {
    const file = await current.getFile();
    if (file.lastModified !== target.original.lastModified || file.size !== target.original.size)
      throw new Error('The existing file changed. Select it again before replacing it.');
  }
  const handle = current || await target.dir.getFileHandle(target.filename, { create: true });
  const stream = await handle.createWritable();
  try {
    await stream.write(blob);
    await stream.close();
  } catch (error) {
    try { await stream.abort(); } catch {}
    throw error;
  }
  const actual = await handle.getFile();
  if (actual.size !== blob.size) throw new Error('File size verification failed. Check the card before ejecting.');
  const expected = new Uint8Array(await blob.arrayBuffer());
  const readback = new Uint8Array(await actual.arrayBuffer());
  if (!expected.every((byte, index) => byte === readback[index]))
    throw new Error('The copied WAV did not pass verification. Check the card before ejecting.');
}

export function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 45000);
}
