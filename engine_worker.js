// Pinned runtime. Initial download required; offline cache is a later gate.
const boot=(async()=>{
 const base='https://cdn.jsdelivr.net/pyodide/v0.27.7/full/';
 importScripts(base+'pyodide.js');
 const py=await loadPyodide({indexURL:base});
 const response=await fetch('./engine_bundle.json');if(!response.ok)throw Error('Engine bundle unavailable');
 const files=await response.json();for(const [name,source] of Object.entries(files))py.FS.writeFile('/home/pyodide/'+name,source);
 await py.runPythonAsync("import sys; sys.path.insert(0, '/home/pyodide'); from browser_bridge import dispatch");return py;
})();
let queue=Promise.resolve();self.onmessage=({data:{id,d}})=>{queue=queue.then(async()=>{try{const py=await boot;py.globals.set('_request',JSON.stringify(d));const value=JSON.parse(await py.runPythonAsync('dispatch(_request)'));self.postMessage({id,value})}catch(e){self.postMessage({id,error:String(e)})}})};
