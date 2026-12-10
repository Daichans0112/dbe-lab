const SCOPE=self.registration.scope;
const CACHE='dbe-237-r9:'+SCOPE;
const PRIOR_CACHE='dbe-237:'+SCOPE;
const LOCAL=['./','./index.html','./persistence.js','./engine_worker.js','./engine_bundle.json','./manifest.webmanifest','./sw.js'];
const BASE='https://cdn.jsdelivr.net/pyodide/v0.27.7/full/';
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(LOCAL))));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{
 if(e.request.method!=='GET')return;
 const u=new URL(e.request.url);
 if(!u.href.startsWith(BASE)&&!u.href.startsWith(SCOPE))return;
 e.respondWith((async()=>{const c=await caches.open(CACHE);const hit=await c.match(e.request);
  if(hit)return hit;
  if(u.href.startsWith(BASE)&&await caches.has(PRIOR_CACHE)){
   const prior=await caches.open(PRIOR_CACHE);
   const runtime=await prior.match(e.request);
   if(runtime)return runtime;
  }
  const r=await fetch(e.request);if(r.ok)await c.put(e.request,r.clone());return r})());
});
