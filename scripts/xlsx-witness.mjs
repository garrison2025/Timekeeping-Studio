import assert from 'node:assert/strict';
import {crc32} from 'node:zlib';

const parts=['[Content_Types].xml','_rels/.rels','xl/workbook.xml','xl/_rels/workbook.xml.rels','xl/styles.xml','xl/worksheets/sheet1.xml'];
export function unpackXlsx(raw){
 const bytes=Buffer.from(raw), files=new Map();
 for(let at=0;bytes.readUInt32LE(at)===0x04034b50;){
  const method=bytes.readUInt16LE(at+8),len=bytes.readUInt32LE(at+18),nameLen=bytes.readUInt16LE(at+26),extra=bytes.readUInt16LE(at+28);
  assert.equal(method,0,'bounded deterministic STORE archive');
  assert.equal(len,bytes.readUInt32LE(at+22));
  const file=bytes.toString('utf8',at+30,at+30+nameLen), start=at+30+nameLen+extra;
  assert.ok(!files.has(file),'unique part path');
  assert.equal(crc32(bytes.subarray(start,start+len)),bytes.readUInt32LE(at+14),'entry passes independent ZIP CRC');
  files.set(file,bytes.toString('utf8',start,start+len));at=start+len;
 }
 assert.deepEqual([...files.keys()],parts,'only six known package parts');
 assert.ok([...files.values()].every(x=>!/TargetMode="External"|vbaProject|macroEnabled|xl\/externalLinks/i.test(x)),'no external relationships or macros');
 assert.equal(bytes.readUInt32LE(bytes.length-22),0x06054b50);assert.equal(bytes.readUInt16LE(bytes.length-12),files.size);
 const sheet=files.get(parts[5]),styles=files.get(parts[4]);
 assert.match(files.get(parts[2]),/<sheet name="Timesheet" sheetId="1" r:id="rId1"\/>/);
 assert.match(files.get(parts[2]),/calcMode="auto".*iterate="0"/);
 assert.doesNotMatch(files.get(parts[2]),/state="hidden"/);
 return {files,sheet,styles,text:[...files.values()].join('\n')};
}
export function numeric(sheet,heading,value){
 assert.match(sheet,new RegExp('>'+heading+'</t></is></c>(?:<c[^>]*>(?:[^<]|<(?!\\/c>))*<\\/c>){0,4}<c [^>]* t="n"><v>'+String(value).replace('.','[.]')+'</v>'));
}
