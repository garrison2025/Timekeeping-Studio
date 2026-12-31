import test from 'node:test';
import assert from 'node:assert/strict';
import {decimalInput,simulate} from '../src/core/extras.mjs';
import {decimalHours,timecard} from '../src/core/time.mjs';
import {shiftTransfer,readShifts} from '../src/core/planning.mjs';
import {csvFromRows} from '../src/core/export.mjs';
import {count,combineCounts} from '../src/activity.mjs';
test('every displayed duration through 168 hours returns the original minute',()=>{
  for(let n=0;n<=10080;n++)assert.equal(decimalInput(decimalHours(n),10080),n);
  assert.equal(simulate('8.33','8','1.5','24',1440).gross,20400);
  assert.equal(decimalInput('8.025',1440),482);
  for(const bad of ['24.0001','24:01','-1','abc','1e1'])assert.throws(()=>decimalInput(bad,1440));
});
test('shift transfer round trips dates and meals without private details',()=>{
  const date='2026-12-28',opts={weekStart:date};
  const rows=[{date,in:'22:00',out:'06:00',meal:'30',mealStart:'00:15',rate:'23.99',project:'Secret'}];
  const result=timecard(rows,opts);
  const csv=csvFromRows(shiftTransfer({rows},result));
  assert.doesNotMatch(csv,/Secret|23\.99|rate/);
  assert.equal(timecard(readShifts(csv),opts).totalMinutes,450);
  for(const x of [{paidBreak:'5'},{breakRanges:'23:15-23:45'},{out:'22:00'}])
    assert.throws(()=>shiftTransfer({rows:[{...rows[0],...x}]},result),/JSON/);
  assert.throws(()=>shiftTransfer({rows,timeMode:'elapsed'},result),/JSON/);
});
test('device counter reports accept only known integer counts and never combine with saved records',()=>{
  let state=null;
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>state,setItem:(_,x)=>state=x}});
  try{
    count('csv');assert.equal(state,null);
    state='{}';count('csv');count('unknown');
    const counts=JSON.parse(state),sample={format:'timesheet-counts-v1',counts};
    assert.equal(combineCounts([sample,sample]).csv,2);
    assert.equal(JSON.parse(state).csv,1);
    for(const wrong of [{records:[]},{...sample,name:'x'},{...sample,counts:{...counts,csv:-1}},{...sample,counts:{...counts,csv:'2'}}])
      assert.throws(()=>combineCounts([sample,wrong]));
  }finally{delete globalThis.localStorage;}
});
