import {saveDownload} from './core/export.mjs';

const exact=(item,keys)=>item && typeof item==='object' && !Array.isArray(item) &&
  Object.keys(item).length===keys.length && keys.every(k=>Object.hasOwn(item,k));
const rules=['accrualBasis','perPeriod','frequency','annual','hourlyRate','waitDays','resetMonth','dayHours','negative','extraPay','max','carry'];
const check=ok=>{if(!ok)throw Error('Invalid worksheet');};

export function attachDraft({key,anchor,read,apply,incomplete,resetExample=()=>{}}){
  const storageKey='timekeeping:'+key+':draft:v1',prefKey=storageKey+':settings';
  const initial=read(),ot=key==='overtime';
  const bar=document.createElement('section');
  bar.className='draft-tools';
  bar.innerHTML='<div class="actions"><span class="hint" role="status"></span><button type="button" class="secondary" id="draft-clear">Clear draft</button></div>'+
    '<details><summary>Storage, backup &amp; reusable settings</summary>'+
    '<label><input type="checkbox" autocomplete="off" id="draft-keep"> Keep this draft on this browser after closing</label>'+
    '<p class="hint">Use only on a private device. Clearing this draft also turns off long-term saving. Browser data can be erased.</p>'+
    '<div class="actions"><button id="draft-json" class="secondary" type="button">Back up JSON</button><button id="draft-load" type="button" class="secondary">Restore JSON</button><input type="file" accept=".json,application/json" hidden></div>'+
    '<p class="hint">This worksheet only. Private JSON includes all inputs, even hidden pay. It is separate from My Timesheets.</p>'+
    '<strong>Reusable settings</strong><p class="hint">'+(ot?'Save the quick rate, export privacy and each line’s rate and multiplier. Apply to empty lines only.':'Save accrual rules and limits without dates, balances, work logs or leave entries. Applying them requires a new projection.')+' Settings stay on this browser until forgotten.</p>'+
    '<div class="actions"><button type="button" id="pref-save" class="secondary">Save settings</button><button type="button" id="pref-use" class="secondary">Apply settings</button><button type="button" id="pref-delete" class="secondary">Forget settings</button></div>'+
    '<p role="status"></p></details>';
  anchor.before(bar);
  const find=s=>bar.querySelector(s), status=find('span'), keep=find('#draft-keep'),file=find('input[type=file]'),feedback=find('p[role]');
  const note=text=>feedback.textContent=text;
  const warn=event=>{event.preventDefault();event.returnValue='';};
  function message(text,dirty=false){
    status.textContent=text;
    if(dirty)window.addEventListener('beforeunload',warn);
    else window.removeEventListener('beforeunload',warn);
  }
  function upgrade(data){
    if(!ot&&data&&typeof data==='object'&&!Object.hasOwn(data,'accrualBasis')&&!Object.hasOwn(data,'perPeriod')){
      data.accrualBasis='annual';data.perPeriod='';
    }
  }
  function validate(data){
    upgrade(data);
    // Older V1 PTO drafts predate the optional goal.
    if(!ot&&data&&typeof data==='object'&&!Object.hasOwn(data,'goalHours'))data.goalHours='';
    check(exact(data,Object.keys(initial)));
    const field=(el,v)=>{
      if(el.type==='checkbox')return check(typeof v==='boolean');
      check(typeof v==='string' && (el.maxLength==null||el.maxLength<0||v.length<=el.maxLength));
      const copy=el.cloneNode(true);copy.value=v;check(copy.value===v);
    };
    if(ot){
      field(document.getElementById('rate-check'),data.base);
      check(typeof data.hide==='boolean'&&Array.isArray(data.rows)&&data.rows.length>0&&data.rows.length<=100);
      const keys=Object.keys(initial.rows[0]);
      for(const row of data.rows){
        check(exact(row,keys));
        for(const k of keys)field(document.querySelector('#ot-rows [data-k="'+k+'"]'),row[k]);
      }
    }else for(const name of Object.keys(initial))field(name==='goalHours'?document.getElementById('pto-goal'):anchor.elements[name],data[name]);
    return data;
  }
  let persistent=false, previous=null, blocked=false;
  keep.checked=false;
  const storage=()=>persistent?localStorage:sessionStorage;
  const current=()=>storage().getItem(storageKey)===previous;
  const conflict=()=>message('Draft changed elsewhere. Back up this tab before reloading. Changes not saved.',true);
  try{
    previous=sessionStorage.getItem(storageKey);
    if(previous===null){
      try{previous=localStorage.getItem(storageKey);persistent=previous!==null;}catch{keep.disabled=true;}
    }
    keep.checked=persistent;
    if(previous===null)message('Auto-saves in this tab only. Export before closing.');
    else{
      apply(validate(JSON.parse(previous)));
      message(persistent?'Draft restored from this browser.':'Draft restored in this tab. Export before closing.');
    }
  }catch{
    blocked=true;
    message('Draft unavailable. Check storage or clear the draft to start over.');
  }
  function save(){
    if(blocked)return message('Changes not saved. Draft unavailable. Back up before leaving.',true);
    if(incomplete())return message('Changes not saved. Finish the incomplete date or number before leaving.',true);
    try{
      if(!current())return conflict();
      const raw=JSON.stringify(read());
      storage().setItem(storageKey,raw); previous=raw;
      message(persistent?'Draft saved on this browser.':'Draft saved in this tab only. Export before closing.');
      return true;
    }catch{message('Changes not saved. Check browser storage or back up before leaving.',true);}
  }
  keep.onchange=()=>{
    keep.checked=persistent;
    if(blocked||incomplete())return note('Resolve the draft warning first.');
    if(!confirm(persistent?'Remove the long-term copy and keep this draft only in this tab?':'Save all inputs, including private values, on this browser until cleared?'))return;
    try{
      if(!current())return conflict();
      const dest=persistent?sessionStorage:localStorage;
      if(dest.getItem(storageKey)!==null)return note('Another draft exists. Back up this tab and open a fresh tab to review the other draft.');
      const raw=JSON.stringify(read());
      dest.setItem(storageKey,raw);
      try{storage().removeItem(storageKey);}catch(err){dest.removeItem(storageKey);throw err;}
      persistent=!persistent;keep.checked=persistent;previous=raw;
      message(persistent?'Draft saved on this browser.':'Draft saved in this tab only. Export before closing.');
      note('');
    }catch{note('Could not change storage. Check browser settings.');}
  };
  find('#draft-clear').onclick=()=>{
    if(!confirm('Clear this worksheet and its '+(persistent?'long-term browser':'tab')+' draft? Reusable settings are kept.'))return;
    try{
      if(!current())return conflict();
      storage().removeItem(storageKey);
    }catch{message('Could not clear storage. Your entries are still here.',true);return;}
    previous=null;blocked=persistent=keep.checked=false;
    apply(initial);resetExample();note('');
    message('Draft cleared. New entries auto-save in this tab only.');
  };
  const ready=()=>{
    if(!incomplete())return true;
    note('Finish incomplete dates or numbers first.');return false;
  };
  find('#draft-json').onclick=()=>{
    if(!ready()||!confirm('Download all private worksheet inputs, including hidden values? Keep this JSON file private.'))return;
    try{
      const content=JSON.stringify({product:'Timekeeping Studio',version:1,key,data:read()});
      if(new Blob([content]).size>2097152)return note('Backup exceeds 2 MB. Shorten large text entries first.');
      saveDownload(content,key+'-private-draft.json','application/json');
      note('Private backup requested. Check Downloads.');
    }catch{note('Download failed. Your entries remain here.');}
  };
  find('#draft-load').onclick=()=>{file.value='';file.click();};
  file.onchange=async()=>{
    const source=file.files[0];if(!source||!ready())return;
    const snapshot=JSON.stringify(read());
    try{
      check(source.size<=2097152);
      const obj=JSON.parse(await source.text());
      check(exact(obj,['product','version','key','data'])&&obj.product==='Timekeeping Studio'&&obj.version===1&&obj.key===key);
      const data=validate(obj.data);
      if(incomplete()||JSON.stringify(read())!==snapshot||blocked||!current())return note('Draft changed or unavailable. Review before retrying.');
      const summary=ot?data.rows.length+' pay lines. Pay in exports: '+(data.hide?'hidden':'visible'):data.frequency+' schedule through '+(data.projectDate||'an unset date');
      if(!confirm('Restore '+key+' draft? '+summary+'. This replaces current entries. Back up first if needed.'))return;
      const raw=JSON.stringify(data);
      storage().setItem(storageKey,raw);previous=raw;
      apply(data);resetExample();message(persistent?'Draft restored on this browser.':'Draft restored in this tab. Export before closing.');
      note('Restored. Review inputs before exporting.');
    }catch{note('Restore failed. Check worksheet type, version, fields, storage and 2 MB limit.');}
  };
  const prefs=data=>ot?{base:data.base,hide:data.hide,rows:data.rows.map(({rate,multiplier})=>({rate,multiplier}))}:
    Object.fromEntries(rules.map(k=>[k,data[k]]));
  find('#pref-save').onclick=()=>{
    if(!ready()||!confirm('Save these settings on this browser, replacing any previous settings for this tool?'))return;
    try{localStorage.setItem(prefKey,JSON.stringify(prefs(read())));note('Settings saved on this browser.');}
    catch{note('Settings could not be saved.');}
  };
  find('#pref-use').onclick=()=>{
    if(!ready())return;
    try{
      const raw=localStorage.getItem(prefKey);
      if(!raw)return note('No saved settings for this tool.');
      const saved=JSON.parse(raw),data=read();
      upgrade(saved);
      check(exact(saved,Object.keys(prefs(initial))));
      if(ot){
        check(Array.isArray(saved.rows)&&saved.rows.length>0&&saved.rows.length<=100);
        if(data.rows.some(r=>r.date||r.description||r.hours||r.minutes))return note('Back up and clear worked lines first. No entries changed.');
        data.rows=saved.rows.map(r=>{check(exact(r,['rate','multiplier']));return {...initial.rows[0],...r};});
        data.base=saved.base;data.hide=saved.hide;
      }else Object.assign(data,saved);
      validate(data);
      if(!confirm(ot?'Replace rate settings and blank lines? Export pay will be '+(data.hide?'hidden.':'visible.'):'Replace accrual rules and limits? Check your dates and leave after applying.'))return;
      apply(data);resetExample();note(save()?'Settings applied.':'Applied here. Check the draft warning.');
    }catch{note('Could not read these settings. Check storage or save new settings.');}
  };
  find('#pref-delete').onclick=()=>{
    if(!confirm('Forget saved settings for this tool? Current entries stay unchanged.'))return;
    try{localStorage.removeItem(prefKey);note('Settings removed.');}catch{note('Could not remove settings.');}
  };
  return save;
}
