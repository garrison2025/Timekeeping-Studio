import {punch,dateLabel} from './display.mjs';
import {fastTime,mealMinutes,pasteRows,applyMeal,compareWeeks,weekend} from './core/grid.mjs';
import {calculateStoredTimecard,hhmm,decimalHours} from './core/time.mjs';
const $=id=>document.getElementById(id);
const json=JSON.stringify;
const keys=['in','out','meal'];
const plain=r=>!r.breakRanges&&r.kind==='work'&&!r.mealStart&&!r.mealFold&&!r.overnight&&!r.startFold&&!r.endFold&&!r.paidBreak;
const empty=r=>plain(r)&&!r.in&&!r.out&&r.meal===''&&!r.rate&&!r.project;
export function mountGrid(read,replace,blocked){
  const bar=document.createElement('div');
  bar.className='shift-bar';
  bar.innerHTML='<button id="compact-grid" type="button">Quick table</button><button type="button" id="shift-undo" title="Undo shift edit">Undo</button><button type="button" id="shift-redo" title="Redo shift edit">Redo</button><button type="button" id="shift-live" title="View totals and export"></button>';
  $('shifts').before(bar);
  const comparison=document.createElement('section');comparison.id='week-change';
  $('totals').closest('.review-strip').after(comparison);
  const back=[],forward=[];
  let owner,period,previous;
  function move(from,to){
    if(!from.length||blocked())return;
    to.push(previous);previous=from.pop();replace(JSON.parse(previous));
  }
  $('shift-undo').onclick=()=>move(back,forward);
  $('shift-redo').onclick=()=>move(forward,back);
  $('shift-live').onclick=()=>{
    const target=$('review-input')||$('deliver').querySelector('summary');
    target.scrollIntoView({block:'center'});target.focus({preventScroll:true});
  };
  $('compact-grid').onclick=()=>{if(!blocked())openSheet(read(),replace);};
  return result=>{
    const card=read(),now=json(card.rows);
    if(owner!==card||period!==card.start){
      owner=card;period=card.start;back.length=forward.length=0;
    }else if(previous!==now){
      back.push(previous);if(back.length>40)back.shift();forward.length=0;
    }
    previous=now;
    $('shift-undo').disabled=!back.length;$('shift-redo').disabled=!forward.length;
    $('shift-live').textContent=result.valid?hhmm(result.totalMinutes)+' · '+decimalHours(result.totalMinutes)+' h':'Review';
    $('shift-live').setAttribute('aria-label',result.valid?'Worked '+hhmm(result.totalMinutes)+'. View totals and export':'Review errors');
    comparison.innerHTML=card.mode==='biweekly'?compareWeeks(card,result):'';
    comparison.hidden=!comparison.innerHTML;
  };
}

