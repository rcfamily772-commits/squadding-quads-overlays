const scope = new URL(self.registration.scope).pathname;
const prefix = 'sqdvr:' + scope + ':',
  version=prefix+'f4b97aec42fac097';
const files = [
  './',
  'index.html',
  'style.css',
  'app.js',
  'analogue.js',
  'decoder.js',
  'vendor/openh264.wasm',
  'save.js',
  'io.js',
  'core.js',
  'interference.js',
  'worker.js',
  'sync.js',
  'sample.mp4',
  'icon.svg',
  'manifest.webmanifest',
  'vendor/aac.js',
  'vendor/media.js',
  'vendor/mini.js',
  'vendor/text.woff2',
  'vendor/bold.woff2',
  'vendor/display.woff2',
  'vendor/notices.txt',
];
const allowed = new Set(files.map((f) => new URL(f, self.registration.scope).href));
self.addEventListener('install', (e) =>
  e.waitUntil(
    caches
      .open(version)
      .then((c) => c.addAll(files.map((file) => new Request(new URL(file, self.registration.scope), {cache: 'reload'}))))
      .then(() => self.skipWaiting()),
  ),
);
self.addEventListener('activate', (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k.startsWith(prefix) && k !== version).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener('fetch', (e) => {
  if (e.request.method === 'GET' && allowed.has(e.request.url))
    e.respondWith(
      caches
        .open(version)
        .then((c) => c.match(e.request))
        .then((x) => x || fetch(e.request)),
    );
});
