import {punch,dateLabel} from './display.mjs';
import {WEEK,clock,dayNumber,isoDay,timecard,previewDayWindow,hhmm,money,NonexistentWeekAnchorError,PolicyAnchorOccurrenceError} from './core/time.mjs';

const rowKeys=['breakRanges','date','kind','in','out','startFold','endFold','overnight','meal','mealStart','mealFold','paidBreak','leaveMinutes','rate'];
const malformed=(message)=>{throw new RangeError(message);};
class PreviewFieldError extends RangeError {
  constructor(field,message){super(message);this.field=field;}
}
function validateField(field,label,parse,value){
  try{return parse(value);}catch(error){
    if(!(error instanceof RangeError))throw error;
    throw new PreviewFieldError(field,label+': '+error.message);
  }
}

export function biweeklyPreviewModel(source, controls){
  if(source?.mode!=='biweekly'||source.timeMode!=='elapsed')
    malformed('Use a Biweekly card already set to Elapsed time. This preview does not change that setting.');
  // Keep the established incomplete-row behavior, including a project-only entry,
  // without carrying any project text, names, signatures or notes into the preview.
  const rows=source.rows.map(row=>({
    ...Object.fromEntries(rowKeys.map(k=>[k,row[k]])),project:row.project?'set':''
  }));
  validateField('anchorDate','Workweek start date',dayNumber,controls.anchorDate);
  validateField('anchorTime','Local start time',clock,controls.anchorTime);
  const start=validateField('from','View from',dayNumber,controls.from);
  const end=validateField('through','View through',dayNumber,controls.through);
  const recordedStart=dayNumber(source.start), recordedEnd=recordedStart+13;
  if(end<start||end-start>=31)throw new PreviewFieldError('through','Choose an ordered viewing range of 1 to 31 calendar days.');
  if(controls.payday)validateField('payday','Pay date label',dayNumber,controls.payday);
  const zone=source.zone, federal=source.federalOvertime===true;
  const anchor={date:controls.anchorDate,time:controls.anchorTime,zone,occurrence:controls.occurrence||undefined};
  const view=previewDayWindow(start,end,zone);
  let recorded;
  try{recorded=previewDayWindow(recordedStart,recordedEnd,zone);}catch{/* Retain qualifications when the boundary cannot be converted. */}
  let base;
  try{
    base=timecard(rows,{weekStart:source.start,mode:'elapsed',zone,federalOvertime:federal,periodDays:14,policyAnchor:anchor,timeOnly:source.hideRate===true});
  }catch(error){
    if(error instanceof PolicyAnchorOccurrenceError)throw new PreviewFieldError('occurrence',error.message);
    if(error instanceof NonexistentWeekAnchorError)throw new PreviewFieldError('anchorTime',error.message);
    throw error;
  }
  if(!base.valid)malformed('Some recorded shifts cannot be used for this workweek preview. Check the shift details and unpaid meal placement.');
  const visible=base.weeks.filter(w=>w.starts<view.to&&w.starts+WEEK>view.from);
  return {
    zone, federal, anchor, payday:controls.payday||'', from:controls.from, through:controls.through,
    recordedFrom:source.start, recordedThrough:isoDay(recordedEnd),
    outsideRecordedRange:!recorded||view.from<recorded.from||view.to>recorded.to,
    weeks:visible.map(w=>({
      date:w.startDate,time:w.startClock,worked:w.worked,leave:w.leave,
      ...(federal?{overtime:w.overtime}:{}),
      ...(source.hideRate===true?{}:{gross:w.gross}),
      partial:!recorded||w.starts<recorded.from||w.starts+WEEK>recorded.to,
    })),
  };
}

