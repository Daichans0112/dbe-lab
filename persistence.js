const isProductionDBE=location.origin==='https://daichans0112.github.io'&&['/dbe/','/dbe/index.html'].includes(location.pathname);
const saveDatabaseName=isProductionDBE?'dbe-career':'dbe-career-dev:'+location.pathname.replace(/index\.html$/,'').replace(/\/$/,'');
const database=new Promise((resolve,reject)=>{const r=indexedDB.open(saveDatabaseName,1);r.onupgradeneeded=()=>r.result.createObjectStore('saves');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('保存DBが使用中です'))});
const compressedSlotsFormat = 'DBE-slots-gzip-1';
const minimumCompressionBytes = 16 * 1024;

async function encodeStoredSlots(slots) {
 if (typeof CompressionStream !== 'function' || typeof DecompressionStream !== 'function') return slots;
 // Serialize the map without interpreting the JSON strings inside individual slots.
 const input = new Blob([JSON.stringify(slots)]);
 if (input.size < minimumCompressionBytes) return slots;
 try {
  const compressed = input.stream().pipeThrough(new CompressionStream('gzip'));
  const bytes = await new Response(compressed).arrayBuffer();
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

async function readSlots() {
 const db = await database;
 const stored = await new Promise((resolve, reject) => {
  const request = db.transaction('saves').objectStore('saves').get('slots');
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
 });
 return decodeStoredSlots(stored);
}

async function writeSlots(slots) {
 // Complete asynchronous encoding before opening the transaction, which commits when idle.
 const stored = await encodeStoredSlots(slots);
 const db = await database;
 return new Promise((resolve, reject) => {
  const transaction = db.transaction('saves', 'readwrite');
  transaction.oncomplete = resolve;
  transaction.onabort = transaction.onerror = () => reject(transaction.error || Error('保存失敗'));
  transaction.objectStore('saves').put(stored, 'slots');
 });
}
async function durableAction(d){const t0=performance.now();const before=await readSlots();const t1=performance.now();try{const v=await request(d);const t2=performance.now();const snapshot=await request({op:'snapshot'});const t3=performance.now();await writeSlots(snapshot);const t4=performance.now();window.lastPerformance={operation:d.op,days:d.days,read:t1-t0,engineRoundTrip:t2-t1,snapshotRoundTrip:t3-t2,write:t4-t3,total:t4-t0};return v}catch(e){try{await request({op:'restore',slots:before})}catch(recovery){window.recoveryRequired=true;stopWorker(recovery);throw Error('復旧失敗。保存済みデータを守るため操作を停止しました。ページを再読み込みしてください。')}throw e}}
async function exportBackup(){const slots=await readSlots();const url=URL.createObjectURL(new Blob([JSON.stringify({format:'DBE-slots-1',slots})],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='DBE-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
async function importBackup(file){const data=JSON.parse(await file.text());if(data.format!=='DBE-slots-1')throw Error('非対応のバックアップ');return durableAction({op:'restore',slots:data.slots})}
