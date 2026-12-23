/* Local-only EdgeTX packages. Files stay in memory and no path is fetched or written. */
(() => {
  'use strict';
  const MiB = 1024 * 1024;
  const utf8 = new TextDecoder('utf-8', {fatal: true});
  const badZip = () => Error('This ZIP is damaged or has an unsupported structure. Try exporting it again.');
  const crcTable = Uint32Array.from({length: 256}, (_, n) => {
    for (let i = 0; i < 8; i++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0);
    return n;
  });

  function cleanPath(name) {
    const path = name.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '');
    if (!path || path.length > 512 || /[\x00-\x1f\x7f:]/.test(path) ||
        path.replace(/\/$/, '').split('/').some(p => !p || p === '..' || p === '.')) {
      throw Error('The package contains an invalid path. Use relative paths without parent references.');
    }
    return path;
  }

  function script(path, bytes) {
    if (bytes.length > MiB / 2) throw Error('Each Lua script must be 512 KiB or smaller.');
    let source;
    try { source = utf8.decode(bytes); } catch { throw Error('Save the Lua script as UTF-8 text.'); }
    if (source.includes('\0') || source.startsWith('\x1bLua')) throw Error('Please use Lua source code, not a compiled script.');
    return {path, name: path.split('/').pop(), source};
  }

  // The central directory records the correct compressed sizes even with data descriptors.
  function list(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const u16 = p => view.getUint16(p, true);
    const u32 = p => view.getUint32(p, true);
    let end = bytes.length - 22;
    const min = Math.max(0, end - 65535);
    while (end >= min && (u32(end) !== 0x06054b50 || end + 22 + u16(end+20) !== bytes.length)) end--;
    if (end < min) throw badZip();
    const count = u16(end+10);
    if (u32(end+4) || u16(end+8) !== count || count === 65535) throw Error('Use a single standard ZIP file without ZIP64.');
    if (count > 512) throw Error('Use a ZIP with at most 512 entries.');
    const start = u32(end+16);
    if (start + u32(end+12) !== end) throw badZip();
    const items = [], paths = new Set();
    let total = 0, luaCount = 0, bitmapCount = 0, offset = start;
    for (let i = 0; i < count; i++) {
      const at = offset;
      if (at + 46 > end || u32(at) !== 0x02014b50) throw badZip();
      const length = u16(at+28);
      offset += 46 + length + u16(at+30) + u16(at+32);
      if (offset > end) throw badZip();
      if (u16(at+8) & 1) throw Error('Remove password protection from the ZIP first.');
      const size = u32(at+24), packed = u32(at+20), method = u16(at+10), local = u32(at+42);
      if (size === 0xffffffff || packed === 0xffffffff || local === 0xffffffff) throw badZip();
      total += size;
      if (total > 32 * MiB) throw Error('The unpacked ZIP must be 32 MiB or smaller.');
      const rawName = bytes.subarray(at+46, at+46+length);
      let name;
      try { name = utf8.decode(rawName); } catch { throw Error('Use UTF-8 file names in the ZIP.'); }
      if (name === './') continue;
      const path = cleanPath(name);
      if (/(^|\/)(__MACOSX\/|\._)/i.test(path) || !/\.(lua|png|bmp)$/i.test(path)) continue;
      if (method !== 0 && method !== 8) throw Error('Use a standard ZIP with stored or DEFLATE compression.');
      const isLua = /\.lua$/i.test(path);
      if (isLua) {
        if (++luaCount > 32) throw Error('Include at most 32 Lua scripts in one ZIP.');
        if (size > MiB / 2) throw Error('Each Lua script must be 512 KiB or smaller.');
      } else {
        if (++bitmapCount > 128) throw Error('Include at most 128 bitmap files in one ZIP.');
        if (size > 4 * MiB) throw Error('Each bitmap file must be 4 MiB or smaller.');
      }
      // Treat a wrapping release directory as outside the virtual radio storage.
      const root = path.search(/(?:^|\/)(?:SCRIPTS|IMAGES|WIDGETS|THEMES)\//i);
      const pathOnRadio = root > 0 ? path.slice(root+1) : path;
      const key = pathOnRadio.toLowerCase();
      if (paths.has(key)) throw Error('Two files use the same radio path. Open one installation at a time.');
      paths.add(key);
      if (local + 30 > start || u32(local) !== 0x04034b50 || u16(local+8) !== method ||
          u16(local+26) !== length || (u16(local+6) & 1)) throw badZip();
      const pos = local + 30 + length + u16(local+28);
      if (pos + packed > start || !rawName.every((byte, j) => bytes[local+30+j] === byte)) throw badZip();
      items.push({path: pathOnRadio, isLua, pos, packed, size, method, crc: u32(at+16), local});
    }
    if (offset !== end) throw badZip();
    if (!luaCount) throw Error('No .lua file found. Select a Lua source file or a ZIP containing one.');
    // Reject shared or overlapping payloads before doing any decompression.
    items.sort((a,b) => a.local - b.local);
    for (let i = 1; i < items.length; i++) {
      if (items[i].local < items[i-1].pos + items[i-1].packed) throw badZip();
    }
    return items;
  }

  async function unpack(bytes, item) {
    const {pos, packed, size, method, crc} = item;
    let data = bytes.subarray(pos, pos+packed);
    if (method === 8) {
      let inflate;
      try { inflate = new DecompressionStream('deflate-raw'); }
      catch { throw Error('Use a current browser for compressed ZIPs, or select a .lua file.'); }
      const reader = new Blob([data]).stream().pipeThrough(inflate).getReader();
      data = new Uint8Array(size);
      let cursor = 0;
      try {
        while (true) {
          const {value, done} = await reader.read();
          if (done) break;
          if (cursor + value.byteLength > size) {
            await reader.cancel();
            throw badZip();
          }
          data.set(value, cursor);
          cursor += value.byteLength;
        }
      } catch { throw badZip(); }
      if (cursor !== size) throw badZip();
    } else if (packed !== size) throw badZip();
    let c = 0xffffffff;
    for (let i = 0; i < data.length; i++) c = (c >>> 8) ^ crcTable[(data[i] ^ c) & 255];
    if ((~c >>> 0) !== crc) throw badZip();
    return data;
  }

  function dimensions(path, bytes) {
    const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let width, height, type;
    if (/\.png$/i.test(path) && bytes.length >= 33 && d.getUint32(0) === 0x89504e47 &&
        d.getUint32(4) === 0x0d0a1a0a && d.getUint32(8) === 13 && d.getUint32(12) === 0x49484452) {
      width = d.getUint32(16);
      height = d.getUint32(20);
      type = 'image/png';
    } else if (/\.bmp$/i.test(path) && bytes.length >= 54 && d.getUint16(0) === 0x424d &&
               [40,52,56,108,124].includes(d.getUint32(14,true)) && [0,3].includes(d.getUint32(30,true))) {
      width = d.getInt32(18,true);
      height = Math.abs(d.getInt32(22,true));
      type = 'image/bmp';
    } else throw Error('Invalid bitmap. Use PNG or uncompressed Windows BMP files.');
    if (width < 1 || height < 1 || width > 2048 || height > 2048) throw Error('Bitmap dimensions must be between 1 and 2048 pixels per side.');
    return {width, height, type};
  }

  const rank = path => /(^|\/)SCRIPTS\/TOOLS\/[^/]+\.lua$/i.test(path) ? 0 :
    /(^|\/)main\.lua$/i.test(path) ? 1 : /(^|\/)TOOLS\/[^/]+\.lua$/i.test(path) ? 2 : 3;

  window.readPack = async function readPack(file) {
    const zip = /\.zip$/i.test(file.name);
    if (!zip && !/\.lua$/i.test(file.name)) throw Error('Choose a .lua file or an EdgeTX .zip package.');
    if (file.size > (zip ? 16 * MiB : MiB / 2)) throw Error(zip ? 'The ZIP must be 16 MiB or smaller.' : 'Each Lua script must be 512 KiB or smaller.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!zip) return {scripts:[script(cleanPath(file.name), bytes)], images:[]};
    const scripts = [], images = [];
    let pixels = 0;
    try {
      for (const item of list(bytes)) {
        const data = await unpack(bytes, item);
        if (item.isLua) {
          scripts.push(script(item.path, data));
          continue;
        }
        const {width, height, type} = dimensions(item.path, data);
        pixels += width * height;
        if (pixels > 8000000) throw Error('Keep the combined image size under 8 megapixels.');
        let image;
        try { image = await createImageBitmap(new Blob([data], {type})); }
        catch { throw Error('Could not open a bitmap. Use PNG or uncompressed Windows BMP files.'); }
        if (image.width !== width || image.height !== height) {
          image.close();
          throw Error('The bitmap size is inconsistent.');
        }
        images.push({path: '/' + item.path, width, height, image});
      }
      scripts.sort((a, b) => rank(a.path) - rank(b.path) || a.path.length - b.path.length || a.path.localeCompare(b.path));
      return {scripts, images};
    } catch (error) {
      for (const bitmap of images) bitmap.image.close();
      throw error;
    }
  };
})();