export function mountBiweeklyPreview(panel,getSource){
  if(!panel)return null;
  const find=part=>panel.querySelector('[data-week-preview="'+part+'"]');
  const controls=['anchorDate','anchorTime','occurrence','from','through','payday'];
  const result=find('output'), status=find('status'), sourceZone=find('zone'), errorText=find('fieldError'), node=panel.ownerDocument;
  let invalid;
  function clear(message=''){
    if(invalid){
      for(const [attribute,oldValue] of invalid.prior){
        if(oldValue===null)invalid.target.removeAttribute(attribute);
        else invalid.target.setAttribute(attribute,oldValue);
      }
      invalid=null;
    }
    errorText.hidden=true;
    errorText.textContent='';
    result.replaceChildren();
    status.textContent=message;
  }
  function change(){
    clear('Preview cleared. Select Preview workweeks to calculate again.');
  }
  function draw(){
    clear();
    try {
      const model=biweeklyPreviewModel(getSource(),Object.fromEntries(controls.map(k=>[k,find(k).value])));
      const el=(tag,label)=>{
        const child=node.createElement(tag);child.textContent=label;return child;
      };
      result.append(el('p','Recorded dates: '+dateLabel(model.recordedFrom)+' through '+dateLabel(model.recordedThrough)+' ('+model.zone+').'));
      result.append(el('p','Fixed anchor: '+dateLabel(model.anchor.date)+' '+punch(model.anchor.time)+' ('+model.zone+
        (model.anchor.occurrence?', '+(model.anchor.occurrence==='later'?'second':'first')+' occurrence':'')+').'));
      result.append(el('p','Viewing '+dateLabel(model.from)+' through '+dateLabel(model.through)+
        (model.payday?'. Pay date label: '+dateLabel(model.payday):'')+'. Each result uses the whole workweek, not just days in the viewing range.'));
      if(model.outsideRecordedRange)result.append(el('p','This viewing range includes time outside recorded dates. Unrecorded hours are unknown, not zero.'));
      if(!model.federal)result.append(el('p','The existing overtime estimate is off; no overtime estimate is shown here.'));
      if(!model.weeks.length){
        result.append(el('p','No recorded workweek with entered shifts overlaps this viewing range.'));
      }else{
        const list=el('ul','');
        for(const w of model.weeks)list.append(el('li','Workweek starts '+dateLabel(w.date)+' '+punch(w.time)+
          ' · worked '+hhmm(w.worked)+(w.leave?' · paid non-worked '+hhmm(w.leave):'')+
          (Object.hasOwn(w,'overtime')?' · overtime estimate '+hhmm(w.overtime):'')+
          (Object.hasOwn(w,'gross')?' · gross estimate '+money(w.gross):'')+
          (w.partial?' · partial workweek: time outside recorded dates is unknown.':'')));
        result.append(list);
      }
      status.textContent='Preview updated from entries open in this tab. The time card and its exports have not changed.';
    } catch(err){
      if(err instanceof PreviewFieldError){
        const target=find(err.field);
        const attributes=['aria-invalid','aria-describedby'];
        invalid={target,prior:attributes.map(a=>[a,target.getAttribute(a)])};
        errorText.textContent=err.message;
        errorText.hidden=false;
        target.setAttribute('aria-invalid','true');
        const described=(target.getAttribute('aria-describedby')||'').split(/\s+/).filter(Boolean);
        target.setAttribute('aria-describedby',[...new Set([...described,errorText.id])].join(' '));
        target.focus();
      }else clear(err instanceof RangeError?err.message:'Preview unavailable. The time card has not changed.');
    }
  }
  node.addEventListener?.('formatschange',()=>{if(result.childNodes.length)draw();});
  find('run').addEventListener('click',draw);
  find('clear').addEventListener('click',()=>{
    for(const key of controls)find(key).value='';
    clear('Preview cleared.');find('anchorDate').focus();
  });
  panel.addEventListener('input',change);
  panel.addEventListener('change',change);
  panel.hidden=false;
  return {sourceChanged(zone){
    sourceZone.textContent=zone;
    if(invalid||result.childNodes.length||status.textContent)clear('Time card changed. Recalculate the preview to use the current entries.');
  }};
}

// A preview is read-only. Only these explicitly labeled actions change the saved rule.
export function mountSavedWorkweek(panel,getSource,applyRule,confirmRule){
  const find=part=>panel?.querySelector('[data-week-preview="'+part+'"]');
  const apply=find('apply-rule'),remove=find('remove-rule'),notice=find('rule-status');
  if(!apply||!remove||!notice)return null;
  const current=()=>getSource();
  let saving=false;
  const disableButtons=source=>{apply.disabled=saving||source.timeMode!=='elapsed';remove.disabled=saving||!source.workweek;};
  async function updateRule(replacement){
    if(saving)return;
    try{
      const source=current();
      if(source.mode!=='biweekly'||source.timeMode!=='elapsed')throw new RangeError('Set this Biweekly card to Elapsed time first.');
      const raw=replacement?Object.fromEntries(['anchorDate','anchorTime','occurrence','payday'].map(k=>[k,find(k).value])):null;
      let rule=null;
      if(raw){
        const report=biweeklyPreviewModel(source,{...raw,from:source.start,through:isoDay(dayNumber(source.start)+13)});
        rule={anchor:{...report.anchor},payday:report.payday};if(rule.anchor.occurrence===undefined)delete rule.anchor.occurrence;
      }else if(!source.workweek)return;
      const prompt=rule?'Use this fixed workweek for this card’s saved estimates and exports? Existing punches and period dates will not move.':'Remove the saved workweek rule and return this card to its period-based estimate?';
      if(!confirmRule(prompt)){notice.textContent='No change to the saved workweek.';return;}
      saving=true;disableButtons(source);
      notice.textContent=rule?'Saving this fixed workweek…':'Saving the removal of this fixed workweek…';
      const saved=await applyRule(rule);
      notice.textContent=!saved?'The workweek change was not saved. The previous estimate is still active. Check the card’s save status.':
        rule?'Fixed workweek saved. It now applies to this card’s estimates and exports.':'Fixed workweek removed and saved. The card is using its period-based estimate.';
    }catch(error){notice.textContent=error instanceof RangeError?error.message:'Workweek settings were not changed.';}
    finally{if(saving){saving=false;try{disableButtons(current());}catch{disableButtons({});}}}
  }
  apply.addEventListener('click',()=>updateRule(true));
  remove.addEventListener('click',()=>updateRule(false));
  // Populate restored settings when switching cards, never overwrite pending edits
  // to the preview merely because another shift was typed.
  let key;
  return {sourceChanged(source){
    const next=JSON.stringify([source.id,source.timeMode,source.zone,source.workweek??null]);
    disableButtons(source);
    if(key===next)return;
    key=next;
    const rule=source.workweek;
    for(const [control,v] of Object.entries({anchorDate:rule?.anchor.date,anchorTime:rule?.anchor.time,occurrence:rule?.anchor.occurrence,payday:rule?.payday}))find(control).value=v??'';
    if(!saving)notice.textContent=rule?'A fixed workweek is active for this card’s estimates and exports.':'No saved fixed workweek; the preview does not change estimates or exports.';
  }};
}
