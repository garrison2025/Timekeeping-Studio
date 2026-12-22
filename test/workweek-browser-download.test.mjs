import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {readCompletedWorkweekCsv} from '../scripts/browser-saved-workweek.mjs';
const filename='timesheet-2026-12-01.csv',frameId='w4-frame';
const starts=(guid,f=frameId,name=filename)=>({method:'Browser.downloadWillBegin',params:{guid,frameId:f,suggestedFilename:name}});
const finishes=(guid,receivedBytes,state='completed')=>({method:'Browser.downloadProgress',params:{guid,state,receivedBytes}});
const csv='\uFEFF"Estimated gross USD","$950.00"\r\n"Fixed workweek anchor","2026-12-05 00:00 · America/New_York"\r\n"Pay date","2026-12-23"\r\n';

test('native download witness ignores stale, wrong frame/file and wrong GUID; placeholder waits until complete bytes',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'tk-w4-download-')),p=join(dir,filename);
 try{
  await writeFile(p,'');
  // The former runner treated a successful read of the existing file as a
  // finished download. This is the exact failing premise recorded by CI.
  assert.equal(await readFile(p,'utf8'),'');
  const events=[starts('preexisting'),finishes('preexisting',Buffer.byteLength(csv))];
  let tick=0,reads=0;
  const result=await readCompletedWorkweekCsv(events,{filename,frameId,attempts:6,trigger:async()=>{
   events.push(starts('other-frame','unrelated-frame'),finishes('other-frame',Buffer.byteLength(csv)),starts('other-file',frameId,'unrelated.csv'),finishes('other-file',Buffer.byteLength(csv)),starts('actual'));
  },read:async()=>{reads++;assert.ok(tick>=2,'never read before matching GUID completion');return readFile(p,'utf8');},pause:async()=>{
   tick++;
   if(tick===1)events.push(finishes('stranger',Buffer.byteLength(csv)));
   if(tick===2)events.push(finishes('actual',Buffer.byteLength(csv)));
   // Even if completion precedes a usable directory entry, zero bytes cannot
   // be treated as success and content assertions will receive only full bytes.
   if(tick===3)await writeFile(p,csv);
  }});
  assert.equal(reads,2);assert.equal(result,csv);assert.match(result,/"Estimated gross USD","\$950\.00"/);
  assert.match(result,/"Fixed workweek anchor","2026-12-05 00:00 · America\/New_York"/);assert.match(result,/"Pay date","2026-12-23"/);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('native download witness fails on missing, canceled, or empty completion instead of passing',async()=>{
 for(const [mode,error] of [['missing',/expected GUID/],['canceled',/Chromium canceled/],['zero',/completed a nonempty/]]){
  const events=[];let readCount=0;
  await assert.rejects(()=>readCompletedWorkweekCsv(events,{filename,frameId,attempts:2,trigger:async()=>{
    events.push(starts('actual'));
    if(mode==='canceled')events.push(finishes('actual',0,'canceled'));
    if(mode==='zero')events.push(finishes('actual',0));
  },pause:async()=>{},read:async()=>{readCount++;return '';}}),error);
  assert.equal(readCount,0);
 }
});
