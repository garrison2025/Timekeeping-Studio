import assert from 'node:assert/strict';
import test from 'node:test';
import {biweeklyPreviewModel,mountBiweeklyPreview,mountSavedWorkweek} from '../src/biweekly-preview.mjs';
import {dayNumber,previewDayWindow,timecard} from '../src/core/time.mjs';
import {createCsv} from '../src/workbench.mjs';

const make=()=>({
  mode:'biweekly', timeMode:'elapsed',zone:'America/New_York',start:'2026-12-09',weekAt:'06:00',
  hideRate:false,federalOvertime:true,employee:'unexportable name',notes:'PRIVATE free-text',
  rows:[
    {date:'2026-12-09',in:'06:00',out:'14:00',rate:'20.00',project:'private project'},
    {date:'2026-12-15',in:'05:30',out:'07:00',rate:'30.00'},
    {date:'2026-12-16',kind:'leave',leaveMinutes:'60',rate:'18.00'},
  ],
});
const options={anchorDate:'2026-12-08',anchorTime:'06:00',occurrence:'',from:'2026-12-08',through:'2026-12-21',payday:'2026-12-24'};

test('the selected view filters whole groups, never punches, recorded bounds or actual wage calculation',()=>{
  const card=make(), original=structuredClone(card);
  const full=biweeklyPreviewModel(card,options), narrow=biweeklyPreviewModel(card,{...options,from:'2026-12-16',through:'2026-12-16',payday:'2026-12-31'});
  assert.deepEqual(full.weeks.map(w=>[w.date,w.worked,w.leave,w.gross,w.partial]),[
    ['2026-12-08',510,0,17500,true], ['2026-12-15',60,60,4800,false]]);
  assert.deepEqual(narrow.weeks,[full.weeks[1]]);
  assert.equal(narrow.outsideRecordedRange,false);
  assert.equal(full.outsideRecordedRange,true);
  assert.equal(narrow.payday,'2026-12-31');
  assert.deepEqual(card,original);
  assert.equal(full.recordedFrom,'2026-12-09');
  assert.equal(full.recordedThrough,'2026-12-22');
  const after=biweeklyPreviewModel(card,{...options,from:'2027-01-01',through:'2027-01-07'});
  assert.deepEqual(after.weeks,[]);
  assert.equal(after.outsideRecordedRange,true);
});
test('same original calculation after preview, privacy, explicit mode and valid date/anchor error boundaries',()=>{
  const card=make(), liveOpts={weekStart:card.start,weekAt:card.weekAt,mode:card.timeMode,zone:card.zone,federalOvertime:true,periodDays:14};
  const before=timecard(card.rows,liveOpts);
  card.hideRate=true;
  const result=biweeklyPreviewModel(card,options);
  for(const week of result.weeks)assert.equal(Object.hasOwn(week,'gross'),false);
  assert.doesNotMatch(JSON.stringify(result),/unexportable|private project|free-text|17500/);
  const off=biweeklyPreviewModel({...card,federalOvertime:false},options);
  assert.equal(off.weeks[0].partial,true);
  assert.equal(Object.hasOwn(off.weeks[0],'overtime'),false);
  assert.deepEqual(timecard(card.rows,liveOpts),before);
  assert.throws(()=>biweeklyPreviewModel({...card,timeMode:'wall'},options),/already set to Elapsed/);
  assert.throws(()=>biweeklyPreviewModel(card,{...options,occurrence:'later'}),/only once/);
  assert.throws(()=>biweeklyPreviewModel(card,{...options,anchorDate:'2026-03-08',anchorTime:'02:30'}),/does not exist/);
  assert.throws(()=>biweeklyPreviewModel(card,{...options,from:'2026-12-31'}),/ordered viewing range/);
  assert.throws(()=>biweeklyPreviewModel(card,{...options,payday:'2026-02-30'}),/valid calendar date/);
  const broken={...card,rows:[{date:'2026-12-09',project:'not a blank row'}]};
  assert.throws(()=>biweeklyPreviewModel(broken,options),/Some recorded shifts/);
  const unpaid={...card,rows:[{date:'2026-12-15',in:'05:30',out:'07:00',meal:'15',rate:'30.00'}]};
  assert.throws(()=>biweeklyPreviewModel(unpaid,options),/meal placement/);
});

