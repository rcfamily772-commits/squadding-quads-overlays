// The five packs are direct downloads. The combined ZIP reuses their font records.
const Collection = (() => {
  const packs = new Map();
  let manifest;
  async function get(path, options) {
    const response = await fetch(path, options);
    if (!response.ok) throw new Error('Could not fetch ' + path);
    return response;
  }
  function info() {
    return manifest ||= get('collection.json').then(response => response.json())
      .catch(error => { manifest = null; throw error; });
  }
  const pathFor = family => '../downloads/' + family.id + '-VISOR.zip';
  async function check(bytes, expected) {
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    const actual = Array.from(new Uint8Array(hash), x => x.toString(16).padStart(2, '0')).join('');
    if (actual !== expected) throw new Error('Download verification failed');
  }
  async function pack(family) {
    if (!packs.has(family.id)) {
      const value = get(pathFor(family)).then(r => r.arrayBuffer()).then(async bytes => {
        await check(bytes, family.sha256);
        return bytes;
      }).catch(error => { packs.delete(family.id); throw error; });
      packs.set(family.id, value);
    }
    return packs.get(family.id);
  }
  async function font(id, mode) {
    const family = (await info()).families.find(f => f.id === id);
    const [start, size] = family.files[mode];
    let bytes;
    if (!packs.has(id)) {
      const result = await fetch(pathFor(family), {headers:{Range:'bytes=' + start + '-' + (start + size - 1)}});
      if (result.status === 206) bytes = await result.arrayBuffer();
      if (result.status === 200) {
        const file = await result.arrayBuffer();
        await check(file, family.sha256);
        packs.set(id, Promise.resolve(file));
      }
    }
    if (!bytes) bytes = (await pack(family)).slice(start, start + size);
    if (bytes.byteLength !== size) throw new Error('Partial PNG record');
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Blob([await new Response(stream).arrayBuffer()], {type:'image/png'});
  }
  async function all(progress) {
    const {families, prefix, hash} = await info();
    let count = 0;
    const [shared, ...records] = await Promise.all([
      get('collection.bin').then(r => r.arrayBuffer()),
      ...families.map(async family => {
        const bytes = await pack(family);
        progress(++count);
        return new Uint8Array(bytes, 0, family.length);
      })
    ]);
    // Common documents precede the 30 PNGs. The central directory follows them.
    const zip = new Blob([shared.slice(0, prefix), ...records, shared.slice(prefix)], {type:'application/zip'});
    await check(await zip.arrayBuffer(), hash);
    return zip;
  }
  return {font, all};
})();
