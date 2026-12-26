import {spawn} from 'node:child_process';
import {join} from 'node:path';

const CALL_TIMEOUT=20000, STARTUP_TIMEOUT=18000, STOP_TIMEOUT=750;
const args=profile=>['--headless','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--no-first-run','--no-default-browser-check','--remote-debugging-pipe','--user-data-dir='+profile,'about:blank'];
const STDERR_CLASSES=[
  ['missing-shared-library',/error while loading shared libraries|cannot open shared object file/i],
  ['profile-in-use',/process[_ -]?singleton|user data directory is already in use|profile in use/i],
  ['debugging-pipe-descriptors',/remote debugging pipe file descriptors|remote-debugging-pipe.*not open/i],
  ['permission-or-sandbox',/permission denied|operation not permitted|no usable sandbox|sandbox.*(?:denied|failed)/i],
  ['resource-exhaustion',/resource temporarily unavailable|no space left|out of memory|too many open files/i],
];
const failure=(kind,message)=>Object.assign(new Error(message),{kind});
const STARTUP_REASONS=new Set(['request-timeout','process-error','process-exit','process-close','read-pipe-error','read-pipe-close','write-pipe-error','malformed-frame','bad-handshake','protocol-error']);
export const launchChrome=(executable,profile)=>spawn(executable,args(profile),{stdio:['ignore','ignore','pipe','pipe','pipe']});

function transport(child,onEvent){
  const read=child.stdio[4],write=child.stdio[3];
  let serial=0,tail=Buffer.alloc(0),pending=new Map(),stopped=null,exited=false,bytes=0,frames=0,stderrBytes=0,stderrTail='';
  const stderrClasses=new Set();
  let resolveExit;
  const done=new Promise(resolve=>{resolveExit=resolve;});
  const stopPending=(kind,message)=>{
    if(!stopped)stopped=failure(kind,message);
    for(const {reject,timer} of pending.values()){clearTimeout(timer);reject(stopped);}
    pending.clear();
  };
  child.on('error',()=>stopPending('process-error','Chrome process error'));
  child.on('exit',()=>stopPending('process-exit','Chrome process exited before replying'));
  child.on('close',()=>{exited=true;stopPending('process-close','Chrome process closed before replying');resolveExit();});
  child.stderr?.setEncoding('utf8');
  function classifyStderr(chunk){
    stderrBytes+=Buffer.byteLength(chunk);
    // Observe a bounded overlap for split messages. Never print any raw child bytes.
    const sample=stderrTail+chunk;
    for(const [kind,pattern] of STDERR_CLASSES)if(pattern.test(sample))stderrClasses.add(kind);
    stderrTail=sample.slice(-2300);
  }
  child.stderr?.on('data',classifyStderr);
  function finishStartup(){
    child.stderr?.off('data',classifyStderr);
    child.stderr?.resume(); // drain any later browser output without retaining it
    stderrTail='';
  }
  read.on('error',()=>stopPending('read-pipe-error','Chrome DevTools read error'));
  read.on('end',()=>stopPending('read-pipe-close','Chrome DevTools output pipe closed'));
  write.on('error',()=>stopPending('write-pipe-error','Chrome DevTools write error'));
  read.on('data',data=>{
    bytes+=data.length;tail=Buffer.concat([tail,data]);let split;
    while((split=tail.indexOf(0))>=0){
      const raw=tail.subarray(0,split);tail=tail.subarray(split+1);
      let message;
      try{message=JSON.parse(raw.toString('utf8'));}catch{stopPending('malformed-frame','Chrome sent a malformed DevTools frame');return;}
      frames++;
      if(message.id){
        const op=pending.get(message.id);
        if(op){pending.delete(message.id);clearTimeout(op.timer);message.error?op.reject(failure('protocol-error',message.error.message)):op.resolve(message.result);}
      }else onEvent(message);
    }
  });
  function call(method,params={},sessionId,timeout=CALL_TIMEOUT){
    if(stopped)return Promise.reject(stopped);
    const id=++serial;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{if(pending.delete(id))reject(failure('request-timeout',method+' timeout'));},timeout);
      pending.set(id,{resolve,reject,timer});
      write.write(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})})+'\0');
    });
  }
  async function stop(){
    if(exited)return;
    child.kill();
    let timer;
    await Promise.race([done,new Promise(resolve=>{timer=setTimeout(resolve,STOP_TIMEOUT);})]);
    clearTimeout(timer);
    if(!exited)child.kill('SIGKILL');
  }
  const report=()=>({pid:child.pid??null,exitCode:child.exitCode,signal:child.signalCode,receivedBytes:bytes,receivedFrames:frames,stderrBytes,stderrClasses:[...stderrClasses].sort()});
  return {call,stop,report,finishStartup};
}

export async function openChromeHarness(binary,base,{start=launchChrome,timeout=STARTUP_TIMEOUT,onEvent=()=>{},warn=message=>console.error(message)}={}){
  for(let attempt=1;attempt<=2;attempt++){
    const profile=join(base,'chrome-profile-'+attempt);
    const startAt=Date.now();
    let bridge,error,version;
    try{
      bridge=transport(start(binary,profile),onEvent);
      version=await bridge.call('Browser.getVersion',{},undefined,timeout);
      if(!version?.product||!version.protocolVersion)throw failure('bad-handshake','Chrome readiness reply omitted product or protocol version');
      bridge.finishStartup();
      return {cdp:bridge.call,stop:bridge.stop,version};
    }catch(e){error=e;}
    const waited=Date.now()-startAt, beforeCleanup=bridge?.report()??{pid:null};
    await bridge?.stop();
    const details=JSON.stringify({beforeCleanup,afterCleanup:bridge?.report()??null});
    const reason=STARTUP_REASONS.has(error?.kind)?error.kind:'startup-error';
    const description='Chrome startup attempt '+attempt+'/2 failed before any page or assertion after '+waited+' ms; Browser.getVersion readiness: '+reason+' '+details;
    if(attempt===2)throw new Error(description);
    warn(description);
  }
}
