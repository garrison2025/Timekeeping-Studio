// A tab-scoped draft is separate from the permanent time-card archive.
export function attachDraft({key,anchor,read,apply,incomplete}){
  const storageKey='timekeeping:'+key+':draft:v1';
  const initial=read();
  const bar=document.createElement('div');
  bar.className='actions';
  const status=document.createElement('span');
  status.className='hint';
  status.setAttribute('role','status');
  const clear=document.createElement('button');
  clear.type='button';
  clear.className='secondary';
  clear.textContent='Clear draft';
  bar.append(status,clear);
  anchor.before(bar);
  const warn=event=>{event.preventDefault(); event.returnValue='';};
  function message(text,dirty=false){
    status.textContent=text;
    if(dirty)window.addEventListener('beforeunload',warn);
    else window.removeEventListener('beforeunload',warn);
  }
  let blocked=false;
  try{
    const raw=sessionStorage.getItem(storageKey);
    if(raw===null)message('Auto-saves in this tab only. Export before closing.');
    else{
      apply(JSON.parse(raw));
      message('Draft restored in this tab. Export before closing.');
    }
  }catch{
    apply(initial);
    blocked=true;
    message('Draft unavailable. Check browser storage or clear the draft to start over.');
  }
  clear.addEventListener('click',()=>{
    if(!window.confirm('Clear all entries and the saved draft for this worksheet in this tab?'))return;
    try{sessionStorage.removeItem(storageKey);}
    catch{message('Could not clear storage. Your entries are still here.',true);return;}
    blocked=false;
    apply(initial);
    message('Draft cleared. New entries auto-save in this tab only.');
  });
  return ()=>{
    if(blocked)return message('Changes not saved. Draft unavailable. Export before leaving.',true);
    if(incomplete())return message('Changes not saved. Finish the incomplete date or number before leaving.',true);
    try{
      sessionStorage.setItem(storageKey,JSON.stringify(read()));
      message('Draft saved in this tab only. Export before closing.');
    }catch{message('Changes not saved. Check browser storage or export before leaving.',true);}
  };
}
