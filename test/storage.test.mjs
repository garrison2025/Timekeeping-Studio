import t from 'node:test';
import assert from 'node:assert/strict';
import {timecard} from '../src/core/time.mjs';
import {createStore,copyPrior,copyPlan,reviewCopyTargets,editableBackupCopy,STORAGE_KEY} from '../src/core/store.mjs';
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
t('editor save rejects a same-ID, revision and timestamp restored card and preserves the edit rescue',async()=>{
 const f=fake(),a=createStore(f.io,f.locks,safeClock),b=createStore(f.io,f.locks,safeClock);
 const original=await a.saveEditor(baseline,null);
 const reviewed=a.read()[0], edit={...reviewed,notes:'Tab A unsaved note'};
 await b.remove(original);
 const restored={...original,rows:[{...original.rows[0],out:'16:00'}]};
 const archive=JSON.stringify({format:'Timekeeping Studio',version:1,records:[restored]});
 assert.equal((await b.restore(b.previewRestore(archive))).added,1);
 const unchanged=f.bytes,writes=f.writes;
 await assert.rejects(a.saveEditor(edit,reviewed),/has not overwritten it/);
 await assert.rejects(a.saveEditor(edit,null),/has not overwritten it/);
 await assert.rejects(a.saveEditor(edit,{...reviewed,id:'another-fixture'}),/has not overwritten it/);
 assert.equal(f.writes,writes);assert.equal(f.bytes,unchanged);
 assert.equal(b.read()[0].rows[0].out,'16:00');
 const rescue=JSON.parse(editableBackupCopy(edit,'independent-rescue',safeClock())).records[0];
 assert.deepEqual([rescue.id,rescue.rev,rescue.notes,rescue.rows[0].out],['independent-rescue',1,'Tab A unsaved note','17:00']);
 const fresh=a.read()[0];
 await b.save({...baseline,id:'unrelated-fixture'},0);
 const next=await a.saveEditor({...fresh,notes:'Tab A reviewed the new card'},fresh);
 assert.deepEqual([next.id,next.rev,next.rows[0].out],[reviewed.id,2,'16:00']);
 const later=await a.saveEditor({...next,notes:'Tab A continues editing'},next);
 assert.deepEqual([later.rev,later.rows[0].out],[3,'16:00']);
 assert.equal(b.read().find(x=>x.id==='unrelated-fixture').rev,1);
});

