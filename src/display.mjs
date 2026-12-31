// Display only. Never reinterpret local dates as instants or durations as punches.
const key='timekeeping.display.v1';
let current={clock:'',date:''};
try{
  const saved=JSON.parse(localStorage.getItem(key));
  if(['','12','24'].includes(saved?.clock)&&['','mdy','dmy','iso'].includes(saved.date))current=saved;
}catch{}
export function dateLabel(value,fallback=value,mode=current.date){
  if(!mode||!/^\d{4}-\d\d-\d\d$/.test(value))return fallback;
  const [y,m,d]=value.split('-');
  return mode==='mdy'?[m,d,y].join('/'):mode==='dmy'?[d,m,y].join('/'):value;
}
export function punch(value,mode=current.clock){
  if(mode!=='12'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(value))return value;
  const h=Number(value.slice(0,2));
  return (h%12||12)+value.slice(2)+(h<12?' AM':' PM');
}
export const clockMode=()=>current.clock;
function hint(field){
  const show=field.type==='time'?current.clock:current.date;
  const next=field.nextElementSibling;
  const label=next?.classList.contains('format-hint')?next:null;
  if(!show||!field.value){label?.remove();return;}
  const el=label||document.createElement('small');
  el.className='format-hint';
  el.textContent=field.type==='time'?punch(field.value):dateLabel(field.value);
  if(!label)field.after(el);
}
const selector='input[type=time],input[type=date]';
export function hints(root=document){
  root.querySelectorAll(selector).forEach(hint);
}
export function mountFormats(){
  const button=document.createElement('button');
  button.type='button';button.id='formats';button.className='secondary';
  button.textContent='Formats';button.setAttribute('aria-haspopup','dialog');
  document.querySelector('.hero').prepend(button);
  document.addEventListener('input',e=>{if(e.target.matches(selector))hint(e.target);});
  document.documentElement.dataset.clock=current.clock;
  hints();
  button.onclick=()=>{
    // The close event is queued. Remove stale controls before a rapid reopen.
    const previous=document.getElementById('format-dialog');
    if(previous?.open)return;
    previous?.remove();
    const d=document.createElement('dialog');
    d.id='format-dialog';d.setAttribute('aria-labelledby','format-title');
    d.innerHTML='<h2 id="format-title">Time &amp; date formats</h2>'+
      '<label>Clock<select id="fmt-clock"><option value="">Default</option><option value="12">12-hour (AM / PM)</option><option value="24">24-hour</option></select></label>'+
      '<label>Date<select id="fmt-date"><option value="">Default</option><option value="mdy">MM/DD/YYYY</option><option value="dmy">DD/MM/YYYY</option><option value="iso">YYYY-MM-DD</option></select></label>'+
      '<p aria-live="polite"></p><small>Saved in this browser. Device pickers keep their system format. Durations and file exports stay unchanged.</small>'+
      '<div class="actions"><button type="button" class="secondary">Cancel</button><button type="button">Apply</button></div>';
    document.body.append(d);
    const [clock,date]=d.querySelectorAll('select'),[cancel,apply]=d.querySelectorAll('button');
    clock.value=current.clock;date.value=current.date;
    const example=()=>{d.querySelector('p').textContent=dateLabel('2026-12-31','Dec 31, 2026',date.value)+' · '+punch('17:30',clock.value);};
    d.onchange=example;example();
    d.onclose=()=>d.remove();
    cancel.onclick=()=>d.close();
    apply.onclick=()=>{
      current={clock:clock.value,date:date.value};
      document.documentElement.dataset.clock=current.clock;
      hints();document.dispatchEvent(new Event('formatschange'));
      try{
        if(clock.value||date.value)localStorage.setItem(key,JSON.stringify(current));
        else localStorage.removeItem(key);
      }catch{
        d.querySelector('p').textContent='Applied to this page only. Browser storage is unavailable.';
        cancel.textContent='Close';return;
      }
      d.close();
    };
    d.showModal();
  };
}
