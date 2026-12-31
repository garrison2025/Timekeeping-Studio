import {addDays,dayNumber,clock,rateCents,assertDatedElapsedPunchesExist,assertElapsedWeekAnchorExists,needsSameDayFoldToCopy,isNamedTimeZoneId,timecard,isShiftOverlapError,isUnplacedCrossWeekMealError} from './time.mjs';
export const STORAGE_KEY='timekeeping-studio:v1';
export const BACKUP_LIMIT=2*1024*1024;
export const MAX_CARD_START='2099-12-18';
const SIGNATURE='Timekeeping Studio';
const allowedModes=['daily','weekly','biweekly'];
const keys=['company','employee','department','signature','notes'];
const rowKeys=['date','in','out','meal','mealStart','paidBreak','rate','project','startFold','endFold','mealFold','leaveMinutes'];
const boundText=(x,max=300)=>x==null?'':(typeof x==='string'&&x.length<=max?x:(()=>{throw new Error('A field is invalid or too long.');})());
const getString=(x,max)=>typeof x==='number'&&Number.isFinite(x)?boundText(String(x),max):boundText(x,max);
const validObj=x=>x!=null&&typeof x==='object'&&!Array.isArray(x);
const goodId=x=>typeof x==='string'&&/^[a-zA-Z0-9_\-]{8,80}$/.test(x);
const limits={date:10,rate:10,in:5,out:5,mealStart:5,meal:5,paidBreak:5,project:160,startFold:8,endFold:8,mealFold:8,leaveMinutes:5};
function savedWorkweek(raw,cardMode,timeMode,zone) {
  if(!validObj(raw)||Object.keys(raw).some(k=>!['anchor','payday'].includes(k)))throw new Error('Invalid saved workweek settings.');
  if(cardMode!=='biweekly'||timeMode!=='elapsed')throw new Error('Saved workweek settings require an Elapsed biweekly card.');
  const a=raw.anchor;
  if(!validObj(a)||Object.keys(a).some(k=>!['date','time','zone','occurrence'].includes(k))||a.zone!==zone)throw new Error('Invalid saved workweek anchor or time zone.');
  const anchor={date:boundText(a.date,10),time:boundText(a.time,5),zone};
  if(Object.hasOwn(a,'occurrence'))anchor.occurrence=a.occurrence;
  timecard([],{weekStart:anchor.date,mode:'elapsed',zone,periodDays:14,policyAnchor:anchor});
  const payday=boundText(raw.payday,10);
  if(payday)dayNumber(payday);
  return {anchor,payday};
}
export function safeCard(data) {
  if(!validObj(data)||!goodId(data.id)||!allowedModes.includes(data.mode)||!Array.isArray(data.rows)||data.rows.length>100) throw new Error('The backup contains an invalid timesheet or too many shifts.');
  const rev=data.rev;
  if(!Number.isSafeInteger(rev)||rev<1)throw new Error('The backup contains an invalid revision.');
  dayNumber(data.start);
  clock(data.weekAt);
  const each= data.rows.map(r=>{
    if(!validObj(r))throw new Error('The backup contains an invalid shift.');
    const clean=Object.fromEntries(rowKeys.map(k=>[k,getString(r[k],limits[k])]));
    dayNumber(clean.date);
    if(r.sampleDate===clean.date)clean.sampleDate=clean.date;
    if(r.breakRanges!==undefined){
      const value=boundText(r.breakRanges,1399);
      if(!/^\d{2}:\d{2}[ab]?-\d{2}:\d{2}[ab]?(,\d{2}:\d{2}[ab]?-\d{2}:\d{2}[ab]?)*$/.test(value))throw Error('Invalid unpaid break list.');
      clean.breakRanges=value;
    }
    if(r.kind!==undefined&&!['work','leave'].includes(r.kind))throw new Error('Unexpected shift type.');
    return {...clean,kind:r.kind??'work',overnight:r.overnight===true};
  });
  const updated=boundText(data.updated,32);
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(updated)||!Number.isFinite(Date.parse(updated)))throw new Error('The backup contains an invalid save date.');
  const mode=data.timeMode;
  const zone=boundText(data.zone,80);
  if(!['wall','elapsed'].includes(mode)||!isNamedTimeZoneId(zone))throw new Error('Invalid clock mode or time zone.');
  try{new Intl.DateTimeFormat('en',{timeZone:zone});}catch{throw new Error('Unknown time zone.');}
  const packing=Object.fromEntries(keys.map(k=>[k,boundText(data[k],k==='notes'?8000:150)]));
  const interval=+data.interval;
  if(![1,5,6,15].includes(interval))throw new Error('Invalid rounding comparison.');
  const workweek=Object.hasOwn(data,'workweek')?savedWorkweek(data.workweek,data.mode,mode,zone):null;
  return {id:data.id,rev,updated,mode:data.mode,start:data.start,weekAt:data.weekAt,timeMode:mode,zone,interval,rows:each,...(workweek?{workweek}:{}),
    hideRate:data.hideRate===true,showProject:data.showProject===true,federalOvertime:data.federalOvertime===true,...packing};
}
function parseEnvelope(text) {
  let x;
  if(typeof text!=='string'||new TextEncoder().encode(text).length>BACKUP_LIMIT)throw new Error('The JSON backup is too large (2 MiB limit).');
  try{x=JSON.parse(text);}catch{throw new Error('The file is not valid JSON. Your timesheets were not changed.');}
  if(!validObj(x)||x.format!==SIGNATURE)throw new Error('Choose a valid Timesheet Studio backup.');
  if(x.version!==1&&x.version!==2)throw new Error('This backup version is unsupported. Keep the original file; your timesheets were not changed.');
  if(!Array.isArray(x.records)||x.records.length>300)throw new Error('The backup contains too many records or an invalid record list.');
  if(x.version===1&&x.records.some(card=>validObj(card)&&Object.hasOwn(card,'workweek')))throw new Error('Version 1 cannot contain saved workweek settings. Existing cards were not changed.');
  const good=x.records.map(safeCard);
  if(new Set(good.map(x=>x.id)).size!==good.length)throw new Error('The backup repeats an identifier. Your timesheets were not changed.');
  return good;
}
const payload = list => JSON.stringify({format:SIGNATURE,version:list.some(c=>Object.hasOwn(c,'workweek'))?2:1,records:list});
const fitsBackup=text=>new TextEncoder().encode(text).length<=BACKUP_LIMIT;
export function portablePayload(list){
  const normal=payload(list);
  if(fitsBackup(normal))return normal;
  // Older/sparse v1 archives can grow past the restore limit after defaults
  // are expanded. Omit only exact defaults that safeCard restores on read.
  const omit=(obj,predicate)=>Object.fromEntries(Object.entries(obj).filter(([key,value])=>!predicate(key,value)));
  const compact=payload(list.map(card=>({
    ...omit(card,(key,value)=>(keys.includes(key)&&value==='')||
      (['hideRate','showProject','federalOvertime'].includes(key)&&value===false)),
    rows:card.rows.map(row=>omit(row,(key,value)=>(rowKeys.includes(key)&&key!=='date'&&value==='')||
      (key==='kind'&&value==='work')||(key==='overnight'&&value===false)))
  })));
  if(!fitsBackup(compact))throw new Error('Local data exceeds the 2 MiB backup limit. The earlier saved data is unchanged.');
  return compact;
}
export function editableBackupCopy(card,newId,updated){
  if(newId===card.id)throw new Error('Choose a separate identifier for this editable copy.');
  // This file represents an independent draft, not a new revision of the original.
  const file=payload([safeCard({...card,id:newId,rev:1,updated})]);
  if(new TextEncoder().encode(file).length>BACKUP_LIMIT)throw new Error('The editable copy exceeds the backup size limit.');
  return file;
}
const atomicSave=(s,list)=>{
  if(list.length>300)throw new Error('300 timesheet limit. Back up and remove older cards before adding more.');
  const text=portablePayload(list);
  try{s.setItem(STORAGE_KEY,text);}catch{throw new Error('Browser storage is full or unavailable. The earlier saved data is unchanged; download a readable copy or try again.');}
};