t('backup scope is versioned, atomic, idempotent and non-overwriting',async()=>{
 const f=fake(),a=createStore(f.io,f.locks,safeClock),bF=fake(),b=createStore(bF.io,bF.locks,safeClock);
 const card=await a.save(baseline,0);
 const before=f.bytes;
 for(const data of ['{','{"format":"Timekeeping Studio","version":0,"records":[]}', '{'+ 'q'.repeat(2100000),JSON.stringify({format:'Timekeeping Studio',version:1,records:[card,{invalid:true}]})]){
  assert.throws(()=>a.previewRestore(data)); assert.equal(f.bytes,before);
 }
 assert.deepEqual(await a.restore(a.previewRestore(before)),{added:0,duplicates:1,conflicts:0});
 assert.equal(f.writes,1);
 await b.save({...baseline,company:'Local edit'},0);
 assert.deepEqual(await b.restore(b.previewRestore(before)),{added:0,duplicates:0,conflicts:1});
 assert.equal(b.read()[0].company,'Local edit');
 const fresh=fake(), empty=createStore(fresh.io,fresh.locks,safeClock);
 assert.equal((await empty.restore(empty.previewRestore(before))).added,1);
 f.full=true;await assert.rejects(a.save({...card,company:'quota'},1),/full/);assert.equal(f.bytes,before);
});
t('restore review counts are additive, exact, single use, and make no writes until confirmed',async()=>{
 const f=fake(),a=createStore(f.io,f.locks,safeClock),b=createStore(f.io,f.locks,safeClock);
 const duplicate=await a.save(baseline,0);
 const conflict=await a.save({...baseline,id:'local-conflict',company:'Existing local company'},0);
 const pending={...duplicate,id:'restored-new-card',company:'Incoming company'};
 const file=JSON.stringify({format:'Timekeeping Studio',version:1,records:[duplicate,{...conflict,company:'Incoming different company'},pending]});
 const started=f.bytes;
 const aReview=a.previewRestore(file);
 assert.deepEqual(aReview,{added:1,duplicates:1,conflicts:1});assert.equal(f.bytes,started);
 await assert.rejects(b.restore(aReview),/Review this backup/);
 // Content changes but the class and therefore all three counts remain the same.
 const revised=await b.save({...conflict,company:'Edited locally again'},1), prior=f.bytes;
 assert.deepEqual(a.previewRestore(file),aReview);
 await assert.rejects(a.restore(aReview),/matching saved card changed/);assert.equal(f.bytes,prior);
 await assert.rejects(a.restore(aReview),/Review this backup/);assert.equal(f.bytes,prior);
 const freshReview=a.previewRestore(file);
 // An unrelated ordinary save doesn't invalidate the approved file comparison.
 const unrelated=await b.save({...baseline,id:'outside-the-file'},0);
 assert.deepEqual(await a.restore(freshReview),{added:1,duplicates:1,conflicts:1});
 assert.deepEqual(a.read(),[duplicate,revised,unrelated,pending]);
 await assert.rejects(a.restore(freshReview),/Review this backup/);
 const finished=f.bytes;
 f.full=true;
 const next=a.previewRestore(JSON.stringify({format:'Timekeeping Studio',version:1,records:[{...pending,id:'another-new-card'}]}));
 await assert.rejects(a.restore(next),/full or unavailable/);assert.equal(f.bytes,finished);
});
t('editable rescue is a bounded separate backup preserving partial input without writing the original',async()=>{
 const f=fake(),s=createStore(f.io,f.locks,safeClock);
 const existing=await s.save(baseline,0), before=f.bytes;
 const pending={...existing,notes:'Synthetic unsaved notes',hideRate:true,
  rows:[{date:'2026-12-13',in:'09:00',out:'',rate:'37.25',project:'Synthetic project'}]};
 assert.throws(()=>editableBackupCopy(pending,pending.id,safeClock()),/separate identifier/);
 const backup=editableBackupCopy(pending,'rescue-copy-id',safeClock());
 assert.equal(f.bytes,before);
 const snapshot=JSON.parse(backup).records[0];
 assert.equal(snapshot.id,'rescue-copy-id');assert.equal(snapshot.rev,1);
 assert.equal(snapshot.rows[0].out,'');assert.equal(snapshot.rows[0].rate,'37.25');assert.equal(snapshot.notes,'Synthetic unsaved notes');
 const planned=s.previewRestore(backup);assert.deepEqual(planned,{added:1,duplicates:0,conflicts:0});
 assert.deepEqual(await s.restore(planned),{added:1,duplicates:0,conflicts:0});assert.deepEqual(s.read(),[existing,snapshot]);
});
const dstFixture={...baseline,id:'synthetic-elapsed-dst',mode:'daily',start:'2026-03-08',timeMode:'elapsed',
 rows:[{date:'2026-03-08',in:'01:15',out:'04:30'}]};
