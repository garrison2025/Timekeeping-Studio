import test from 'node:test';
import assert from 'node:assert/strict';
import {createStore,STORAGE_KEY,copyPlan} from '../src/core/store.mjs';
import {createBrowserArchive,LEDGER_MARKER} from '../src/core/browser-archive.mjs';
const clock=()=> '2026-12-21T00:00:00.000Z';
const fixture={id:'fake-archive-001',rev:0,mode:'weekly',start:'2026-12-21',weekAt:'00:00',timeMode:'wall',zone:'UTC',interval:1,employee:'Fictional Employee',notes:'Private synthetic note',rows:[{date:'2026-12-21',in:'09:00',out:'17:00',meal:'30',rate:'22'}]};
function fake(){
 let raw=null,record,queue=Promise.resolve();const flags={};
 const storage={getItem:()=>raw,setItem:(k,v)=>{assert.equal(k,STORAGE_KEY);if(flags.markerFail&&v===LEDGER_MARKER)throw Error('quota');raw=v;}};
 const locks={request:(k,opts,action)=>{assert.equal(k,STORAGE_KEY);const result=queue.then(action);queue=result.catch(()=>{});return result;}};
 const ledger={read:async()=>{if(flags.readFail)throw Error('read blocked');return flags.corrupt?'bad':record;},write:async v=>{if(flags.writeFail)throw Error('write blocked');record=v;},erase:async()=>{record=undefined;}};
 const old=createStore(storage,locks,clock),open=()=>createBrowserArchive(storage,locks,ledger,()=>{},clock);
 return {flags,storage,old,open,get raw(){return raw;},get ledger(){return record;}};
}
test('migration verifies exact archive, old tabs fail closed, new tabs save and clear in IndexedDB',async()=>{
 const f=fake(),saved=await f.old.save(fixture,0),before=f.old.backup();
 const a=f.open(),b=f.open();
 const preview=a.previewMigration();assert.equal(preview.count,1);assert.equal(f.ledger,undefined);
 assert.equal(await a.migrate(preview),1);assert.equal(f.raw,LEDGER_MARKER);assert.equal(f.ledger,before);assert.equal(a.backup(),before);
 await assert.rejects(f.old.save({...saved,notes:'old tab'},1),/Choose a valid Timesheet Studio backup/);
 await b.refresh();assert.deepEqual(b.read(),[saved]);
 const result=await a.saveEditor({...saved,notes:'Updated synthetic note'},saved);
 await assert.rejects(b.saveEditor({...saved,notes:'stale note'},saved),/another tab/);
 await b.refresh();assert.deepEqual(b.read(),[result]);
 assert.equal(f.raw,LEDGER_MARKER);
 const backup=b.backup();
 assert.equal(await b.clear(b.previewClear()),1);
 assert.equal(JSON.parse(f.ledger).records.length,0);
 assert.ok(!f.ledger.includes('Updated synthetic note'));assert.equal(f.raw,LEDGER_MARKER);
 await a.refresh();assert.equal((await a.restore(a.previewRestore(backup))).added,1);
 await b.refresh();assert.equal(b.read()[0].notes,'Updated synthetic note');
});
test('stale migration review, corrupt copy or marker failure leaves original bytes intact',async()=>{
 const f=fake();const saved=await f.old.save(fixture,0),a=f.open(),review=a.previewMigration();
 await f.old.save({...saved,notes:'Another tab'},1);const before=f.raw;
 await assert.rejects(a.migrate(review),/changed/);assert.equal(f.ledger,undefined);
 for(const flag of ['corrupt','markerFail','writeFail','readFail']){
   f.flags[flag]=true;
   await assert.rejects(a.migrate(a.previewMigration()),/original saved archive remains unchanged/);
   assert.equal(f.raw,before);assert.equal(f.ledger,undefined);
   f.flags[flag]=false;
 }
 await a.migrate(a.previewMigration());const snapshot=f.ledger;
 f.flags.writeFail=true;
 await assert.rejects(a.saveEditor({...a.read()[0],notes:'failed write'},a.read()[0]),/write blocked/);
 assert.equal(f.ledger,snapshot);assert.equal(a.backup(),snapshot);
});
test('unavailable migrated database never appears as an empty or replaceable archive',async()=>{
 const f=fake();await f.old.save(fixture,0);const a=f.open();await a.migrate(a.previewMigration());
 const b=f.open();f.flags.readFail=true;
 await assert.rejects(b.refresh(),/read blocked/);assert.throws(()=>b.read(),/unavailable/);
 await assert.rejects(b.save(fixture,0),/read blocked/);
 assert.equal(f.raw,LEDGER_MARKER);assert.equal(JSON.parse(f.ledger).records.length,1);
});

