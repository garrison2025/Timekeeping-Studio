import {mountMorning} from './morning.mjs?v=shift9';
import {count as countAction,countReport} from './activity.mjs?v=4';
import {punch,dateLabel,hints,clockMode} from './display.mjs';
import {mountReview} from './insights.mjs';
import {mountGrid} from './grid-ui.mjs?v=formats1';
import {sampleShift} from './core/planning.mjs?v=transfer3';
import {mountPlanning} from './planning-ui.mjs?v=transfer3';
import {review as refreshReview,units,breaks} from './extras-ui.mjs?v=scope4';
import {TIME_PREFERENCE_KEY,createTimePreference,prepareTimeSettings} from './core/time-preferences.mjs';
import {RATE_PREFERENCE_KEY,createRatePreference,prepareRateFill} from './core/rate-preferences.mjs';
import {HEADER_PREFERENCE_KEY,createHeaderPreference,headerFill,HEADER_FIELDS} from './core/header-preferences.mjs';
import {createShiftPreference,SHIFT_PRESET_FIELDS,SHIFT_PREFERENCE_KEY} from './core/shift-preferences.mjs';
import {mountBiweeklyPreview,mountSavedWorkweek} from './biweekly-preview.mjs?v=card2';
import {reportLines,confirmedWorkOnly,longSplitDays,DAY,isUnplacedCrossWeekMealError,calculateStoredTimecard,addDays,dayNumber,isoDay,clockLabel,clockOut,hhmm,decimalHours,money,compareWallPunches,elapsedClockOccurrence,placedMealLabel,needsSameDayFoldToCopy,NonexistentWeekAnchorError} from './core/time.mjs';
import {STORAGE_KEY,MAX_CARD_START,portablePayload,copyPlan,reviewCopyTargets,checkPeriodCopy,editableBackupCopy} from './core/store.mjs?v=ledger2';
import {createBrowserArchive,indexedLedger,LEDGER_CHANGE,unmodifiedV2Recovery} from './core/browser-archive.mjs?v=ledger2';
import {csvFromRows,saveDownload} from './core/export.mjs';
import {filledTimesheetXlsx,xlsxMime} from './core/xlsx.mjs';
const id = s=>document.getElementById(s);
const read = s=>id(s).value;
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
const monday=()=>{const d=dayNumber(today());return isoDay(d-(new Date(d*86400000).getUTCDay()+6)%7);};
const makeId=()=>crypto.randomUUID();
const rowBlank=date=>({date,in:'',out:'',meal:'',mealStart:'',paidBreak:'',rate:'',project:'',kind:'work',overnight:false,leaveMinutes:'',startFold:'',endFold:'',mealFold:''});
const count={daily:1,weekly:7,biweekly:14};
const zoneDefault='America/New_York';
function reflectSavedZone(select,zone){
  const previous=select.querySelector('option[data-saved-zone]');
  if(previous&&previous.value!==zone)previous.remove();
  if(!Array.from(select.options).some(option=>option.value===zone)){
    // An older/imported card can use a valid zone outside the default choices.
    // Show that exact zone for this card without changing the chooser catalog.
    const option=select.ownerDocument.createElement('option');
    option.value=zone;
    option.textContent=zone+' (saved)';
    option.setAttribute('data-saved-zone','');
    select.append(option);
  }
  select.value=zone;
}
const anchorDate=s=>s==='daily'?today():monday();
function blankCard(mode,start=anchorDate(mode)){
  return {id:makeId(),rev:0,updated:'',mode,start,weekAt:'00:00',timeMode:'wall',zone:zoneDefault,hideRate:false,showProject:false,federalOvertime:false,interval:1,company:'',employee:'',department:'',signature:'',notes:'',rows:Array.from({length:count[mode]},(_,i)=>rowBlank(addDays(start,i)))};
}
const presetFields=SHIFT_PRESET_FIELDS;
const shiftDetailFields=['breakRanges',...presetFields,'paidBreak','rate','project','startFold','endFold','mealFold','leaveMinutes'];
const untouchedWorkShift=row=>row?.kind==='work'&&row.overnight!==true&&shiftDetailFields.every(key=>row[key]==null||row[key]==='');
const SHIFT_PRESETS=Object.freeze({
  day:{in:'07:00',out:'15:00',meal:'30',mealStart:''},
  office:{in:'09:00',out:'17:00',meal:'30',mealStart:''},
  night:{in:'22:00',out:'06:30',meal:'0',mealStart:''}
});
// Validate a proposed row using the real card policy and all existing shifts.
// Never modify the input card, even if the proposed row is refused.
export function prepareShiftPreset(card,index,values){
  if(!Number.isInteger(index)||!untouchedWorkShift(card.rows[index]))throw new RangeError('Select a completely untouched worked-shift row.');
  const proposed={...card.rows[index]};
  for(const key of presetFields)proposed[key]=String(values?.[key]??'');
  if(!proposed.in||!proposed.out||proposed.meal==='')throw new RangeError('Enter both clock times and the unpaid meal minutes (0 if none).');
  const rows=card.rows.map((row,i)=>i===index?proposed:row);
  const result=calculateStoredTimecard({...card,rows});
  const conflict=result.errors.find(error=>error.index===index);
  if(conflict)throw new RangeError(proposed.date+': '+conflict.message);
  if(!result.lines.some(line=>line.index===index))throw new RangeError('The proposed shift is not complete.');
  return proposed;
}
const busyFields=['company','employee','department','signature','notes'];
const typeNames={daily:'Daily',weekly:'Weekly',biweekly:'Biweekly'};
const totalsFor=(n)=>hhmm(n)+' · '+decimalHours(n)+' h';
const weekday = new Intl.DateTimeFormat('en-US',{weekday:'short',timeZone:'UTC'});
const browserIndexedDB=()=>{try{return window.indexedDB;}catch{return null;}};
const localTimeStore=()=>createBrowserArchive(
  {getItem:k=>window.localStorage.getItem(k),setItem:(k,v)=>window.localStorage.setItem(k,v)},
  navigator.locks,indexedLedger(browserIndexedDB()),
  ()=>window.localStorage.setItem(LEDGER_CHANGE,crypto.randomUUID())
);
const archiveEvent=event=>event.key===null||event.key===STORAGE_KEY||event.key===LEDGER_CHANGE;
function fictionalCard(mode,current,scenario){
  const preset=blankCard(mode,scenario==='retail'?'2026-12-07':scenario==='overnight'?'2026-12-14':anchorDate(mode));
  preset.id=current.id;preset.rev=current.rev;preset.updated=current.updated;
  preset.company='Fictional company';preset.employee='Sample employee';
  fillExample(preset,scenario);
  return preset;
}
function fillExample(preset,scenario){
  if(scenario==='overnight'){
    Object.assign(preset.rows[0],{in:'22:00',out:'06:30',meal:'0',rate:'20'});
  }else if(scenario==='retail'){
    for(let i=0;i<14;i++){if([5,6,12,13].includes(i))continue;Object.assign(preset.rows[i],{in:'08:00',out:i<7?'17:30':'15:30',meal:'30',rate:'20'});}
    preset.federalOvertime=true;
  }else{
    for(let i=0;i<Math.min(5,preset.rows.length);i++)Object.assign(preset.rows[i],{in:'09:00',out:'17:00',meal:'30',paidBreak:'10',rate:'20'});
  }
}
// Match only unchanged examples. A real 9–5 shift must never be classified by time alone.
export function exampleCard(card){
  if(card.timeMode!=='wall'||card.weekAt!=='00:00'||card.workweek||card.interval!==1||
    card.department||card.notes||card.signature||card.rows.some(r=>r.breakRanges))return false;
  const expected={rows:Array.from({length:count[card.mode]},(_,i)=>rowBlank(addDays(card.start,i)))};
  if(card.rows.length!==expected.rows.length)return false;
  const imported=card.rows.find(r=>r.sampleDate);
  if(imported){
    const target=expected.rows.find(row=>row.date===imported.sampleDate);
    if(card.company||card.employee||!target||imported.date!==imported.sampleDate)return false;
    Object.assign(target,sampleShift);
  }else{
    if(card.company!=='Fictional company'||card.employee!=='Sample employee')return false;
    const scenario=card.rows[0]?.in==='22:00'?'overnight':card.rows[0]?.in==='08:00'?'retail':'standard';
    if(scenario==='retail'&&(card.mode!=='biweekly'||card.start!=='2026-12-07'))return false;
    if(scenario==='overnight'&&card.start!=='2026-12-14')return false;
    fillExample(expected,scenario);
  }
  return card.federalOvertime===!!expected.federalOvertime&&expected.rows.every((row,i)=>
    Object.keys(row).every(k=>row[k]===card.rows[i][k]));
}
const opt=(label,value,checked)=>'<option value="'+esc(value)+'"'+(checked?' selected':'')+'>'+esc(label)+'</option>';
const input=(label,key,type,row,i,other='')=>'<label>'+esc(label)+' <input type="'+type+'" data-row="'+i+'" data-key="'+key+'" aria-label="'+esc(label+' for '+row.date+', shift '+(i+1))+'" aria-describedby="problem-'+i+'" value="'+esc(row[key])+'" '+other+'></label>';
function shortRow(row,i){
  const date=weekday.format(new Date(dayNumber(row.date)*86400000));
  const intro='<span><strong>'+date+' '+esc(row.date.slice(5))+'</strong><br><small>Shift '+(i+1)+'</small></span>';
  const controls=row.kind==='leave'
    ?input('Paid leave minutes','leaveMinutes','number',row,i,'min="1" max="1440"')
    :input('In','in','time',row,i)+input('Out','out','time',row,i)+input('Unpaid meal','meal','number',row,i,'min="0" max="1440" placeholder="min"'+(row.breakRanges?' readonly':''));
  return '<div class="shift quick" id="shift-'+i+'">'+intro+controls+'<div class="output-wrap"><small>'+ (row.kind==='leave'?'Paid leave':'Worked')+'</small><output id="worked-'+i+'">—</output></div><span id="problem-'+i+'" class="error-line shift-error"></span></div>';
}
function optionRow(row,i,state){
  const selector=(label,key,opts)=>'<label>'+label+' <select data-row="'+i+'" data-key="'+key+'" aria-label="'+label+' for '+esc(row.date)+', shift '+(i+1)+'" aria-describedby="problem-'+i+'">'+opts.map(([v,t])=>opt(t,v,row[key]===v)).join('')+'</select></label>';
  const clocks=[['','Select if repeated'],['earlier','First occurrence'],['later','Second occurrence']];
  return '<div class="shift extended"><span><strong>'+esc(row.date)+'</strong><br><small>Shift '+(i+1)+'</small></span>'+
  input('Shift date','date','date',row,i,'min="1900-01-01" max="2099-12-31"')+selector('Entry type','kind',[['work','Worked shift'],['leave','Paid non-worked time']])+
  (row.kind==='work'?'<label><span>Overnight 24h option</span><span><input type="checkbox" data-row="'+i+'" data-key="overnight" '+(row.overnight?'checked':'')+'> Same time, next day</span></label>'+(row.breakRanges?'<button type="button" class="secondary" data-clear-breaks="'+i+'">Clear breaks</button>':input('Meal starts at','mealStart','time',row,i))+input('Paid rest minutes','paidBreak','number',row,i,'min="0" max="1440"'):'')+
  (!state.hideRate?input('Hourly rate','rate','text',row,i,'maxlength="10" inputmode="decimal" placeholder="USD"'):'')+
  (state.showProject?input('Project / job / client','project','text',row,i,'maxlength="160"'):'')+
  (state.timeMode==='elapsed'&&row.kind==='work'?selector('Start hour','startFold',clocks)+selector('End hour','endFold',clocks)+selector('Meal hour','mealFold',clocks):'')+
  '<div class="row-actions">'+(row.kind==='work'?'<button type="button" class="secondary" data-breaks="'+i+'">Multiple breaks</button>':'')+'<button type="button" data-remove="'+i+'" class="secondary" aria-label="Remove shift '+(i+1)+'">Remove</button></div></div>';
}
function cycleCopy(store,say){
  const box=id('cycle-copy-dialog'), rate=id('cycle-copy-rate'), rateOption=id('cycle-copy-rate-option');
  const selector=document.createElement('label'), choices=document.createElement('select');
  selector.textContent='Choose the previous time card';
  choices.id='copy-source';
  selector.append(choices);
  const identity=document.createElement('p');
  identity.id='copy-identity';
  identity.setAttribute('aria-live','polite');
  id('cycle-copy-range').before(selector,identity);
  const submit=box.querySelector('button[value=confirm]');
  const defaultSubmit=submit.textContent;
  function resetPreview(){
    submit.textContent=defaultSubmit;
    pending=null;submit.disabled=true;rate.checked=false;rateOption.hidden=true;
    identity.textContent='';identity.classList.remove('error-line');
    for(const key of ['cycle-copy-range','cycle-copy-omissions','cycle-copy-dates','cycle-copy-rate-label'])id(key).replaceChildren();
  }
  let pending=null;
  box.addEventListener('close',()=>{if(!box.open){resetPreview();choices.replaceChildren();choices.onchange=null;}});
  box.querySelector('form').addEventListener('submit',async event=>{
    event.preventDefault();
    const accepted=event.submitter?.value==='confirm',chooseRate=rate.checked, request=pending;
    pending=null;box.close(accepted?'confirm':'cancel');
    if(!accepted||!request)return;
    try{
      if(!request.mayCopy())throw new Error('This editor changed. Your current entries were not replaced.');
      const copy=await store.copyNext(request.source.id,request.source.rev,request.targetId,chooseRate,request.source,request.targets);
      request.opened(copy);
    }catch(error){say(error.message);}
  });
  const label=c=>(c.employee||'Unnamed employee')+' · '+(c.company||'No company')+' · saved '+c.updated.slice(0,16).replace('T',' ')+' UTC';
  function preview(source,opened,mayCopy){
    const targetId=makeId(),plan=copyPlan(source,targetId);
    if(!plan.shifts.length)throw new Error('No complete worked shifts are available to copy.');
    const targets=reviewCopyTargets(store.read(),plan.candidate);
    if(targets.length)submit.textContent='Create a separate card';
    let totals,blocked;
    try{totals=checkPeriodCopy({...plan.candidate,hideRate:true});}
    catch(error){blocked=error.message;}
    const issue=totals?.errors[0];
    const summary=blocked||(totals.valid?'Worked hours in new period '+hhmm(totals.totalMinutes):
      'Hours unavailable. Review '+(plan.candidate.rows[issue?.index]?.date||'the new card')+' after copying. '+(issue?.message||''));
    identity.textContent=label(source)+' · '+summary;
    if(targets.length&&!blocked)identity.textContent+=' · '+targets.length+' other card(s) already saved for these dates. Check the employee name. Existing cards will stay unchanged.';
    identity.classList.toggle('error-line',Boolean(blocked));
    id('cycle-copy-range').textContent=source.start+' → '+plan.candidate.start+' through '+plan.end+' · '+plan.shifts.length+' worked shift(s).';
    id('cycle-copy-omissions').textContent=plan.leaveSkipped+' paid leave row(s) and '+plan.incompleteSkipped+' incomplete shift(s) skipped. Notes, department, project tags, signatures or previous daylight-saving choices are not copied. '+(plan.candidate.workweek?'The fixed workweek anchor is retained; the new pay date is blank. ':'')+(plan.rateAllowed?'No hourly rates are copied unless you opt in below.':'Prior rates are mixed, unavailable or hidden, so no rate will be copied.');
    const lines=new Map(totals?.lines.map(line=>[plan.candidate.rows[line.index],line]));
    const grouped=new Map();
    for(const {sourceDate,targetDate,row} of plan.shifts){
      const key=dateLabel(sourceDate)+' → '+dateLabel(targetDate);
      if(!grouped.has(key)){
        const item=document.createElement('li'),heading=document.createElement('strong');
        heading.textContent=key;item.append(heading);grouped.set(key,item);
      }
      const line=lines.get(row),detail=document.createElement('div');
      const nextDay=line?.isOvernight??(row.out<row.in||row.overnight);
      const parts=[punch(row.in)+'–'+punch(row.out)+(nextDay?' (next day)':'')];
      if(row.breakRanges)parts.push(row.breakRanges.replace(/\d\d:\d\d/g,t=>punch(t)));else if(Number(row.meal)>0)parts.push(row.meal+' min unpaid meal'+(row.mealStart?' at '+punch(row.mealStart):''));
      if(Number(row.paidBreak)>0)parts.push(row.paidBreak+' min paid rest');
      if(totals?.valid&&line)parts.push(hhmm(line.worked)+' worked');
      detail.textContent=parts.join(' · ');
      grouped.get(key).append(detail);
    }
    id('cycle-copy-dates').replaceChildren(...grouped.values());
    if(blocked)return;
    rate.checked=false;rateOption.hidden=!plan.rateAllowed;
    id('cycle-copy-rate-label').textContent=plan.rateAllowed?'Use '+money(plan.uniformRate)+' per hour for the copied shifts, only if it still applies.':'';
    submit.disabled=false;pending={source,opened,mayCopy,targetId,targets};
  }
  return (input,opened,mayCopy=()=>true)=>{
    resetPreview();
    const cards=Array.isArray(input)?input:[input];
    selector.hidden=cards.length===1;
    choices.replaceChildren();
    if(cards.length===1)preview(cards[0],opened,mayCopy);
    else{
      choices.add(new Option('Select a card…',''));
      cards.forEach((c,i)=>choices.add(new Option((i+1)+'. '+label(c),String(i))));
      choices.onchange=()=>{
        resetPreview();
        if(!choices.value)return;
        try{preview(cards[Number(choices.value)],opened,mayCopy);}
        catch(error){identity.textContent=error.message;}
      };
    }
    box.showModal();
    if(!selector.hidden)choices.focus();
  };
}
function loadedState(store,mode) {
  const q=new URLSearchParams(location.search);
  if(!q.has('id'))return {card:blankCard(mode),notice:''};
  try {
    const found=store.read().find(x=>x.id===q.get('id'));
    if(!found||(mode==='biweekly')!==(found.mode==='biweekly'))return {card:blankCard(mode),notice:'This browser does not have that saved card; opened a new one.'};
    return {card:found,notice:'Opened a saved card from this browser.'};
  }catch(error){return {card:blankCard(mode),notice:'Could not read the saved card. '+error.message};}
}
function sourceRows(c,result){
  return reportLines(result).map(m=>({r:c.rows[m.index],m}));
}
const weekHasPartialCoverage=(result,index)=>result.partialWorkweeks?.some(w=>w.index===index)??false;
function coverageWarning(result){
  const list=result.partialWorkweeks;
  if(!list?.length)return '';
  const dates=list.map(w=>w.startDate+' '+w.startClock).join(', ');
  const context=list.some(w=>w.unverified)?'Full coverage could not be verified for workweeks beginning ':
    'This card does not cover the full workweeks beginning ';
  return 'Partial workweek coverage. '+context+dates+'. Only recorded shifts are included. Other hours are unknown; review the full workweek records before relying on the overtime estimate.';
}
export function biweeklyWorkweekHeading(start,index,week){
  // A numbered actual group can begin outside its display week after DST.
  // If no group was recorded, label the calendar slot, not a fictitious boundary.
  return week?'Workweek '+(index+1)+' · '+week.startDate+' '+week.startClock:
    'Week '+(index+1)+' calendar · '+addDays(start,index*7);
}
export function renderWorkweekPayBreakdown(card,result){
  if(!['weekly','biweekly'].includes(card.mode)||card.hideRate||!result?.valid||!Number.isSafeInteger(result.grossCents)||!result.weeks?.length)return '';
  if(result.weeks.some(w=>![w.straightCents,w.premiumCents,w.leaveCents,w.gross].every(Number.isSafeInteger)))return '';
  return '<details id="biweekly-pay-breakdown"><summary>How this gross estimate was calculated</summary><ul>'+
    result.weeks.map(w=>{
      const partial=weekHasPartialCoverage(result,w.index)?' · partial, recorded shifts only':'';
      const mismatch=w.straightCents+w.premiumCents+w.leaveCents!==w.gross;
      return '<li><strong>'+esc('Workweek starting '+w.startDate+' '+w.startClock+partial)+'</strong><dl>'+
        '<dt>Base wages</dt><dd>'+esc(money(w.straightCents))+'</dd>'+
        '<dt>Overtime premium</dt><dd>'+esc(card.federalOvertime?money(w.premiumCents):'Not estimated')+'</dd>'+
        '<dt>Other paid time</dt><dd>'+esc(money(w.leaveCents))+'</dd>'+
        '<dt>Week gross estimate</dt><dd>'+esc(money(w.gross))+'</dd></dl>'+
        (card.federalOvertime&&w.overtime>0&&Number.isSafeInteger(w.regular)?
          '<p><b>Weighted regular rate: '+esc(money(w.regular))+'/h</b> · Base wages divided by '+esc(hhmm(w.worked))+
          ' worked (hours:minutes). The premium adds half the unrounded rate for '+esc(hhmm(w.overtime))+
          ' of overtime. Paid leave is excluded from both hour counts.</p>':'')+
        (mismatch?'<p>Gross is rounded once from the unrounded amounts, so the displayed amounts may not add to the gross.</p>':'')+'</li>';
    }).join('')+'</ul></details>';
}
export function wordReport(c,result){
  const from=c.start,to=addDays(c.start,count[c.mode]-1),coverage=coverageWarning(result);
  const entries=sourceRows(c,result);
  const clockNotes=entries.map(({r,m})=>repeatedClockNote(c,r,m)).filter(Boolean);
  return typeNames[c.mode]+' timesheet '+from+(from===to?'':' to '+to)+'\n'+
  [c.company,c.employee,c.department].filter(Boolean).join(' · ')+'\n'+
  (result.workweekReport?'Fixed workweek anchor: '+result.workweekReport.anchor+'\n'+
    (result.workweekReport.payday?'Pay date: '+result.workweekReport.payday+'\n':''):'')+
  'Time measurement: '+(c.timeMode==='elapsed'?'Elapsed in '+c.zone:'Wall clock')+'\n'+
  entries.map(({r,m})=>{
    const meal=placedMealLabel(m,c.timeMode,c.zone);
    const detail=m.leave?'Paid leave '+hhmm(m.leaveMinutes):
      r.in+'–'+r.out+(m.isOvernight?' (+1 day)':'')+', meal '+m.meal+' min, worked '+hhmm(m.worked)+
      (m.paidBreak?', paid rest included '+m.paidBreak+' min':'');
    return r.date+' '+detail+(c.showProject&&r.project?' · '+r.project:'')+(meal?'\n  '+meal:'');
  }).join('\n')+
  (clockNotes.length?'\nRepeated clock entries:\n'+clockNotes.join('\n'):'')+
  '\nWorked: '+totalsFor(result.totalMinutes)+'\nPaid leave: '+totalsFor(result.leaveMinutes)+'\n'+
  result.weeks.map(w=>w.startDate+' '+w.startClock+': '+totalsFor(w.worked)+(c.federalOvertime?' · Overtime '+hhmm(w.overtime):'')+
    (weekHasPartialCoverage(result,w.index)?' · partial estimate':'')).join('\n')+
  (c.hideRate||result.grossCents==null?'':'\nEstimated gross: '+money(result.grossCents))+
  (coverage?'\n'+coverage:'')+
  (!c.hideRate&&c.notes?'\nNotes: '+c.notes:'');
}
function repeatedClockNote(card,row,line){
  if(card.timeMode!=='elapsed'||line.leave)return '';
  const labels=[];
  for(const [label,value,fold,epoch] of [
    ['In',row.in,row.startFold,line.start],['Out',row.out,row.endFold,line.end],['Meal start',row.mealStart,row.mealFold,line.mealStart],
  ]){
    if(fold!=='earlier'&&fold!=='later')continue;
    const occurrence=elapsedClockOccurrence(epoch,card.zone);
    if(occurrence)labels.push(label+' '+value+(occurrence.date!==row.date?' on '+occurrence.date:'')+': '+occurrence.label);
  }
  return labels.length?row.date+' · '+labels.join('; '):'';
}
export function createCsv(c,result){
  const clockNotes=[],mealNotes=[];
  const optional= c.showProject?['Project / job / client']:[];
  const pay=c.hideRate?[]:['Hourly rate USD'];
  const rows=[['Timesheet',typeNames[c.mode]],['Company',c.company],['Employee',c.employee],['Department',c.department],['Period',c.start+' to '+addDays(c.start,count[c.mode]-1)],['Time measurement',c.timeMode==='elapsed'?'Elapsed in '+c.zone:'Wall clock'],...(result.workweekReport?[]:[['Week starts',c.weekAt]]),
    ['Date','Entry type','In','Out','Next day','Unpaid meal minutes','Paid rest minutes','Worked HH:MM','Worked decimal hours','Paid leave minutes',...optional,...pay]];
  for(const [index,{r,m}] of sourceRows(c,result).entries()){
    rows.push([r.date,m.leave?'Paid leave':'Worked',m.leave?'':r.in,m.leave?'':r.out,m.isOvernight?'Yes':'',m.leave?'':m.meal,m.leave?'':m.paidBreak,m.leave?'':hhmm(m.worked),m.leave?'':decimalHours(m.worked),m.leave?m.leaveMinutes:'',...(c.showProject?[r.project]:[]),...(c.hideRate?[]:[r.rate])]);
    const note=repeatedClockNote(c,r,m);
    if(note)clockNotes.push(['Repeated clock entry '+(index+1),note]);
    const meal=placedMealLabel(m,c.timeMode,c.zone);
    if(meal)mealNotes.push(['Meal placement entry '+(index+1),meal]);
  }
  rows.push(['Worked total minutes',result.totalMinutes],['Worked total HH:MM',hhmm(result.totalMinutes)],['Paid leave total minutes',result.leaveMinutes]);
  for(const w of result.weeks)rows.push(['Week beginning',w.startDate+' '+w.startClock,'Worked minutes',w.worked,...(c.federalOvertime?['Federal estimate overtime minutes',w.overtime]:[]),...(c.hideRate||w.gross==null?[]:['Estimated gross USD',money(w.gross)])]);
  if(!c.hideRate&&result.grossCents!=null)rows.push(['Estimated gross USD',money(result.grossCents)]);
  rows.push(['Notes',c.hideRate?'':c.notes],['Supervisor signature',c.signature]);
  // An optional final metadata pair, never a new field in the shift or week rows.
  const coverage=coverageWarning(result);
  if(coverage)rows.push(['Workweek estimate coverage',coverage]);
  // Preserve the existing shift table and raw HH:MM cells for CSV imports.
  rows.push(...clockNotes,...mealNotes);
  if(result.workweekReport){rows.push(['Fixed workweek anchor',result.workweekReport.anchor]);if(result.workweekReport.payday)rows.push(['Pay date',result.workweekReport.payday]);}
  return csvFromRows(rows);
}
export function createPrint(c,result){
  if(!result?.valid||!result.lines.length)return '<h1>Timesheet not available</h1><p>Complete a valid shift before printing or saving this report.</p>';
  const e=esc,coverage=coverageWarning(result);
  const headers=['Date','In','Out','Unpaid meal','Paid rest','Worked','Paid leave',...(c.showProject?['Project / job / client']:[]),...(c.hideRate?[]:['Hourly rate'])];
  const entries=sourceRows(c,result);
  const repeated=entries.map(({r,m},index)=>{
    const note=repeatedClockNote(c,r,m);
    return note?'<li><b>Entry '+(index+1)+':</b> '+e(note)+'</li>':'';
  }).join('');
  const placed=entries.map(({m},index)=>{
    const note=placedMealLabel(m,c.timeMode,c.zone);
    return note?'<li><b>Entry '+(index+1)+':</b> '+e(note)+'</li>':'';
  }).join('');
  const rows=entries.map(({r,m})=>[r.date,m.leave?'—':r.in,m.leave?'—':r.out+(m.isOvernight?' (+1 day)':''),m.leave?'—':m.meal+' min',m.leave?'—':m.paidBreak+' min',m.leave?'—':totalsFor(m.worked),m.leave?totalsFor(m.leaveMinutes):'—',...(c.showProject?[r.project]:[]),...(c.hideRate?[]:[m.rate==null?'—':money(m.rate)])]);
  return '<h1>'+typeNames[c.mode]+' timesheet</h1><div class="print-meta"><p><b>Company:</b> '+e(c.company||'________________')+'　<b>Employee:</b> '+e(c.employee||'________________')+'</p><p><b>Department:</b> '+e(c.department||'________________')+'</p><p><b>Pay period:</b> '+e(c.start+' to '+addDays(c.start,count[c.mode]-1))+'　<b>Clock basis:</b> '+e(c.timeMode==='elapsed'?'Elapsed · '+c.zone:'Wall clock')+'</p>'+
    (result.workweekReport?'<p><b>Fixed workweek anchor:</b> '+e(result.workweekReport.anchor)+(result.workweekReport.payday?'　<b>Pay date:</b> '+e(result.workweekReport.payday):'')+'</p>':'')+
    '</div><table><thead><tr>'+headers.map(x=>'<th scope="col">'+e(x)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(x=>'<td>'+e(x)+'</td>').join('')+'</tr>').join('')+'</tbody></table>'+
    '<section class="print-totals"><h2>Period totals</h2><ul>'+result.weeks.map(w=>'<li>'+e(w.startDate+' '+w.startClock+' — '+totalsFor(w.worked)+(c.federalOvertime?', overtime estimate '+hhmm(w.overtime):'')+(c.hideRate||w.gross==null?'':', estimated gross '+money(w.gross))+(weekHasPartialCoverage(result,w.index)?', partial estimate':''))+'</li>').join('')+'</ul>'+
    (coverage?'<p>'+e(coverage)+'</p>':'')+
    '<p><b>Total worked:</b> '+e(totalsFor(result.totalMinutes))+'　<b>Paid leave:</b> '+e(totalsFor(result.leaveMinutes))+'</p>'+
    (c.hideRate||result.grossCents==null?'':'<p><b>Estimated gross, before deductions:</b> '+e(money(result.grossCents))+'</p>')+
    '</section>'+(repeated?'<section class="print-clock-notes"><h2>Repeated clock times</h2><ul>'+repeated+'</ul></section>':'')+
    (placed?'<section class="print-clock-notes"><h2>Placed unpaid meals</h2><ul>'+placed+'</ul></section>':'')+
    (!c.hideRate&&c.notes?'<h2>Notes</h2><p class="note-lines">'+e(c.notes)+'</p>':'')+
    '<div class="sign"><p>Supervisor signature: '+e(c.signature||'____________________________')+'</p><p>Date: ___________________</p></div>';
}
// Review the In-to-Out span (before meals) in the selected time basis.
export function syncPayPeriodDateCaption(label,hint,card){
  if(!label||!hint)return;
  const independent=Boolean(card.workweek);
  label.textContent=independent?'Pay period start date':'First workweek date';
  hint.textContent=independent
    ?'Changing this date moves entered shifts, but does not change the saved fixed workweek anchor or pay date. Moving shifts across that boundary can change overtime.'
    :'Changing this date moves all entered shifts to new dates and sets the workweek used to estimate overtime.';
}
export function syncPeriodAnchorField(field,hint,card){
  const independent=Boolean(card.workweek);
  field.disabled=independent;
  hint.hidden=!independent;
  if(independent)field.value=card.weekAt;
}
export function applyPeriodAnchorEdit(card,field){
  if(card.workweek||!field.value){field.value=card.weekAt;return false;}
  if(card.weekAt===field.value)return false;
  card.weekAt=field.value;
  return true;
}
export function longShiftReviewMinutes(entry,valid){
  if(!valid||!entry||entry.leave)return null;
  const span=entry.end-entry.start;
  return span>16*60?span:null;
}
const monthDay=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',timeZone:'UTC'});

