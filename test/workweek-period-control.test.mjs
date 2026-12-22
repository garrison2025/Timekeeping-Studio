import assert from 'node:assert/strict';
import test from 'node:test';
import {applyPeriodAnchorEdit,syncPeriodAnchorField,syncPayPeriodDateCaption,createCsv} from '../src/workbench.mjs';
import {calculateStoredTimecard} from '../src/core/time.mjs';
test('a saved independent rule locks the period-based input and restores the original clock when explicitly removed',()=>{
 const c={mode:'biweekly',start:'2026-12-01',weekAt:'03:00',timeMode:'elapsed',zone:'America/New_York',hideRate:false,federalOvertime:true,
   rows:['05','06','07','08','09'].map(d=>({date:'2026-12-'+d,in:'09:00',out:'18:00',meal:'0',rate:'20.00'})),
   workweek:{anchor:{date:'2026-12-05',time:'00:00',zone:'America/New_York'},payday:'2026-12-23'}};
 const field={disabled:false,value:'03:00'},hint={hidden:true};
 const original=structuredClone(c),r=calculateStoredTimecard(c),csv=createCsv(c,r);
 assert.equal(r.grossCents,95000);
 syncPeriodAnchorField(field,hint,c);assert.equal(field.disabled,true);assert.equal(hint.hidden,false);
 field.value='06:00';assert.equal(applyPeriodAnchorEdit(c,field),false);assert.equal(field.value,'03:00');
 assert.deepEqual(c,original); assert.equal(createCsv(c,calculateStoredTimecard(c)),csv);
 delete c.workweek;syncPeriodAnchorField(field,hint,c);assert.equal(field.disabled,false);assert.equal(hint.hidden,true);
 assert.equal(field.value,'03:00'); assert.equal(calculateStoredTimecard(c).grossCents,90000);
 field.value='06:00';assert.equal(applyPeriodAnchorEdit(c,field),true);assert.equal(c.weekAt,'06:00');
 assert.equal(applyPeriodAnchorEdit(c,field),false);
});

test('only an active independent rule changes the Biweekly date caption, never card fields or exports',()=>{
 const oldCaption='First workweek date',oldHint='Changing this date moves all entered shifts to new dates and sets the workweek used to estimate overtime.';
 const label={textContent:oldCaption},hint={textContent:oldHint};
 const c={mode:'biweekly',start:'2026-12-01',weekAt:'03:00',timeMode:'elapsed',zone:'America/New_York',hideRate:false,federalOvertime:true,
   rows:['05','06','07','08','09'].map(d=>({date:'2026-12-'+d,in:'09:00',out:'18:00',meal:'0',rate:'20.00'}))};
 syncPayPeriodDateCaption(label,hint,c);assert.equal(label.textContent,oldCaption);assert.equal(hint.textContent,oldHint);
 c.workweek={anchor:{date:'2026-12-05',time:'00:00',zone:c.zone},payday:'2026-12-23'};
 const original=structuredClone(c),csv=createCsv(c,calculateStoredTimecard(c));
 syncPayPeriodDateCaption(label,hint,c);
 assert.equal(label.textContent,'Pay period start date');assert.match(hint.textContent,/does not change the saved fixed workweek anchor or pay date/);
 assert.match(hint.textContent,/can change overtime/);assert.deepEqual(c,original);assert.equal(createCsv(c,calculateStoredTimecard(c)),csv);
 delete c.workweek;syncPayPeriodDateCaption(label,hint,c);assert.equal(label.textContent,oldCaption);assert.equal(hint.textContent,oldHint);
 assert.doesNotThrow(()=>syncPayPeriodDateCaption(null,null,{mode:'weekly'}));
});
