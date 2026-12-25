import test from 'node:test';
import assert from 'node:assert/strict';
import {workedMinutes} from '../src/core/clock-input.mjs';
import {clockOut} from '../src/core/time.mjs';

test('paid time accepts duration or total minutes and keeps bare numbers in minutes',()=>{
  for(const [input,n] of [['4:15',255],[' 04：15 ',255],['255',255],['4',4],['0:00',0],['24:00',1440],['1440',1440]]){
    assert.equal(workedMinutes(input),n);
  }
  for(const bad of ['',' ','-1','4.25','4:5','4:60','24:01','1441','04:30 PM','1e2']){
    assert.throws(()=>workedMinutes(bad),/H:MM/);
  }
});
test('partway through an overnight shift, only future breaks count',()=>{
  const out=clockOut({start:'22:45',targetHours:8,targetMinutes:0,completedMinutes:workedMinutes('4:15'),mealMinutes:30});
  assert.equal(out.time,'03:00');
  assert.equal(out.nextDay,true);
});

test('only explicit decimal hours resolving to whole minutes are accepted',()=>{
  for(const [raw,n] of [['4h',240],['4.25h',255],['0.05H',3],['1.5 h',90],['24.00h',1440],['4',4]]){
    assert.equal(workedMinutes(raw),n);
  }
  for(const raw of ['4.25','0.01h','24.05h','4.251h','-1h','1e1h','4:15h']){
    assert.throws(()=>workedMinutes(raw),RangeError);
  }
});

test('padded pasted durations keep every digit before validation',()=>{
  assert.equal(workedMinutes('       4:15'),255);
  assert.throws(()=>workedMinutes('     4800'),RangeError);
});
