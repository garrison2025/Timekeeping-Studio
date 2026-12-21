
import test from 'node:test';
import assert from 'node:assert/strict';
import {createStore,STORAGE_KEY} from '../src/core/store.mjs';
import {createBrowserArchive,indexedLedger,LEDGER_MARKER,unmodifiedV2Recovery} from '../src/core/browser-archive.mjs';
const at=()=> '2026-12-22T00:00:00.000Z';
const lock={request:(k,o,fn)=>{assert.equal(k,STORAGE_KEY);assert.equal(o.mode,'exclusive');return fn();}};
const card={id:'rollback-fake-001',rev:0,mode:'biweekly',start:'2026-12-07',weekAt:'00:00',timeMode:'elapsed',zone:'America/New_York',interval:1,employee:'Fictional 刘',rows:[{date:'2026-12-07',in:'09:00',out:'17:00',meal:'0',rate:'20'}]};
const rule={anchor:{date:'2026-12-09',time:'00:00',zone:card.zone},payday:'2026-12-24'};
function fixture(value=null,record){
 const changes=[];
 const storage={getItem:k=>{assert.equal(k,STORAGE_KEY);return value;},setItem:(k,v)=>{changes.push('local');value=v;}};
 const ledger={read:async()=>record,write:async v=>{changes.push('IDB');record=v;},erase:async()=>{changes.push('erase');record=undefined;}};
 return {storage,ledger,changes,get bytes(){return value},get record(){return record}};
}
test('V1 write, reopen, ordinary byte-identical backup and IndexedDB migration unchanged',async()=>{
 const f=fixture(), old=createBrowserArchive(f.storage,lock,f.ledger,()=>{},at);
 const last=await old.save(card,0);
 assert.equal(JSON.parse(f.bytes).version,1);assert.equal(old.backup(),f.bytes);
 assert.equal(await unmodifiedV2Recovery(f.storage,lock,f.ledger),null);
 await old.migrate(old.previewMigration());const data=f.record;
 await old.refresh();assert.deepEqual(old.read(),[last]);assert.equal(old.backup(),data);
 assert.equal(await unmodifiedV2Recovery(f.storage,lock,f.ledger),null);
});
test('V2 old writes blocked; recovery preserves every original byte in either backend',async()=>{
 const first=await createStore(fixture().storage,lock,at).save(card,0);
 const v2=JSON.stringify({format:'Timekeeping Studio',version:2,records:[{...first,rev:2,workweek:rule}]},null,2)+String.fromCharCode(10);
 for(const migrated of [false,true]){
   const f=migrated?fixture(LEDGER_MARKER,v2):fixture(v2);
   const old=createBrowserArchive(f.storage,lock,f.ledger,()=>{},at);
   if(migrated)await assert.rejects(old.refresh(),/unsupported/);
   assert.throws(()=>old.backup(),/unsupported|unavailable/);
   await assert.rejects(old.save(card,0),/unsupported/);
   assert.equal(await unmodifiedV2Recovery(f.storage,lock,f.ledger),v2);
   assert.equal(await unmodifiedV2Recovery(f.storage,null,f.ledger),v2);
   assert.deepEqual(f.changes,[]);
   assert.equal(f.bytes,migrated?LEDGER_MARKER:v2);if(migrated)assert.equal(f.record,v2);
 }
});
test('rejects cross-product, malformed, unsupported and invalid-envelope recovery',async()=>{
 for(const raw of ['bad','{"format":"Other","version":2,"records":[]}','{"format":"Timekeeping Studio","version":3,"records":[]}','{"format":"Timekeeping Studio","version":2,"records":null}']){
  const x=fixture(raw);assert.equal(await unmodifiedV2Recovery(x.storage,lock,x.ledger),null);assert.deepEqual(x.changes,[]);
 }
});
test('concurrent storage migration aborts capture instead of returning stale data',async()=>{
 const f=fixture(LEDGER_MARKER);
 await assert.rejects(unmodifiedV2Recovery(f.storage,null,{read:async()=>{f.storage.setItem(STORAGE_KEY,'next');return 'stale';}}),/archive changed/);
});
test('read-only backup does not create a missing IndexedDB database',async()=>{
 let created=0,aborted=0;
 const db={open(){const request={result:{createObjectStore(){created++}},transaction:{abort(){aborted++;queueMicrotask(()=>request.onerror());}}};
   queueMicrotask(()=>request.onupgradeneeded());return request;}};
 await assert.rejects(indexedLedger(db).read(),/IndexedDB storage is unavailable/);
 assert.equal(created,0);assert.equal(aborted,1);
});
