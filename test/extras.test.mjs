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
  assert.deepEqual(projects({...c,rows},result),[{name:'Alpha',minutes:465,base:930000}]);
  assert.equal(projects({...c,rows,hideRate:true},result)[0].base,null);
});
test('isolated custom premium only applies to excess work',()=>{
  assert.deepEqual(simulate('10','8','1.75','20',1440),{regular:480,ot:120,gross:23000});
  assert.throws(()=>simulate('25','8','1.75','20',1440));
  assert.equal(simulate('36','35','2','',10080).gross,null);
});
