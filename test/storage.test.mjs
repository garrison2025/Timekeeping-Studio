import t from 'node:test';
import assert from 'node:assert/strict';
import {createStore,copyPrior,STORAGE_KEY} from '../src/core/store.mjs';
const baseline={id:'local-test-a',rev:0,mode:'weekly',start:'2026-12-13',weekAt:'00:00',timeMode:'wall',zone:'America/New_York',rows:[{date:'2026-12-13',in:'09:00',out:'17:00'}],interval:1,company:'Fiction',signature:'Private signature'};
const safeClock=()=> '2026-12-19T12:00:00.000Z';
function fake(){
 let v=null,count=0,failed=false,l=Promise.resolve();
 return {get writes(){return count;},get bytes(){return v;},set full(x){failed=x;},
 io:{getItem:k=>{assert.equal(k,STORAGE_KEY);return v;},setItem(k,x){assert.equal(k,STORAGE_KEY);if(failed)throw new Error('quota');count++;v=x;}},
 locks:{request(key,options,cb){assert.equal(key,STORAGE_KEY);assert.equal(options.mode,'exclusive');const now=l.then(cb);l=now.catch(()=>{});return now;}}};
}
t('two tabs cannot overwrite same revision, store merges different cards',async()=>{
 const f=fake(), a=createStore(f.io,f.locks,safeClock),b=createStore(f.io,f.locks,safeClock);
 const card=await a.save(baseline,0);
 assert.equal(card.rev,1);
 const o=await Promise.allSettled([a.save({...card,company:'Saved first'},1),b.save({...card,company:'Stale'},1)]);
 assert.deepEqual(o.map(x=>x.status),['fulfilled','rejected']);
 assert.match(o[1].reason.message,/another tab/);
 await b.save({...baseline,id:'local-test-b'},0);
 assert.deepEqual(a.read().map(r=>r.company),['Saved first','Fiction']);
});
t('backup scope is versioned, atomic, idempotent and non-overwriting',async()=>{
 const f=fake(),a=createStore(f.io,f.locks,safeClock),bF=fake(),b=createStore(bF.io,bF.locks,safeClock);
 const card=await a.save(baseline,0);
 const before=f.bytes;
 for(const data of ['{','{"format":"Timekeeping Studio","version":0,"records":[]}', '{'+ 'q'.repeat(2100000),JSON.stringify({format:'Timekeeping Studio',version:1,records:[card,{invalid:true}]})]){
  await assert.rejects(a.restore(data)); assert.equal(f.bytes,before);
 }
 assert.deepEqual(await a.restore(before),{added:0,duplicates:1,conflicts:0});
 assert.equal(f.writes,1);
 await b.save({...baseline,company:'Local edit'},0);
 assert.deepEqual(await b.restore(before),{added:0,duplicates:0,conflicts:1});
 assert.equal(b.read()[0].company,'Local edit');
 assert.equal((await createStore(fake().io,fake().locks,safeClock).restore(before)).added,1);
 f.full=true;await assert.rejects(a.save({...card,company:'quota'},1),/full/);assert.equal(f.bytes,before);
});
t('no safe locking writes fail closed; clone shifts dates and removes signature; deletion guarded',async()=>{
 const f=fake(),unsafe=createStore(f.io,null,safeClock),a=createStore(f.io,f.locks,safeClock);
 await assert.rejects(unsafe.save(baseline,0),/multi-tab/);
 const card=await a.save(baseline,0);
 const copy=copyPrior(card,'local-test-c');
 assert.equal(copy.start,'2026-12-20');assert.equal(copy.rows[0].date,'2026-12-20');assert.equal(copy.signature,'');assert.equal(copy.rev,0);
 await assert.rejects(a.remove(card.id,0),/changed/);assert.equal(a.read().length,1);
 await a.remove(card.id,1);assert.equal(a.read().length,0);
});
