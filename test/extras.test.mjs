import test from 'node:test';
import assert from 'node:assert/strict';
import {durationMinutes,projects,simulate,splitBreaks} from '../src/core/extras.mjs';
import {weeklyPlan} from '../src/core/planning.mjs';
import {punch} from '../src/display.mjs';
import {calculateStoredTimecard} from '../src/core/time.mjs';
import {ptoProjection} from '../src/core/forms.mjs';

test('explicit units and clock format never reformat durations',()=>{
  assert.equal(durationMinutes('32','hours'),1920);
  assert.equal(durationMinutes('32','minutes'),32);
  assert.equal(durationMinutes('32.25','decimal'),1935);
  assert.throws(()=>durationMinutes('32.01','decimal'));
  assert.match(weeklyPlan({worked:'32:00',target:'40:00',start:'09:30',meal:'0'},s=>punch(s,'12'))[0],/8:00 left · 5:30 PM/);
});
test('direct credits preserve caps and extra payday policy',()=>{
  const p={hireDate:'2025-01-01',balanceDate:'2026-12-31',balance:'0',projectDate:'2027-01-31',nextPayDate:'2027-01-01',frequency:'biweekly',accrualBasis:'period',perPeriod:'4.62',extraPay:'credit'};
  assert.equal(ptoProjection(p).hundredths,1386);
  assert.equal(ptoProjection({...p,max:'10'}).hundredths,1000);
  const end={...p,projectDate:'2027-12-31'};
  assert.equal(ptoProjection(end).hundredths,27*462);
  assert.equal(ptoProjection({...end,extraPay:'skip'}).hundredths,26*462);
});
test('split across midnight, preserve client, prevent duplicate meals and hide pay',()=>{
  const date='2026-12-21';
  const c={mode:'weekly',start:date,showProject:true,rows:[{kind:'work',date,in:'22:00',out:'06:30',meal:'30',rate:'20',project:'Alpha'}]};
  const {rows,total}=splitBreaks(c,0,[['23:45','00:15'],['03:00','03:15']]);
  assert.equal(total,45);assert.equal(rows[1].date,'2026-12-22');
  assert.throws(()=>splitBreaks(c,0,[['23:45','00:15'],['00:10','01:00']]));
  const result=calculateStoredTimecard({...c,rows});
  assert.equal(result.totalMinutes,465);
  assert.deepEqual(projects({...c,rows},result),[{name:'Alpha',minutes:465,baseCents:15500,premiumCents:0}]);
  assert.equal(projects({...c,rows,hideRate:true},result)[0].baseCents,null);
});
test('isolated custom premium only applies to excess work',()=>{
  assert.deepEqual(simulate('10','8','1.75','20',1440),{regular:480,ot:120,gross:23000});
  assert.throws(()=>simulate('25','8','1.75','20',1440));
  assert.equal(simulate('36','35','2','',10080).gross,null);
});

import {safeCard,copyPlan} from '../src/core/store.mjs';
import {placedMealLabel,addDays} from '../src/core/time.mjs';
test('final night stays on the card with exact workweek deductions through save and copy',()=>{
  const start='2026-12-21';
  for(const [mode,n] of [['daily',0],['weekly',6],['biweekly',13]]){
    const date=addDays(start,n);
    const card={id:'test-night',rev:1,updated:'2026-12-21T12:00:00.000Z',mode,start,weekAt:'00:00',interval:1,zone:'America/New_York',timeMode:'wall',rows:[{kind:'work',date,in:'22:00',out:'06:30',rate:'20',project:'Alpha'}]};
    card.rows=splitBreaks(card,0,[['23:45','00:15'],['03:00','03:15']]).rows;
    const saved=safeCard(card);
    assert.equal(saved.rows.length,1);
    const result=calculateStoredTimecard(saved);
    assert.equal(result.totalMinutes,465);
    if(n)assert.deepEqual(result.weeks.map(w=>w.worked),[105,360]);
    assert.match(placedMealLabel(result.lines[0]),/23:45–00:15, 03:00–03:15/);
    assert.equal(calculateStoredTimecard(copyPlan(saved,'next-night').candidate).totalMinutes,465);
    saved.rows[0].meal='15';assert.equal(calculateStoredTimecard(saved).valid,false);
  }
});