function restoration(incoming,current){
  const byId=new Map(current.map(card=>[card.id,card]));
  const matched=[];
  let added=0,duplicates=0,conflicts=0;
  for(const card of incoming){
    const prior=byId.get(card.id);
    const before=prior===undefined?null:JSON.stringify(prior);
    matched.push(before);
    if(prior===undefined){byId.set(card.id,card);added++;}
    else if(before===JSON.stringify(card))duplicates++;
    else conflicts++;
  }
  return {byId,matched,counts:{added,duplicates,conflicts}};
}
export function createStore(storage, locks, now=()=>new Date().toISOString()) {
  // A review is tied to one validated file and its exact matching local cards.
  const restoreReviews=new WeakMap(), clearReviews=new WeakMap();
  const read=()=>{
    let item; try{item=storage.getItem(STORAGE_KEY);}catch{throw new Error('Browser storage is unavailable.');}
    if(item==null)return [];
    return parseEnvelope(item);
  };
  const exclusive= async action=>{
    if(!locks?.request)throw new Error('Safe multi-tab saving is unavailable in this browser. You can still calculate and export, but local saving is disabled.');
    return locks.request(STORAGE_KEY,{mode:'exclusive'},action);
  };
  const editorConflict=()=>Object.assign(new Error('This timesheet changed in another tab. This tab has not overwritten it. Save your edits as a separate card or download a private backup.'),{code:'CARD_CONFLICT'});
  const writeCard=(card,expectedRevision,expectedSnapshot=null)=>exclusive(()=>{
    const r=read(), prior=r.find(x=>x.id===card.id);
    if((prior?.rev??0)!==expectedRevision||(expectedSnapshot!==null&&JSON.stringify(prior)!==expectedSnapshot))
      throw editorConflict();
    const candidate=safeCard({...card,rev:expectedRevision+1,updated:now()});
    assertDatedElapsedPunchesExist(candidate);
    if(!candidate.workweek)assertElapsedWeekAnchorExists(candidate);
    atomicSave(storage,[...r.filter(x=>x.id!==candidate.id),candidate]);
    return candidate;
  });
  return {read,backup:()=>portablePayload(read()),
    async save(card,expectedRevision){return writeCard(card,expectedRevision);},
    async saveEditor(card,loadedCard){
      const loaded=loadedCard==null?null:safeCard(loadedCard);
      if(card.rev!==(loaded?.rev??0)||(loaded&&loaded.id!==card.id))throw editorConflict();
      // A restored backup may reuse the same ID, revision and timestamp.
      return writeCard(card,card.rev,loaded===null?null:JSON.stringify(loaded));
    },
    async copyNext(sourceId,sourceRevision,targetId,withUniformRate=false,reviewedSource=null,reviewedTargets=[]){
      // A restore may replace the source with the same ID, revision and timestamp.
      const snapshot=reviewedSource===null?null:JSON.stringify(safeCard(reviewedSource));
      return exclusive(()=>{
        const cards=read(), source=cards.find(x=>x.id===sourceId);
        if(!source||source.rev!==sourceRevision||(snapshot!==null&&snapshot!==JSON.stringify(source)))throw new Error('The source card changed. Review the copy again.');
        const {candidate,shifts}=copyPlan(source,targetId,withUniformRate);
        if(!shifts.length)throw new Error('No complete worked shifts are available to copy.');
        const targets=reviewCopyTargets(cards,candidate);
        if(JSON.stringify(targets)!==JSON.stringify(reviewedTargets))
          throw new Error('The cards for this period changed. Review the copy again. No card was created.');
        const saved=safeCard({...candidate,rev:1,updated:now()});
        checkPeriodCopy(saved);
        atomicSave(storage,[...cards,saved]);
        return saved;
      });
    },
    async remove(reviewedCard){
      const reviewed=safeCard(reviewedCard), snapshot=JSON.stringify(reviewed);
      return exclusive(()=>{
        const r=read(),old=r.find(x=>x.id===reviewed.id);
        // A different restored card can reuse both the ID and revision.
        if(!old||JSON.stringify(old)!==snapshot)throw new Error('The saved card changed. Nothing was removed; review the current card before trying again.');
        atomicSave(storage,r.filter(x=>x.id!==reviewed.id));return true;
      });
    },
    previewClear(){
      const records=read(), review=Object.freeze({count:records.length});
      clearReviews.set(review,payload(records));
      return review;
    },
    async clear(review){
      const snapshot=clearReviews.get(review);
      if(snapshot===undefined)throw new Error('Review the saved cards before deleting all of them.');
      clearReviews.delete(review);
      return exclusive(()=>{
        const current=read();
        if(payload(current)!==snapshot)throw new Error('Saved cards changed in another tab. Review the list again. Nothing was removed.');
        if(current.length)atomicSave(storage,[]);
        return current.length;
      });
    },
    previewRestore(text){
      const incoming=parseEnvelope(text);
      const {matched,counts}=restoration(incoming,read());
      const review=Object.freeze(counts);
      restoreReviews.set(review,{incoming,matched});
      return review;
    },
    async restore(review){
      const selection=restoreReviews.get(review);
      if(!selection)throw new Error('Review this backup before restoring it.');
      restoreReviews.delete(review);
      return exclusive(()=>{
        const current=restoration(selection.incoming,read());
        if(current.matched.some((record,i)=>record!==selection.matched[i]))
          throw new Error('A matching saved card changed. Review the restore again. No cards were added or overwritten.');
        if(current.counts.added)atomicSave(storage,[...current.byId.values()]);
        return current.counts;
      });
    }
  };
}
// A name is a local duplicate guard, not a unique employee identifier.
// Refuse ambiguous matches even when the company or department differs.
const employeeKey=name=>(name??'').normalize('NFKC').replace(/\p{Cf}/gu,'').trim().replace(/\s+/gu,' ').toUpperCase();
export function reviewCopyTargets(cards,candidate){
  if(cards.some(c=>c.id===candidate.id))throw new Error('A card with this ID already exists. It was not changed.');
  const name=employeeKey(candidate.employee),targets=[];
  for(const c of cards){
    if(c.mode!==candidate.mode||c.start!==candidate.start)continue;
    const other=employeeKey(c.employee);
    if(!name||!other||name===other){
      const reason=name&&other?'Open the saved card for this employee in My Timesheets.':'Enter employee names on the original and existing cards before copying.';
      throw new Error('A card already exists for the target period. It was not changed. '+reason);
    }
    targets.push([c.id,other]);
  }
  return targets.sort(([a],[b])=>a.localeCompare(b));
}

