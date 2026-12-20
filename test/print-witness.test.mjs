import test from 'node:test';
import assert from 'node:assert/strict';
import {assertPrintedShiftTable} from '../scripts/print-witness.mjs';
const full='Date    In    Out    Unpaid meal   Paid rest   Worked    Paid leave   Hourly rate';
const wrapped='Date    In    Out    Unpaid        Paid        Worked    Paid         Hourly\n                     meal          rest                   leave        rate';
const row1='2026-12-07 08:00       17:30       30 min    0 min     9:00';
const row2='2026-12-20 00:00       00:10       0 min     0 min     0:10';
const expected=['2026-12-07|08:00|17:30','2026-12-20|00:00|00:10'];
const document=(second=wrapped,final=row2)=>full+'\n'+row1+'\f'+second+'\n'+final+'\fNotes';
test('the PDF witness verifies split A4 header columns followed by all dated rows',()=>{
  assert.equal(/Paid leave.*Hourly rate/.test(wrapped),false);
  assert.equal(assertPrintedShiftTable(document(),expected,'A4').length,3);
  const projectAboveDate=wrapped+'\n'+['Equipment','verification','and after-hours','handover','note taken'].map(x=>'                                        '+x).join('\n');
  assert.equal(assertPrintedShiftTable(document(projectAboveDate),expected,'A4').length,3);
});
test('the PDF witness rejects a missing repeated heading and a lost or duplicate row',()=>{
  assert.throws(()=>assertPrintedShiftTable(document(''),expected,'A4'),/missing actual shift-table headings/);
  assert.throws(()=>assertPrintedShiftTable(document(wrapped.replace('leave',' ')),expected,'A4'),/missing actual shift-table headings/);
  assert.throws(()=>assertPrintedShiftTable(document(wrapped,row1),expected,'A4'),/exactly once/);
  assert.throws(()=>assertPrintedShiftTable(document(wrapped,''),expected,'A4'),/at least two pages/);
});
