// Pinned runtime. Initial download required; offline cache is a later gate.
const boot=(async()=>{
 const timing={};
 const start=performance.now();
 const base='https://cdn.jsdelivr.net/pyodide/v0.27.7/full/';
 importScripts(base+'pyodide.js');
 const scriptReady=performance.now();
 timing.runtimeScript=scriptReady-start;
 const py=await loadPyodide({indexURL:base});
 const runtimeReady=performance.now();
 timing.runtimeInit=runtimeReady-scriptReady;
 const response=await fetch('./engine_bundle.json');if(!response.ok)throw Error('Engine bundle unavailable');
 const files=await response.json();
 const bundleReady=performance.now();
 timing.bundleLoad=bundleReady-runtimeReady;
 for(const [name,source] of Object.entries(files))py.FS.writeFile('/home/pyodide/'+name,source);
 await py.runPythonAsync("import sys; sys.path.insert(0, '/home/pyodide'); from browser_bridge import dispatch");
 timing.engineImport=performance.now()-bundleReady;
 self.postMessage({type:'startup-timing',timing});
 return py;
})();
let queue=Promise.resolve();
self.onmessage=({data:{id,d}})=>{
 queue=queue.then(async()=>{
  try{
   const py=await boot;
   const started=performance.now();
   py.globals.set('_request',JSON.stringify(d));
   const value=JSON.parse(await py.runPythonAsync('dispatch(_request)'));
   if(d.op==='restore')self.postMessage({type:'startup-timing',timing:{workerRestore:performance.now()-started}});
   self.postMessage({id,value});
  }catch(e){self.postMessage({id,error:String(e)})}
 });
};