t('direct saves reject dated spring-gap In/Out including overnight, before touching existing browser data',async()=>{
 const f=fake(),s=createStore(f.io,f.locks,safeClock);
 const original=await s.save(dstFixture,0), prior=f.bytes;
 const inGap={...original,rows:[{...original.rows[0],in:'02:15'}]};
 const outGap={...original,rows:[{...original.rows[0],out:'02:15'}]};
 await assert.rejects(s.save(inGap,1),/Shift 1: the In clock time does not exist/);
 await assert.rejects(s.save(outGap,1),/Shift 1: the Out clock time does not exist/);
 const overnight={...dstFixture,start:'2026-03-07',rows:[{date:'2026-03-07',in:'22:30',out:'02:15'}]};
 await assert.rejects(s.save(overnight,1),/the Out clock time does not exist/);
 assert.equal(f.bytes,prior);assert.equal(f.writes,1);
 const recovery=JSON.parse(editableBackupCopy(inGap,'rescue-elapsed-dst',safeClock()));
 assert.equal(recovery.records[0].rows[0].in,'02:15');assert.equal(f.bytes,prior);
 const repaired=await s.save({...original,rows:[{...original.rows[0],in:'03:15'}]},1);
 assert.equal(repaired.id,original.id);assert.equal(repaired.rev,2);assert.equal(repaired.rows[0].in,'03:15');
});
t('saving a nonexistent elapsed week anchor leaves old bytes and editable rescue available',async()=>{
 const f=fake(),store=createStore(f.io,f.locks,safeClock);
 const first=await store.save({...dstFixture,mode:'biweekly',rows:[{date:'2026-03-08',in:'08:00',out:'10:00'}]},0);
 const before=f.bytes, changed={...first,weekAt:'02:15'};
 await assert.rejects(store.save(changed,1),/fixed workweek start time does not exist/);
 assert.equal(f.bytes,before);assert.equal(f.writes,1);
 const rescue=JSON.parse(editableBackupCopy(changed,'rescue-anchor-gap',safeClock()));
 assert.equal(rescue.version,1);assert.equal(rescue.records[0].weekAt,'02:15');assert.notEqual(rescue.records[0].id,first.id);
 const corrected=await store.save({...changed,weekAt:'03:15'},1);
 assert.equal(corrected.id,first.id);assert.equal(corrected.rev,2);assert.equal(corrected.rows[0].in,'08:00');
});
t('legacy nonexistent anchors remain structurally readable while recoverable, wall and repeated anchors can still save',async()=>{
 const f=fake(),store=createStore(f.io,f.locks,safeClock);
 const old={...dstFixture,id:'legacy-week-gap',rev:1,updated:safeClock(),weekAt:'02:15',
  rows:[{date:'2026-03-08',in:'08:00',out:'10:00'}]};
 const archive=JSON.stringify({format:'Timekeeping Studio',version:1,records:[old]});
 assert.deepEqual(await store.restore(store.previewRestore(archive)),{added:1,duplicates:0,conflicts:0});
 const before=f.bytes, snap=store.read()[0];
 assert.equal(snap.weekAt,'02:15');assert.equal(JSON.parse(store.backup()).records[0].weekAt,'02:15');assert.equal(f.bytes,before);
 const corrected=await store.save({...snap,weekAt:'03:15'},1);
 assert.equal(corrected.id,old.id);
 const wall=await store.save({...old,id:'wall-clock-anchor-gap',timeMode:'wall',rows:[{date:'2026-03-08',in:'08:00'}]},0);
 assert.equal(wall.weekAt,'02:15');assert.equal(wall.rows[0].out,'');
 const incomplete=await store.save({...old,id:'pending-elapsed-anchor',weekAt:'03:15',rows:[{date:'2026-03-08',in:'08:00'}]},0);
 assert.equal(incomplete.rows[0].out,'');
 const fallback=await store.save({...old,id:'earlier-fall-anchor',start:'2026-11-01',weekAt:'01:30',rows:[{date:'2026-11-01',in:'08:00',out:'10:00'}]},0);
 assert.equal(fallback.weekAt,'01:30');
});
t('legacy read/import stays structural, and incomplete, wall-clock and both repeated-hour folds stay usable',async()=>{
 const f=fake(),s=createStore(f.io,f.locks,safeClock), old={...dstFixture,rev:1,updated:safeClock(),
  rows:[{date:'2026-03-08',in:'02:15',out:'04:30'}]};
 const archived=JSON.stringify({format:'Timekeeping Studio',version:1,records:[old]});
 assert.deepEqual(await s.restore(s.previewRestore(archived)),{added:1,duplicates:0,conflicts:0});
 assert.equal(s.read()[0].rows[0].in,'02:15');
 const wall=await s.save({...dstFixture,id:'separate-wall-draft',timeMode:'wall',rows:[{date:'2026-03-08',in:'02:15'}]},0);
 const incomplete=await s.save({...dstFixture,id:'separate-elapsed-draft',rows:[{date:'2026-03-08',in:'01:15'}]},0);
 assert.equal(wall.rows[0].out,'');assert.equal(incomplete.rows[0].out,'');
 for(const fold of ['earlier','later']){
  const valid=await s.save({...dstFixture,id:'valid-repeated-'+fold,start:'2026-11-01',
   rows:[{date:'2026-11-01',in:'01:30',out:'02:30',startFold:fold}]},0);
  assert.equal(valid.rows[0].startFold,fold);assert.equal(valid.rows[0].in,'01:30');
 }
 const fixed=await s.save({...old,rows:[{...old.rows[0],in:'03:15'}]},1);
 assert.equal(fixed.id,old.id);assert.equal(fixed.rev,2);
});
t('no safe locking writes fail closed; clone shifts dates and removes signature; deletion guarded',async()=>{
 const f=fake(),unsafe=createStore(f.io,null,safeClock),a=createStore(f.io,f.locks,safeClock);
 await assert.rejects(unsafe.save(baseline,0),/multi-tab/);
 const card=await a.save(baseline,0);
 const copy=copyPrior(card,'local-test-c');
 assert.equal(copy.start,'2026-12-20');assert.equal(copy.rows[0].date,'2026-12-20');assert.equal(copy.signature,'');assert.equal(copy.rev,0);
 await assert.rejects(unsafe.remove(card),/multi-tab/);assert.equal(a.read().length,1);
 await assert.rejects(a.remove({...card,rev:2}),/changed/);assert.equal(a.read().length,1);
 await a.remove(card);assert.equal(a.read().length,0);
});