// Run both during review and again inside the write lock.
export function checkPeriodCopy(saved){
  // Moving valid source punches to new dates can land in a DST gap.
  // Apply the same dated checks as editor save; keep legacy reads structural.
  try{
    assertDatedElapsedPunchesExist(saved);
    if(!saved.workweek)assertElapsedWeekAnchorExists(saved);
    // Copy is an explicit action, not an editable partial-draft save.
    // Refuse complete punches that conflict in the proposed card.
    const check=timecard(saved.rows,{weekStart:saved.start,weekAt:saved.weekAt,
      mode:saved.timeMode,zone:saved.zone,federalOvertime:saved.federalOvertime,
      periodDays:saved.mode==='biweekly'?14:saved.mode==='weekly'?7:1,timeOnly:saved.hideRate,
      ...(saved.workweek?{policyAnchor:saved.workweek.anchor}:{})});
    // Unresolved repeated-hour choices are still allowed in the new
    // editable card; only a definitively detected overlap blocks a copy.
    const rejected=check.errors.find(issue=>isShiftOverlapError(issue)||(saved.workweek&&isUnplacedCrossWeekMealError(issue)));
    if(rejected)throw new Error(saved.rows[rejected.index].date+' · '+rejected.message);
    return check;
  }catch(error){
    throw new Error('The next-period card for '+saved.start+' was not created. '+error.message,{cause:error});
  }
}