function openSheet(card,replace){
  const original=json(card.rows),d=document.createElement('dialog');
  d.id='shift-grid';d.setAttribute('aria-labelledby','grid-heading');
  d.innerHTML='<header><h2 id="grid-heading">Quick table</h2><button id="grid-close" class="secondary">Cancel</button></header>'+
    '<p>Type 830, 5:30pm or 17:30. Earlier out means next day. Paste Excel cells into In: optional YYYY-MM-DD, In, Out, optional break minutes. Changes stay here until applied.</p>'+
    '<div class="grid-actions"><button id="grid-weekdays">Select weekdays</button><button id="grid-none">Deselect</button><label><input type="checkbox" id="grid-hide"> Hide empty weekends</label></div>'+
    '<div class="grid-actions"><label>Copy from <select id="grid-source"></select></label><button id="grid-fill">Fill selected blanks</button></div>'+
    '<details><summary>Automatic break for selected shifts</summary><div class="grid-actions"><label>At least (min)<input id="grid-limit" type="number" min="1" max="1440" value="360"></label><label>Deduct (min)<input id="grid-break" type="number" min="1" value="30"></label><button id="grid-rule">Preview deduction</button></div><p>One-time rule on current gross shift length. Keeps entered breaks, including zero. No automatic deductions on future shifts.</p></details>'+
    '<div class="grid-lines"></div><footer><span id="grid-message" role="status"></span><button id="grid-apply">Apply changes</button></footer>';
  document.body.append(d);
  const list=d.querySelector('.grid-lines'),msg=$('grid-message'),apply=$('grid-apply'),source=$('grid-source');
  const day=new Intl.DateTimeFormat('en-US',{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'});
  const selected=new Set(),inputs=[];
  const headings=document.createElement('div');
  headings.className='grid-lines';
  headings.innerHTML='<div class="grid-labels"><span>Shift</span><span>In</span><span>Out</span><span>Break (min)</span><span>Hours</span></div>';
  list.before(headings);
  const originalRows=structuredClone(card.rows);
  function read(){
    return originalRows.map((r,i)=>{
      if(!inputs[i])return r;
      try{return {...r,in:fastTime(inputs[i].in.value),out:fastTime(inputs[i].out.value),meal:mealMinutes(inputs[i].meal.value)};}
      catch(e){throw Error('Shift '+(i+1)+': '+e.message);}
    });
  }
  function error(e){msg.textContent=e.message;apply.disabled=true;}
  function refresh(note=''){
    for(const row of list.children)row.querySelector('output').textContent='—';
    try{
      const rows=read(),result=calculateStoredTimecard({...card,rows});
      for(const line of result.lines)list.children[line.index].querySelector('output').textContent=hhmm(line.leave?line.leaveMinutes:line.worked)+(line.leave?' leave':'');
      if(!result.valid){
        const issue=result.errors[0];throw Error('Shift '+(issue.index+1)+': '+issue.message);
      }
      const changes=rows.filter((r,i)=>json(r)!==json(originalRows[i])).length;
      msg.textContent=note+hhmm(result.totalMinutes)+' worked · '+changes+' changed';
      apply.disabled=!changes;
      return rows;
    }catch(e){error(e);}
  }
  function show(rows,note){
    rows.forEach((r,i)=>{if(inputs[i])for(const k of keys)inputs[i][k].value=k==='meal'?r[k]:punch(r[k]);});
    refresh(note);
  }
  function setSelected(i,on){
    list.children[i].querySelector('input').checked=on;
    if(on)selected.add(i);else selected.delete(i);
  }
  function hide(){
    originalRows.forEach((r,i)=>{
      const off=$('grid-hide').checked&&weekend(r.date)&&empty(r)&&keys.every(k=>!inputs[i][k].value);
      list.children[i].hidden=off;
      if(off)setSelected(i,false);
    });
  }
  originalRows.forEach((r,i)=>{
    const item=document.createElement('div'),label=document.createElement('label');
    const name=dateLabel(r.date,day.format(new Date(r.date+'T00:00:00Z')))+' · '+(i+1);
    const box=document.createElement('input');box.type='checkbox';box.disabled=r.kind!=='work';
    box.onchange=()=>setSelected(i,box.checked);label.append(box,name);item.append(label);
    if(r.kind==='work'){
      source.add(new Option(name,String(i)));inputs[i]={};
      for(const k of keys){
        const input=document.createElement('input');
        input.value=k==='meal'?r[k]:punch(r[k]);input.autocomplete='off';input.dataset.col=k;
        input.placeholder={in:'In',out:'Out',meal:'Break min'}[k];
        input.setAttribute('aria-label',input.placeholder+' '+name);
        if(k==='meal')input.inputMode='numeric';
        input.oninput=()=>refresh();
        input.onblur=()=>{try{input.value=k==='meal'?mealMinutes(input.value):punch(fastTime(input.value));}catch{}};
        input.onkeydown=e=>{
          if(e.key==='Enter'){
            e.preventDefault();
            const all=[...list.querySelectorAll('[data-col]')].filter(el=>!el.parentElement.hidden);
            (all[all.indexOf(input)+1]||apply).focus();
          }
        };
        input.onpaste=e=>{
          const text=e.clipboardData.getData('text/plain');
          if(!/[\t\n]/.test(text))return;
          e.preventDefault();
          try{
            if(k!=='in')throw Error('Start the paste in an In field.');
            if($('grid-hide').checked)throw Error('Show weekends before pasting a range.');
            show(pasteRows(text,read(),i),'Pasted · ');
          }catch(err){msg.textContent=err.message;}
        };
        item.append(input);inputs[i][k]=input;
      }
    }else{
      const leave=document.createElement('span');leave.textContent='Edit paid leave on the card';item.append(leave);
    }
    item.append(document.createElement('output'));list.append(item);
  });
  $('grid-hide').onchange=hide;
  $('grid-weekdays').onclick=()=>originalRows.forEach((r,i)=>setSelected(i,r.kind==='work'&&!weekend(r.date)));
  $('grid-none').onclick=()=>originalRows.forEach((r,i)=>setSelected(i,false));
  $('grid-fill').onclick=()=>{
    try{
      const rows=read(),from=rows[+source.value];
      if(!from||!plain(from)||!from.in||!from.out)throw Error('Choose a simple shift with both times and no advanced options.');
      let n=0;
      for(const i of selected)if(i!==+source.value&&empty(rows[i])){
        for(const k of keys)rows[i][k]=from[k];n++;
      }
      if(!n)throw Error('Select empty worked shifts. Existing entries are kept.');
      show(rows,n+' filled · ');
    }catch(e){msg.textContent=e.message;}
  };
  $('grid-rule').onclick=()=>{
    try{
      const {rows,changed}=applyMeal({...card,rows:read()},selected,$('grid-limit').valueAsNumber,$('grid-break').valueAsNumber);
      show(rows,changed+' deductions · ');
    }catch(e){msg.textContent=e.message;}
  };
  const protect=e=>{if(changed()){e.preventDefault();e.returnValue='';}};
  window.addEventListener('beforeunload',protect);
  const close=()=>{window.removeEventListener('beforeunload',protect);d.close();d.remove();$('compact-grid').focus();};
  const changed=()=>originalRows.some((r,i)=>inputs[i]&&keys.some(k=>inputs[i][k]!==undefined&&inputs[i][k].value!==(k==='meal'?r[k]:punch(r[k]))));
  function cancel(){
    if(!changed()||confirm('Discard unapplied edits in this table?'))close();
  }
  d.oncancel=e=>{e.preventDefault();cancel();};$('grid-close').onclick=cancel;
  apply.onclick=()=>{
    const rows=refresh();if(!rows||apply.disabled)return;
    if(json(card.rows)!==original)return error(Error('Card changed. Reopen the table.'));
    close();replace(rows);
  };
  refresh();d.showModal();
}
