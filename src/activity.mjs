// Only these counters can be persisted. Never pass an event object or form data.
const key='timesheet.activity.v1';
const labels={
  calculation:'Calculated results',preset:'Shift presets applied',copy:'Previous periods copied',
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
  function refresh(){
    list.replaceChildren();
    try{
      const data=read();
      toggle.checked=!!data;
      toggle.disabled=false;
      status.textContent=data?'On · Stored only in this browser.':'Off · No counts stored.';
      if(data)for(const [action,label] of Object.entries(labels)){
        const dt=document.createElement('dt'),dd=document.createElement('dd');
        dt.textContent=label;dd.textContent=String(data[action]);list.append(dt,dd);
      }
    }catch{toggle.disabled=true;status.textContent='Storage unavailable. Clear site data only after backing up your cards.';}
  }
  toggle.addEventListener('change',()=>{
    try{
      if(toggle.checked){if(localStorage.getItem(key)===null)localStorage.setItem(key,'{}');}
      else localStorage.removeItem(key);
      refresh();
    }catch{refresh();status.textContent='Could not change this setting. Check browser storage.';}
  });
  window.addEventListener('storage',e=>{if(e.key===key||e.key===null)refresh();});
  window.addEventListener('pageshow',refresh);
  refresh();
}
