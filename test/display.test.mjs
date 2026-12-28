import test from 'node:test';
import assert from 'node:assert/strict';
import {punch,dateLabel} from '../src/display.mjs';
import {fastTime} from '../src/core/grid.mjs';

test('clock display round trips every minute through quick entry',()=>{
  for(let i=0;i<1440;i++){
    const t=String(Math.floor(i/60)).padStart(2,'0')+':'+String(i%60).padStart(2,'0');
    assert.equal(fastTime(punch(t,'12')),t);
    assert.equal(punch(t,'24'),t);
  }
  assert.equal(punch('00:00','12'),'12:00 AM');
  assert.equal(punch('12:00','12'),'12:00 PM');
  assert.equal(punch('40:00','12'),'40:00');
  assert.equal(punch('','12'),'');
});
test('calendar display does not shift days or alter the default fallback',()=>{
  const d='2028-02-29';
  assert.equal(dateLabel(d,'Feb 29',''),'Feb 29');
  assert.equal(dateLabel(d,null,'iso'),d);
  assert.equal(dateLabel(d,null,'mdy'),'02/29/2028');
  assert.equal(dateLabel(d,null,'dmy'),'29/02/2028');
});
