import assert from 'node:assert/strict';

const dateAndTimes = /^\s*(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})\s+(\d{2}:\d{2})(?=\s|$)/;
const headingWords = ['date','in','out','unpaid','meal','rest','worked','leave','hourly','rate'];

export function inspectPrintedShifts(layout) {
  return layout.split('\f').filter(page=>page.trim()).map((page,n)=>{
    const lines=page.split('\n');
    const rows=lines.flatMap((line,i)=>{
      const match=dateAndTimes.exec(line);
      return match?[{i,key:match.slice(1).join('|')}]:[];
    });
    // PDF text extraction follows reading lines. Narrow A4 columns can wrap
    // second words onto the next physical line, interleaved with other columns.
    // Anchor the actual header row, not the preceding body lines: a long
    // Project cell can otherwise sit above the first date's glyph baseline.
    const introduction=rows.length?lines.slice(0,rows[0].i).filter(line=>line.trim()):[];
    const anchor=introduction.findLastIndex(line=>/\bDate\b.*\bIn\b.*\bOut\b/i.test(line));
    const band=anchor<0?[]:introduction.slice(Math.max(0,anchor-3),anchor+4);
    const words=band.join(' ').toLowerCase().match(/[a-z]+/g)??[];
    const missing=headingWords.filter(word=>!words.includes(word));
    if(words.filter(word=>word==='paid').length!==2)missing.push('the two Paid column labels');
    return {page:n+1,text:page,headerBand:band,missing,rows:rows.map(row=>row.key)};
  });
}

export function assertPrintedShiftTable(layout, expected, paper) {
  const pages=inspectPrintedShifts(layout);
  const details=pages.filter(p=>p.rows.length);
  assert.ok(details.length>=2,paper+': expected dated shifts on at least two pages; '+JSON.stringify(pages.map(({page,rows})=>[page,rows.length])));
  for(const p of details){
    assert.deepEqual(p.missing,[],paper+': page '+p.page+' is missing actual shift-table headings; extracted synthetic header band: '+JSON.stringify(p.headerBand));
  }
  assert.deepEqual(details.flatMap(p=>p.rows),expected,paper+': all dated shifts must appear exactly once, in order');
  return pages.map(p=>p.text);
}
