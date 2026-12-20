import test from 'node:test';
import assert from 'node:assert/strict';
import {blankTimesheetXlsx,filledTimesheetXlsx,manualReport,overtimeXlsx} from '../src/core/xlsx.mjs';
import {timecard} from '../src/core/time.mjs';
import {overtimeWorksheet} from '../src/core/forms.mjs';
import {unpackXlsx,numeric} from '../scripts/xlsx-witness.mjs';

test('two blank templates are deterministic, distinct, editable, and hours-only',()=>{
 for(const days of [7,14]){
  const b=blankTimesheetXlsx(days),{sheet,text,styles}=unpackXlsx(b);
  assert.deepEqual(b,blankTimesheetXlsx(days));
  assert.equal((sheet.match(/COUNTA\(/g)||[]).length,days);
  assert.equal((sheet.match(/COUNTIF\(/g)||[]).length,days===7?1:3);
  assert.match(sheet,/dataValidations.*C7.*C11:D/);
  assert.match(sheet,/Period total/);
  assert.doesNotMatch(text,/Rate USD|Estimate USD|numFmtId="168"|hypERlink/i);
  assert.match(sheet,/<worksheet xmlns="http:\/\/schemas[.]openxmlformats[.]org\/spreadsheetml\/2006\/main">/);
  assert.match(sheet,/<f>IFERROR\(IF\(AND\(ISNUMBER\(\$C\$7\)/);
  assert.match(styles,/mm\/dd\/yyyy/);
  if(days===14){assert.match(sheet,/COUNTIF\(H11:H17/);assert.match(sheet,/COUNTIF\(H18:H24/);}
 }
 assert.throws(()=>blankTimesheetXlsx(31),/weekly or biweekly/i);
});
const iso='2026-12-07', r={date:iso,in:'08:00',out:'17:30',meal:'30',rate:'8123.45',project:'Job & =pilot'};
const fixture={mode:'weekly',start:iso,weekAt:'00:00',timeMode:'wall',zone:'America/New_York',rows:[r],showProject:true,hideRate:false,company:' \t=4+4 中文 🧭 <test> _x0041_ \u0000',employee:'Employee',department:'Dept',signature:'Fictional signer',notes:'PRIVATE-RAW-MANUAL-NOTE',federalOvertime:true,dataId:'PRIVATE-ID-SENTINEL',secret:'PRIVATE-UNRELATED-KEY'};
const work=timecard(fixture.rows,{weekStart:iso,periodDays:7,federalOvertime:true});
test('the filled export takes exact engine totals, types values and cannot convert user prose to formulas',()=>{
 const {sheet,text}=unpackXlsx(filledTimesheetXlsx(fixture,work));
 assert.match(sheet,/>Date</); assert.match(sheet,/<c r="B11" s="5" t="n"><v>46363<\/v>/);
 assert.match(sheet,/<c r="D11" s="6" t="n"><v>0[.]3333333333333333<\/v>/);
 assert.match(sheet,/<c r="N11" s="10" t="n"><v>8123[.]45<\/v>/);
 numeric(sheet,'Est. gross pay',73111.05);
 assert.match(sheet,/ t="inlineStr"><is><t xml:space="preserve"> \t=4\+4 中文 🧭 &lt;test&gt; _x005F_x0041_ �<\/t>/u);
 assert.doesNotMatch(text,/<f>|PRIVATE-ID-SENTINEL|PRIVATE-UNRELATED-KEY/);
 assert.match(sheet,/Fictional signer|PRIVATE-RAW-MANUAL-NOTE/);
 const bad='Begin\u0001\ud800End\r\n下一行\t中文🧭';
 const safe=unpackXlsx(filledTimesheetXlsx({...fixture,employee:bad},work));
 assert.match(safe.sheet,/>Begin��End&#13;\n下一行\t中文🧭<\/t>/u);
 assert.ok(!safe.sheet.includes('\u0001'));
 assert.doesNotMatch(safe.sheet,/<f>/);
 assert.throws(()=>filledTimesheetXlsx({...fixture,employee:{f:'1+1'}},work),/Unsupported value/);
});
test('time-only workbook is a hard whitelist, not hidden cells and sheets; rejects invalid output',()=>{
 const input={...fixture,hideRate:true}, {sheet,text}=unpackXlsx(filledTimesheetXlsx(input,work));
 assert.match(sheet,/Fictional signer/);
 assert.match(sheet,/Job &amp; =pilot/);
 numeric(sheet,'Worked',540);
 assert.doesNotMatch(text,/<f>|8123[.]45|73111[.]05|Hourly rate|Estimate USD|Est[.] gross pay|numFmtId="168"|PRIVATE-|hidden/i);
 assert.throws(()=>filledTimesheetXlsx(input,{...work,valid:false}),/valid shift/);
 assert.throws(()=>filledTimesheetXlsx(input,{...work,lines:[]}),/valid shift/);
});
test('manual worksheet exports only the report projection with no amount math in the XLSX',()=>{
 const rows=[{date:iso,hours:'3',minutes:'0',rate:'20',multiplier:10,description:'@SUM(1,2) 通信'},{date:iso,hours:'2',minutes:'0',rate:'20',multiplier:15,description:'Evening'},{date:iso,hours:'1',minutes:'0',rate:'20',multiplier:20,description:'Offered premium'}];
 const result=overtimeWorksheet(rows);
 assert.equal(result.cents,16000);
 const paid=unpackXlsx(overtimeXlsx(manualReport(rows,result,true)));
 numeric(paid.sheet,'Pre-tax estimate USD',160);
 assert.match(paid.sheet,/ t="inlineStr"><is><t xml:space="preserve">@SUM\(1,2\) 通信/);
 const only=manualReport(rows,result,false),{text,sheet}=unpackXlsx(overtimeXlsx(only));
 assert.deepEqual(Object.keys(only.lines[0]),['date','description','minutes']);
 assert.doesNotMatch(text,/<f>|USD|Multiplier|numFmtId="168"|<v>160<\/v>/i);
 numeric(sheet,'Total worked',360);
 assert.throws(()=>manualReport(rows,{...result,valid:false}),/valid pay line/);
});

test('filled XLSX carries the same coverage evidence in paid and no-pay but does not change minutes or disclose pay',()=>{
 const sunday='2026-12-13', row={date:sunday,in:'22:00',out:'06:00',meal:'30',mealStart:'23:45',rate:'20'};
 const opts={weekStart:iso,periodDays:7,federalOvertime:true};
 const card={...fixture,rows:[row]};
 const partial=timecard(card.rows,opts);
 assert.equal(partial.totalMinutes,450);
 assert.deepEqual(partial.partialWorkweeks.map(x=>x.startDate),['2026-12-14']);
 for(const hideRate of [false,true]){
  const {text,sheet}=unpackXlsx(filledTimesheetXlsx({...card,hideRate},partial));
  assert.match(sheet,/Partial workweek coverage[^<]*2026-12-14 00:00[^<]*Other hours are unknown/);
  const partialRows=[...sheet.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].filter(m=>m[1].includes('>Partial estimate<'));
  assert.equal(partialRows.length,1);
  numeric(partialRows[0][1],'Week beginning',46370);
  numeric(sheet,'Worked',450);
  if(hideRate)assert.doesNotMatch(text,/USD|Hourly rate|numFmtId="168"|PRIVATE-|<f>/);
  else numeric(sheet,'Est. gross pay',150);
 }
 const complete=timecard([{...row,in:'09:00',out:'17:00',mealStart:'12:00'}],opts);
 assert.equal(complete.totalMinutes,450);
 assert.doesNotMatch(unpackXlsx(filledTimesheetXlsx({...card,rows:[{...row,in:'09:00',out:'17:00'}]},complete)).text,/Partial workweek coverage|Partial estimate/);
 const missing=timecard([{...row,mealStart:''}],opts);
 assert.equal(missing.valid,false);
 assert.throws(()=>filledTimesheetXlsx(card,missing),/valid shift/);
});