test('sparse v1 backups remain restorable and migrate without changing any normalized saved fields',async()=>{
 const rows=Array.from({length:100},()=>({date:'2026-11-01',in:'09:00',out:'17:00',meal:'30'}));
 rows[95]={date:'2026-11-01',in:'01:30',out:'01:30',meal:'0',paidBreak:'0',mealStart:'01:45',startFold:'earlier',endFold:'later',mealFold:'earlier',overnight:false,rate:'22',project:'Fictional task'};
 rows[99]={date:'2026-11-01',kind:'leave',leaveMinutes:'60'};
 const records=Array.from({length:180},(_,i)=>({...fixture,id:'sparse-'+i,rev:1,
   start:'2026-11-01',timeMode:'elapsed',zone:'America/New_York',updated:clock(),rows}));
 const f=fake(),source=JSON.stringify({format:'Timekeeping Studio',version:1,records});
 f.storage.setItem(STORAGE_KEY,source);
 const canonical=f.old.read(),backup=f.old.backup();
 assert.ok(Buffer.byteLength(JSON.stringify({format:'Timekeeping Studio',version:1,records:canonical}))>2*1024*1024);
 assert.ok(Buffer.byteLength(backup)<=2*1024*1024);
 const destination=fake().old;
 assert.equal((await destination.restore(destination.previewRestore(backup))).added,180);
 assert.deepEqual(destination.read(),canonical);
 const a=f.open();
 assert.equal(await a.migrate(a.previewMigration()),180);
 assert.equal(f.raw,LEDGER_MARKER);
 const reopened=f.open();await reopened.refresh();
 assert.deepEqual(reopened.read(),canonical);
 assert.equal(reopened.backup(),backup);
});
test('an irreducibly oversized restore fails without truncating or replacing earlier bytes',async()=>{
 const envelope=(prefix)=>JSON.stringify({format:'Timekeeping Studio',version:1,records:
   Array.from({length:135},(_,i)=>({...fixture,id:prefix+'-'+i,rev:1,updated:clock(),notes:'X'.repeat(8000)}))});
 const f=fake(),before=envelope('existing');
 f.storage.setItem(STORAGE_KEY,before);
 const review=f.old.previewRestore(envelope('incoming'));
 assert.equal(review.added,135);
 await assert.rejects(f.old.restore(review),/2 MiB.*earlier saved data is unchanged/);
 assert.equal(f.raw,before);
 assert.equal(f.old.read().length,135);
});

test('next-period copy refuses same-day DST folds that would change into a new overnight or zero shift',async()=>{
 const date='2026-11-01',zone='America/Toronto';
 for(const [start,end] of [['01:45','01:15'],['01:30','01:30']]){
  const f=fake(),row={date,in:start,out:end,startFold:'earlier',endFold:'later',meal:'0',rate:'22'};
  const card=await f.old.save({...fixture,start:date,timeMode:'elapsed',zone,rows:[row]},0);
  const before=f.raw;
  assert.throws(()=>copyPlan(card,'dst-fold-copy'),/repeated clock hour.*No card was created/);
  await assert.rejects(f.old.copyNext(card.id,card.rev,'dst-fold-copy',true,card),/repeated clock hour/);
  assert.equal(f.raw,before);
  assert.deepEqual(f.old.read(),[card]);
 }
 const f=fake();
 const ordinary=await f.old.save({...fixture,start:date,timeMode:'elapsed',zone,
  rows:[{date,in:'22:00',out:'06:00',meal:'0',overnight:true,rate:'22'}]},0);
 const target=await f.old.copyNext(ordinary.id,ordinary.rev,'genuine-overnight-copy',true,ordinary);
 assert.equal(target.rows[0].overnight,true);
 assert.equal(target.rows[0].out,'06:00');
 assert.equal(f.old.read().length,2);
});