// Reveal a closed weekday before focusing a field, which is otherwise inert.
function focusShiftInput(input){
  input.closest('.fold-inputs[inert]')?.parentElement.querySelector('.fold-day')?.click();
  input.focus();
}

// Enhance only complete, consecutive sets of seven. Split, moved or extra
// shifts always keep their original row number and native input elements.
function foldWeek(area,card,openDays){
  for(let start=0;start<count[card.mode];start+=7){
    const week=card.rows.slice(start,start+7);
    if(week.length!==7||week.some((r,j)=>dayNumber(r.date)!==dayNumber(card.start)+start+j))continue;
    const deck=document.createElement('div');
    deck.className='fold-week';
    deck.setAttribute('role','group');
    deck.setAttribute('aria-label','Seven days from '+week[0].date);
    const slot=start/7;
    const first=id('shift-'+start);
    first.before(deck);
    if(card.mode==='biweekly'){
      const title=document.createElement('h3');
      title.className='fold-heading';
      title.textContent='Week '+(slot+1);
      const dates=document.createElement('span');
      dates.dataset.first=week[0].date;
      dates.dataset.last=week[6].date;
      dates.textContent=dateLabel(week[0].date)+' – '+dateLabel(week[6].date);
      const reviewDay=document.createElement('button');
      reviewDay.type='button';
      reviewDay.className='review-day';
      reviewDay.hidden=true;
      reviewDay.onclick=()=>{
        const target=deck.querySelector('.invalid .fold-day');
        if(target){target.click();target.focus();}
      };
      title.append(dates,reviewDay);
      deck.before(title);
    }
    // On narrow screens a different card collapsing can move the newly
    // opened editor well outside the viewport. Reveal it after the fold
    // finishes, but never fight a subsequent user gesture or input focus.
    function revealSelected(row){
      if(!matchMedia('(max-width: 1000px)').matches)return;
      const controller=new AbortController();
      const cancel=()=>{clearTimeout(timer);controller.abort();};
      const timer=setTimeout(()=>{
        controller.abort();
        if(!row.isConnected||!row.classList.contains('chosen')||
           !matchMedia('(max-width: 1000px)').matches||
           document.activeElement?.matches('input,select,textarea'))return;
        const viewport=window.visualViewport;
        const height=viewport?.height??innerHeight;
        const area=deck;
        const target=area.getBoundingClientRect().height+24<=height?area:row.querySelector('.fold-day');
        target.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
      },matchMedia('(prefers-reduced-motion: reduce)').matches?0:480);
      for(const type of ['pointerdown','touchmove','wheel','keydown','focusin'])
        document.addEventListener(type,cancel,{once:true,passive:true,signal:controller.signal});
    }
    const select=j=>{
      const activePanel=document.activeElement?.closest('.fold-inputs');
      if(activePanel?.parentElement.parentElement===deck&&activePanel.parentElement!==deck.children[j])
        deck.children[j].querySelector('.fold-day').focus({preventScroll:true});
      openDays[slot]=j;
      Array.from(deck.children).forEach((item,k)=>{
        const on=k===j;
        item.classList.toggle('chosen',on);
        item.querySelector('.fold-day').setAttribute('aria-expanded',String(on));
        item.querySelector('.fold-inputs').toggleAttribute('inert',!on);
        item.querySelectorAll('input').forEach(input=>input.tabIndex=on?0:-1);
      });
    };
    week.forEach((r,j)=>{
      const row=id('shift-'+(start+j)),date=new Date(dayNumber(r.date)*86400000);
      const button=document.createElement('button'),fields=document.createElement('div');
      button.type='button';button.className='fold-day';
      fields.className='fold-inputs';fields.id='entry-'+(start+j);
      button.setAttribute('aria-controls',fields.id);
      button.innerHTML='<span>'+weekday.format(date)+'<small>'+date.getUTCDate()+'</small></span><em aria-hidden="true"></em><b></b>';
      row.firstElementChild.replaceWith(button);
      fields.append(...row.querySelectorAll('label'),row.querySelector('.output-wrap'),row.querySelector('.shift-error'));
      {
        const dateLabel=document.createElement('strong');
        dateLabel.className='editing-day';
        dateLabel.textContent=new Intl.DateTimeFormat('en-US',{weekday:'long',month:'short',day:'numeric',timeZone:'UTC'}).format(date);
        fields.prepend(dateLabel);
      }
      row.append(fields);deck.append(row);
      row.style.setProperty('--angle',(3-j)*1.25+'deg');
      row.style.setProperty('--rise',Math.abs(j-3)*4+'px');
      button.onclick=e=>{select(j);if(e.isTrusted)revealSelected(row);};
      row.addEventListener('focusin',e=>{
        if(e.target.matches('input')&&!row.classList.contains('chosen'))select(j);
      });
      button.onkeydown=e=>{
        const delta={ArrowRight:1,ArrowDown:1,ArrowLeft:-1,ArrowUp:-1}[e.key];
        if(!delta)return;
        e.preventDefault();
        const next=(j+delta+7)%7;
        select(next);deck.children[next].querySelector('button').focus({preventScroll:true});
        revealSelected(deck.children[next]);
      };
    });
    const current=week.findIndex(r=>r.date===today());
    select(openDays[slot]??(current<0?0:current));
  }
}

