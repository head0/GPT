/* Service worker de Plan de parcours.
   - Application (HTML, JS, polices) : réseau d'abord, cache en secours -> toujours à jour en ligne, utilisable hors ligne.
   - Tuiles photo (c/<clé>/t/...) : cache d'abord -> une tuile vue ou téléchargée ne recharge plus.
   - Autres données de parcours (relief, obstacles, liste de fichiers) : cache tout de suite, mise à jour en arrière-plan.
   Incrémente SHELL quand la liste FILES change. */
const SHELL="shell-v14",DATA="parcours-v1";
const FILES=["./","index.html","app.js","manifest.webmanifest","courses.json","traces.json","vendor/leaflet/leaflet.js","vendor/leaflet/leaflet.css",
  "fonts/barlow-latin-400-normal.woff2","fonts/barlow-latin-500-normal.woff2","fonts/barlow-latin-600-normal.woff2",
  "fonts/barlow-semi-condensed-latin-500-normal.woff2","fonts/barlow-semi-condensed-latin-600-normal.woff2","fonts/barlow-semi-condensed-latin-700-normal.woff2",
  "icons/icon-192.png","icons/apple-touch-icon.png"];
self.addEventListener("install",e=>e.waitUntil(caches.open(SHELL).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting())));
self.addEventListener("activate",e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith("shell-")&&k!==SHELL).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener("fetch",e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=="GET"||u.origin!==location.origin)return;
  const rel=u.pathname.slice(new URL(self.registration.scope).pathname.length);
  if(rel.startsWith("c/")){
    const tile=/^c\/[^/]+\/t\//.test(rel);
    e.respondWith(caches.open(DATA).then(async c=>{
      const hit=await c.match(e.request);
      const net=()=>fetch(e.request).then(r=>{if(r.ok)c.put(e.request,r.clone());return r});
      if(hit){if(!tile)e.waitUntil(net().catch(()=>{}));return hit}
      return net();
    }));
  }else{
    e.respondWith(fetch(e.request).then(r=>{if(r.ok){const cp=r.clone();caches.open(SHELL).then(c=>c.put(e.request,cp))}return r})
      .catch(()=>caches.match(e.request,{ignoreSearch:true}).then(h=>h||caches.match("index.html"))));
  }
});
