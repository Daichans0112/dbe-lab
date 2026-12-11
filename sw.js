const SCOPE=self.registration.scope;
const CACHE='dbe-237-r12m-career-depth-dev:'+SCOPE;
const PRIOR_CACHES=['dbe-237-r12l-world-dev.1','dbe-237-r12l-world-dev','dbe-237-r12k-dayzero-dev','dbe-237-r12j-update6-g-candidate','dbe-237-r12i-career-feedback-dev','dbe-237-r12h-pitch-research-dev','dbe-237-r12g-resume-dev','dbe-237-r12f-save-guard-dev','dbe-237-r12e-career-rc.1','dbe-237-r12c-model-g-dev','dbe-237-r12e-career-rc','dbe-237-r12d-career-dev','dbe-237-r12c-mentor-status-dev','dbe-237-r12c-home-perf-dev','dbe-237-r12b-perf-dev','dbe-237-r11b-dev2','dbe-237-r11-dev','dbe-237-r10-rc1','dbe-237-r10-dev-3','dbe-237-r9','dbe-237'].map(name=>name+':'+SCOPE);
const LOCAL=['./','./index.html','./persistence.js','./engine_worker.js?build=r12m-career-depth-dev','./engine_bundle.json?build=r12m-career-depth-dev','./manifest.webmanifest','./sw.js'];
const BASE='https://cdn.jsdelivr.net/pyodide/v0.27.7/full/';
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(LOCAL.map(url=>new Request(url,{cache:'reload'}))))));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{
 if(e.request.method!=='GET')return;
 const u=new URL(e.request.url);
 if(!u.href.startsWith(BASE)&&!u.href.startsWith(SCOPE))return;
 e.respondWith((async()=>{const c=await caches.open(CACHE);const hit=await c.match(e.request);
  if(hit)return hit;
  if(u.href.startsWith(BASE)){
   for(const name of PRIOR_CACHES){
    const runtime=await caches.match(e.request,{cacheName:name});
    if(runtime)return runtime;
   }
  }
  const response=await fetch(e.request);
  // Classic Worker imports can return opaque responses for the pinned CDN.
  const runtimeScript=u.href.startsWith(BASE)&&u.pathname.endsWith('.js');
  if(response.ok||(runtimeScript&&response.type==='opaque'))await c.put(e.request,response.clone());
  return response})());
});