// Group by the entered shift date, keeping overnight punches together and
// paid leave separate. Never present a partial date as a complete total.
function renderSplitDays(area,card,result){
  const groups=new Map(),invalid=new Set(result.errors.map(x=>x.index));
  const lines=new Map(result.lines.map(line=>[line.index,line]));
  card.rows.forEach((r,index)=>{
    if(!groups.has(r.date))groups.set(r.date,[]);
    groups.get(r.date).push(index);
  });
  let panel=id('split-days');
  if(!panel){
    panel=document.createElement('div');panel.id='split-days';area.after(panel);
  }
  const opened=new Set([...panel.querySelectorAll('details[open]')].map(d=>d.dataset.date));
  panel.replaceChildren();
  for(const date of [...groups.keys()].sort()){
    const indices=groups.get(date);
    if(indices.length<2)continue;
    const entries=indices.filter(i=>lines.has(i)||invalid.has(i));
    if(!entries.length||(entries.length===1&&entries[0]===indices[0]))continue;
    const check=entries.some(i=>invalid.has(i));
    const worked=entries.reduce((n,i)=>n+(lines.get(i)?.worked||0),0);
    const leave=entries.reduce((n,i)=>n+(lines.get(i)?.leaveMinutes||0),0);
    const summary=check?'Check shifts':hhmm(worked)+' worked'+(leave?' · '+hhmm(leave)+' PTO':'');
    const day=id('shift-'+indices[0]).querySelector('.fold-day');
    if(day){
      day.querySelector('b').textContent=check?'Check':worked?hhmm(worked):'PTO '+hhmm(leave);
      const info=day.querySelector('em');
      info.textContent=entries.length+' '+(entries.length===1?'entry':'entries')+(leave&&worked?' incl. PTO':'');
      info.title=summary;
      day.parentElement.classList.toggle('recorded',!check);
    }
    const details=document.createElement('details'),title=document.createElement('summary');
    details.className='sub';details.dataset.date=date;details.open=opened.has(date);
    title.textContent=dateLabel(date)+' · '+summary;
    details.append(title);
    for(const i of entries.sort((a,b)=>(lines.get(a)?.start??Infinity)-(lines.get(b)?.start??Infinity))){
      const r=card.rows[i],line=lines.get(i),button=document.createElement('button');
      button.type='button';button.className='secondary';
      button.textContent='Shift '+(i+1)+' · '+(invalid.has(i)?'Review entry':line.leave?'PTO '+hhmm(line.leaveMinutes):
        punch(r.in)+'–'+punch(r.out)+(line.isOvernight?' +1':'')+' · '+hhmm(line.worked));
      button.onclick=()=>focusShiftInput(id('shift-'+i).querySelector('input'));
      details.append(button);
    }
    panel.append(details);
  }
}

function mondayInBlock(start,part){
  const date=addDays(start,part*7);
  return addDays(date,(8-new Date(date+'T00:00:00Z').getUTCDay())%7);
}

// Plan every selected Monday together. Keep row numbers stable, reuse spare
// blank rows and append only when a split schedule needs additional punches.
export function planMondayFill(card,scope){
  const {rows}=card;
  const candidate=rows.slice(),changed=new Set(),sources=new Set(),dates=[];
  const blocks=card.mode==='biweekly'?(scope==='both'?[0,1]:[Number(scope)]):[0];
  for(const part of blocks){
    const monday=mondayInBlock(card.start,part);
    const shifts=rows.filter((r,i)=>{
      if(r.date!==monday||r.kind!=='work'||(!r.in&&!r.out))return false;
      sources.add(i);
      return true;
    });
    if(!shifts.length)continue;
    for(let offset=1;offset<=4;offset++){
      const date=addDays(monday,offset);
      const slots=[];
      rows.forEach((r,i)=>{if(r.date===date)slots.push(i);});
      if(!slots.length||!slots.every(i=>untouchedWorkShift(rows[i])))continue;
      dates.push(date);
      shifts.forEach((shift,n)=>{
        if(!shift.in||!shift.out)throw Error(monday+': finish both punches for each Monday shift.');
        if(needsSameDayFoldToCopy(shift,card.timeMode,card.zone))
          throw Error('The Monday shift relies on a repeated clock hour. Enter each intended shift on its own date.');
        const i=slots[n]??candidate.length;
        if(i>=100)throw Error('The complete schedule would exceed 100 shifts. Fill fewer days manually.');
        candidate[i]={...shift,date};
        changed.add(i);
      });
    }
  }
  if(!sources.size)return {message:'Enter a Monday shift before filling Tuesday through Friday.'};
  if(!changed.size)return {message:'No untouched Tuesday–Friday rows are available. No existing entries were changed.'};
  const result=calculateStoredTimecard({...card,rows:candidate});
  const conflict=result.errors.find(e=>changed.has(e.index)||sources.has(e.index));
  if(conflict)throw Error(candidate[conflict.index].date+': '+conflict.message);
  return {rows:candidate,message:'Monday filled '+changed.size+' untouched weekday '+(changed.size===1?'row':'rows')+
    ' across '+dates.length+(dates.length===1?' date':' dates')+' ('+dates.join(', ')+'). Dates with existing details were not changed.'};
}

function compactCardControls(){
  const mobile=matchMedia('(max-width: 650px)');
  const mast=document.querySelector('.mast nav'),intake=document.querySelector('.intake');
  const shortcuts=id('tool-shortcuts');
  function toggle(label,panels,always=false){
    const button=document.createElement('button');
    button.type='button';button.className='compact-toggle secondary';
    button.textContent=label;
    button.setAttribute('aria-controls',panels.map((panel,i)=>panel.id||=label.toLowerCase().replaceAll(' ','-')+'-'+i).join(' '));
    panels[0].before(button);
    function show(open){
      button.hidden=!always&&!mobile.matches;
      button.setAttribute('aria-expanded',String(open));
      for(const panel of panels)panel.classList.toggle('compact-closed',(always||mobile.matches)&&!open);
    }
    button.onclick=()=>show(button.getAttribute('aria-expanded')!=='true');
    for(const panel of panels)panel.addEventListener('keydown',e=>{
      if(e.key==='Escape'&&(always||mobile.matches)){show(false);button.focus();}
    });
    if(!always)mobile.addEventListener('change',()=>show(panels.some(panel=>panel.contains(document.activeElement))));
    show(false);
  }
  const sharedNav=!!id('morning')?.shadowRoot;
  if(!sharedNav)toggle('Menu',[mast]);
  if(shortcuts)toggle('Quick tools',[shortcuts],true);
  toggle('Shift tools & presets',[intake,id('shift-presets')],true);
  const hero=document.querySelector('.hero'),bench=document.querySelector('.workbench');
  const explanation=hero.querySelector('p');
  if(shortcuts&&explanation){
    explanation.className='calculator-help';
    shortcuts.prepend(explanation);
  }
  const formats=id('formats'),quickTools=hero.querySelector('.compact-toggle');
  function placeUtilities(){
    const target=mobile.matches&&!sharedNav?mast:hero;
    if(formats)target.append(formats);
    if(shortcuts)target.append(quickTools,shortcuts);
  }
  placeUtilities();
  mobile.addEventListener('change',placeUtilities);
  bench.querySelector('.review-strip').after(bench.querySelector('.group-head'));
  document.body.classList.add('compact-ready');
}

