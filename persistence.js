const isProductionDBE=location.origin==='https://daichans0112.github.io'&&['/dbe/','/dbe/index.html'].includes(location.pathname);
const saveDatabaseName=isProductionDBE?'dbe-career':'dbe-career-dev:'+location.pathname.replace(/index\.html$/,'').replace(/\/$/,'');
let database;
function openSaveDatabase(){
 if(database)return database;
 const opening=new Promise((resolve,reject)=>{
  const r=indexedDB.open(saveDatabaseName,1);
  let blocked=false;
  r.onupgradeneeded=()=>r.result.createObjectStore('saves');
  r.onblocked=()=>{blocked=true;reject(Error('保存DBが使用中です'))};
  r.onerror=()=>reject(r.error);
  r.onsuccess=()=>{
   const db=r.result;
   if(blocked){db.close();return}
   const invalidate=()=>{if(database===opening)database=undefined};
   db.onclose=invalidate;
   db.onversionchange=()=>{db.close();invalidate()};
   resolve(db);
  };
 });
 database=opening;
 opening.catch(()=>{if(database===opening)database=undefined});
 return opening;
}

async function saveTransaction(mode='readonly'){
 const opening=openSaveDatabase();
 const db=await opening;
 try{return db.transaction('saves',mode)}catch(error){
  if(error.name!=='InvalidStateError')throw error;
  // No transaction started. Reopen a stale handle, but never replay a write.
  if(database===opening)database=undefined;
  return (await openSaveDatabase()).transaction('saves',mode);
 }
}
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

function checkedSlotMap(slots) {
 if (!slots||typeof slots!=='object'||Array.isArray(slots)||
     Object.entries(slots).some(([key,value])=>!['auto','1','2','3'].includes(key)||typeof value!=='string')) {
  throw Error('保存データの形式を確認できません');
 }
 return slots;
}

async function decodeStoredSlots(stored) {
 if (stored?.format !== compressedSlotsFormat) return checkedSlotMap(stored ?? {});
 try {
  const compressed = new Blob([stored.bytes]).stream();
  const inflated = compressed.pipeThrough(new DecompressionStream('gzip'));
  return checkedSlotMap(await new Response(inflated).json());
 } catch (error) {
  throw new Error('圧縮された保存データを読み込めません', {cause: error});
 }
}

let validatedCompressedBytes;
let sessionStored,sessionRestored=false;
const saveChangedMessage='別の画面で保存データが変更されました。内容を守るため再読み込みしてください。';

function sameStoredSlots(a,b) {
 if(a===b)return true;
 if(!a||!b)return false;
 if(a.format===compressedSlotsFormat||b.format===compressedSlotsFormat){
  if(a.format!==b.format)return false;
  const left=new Uint8Array(a.bytes),right=new Uint8Array(b.bytes);
  return left.length===right.length&&left.every((value,i)=>value===right[i]);
 }
 const keys=Object.keys(a);
 return keys.length===Object.keys(b).length&&keys.every(key=>Object.prototype.hasOwnProperty.call(b,key)&&a[key]===b[key]);
}