export function copyPlan(card,id,withUniformRate=false) {
  const days=card.mode==='biweekly'?14:card.mode==='weekly'?7:1;
  const sourceStart=dayNumber(card.start),start=addDays(card.start,days),end=addDays(start,days-1);
  dayNumber(end);
  if(start>MAX_CARD_START)throw new Error('The target period exceeds the latest supported start date.');
  const shifts=[],rates=[];
  let leaveSkipped=0,incompleteSkipped=0;
  for(const row of card.rows){
    if(row.kind==='leave'){leaveSkipped++;continue;}
    if(![row.in,row.out,row.meal,row.mealStart,row.paidBreak,row.project,row.rate].some(Boolean))continue;
    let sourceDay;
    try{sourceDay=dayNumber(row.date);clock(row.in);clock(row.out);}catch{incompleteSkipped++;continue;}
    if(sourceDay<sourceStart||sourceDay>=sourceStart+days){incompleteSkipped++;continue;}
    if(row.breakRanges&&/[ab]/.test(row.breakRanges))throw Error('Breaks on '+row.date+' depend on repeated hours. Enter these shifts manually in the new period.');
    if(needsSameDayFoldToCopy(row,card.timeMode,card.zone))throw new Error('The shift on '+row.date+' relies on a repeated clock hour. Enter it manually in the new period so it cannot become an overnight or zero-length shift. No card was created.');
    let rate=null;
    try{rate=rateCents(row.rate);}catch{}
    const targetDate=addDays(row.date,days);
    shifts.push({sourceDate:row.date,targetDate,row:{date:targetDate,kind:'work',in:row.in,out:row.out,meal:row.meal,...(row.breakRanges?{breakRanges:row.breakRanges}:{}),mealStart:row.mealStart,paidBreak:row.paidBreak,overnight:row.overnight===true}});
    rates.push(rate);
  }
  // Current records don't distinguish a recurring rate from a one-time override.
  // Offer only an unambiguous common numeric rate for a separate explicit choice.
  const uniformRate=rates.length&&rates[0]!=null&&rates.every(r=>r===rates[0])?rates[0]:null;
  const rateAllowed=card.hideRate!==true&&uniformRate!==null;
  if(withUniformRate&&rateAllowed)for(const shift of shifts)shift.row.rate=(uniformRate/100).toFixed(2);
  // Keep one primary row per date for the foldable calendar. A full card
  // may have room only for its recorded shifts, never discard one for a blank.
  shifts.sort((a,b)=>a.targetDate.localeCompare(b.targetDate)||clock(a.row.in)-clock(b.row.in));
  const first=new Map(),extra=[];
  for(const {row} of shifts){
    if(first.has(row.date))extra.push(row);
    else first.set(row.date,row);
  }
  const rows=[];
  let room=100-shifts.length;
  for(let i=0;i<days;i++){
    const date=addDays(start,i);
    if(first.has(date))rows.push(first.get(date));
    else if(room>0){rows.push({date,kind:'work'});room--;}
  }
  rows.push(...extra);
  const candidate={id,rev:0,updated:'',start,mode:card.mode,weekAt:card.weekAt,timeMode:card.timeMode,zone:card.zone,interval:card.interval,hideRate:card.hideRate,showProject:card.showProject,federalOvertime:card.federalOvertime,company:card.company,employee:card.employee,department:'',signature:'',notes:'',rows,
    ...(card.workweek?{workweek:{anchor:{...card.workweek.anchor},payday:''}}:{})};
  return {candidate,shifts,leaveSkipped,incompleteSkipped,rateAllowed,uniformRate,end};
}
export const copyPrior=(card,id)=>copyPlan(card,id).candidate;