export async function startWorkbench(bi){
  if(bi){
    id('apply-monday').insertAdjacentHTML('beforebegin','<label class="fill-week">Monday source <select id="fill-week"><option value="both">Both weeks</option><option value="0">Week 1</option><option value="1">Week 2</option></select></label>');
  }
  document.querySelector('.intake').insertAdjacentHTML('afterend','<p id="fill-note" class="hint"></p>');
  if(bi)id('fill-week').addEventListener('change',()=>{id('fill-note').textContent='';});
  compactCardControls();
  const openDays=[];
  const store=localTimeStore();
  try{await store.refresh();}catch{/* Keep calculation/export available; reads and saves fail closed. */}
  const loaded=loadedState(store,bi?'biweekly':'weekly');
  if(!new URLSearchParams(location.search).has('id')){
    try{
      const last=store.read().slice().sort((a,b)=>b.updated.localeCompare(a.updated))[0];
      if(last){
        const link=document.createElement('a');
        link.className='resume-card';
        link.href=(last.mode==='biweekly'?'/biweekly-time-card-calculator/':'/')+'?id='+encodeURIComponent(last.id);
        link.textContent='Continue last saved '+last.mode+' card · '+last.start;
        id('save-state').after(link);
      }
    }catch{/* Archive warnings are handled in My Timesheets. */}
  }
  let state=loaded.card, result=null, timer=null, dirty=false, busy=false;
  let writeDone=null, ruleSaving=false;
  let loadedSnapshot=state.rev?structuredClone(state):null;
  if(loadedSnapshot)countAction('opened');
  const status=s=>id('save-state').textContent=s;
  const address=(card=null)=>{const url=new URL(location.href);if(card){url.searchParams.set('id',card.id);url.searchParams.delete('template');}else url.searchParams.delete('id');history.replaceState(null,'',url.pathname+url.search+url.hash);};
  let shareGeneration=0;
  function exportMsg(message){
    shareGeneration++;
    id('export-msg').textContent=message;
  }
  const formArea=id('shifts'), rescue=id('rescue-card');
  const editor=formArea.closest('.workbench');
  const menu=id('deliver');
  const symbol=path=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+path+'"/></svg>';
  menu.querySelector('summary').insertAdjacentHTML('afterbegin',symbol('M12 3v12m-5-5 5 5 5-5M3 15v5h18v-5'));
  const icons={
    '#shift-import':'M4 16v5h16v-5M12 3v12m-5-5 5 5 5-5',
    '#advanced-shifts':'M3 5h18v15H3zM7 3v4M17 3v4M3 10h18M7 15h4',
    '.settings':'M12 6v6l4 2M12 2a10 10 0 1 0 .01 0',
    '.options':'M2 6h20v13H2zM12 9a3 3 0 1 0 .01 0M5 12h1M18 12h1',
    '.signature-settings':'M3 21h18M5 16l1-4 11-10 4 4-11 10-5 1zM14 5l4 4'
  };
  for(const [key,path] of Object.entries(icons)){
    editor.querySelector('.preferences>'+key+'>summary')?.insertAdjacentHTML('afterbegin',symbol(path));
  }

  const previewSource=()=>{
    // The model deliberately retains the last valid numeric or clock value while native
    // input is unfinished. Do not expose that stale value as a current preview.
    if(unfinishedInputs().length)throw new RangeError('Finish entering the highlighted '+unfinishedInputLabel()+' before previewing workweeks.');
    return state;
  };
  const weekPanel=bi?id('independent-week-preview'):null;
  const workweekPreview=mountBiweeklyPreview(weekPanel,previewSource);
  const savedWorkweek=mountSavedWorkweek(weekPanel,previewSource,commitWorkweek,confirm);
  // Keep menus inside the available viewport even when the toolbar is near an edge.
  for(const popup of [menu,id('examples')]){
    const trigger=popup.querySelector('summary');
    const position=()=>{
      if(!popup.open)return;
      const box=trigger.getBoundingClientRect();
      const above=box.top-18,below=innerHeight-box.bottom-18;
      const up=below<270&&above>below;
      popup.classList.toggle('open-above',up);
      popup.style.setProperty('--room',Math.max(88,up?above:below)+'px');
    };
    popup.addEventListener('toggle',position);
    window.addEventListener('resize',position);
    document.addEventListener('click',e=>{
      if(popup.open&&!popup.contains(e.target))popup.open=false;
    });
    popup.addEventListener('keydown',e=>{
      if(e.key==='Escape'){popup.open=false;trigger.focus();}
    });
    popup.addEventListener('click',e=>{
      if(e.target.closest('button')){
        popup.open=false;
        if(!document.querySelector('dialog[open]'))trigger.focus({preventScroll:true});
      }
    });
  }
  let weeklyDraft=null;
  const unfinishedInputs=()=>weeklyDraft?[weeklyDraft]:Array.from(editor.querySelectorAll('input:is([type=number],[type=time])[data-row]')).filter(field=>field.validity.badInput);
  const unfinishedInputLabel=()=>unfinishedInputs().some(field=>field.type==='time')?'number or time':'number';
  const finishInputMessage=()=> 'Finish entering the highlighted '+unfinishedInputLabel()+' before saving or exporting.';
  // Rebuilding the row DOM destroys native unfinished number or time text. Reject structural
  // changes before touching the model; the user can finish or clear the input first.
  function blockUnfinishedRepaint(){
    if(!unfinishedInputs().length)return false;
    exportMsg(finishInputMessage());status(finishInputMessage());return true;
  }
  let leaveGuard=false,saveFailed=false,conflict=false;
  function beforeUnsavedLeave(event){
    // Native wording and availability are controlled by the browser.
    event.preventDefault();
    event.returnValue=true;
  }
  function syncSaveProtection(){
    const protect=dirty||busy||ruleSaving||unfinishedInputs().length>0;
    if(protect!==leaveGuard){
      if(protect)window.addEventListener('beforeunload',beforeUnsavedLeave);
      else window.removeEventListener('beforeunload',beforeUnsavedLeave);
      leaveGuard=protect;
    }
    id('save').disabled=ruleSaving;
    rescue.hidden=!saveFailed;
    id('save-separate').hidden=!conflict;
    id('save-separate').disabled=busy;
    id('rescue-download').disabled=busy||unfinishedInputs().length>0;
  }
  let stepIndex=0,activeCard=null,activeRow=null;
  function setStep(index,selectPreset=false){
    stepIndex=index;activeCard=state;activeRow=state.rows[index];
    if(selectPreset){
      presetRow=activeRow;
      syncPresetTargets();
    }
    const date=new Date(dayNumber(state.rows[index].date)*86400000);
    id('add-shift').textContent='Add a shift · '+weekday.format(date)+' '+dateLabel(state.rows[index].date,monthDay.format(date));
    id('mobile-step').hidden=state.rows.length<2;
    id('step-back').disabled=index===0;
    id('step-next').disabled=index>=state.rows.length-1;
    const tools=id('break-tools');
    tools.hidden=activeRow.kind!=='work';
    id('break-day').textContent='Shift '+(index+1)+' · '+dateLabel(activeRow.date,monthDay.format(date));
    id('break-help').textContent='';
    id('lunch-action').disabled=!!activeRow.breakRanges;
    if(activeRow.breakRanges)id('break-help').textContent='Edit the saved intervals in Multiple breaks.';
    id('step-label').textContent='Shift '+(index+1)+' of '+state.rows.length;
  }
  formArea.addEventListener('click',e=>{
    const day=e.target.closest('.fold-day');
    if(day)setStep(Number(day.closest('.quick').id.slice(6)),true);
  });
  formArea.addEventListener('focusin',e=>{
    const row=e.target.closest('.quick');
    if(row&&(!e.target.matches('.fold-day')||row.classList.contains('chosen')))setStep(Number(row.id.slice(6)),true);
  });
  // Advanced punches and the quick editor refer to the same active shift.
  id('extra-rows').addEventListener('focusin',event=>{
    const index=event.target.dataset.row;
    if(index==null)return;
    id('shift-'+index)?.querySelector('.fold-day[aria-expanded=false]')?.click();
    setStep(Number(index),true);
  });
  for(const [key,delta] of [['step-back',-1],['step-next',1]]){
    id(key).onclick=()=>{
      const field=id('shift-'+(stepIndex+delta))?.querySelector('input');
      if(field){focusShiftInput(field);field.scrollIntoView({block:'center'});}
    };
  }
  // Retain the original text so switching back cannot compound formatting.
  // Only a clock immediately following a calendar date is a punch here.
  const originalText=new WeakMap();
  function formatTotals(){
    const nodes=document.createTreeWalker(id('totals'),NodeFilter.SHOW_TEXT);
    for(let node=nodes.nextNode();node;node=nodes.nextNode()){
      const raw=originalText.get(node)??node.data;
      if(!/\d{4}-\d\d-\d\d/.test(raw))continue;
      originalText.set(node,raw);
      const label=raw.replace(/\b(\d{4}-\d\d-\d\d)(?: (\d\d:\d\d))?\b/g,
        (_,day,time)=>dateLabel(day)+(time?' '+punch(time):''));
      if(node.data!==label)node.data=label;
    }
  }
  function displayPeriod(){
    if(bi)for(const part of [0,1]){
      id('fill-week').options[part+1].textContent='Week '+(part+1)+' · '+dateLabel(mondayInBlock(state.start,part));
    }
    if(bi)formArea.querySelectorAll(".fold-heading span").forEach(node=>{
      node.textContent=dateLabel(node.dataset.first)+" – "+dateLabel(node.dataset.last);
    });
    const range=id('period-label');
    const format=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
    const start=dayNumber(state.start), days=count[state.mode];
    range.textContent=dateLabel(state.start,null)?dateLabel(state.start)+' – '+dateLabel(isoDay(start+days-1)):format.formatRange(new Date(start*86400000),new Date((start+days-1)*86400000));
    id('prev-period').disabled=start-days<dayNumber('1900-01-01');
    id('next-period').disabled=start+days>dayNumber(MAX_CARD_START);
    const advancedDates=id('extra-rows').querySelectorAll('.extended > span:first-child strong');
    state.rows.forEach((row,i)=>{
      const group=id('shift-'+i),times=group?.querySelector('.fold-day em');
      const end=times?.querySelector('span');
      if(end){
        const suffix=end.textContent.endsWith(' +1')?' +1':'';
        times.firstChild.textContent=punch(row.in);
        end.textContent=punch(row.out)+suffix;
        times.title=punch(row.in)+' – '+punch(row.out)+(suffix?' next day':'');
      }
      const short=group?.querySelector(':scope > span:first-child strong');
      if(short)short.textContent=weekday.format(new Date(dayNumber(row.date)*86400000))+' '+dateLabel(row.date,row.date.slice(5));
      const full=advancedDates[i];
      if(full)full.textContent=dateLabel(row.date);
    });
  }
  document.addEventListener('formatschange',()=>{
    displayPeriod();setStep(stepIndex);syncPresetTargets();formatTotals();
    renderSplitDays(formArea,state,result);
  });
  function reflect(){
    const active=document.activeElement, row=active?.dataset.row, key=active?.dataset.key, advanced=id('advanced-shifts')?.open;
    id('period-start').min='1900-01-01';id('period-start').max=MAX_CARD_START;
    id('period-start').value=state.start;id('week-time').value=state.weekAt;id('time-mode').value=state.timeMode;
    reflectSavedZone(id('zone'),state.zone);id('zone-field').hidden=state.timeMode!=='elapsed';id('rounding').value=state.interval;
    id('hide-rate').checked=state.hideRate;id('show-project').checked=state.showProject;id('federal').checked=state.federalOvertime;
    id('federal').disabled=state.mode==='daily';id('federal-label').hidden=state.mode==='daily';if(id('mode')) id('mode').value=state.mode;
    id('apply-monday').hidden=state.mode==='daily';id('example-biweekly').hidden=!bi;
    busyFields.forEach(k=>{id(k).value=state[k];});
    formArea.innerHTML=state.rows.map(shortRow).join('');
    id('extra-rows').innerHTML=state.rows.map((r,i)=>optionRow(r,i,state)).join('');
    foldWeek(formArea,state,openDays);
    // Each week has its own open day. Preserve the last interacted row across
    // repaints, including a split row or a row replaced by a period shift.
    const kept=activeCard===state?state.rows.indexOf(activeRow):-1;
    const fallback=activeCard===state&&state.rows[stepIndex]?stepIndex:Number(formArea.querySelector('.quick.chosen')?.id.slice(6)??0);
    setStep(kept>=0?kept:fallback,activeCard!==state);
    const privacy=id('privacy-switch');
    privacy.setAttribute('aria-pressed',String(state.hideRate));
    privacy.innerHTML=symbol('M2 12Q12-3 22 12Q12 27 2 12ZM12 9a3 3 0 1 0 .01 0'+(state.hideRate?'':'M3 3l18 18'))+(state.hideRate?'Show pay':'Hide pay');
    id('copy-prior').innerHTML=symbol('M8 8h13v13H8zM5 16H3V3h13v2')+(state.mode==='weekly'?'Copy last week':'Copy last period');
    displayPeriod();
    hints();
    if(advanced)id('advanced-shifts').open=true;
    // A previously focused field must not override a newer date selection.
    if(row!=null&&Number(row)===stepIndex&&key)editor.querySelector('[data-row="'+row+'"][data-key="'+key+'"]')?.focus();
    calculate();
  }
  const presetTarget=id('preset-shift'),presetKind=id('preset-kind'),presetApply=id('preset-apply');
  const presetStatus=s=>id('preset-status').textContent=s;
  // Keep the actual row, not a mutable array position. Never silently advance
  // to the first available date after applying a preset or deleting a row.
  let presetRow=null;
  presetTarget.addEventListener('change',()=>{
    presetRow=presetTarget.value===''?null:state.rows[Number(presetTarget.value)];
    presetApply.disabled=!untouchedWorkShift(presetRow);
  });
  function syncPresetTargets(){
    const options=state.rows.map((row,index)=>({row,index})).filter(({row})=>untouchedWorkShift(row));
    presetTarget.replaceChildren();
    if(!options.length){const opt=new Option('No untouched shifts available','');opt.disabled=true;presetTarget.add(opt);presetTarget.disabled=presetApply.disabled=true;return;}
    const selected=options.find(({row})=>row===presetRow);
    if(!selected)presetTarget.add(new Option('Choose an empty shift…',''));
    options.forEach(({row,index})=>presetTarget.add(new Option(dateLabel(row.date)+' · Shift '+(index+1),String(index))));
    presetTarget.disabled=false;
    presetTarget.value=selected?String(selected.index):'';
    presetApply.disabled=!selected;
  }
  const prefs=createShiftPreference({
    getItem:key=>window.localStorage.getItem(key),
    setItem:(key,value)=>window.localStorage.setItem(key,value),
    removeItem:key=>window.localStorage.removeItem(key)
  });
  const savedOption=presetKind.querySelector('option[value=saved]'),clearPreset=id('preset-clear');
  let savedPreset=null;
  const setPresetFields=preset=>{for(const key of presetFields)id('preset-'+key).value=preset[key];};
  const readPresetFields=()=>Object.fromEntries(presetFields.map(key=>[key,id('preset-'+key).value]));
  const validPresetFields=()=>presetFields.every(key=>id('preset-'+key).reportValidity());
  function showSavedPreset(preset,allowClear=false){
    savedPreset=preset;savedOption.disabled=!preset;savedOption.hidden=!preset;
    clearPreset.disabled=!preset&&!allowClear;
  }
  try{
    showSavedPreset(prefs.read());
    if(savedPreset){presetKind.value='saved';setPresetFields(savedPreset);}
  }catch{showSavedPreset(null,true);presetStatus('Saved shift preset could not be read. Clear it or save a replacement; time cards are unaffected.');}
  // A preference may change in another same-origin editor. Keep the local
  // draft untouched, but never offer an obsolete saved option.
  window.addEventListener('storage',event=>{
    if(event.key!==SHIFT_PREFERENCE_KEY&&event.key!==null)return;
    try{
      if(event.storageArea!==window.localStorage)return;
      const next=prefs.read();
      const wasSelected=presetKind.value==='saved';
      if(wasSelected&&JSON.stringify(next)!==JSON.stringify(savedPreset))presetKind.value='custom';
      showSavedPreset(next);
      presetStatus(next?'Saved shift preset updated in another tab. Current fields are unchanged; choose My saved schedule to load it.':'Saved shift preset cleared in another tab. Current fields are unchanged.');
    }catch{
      if(presetKind.value==='saved')presetKind.value='custom';
      showSavedPreset(null,true);
      presetStatus('Saved shift preset could not be read. Current fields and time cards are unchanged.');
    }
  });
  presetKind.addEventListener('change',()=>{
    const preset=presetKind.value==='saved'?savedPreset:SHIFT_PRESETS[presetKind.value];
    if(preset)setPresetFields(preset);
    presetStatus('');
  });
  id('preset-save').addEventListener('click',()=>{
    if(!validPresetFields())return;
    try{
      const preset=prefs.save(readPresetFields());
      showSavedPreset(preset);presetKind.value='saved';setPresetFields(preset);
      presetStatus('Shift preset saved only in this browser. No time card was changed.');
    }catch(error){presetStatus('Preset not saved. '+error.message);}
  });
  clearPreset.addEventListener('click',()=>{
    try{
      prefs.clear();
      if(presetKind.value==='saved')presetKind.value='custom';
      showSavedPreset(null);
      presetStatus('Saved shift preset cleared. Current values and time cards are unchanged.');
    }catch{presetStatus('Could not clear the saved preset in this browser.');}
  });
  for(const key of presetFields)id('preset-'+key).addEventListener('input',()=>{presetKind.value='custom';presetStatus('');});
  presetApply.addEventListener('click',()=>{
    if(blockUnfinishedRepaint()){presetStatus(finishInputMessage());return;}
    if(!validPresetFields())return;
    if(presetTarget.value==='')return;
    const index=Number(presetTarget.value);
    try{
      const proposed=prepareShiftPreset(state,index,readPresetFields());
      state.rows[index]=proposed;
      presetRow=null;
      if(id('shift-'+index).querySelector('.fold-day'))openDays[Math.floor(index/7)]=index%7;
      setStep(index);
      update(true);
      countAction('preset');
      presetStatus('Filled shift '+(index+1)+' on '+proposed.date+'. Review the actual punches and meal before sharing.');
    }catch(error){presetStatus('No entries were changed. '+error.message);}
  });
  id('extra-rows').addEventListener('click',event=>{
    const clear=event.target.dataset.clearBreaks;
    if(clear!==undefined){
      if(!ruleSaving&&!blockUnfinishedRepaint()&&confirm('Clear all unpaid breaks on this shift?')){
        const r=state.rows[clear];delete r.breakRanges;r.meal='';update(true);
      }
      return;
    }
    const i=event.target.dataset.breaks;
    if(i===undefined||ruleSaving||blockUnfinishedRepaint())return;
    breaks(state,Number(i),rows=>{state.rows=rows;update(true);});
  });
  function editBreaks(multiple){
    const i=stepIndex,row=state.rows[i];
    if(row.kind!=='work'||ruleSaving||blockUnfinishedRepaint())return;
    const key=!row.in?'in':!row.out?'out':multiple?'':'meal';
    if(key){
      const field=id('shift-'+i).querySelector('[data-key="'+key+'"]');
      focusShiftInput(field);
      field.scrollIntoView({block:'center'});
      id('break-help').textContent=key==='meal'?'Enter unpaid lunch in minutes.':'Enter In and Out first, then choose '+(multiple?'Multiple breaks.':'Lunch break.');
      return;
    }
    id('extra-rows').querySelector('[data-breaks="'+i+'"]').click();
  }
  id('lunch-action').onclick=()=>editBreaks(false);
  id('break-action').onclick=()=>editBreaks(true);
  const refreshEstimate=mountReview();
  const syncGrid=mountGrid(()=>state,rows=>{
    state.rows=rows;update(true);
  },()=>blockUnfinishedRepaint()||ruleSaving);
  const totalsStrip=id('totals').closest('.review-strip');
  id('issues').after(totalsStrip);
  const bar=document.querySelector('.shift-bar');
  bar.prepend(document.querySelector('.period-nav'));
  bar.insertBefore(document.querySelector('.setup-primary'),id('compact-grid'));
  bar.insertBefore(document.querySelector('.workbench>.compact-toggle'),id('compact-grid'));
  document.querySelector('.hero h1').after(id('shift-live'));
  bar.after(document.querySelector('.intake'),id('fill-note'),id('shift-presets'));
  const shiftTools=bar.querySelector('.compact-toggle');
  const narrow=matchMedia('(max-width:650px)');
  const periodButton=document.createElement('button');
  const settings=bar.querySelector('.setup-primary');
  periodButton.type='button';
  periodButton.className='edit-period';
  settings.id='card-period-settings';
  periodButton.setAttribute('aria-controls',settings.id);
  periodButton.setAttribute('aria-label','Start date and card view');
  const label=id('period-label');
  function nameTools(){
    shiftTools.textContent=narrow.matches?'Tools':'Shift tools & presets';
    if(narrow.matches){
      if(!periodButton.isConnected)label.before(periodButton);
      periodButton.append(label);
      periodButton.setAttribute('aria-expanded',String(settings.contains(document.activeElement)));
    }else{
      if(periodButton.isConnected)periodButton.replaceWith(label);
    }
  }
  periodButton.onclick=()=>periodButton.setAttribute('aria-expanded',String(periodButton.getAttribute('aria-expanded')!=='true'));
  narrow.addEventListener('change',nameTools);
  nameTools();
  // Only an explicit preview uses sample data. Keep it separate from the saved card.
  let townPreview=null;
  function previewWeek(){
    townPreview=blankCard('weekly',state.start);
    townPreview.federalOvertime=true;
    townPreview.rows.slice(0,6).forEach((row,i)=>Object.assign(row,{
      in:'09:00',out:i===5?'13:00':'17:30',meal:i===5?'0':'30',rate:'20'
    }));
  }
  const drawPreview=()=>renderMorning(townPreview,calculateStoredTimecard(townPreview),true,true);
  const renderMorning=mountMorning(()=>townPreview||state, (index,patch)=>{
    if(index==='draft'){
      weeklyDraft=patch;
      syncSaveProtection();
      syncExportAvailability();
      return true;
    }
    if(index==='preview'){
      if(bi||state.rev||dirty||busy||weeklyDraft||ruleSaving||!state.rows.every(untouchedWorkShift))return false;
      previewWeek();drawPreview();return true;
    }
    if(townPreview){
      if(index==='blank'){
        townPreview=null;
        renderMorning(state,result,exampleCard(state));
        return true;
      }
      if(index==='use'){
        if(dirty||busy||ruleSaving||unfinishedInputs().length||state.rev)return false;
        state=townPreview;townPreview=null;
        update(true);
        return true;
      }
      if(index==='rate'){
        for(const row of townPreview.rows)if(row.in&&row.out)row.rate=patch;
      }else if(index==='applyMonday'){
        for(let i=1;i<5;i++)townPreview.rows[i]={...townPreview.rows[0],date:townPreview.rows[i].date};
      }else if(['hideRate','federalOvertime','interval'].includes(index)){
        townPreview[index]=patch;
      }else Object.assign(townPreview.rows[index],patch);
      drawPreview();
      return true;
    }
    if(blockUnfinishedRepaint()||ruleSaving)return false;
    if(index==='rate'){
      if(state.hideRate)return false;
      for(const row of state.rows)if(row.kind==='work'&&row.in&&row.out)row.rate=patch;
    }else{
      const row=state.rows[index];
      if(!row||row.kind!=='work'||row.breakRanges)return false;
      Object.assign(row,patch);
    }
    update(true);
    return true;
  });
  const resetPlanning=mountPlanning(()=>({card:state,result,isExample:()=>exampleCard(state),incomplete:!!unfinishedInputs().length||ruleSaving}),rowBlank,
    ()=>!busy&&!ruleSaving&&!unfinishedInputs().length&&state.rows.every(untouchedWorkShift),
    rows=>{state.rows=rows;update(true);});
  function calculate(){
    id('fill-note').textContent='';
    resetPlanning(state.hideRate);
    syncPresetTargets();
    // An older clipboard rejection must never reinsert a paid report after edits.
    shareGeneration++;
    id('print-report').replaceChildren();
    if(id('export-msg').querySelector('textarea'))exportMsg('');
    id('hidden-pay-note').hidden=!state.hideRate;
    id('bulk-rate-panel').hidden=state.hideRate;
    if(state.hideRate){id('bulk-rate').value='';id('bulk-rate-status').textContent='';}

    workweekPreview?.sourceChanged(state.zone);
    savedWorkweek?.sourceChanged(state);
    if(bi)syncPayPeriodDateCaption(id('period-start-caption'),id('period-start-caption-hint'),state);
    let anchorMessage='';
    try {
      result=calculateStoredTimecard(state);
    } catch(e){
      if(e instanceof NonexistentWeekAnchorError)anchorMessage=e.message;
      result={valid:false,errors:[],lines:[],message:e.message};
    }
    const anchorField=id('week-time'),anchorError=id('week-anchor-error');
    syncPeriodAnchorField(anchorField,id('week-saved-policy-hint'),state);
    anchorError.textContent=anchorMessage;anchorError.hidden=!anchorMessage;
    if(anchorMessage){anchorField.setAttribute('aria-invalid','true');anchorField.setAttribute('aria-describedby',anchorError.id);}
    else{anchorField.removeAttribute('aria-invalid');anchorField.removeAttribute('aria-describedby');}
    const unfinished=unfinishedInputs();
    if(unfinished.length){
      const affected=new Set(unfinished.map(field=>Number(field.dataset.row)));
      result={...result,valid:false,lines:result.lines.filter(line=>!affected.has(line.index)),
        errors:[...result.errors,...unfinished.map(field=>({index:Number(field.dataset.row),field:field.dataset.key,message:finishInputMessage()}))]};
    }
    const mm=new Map(result.lines.map(x=>[x.index,x])),shiftReviews=[],advancedRows=id('extra-rows').children;
    state.rows.forEach((r,i)=>{
      const issues=result.errors.filter(x=>x.index===i);
      const mealError=issues.some(x=>x.field==='mealStart'),rowError=issues.some(x=>x.field!=='mealStart');
      const mealOnly=mealError&&!rowError,problem='problem-'+i;
      const entry=mm.get(i),err=[...new Set(issues.map(x=>x.message))].join(' '),group=id('shift-'+i);
      const span=longShiftReviewMinutes(entry,result.valid), reviewId='shift-review-'+i;
      const day=group.querySelector('.fold-day');
      if(span!==null)shiftReviews.push('<li id="'+reviewId+'">'+esc('Review shift '+(i+1)+' ('+r.date+'): '+hhmm(span)+' before unpaid meals.')+'</li>');
      group.classList.toggle('invalid',!!err);
      group.querySelectorAll('input').forEach(el=>{
        if(rowError)el.setAttribute('aria-invalid','true');else el.removeAttribute('aria-invalid');
        if(mealOnly)el.removeAttribute('aria-describedby');
        else el.setAttribute('aria-describedby',problem+(span!==null?' '+reviewId:''));
      });
      // A DST gap in the placed meal belongs to the advanced start field,
      // not to the meal duration or the otherwise valid In and Out punches.
      const advanced=advancedRows[i],mealField=advanced?.querySelector('[data-key="mealStart"]');
      if(mealField&&(mealError||mealField.hasAttribute('aria-invalid'))){
        if(mealError)mealField.setAttribute('aria-invalid','true');else mealField.removeAttribute('aria-invalid');
        advanced.querySelectorAll('[data-key]:not([data-key="overnight"])').forEach(el=>{
          if(mealOnly&&el!==mealField)el.removeAttribute('aria-describedby');
          else el.setAttribute('aria-describedby',problem);
        });
      }
      if(day){if(span!==null)day.setAttribute('aria-describedby',reviewId);else day.removeAttribute('aria-describedby');}
      id(problem).textContent=err;
      const badge=group.querySelector('.fold-day b');
      if(badge){
        const n=entry?.leave?entry.leaveMinutes:entry?.worked;
        const times=badge.previousElementSibling;
        if(entry&&!entry.leave&&!err){
          const end=document.createElement('span');
          end.textContent=punch(r.out)+(entry.isOvernight?' +1':'');
          const meal=document.createElement('small');
          meal.textContent='Break '+(r.meal||0)+' min';
          times.replaceChildren(punch(r.in),end,meal);
          times.setAttribute('title',punch(r.in)+' – '+punch(r.out)+(entry.isOvernight?' next day':''));
        }else{
          times.removeAttribute('title');
          times.textContent=err?'Review':entry?.leave?'Paid leave':'';
        }
        group.classList.toggle('recorded',n!=null&&!err);
        badge.textContent=err?'Check':n==null?'Add shift':(entry.leave?'PTO ':'')+(n%60?hhmm(n):n/60+'h');
      }
      id('worked-'+i).textContent=err?'Check shift':entry?totalsFor(entry.leave?entry.leaveMinutes:entry.worked):'—';
    });
    for(const header of formArea.querySelectorAll('.fold-heading')){
      const reviewDay=header.querySelector('.review-day');
      const day=header.nextElementSibling.querySelector('.invalid .editing-day');
      reviewDay.hidden=!day;
      reviewDay.textContent=day?'Review '+day.textContent:'';
    }
    renderSplitDays(formArea,state,result);
    for(const day of longSplitDays(state,result)){
      shiftReviews.push('<li>'+esc(day.date+' · '+hhmm(day.minutes)+' combined before unpaid meals, shifts '+day.shifts.join(', ')+'.')+'</li>');
    }
    const issues=id('issues');
    const affected=[...new Set(result.errors.map(issue=>issue.index))].filter(i=>state.rows[i]);
    issues.replaceChildren();issues.hidden=affected.length<2;
    if(!issues.hidden){
      const label=document.createElement('strong');
      label.textContent=affected.length+' shifts to review';
      issues.append(label);
      for(const i of affected){
        const button=document.createElement('button');
        button.type='button';button.className='secondary';
        button.textContent='Shift '+(i+1)+' · '+state.rows[i].date;
        button.onclick=()=>{
          const issue=result.errors.find(x=>x.index===i);
          const key=issue.field||issue.focusKey||(isUnplacedCrossWeekMealError(issue)?'mealStart':
            state.rows[i].kind==='leave'?'leaveMinutes':state.rows[i].in&&!state.rows[i].out?'out':'in');
          const input=editor.querySelector('[data-row="'+i+'"][data-key="'+key+'"]')||id('shift-'+i).querySelector('input');
          const panel=input.closest('details');if(panel)panel.open=true;
          focusShiftInput(input);
          input.scrollIntoView({block:'center'});
        };
        issues.append(button);
      }
    }
    const resultBox=id('totals');
    if(!result.valid){
      const issue=result.errors[0],row=state.rows[issue?.index];
      const title=anchorMessage?'Correct the fixed workweek start time':'Correct the marked inputs';
      const message=anchorMessage||(unfinished.length?finishInputMessage():result.message||issue?.message||'');
      const confirmed=confirmedWorkOnly(result);
      resultBox.innerHTML='<div class="alert"><strong>'+title+'</strong>'+
        (message?'<p>'+esc(message)+'</p>':'')+(confirmed===null?'Exports and totals are paused until every shift is valid.':
        '<p>Confirmed worked time · '+esc(totalsFor(confirmed))+'</p>Workweek split, pay and exports are paused until each crossing meal has a start time.')+'</div>';
      let target=anchorMessage?anchorField:unfinished[0];
      if(!target&&row){
        const key=issue.field||issue.focusKey||(isUnplacedCrossWeekMealError(issue)?'mealStart':
          row.kind==='leave'?'leaveMinutes':row.in&&!row.out?'out':'in');
        target=editor.querySelector('[data-row="'+issue.index+'"][data-key="'+key+'"]');
      }
      if(target&&!target.disabled){
        const jump=document.createElement('button');
        jump.type='button';jump.id='review-input';jump.className='secondary';
        jump.textContent=target===anchorField?'Review workweek start':'Review shift '+(Number(target.dataset.row)+1);
        jump.addEventListener('click',()=>{
          const panel=target.closest('details');
          if(panel)panel.open=true;
          focusShiftInput(target);
          target.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
        });
        resultBox.firstElementChild.append(document.createElement('br'),jump);
      }
    }
    else{
      const tile=(label,body)=>'<div><strong>'+esc(label)+'</strong>'+(
        label==='Worked total'||label.startsWith('Estimated gross')&&body.startsWith('$')
          ?'<span class="amount">'+esc(body.split(' · ')[0].split(' before ')[0])+'</span><small>'+esc(body.slice(body.split(' · ')[0].split(' before ')[0].length))+'</small>'
          :esc(body))+'</div>';
      const coverage=coverageWarning(result);
      const descr=w=>totalsFor(w?.worked??0)+(state.federalOvertime?' · OT '+hhmm(w?.overtime??0):'')+(!state.hideRate&&w?.gross!=null&&w?.worked?' · '+money(w.gross):'')+
        (w&&weekHasPartialCoverage(result,w.index)?' · partial estimate':'');
      const required=state.mode==='biweekly'&&!state.workweek?[0,1]:[];
      let simulation='';
      if(state.interval>1){
        const title='In/Out rounding simulation';
        const comparison=compareWallPunches(result.lines,state.interval,state.timeMode);
        const delta=c=>(c>0?'+':'')+c+' min';
        if(comparison.kind==='elapsed')simulation=tile(title,'Available for Wall clock only. Elapsed and DST calculations stay exact.');
        else if(comparison.kind==='meal-span')simulation=tile(title,'Unavailable: rounded In/Out for shift '+(comparison.index+1)+' would be shorter than its entered unpaid meal. Exact time is unchanged.');
        else if(comparison.kind==='empty')simulation=tile(title,'Enter a complete worked shift to compare clock punches.');
        else{
          const show=minutes=>isoDay(Math.floor(minutes/DAY))+' '+clockLabel(minutes);
          const rows=comparison.rows.map(c=>'<li>'+esc('Shift '+(c.index+1)+': '+show(c.start)+' → '+show(c.end)+
            ' (entered); '+show(c.roundedStart)+' → '+show(c.roundedEnd)+' (simulated); '+delta(c.delta)+'.')+'</li>').join('');
          simulation='<div id="rounding-simulation"><strong>'+title+'</strong>'+
            esc(totalsFor(comparison.rounded)+' ('+delta(comparison.delta)+'). Exact time, pay estimates and exports unchanged.')+
            '<details><summary>See each entered and simulated punch</summary><ul>'+rows+'</ul></details></div>';
        }
      }
      resultBox.innerHTML=tile('Worked total',totalsFor(result.totalMinutes))+
      required.map(index=>{
        const week=result.weeks.find(x=>x.index===index);
        return tile(biweeklyWorkweekHeading(state.start,index,week),descr(week));
      }).join('')+
      result.weeks.filter(x=>!required.includes(x.index)&&state.mode!=='daily').map(w=>tile((state.workweek?'Fixed workweek · ':w.index<0?'Prior week · ':w.index>= (bi?2:1)?'Following week · ':'Workweek · ')+w.startDate+' '+w.startClock,descr(w))).join('')+
      (result.leaveMinutes?tile('Paid non-worked time',totalsFor(result.leaveMinutes)+' · not overtime hours'):'')+
      (shiftReviews.length?'<div id="long-shift-review"><strong>Review shifts over 16 hours or combined daily spans</strong><p>'+
        (state.timeMode==='elapsed'?'Elapsed':'Wall-clock')+' spans are measured from In to Out before unpaid meals. These shifts still count in your totals.</p><ul>'+shiftReviews.join('')+'</ul></div>':'')+
      (coverage?'<div id="workweek-coverage"><strong>Partial workweek estimate</strong>'+esc(coverage)+'</div>':'')+
      (!state.hideRate&&result.lines.length?tile(coverage?'Estimated gross (partial)':'Estimated gross',result.grossCents===null?'Add an hourly rate to every entered row.':money(result.grossCents)+' before deductions'):'')+
      simulation+renderWorkweekPayBreakdown(state,result);
      if(result.leaveReviews?.length){
        resultBox.insertAdjacentHTML('afterbegin','<div class="alert leave-review"><strong>Check paid leave before sharing</strong><ul>'+
          result.leaveReviews.map(note=>'<li>'+esc(note)+'</li>').join('')+
          '</ul><label><input type="checkbox" id="leave-reviewed"> I checked these entries. Enable exports.</label></div>');
        id('leave-reviewed').onchange=syncExportAvailability;
      }
    }
    formatTotals();
    refreshEstimate(state,result);
    syncGrid(result);
    syncExportAvailability();
    if(weeklyDraft)return;
    if(townPreview&&(dirty||state!==loaded.card||state.rev||unfinishedInputs().length))townPreview=null;
    if(townPreview)drawPreview();
    else renderMorning(state,result,exampleCard(state));
  }
  function syncExportAvailability(){
    const ok=!weeklyDraft&&!ruleSaving&&result?.valid&&result.lines.length>0&&
      (!result.leaveReviews?.length||id('leave-reviewed')?.checked);
    menu.classList.toggle('ready',!!ok);
    refreshReview(state,result,ok);
    const wage=id('scenario')?.elements.wage;
    if(wage&&wage.disabled!==state.hideRate){
      wage.closest('label').hidden=wage.disabled=state.hideRate;
      wage.value='';wage.dispatchEvent(new Event('input',{bubbles:true}));
    }
    ['print','csv','xlsx','copy-summary','mail'].forEach(k=>{id(k).disabled=!ok;});
  }
  function assignWorkweek(card,rule){if(rule)card.workweek=rule;else delete card.workweek;}
  async function commitWorkweek(rule){
    const idAtConfirmation=state.id;
    ruleSaving=true;syncSaveProtection();syncExportAvailability();
    status('Saving the fixed workweek in this browser…');
    try{
      if(writeDone&&(!await writeDone||state.id!==idAtConfirmation))return false;
      return await save(false,{rule});
    }finally{
      ruleSaving=false;syncSaveProtection();syncExportAvailability();
    }
  }
  async function save(asCopy=false, explicitRule=null){
    if(unfinishedInputs().length){status(finishInputMessage());return false;}
    if(busy||(!dirty&&!explicitRule))return false;
    const hadDraft=dirty;let done;
    writeDone=new Promise(resolve=>{done=resolve;});
    clearTimeout(timer);busy=true;dirty=false;syncSaveProtection();const identity=state.id;let success=false;
    try{
      const candidate=structuredClone(state);
      if(explicitRule)assignWorkweek(candidate,explicitRule.rule);
      if(asCopy){candidate.id=makeId();candidate.rev=0;}
      const data=await store.saveEditor(candidate,asCopy?null:loadedSnapshot);
      countAction('saved');
      success=true;saveFailed=false;conflict=false;
      if(state.id===identity){
        // Keep edits typed while waiting for the write lock; their next save belongs to the copy.
        loadedSnapshot=data;
        state.id=data.id;state.rev=data.rev;state.updated=data.updated;
        address(state);
        if(explicitRule){
          // Only the durable archive may activate a new rule. Preserve other
          // fields typed while waiting for the exclusive browser lock.
          assignWorkweek(state,data.workweek);
          calculate();
        }
        status(unfinishedInputs().length?finishInputMessage():dirty?'Saving changes…':'Saved in this browser · revision '+data.rev);
        if(asCopy)exportMsg('Separate card saved. Your original was not changed. Further edits apply to this copy.');
      }
    }catch(e){
      // The attempted rule never entered the live model. Only other existing
      // or newly typed changes remain drafts after a rejected rule commit.
      dirty=dirty||hadDraft||!explicitRule;
      saveFailed=dirty;conflict=conflict||e.code==='CARD_CONFLICT';
      status(e.message);
    }
    finally{busy=false;writeDone=null;done(success);syncSaveProtection();if(success&&dirty){clearTimeout(timer);timer=setTimeout(save,100);}}
    return success;
  }
  function update(repaint=false,measure=true){dirty=true;syncSaveProtection();if(repaint)reflect();else calculate();if(measure&&result?.valid&&result.lines.length&&!unfinishedInputs().length)countAction('calculation');status(unfinishedInputs().length?finishInputMessage():ruleSaving?'Saving the fixed workweek in this browser…':'Unsaved — saving in this browser…');clearTimeout(timer);timer=setTimeout(save,420);}
  function setIf(idName,key,convert=t=>t.value,repaint=false){
    id(idName).addEventListener('change',event=>{
      const field=event.target;
      if(repaint&&blockUnfinishedRepaint()){
        if(field.type==='checkbox')field.checked=state[key];else field.value=state[key];
        return;
      }
      if((state.workweek||ruleSaving)&&['timeMode','zone'].includes(key)&&field.value!==state[key]){
        field.value=state[key];exportMsg(ruleSaving?'Wait for the fixed workweek save before changing time mode or zone.':'Remove the saved fixed workweek before changing its time mode or zone.');return;
      }
      const v=convert(field);state[key]=v;update(repaint,!['showProject','hideRate'].includes(key));
    });
  }
  ['hide-rate','show-project','federal'].forEach((name,i)=>setIf(name,['hideRate','showProject','federalOvertime'][i],t=>t.checked,true));
  setIf('time-mode','timeMode',undefined,true);setIf('zone','zone',field=>{const zone=field.value;reflectSavedZone(field,zone);return zone;});setIf('rounding','interval',x=>+x.value);
  id('week-time').addEventListener('change',e=>{if(applyPeriodAnchorEdit(state,e.target))update();});
  busyFields.forEach(k=>id(k).addEventListener('input',event=>{state[k]=event.target.value;update(false,false);}));
  const headerPrefs=createHeaderPreference({
    getItem:key=>window.localStorage.getItem(key),
    setItem:(key,value)=>window.localStorage.setItem(key,value),
    removeItem:key=>window.localStorage.removeItem(key)
  });
  const headerMessage=message=>id('header-pref-status').textContent=message;
  id('header-pref-save').addEventListener('click',()=>{
    try{
      headerPrefs.save(Object.fromEntries(HEADER_FIELDS.map(key=>[key,id(key).value])));
      headerMessage('Details saved on this browser only. No other card was changed.');
    }catch{headerMessage('Details not saved. Enter at least one valid header field and allow local storage.');}
  });
  id('header-pref-apply').addEventListener('click',()=>{
    try{
      const profile=headerPrefs.read();
      if(!profile){headerMessage('No saved details. Enter and save them first.');return;}
      const changes=headerFill(state,profile),keys=Object.keys(changes);
      if(!keys.length){headerMessage('No empty matching fields. Existing details are unchanged.');return;}
      for(const key of keys){state[key]=changes[key];id(key).value=changes[key];}
      update(false,false);headerMessage('Filled '+keys.length+' empty field(s). Review the details before sharing.');
    }catch{headerMessage('Saved details could not be read. Clear or replace them; the card was not changed.');}
  });
  id('header-pref-clear').addEventListener('click',()=>{
    try{headerPrefs.clear();headerMessage('Saved details cleared. Existing time cards are unchanged.');}
    catch{headerMessage('Could not clear saved details in this browser.');}
  });
  const ratePrefs=createRatePreference({
    getItem:key=>window.localStorage.getItem(key),
    setItem:(key,value)=>window.localStorage.setItem(key,value),
    removeItem:key=>window.localStorage.removeItem(key)
  });
  const bulkRate=id('bulk-rate'),rateMessage=message=>id('bulk-rate-status').textContent=message;
  id('bulk-rate-apply').addEventListener('click',()=>{
    if(state.hideRate||blockUnfinishedRepaint())return;
    try{
      const {rate,indices}=prepareRateFill(state,bulkRate.value);
      if(!indices.length){rateMessage('No completed worked shifts have missing rates. Nothing changed.');return;}
      for(const index of indices)state.rows[index].rate=rate;
      update(true);rateMessage('Filled '+indices.length+' missing hourly rate(s). Existing rates and paid leave were not changed.');
    }catch(error){rateMessage('No rates changed. '+error.message);}
  });
  id('bulk-rate-save').addEventListener('click',()=>{
    if(state.hideRate)return;
    try{bulkRate.value=ratePrefs.save(bulkRate.value);rateMessage('Hourly rate saved on this private browser only. No card changed.');}
    catch{rateMessage('Rate not saved. Enter a valid hourly rate and allow local storage.');}
  });
  id('bulk-rate-load').addEventListener('click',()=>{
    if(state.hideRate)return;
    try{
      const rate=ratePrefs.read();
      if(rate===null){rateMessage('No saved rate. Enter one and save it first.');return;}
      bulkRate.value=rate;rateMessage('Saved rate loaded. Review it before filling shifts.');
    }catch{rateMessage('Saved rate could not be read. Clear or replace it.');}
  });
  id('bulk-rate-clear').addEventListener('click',()=>{
    try{ratePrefs.clear();rateMessage('Saved rate cleared. Existing rates and cards were not changed.');}
    catch{rateMessage('Could not clear the saved rate in this browser.');}
  });
  const timePrefs=createTimePreference({
    getItem:key=>window.localStorage.getItem(key),
    setItem:(key,value)=>window.localStorage.setItem(key,value),
    removeItem:key=>window.localStorage.removeItem(key)
  });
  const timePrefMessage=message=>id('time-pref-status').textContent=message;
  // A queued event can refer to an older value. Check current storage without
  // applying another tab's preferences or echoing personal data in notices.
  const preferenceNotices=[
    [HEADER_PREFERENCE_KEY,headerPrefs,headerMessage,'Saved details'],
    [TIME_PREFERENCE_KEY,timePrefs,timePrefMessage,'Saved time settings'],
    [RATE_PREFERENCE_KEY,ratePrefs,rateMessage,'Saved rate']
  ];
  window.addEventListener('storage',event=>{
    for(const [key,preference,notify,label] of preferenceNotices){
      if(event.key!==null&&event.key!==key)continue;
      try{
        if(event.storageArea!==window.localStorage)return;
        const action=preference.read()===null?'cleared':'changed';
        notify(label+' '+action+' in another tab. Your current entries are unchanged.'+
          (key===RATE_PREFERENCE_KEY&&action==='changed'?' Load it to review the new rate.':''));
      }catch{
        notify(label+' could not be read. Your current entries are unchanged.');
      }
    }
  });
  id('time-pref-save').addEventListener('click',()=>{
    if(state.workweek||ruleSaving){timePrefMessage('Saved independent workweek anchors are specific to a card and are not reusable settings.');return;}
    try{
      timePrefs.save({timeMode:id('time-mode').value,zone:id('zone').value,weekAt:id('week-time').value,interval:+id('rounding').value});
      timePrefMessage('Time settings saved in this browser. No card changed.');
    }catch{timePrefMessage('Settings not saved. Check the time fields and allow local storage.');}
  });
  id('time-pref-apply').addEventListener('click',()=>{
    if(ruleSaving||blockUnfinishedRepaint())return;
    try{
      const settings=timePrefs.read();
      if(!settings){timePrefMessage('No saved time settings. Choose and save them first.');return;}
      const next=prepareTimeSettings(state,settings);
      if(Object.keys(next).every(key=>state[key]===next[key])){timePrefMessage('This card already uses the saved settings.');return;}
      Object.assign(state,next);update(true);
      timePrefMessage('Saved time settings applied. Check the workweek start time and time zone for this period.');
    }catch(error){timePrefMessage('No settings changed. '+error.message);}
  });
  id('time-pref-clear').addEventListener('click',()=>{
    try{timePrefs.clear();timePrefMessage('Saved time settings cleared. Existing cards were not changed.');}
    catch{timePrefMessage('Could not clear the saved settings in this browser.');}
  });
  id('privacy-switch').onclick=()=>id('hide-rate').click();
  for(const [name,direction] of [['prev-period',-1],['next-period',1]]){
    id(name).onclick=()=>{
      const date=addDays(state.start,direction*count[state.mode]);
      const picker=id('period-start');
      picker.value=date;
      picker.dispatchEvent(new Event('change',{bubbles:true}));
    };
  }
  id('period-start').addEventListener('change',event=>{
    try{
      const date=event.target.value, next=dayNumber(date), delta=next-dayNumber(state.start);
      if(!event.target.checkValidity())throw 0;
      if(!delta)return;
      if(unfinishedInputs().length){event.target.value=state.start;exportMsg(finishInputMessage());return;}
      // A supported start date can still push an existing dated draft row
      // outside the supported calendar. Build and validate before mutation.
      let movedRows;
      try{
        movedRows=state.rows.map(r=>{const shifted=addDays(r.date,delta);dayNumber(shifted);return {...r,date:shifted};});
      }catch{
        event.target.value=state.start;
        exportMsg('This move would place a shift outside 1900–2099. The card and its entries were not moved.');
        return;
      }
      const pristine=canCopyIntoEditor();
      if(!pristine&&!confirm('Move this card and its entries to start on '+date+'? This changes their dates and may affect overtime.')){
        event.target.value=state.start;
        return;
      }
      presetRow=movedRows[state.rows.indexOf(presetRow)]??null;
      state.rows=movedRows;state.start=date;
      // Moving an empty editor to the destination must not autosave a placeholder
      // that would then block its own guarded Copy Previous operation.
      if(pristine){reflect();exportMsg('');}else update(true);
    }catch{event.target.value=state.start;exportMsg('Enter a start date from 1900 through December 18, 2099.');}
  });
  if(id('mode'))id('mode').addEventListener('change',async event=>{
    const mode=event.target.value;
    if(dirty)await save();
    if(dirty||busy||unfinishedInputs().length){event.target.value=state.mode;exportMsg('Finish saving this card or export a copy before switching views.');return;}
    state=blankCard(mode);loadedSnapshot=null;address();reflect();status('New '+typeNames[mode].toLowerCase()+' card.');exportMsg('');
  });
  editor.addEventListener('input',e=>{
    const el=e.target,ix=el.dataset.row,k=el.dataset.key;if(ix==null||!k||k==='date'||k==='kind')return;
    // Temporary native number or time input can expose value="".
    // Preserve the last valid value; never autosave an accidental blank.
    if(el.validity.badInput){
      clearTimeout(timer);syncSaveProtection();calculate();status(finishInputMessage());return;
    }
    state.rows[ix][k]=el.type==='checkbox'?el.checked:el.value;update(false,k!=='project');
  });
  editor.addEventListener('change',e=>{
    const el=e.target,ix=el.dataset.row,k=el.dataset.key;if(ix==null||!['date','kind'].includes(k))return;
    if(blockUnfinishedRepaint()){el.value=state.rows[ix][k];return;}
    if(k==='kind'&&state.rows[ix].breakRanges){el.value=state.rows[ix].kind;exportMsg('Clear multiple breaks before changing entry type.');return;}
    if(k==='date'&&!el.validity.valid){el.value=state.rows[ix].date;return;}
    if(k==='date'&&!el.value){el.value=state.rows[ix].date;return;}
    state.rows[ix][k]=el.value;update(true);
  });
  editor.addEventListener('click',e=>{
    const del=e.target.closest('button[data-remove]');if(!del)return;
    const i=+del.dataset.remove,row=state.rows[i];if(!row)return;
    if(unfinishedInputs().some(field=>Number(field.dataset.row)!==i)){blockUnfinishedRepaint();return;}
    const edited=Object.entries(row).some(([key,value])=>key!=='date'&&(key==='kind'?value!=='work':value!==false&&value!==''&&value!=null));
    const invalidDraft=Array.from(editor.querySelectorAll('input[data-row="'+i+'"]')).some(field=>field.validity.badInput);
    if((edited||invalidDraft)&&!confirm('Remove shift '+(i+1)+' on '+row.date+' and discard its entered values?'))return;
    state.rows.splice(i,1);
    if(!state.rows.length)state.rows.push(rowBlank(state.start));
    update(true);id('advanced-shifts').querySelector('summary').focus();
  });
  editor.addEventListener('keydown',e=>{
    if(!e.target.matches('input'))return;
    const k=e.target.dataset.key, index=+e.target.dataset.row;
    if(e.key!=='Tab'||e.ctrlKey||e.altKey||e.metaKey||!e.target.closest('.quick'))return;
    const nextKey=e.shiftKey?({out:'in',meal:'out'}[k]):({in:'out',out:'meal'}[k]);
    const same=nextKey?id('shift-'+index)?.querySelector('[data-key="'+nextKey+'"]'):null;
    if(same){e.preventDefault();same.focus();return;}
    if(!e.shiftKey&&['meal','leaveMinutes'].includes(k)){
      const next=id('shift-'+(index+1))?.querySelector('input');if(next){e.preventDefault();focusShiftInput(next);}
    } else if(e.shiftKey&&['in','leaveMinutes'].includes(k)){
      const prior=id('shift-'+(index-1))?.querySelector('input[data-key=meal],input[data-key=leaveMinutes]');if(prior){e.preventDefault();focusShiftInput(prior);}
    }
  });
  id('add-shift').addEventListener('click',()=>{
    if(blockUnfinishedRepaint())return;
    if(state.rows.length>=100){exportMsg('This card allows up to 100 shifts.');return;}
    // Keep existing controls and focus intact when appending a shift.
    const row=rowBlank(state.rows[stepIndex].date),index=state.rows.length;
    state.rows.push(row);
    formArea.insertAdjacentHTML('beforeend',shortRow(row,index));
    id('extra-rows').insertAdjacentHTML('beforeend',optionRow(row,index,state));
    update();
    id('shift-'+(state.rows.length-1)).querySelector('input')?.focus();
  });
  id('apply-monday').addEventListener('click',()=>{
    if(blockUnfinishedRepaint())return;
    let plan;
    try{plan=planMondayFill(state,bi?id('fill-week').value:'0');}
    catch(error){plan={message:'Monday shift was not copied. No rows were changed. '+error.message};}
    if(plan.rows){state.rows=plan.rows;update(true);}
    id('fill-note').textContent=plan.message;
    exportMsg(plan.message);
  });
  const openCycleCopy=cycleCopy(store,exportMsg);
  function canCopyIntoEditor(){
    return !dirty&&!busy&&!state.rev&&!unfinishedInputs().length&&!busyFields.some(k=>Boolean(state[k]))&&
      !state.rows.some(r=>[r.in,r.out,r.meal,r.mealStart,r.paidBreak,r.leaveMinutes,r.rate,r.project,r.overnight].some(Boolean));
  }
  id('copy-prior').addEventListener('click',()=>{
    try{
      if(!canCopyIntoEditor())throw new Error('This editor already has entries. They were not replaced; use a blank period to copy.');
      const prev=store.read().filter(x=>x.mode===state.mode&&x.start===addDays(state.start,-count[state.mode])).sort((a,b)=>b.updated.localeCompare(a.updated));
      if(!prev.length)throw new Error('No saved card for the immediately preceding '+typeNames[state.mode].toLowerCase()+' period.');
      const editor=state.id;
      openCycleCopy(prev,copy=>{
        // A newer edit survives even if saving a new independent record was in flight.
        if(state.id!==editor||!canCopyIntoEditor()){exportMsg('The new copy is in My Timesheets. Your open editor was not replaced.');return;}
        countAction('copy');state=copy;loadedSnapshot=structuredClone(copy);address(state);reflect();status('Saved in this browser · revision '+state.rev);exportMsg('Prior worked shifts copied into a new card.');
      },()=>state.id===editor&&canCopyIntoEditor());
    }catch(error){exportMsg(error.message);}
  });
  for(const [button,scenario] of [['example-standard','standard'],['example-overnight','overnight'],['example-biweekly','retail']]){
    id(button).addEventListener('click',async()=>{
      // A fixture opens as a separate card; it does not overwrite the user’s card or auto-save.
      if(dirty)await save();
      if(dirty||busy||unfinishedInputs().length){exportMsg('Preserve the current card first; the fictional example was not loaded.');return;}
      openDays.fill(0);
      countAction('example');state=fictionalCard(state.mode,blankCard(state.mode),scenario);loadedSnapshot=null;address();
      reflect();status('Fictional example · not saved');exportMsg('This is fictional. Edits or Save now create a separate local copy.');
    });
  }
  id('save').addEventListener('click',()=>{dirty=true;syncSaveProtection();void save();});
  id('save-separate').addEventListener('click',()=>{
    if(conflict&&dirty&&!busy)void save(true);
  });
  id('rescue-download').addEventListener('click',()=>{
    try{
      if(!saveFailed||!dirty||unfinishedInputs().length)return;
      const file=editableBackupCopy(state,makeId(),new Date().toISOString());
      saveDownload(file,'timekeeping-editable-copy.json','application/json;charset=utf-8');
      exportMsg('Editable copy download started. Check Downloads. Restore it in My Timesheets as an independent card; this editor is still unsaved.');
    }catch(e){exportMsg('Editable copy did not download: '+e.message);}
  });
  window.addEventListener('storage',async event=>{
    if(!archiveEvent(event)||busy)return;
    try{
      await store.refresh();
      if(busy)return;
      const current=store.read().find(r=>r.id===state.id)??null;
      if(JSON.stringify(current)!==JSON.stringify(loadedSnapshot))status('This card changed in another tab. A new save will not overwrite it; use a download or reopen the saved card.');
    }catch(error){status(error.message);}
  });
  window.addEventListener('pagehide',()=>{if(dirty&&!busy)void save();});
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&dirty&&!busy)void save();});
  id('xlsx').addEventListener('click',()=>{try{saveDownload(filledTimesheetXlsx(state,result),'timesheet-'+state.mode+'-'+state.start+(state.hideRate?'-filled-time-only.xlsx':'-filled.xlsx'),xlsxMime);countReport('excel',exampleCard(state));exportMsg('Excel download started. '+(state.hideRate?'Rates, calculated pay and Notes are omitted. Check your free text before sharing.':'This report contains pay details.'));}catch(e){countReport('failed',exampleCard(state));exportMsg('Excel export did not start: '+e.message);}});
  id('csv').addEventListener('click',()=>{try{saveDownload(createCsv(state,result),'timesheet-'+state.start+'.csv','text/csv;charset=utf-8');countReport('csv',exampleCard(state));exportMsg('CSV download started. Check your browser’s Downloads.');}catch(e){countReport('failed',exampleCard(state));exportMsg('CSV export did not start: '+e.message);}});
  id('print').addEventListener('click',()=>{try{id('print-report').innerHTML=createPrint(state,result);window.print();countReport('print',exampleCard(state));exportMsg('Choose Save as PDF in the print dialog to save locally.');}catch(e){countReport('failed',exampleCard(state));exportMsg('Print did not open: '+e.message);}});
  window.addEventListener('beforeprint',()=>{
    id('print-report').innerHTML=result?.leaveReviews?.length&&!id('leave-reviewed')?.checked
      ?'<h1>Check paid leave before printing</h1><p>Review the highlighted entries in your time card first.</p>'
      :createPrint(state,result);
  });
  window.addEventListener('afterprint',()=>id('print-report').replaceChildren());
  async function putSummaryOnClipboard(summary){
    exportMsg('');
    const generation=shareGeneration;
    try{
      await navigator.clipboard.writeText(summary);
      if(generation===shareGeneration)exportMsg('Summary copied.');
    }catch{
      if(generation!==shareGeneration)return;
      const note=id('export-msg');note.textContent='Clipboard access is unavailable. Select the summary below and copy it manually.';
      const editable=document.createElement('textarea');editable.setAttribute('aria-label','Summary to copy');editable.readOnly=true;editable.value=summary;note.append(editable);editable.select();
    }
  }
  const review=id('pay-copy-review'), preview=id('pay-copy-preview');
  let reviewedSummary=null;
  id('copy-summary').addEventListener('click',()=>{
    if(!result?.valid||!result.lines.length)return;
    const summary=wordReport(state,result);
    const hasPay=result.grossCents!=null;
    if(state.hideRate||(!hasPay&&!state.notes)){void putSummaryOnClipboard(summary);return;}
    const included=hasPay?(state.notes?'estimated pay and notes':'estimated pay'):'notes';
    id('pay-copy-note').textContent='This summary includes '+included+'. Check these details before sharing.';
    id('confirm-pay-copy').textContent='Copy with '+included;
    reviewedSummary=summary;
    preview.value=summary;
    review.showModal();
    id('cancel-pay-copy').focus();
  });
  id('cancel-pay-copy').addEventListener('click',()=>review.close());
  id('confirm-pay-copy').addEventListener('click',()=>{
    if(!review.open||reviewedSummary==null)return;
    const verified=reviewedSummary;
    reviewedSummary=null;
    review.close();
    void putSummaryOnClipboard(verified);
  });
  review.addEventListener('close',()=>{
    // A queued close event from the last preview must not clear a reopened dialog.
    if(review.open)return;
    reviewedSummary=null;
    preview.value='';
    if(document.activeElement===review||document.activeElement===document.body)menu.querySelector('summary').focus();
  });
  id('mail').addEventListener('click',()=>{
    // Never interpolate a card or even its period into a URL handled by a mail app.
    const launch=document.createElement('a');
    launch.href='mailto:?subject=Timesheet';
    launch.hidden=true;
    try{document.body.append(launch);launch.click();}finally{launch.remove();}
    exportMsg('Asked your email app to open a blank draft. No card details were included or sent.');
  });
  reflect();if(loaded.notice)status(loaded.notice);
  const clockForm=id('clockform');
  if(clockForm){
    const answer=id('clock-result');
    let redraw;
    document.addEventListener('formatschange',()=>redraw?.());
    const completed=clockForm.elements.namedItem('completed');
    const paidInput=units(completed,true);
    id('clock-now').addEventListener('click',()=>{
      const now=new Date();
      const start=clockForm.elements.namedItem('start');
      start.value=clockLabel(now.getHours()*60+now.getMinutes());
      start.dispatchEvent(new Event('input',{bubbles:true}));
      redraw=()=>{answer.textContent='Reference time set to '+punch(start.value)+' (device time).';};redraw();
    });
    clockForm.addEventListener('input',()=>{
      redraw=null;
      answer.textContent='';
    });
    clockForm.addEventListener('submit',event=>{
      event.preventDefault();const fields=new FormData(clockForm);
      try{
        let paid;
        try{paid=paidInput.read();}
        catch(error){completed.setAttribute('aria-invalid','true');completed.focus();throw error;}
        const out=clockOut({start:fields.get('start'),targetHours:fields.get('hours'),targetMinutes:fields.get('minutes'),
          completedMinutes:paid,mealMinutes:fields.get('meal')});
        countAction('calculation');
        const hour=Number(out.time.slice(0,2));
        const ampm=(hour%12||12)+out.time.slice(2)+(hour<12?' AM':' PM');
        redraw=()=>{answer.textContent=out.targetMet?'Your paid target is already met by the reference time. No additional time is needed to reach it.':
          'Clock out at '+punch(out.time)+(out.nextDay?' the next day':'')+(clockMode()?'.':' ('+ampm+').')+
          ' Paid work remaining: '+hhmm(out.remainingPaid)+'. Unpaid break time still ahead: '+hhmm(out.remainingMeal)+'.';};redraw();
      }catch(e){redraw=null;answer.textContent=e.message;}
    });

  }
}
export async function startSaved(){
  const store=localTimeStore(), message=id('library-message'),list=id('record-list'),confirm=id('confirm-dialog');
  try{await store.refresh();}catch{/* Render the unavailable archive without allowing destructive actions. */}
  const notify=msg=>message.textContent=msg;
  id('clear-time-pref').addEventListener('click',()=>{
    try{createTimePreference({removeItem:key=>window.localStorage.removeItem(key)}).clear();notify('Saved time settings cleared. Existing cards are unchanged.');}
    catch{notify('Could not clear saved time settings in this browser.');}
  });
  id('clear-rate-pref').addEventListener('click',()=>{
    try{createRatePreference({removeItem:key=>window.localStorage.removeItem(key)}).clear();notify('Saved hourly rate cleared. Existing cards are unchanged.');}
    catch{notify('Could not clear the saved hourly rate in this browser.');}
  });
  id('clear-header-pref').addEventListener('click',()=>{
    try{createHeaderPreference({removeItem:key=>window.localStorage.removeItem(key)}).clear();notify('Saved header details cleared. Existing cards are unchanged.');}
    catch{notify('Could not clear saved header details in this browser.');}
  });

  const migrateButton=id('migrate-storage'), storageLabel=id('storage-label');
  const openCycleCopy=cycleCopy(store,notify);
  // Keep just the last successful deletion in this page's memory. Do not
  // persist deleted private data or replace any newer same-ID record.
  const undo=document.createElement('button');
  undo.id='undo-delete';undo.type='button';undo.className='secondary';undo.hidden=true;
  id('library-message').after(undo);
  let deleted=null;
  function rememberDeletion(bytes,count){
    deleted=bytes;undo.hidden=false;
    undo.textContent='Undo last deletion ('+count+')';
  }
  window.addEventListener('pagehide',()=>{deleted=null;undo.hidden=true;});
  undo.onclick=async()=>{
    const bytes=deleted;
    if(!bytes)return;
    undo.disabled=true;
    try{
      await store.refresh();
      if(bytes!==deleted)return;
      const review=store.previewRestore(bytes);
      if(review.conflicts)throw Error('A different version is now saved. Undo stopped without overwriting any cards.');
      const restored=await store.restore(review);
      if(deleted===bytes){deleted=null;undo.hidden=true;}
      render();notify('Deletion undone. '+restored.added+' restored, '+restored.duplicates+' already present.');
    }catch(e){notify(e.message);}
    finally{undo.disabled=false;}
  };
  const undoNotice=' Undo is available only on this page until you reload, leave or delete again. Keep a private JSON backup for later recovery.';
  const url=c=>(c.mode==='biweekly'?'/biweekly-time-card-calculator/':'/')+'?id='+encodeURIComponent(c.id);
  const owner=c=>[c.employee.trim()||'Unnamed employee',c.company.trim()].filter(Boolean).join(' · ');
  let chosen=null,task=null;
  const clearButton=id('clear-cards'), confirmButton=confirm.querySelector('button[value=confirm]');
  function dialog(title,body,fn,action='Continue'){confirmButton.textContent=action;confirmButton.classList.toggle('danger',action.startsWith('Delete'));id('confirm-title').textContent=title;id('confirm-text').textContent=body;task=fn;confirm.returnValue='cancel';confirm.showModal();}
  confirm.addEventListener('cancel',()=>{task=null;});
  confirm.querySelector('form').addEventListener('submit',async event=>{
    event.preventDefault();
    const confirmed=event.submitter?.value==='confirm',callback=task;
    task=null;confirm.close(confirmed?'confirm':'cancel');
    if(!confirmed||!callback)return;
    try{await callback();render();id('archive-title')?.focus();}catch(e){notify(e.message);}
  });
  const trends=id('trends'),bars=id('trend-body');
  function compare(){
    bars.replaceChildren();
    if(!trends.open)return;
    for(const mode of ['daily','weekly','biweekly']){
      const series=[];
      for(const card of store.read().filter(c=>c.mode===mode).sort((a,b)=>b.start.localeCompare(a.start)||b.updated.localeCompare(a.updated))){
        try{
          const result=calculateStoredTimecard(card);
          if(result.valid&&result.totalMinutes)series.push({card,minutes:result.totalMinutes});
        }catch{continue;}
        if(series.length===8)break;
      }
      if(!series.length)continue;
      const heading=document.createElement('h3');
      heading.textContent=typeNames[mode];bars.append(heading);
      const peak=Math.max(...series.map(s=>s.minutes));
      for(const {card,minutes} of series.reverse()){
        const link=document.createElement('a'),bar=document.createElement('meter');
        link.href=url(card);link.textContent=dateLabel(card.start)+' · '+hhmm(minutes)+' · '+owner(card);
        bar.max=peak;bar.value=minutes;bar.setAttribute('aria-hidden','true');
        link.append(bar);bars.append(link);
      }
    }
    if(!bars.childElementCount)bars.textContent='Save a complete card with worked hours to compare periods.';
  }
  trends.ontoggle=()=>{try{compare();}catch{bars.textContent='Saved hours unavailable.';}};
  const filters=document.createElement('div');
  filters.className='fields';
  filters.innerHTML='<label>Employee, company, project or date<input type="search" id="history-search" placeholder="Name or YYYY-MM-DD"></label><label>Period includes<input type="date" id="history-date"></label><button class="secondary" type="button">Reset filters</button><small role="status"></small>';
  list.before(filters);
  filters.oninput=render;
  filters.querySelector('button').onclick=()=>{for(const x of filters.querySelectorAll('input'))x.value='';hints(filters);render();};
  function render(){
    try{
      bars.replaceChildren();
      const data=store.read().slice().sort((a,b)=>b.start.localeCompare(a.start)||b.updated.localeCompare(a.updated));
      compare();
      clearButton.disabled=!data.length;
      const migrated=store.isMigrated();
      migrateButton.hidden=migrated;
      storageLabel.textContent=migrated?'Local database (IndexedDB)':'Browser-local storage';
      const q=id('history-search').value.trim().toLowerCase(),date=id('history-date').value;
      const matches=data.filter(c=>(!date||c.start<=date&&addDays(c.start,count[c.mode]-1)>=date)&&
        [c.employee,c.company,c.start,dateLabel(c.start),...c.rows.flatMap(r=>[r.date,r.project])].some(x=>String(x||'').toLowerCase().includes(q)));
      filters.querySelector('small').textContent=matches.length+' of '+data.length+' cards · Filters only affect this list. Backup and Clear all use the full archive.';
      list.innerHTML=data.length&&!matches.length?'<p class="archive-empty">No matching cards. Try a shorter search or clear your filters.</p>':data.length?matches.map(c=>'<article class="saved-row"><a href="'+esc(url(c))+'">'+esc(typeNames[c.mode]+' · '+dateLabel(c.start)+' · '+owner(c))+'</a><p>'+esc('Revision '+c.rev+' · saved '+dateLabel(c.updated.slice(0,10)))+'</p><div class="actions"><button class="secondary" data-copy="'+esc(c.id)+'" type="button">Copy to next period</button><button class="secondary" data-delete="'+esc(c.id)+'" type="button">Delete…</button></div></article>').join(''):'<div class="archive-empty"><h3>No local cards yet.</h3><p>Save a card in this browser or choose a JSON backup above to restore one.</p><a href="/" class="btn">Create a time card.</a></div>';
    }catch(e){clearButton.disabled=true;migrateButton.hidden=true;storageLabel.textContent='Storage unavailable';list.textContent='Could not read your browser’s data. '+e.message+' If this archive was saved in a newer build, try Download JSON backup; do not clear site data.';}
  }
  document.addEventListener('formatschange',render);
  list.addEventListener('click',event=>{
    const remove=event.target.closest('[data-delete]')?.dataset.delete, copy=event.target.closest('[data-copy]')?.dataset.copy;
    if(!remove&&!copy)return;
    try{
      const card=store.read().find(c=>c.id===(remove||copy));if(!card)throw new Error('This card changed. Refresh the list.');
      if(remove)dialog('Delete this local time card?','Remove '+typeNames[card.mode]+' starting '+card.start+' for '+owner(card)+' from this browser.'+undoNotice,async()=>{
        const bytes=portablePayload([card]);
        await store.remove(card);rememberDeletion(bytes,1);notify('Card removed from this browser.'+undoNotice);
      },'Delete card');
      else openCycleCopy(card,saved=>{location.href=url(saved);});
    }catch(e){notify(e.message);}
  });
  migrateButton.addEventListener('click',()=>{
    try{
      const review=store.previewMigration();
      dialog('Upgrade local storage?', 'Move '+review.count+' saved card(s) to IndexedDB on this device. Download a private JSON backup before upgrading. The original data is kept until the new archive is verified. Older open tabs may need to be refreshed.',async()=>{
        const count=await store.migrate(review);
        notify('Storage upgraded: '+count+' saved card(s) verified. Your data remains on this device.');
      },'Upgrade storage');
    }catch(error){notify(error.message);}
  });
  clearButton.addEventListener('click',()=>{
    try{
      const review=store.previewClear();
      if(!review.count){render();return;}
      const bytes=store.backup();
      dialog('Delete all saved time cards?', 'Remove '+review.count+' saved card(s) from this browser. Unsaved edits in other tabs are not deleted.'+undoNotice,async()=>{
        const removed=await store.clear(review);
        rememberDeletion(bytes,removed);notify(removed+' saved card(s) removed from this browser.'+undoNotice);
      },'Delete all '+review.count+' cards');
    }catch(e){notify(e.message);}
  });
  id('backup').addEventListener('click',async()=>{try{await store.refresh();saveDownload(store.backup(),'timekeeping-backup.json','application/json;charset=utf-8');notify('JSON backup download started. It may contain your own pay rates and notes; keep it private.');}catch(e){
    try{
      const raw=await unmodifiedV2Recovery(window.localStorage,navigator.locks,indexedLedger(browserIndexedDB()));
      if(raw!==null){
        saveDownload(raw,'timekeeping-original-v2-recovery.json','application/json;charset=utf-8');
        notify('Original V2 archive download started. This recovery export did not edit it. Keep it private; on a V2-compatible build, choose Review restore. Do not clear site data.');
        return;
      }
    }catch{/* Preserve the primary failure if storage cannot supply a backup. */}
    notify('Backup export did not start: '+e.message);
  }});
  const restoreButton=id('restore-button'), restoreFile=id('restore-file');
  restoreFile.addEventListener('change',()=>{
    chosen=restoreFile.files?.[0]||null;restoreButton.disabled=!chosen;
  });
  restoreButton.addEventListener('click',async()=>{
    const file=chosen;
    if(!file)return;
    restoreButton.disabled=true;
    try{
      if(file.size>2*1024*1024)throw new Error('The JSON backup exceeds 2 MiB. Existing cards were not changed.');
      const incoming=await file.text();
      await store.refresh();
      if(file!==chosen)return;
      const review=store.previewRestore(incoming);
      const details='New cards to add: '+review.added+'. Already present: '+review.duplicates+
        '. Conflicting cards left unchanged: '+review.conflicts+'. Existing cards to overwrite: 0.';
      dialog('Restore items from this backup?',details,async()=>{
        const x=await store.restore(review);
        notify('Restore complete: '+x.added+' added, '+x.duplicates+' already present, '+x.conflicts+' differing copies left unchanged.');
        if(file===chosen){restoreFile.value='';chosen=null;restoreButton.disabled=true;}
      });
    }catch(e){if(file===chosen)notify(e.message);}
    finally{if(file===chosen)restoreButton.disabled=false;}
  });
  async function refreshArchive(){try{await store.refresh();}catch{}render();}
  window.addEventListener('storage',event=>{if(archiveEvent(event))void refreshArchive();});
  window.addEventListener('focus',refreshArchive);render();
}