t('archive deletion cannot remove a restored card with the same ID, revision and timestamp but different entries',async()=>{
 const f=fake(),a=createStore(f.io,f.locks,safeClock),b=createStore(f.io,f.locks,safeClock);
 const original=await a.save(baseline,0);
 const reviewed=a.read()[0];
 await b.remove(original);
 const restored={...reviewed,rows:[{...reviewed.rows[0],out:'16:00'}]};
 const text=JSON.stringify({format:'Timekeeping Studio',version:1,records:[restored]});
 assert.deepEqual(await b.restore(b.previewRestore(text)),{added:1,duplicates:0,conflicts:0});
 await b.save({...baseline,id:'unrelated-fixture'},0);
 const before=f.bytes,writes=f.writes;
 await assert.rejects(a.remove(reviewed),/Nothing was removed; review the current card/);
 assert.equal(f.writes,writes);assert.equal(f.bytes,before);
 assert.equal(a.read().find(x=>x.id===reviewed.id).rows[0].out,'16:00');
 const current=a.read().find(x=>x.id===reviewed.id);
 await b.save({...a.read().find(x=>x.id==='unrelated-fixture'),notes:'Other card changed after review'},1);
 await a.remove(current);
 assert.deepEqual(b.read().map(x=>x.id),['unrelated-fixture']);
 assert.equal(b.read()[0].notes,'Other card changed after review');
});

