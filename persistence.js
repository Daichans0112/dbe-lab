const isProductionDBE=location.origin==='https://daichans0112.github.io'&&['/dbe/','/dbe/index.html'].includes(location.pathname);
const saveDatabaseName=isProductionDBE?'dbe-career':'dbe-career-dev:'+location.pathname.replace(/index\.html$/,'').replace(/\/$/,'');
const database=new Promise((resolve,reject)=>{const r=indexedDB.open(saveDatabaseName,1);r.onupgradeneeded=()=>r.result.createObjectStore('saves');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('保存DBが使用中です'))});
const compressedSlotsFormat = 'DBE-slots-gzip-1';
const minimumCompressionBytes = 16 * 1024;

async function encodeStoredSlots(slots,timing) {
 if (typeof CompressionStream !== 'function' || typeof DecompressionStream !== 'function') return slots;
 // Serialize the map without interpreting the JSON strings inside individual slots.
 const started=performance.now();
 const input = new Blob([JSON.stringify(slots)]);
 if(timing)timing.slotEncoding=performance.now()-started;
 if (input.size < minimumCompressionBytes) return slots;
 try {
  const encodeStart=performance.now();
  const compressed = input.stream().pipeThrough(new CompressionStream('gzip'));
  const bytes = await new Response(compressed).arrayBuffer();
  if(timing)timing.compression=performance.now()-encodeStart;
  return bytes.byteLength < input.size ? {format: compressedSlotsFormat, bytes} : slots;
 } catch {
  // Native compression is optional. IndexedDB also accepts the original representation.
  return slots;
 }
}

async function decodeStoredSlots(stored) {
 if (stored?.format !== compressedSlotsFormat) return stored ?? {};
 try {
  const compressed = new Blob([stored.bytes]).stream();
  const inflated = compressed.pipeThrough(new DecompressionStream('gzip'));
  return await new Response(inflated).json();
 } catch (error) {
  throw new Error('圧縮された保存データを読み込めません', {cause: error});
 }
}

let validatedCompressedBytes;
async function readStoredSlots() {
 const db=await database;
 return new Promise((resolve,reject)=>{
  const request=db.transaction('saves').objectStore('saves').get('slots');
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error);
 });
}
function rememberValidated(stored){
 validatedCompressedBytes=stored?.format===compressedSlotsFormat?new Uint8Array(stored.bytes):undefined;
}
async function readSlots(){
 const stored=await readStoredSlots();
 const slots=await decodeStoredSlots(stored);
 rememberValidated(stored);
 return slots;
}
async function writeSlots(slots,exhibits,timing){
 // Finish asynchronous encoding before opening the IndexedDB transaction.
 const stored=await encodeStoredSlots(slots,timing);
 const db=await database, started=performance.now();
 await new Promise((resolve,reject)=>{
  const transaction=db.transaction('saves','readwrite');
  transaction.oncomplete=resolve;
  transaction.onabort=transaction.onerror=()=>reject(transaction.error||Error('保存失敗'));
  transaction.objectStore('saves').put(stored,'slots');
  if(exhibits!==undefined)transaction.objectStore('saves').put(exhibits,'exhibits-v1');
 });
 rememberValidated(stored);
 if(timing)timing.persist=performance.now()-started;
}
async function durableAction(d,exhibits){
 const start=performance.now(), before=await readStoredSlots(), readEnd=performance.now();
 const bytes=before?.format===compressedSlotsFormat?new Uint8Array(before.bytes):undefined;
 // IndexedDB is authoritative, including writes from another tab. Skip
 // decompression only after exact comparison with a previously decoded or
 // successfully committed record. Keep the raw before-image for rollback.
 const known=!!(bytes&&validatedCompressedBytes&&bytes.length===validatedCompressedBytes.length&&
  bytes.every((value,i)=>value===validatedCompressedBytes[i]));
 if(!known){
  await decodeStoredSlots(before);
  rememberValidated(before);
 }
 const verified=performance.now(), timing={operation:d.op,days:d.days,read:readEnd-start,
  readVerification:verified-readEnd,cachedValidation:known,snapshotBundled:true};
 try{
  const {view,slots,workerTiming}=await request(d,true);
  const response=performance.now();
  await writeSlots(slots,exhibits,timing);
  const end=performance.now();
  window.lastPerformance={...timing,...workerTiming,engineRoundTrip:response-verified,
   write:end-response,total:end-start};
  return view;
 }catch(e){
  try{await request({op:'restore',slots:await decodeStoredSlots(before)})}
  catch(recovery){window.recoveryRequired=true;stopWorker(recovery);throw Error('復旧失敗。保存済みデータを守るため操作を停止しました。ページを再読み込みしてください。')}
  throw e;
 }
}
async function exportBackup(){const slots=await readSlots();const exhibits=await readExhibits();const url=URL.createObjectURL(new Blob([JSON.stringify({format:'DBE-slots-2',slots,exhibits})],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='DBE-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
async function importBackup(file){const data=JSON.parse(await file.text());if(!['DBE-slots-1','DBE-slots-2'].includes(data.format))throw Error('非対応のバックアップ');if(data.format==='DBE-slots-2'&&(!Array.isArray(data.exhibits)||data.exhibits.some(x=>!x||typeof x.key!=='string'||typeof x.name!=='string'||!Array.isArray(x.achievements)||!Array.isArray(x.moments))||new Set(data.exhibits.map(x=>x.key)).size!==data.exhibits.length))throw Error('展示データが不正です');return durableAction({op:'restore',slots:data.slots},data.format==='DBE-slots-2'?data.exhibits:undefined)}

 // Collection is independent of save slots, so starting a new career cannot overwrite exhibits.
 async function readExhibits(){
  const db=await database;
  return new Promise((resolve,reject)=>{const r=db.transaction('saves').objectStore('saves').get('exhibits-v1');r.onsuccess=()=>resolve(r.result??[]);r.onerror=()=>reject(r.error)});
 }
 async function saveExhibit(entry){
  const db=await database;
  return new Promise((resolve,reject)=>{
   const tx=db.transaction('saves','readwrite'),store=tx.objectStore('saves'),r=store.get('exhibits-v1');
   r.onsuccess=()=>{const rows=r.result??[];const i=rows.findIndex(x=>x.key===entry.key);if(i>=0)rows[i]={...entry,favorite:!!rows[i].favorite};else rows.push(entry);store.put(rows,'exhibits-v1')};
   tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(tx.error||Error('展示保存失敗'));
  });
 }

async function manageExhibit(key,action){
 if(!['favorite','delete'].includes(action))throw Error('不明な展示操作');
 const db=await database;
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('saves','readwrite'),store=tx.objectStore('saves'),r=store.get('exhibits-v1');
  r.onsuccess=()=>{const rows=r.result??[];const i=rows.findIndex(x=>x.key===key);if(i<0)return;if(action==='delete')rows.splice(i,1);else rows[i].favorite=!rows[i].favorite;store.put(rows,'exhibits-v1')};
  tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(tx.error||Error('展示更新失敗'));
 });
}
