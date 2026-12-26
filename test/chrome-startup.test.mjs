import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {openChromeHarness} from '../scripts/chrome-transport.mjs';

// These are ordinary controlled child processes used ONLY to prove error
// handling. The actual browser job cannot supply this test-only start helper.
const fixture="const fs=require('node:fs');const mode=process.argv[1];if(mode==='exit'){fs.writeSync(2,'error while loading shared libraries: FIXTURE-FILENAME-NOT-LOGGED.so\\n');process.exit(7);}else if(mode==='stall'){fs.writeSync(2,'Remote debugging pipe file descriptors are not open\\nAuthorization: Bearer FIXTURE-TOKEN-NOT-LOGGED\\nhttps://user:FIXTURE-USERINFO-NOT-LOGGED@host.test/path?code=FIXTURE-QUERY-NOT-LOGGED\\n');setInterval(()=>{},1000);}else{let t='';fs.createReadStream(null,{fd:3,encoding:'utf8',autoClose:false}).on('data',s=>{t+=s;let i;while((i=t.indexOf('\\0'))>=0){const q=JSON.parse(t.slice(0,i));t=t.slice(i+1);const result=q.method==='Browser.getVersion'?{id:q.id,result:{product:'Chrome/Test fixture',protocolVersion:'1.3'}}:{id:q.id,error:{message:'synthetic protocol failure'}};fs.writeSync(4,JSON.stringify(result)+'\\0');}});}";
function fake(modes){
  let i=0;const profiles=[],warnings=[];
  return {profiles,warnings,opts:{timeout:2000,warn:msg=>warnings.push(msg),start:(_binary,profile)=>{
    profiles.push(profile);
    return spawn(process.execPath,['-e',fixture,modes[i++]],{stdio:['ignore','ignore','pipe','pipe','pipe']});
  }}};
}
test('a stalled initial handshake is visible and recovers once with a different profile',async()=>{
  const x=fake(['stall','normal']);
  const api=await openChromeHarness('unused','/isolated-temporary-test',x.opts);
  try{
    assert.equal(api.version.product,'Chrome/Test fixture');
    assert.equal(x.profiles.length,2);assert.notEqual(x.profiles[0],x.profiles[1]);
    assert.match(x.warnings[0],/before any page or assertion.*Browser.getVersion readiness: request-timeout/);
    assert.match(x.warnings[0],/"receivedFrames":0/);
    assert.match(x.warnings[0],/debugging-pipe-descriptors/);
    assert.match(x.warnings[0],/"stderrBytes":\d+/);
    assert.doesNotMatch(x.warnings[0],/FIXTURE-(?:TOKEN|USERINFO|QUERY)|Authorization|file descriptors are not open/);
  }finally{await api.stop();}
});
test('two failed starts fail the gate and retain child diagnostics',async()=>{
  const x=fake(['exit','exit']);
  await assert.rejects(openChromeHarness('unused','/isolated-temporary-test',x.opts),e=>{
    assert.match(e.message,/attempt 2\/2.*before any page or assertion.*"exitCode":7.*missing-shared-library/);
    assert.doesNotMatch(e.message,/FIXTURE-FILENAME|while loading shared libraries/);
    assert.equal(e.cause,undefined);return true;
  });
  assert.equal(x.profiles.length,2);
  assert.match(x.warnings[0],/attempt 1\/2.*"exitCode":7/);
});
test('a live browser protocol failure is not a startup failure and cannot trigger retry',async()=>{
  const x=fake(['normal']);
  const api=await openChromeHarness('unused','/isolated-temporary-test',x.opts);
  try{
    await assert.rejects(api.cdp('Target.createBrowserContext'),/synthetic protocol failure/);
    assert.equal(x.profiles.length,1);assert.deepEqual(x.warnings,[]);
  }finally{await api.stop();}
});