const previousPeriod={...baseline,start:'2026-12-07',notes:'One-off fixture',signature:'Fictional signature',employee:'Fictional worker',department:'One shift project',rows:[
 {date:'2026-12-07',kind:'work',in:'09:00',out:'17:00',meal:'30',mealStart:'12:30',paidBreak:'10',rate:'20.50',project:'ONE-OFF',startFold:'earlier'},
 {date:'2026-12-08',kind:'leave',leaveMinutes:'480',rate:'20.50'},
 {date:'2026-12-09',kind:'work',in:'08:00',rate:'99.00'},
]};
t('copy preview only projects work and omits one-time fields, unless a common recurring rate is expressly requested',()=>{
 const plan=copyPlan(previousPeriod,'new-period-a');
 assert.equal(plan.candidate.start,'2026-12-14');assert.equal(plan.end,'2026-12-20');
 assert.deepEqual(plan.shifts.map(x=>[x.sourceDate,x.targetDate]),[['2026-12-07','2026-12-14']]);
 assert.equal(plan.leaveSkipped,1);assert.equal(plan.incompleteSkipped,1);assert.equal(plan.rateAllowed,true);
 assert.equal(plan.candidate.rows.length,7);assert.equal(plan.candidate.rows.filter(x=>x.in).length,1);
 const c=plan.candidate;
 assert.deepEqual([c.notes,c.signature,c.department],['','','']);
 assert.deepEqual([c.rows[0].date,c.rows[0].in,c.rows[0].out,c.rows[0].meal,c.rows[0].mealStart,c.rows[0].paidBreak],['2026-12-14','09:00','17:00','30','12:30','10']);
 assert.equal(c.rows[0].rate,undefined);assert.equal(c.rows[0].project,undefined);assert.equal(c.rows[0].startFold,undefined);
 assert.equal(c.rows[0].leaveMinutes,undefined);
 assert.equal(copyPlan(previousPeriod,'new-period-a',true).candidate.rows[0].rate,'20.50');
 const mixed={...previousPeriod,rows:[previousPeriod.rows[0],{date:'2026-12-08',in:'08:00',out:'17:00',rate:'40.00'}]};
 assert.equal(copyPlan(mixed,'new-period-a',true).rateAllowed,false);
 assert.equal(copyPlan(mixed,'new-period-a',true).candidate.rows[1].rate,undefined);
 assert.equal(copyPlan({...previousPeriod,hideRate:true},'new-period-a',true).candidate.rows[0].rate,undefined);
});
t('copy consent cannot overwrite a target period or accept a stale source revision even across tabs',async()=>{
 const f=fake(),a=createStore(f.io,f.locks,safeClock),b=createStore(f.io,f.locks,safeClock);
 const card=await a.save(previousPeriod,0), before=f.writes;
 await a.save({...card,notes:'The source changed while the dialog was open.'},1);
 await assert.rejects(a.copyNext(card.id,1,'new-period-a'),/source card changed/);
 assert.equal(f.writes,before+1);
 const racers=await Promise.allSettled([a.copyNext(card.id,2,'new-period-a'),b.copyNext(card.id,2,'new-period-b',true)]);
 assert.equal(racers.filter(x=>x.status==='fulfilled').length,1);
 const failure=racers.find(x=>x.status==='rejected');
 assert.match(failure.reason.message,/already exists/);
 assert.equal(a.read().length,2);
 assert.equal(a.read().find(x=>x.id===card.id).notes,'The source changed while the dialog was open.');
 const copy=a.read().find(x=>x.id!==card.id);assert.equal(copy.start,'2026-12-14');assert.equal(copy.rows[1].leaveMinutes,'');
 const occupied=f.bytes;
 await assert.rejects(b.copyNext(card.id,2,'new-period-c'),/already exists/);
 assert.equal(f.bytes,occupied);
});
t('copy fails closed for missing shifts, quota, and unavailable local locking',async()=>{
 const f=fake(),a=createStore(f.io,f.locks,safeClock);
 const noWork=await a.save({...previousPeriod,rows:[previousPeriod.rows[1]]},0);
 await assert.rejects(a.copyNext(noWork.id,1,'new-period-a'),/No complete worked shifts/);
 const ready=await a.save(previousPeriod,1), original=f.bytes;
 await assert.rejects(createStore(f.io,null).copyNext(ready.id,2,'new-period-a'),/multi-tab/);
 f.full=true;
 await assert.rejects(a.copyNext(ready.id,2,'new-period-a'),/full or unavailable/);
 assert.equal(f.bytes,original);
});
t('a shifted elapsed copy never writes a nonexistent punch, meal or week anchor',async()=>{
 const samples=[
  [{in:'02:30',out:'04:30'},'00:00',/In clock time does not exist/],
  [{in:'01:30',out:'02:30'},'00:00',/Out clock time does not exist/],
  [{in:'01:30',out:'04:30',meal:'30',mealStart:'02:30'},'00:00',/Meal start clock time does not exist/],
  [{in:'08:00',out:'12:00'},'02:30',/fixed workweek start time does not exist/],
 ];
 for(const [punches,weekAt,expected] of samples){
  const f=fake(),s=createStore(f.io,f.locks,safeClock);
  const start='2026-03-01',dest='2026-03-08',copyId='next-spring-fixture';
  const source=await s.save({...baseline,start,weekAt,timeMode:'elapsed',rows:[{date:start,...punches}]},0);
  const plan=copyPlan(source,copyId);
  assert.equal(plan.candidate.start,dest);
  const before=f.bytes,writes=f.writes;
  await assert.rejects(s.save(plan.candidate,0),expected);
  await assert.rejects(s.copyNext(source.id,source.rev,copyId),e=>e.message.includes(dest)&&/was not created/.test(e.message)&&expected.test(e.message));
  assert.equal(f.writes,writes);assert.equal(f.bytes,before);assert.deepEqual(s.read(),[source]);
  const corrected=await s.save({...source,weekAt:'00:00',rows:[{date:start,in:'03:30',out:'05:30'}]},source.rev);
  const next=await s.copyNext(corrected.id,corrected.rev,copyId);
  assert.equal(next.start,dest);assert.equal(next.rev,1);assert.equal(s.read().length,2);
 }
});

