// Encoded MP4 chunks arrive with absolute byte positions, including header
// patches at finalisation. The worker waits for each write acknowledgement.
const a = window.SQAndroid;
function status(e) {
  if (e) throw Error(e);
}
function base64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}
export async function destination(name, estimate) {
  const mime = 'video/mp4';
  if (a) {
    if (a.freeBytes() < estimate)
      throw Error('Not enough free space. Shorten the selection or free up storage.');
    status(a.begin(name, mime, estimate));
    return {
      write({ data, position }) {
        for (let i = 0; i < data.length; i += 196608)
          status(a.write(position + i, base64(data.subarray(i, i + 196608))));
      },
      abort: () => a.cancel(),
      async close() {
        const file = a.finish();
        if (file.startsWith('ERROR:')) throw Error(file.slice(6));
        return { name: file };
      },
    };
  }
  if (navigator.storage?.getDirectory) {
    const { usage, quota } = await navigator.storage.estimate();
    if (estimate > quota - usage)
      throw Error('Not enough temporary space in this browser. Shorten the selection or clear storage.');
    const dir = await navigator.storage.getDirectory(),
      key = 'sq-export-' + crypto.randomUUID();
    const handle = await dir.getFileHandle(key, { create: true });
    if (handle.createWritable) {
      const writer = await handle.createWritable();
      const remove = () => dir.removeEntry(key).catch(() => {});
      return {
        write: ({ data, position }) => writer.write({ type: 'write', data, position }),
        async abort() {
          try {
            await writer.abort();
          } catch {}
          await remove();
        },
        async close() {
          await writer.close();
          return { blob: await handle.getFile(), name, remove };
        },
      };
    }
    await dir.removeEntry(key);
  }
  // In private browsing some engines withhold origin storage. Keep only
  // encoded bytes and disallow allocations exceeding a device memory budget.
  const cap = Math.min(512, (navigator.deviceMemory || 2) * 64) * 1048576;
  const warn = 'Limited browser storage. Try a shorter section or the Android app.';
  if (estimate > cap) throw Error(warn);
  let chunks = [],
    size = 0;
  return {
    write({ position, data }) {
      if (position + data.length > cap) throw Error(warn);
      const n = 262144;
      size = Math.max(size, position + data.length);
      for (let i = 0; i < data.length;) {
        const b = Math.floor(position / n),
          k = position % n,
          l = Math.min(n - k, data.length - i);
        (chunks[b] ??= new Uint8Array(n)).set(data.subarray(i, i + l), k);
        i += l;
        position += l;
      }
    },
    async abort() {
      chunks = [];
    },
    async close() {
      return { name, blob: new Blob(chunks, { type: mime }).slice(0, size, mime) };
    },
  };
}
// Clear only our old temporary files. Never touch the pilot's input files.
export async function sweep() {
  if (!a && navigator.storage?.getDirectory) {
    const d = await navigator.storage.getDirectory();
    for await (const [k, h] of d.entries())
      if (k.startsWith('sq-export-') && Date.now() - (await h.getFile()).lastModified > 86400000)
        await d.removeEntry(k);
  }
}
