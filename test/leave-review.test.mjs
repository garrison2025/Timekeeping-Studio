import test from 'node:test';
import assert from 'node:assert/strict';
import {timecard} from '../src/core/time.mjs';
const date='2026-12-21',tomorrow='2026-12-22';
const leave=(minutes,day=date)=>({kind:'leave',date:day,leaveMinutes:String(minutes),rate:'20'});
const calc=(rows,options={})=>timecard(rows,{weekStart:date,periodDays:7,...options});
test('Over 24h of leave per date invalidates both rows, all money and all totals including time-only mode',()=>{
  for(const timeOnly of [true,false]){
    const r=calc([leave(960),leave(960)],{timeOnly});
    assert.equal(r.valid,false);
    assert.deepEqual(r.errors.map(e=>[e.index,e.focusKey]),[[0,'leaveMinutes'],[1,'leaveMinutes']]);
    assert.equal(r.grossCents,null);
    assert.equal(r.leaveMinutes,null);
    assert.equal(r.totalMinutes,null);
    assert.deepEqual(r.weeks,[]);
  }
});
test('Identical same-day paid time requires review without merging legitimate entries',()=>{
  const r=calc([leave(480),leave(480)]);
  assert.match(r.leaveReviews[0],/duplicate/);
  assert.equal(r.grossCents,32000);
  assert.equal(calc([leave(480),leave(480,tomorrow)]).leaveReviews,undefined);
  assert.equal(calc([leave(1440)]).valid,true);
});
test('Leave review splits overnight work at midnight and places unpaid meals on the correct day',()=>{
  const row={date,in:'22:00',out:'06:00',meal:'30',mealStart:'01:00',rate:'20'};
  assert.equal(calc([row,leave(1110,tomorrow)]).leaveReviews,undefined);
  assert.match(calc([row,leave(1111,tomorrow)]).leaveReviews[0],/24:01/);
  assert.match(calc([{...row,mealStart:''},leave(1110,tomorrow)]).leaveReviews[0],/no start time/);
  assert.equal(calc([row,leave(1320)]).leaveReviews,undefined);
});
test('Elapsed mode accounts for repeated local hours in leave review',()=>{
  const date='2026-11-01';
  const rows=[{date,in:'00:00',out:'03:00'},leave(1260,date)];
  assert.equal(calc(rows,{weekStart:date}).leaveReviews,undefined);
  assert.match(calc(rows,{weekStart:date,mode:'elapsed'}).leaveReviews[0],/25:00/);
});