t('copy still allows wall-clock entries and recoverable elapsed repeated hours',async()=>{
 const f=fake(),s=createStore(f.io,f.locks,safeClock);
 const spring='2026-03-01',fall='2026-10-25';
 const wall=await s.save({...baseline,start:spring,weekAt:'02:30',rows:[{date:spring,in:'02:30',out:'04:30'}]},0);
 const wallCopy=await s.copyNext(wall.id,wall.rev,'copy-wall-fixture');
 assert.equal(wallCopy.start,'2026-03-08');assert.equal(wallCopy.rows[0].in,'02:30');
 const elapsed=await s.save({...baseline,id:'other-source-fixture',start:fall,timeMode:'elapsed',rows:[{date:fall,in:'01:30',out:'03:30'}]},0);
 const elapsedCopy=await s.copyNext(elapsed.id,elapsed.rev,'copy-fold-fixture');
 assert.equal(elapsedCopy.start,'2026-11-01');assert.equal(elapsedCopy.rows[0].in,'01:30');
 assert.equal(elapsedCopy.rows[0].startFold,'');
});

t('copy cannot create a target beyond the supported editor period',()=>{
 const source={...previousPeriod,start:'2099-12-12',rows:[{date:'2099-12-12',in:'08:00',out:'16:00'}]};
 assert.throws(()=>copyPlan(source,'new-period-a'),/latest supported start date/);
});
t('100 rows survive persistence and a 101st row cannot corrupt the save',async()=>{
 const f=fake(),store=createStore(f.io,f.locks,safeClock);
 const rows=Array.from({length:100},()=>({date:baseline.start,kind:'work'}));
 const saved=await store.save({...baseline,rows},0);
 const before=f.bytes;
 assert.equal(saved.rows.length,100);
 await assert.rejects(store.save({...saved,rows:[...rows,rows[0]]},1),/too many/);
 assert.equal(f.bytes,before);
});

t('fresh elapsed saves use the same fold chronology while legacy reads remain structural',async()=>{
 const f=fake(),s=createStore(f.io,f.locks,safeClock),day='2026-11-01';
 const basic={...dstFixture,id:'fold-order-proof',start:day};
 const forward={date:day,in:'01:45',out:'01:15',startFold:'earlier',endFold:'later'};
 const valid=await s.save({...basic,rows:[forward]},0);
 assert.equal(valid.rev,1);assert.equal(valid.rows[0].endFold,'later');
 const old=f.bytes,reverse={...forward,startFold:'later',endFold:'earlier'};
 for(const row of [reverse,{...reverse,in:'01:15',out:'01:45'}])
  await assert.rejects(s.save({...valid,rows:[row]},1),/Shift 1: The selected Out occurrence must be after In/);
 assert.equal(f.writes,1);assert.equal(f.bytes,old);
 const recover=JSON.parse(editableBackupCopy({...valid,rows:[reverse]},'dst-fold-recovery',safeClock()));
 assert.equal(recover.records[0].rows[0].endFold,'earlier');assert.equal(f.writes,1);
 const incomplete=await s.save({...basic,id:'fold-order-incomplete',rows:[{...reverse,endFold:''}]},0);
 assert.equal(incomplete.rows[0].endFold,'');
 const nextDay=await s.save({...valid,rows:[{...reverse,overnight:true}]},1);
 assert.equal(nextDay.rev,2);assert.equal(nextDay.rows[0].overnight,true);
 const archived={...valid,id:'fold-order-historical',rows:[reverse]};
 const original=JSON.stringify({format:'Timekeeping Studio',version:1,records:[archived]});
 assert.deepEqual(await s.restore(s.previewRestore(original)),{added:1,duplicates:0,conflicts:0});
 assert.equal(s.read().find(row=>row.id==='fold-order-historical').rows[0].endFold,'earlier');
});

