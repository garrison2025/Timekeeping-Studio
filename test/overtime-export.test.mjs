import assert from 'node:assert/strict';
import {test} from 'node:test';
import {overtimeWorksheet} from '../src/core/forms.mjs';
import {canExportOvertime,overtimeCsv,overtimePrint,overtimeScreenStatus} from '../src/core/overtime-export.mjs';

const make=(hours,minutes,rate,multiplier,description='')=>({date:'2026-12-19',hours,minutes,rate,multiplier,description});
test('manual export shares exact tier and round-once totals even when displayed lines differ',()=>{
 const rows=[make('3','0','20','10'),make('2','0','20','15'),make('1','0','20','20')];
 const result=overtimeWorksheet(rows);
 assert.equal(result.cents,16000);
 assert.match(overtimeCsv(rows,result),/"","Total estimate before deductions","360","","","160\.00"/);
 assert.match(overtimePrint(rows,result),/Worked: 6:00 · Estimated before deductions: \$160\.00/);
 const thirds=Array.from({length:3},()=>make('0','20','10','10'));
 const payout=overtimeWorksheet(thirds);
 assert.deepEqual(payout.lines.map(r=>r.cents),[333,333,333]);
 assert.equal(payout.cents,1000);
 const csv=overtimeCsv(thirds,payout);
 assert.equal(csv.charCodeAt(0),0xfeff);
 assert.equal(csv.split('\r\n').filter(x=>x.endsWith(',"3.33"')).length,3);
 assert.match(csv,/"","Total estimate before deductions","60","","","10\.00"/);
 assert.match(overtimePrint(thirds,payout),/Worked: 1:00 · Estimated before deductions: \$10\.00/);
});

test('CSV neutralizes a formula after leading invisible text; printable uses escaped description without external elements',()=>{
 const rows=[make('1','0','20','10','\u0001\u2060 =<script> & "中文,"')];
 const result=overtimeWorksheet(rows);
 const csv=overtimeCsv(rows,result);
 assert.match(csv,/"'\u2060 =<script> & ""中文,"""/);
 assert.ok(!csv.includes('\u0001'));
 const html=overtimePrint(rows,result);
 assert.match(html,/&lt;script&gt; &amp; &quot;中文,&quot;/);
 assert.ok(!html.includes('<script>'));
});

test('empty or invalid worksheet fails closed without any partial or previous amount in PDF or CSV',()=>{
 const rows=[make('1','0','20','10','PRIVATE-SYNTHETIC-OLD-LINE'),make('0','60','20','15')];
 for(const [input,result] of [[rows,overtimeWorksheet(rows)],[[],overtimeWorksheet([])]]){
  assert.equal(canExportOvertime(result),false);
  assert.throws(()=>overtimeCsv(input,result),/valid manual worksheet/);
  const html=overtimePrint(input,result);
  assert.match(html,/Worksheet not ready to print/);
  assert.doesNotMatch(html,/PRIVATE-SYNTHETIC|\$20\.00|<tbody>/);
 }
});

test('manual results explain differing line and total rounding regardless of export settings',()=>{
 const note='The total is rounded once from unrounded amounts, so it can differ from the sum of displayed line estimates.';
 const tiny=[make('0','1','0.29','10'),make('0','1','0.20','15'),make('0','1','0.15','20')];
 const result=overtimeWorksheet(tiny);
 assert.deepEqual(result.lines.map(line=>line.cents),[0,1,1]);
 assert.equal(overtimeScreenStatus(result), 'Estimated before deductions: $0.01 · 0:03 total time · '+note);
 assert.equal(overtimeScreenStatus(result,true), 'Estimated before deductions: $0.01 · 0:03 total time · '+note);
 assert.ok(overtimeCsv(tiny,result).includes(note));
 assert.ok(overtimePrint(tiny,result).includes(note));
 const thirds=Array.from({length:3},()=>make('0','20','10','10'));
 assert.equal(overtimeScreenStatus(overtimeWorksheet(thirds)), 'Estimated before deductions: $10.00 · 1:00 total time · '+note);
 const exact=[make('1','0','20','15')];
 assert.equal(overtimeScreenStatus(overtimeWorksheet(exact)), 'Estimated before deductions: $30.00 · 1:00 total time');
 const invalid=[...tiny,make('0','-1','10','10')];
 assert.equal(overtimeScreenStatus(overtimeWorksheet(invalid)), 'Complete the flagged lines before totaling.');
 assert.equal(overtimeScreenStatus(overtimeWorksheet(invalid),true), 'Complete the flagged lines before totaling.');
 assert.equal(overtimeScreenStatus(overtimeWorksheet([])), '');
});
