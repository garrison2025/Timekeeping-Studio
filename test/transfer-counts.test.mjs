import test from 'node:test';
import assert from 'node:assert/strict';
import {decimalInput,simulate} from '../src/core/extras.mjs';
import {decimalHours,timecard} from '../src/core/time.mjs';
import {convertBatch,shiftTransfer,readShifts} from '../src/core/planning.mjs';
import {csvFromRows} from '../src/core/export.mjs';
import {count,countReport,combineCounts} from '../src/activity.mjs';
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
    countReport('csv',true);countReport('failed',true);
    const counts=JSON.parse(state),sample={format:'timesheet-counts-v2',series:'a'.repeat(32),counts};
    assert.equal(counts.exampleExport,1);assert.equal(counts.exampleFailed,1);assert.equal(counts.failed,0);
    const newer={...sample,counts:{...counts,csv:3}},other={...sample,series:'b'.repeat(32)};
    assert.equal(combineCounts([sample,sample]).csv,1);
    assert.equal(combineCounts([newer,sample,other,newer]).csv,4);
    const {exampleExport,exampleFailed,...old}=counts;
    const legacy={format:'timesheet-counts-v1',counts:old};
    assert.equal(combineCounts([legacy,legacy]).csv,1);
    assert.throws(()=>combineCounts([legacy,newer]),/legacy/);
    assert.throws(()=>combineCounts([newer,legacy]),/legacy/);
    assert.throws(()=>combineCounts([legacy,{...legacy,counts:{...old,csv:4}}]),/legacy/);
    assert.throws(()=>combineCounts([{...sample,series:'invalid'}]));
    assert.equal(JSON.parse(state).csv,1);
    for(const wrong of [{records:[]},{...sample,name:'x'},{...sample,counts:{...counts,csv:-1}},{...sample,counts:{...counts,csv:'2'}}])
      assert.throws(()=>combineCounts([sample,wrong]));
  }finally{delete globalThis.localStorage;}
});
test('spring-forward transfers cannot silently change the duration',()=>{
  const date='2026-03-08',rows=[{date,in:'01:30',out:'03:30',meal:'0'}];
  const result=timecard(rows,{weekStart:date});
  const csv=csvFromRows(shiftTransfer({rows},result));
  assert.equal(result.totalMinutes,120);
  assert.match(csv,/timeMode/);
  assert.equal(timecard(readShifts(csv,'wall'),{weekStart:date}).totalMinutes,120);
  assert.throws(()=>readShifts(csv,'elapsed'),/wall clock/);
  assert.throws(()=>readShifts(csv.replace('wall','elapsed')),/wall clock/);
  assert.throws(()=>readShifts('date,in,out\n2026-03-08,01:30,03:30','elapsed'),/wall clock/);
});
test('decimal batches match the calculator at the half-minute boundary',()=>{
  assert.equal(convertBatch('8.33',true)[1][1],'8:20');
  assert.equal(convertBatch('0.025',true)[1][1],'0:02');
  assert.throws(()=>convertBatch('8.33\n0.001',true),/Line 2.*half/);
  assert.throws(()=>decimalInput('0.001',1440),/half/);
});
