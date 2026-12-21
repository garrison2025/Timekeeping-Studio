import assert from 'node:assert/strict';
import test from 'node:test';
import {addDays,timecard} from '../src/core/time.mjs';
import {biweeklyWorkweekHeading,renderWorkweekPayBreakdown} from '../src/workbench.mjs';

const start='2026-10-05';
const shifts=Object.freeze([...Array.from({length:5},(_,i)=>Object.freeze({date:addDays(start,i),kind:'work',in:'08:00',out:i?'16:00':'16:01',rate:'10.07'})),
  Object.freeze({date:addDays(start,5),kind:'leave',leaveMinutes:'10',rate:'12.98'})]);
const source={weekStart:start,weekAt:'00:00',mode:'wall',zone:'America/New_York',federalOvertime:true,periodDays:14};
const card={mode:'biweekly',hideRate:false,federalOvertime:true};

test('Biweekly breakdown reports actual week components and preserves round-once gross',()=>{
  const result=timecard(shifts,source);
  const before=structuredClone(result);
  const [w]=result.weeks, exactGross=BigInt(2401*1007*2+1007+10*1298*2+60)/120n;
  assert.deepEqual([w.worked,w.leave,w.overtime,w.straightCents,w.premiumCents,w.leaveCents,w.gross],[2401,10,1,40297,8,216,40522]);
  assert.equal(result.grossCents,Number(exactGross));
  const html=renderWorkweekPayBreakdown(card,result);
  assert.match(html,/<summary>How this gross estimate was calculated<\/summary>/);
  assert.match(html,/<dt>Base wages<\/dt><dd>\$402\.97<\/dd>/);
  assert.match(html,/<dt>Overtime premium<\/dt><dd>\$0\.08<\/dd>/);
  assert.match(html,/<dt>Other paid time<\/dt><dd>\$2\.16<\/dd>/);
  assert.match(html,/<dt>Week gross estimate<\/dt><dd>\$405\.22<\/dd>/);
  assert.equal(html.match(/rounded once/g)?.length,1);
  assert.doesNotMatch(html,/\$405\.21/);
  assert.deepEqual(result,before);
});
test('Biweekly breakdown guards time-only, missing pay, invalid, empty, and other editors',()=>{
  const result=timecard(shifts,source);
  const invalid=timecard([{...shifts[0],out:''}],source);
  const missing=timecard([{...shifts[0],rate:''}],source);
  assert.equal(invalid.valid,false);
  assert.equal(missing.valid,true);assert.equal(missing.grossCents,null);
  assert.equal(renderWorkweekPayBreakdown({...card,mode:'daily'},result),'');
  for(const mode of ['weekly','biweekly']){
    const c={...card,mode};
    for(const resultWithoutBreakdown of [invalid,missing,timecard([],source)])
      assert.equal(renderWorkweekPayBreakdown(c,resultWithoutBreakdown),'');
    assert.equal(renderWorkweekPayBreakdown({...c,hideRate:true},result),'');
  }
});
test('Biweekly breakdown labels partial weeks and does not invent disabled overtime',()=>{
  const r=timecard([{date:start,in:'05:00',out:'06:00',rate:'21.00'}],{...source,weekAt:'06:00'});
  const html=renderWorkweekPayBreakdown(card,r);
  assert.equal(r.partialWorkweeks.length,1);
  assert.match(html,/partial, recorded shifts only/);
  assert.match(html,/<dt>Week gross estimate<\/dt><dd>\$21\.00/);
  assert.doesNotMatch(html,/rounded once/);
  const disabled={...source,federalOvertime:false};
  const off=renderWorkweekPayBreakdown({...card,federalOvertime:false},timecard(shifts,disabled));
  assert.match(off,/<dt>Overtime premium<\/dt><dd>Not estimated<\/dd>/);
  assert.doesNotMatch(off,/rounded once/);
});


test('Biweekly tile headings distinguish a recorded fixed workweek from the calendar view',()=>{
  const start='2026-10-26', options={...source,weekStart:start,mode:'elapsed'};
  const mk=(date,inTime='00:00',out='15:00')=>({date,in:inTime,out,meal:'0',rate:'20'});
  const result=timecard([mk(start),mk('2026-10-27'),mk('2026-10-28'),mk('2026-11-01','23:00','23:30')],options);
  assert.equal(result.valid,true);
  assert.deepEqual(result.weeks.map(w=>[w.index,w.worked,w.overtime,w.gross]),[[0,2700,300,95000],[1,30,0,1000]]);
  assert.equal(result.totalMinutes,2730);
  assert.equal(result.grossCents,96000);
  assert.equal(biweeklyWorkweekHeading(start,0,result.weeks[0]),'Workweek 1 · 2026-10-26 00:00');
  assert.equal(biweeklyWorkweekHeading(start,1,result.weeks[1]),'Workweek 2 · 2026-11-01 23:00');
  assert.equal(biweeklyWorkweekHeading(start,1,undefined),'Week 2 calendar · 2026-11-02');
  const wall=timecard([mk('2026-11-02','06:00','07:00')],{...options,mode:'wall',weekAt:'06:00'});
  assert.equal(biweeklyWorkweekHeading(start,1,wall.weeks[0]),'Workweek 2 · 2026-11-02 06:00');
});

test('Weekly disclosure separates worked pay and overtime from paid leave',()=>{
  const weekly={...card,mode:'weekly'};
  const run=rows=>timecard(rows,{...source,periodDays:7});
  const worked=(n,out,rate)=>({date:addDays(start,n),kind:'work',in:'08:00',out,rate});
  const leave=rate=>({date:addDays(start,3),kind:'leave',leaveMinutes:'480',rate});
  const html=(rows,amounts)=>{
    const result=run(rows);
    const before=structuredClone(result), rendered=renderWorkweekPayBreakdown(weekly,result);
    assert.equal(result.weeks.length,1);
    assert.match(rendered,/<summary>How this gross estimate was calculated<\/summary>/);
    assert.deepEqual([...rendered.matchAll(/<dt>([^<]+)<\/dt><dd>([^<]+)<\/dd>/g)].map(m=>m.slice(1)),[
      ['Base wages',amounts[0]],['Overtime premium',amounts[1]],
      ['Other paid time',amounts[2]],['Week gross estimate',amounts[3]],
    ]);
    assert.doesNotMatch(rendered,/partial, recorded shifts only/);
    assert.deepEqual(result,before,'rendering does not mutate balances');
    return result.weeks[0];
  };
  const under=html([worked(0,'21:00','20'),worked(1,'21:00','20'),worked(2,'20:00','20'),leave('37')],
    ['$760.00','$0.00','$296.00','$1056.00']);
  assert.deepEqual([under.worked,under.leave,under.overtime],[2280,480,0]);
  const mixed=html([worked(0,'23:00','20'),worked(1,'23:00','20'),worked(2,'23:00','26'),leave('40')],
    ['$990.00','$55.00','$320.00','$1365.00']);
  assert.deepEqual([mixed.worked,mixed.leave,mixed.overtime],[2700,480,300]);
});
