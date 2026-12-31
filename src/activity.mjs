import {saveDownload} from './core/export.mjs';
// Only these counters can be persisted. Never pass an event object or form data.
const key='timesheet.activity.v1';
const labels={
  example:'Examples opened or requested',calculation:'Calculated results',preset:'Shift presets applied',copy:'Previous periods copied',
  saved:'Time cards saved',opened:'Saved cards reopened',csv:'CSV downloads started',
  excel:'Excel downloads started',print:'Print dialogs requested',failed:'Report export errors',
  blankPdf:'Blank PDF and chart clicks',blankExcel:'Blank Excel clicks',exampleExcel:'Example Excel clicks'
};
function read(){
  const raw=localStorage.getItem(key);
  if(raw===null)return null;
  const data=JSON.parse(raw);
  return Object.fromEntries(Object.keys(labels).map(k=>[k,Number.isSafeInteger(data[k])&&data[k]>0?data[k]:0]));
}
export function count(action){
  try{
    if(!Object.hasOwn(labels,action))return;
    const data=read();
    if(!data)return;
    data[action]=Math.min(Number.MAX_SAFE_INTEGER,data[action]+1);
    localStorage.setItem(key,JSON.stringify(data));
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
  toggle.addEventListener('change',()=>{
    try{
      if(toggle.checked){if(localStorage.getItem(key)===null)localStorage.setItem(key,'{}');}
      else {localStorage.removeItem(key);clearReports();}
      refresh();
    }catch{refresh();status.textContent='Could not change this setting. Check browser storage.';}
  });
  window.addEventListener('storage',e=>{if(e.key===key||e.key===null){if(e.newValue===null)clearReports();refresh();}});
  window.addEventListener('pageshow',refresh);
  refresh();
}

// Only manually selected, fixed-schema counter snapshots can be combined.
// No file names, identifiers, card data or external requests.
const format='timesheet-counts-v1';
export function combineCounts(reports){
  const keys=Object.keys(labels),total=Object.fromEntries(keys.map(k=>[k,0]));
  for(const report of reports){
    if(report?.format!==format||Object.keys(report).length!==2||
      !report.counts||Object.keys(report.counts).length!==keys.length)throw Error();
    for(const k of keys){
      const n=report.counts[k];
      if(!Number.isSafeInteger(n)||n<0||!Number.isSafeInteger(total[k]+n))throw Error();
      total[k]+=n;
    }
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
  document.getElementById('count-export').onclick=()=>{
    try{
      const counts=read();
      if(!counts)return;
      saveDownload(JSON.stringify({format,counts}),'timesheet-counts.json','application/json');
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
      message.textContent='Combined totals from '+reports.length+' file(s).';
    }catch{
      if(current===version)message.textContent='Choose up to 100 valid counter files, 4 KB each. Card backups are not supported here.';
    }
  };
  return clear;
}
