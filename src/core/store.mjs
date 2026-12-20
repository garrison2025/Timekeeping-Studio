import {addDays,dayNumber,clock} from './time.mjs';
export const STORAGE_KEY='timekeeping-studio:v1';
export const BACKUP_LIMIT=2*1024*1024;
const SIGNATURE='Timekeeping Studio';
const allowedModes=['daily','weekly','biweekly'];
const keys=['company','employee','department','signature','notes'];
const rowKeys=['date','in','out','meal','mealStart','paidBreak','rate','project','startFold','endFold','mealFold','leaveMinutes'];
const boundText=(x,max=300)=>x==null?'':(typeof x==='string'&&x.length<=max?x:(()=>{throw new Error('A field is invalid or too long.');})());
const getString=(x,max)=>typeof x==='number'&&Number.isFinite(x)?boundText(String(x),max):boundText(x,max);
const validObj=x=>x!=null&&typeof x==='object'&&!Array.isArray(x);
const goodId=x=>typeof x==='string'&&/^[a-zA-Z0-9_\-]{8,80}$/.test(x);
const limits={date:10,rate:10,in:5,out:5,mealStart:5,meal:5,paidBreak:5,project:160,startFold:8,endFold:8,mealFold:8,leaveMinutes:5};
export function safeCard(data) {
  if(!validObj(data)||!goodId(data.id)||!allowedModes.includes(data.mode)||!Array.isArray(data.rows)||data.rows.length>70) throw new Error('The backup contains an invalid timesheet or too many shifts.');
  const rev=data.rev;
  if(!Number.isSafeInteger(rev)||rev<1)throw new Error('The backup contains an invalid revision.');
  dayNumber(data.start);
  clock(data.weekAt);
  const each= data.rows.map(r=>{
    if(!validObj(r))throw new Error('The backup contains an invalid shift.');
    const clean=Object.fromEntries(rowKeys.map(k=>[k,getString(r[k],limits[k])]));
    dayNumber(clean.date);
    if(r.kind!==undefined&&!['work','leave'].includes(r.kind))throw new Error('Unexpected shift type.');
    return {...clean,kind:r.kind??'work',overnight:r.overnight===true};
  });
  const updated=boundText(data.updated,32);
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(updated)||!Number.isFinite(Date.parse(updated)))throw new Error('The backup contains an invalid save date.');
  const mode=data.timeMode;
  const zone=boundText(data.zone,80);
  if(!['wall','elapsed'].includes(mode)||!/^[A-Za-z_+\-]+(?:\/[A-Za-z0-9_+\-]+)*$/.test(zone))throw new Error('Invalid clock mode or time zone.');
  try{new Intl.DateTimeFormat('en',{timeZone:zone});}catch{throw new Error('Unknown time zone.');}
  const packing=Object.fromEntries(keys.map(k=>[k,boundText(data[k],k==='notes'?8000:150)]));
  const interval=+data.interval;
  if(![1,5,6,15].includes(interval))throw new Error('Invalid rounding comparison.');
  return {id:data.id,rev,updated,mode:data.mode,start:data.start,weekAt:data.weekAt,timeMode:mode,zone,interval,rows:each,
    hideRate:data.hideRate===true,showProject:data.showProject===true,federalOvertime:data.federalOvertime===true,...packing};
}
function parseEnvelope(text) {
  let x;
  if(typeof text!=='string'||new TextEncoder().encode(text).length>BACKUP_LIMIT)throw new Error('The JSON backup is too large (2 MiB limit).');
  try{x=JSON.parse(text);}catch{throw new Error('The file is not valid JSON. Your timesheets were not changed.');}
  if(!validObj(x)||x.format!==SIGNATURE)throw new Error('This is not a Timekeeping Studio backup.');
  if(x.version!==1)throw new Error('This backup version is unsupported. Keep the original file; your timesheets were not changed.');
  if(!Array.isArray(x.records)||x.records.length>300)throw new Error('The backup contains too many records or an invalid record list.');
  const good=x.records.map(safeCard);
  if(new Set(good.map(x=>x.id)).size!==good.length)throw new Error('The backup repeats an identifier. Your timesheets were not changed.');
  return good;
}
const payload = list => JSON.stringify({format:SIGNATURE,version:1,records:list});
const atomicSave=(s,list)=>{
  if(list.length>300)throw new Error('300 timesheet limit. Back up and remove older cards before adding more.');
  const text=payload(list);
  if(new TextEncoder().encode(text).length>BACKUP_LIMIT)throw new Error('Local data exceeds the 2 MiB backup limit. Back up the old cards before freeing space.');
  try{s.setItem(STORAGE_KEY,text);}catch{throw new Error('Browser storage is full or unavailable. The earlier saved data is unchanged; download a readable copy or try again.');}
};

export function createStore(storage, locks, now=()=>new Date().toISOString()) {
  const read=()=>{
    let item; try{item=storage.getItem(STORAGE_KEY);}catch{throw new Error('Browser storage is unavailable.');}
    if(item==null)return [];
    return parseEnvelope(item);
  };
  const exclusive= async action=>{
    if(!locks?.request)throw new Error('Safe multi-tab saving is unavailable in this browser. You can still calculate and export, but local saving is disabled.');
    return locks.request(STORAGE_KEY,{mode:'exclusive'},action);
  };
  return {read,backup:()=>payload(read()),
    async save(card, expectedRevision) {
      return exclusive(()=>{
        const r=read(), prior=r.find(x=>x.id===card.id);
        if((prior?.rev??0)!==expectedRevision)throw new Error('This timesheet changed in another tab. This tab has not overwritten it. Keep a copy, then reload the saved card.');
        const candidate=safeCard({...card,rev:expectedRevision+1,updated:now()});
        atomicSave(storage,[...r.filter(x=>x.id!==candidate.id),candidate]);
        return candidate;
      });
    },
    async remove(id,expectedRevision){
      return exclusive(()=>{
        const r=read(),old=r.find(x=>x.id===id);
        if(!old||old.rev!==expectedRevision)throw new Error('The saved card changed; refresh the list before removing it.');
        atomicSave(storage,r.filter(x=>x.id!==id));return true;
      });
    },
    inspectBackup: parseEnvelope,
    async restore(text){
      // Parse and validate everything before touching the current store.
      const incoming=parseEnvelope(text);
      return exclusive(()=>{
        const r=read(),map=new Map(r.map(card=>[card.id,card]));
        let added=0,duplicates=0,conflicts=0;
        for(const card of incoming){
          if(!map.has(card.id)){map.set(card.id,card);added++;}
          else if(JSON.stringify(map.get(card.id))===JSON.stringify(card))duplicates++;
          else conflicts++;
        }
        if(added)atomicSave(storage,[...map.values()]);
        return {added,duplicates,conflicts};
      });
    }
  };
}
export function copyPrior(card,id) {
  const days=card.mode==='biweekly'?14:card.mode==='weekly'?7:1;
  return {...card,id,rev:0,updated:'',start:addDays(card.start,days),rows:card.rows.map(row=>({...row,date:addDays(row.date,days)})),signature:''};
}
