import {csvFromRows} from './export.mjs';
import {hhmm,money,rateCents} from './time.mjs';

export const canExportOvertime=work=>Boolean(work?.valid&&work.lines.length);
const estimateNote='This manual estimate uses only the multipliers entered. It does not determine eligibility, add another premium, or calculate taxes.';
const roundingNote='The total is rounded once from unrounded amounts, so it can differ from the sum of displayed line estimates.';
// Explain a visible difference without changing the estimate or export data.
export function overtimeScreenStatus(work,hidePay=false){
  if(!work.valid)return 'Complete the flagged lines before totaling.';
  if(!work.lines.length)return '';
  const shownTotal='Estimated before deductions: '+money(work.cents)+' · '+hhmm(work.minutes)+' total time';
  const differs=!hidePay&&work.lines.reduce((sum,line)=>sum+line.cents,0)!==work.cents;
  return shownTotal+(differs?' · '+roundingNote:'');
}
const moneyCell=cents=>(cents/100).toFixed(2);
const esc=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const description=value=>String(value??'').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g,'');
const csvDescription=value=>/^[\p{Cc}\p{Cf}\s]*[=+\-@＝＋－＠]/u.test(value)?"'"+value:value;
const lines=(rows,work)=>work.lines.map(({index,mins,cents})=>{
  const r=rows[index];return {date:r.date,description:description(r.description),mins,cents,rate:rateCents(r.rate),multiplier:Number(r.multiplier)/10};
});

export function overtimeCsv(rows,work,hidePay=false){
  if(!canExportOvertime(work))throw new RangeError('A valid manual worksheet is required.');
  if(hidePay)return csvFromRows([
    ['Date','Description','Worked minutes'],
    ...work.lines.map(({index,mins})=>[rows[index].date,csvDescription(description(rows[index].description)),mins]),
    ['','Total worked',work.minutes],['','Supervisor signature','']
  ]);
  return csvFromRows([
    ['Date','Description','Worked minutes','Hourly rate USD','Manual multiplier','Line estimate USD'],
    ...lines(rows,work).map(line=>[line.date,csvDescription(line.description),line.mins,moneyCell(line.rate),line.multiplier,moneyCell(line.cents)]),
    ['','Total estimate before deductions',work.minutes,'','',moneyCell(work.cents)],
    ['','Rounding',roundingNote,'','',''],['','Scope',estimateNote,'','','']
  ]);
}

export function overtimePrint(rows,work,hidePay=false){
  if(!canExportOvertime(work))return '<h1>Worksheet not ready to print</h1><p>Complete at least one valid pay line and correct any flagged entries.</p>';
  if(hidePay)return '<h1>Time-only worksheet</h1><table><thead><tr><th>Date</th><th>Description</th><th>Worked</th></tr></thead><tbody>'+
    work.lines.map(({index,mins})=>'<tr><td>'+esc(rows[index].date)+'</td><td>'+esc(description(rows[index].description))+'</td><td>'+hhmm(mins)+'</td></tr>').join('')+
    '</tbody></table><section class="print-totals"><h2>Total worked: '+hhmm(work.minutes)+'</h2><p>Supervisor signature ________________________</p></section>';
  const header=['Date','Description','Worked','Hourly rate','Multiplier','Line estimate'];
  const body=lines(rows,work).map(line=>[line.date,line.description,hhmm(line.mins),money(line.rate),line.multiplier+'×',money(line.cents)]);
  return '<h1>Manual overtime worksheet</h1><p>'+esc(estimateNote)+'</p><table><thead><tr>'+
    header.map(label=>'<th scope="col">'+esc(label)+'</th>').join('')+'</tr></thead><tbody>'+
    body.map(row=>'<tr>'+row.map(cell=>'<td>'+esc(cell)+'</td>').join('')+'</tr>').join('')+'</tbody></table>'+
    '<section class="print-totals"><h2>Worksheet total</h2><p>Worked: '+esc(hhmm(work.minutes))+' · Estimated before deductions: '+esc(money(work.cents))+'</p><p>'+esc(roundingNote)+'</p></section>';
}
