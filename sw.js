const C="roodin-1",F=["./","index.html","manifest.webmanifest","icon-192.png","icon-512.png"];
self.addEventListener("install",e=>e.waitUntil(caches.open(C).then(c=>c.addAll(F)).then(()=>self.skipWaiting())));
self.addEventListener("activate",e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith("roodin-")&&x!=C).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
/* ใช้ของใหม่จากเน็ตก่อน ถ้าไม่มีสัญญาณใช้ที่เก็บไว้ */
self.addEventListener("fetch",e=>{if(e.request.method!="GET")return;const own=new URL(e.request.url).origin==location.origin||/fonts\.(googleapis|gstatic)\.com$/.test(new URL(e.request.url).host);if(!own)return;
e.respondWith(fetch(e.request).then(r=>{const k=r.clone();caches.open(C).then(c=>c.put(e.request,k));return r}).catch(()=>caches.match(e.request,{ignoreSearch:true})))});
