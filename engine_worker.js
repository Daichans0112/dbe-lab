// Pinned runtime. Initial download required; offline cache is a later gate.
const boot=(async()=>{
 const timing={};
 const build='r12j-update6-g-candidate';
 const expected=new URL(self.location.href).searchParams.get('build');
 if(expected!==build)throw Error('Worker version mismatch');
 const start=performance.now();
 const base='https://cdn.jsdelivr.net/pyodide/v0.27.7/full/';
 importScripts(base+'pyodide.js');
 const scriptReady=performance.now();
 timing.runtimeScript=scriptReady-start;
 const py=await loadPyodide({indexURL:base});
 const runtimeReady=performance.now();
 timing.runtimeInit=runtimeReady-scriptReady;
 const response=await fetch('./engine_bundle.json?build='+build,{cache:'no-cache'});if(!response.ok)throw Error('Engine bundle unavailable');
 const files=await response.json();
 if(!files['market_clearing.py']||!files['contract_market.py']||!files['career_rarity.py']||!files['awakening_policy.py']||!files['browser_bridge.py']?.includes('def career_comparison')||!files['browser_bridge.py']?.includes('def draft_preview'))throw Error('Engine build mismatch: reload after update');
 const bundleReady=performance.now();
 timing.bundleLoad=bundleReady-runtimeReady;
 for(const [name,source] of Object.entries(files))py.FS.writeFile('/home/pyodide/'+name,source);
 await py.runPythonAsync("import sys; sys.path.insert(0, '/home/pyodide'); from browser_bridge import bridge, dispatch");
 timing.engineImport=performance.now()-bundleReady;
 self.postMessage({type:'startup-timing',timing,build});
 return py;
})();
function slotSnapshot(py){
 const slots=py.runPython('bridge.slots');
 try{return slots.toJs({dict_converter:Object.fromEntries})}
 finally{slots.destroy()}
}
let queue=Promise.resolve();
self.onmessage=({data:{id,d,captureSlots}})=>{
 queue=queue.then(async()=>{
  try{
   const py=await boot;
   const started=performance.now();
   let value;
   const workerTiming={};
   if(d.op==='snapshot'){
    // Slot values are already serialized JSON strings. Convert just the map.
    value=slotSnapshot(py);
   }else{
    py.globals.set('_request',JSON.stringify(d));
    const runStart=performance.now(), encoded=await py.runPythonAsync('dispatch(_request)'), runEnd=performance.now();
    value=JSON.parse(encoded);
    workerTiming.workerEngine=runEnd-runStart;
    workerTiming.workerViewDecode=performance.now()-runEnd;
   }
   if(d.op==='restore')self.postMessage({type:'startup-timing',timing:{workerRestore:performance.now()-started}});
   if(captureSlots){
    const prep=performance.now(), slots=slotSnapshot(py);
    workerTiming.workerSnapshot=performance.now()-prep;
    self.postMessage({id,value:{view:value,slots,workerTiming}});
   }else self.postMessage({id,value});
  }catch(e){self.postMessage({id,error:String(e)})}
 });
};