t('saving a nonexistent placed elapsed meal preserves the current valid revision on either side of midnight',async()=>{
 const examples=[
  {zone:'America/New_York',date:'2026-03-08',in:'01:30',out:'03:30',gap:'02:10',correct:'03:00',worked:45,cents:1800},
  {zone:'Australia/Lord_Howe',date:'2026-10-03',in:'23:30',out:'04:00',gap:'02:15',correct:'02:30',worked:225,cents:9000}
 ];
 for(const e of examples){
  const f=fake(),s=createStore(f.io,f.locks,safeClock);
  const entry={date:e.date,in:e.in,out:e.out,meal:'15',mealStart:e.correct,rate:'24'};
  const candidate={...baseline,start:e.date,zone:e.zone,timeMode:'elapsed',rows:[entry]};
  const options={weekStart:e.date,zone:e.zone,mode:'elapsed',periodDays:7};
  const check=card=>{
   const r=timecard(card.rows,options);
   assert.deepEqual([r.valid,r.totalMinutes,r.grossCents],[true,e.worked,e.cents]);
  };
  const first=await s.save(candidate,0);check(first);
  const bytes=f.bytes;
  // Test inferred and (where applicable) deliberate next-day Out.
  for(const overnight of (e.out<e.in?[false,true]:[false])){
   const invalid={...first,rows:[{...entry,mealStart:e.gap,overnight}]};
   const computation=timecard(invalid.rows,options);
   assert.equal(computation.valid,false);
   assert.equal(computation.grossCents,null);
   await assert.rejects(s.save(invalid,1),/Shift 1: the Meal start clock time does not exist/);
   assert.equal(f.writes,1);assert.equal(f.bytes,bytes);
   assert.equal(s.read()[0].rows[0].mealStart,e.correct);
   const rescued=JSON.parse(editableBackupCopy(invalid,'synthetic-meal-rescue',safeClock()));
   assert.equal(rescued.records[0].rows[0].mealStart,e.gap);
  }
  const corrected=await s.save({...first,rows:[entry]},1);
  assert.equal(corrected.id,first.id);assert.equal(corrected.rev,2);check(corrected);
  assert.equal(f.writes,2);
 }
});

t('meal save guard leaves wall, incomplete, unplaced, unresolved repeated and old archive inputs recoverable',async()=>{
 const f=fake(),s=createStore(f.io,f.locks,safeClock);
 const day='2026-03-08',row={date:day,in:'01:30',out:'03:30',meal:'15',mealStart:'02:10'};
 const base={...baseline,start:day,timeMode:'elapsed',rows:[row]};
 for(const [id,card] of [
  ['meal-wall-draft',{...base,timeMode:'wall'}],
  ['meal-incomplete-draft',{...base,rows:[{...row,in:''}]}],
  ['meal-out-incomplete',{...base,rows:[{...row,out:''}]}],
  ['meal-zero-draft',{...base,rows:[{...row,meal:'0'}]}],
  ['meal-unplaced-draft',{...base,rows:[{...row,mealStart:''}]}],
  ['meal-ambiguous-draft',{...base,start:'2026-11-01',rows:[{date:'2026-11-01',in:'00:45',out:'02:30',meal:'15',mealStart:'01:10'}]}]
 ]){
  const saved=await s.save({...card,id},0);
  assert.equal(saved.rev,1);
  assert.equal(saved.rows[0].mealStart,card.rows[0].mealStart);
 }
 const unresolved=await s.save({...base,id:'meal-punch-fold-open',start:'2026-11-01',
  rows:[{date:'2026-11-01',in:'01:10',out:'02:30',meal:'15',mealStart:'01:30'}]},0);
 assert.equal(unresolved.rows[0].startFold,'');
 const archive=editableBackupCopy(base,'meal-old-archive',safeClock());
 const preview=s.previewRestore(archive);
 assert.deepEqual(preview,{added:1,duplicates:0,conflicts:0});
 assert.deepEqual(await s.restore(preview),preview);
 assert.equal(s.read().find(card=>card.id==='meal-old-archive').rows[0].mealStart,row.mealStart);
});

t('copy checks the entire preview after a same-revision restore',async()=>{
 const f=fake(),s=createStore(f.io,f.locks,safeClock);
 const original=await s.save(previousPeriod,0);
 await s.remove(original);
 const replacement=await s.save({...previousPeriod,employee:'Changed during review'},0);
 assert.equal(original.rev,replacement.rev);
 assert.equal(original.updated,replacement.updated);
 const bytes=f.bytes;
 await assert.rejects(s.copyNext(original.id,original.rev,'target-after-restore',true,original),/source card changed/);
 assert.equal(f.bytes,bytes);
 const copy=await s.copyNext(replacement.id,replacement.rev,'target-reviewed',false,replacement);
 assert.equal(copy.employee,replacement.employee);
});

