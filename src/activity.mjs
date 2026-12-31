import {saveDownload} from './core/export.mjs';
// Only these counters can be persisted. Never pass an event object or form data.
const key='timesheet.activity.v1';
const legacyLabels={
  example:'Examples opened or requested',calculation:'Calculated results',preset:'Shift presets applied',copy:'Previous periods copied',
  saved:'Time cards saved',opened:'Saved cards reopened',csv:'CSV downloads started',
  excel:'Excel downloads started',print:'Print dialogs requested',failed:'Report export errors',
  blankPdf:'Blank PDF and chart clicks',blankExcel:'Blank Excel clicks',exampleExcel:'Example Excel clicks'
};
const labels={...legacyLabels,exampleExport:'Example report requests',exampleFailed:'Example report errors'};
const seriesKey='timesheet.activity.series.v2';
export function countReport(action,example){
  count(example?(action==='failed'?'exampleFailed':'exampleExport'):action);
}
function read(){
  const raw=localStorage.getItem(key);
  if(raw===null)return null;
  const data=JSON.parse(raw);
  return Object.fromEntries(Object.keys(labels).map(k=>[k,Number.isSafeInteger(data[k])&&data[k]>0?data[k]:0]));
}
// All tabs use the same origin-scoped lock, including consent changes and snapshots.
// Keep the synchronous single-tab path on browsers without Web Locks.
function exclusive(action){
  const locks=globalThis.navigator?.locks;
  return locks?.request?locks.request(key,{mode:'exclusive'},action):action();
}
export async function count(action){
  try{
    if(!Object.hasOwn(labels,action)||localStorage.getItem(key)===null)return;
    await exclusive(()=>{
      const data=read();
      if(!data)return;
      data[action]=Math.min(Number.MAX_SAFE_INTEGER,data[action]+1);
      localStorage.setItem(key,JSON.stringify(data));
    });
  }catch{/* Optional storage must never interrupt work. */}
}
export function setupCounts(){
  document.querySelectorAll('.template-grid a[download]').forEach(a=>{
    const type=a.closest('.sheet-preview')?'exampleExcel':a.pathname.endsWith('.xlsx')?'blankExcel':'blankPdf';
    a.addEventListener('click',()=>count(type));
  });
  const toggle=document.getElementById('count-enabled');
  if(!toggle)return;
  const list=document.getElementById('counts'),status=document.getElementById('count-status');
  const clearReports=setupReports(status);
  function refresh(){
    list.replaceChildren();
    try{
      const data=read();
      toggle.checked=!!data;
      toggle.disabled=false;
      status.textContent=data?'On · Stored only in this browser.':'Off · No counts stored.';
      document.getElementById('count-export').disabled=!data;
      drawCounts(list,data);
    }catch{toggle.disabled=true;status.textContent='Storage unavailable. Clear site data only after backing up your cards.';}
  }
  toggle.addEventListener('change',async()=>{
    const enabled=toggle.checked;
    toggle.disabled=true;
    try{
      await exclusive(()=>{
        if(enabled){
          if(localStorage.getItem(key)===null){localStorage.removeItem(seriesKey);localStorage.setItem(key,'{}');}
        }else{localStorage.removeItem(key);localStorage.removeItem(seriesKey);clearReports();}
      });
      refresh();
    }catch{refresh();status.textContent='Could not change this setting. Check browser storage.';}
  });
  window.addEventListener('storage',e=>{if(e.key===key||e.key===null){if(e.newValue===null)clearReports();refresh();}});
  window.addEventListener('pageshow',refresh);
  refresh();
}

// Only manually selected, fixed-schema counter snapshots can be combined.
// Generate a random grouping code only on an explicit snapshot download.
const format='timesheet-counts-v2',validSeries=s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s);
function reportSeries(){
  let series=localStorage.getItem(seriesKey);
  if(!validSeries(series)){
    series=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
    localStorage.setItem(seriesKey,series);
  }
  return series;
}
export function combineCounts(reports){
  const groups=new Map(),keys=Object.keys(labels);
  const total=Object.fromEntries(keys.map(k=>[k,0]));
  let legacy=false;
  for(const report of reports){
    const old=report?.format==='timesheet-counts-v1';
    if((!old&&(report?.format!==format||!validSeries(report.series)))||
      Object.keys(report).length!==(old?2:3))throw Error();
    const fields=old?Object.keys(legacyLabels):keys;
    const data=report.counts;
    if(!data||Object.keys(data).length!==fields.length||
      fields.some(k=>!Object.hasOwn(data,k)||!Number.isSafeInteger(data[k])||data[k]<0))throw Error();
    const group=old?'legacy':report.series;
    const previous=groups.get(group);
    // Old reports cannot establish whether totals overlap. Accept copies only.
    if(old)legacy=true;
    if(legacy&&(groups.size&&!previous||previous&&old&&fields.some(k=>data[k]!==previous[k])))
      throw Error('Use one legacy snapshot separately. It cannot be matched to other counter files.');
    const merged={};
    for(const k of fields){
      const prior=previous?.[k]??0;
      merged[k]=Math.max(prior,data[k]);
      total[k]+=merged[k]-prior;
      if(!Number.isSafeInteger(total[k]))throw Error();
    }
    groups.set(group,merged);
  }
  return total;
}
function drawCounts(list,data){
  list.replaceChildren();
  if(!data)return;
  for(const [action,label] of Object.entries(labels)){
    const dt=document.createElement('dt'),dd=document.createElement('dd');
    dt.textContent=label;dd.textContent=String(data[action]);list.append(dt,dd);
  }
}
function setupReports(status){
  const picker=document.getElementById('count-files'),list=document.getElementById('combined-counts');
  const message=document.getElementById('combined-status');
  let version=0;
  function clear(){version++;list.replaceChildren();message.textContent='';picker.value='';}
  document.getElementById('clear-combined').onclick=clear;
  document.getElementById('count-export').onclick=async()=>{
    try{
      const report=await exclusive(()=>{
        const counts=read();
        return counts&&{format,series:reportSeries(),counts};
      });
      if(!report)return;
      saveDownload(JSON.stringify(report),'timesheet-counts.json','application/json');
      status.textContent='Counter file requested. Share only if you choose.';
    }catch{status.textContent='Unable to download counts. Try again.';}
  };
  picker.onchange=async()=>{
    const files=Array.from(picker.files);clear();
    const current=version;
    if(!files.length)return;
    try{
      if(files.length>100||files.some(f=>f.size>4096))throw Error();
      const reports=await Promise.all(files.map(async f=>JSON.parse(await f.text())));
      if(current!==version)return;
      drawCounts(list,combineCounts(reports));
      message.textContent='Combined totals from '+reports.length+' file(s). Overlapping snapshots counted once.';
    }catch(error){
      if(current===version)message.textContent=error.message?.startsWith('Use one legacy')?error.message:'Choose up to 100 valid counter files, 4 KB each. Card backups are not supported here.';
    }
  };
  return clear;
}
