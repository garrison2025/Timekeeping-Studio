import assert from 'node:assert/strict';
import test from 'node:test';
import {prepareShiftPreset} from '../src/workbench.mjs';
import {calculateStoredTimecard} from '../src/core/time.mjs';
const blank=date=>({date,kind:'work',in:'',out:'',meal:'',mealStart:'',rate:'',project:'',overnight:false,paidBreak:'',leaveMinutes:'',startFold:'',endFold:'',mealFold:''});
const card=(rows,extra={})=>({mode:'weekly',start:'2026-12-14',weekAt:'00:00',timeMode:'wall',zone:'America/New_York',hideRate:false,federalOvertime:false,rows,...extra});
const office={in:'09:00',out:'17:00',meal:'30',mealStart:''};
test('preset fills one untouched row without mutating the original or setting pay',()=>{
 const c=card([blank('2026-12-14'),blank('2026-12-15')]),original=structuredClone(c);
 const proposed=prepareShiftPreset(c,0,office);
 assert.deepEqual(c,original);assert.equal(proposed.date,c.start);assert.equal(proposed.rate,'');
 const result=calculateStoredTimecard({...c,rows:[proposed,c.rows[1]]});
 assert.equal(result.totalMinutes,450);assert.equal(result.grossCents,null);
});
test('existing punches, explicit zero, hidden rates, project and leave entries are never replaced',()=>{
 for(const partial of [{in:'09:00'},{meal:'0'},{rate:'0'},{project:'Job A'},{kind:'leave',leaveMinutes:'60'},{overnight:true},{startFold:'earlier'}]){
  const c=card([{...blank('2026-12-14'),...partial}],{hideRate:true});
  const original=structuredClone(c);assert.throws(()=>prepareShiftPreset(c,0,office),/untouched/);assert.deepEqual(c,original);
 }
});
test('custom presets reject incomplete, zero-duration, excessive meal and cross-row overlap',()=>{
 const c=card([{...blank('2026-12-14'),in:'07:00',out:'10:00',meal:'0'},blank('2026-12-14')]),original=structuredClone(c);
 assert.throws(()=>prepareShiftPreset(c,1,office),/Overlaps shift 1 by 60 minutes/);
 assert.throws(()=>prepareShiftPreset(c,1,{...office,in:''}),/both clock times/);
 assert.throws(()=>prepareShiftPreset(c,1,{...office,in:'17:00'}),/Equal times/);
 assert.throws(()=>prepareShiftPreset(c,1,{...office,meal:'500'}),/cannot exceed/);
 assert.deepEqual(c,original);
 assert.equal(prepareShiftPreset(c,1,{...office,in:'10:00'}).in,'10:00');
});
test('overnight work and elapsed DST are interpreted by existing policy, never guessed',()=>{
 const c=card([blank('2026-12-20')]);
 const overnight={in:'22:00',out:'06:30',meal:'0',mealStart:''};
 const row=prepareShiftPreset(c,0,overnight);
 assert.equal(calculateStoredTimecard({...c,rows:[row]}).totalMinutes,510);
 assert.throws(()=>prepareShiftPreset(c,0,{...overnight,meal:'30'}),/crosses a workweek/);
 const placed=prepareShiftPreset(c,0,{...overnight,meal:'30',mealStart:'02:00'});
 assert.equal(calculateStoredTimecard({...c,rows:[placed]}).totalMinutes,480);
 const spring=card([blank('2026-03-08')],{start:'2026-03-08',timeMode:'elapsed'});
 assert.throws(()=>prepareShiftPreset(spring,0,{in:'02:30',out:'06:30',meal:'0'}),/does not exist/);
});