class Element extends EventTarget {
  constructor(){super();this.textContent='';this.value='';this.childNodes=[];this.focused=false;this.attributes=new Map();this.hidden=false;this.id='';}
  append(...children){this.childNodes.push(...children);}
  replaceChildren(){this.childNodes=[];}
  focus(){this.focused=true;}
  getAttribute(k){return this.attributes.get(k)??null;}
  setAttribute(k,v){this.attributes.set(k,v);}
  removeAttribute(k){this.attributes.delete(k);}
  lines(){return [this.textContent,...this.childNodes.flatMap(x=>x.lines())].filter(Boolean).join('\n');}
}
test('real candidate event wiring: explicit action, stale clearing, invalid/clear/retry and hidden pay',()=>{
  let card=make();
  const read=Object.freeze(structuredClone(card));
  const nodes=new Map(Object.keys({...options,run:'',clear:'',status:'',output:'',zone:'',fieldError:''}).map(k=>[k,new Element()]));
  const panel=Object.assign(new Element(),{hidden:true, ownerDocument:{createElement:()=>new Element()},
    querySelector:s=>nodes.get(s.match(/"([^"]+)"/)[1])});
  const get=k=>nodes.get(k), click=k=>get(k).dispatchEvent(new Event('click')), fill=controls=>{
    for(const [k,v] of Object.entries(controls))get(k).value=v;
    panel.dispatchEvent(new Event('input'));
  };
  get('fieldError').id='independent-week-field-error';
  const preview=mountBiweeklyPreview(panel,()=>card);
  assert.equal(panel.hidden,false);
  assert.equal(mountBiweeklyPreview(null,()=>{throw Error('unexpected read');}),null);
  preview.sourceChanged(card.zone);
  assert.equal(get('zone').textContent,card.zone);
  fill(options);
  assert.equal(get('output').lines(),'');
  click('run');
  assert.match(get('output').lines(),/Dec|2026-12-08/);
  assert.match(get('output').lines(),/worked 8:30.*gross estimate \$175\.00.*partial workweek/);
  assert.match(get('output').lines(),/2026-12-24/);
  fill({payday:'2026-12-28'});
  assert.equal(get('output').lines(),'');
  click('run');
  assert.match(get('output').lines(),/2026-12-28/);
  assert.match(get('output').lines(),/\$175\.00/);
  card={...card,hideRate:true};
  preview.sourceChanged(card.zone);
  assert.equal(get('output').lines(),'');
  click('run');
  assert.doesNotMatch(get('output').lines(),/\$|gross estimate|private/);
  fill({anchorTime:'99:99'});
  click('run');
  assert.equal(get('output').lines(),'');
  assert.match(get('fieldError').textContent,/real 24-hour time/);
  assert.equal(get('status').textContent,'');
  assert.equal(get('anchorTime').getAttribute('aria-invalid'),'true');
  assert.equal(get('anchorTime').getAttribute('aria-describedby'),'independent-week-field-error');
  assert.equal(get('anchorTime').focused,true);
  fill({anchorTime:'06:00'});
  assert.equal(get('anchorTime').getAttribute('aria-invalid'),null);
  assert.equal(get('anchorTime').getAttribute('aria-describedby'),null);
  assert.equal(get('fieldError').hidden,true);
  click('run');
  assert.match(get('output').lines(),/8:30/);
  click('clear');
  assert.equal(get('output').lines(),'');
  assert.equal(get('anchorDate').value,'');
  assert.equal(get('anchorDate').focused,true);
  assert.deepEqual({...card,hideRate:false},read);
});

test('errors focus only the affected control, preserve existing descriptions and leave source issues unmarked',()=>{
  let card=make(),active=null;
  const names=['anchorDate','anchorTime','occurrence','from','through','payday','zone','run','clear','fieldError','output','status'];
  const nodes=Object.fromEntries(names.map(k=>[k,Object.assign(new Element(),{focus(){active=k;}})]));
  nodes.fieldError.id='independent-week-field-error';
  const panel=Object.assign(new Element(),{ownerDocument:{createElement:()=>new Element()},
    querySelector:selector=>nodes[selector.match(/"([^"]+)"/)[1]]});
  const api=mountBiweeklyPreview(panel,()=>card);
  const update=(values)=>{for(const [k,v] of Object.entries(values))nodes[k].value=v;panel.dispatchEvent(new Event('input'));};
  const press=k=>{nodes[k].focus();nodes[k].dispatchEvent(new Event('click'));};
  const check=(k,message)=>{
    press('run');
    assert.equal(active,k);
    for(const f of names)assert.equal(nodes[f].getAttribute('aria-invalid'),f===k?'true':null);
    assert.equal(nodes.fieldError.hidden,false);
    assert.match(nodes.fieldError.textContent,message);
    assert.equal(nodes.status.textContent,'');
    assert.equal(nodes.output.childNodes.length,0);
  };
  update({...options,anchorDate:''});check('anchorDate',/Workweek start date/);
  update({...options,through:'2026-12-01'});check('through',/ordered viewing range/);
  update({...options,payday:'2026-02-30'});check('payday',/Pay date label/);
  update({...options,anchorDate:'2026-03-08',anchorTime:'02:30'});check('anchorTime',/does not exist/);
  nodes.occurrence.setAttribute('aria-describedby','existing-hint');
  update({...options,anchorDate:'2026-11-01',anchorTime:'01:30',occurrence:''});
  check('occurrence',/first or second/);
  assert.equal(nodes.occurrence.getAttribute('aria-describedby'),'existing-hint independent-week-field-error');
  update({occurrence:'later'});
  assert.equal(nodes.occurrence.getAttribute('aria-invalid'),null);
  assert.equal(nodes.occurrence.getAttribute('aria-describedby'),'existing-hint');
  assert.equal(nodes.fieldError.hidden,true);
  press('run');
  assert.match(nodes.status.textContent,/Preview updated/);
  assert.equal(active,'run');
  update({...options,anchorDate:''});check('anchorDate',/Workweek start date/);
  api.sourceChanged(card.zone);
  assert.equal(nodes.anchorDate.getAttribute('aria-invalid'),null);
  assert.equal(nodes.fieldError.hidden,true);
  card={...card,timeMode:'wall'};
  update(options);press('run');
  assert.equal(active,'run');
  assert.equal(nodes.fieldError.hidden,true);
  assert.match(nodes.status.textContent,/already set to Elapsed/);
  press('clear');assert.equal(active,'anchorDate');assert.equal(nodes.anchorDate.value,'');
});

test('date-only preview includes time after a skipped midnight but an explicit missing anchor still fails',()=>{
 const date='2026-09-06',zone='America/Santiago',day=dayNumber(date);
 const window=previewDayWindow(day,day,zone);
 assert.equal(window.to-window.from,23*60);
 const source={...make(),start:'2026-09-01',zone,hideRate:true,federalOvertime:false,
   rows:[{date,in:'09:00',out:'17:00',meal:'0'}]};
 const before=structuredClone(source);
 const narrow={...options,anchorDate:'2026-09-01',anchorTime:'06:00',from:date,through:date};
 const view=biweeklyPreviewModel(source,narrow);
 assert.equal(view.outsideRecordedRange,false);
 assert.deepEqual(view.weeks,[{date:'2026-09-01',time:'06:00',worked:480,leave:0,partial:false}]);
 assert.deepEqual(source,before);
 assert.throws(()=>biweeklyPreviewModel(source,{...narrow,anchorDate:date,anchorTime:'00:00'}),/fixed workweek start time does not exist/i);
});
test('date-only window spanning a completely skipped local date counts only real days',()=>{
 const skipped=dayNumber('2011-12-30'),zone='Pacific/Apia';
 assert.throws(()=>previewDayWindow(skipped,skipped,zone),/valid elapsed range/);
 const view=previewDayWindow(skipped-1,skipped+1,zone);
 assert.equal(view.to-view.from,2*24*60);
});


test('independent anchor can produce real overtime while official CSV remains the original estimate',()=>{
  const card=Object.freeze({mode:'biweekly',timeMode:'elapsed',zone:'America/New_York',start:'2026-12-01',
    weekAt:'00:00',federalOvertime:true,hideRate:false,rows:Object.freeze(
      ['2026-12-05','2026-12-06','2026-12-07','2026-12-08','2026-12-09'].map(date=>
        Object.freeze({date,in:'09:00',out:'18:00',meal:'0',rate:'20.00'})))});
  const live={weekStart:card.start,weekAt:card.weekAt,mode:card.timeMode,zone:card.zone,periodDays:14,federalOvertime:true};
  const before=timecard(card.rows,live), official=createCsv(card,before);
  assert.deepEqual(before.weeks.map(w=>[w.worked,w.overtime,w.gross]),[[1620,0,54000],[1080,0,36000]]);
  assert.match(official,/"Estimated gross USD","\$900\.00"/);
  const controls={anchorDate:'2026-12-05',anchorTime:'00:00',from:'2026-12-05',through:'2026-12-08',payday:'2026-12-23'};
  const hypothetical=biweeklyPreviewModel(card,controls);
  assert.deepEqual(hypothetical.weeks,[{date:'2026-12-05',time:'00:00',worked:2700,leave:0,overtime:300,gross:95000,partial:false}]);
  assert.equal(hypothetical.outsideRecordedRange,false);
  assert.deepEqual(biweeklyPreviewModel(card,{...controls,payday:'2026-12-24'}).weeks,hypothetical.weeks);
  assert.equal(biweeklyPreviewModel(card,{...controls,from:'2026-11-30',through:'2026-12-25'}).outsideRecordedRange,true);
  const after=timecard(card.rows,live);
  assert.deepEqual(after,before);
  assert.equal(createCsv(card,after),official);
  assert.doesNotMatch(official,/\$950\.00/);
});

test('confirmed workweek UI waits for durable commit and keeps failed changes reversible',async()=>{
 class Node extends EventTarget{constructor(){super();this.value='';this.textContent='';this.disabled=false;}}
 const nodes=new Map(['apply-rule','remove-rule','rule-status','anchorDate','anchorTime','occurrence','payday'].map(k=>[k,new Node()]));
 const get=k=>nodes.get(k);
 const panel={querySelector:s=>get(s.match(/"([^"]+)"/)[1])};
 const options={anchorDate:'2026-12-09',anchorTime:'06:00',occurrence:'',payday:'2026-12-24'};
 let card=make(), confirm=false,next,calls=0;
 const ui=mountSavedWorkweek(panel,()=>card,rule=>{
   calls++;
   return new Promise(r=>next=success=>{
    if(success){card={...card};if(rule)card.workweek=rule;else delete card.workweek;ui.sourceChanged(card);}
    r(success);
   });
 },()=>confirm);
 ui.sourceChanged(card);
 for(const [k,v] of Object.entries(options))get(k).value=v;
 const click=k=>get(k).dispatchEvent(new Event('click'));
 click('apply-rule');
 assert.equal(calls,0);
 assert.match(get('rule-status').textContent,/No change/);
 confirm=true;
 click('apply-rule');
 assert.equal(calls,1);assert.equal(card.workweek,undefined);
 assert.match(get('rule-status').textContent,/^Saving this fixed workweek/);
 assert.equal(get('apply-rule').disabled,true);assert.equal(get('remove-rule').disabled,true);
 click('apply-rule');assert.equal(calls,1);
 next(true);await Promise.resolve();
 assert.equal(card.workweek.payday,'2026-12-24');
 assert.match(get('rule-status').textContent,/^Fixed workweek saved/);
 assert.equal(get('remove-rule').disabled,false);
 click('remove-rule');
 assert.equal(card.workweek.payday,'2026-12-24');
 assert.match(get('rule-status').textContent,/Saving the removal/);
 next(false);await Promise.resolve();
 assert.equal(card.workweek.payday,'2026-12-24');
 assert.match(get('rule-status').textContent,/previous estimate is still active/);
 assert.equal(get('remove-rule').disabled,false);
 click('remove-rule');next(true);await Promise.resolve();
 assert.equal(card.workweek,undefined);
 assert.match(get('rule-status').textContent,/removed and saved/);
 assert.equal(get('remove-rule').disabled,true);
});