t('clear all needs exact single-use review and never deletes cards changed or added after review',async()=>{
 const f=fake(),a=createStore(f.io,f.locks,safeClock),b=createStore(f.io,f.locks,safeClock);
 const first=await a.save(baseline,0);
 const stale=a.previewClear();
 assert.equal(stale.count,1);
 await b.save({...first,notes:'Other tab saved an edit'},1);
 await assert.rejects(a.clear(stale),/changed in another tab/);
 assert.equal(a.read()[0].notes,'Other tab saved an edit');
 await assert.rejects(a.clear(stale),/Review the saved cards/);
 const staleAdd=a.previewClear();
 await b.save({...baseline,id:'local-test-extra'},0);
 await assert.rejects(a.clear(staleAdd),/Nothing was removed/);
 const review=a.previewClear();
 assert.equal(review.count,2);
 const backup=a.backup(),before=f.bytes;
 f.full=true;
 await assert.rejects(a.clear(review),/earlier saved data is unchanged/);
 assert.equal(f.bytes,before);
 f.full=false;
 assert.equal(await a.clear(a.previewClear()),2);
 assert.deepEqual(a.read(),[]);
 await assert.rejects(b.saveEditor({...first,company:'Stale'},first),/another tab/);
 assert.equal(await a.clear(a.previewClear()),0);
 assert.equal((await a.restore(a.previewRestore(backup))).added,2);
 assert.equal(a.read().length,2);
});

t('copy keeps the weekday cards aligned and appends all split shifts in stable order',()=>{
 for(const [mode,days] of [['weekly',7],['biweekly',14]]){
  const source={...previousPeriod,mode,rows:['09:00','13:00','17:00'].map((start,i)=>({
   date:'2026-12-07',kind:'work',in:start,out:['12:00','16:00','18:00'][i],rate:'20'
  }))};
  if(days===14)source.rows.push({...source.rows[0],date:'2026-12-14'});
  const {candidate}=copyPlan(source,'copy-split-fixture',true);
  assert.equal(candidate.rows.length,days+2);
  for(let i=0;i<days;i++)assert.equal(candidate.rows[i].date,new Date(Date.parse(candidate.start)+i*86400000).toISOString().slice(0,10));
  assert.deepEqual(candidate.rows.slice(days).map(r=>[r.date,r.in,r.rate]),[[candidate.start,'13:00','20.00'],[candidate.start,'17:00','20.00']]);
  assert.equal(candidate.rows[0].in,'09:00');
  if(days===14)assert.equal(candidate.rows[7].in,'09:00');
 }
});

t('separate named employees can explicitly copy into one period without changing existing cards',async()=>{
 const f=fake(),store=createStore(f.io,f.locks,safeClock);
 const a=await store.save({...previousPeriod,employee:'Alex Lane'},0);
 const b=await store.save({...previousPeriod,id:'second-worker',employee:'Jo Lee'},0);
 const first=await store.copyNext(a.id,1,'first-target',true);
 const {candidate}=copyPlan(b,'second-target');
 const targets=reviewCopyTargets(store.read(),candidate);
 const before=f.bytes;
 await assert.rejects(store.copyNext(b.id,1,candidate.id),/Review the copy again/);
 assert.equal(f.bytes,before);
 const second=await store.copyNext(b.id,1,candidate.id,false,b,targets);
 assert.equal(second.start,first.start);
 assert.equal(second.employee,'Jo Lee');
 assert.equal(second.rows[0].rate,'');
 assert.deepEqual(store.read().find(c=>c.id===first.id),first);
 await assert.rejects(store.copyNext(b.id,1,'duplicate-target'),/already exists/);
});
t('ambiguous names, reused IDs and a different target after review stop the copy',async()=>{
 const f=fake(),store=createStore(f.io,f.locks,safeClock);
 const a=await store.save({...previousPeriod,employee:'Alex Lane'},0);
 const first=await store.copyNext(a.id,1,'first-target');
 for(const employee of ['','  ','Ａｌｅｘ   lane','alex LANE','Alex\u200b Lane']){
   assert.throws(()=>reviewCopyTargets([first],{...first,id:'other-target',company:'Other',employee}),/already exists/);
 }
 assert.throws(()=>reviewCopyTargets([{...first,employee:''}],{...first,id:'other-target'}),/Enter employee names/);
 assert.throws(()=>reviewCopyTargets([first],{...first,start:'2027-01-01'}),/ID already exists/);
 const b=await store.save({...previousPeriod,id:'other-worker',employee:'Jo Lee'},0);
 const targets=reviewCopyTargets(store.read(),copyPlan(b,'other-target').candidate);
 await store.save({...first,employee:'Pat'},1);
 const before=f.bytes;
 await assert.rejects(store.copyNext(b.id,1,'other-target',false,b,targets),/Review the copy again/);
 assert.equal(f.bytes,before);
});
