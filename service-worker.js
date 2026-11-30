// Global TV V5.46.0 shell cache. Model files use their browser and edge caches.
const CACHE='globaltv-v5460-shell-1';
const SHELL=['./index.html','./globaltv-app.js','./globaltv-preprocess.worker.js',
  './vietnamese-numbers.js','./globaltv-inference.worker.js','./globaltv-english.worker.js','./globaltv-export.worker.js','./manifest.webmanifest',
  './assets/vietnamese_g2p.js'];
self.addEventListener('install',event=>event.waitUntil(
  caches.open(CACHE).then(cache=>cache.addAll(SHELL)).then(()=>self.skipWaiting())
));
self.addEventListener('activate',event=>event.waitUntil(
  caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('globaltv-')&&k!==CACHE).map(k=>caches.delete(k))))
    .then(()=>self.clients.claim())
));
self.addEventListener('fetch',event=>{
 const request=event.request;
 if(request.method!=='GET'||new URL(request.url).origin!==self.location.origin)return;
 event.respondWith(caches.match(request).then(cached=>cached||fetch(request)));
});
