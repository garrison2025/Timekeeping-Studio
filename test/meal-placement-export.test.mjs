import assert from 'node:assert/strict';
import {test} from 'node:test';
import {timecard,placedMealLabel} from '../src/core/time.mjs';
import {createCsv,createPrint,wordReport} from '../src/workbench.mjs';
import {filledTimesheetXlsx} from '../src/core/xlsx.mjs';
import {unpackXlsx,numeric} from '../scripts/xlsx-witness.mjs';

const card=(rows,settings={})=>({mode:'biweekly',start:'2026-12-14',weekAt:'00:00',timeMode:'wall',zone:'America/New_York',federalOvertime:true,hideRate:false,showProject:false,company:'',employee:'',department:'',notes:'',signature:'',rows,...settings});
const calculate=c=>timecard(c.rows,{weekStart:c.start,weekAt:c.weekAt,mode:c.timeMode,zone:c.zone,federalOvertime:c.federalOvertime,periodDays:14,timeOnly:c.hideRate});
const reports=(c,result)=>({summary:wordReport(c,result),csv:createCsv(c,result),print:createPrint(c,result),sheet:unpackXlsx(filledTimesheetXlsx(c,result)).sheet});
test('placed meal crossing a fixed workweek is auditable in CSV, PDF HTML and XLSX',()=>{
 const c=card([{date:'2026-12-20',in:'22:00',out:'06:00',meal:'30',mealStart:'23:45',rate:'20'}, {date:'2026-12-21',kind:'leave',leaveMinutes:'480',rate:'20'}]);
 const result=calculate(c);
 assert.equal(result.valid,true);
 assert.deepEqual(result.weeks.map(w=>[w.worked,w.leave,w.gross]),[[105,0,3500],[345,480,27500]]);
 assert.equal(result.totalMinutes,450);
 assert.equal(result.grossCents,31000);
 const note='Unpaid meal: 2026-12-20 23:45 to 2026-12-21 00:15';
 const out=reports(c,result);
 for(const report of Object.values(out))assert.ok(report.includes(note));
 assert.match(out.csv,/Meal placement entry 1/);
 assert.match(out.csv,/"Worked total minutes","450"/);
 assert.match(out.print,/Placed unpaid meals/);
 assert.match(out.print,/Total worked:<\/b> 7:30/);
 numeric(out.sheet,'Pre-tax estimate USD',310);
 const next=card([{...c.rows[0],mealStart:'00:15'}]);
 const later=calculate(next);
 assert.deepEqual(later.weeks.map(w=>w.worked),[120,330]);
 const afterMidnight='Unpaid meal: 2026-12-21 00:15 to 2026-12-21 00:45';
 for(const report of Object.values(reports(next,later)))assert.ok(report.includes(afterMidnight));
});
test('elapsed repeated-hour meal reflects actual resolved occurrence; unplaced meals stay unplaced',()=>{
 const c=card([{date:'2026-11-01',in:'00:30',out:'02:30',meal:'30',mealStart:'01:15',mealFold:'later'}],{start:'2026-10-26',timeMode:'elapsed',hideRate:true});
 const result=calculate(c);
 assert.equal(result.valid,true);
 assert.equal(result.totalMinutes,150);
 const label=placedMealLabel(result.lines[0],c.timeMode,c.zone);
 assert.match(label,/2026-11-01 01:15 \(second occurrence \(UTC-05:00\)\) to 2026-11-01 01:45 \(second occurrence \(UTC-05:00\)\)/);
 for(const report of Object.values(reports(c,result)))assert.ok(report.includes(label));
 const ordinary=card([{date:'2026-12-14',in:'09:00',out:'17:00',meal:'30',rate:'20'}]);
 const plain=calculate(ordinary);
 assert.equal(plain.totalMinutes,450);
 assert.equal(placedMealLabel(plain.lines[0],ordinary.timeMode,ordinary.zone),'');
 for(const report of Object.values(reports(ordinary,plain)))assert.ok(!report.includes('Unpaid meal: '));
});

test('time-only summary preserves paid rest and elapsed zone without disclosing pay or notes',()=>{
 const c=card([{date:'2026-12-14',in:'09:00',out:'17:00',paidBreak:'15',rate:'23.49'}],{timeMode:'elapsed',hideRate:true,notes:'private wage'});
 const summary=wordReport(c,calculate(c));
 assert.match(summary,/Elapsed in America\/New_York/);
 assert.match(summary,/worked 8:00, paid rest included 15 min/);
 assert.doesNotMatch(summary,/private wage|23\.49|Estimated gross/);
});