const ny=(date,shift={})=>({id:'test-ny-time',rev:1,updated:'2026-12-21T12:00:00.000Z',mode:'daily',start:date,weekAt:'00:00',interval:1,zone:'America/New_York',timeMode:'elapsed',rows:[{date,in:'00:00',out:'05:00',kind:'work',rate:'20',...shift}]});
test('elapsed breaks across spring gap and nonexistent minute rejection',()=>{
  const c=ny('2026-03-08');
  const split=splitBreaks(c,0,[['01:45','03:15'],['04:00','04:15']]);
  assert.equal(split.total,45);
  assert.equal(calculateStoredTimecard(safeCard({...c,rows:split.rows})).totalMinutes,195);
  assert.throws(()=>splitBreaks(c,0,[['02:05','03:15']]),/does not exist/);
});
test('fall repeats preserve both occurrences, disallow silent copies',()=>{
  const c=ny('2026-11-01');
  assert.throws(()=>splitBreaks(c,0,[['01:45','02:15']]),/occurs twice/);
  const split=splitBreaks(c,0,[['01:45a','01:15b'],['03:00','03:15']]);
  assert.equal(split.total,45);
  const saved=safeCard({...c,rows:split.rows}),result=calculateStoredTimecard(saved);
  assert.equal(result.totalMinutes,315);
  assert.match(placedMealLabel(result.lines[0],'elapsed',c.zone),/01:45 \(first\).*01:15 \(second\)/);
  assert.throws(()=>copyPlan(saved,'next-test'),/repeated hours/);
  assert.throws(()=>splitBreaks(c,0,[['01:30b','01:45a']]),/order/);
});
test('project premiums share only their own fixed week, with mixed rates and unpaid time',()=>{
  const c={...ny('2026-12-07'),mode:'biweekly',showProject:true,federalOvertime:true,rows:[]};
  for(const day of [0,1,2,3,4,7,8])c.rows.push({kind:'work',date:addDays(c.start,day),in:'08:00',out:'17:30',meal:'30',rate:day<3?'20':'30',project:day<3?'A':day<7?'B':'C'});
  const result=calculateStoredTimecard(c),rows=projects(c,result);
  assert.deepEqual(rows.map(r=>[r.name,r.premiumCents]),[['A',3600],['B',2400],['C',0]]);
  assert.equal(rows.reduce((s,r)=>s+r.baseCents+r.premiumCents,0),result.grossCents);
  assert.ok(projects({...c,hideRate:true},result).every(r=>r.baseCents===null&&r.premiumCents===null));
  c.rows[0].rate='';
  assert.equal(projects(c,calculateStoredTimecard(c))[1].premiumCents,null);
});
test('an overnight shift can start during the first fold and break during the second',()=>{
  const card=ny('2026-11-01',{in:'01:30',startFold:'earlier',out:'00:30'});
  const {rows,total}=splitBreaks(card,0,[['01:45a','01:15b'],['23:50','00:10']]);
  assert.equal(total,50);
  assert.equal(calculateStoredTimecard({...card,rows}).totalMinutes,1390);
});
test('fractional project cents reconcile across a week boundary and a placed meal',()=>{
  const c={...ny('2026-12-07'),mode:'biweekly',showProject:true,federalOvertime:true,rows:[]};
  for(let d=0;d<5;d++)c.rows.push({kind:'work',date:addDays(c.start,d),in:'08:00',out:'16:00',rate:'21.53',project:'Day'});
  c.rows.push({kind:'work',date:'2026-12-13',in:'22:00',out:'06:00',meal:'30',mealStart:'23:45',rate:'25.21',project:'Night'});
  const result=calculateStoredTimecard(c),rows=projects(c,result);
  assert.equal(result.weeks[0].overtime,105);
  assert.equal(rows[1].minutes,450);
  assert.equal(rows[1].premiumCents,Math.round(result.weeks[0].premiumCents*105/2505));
  assert.equal(rows.reduce((s,r)=>s+r.premiumCents,0),result.weeks[0].premiumCents);
  assert.equal(rows.reduce((s,r)=>s+r.baseCents,0),result.weeks.reduce((s,w)=>s+w.straightCents,0));
});