async function restoreFromStorage(timing) {
 const start=performance.now();
 const stored=await readStoredSlots();
 const slots=await decodeStoredSlots(stored);
 const workerStart=performance.now();
 if(timing)timing.read=workerStart-start;
 const view=await request({op:'restore',slots});
 if(timing)timing.restoreWait=performance.now()-workerStart;
 sessionStored=stored;
 sessionRestored=true;
 rememberValidated(stored);
 return view;
}
async function readStoredSlots() {
 const tx=await saveTransaction();
 return new Promise((resolve,reject)=>{
  const request=tx.objectStore('saves').get('slots');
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
async function writeSlots(slots,exhibits,timing,base){
 // Finish asynchronous encoding before opening the IndexedDB transaction.
 const stored=await encodeStoredSlots(slots,timing);
 const started=performance.now(),transaction=await saveTransaction('readwrite');
 await new Promise((resolve,reject)=>{
  const store=transaction.objectStore('saves');
  let conflict=false;
  transaction.oncomplete=resolve;
  transaction.onabort=transaction.onerror=()=>reject(conflict?Error(saveChangedMessage):transaction.error||Error('保存失敗'));
  const put=()=>{
   store.put(stored,'slots');
   if(exhibits!==undefined)store.put(exhibits,'exhibits-v1');
  };
  if(base){
   const current=store.get('slots');
   current.onsuccess=()=>{
    if(!sameStoredSlots(current.result,base.stored)){
     conflict=true;
     transaction.abort();
    }else put();
   };
  }else put();
 });
 rememberValidated(stored);
 sessionStored=stored;
 sessionRestored=true;
 if(timing)timing.persist=performance.now()-started;
}
async function durableAction(d,exhibits){
 const start=performance.now();
 let before;
 try{before=await readStoredSlots()}catch(error){window.recoveryRequired=true;throw error}
 const readEnd=performance.now();
 const bytes=before?.format===compressedSlotsFormat?new Uint8Array(before.bytes):undefined;
 // IndexedDB is authoritative, including writes from another tab. Skip
 // decompression only after exact comparison with a previously decoded or
 // successfully committed record. Keep the raw before-image for rollback.
 const known=!!(bytes&&validatedCompressedBytes&&bytes.length===validatedCompressedBytes.length&&
  bytes.every((value,i)=>value===validatedCompressedBytes[i]));
 if(!known){
  try{await decodeStoredSlots(before)}catch(error){window.recoveryRequired=true;throw error}
  rememberValidated(before);
 }
 if(sessionRestored&&!sameStoredSlots(sessionStored,before)){
  window.recoveryRequired=true;
  throw Error(saveChangedMessage);
 }
 const verified=performance.now(), timing={operation:d.op,days:d.days,read:readEnd-start,
  readVerification:verified-readEnd,cachedValidation:known,snapshotBundled:true};
 try{
  const {view,slots,workerTiming}=await request(d,true);
  const response=performance.now();
  await writeSlots(slots,exhibits,timing,{stored:before});
  const end=performance.now();
  window.lastPerformance={...timing,...workerTiming,engineRoundTrip:response-verified,
   write:end-response,total:end-start};
  return view;
 }catch(e){
  try{
   const latest=await readStoredSlots();
   if(!sameStoredSlots(latest,before))window.recoveryRequired=true;
   await request({op:'restore',slots:await decodeStoredSlots(latest)});
   sessionStored=latest;
   sessionRestored=true;
   rememberValidated(latest);
  }
  catch(recovery){window.recoveryRequired=true;stopWorker(recovery);throw Error('復旧失敗。保存済みデータを守るため操作を停止しました。ページを再読み込みしてください。')}
  throw e;
 }
}
function backupDownload(data,type,name){
 const url=URL.createObjectURL(new Blob([data],{type}));
 const a=document.createElement('a');
 a.href=url;
 a.download=name;
 a.click();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function exportBackup(){
 const slots=await readSlots(),exhibits=await readExhibits();
 backupDownload(JSON.stringify({format:'DBE-slots-2',slots,exhibits}),'application/json','DBE-backup.json');
}
async function exportRecovery(){
 const stored=await readStoredSlots();
 if(stored===undefined)throw Error('この画面から読み取れるセーブはありません');
 let slots;
 try{slots=await decodeStoredSlots(stored)}catch(error){
  if(stored?.format===compressedSlotsFormat&&stored.bytes){
   backupDownload(stored.bytes,'application/gzip','DBE-recovery-slots.json.gz');
   return '圧縮データをそのまま退避しました。通常のバックアップ復元には使用せず、復旧調査用に保管してください。';
  }
  backupDownload(JSON.stringify(stored),'application/json','DBE-recovery-raw.json');
  return '読み取れた保存レコードを退避しました。復旧調査用に保管してください。';
 }
 let exhibits;
 try{exhibits=await readExhibits()}catch{
  backupDownload(JSON.stringify({format:'DBE-slots-1',slots}),'application/json','DBE-recovery-slots.json');
  return '選手のセーブを退避しました。博物館の展示データは読み取れなかったため、ファイルに含まれません。';
 }
 backupDownload(JSON.stringify({format:'DBE-slots-2',slots,exhibits}),'application/json','DBE-backup.json');
 return '保存されていたバックアップを出力しました。';
}
async function importBackup(file){const data=JSON.parse(await file.text());if(!['DBE-slots-1','DBE-slots-2'].includes(data.format))throw Error('非対応のバックアップ');if(data.format==='DBE-slots-2'&&(!Array.isArray(data.exhibits)||data.exhibits.some(x=>!x||typeof x.key!=='string'||typeof x.name!=='string'||!Array.isArray(x.achievements)||!Array.isArray(x.moments))||new Set(data.exhibits.map(x=>x.key)).size!==data.exhibits.length))throw Error('展示データが不正です');return durableAction({op:'restore',slots:data.slots},data.format==='DBE-slots-2'?data.exhibits:undefined)}

 // Collection is independent of save slots, so starting a new career cannot overwrite exhibits.
 async function readExhibits(){
  const tx=await saveTransaction();
  return new Promise((resolve,reject)=>{const r=tx.objectStore('saves').get('exhibits-v1');r.onsuccess=()=>resolve(r.result??[]);r.onerror=()=>reject(r.error)});
 }
 async function saveExhibit(entry){
  const tx=await saveTransaction('readwrite');
  return new Promise((resolve,reject)=>{
   const store=tx.objectStore('saves'),r=store.get('exhibits-v1');
   r.onsuccess=()=>{const rows=r.result??[];const i=rows.findIndex(x=>x.key===entry.key);if(i>=0)rows[i]={...entry,favorite:!!rows[i].favorite};else rows.push(entry);store.put(rows,'exhibits-v1')};
   tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(tx.error||Error('展示保存失敗'));
  });
 }

async function manageExhibit(key,action){
 if(!['favorite','delete'].includes(action))throw Error('不明な展示操作');
 const tx=await saveTransaction('readwrite');
 return new Promise((resolve,reject)=>{
  const store=tx.objectStore('saves'),r=store.get('exhibits-v1');
  r.onsuccess=()=>{const rows=r.result??[];const i=rows.findIndex(x=>x.key===key);if(i<0)return;if(action==='delete')rows.splice(i,1);else rows[i].favorite=!rows[i].favorite;store.put(rows,'exhibits-v1')};
  tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(tx.error||Error('展示更新失敗'));
 });
}
