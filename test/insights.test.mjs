import test from 'node:test';
import assert from 'node:assert/strict';
import {parseStub,ptoTrend,overtimeState} from '../src/insights.mjs';
import {ptoProjection} from '../src/core/forms.mjs';

test('stub differences compare whole minutes and cents without rounding inputs',()=>{
 assert.equal(parseStub('7.50'),parseStub('7:30'));
 assert.equal(parseStub('0'),0);
 assert.equal(parseStub(''),null);
 assert.equal(parseStub('1590.00',true)-165000,-6000);
 for(const raw of ['-1','12:60','0.01','6.001','1e2'])assert.throws(()=>parseStub(raw));
 assert.throws(()=>parseStub('3:00',true));
});
test('warn on a single week over 40, not on the sum of two weeks',()=>{
 const card={mode:'biweekly',federalOvertime:false},work=(...m)=>({valid:true,weeks:m.map(worked=>({worked}))});
 assert.equal(overtimeState(card,work(2400,2400)).warning,false);
 assert.equal(overtimeState(card,work(2700,2100)).warning,true);
 assert.equal(overtimeState({...card,federalOvertime:true},work(2700,2100)).warning,false);
 assert.equal(overtimeState({mode:'daily'},work(90)),null);
 assert.equal(overtimeState(card,{valid:false}).warning,false);
});
test('PTO trend separates carryover losses from credits blocked at cap',()=>{
 const input={balance:'25',hireDate:'2026-01-01',balanceDate:'2026-12-31',projectDate:'2027-01-31',frequency:'monthly',annual:'120',max:'25',carry:'8',used:'4'};
 const graph=ptoTrend(ptoProjection(input),input);
 assert.match(graph,/2027-01-01 · 17.00 h expires/);
 assert.match(graph,/Projected 14.00 h/);
 const capped={...input,carry:'25'};
 const other=ptoTrend(ptoProjection(capped),capped);
 assert.match(other,/balance cap: 10.00 h/);
 assert.doesNotMatch(other,/<circle/);
});
test('zero-event balance and negative projections have finite coordinates',()=>{
 for(const balance of ['0','-5']){
  const input={balance,negative:'warn',hireDate:'2026-01-01',balanceDate:'2026-12-01',projectDate:'2026-12-01',frequency:'monthly',annual:'120'};
  assert.doesNotMatch(ptoTrend(ptoProjection(input),input),/NaN|Infinity/);
 }
});
