// Opt-in migration; legacy clients use the same Web Lock and fail closed on this marker.
import {createStore,STORAGE_KEY} from './store.mjs?v=ledger1';
export const LEDGER_MARKER='{"format":"Timekeeping Studio IndexedDB","version":1}';
export const LEDGER_CHANGE='timekeeping-studio:ledger-change';
const DB_NAME='timekeeping-studio-ledger', TABLE='archive', RECORD='current';
const unavailable=()=>new Error('IndexedDB storage is unavailable. Your saved archive was not replaced. Reopen this browser or restore a private JSON backup on another device.');
export function indexedLedger(factory){
  async function use(mode,operation,existingOnly=false){
    if(!factory)throw unavailable();
    const db=await new Promise((resolve,reject)=>{
      let request,finished=false;
      try{request=factory.open(DB_NAME,1);}catch{reject(unavailable());return;}
      request.onupgradeneeded=()=>{
        if(existingOnly){request.transaction.abort();return;}
        request.result.createObjectStore(TABLE);
      };
      request.onerror=request.onblocked=()=>{finished=true;reject(unavailable());};
      request.onsuccess=()=>{if(finished)request.result.close();else resolve(request.result);};
    });
    try{
      return await new Promise((resolve,reject)=>{
        let tx,request;
        try{tx=db.transaction(TABLE,mode);request=operation(tx.objectStore(TABLE));}
        catch{reject(unavailable());return;}
        tx.oncomplete=()=>resolve(request.result);
        tx.onerror=tx.onabort=()=>reject(unavailable());
      });
    }finally{db.close();}
  }
  return {read:()=>use('readonly',s=>s.get(RECORD),true),write:value=>use('readwrite',s=>s.put(value,RECORD)),erase:()=>use('readwrite',s=>s.delete(RECORD))};
}

// This rollback build does not interpret or edit V2 cards. Keep the exact
// bytes so that a V2-capable build can validate them and restore as usual.
export async function unmodifiedV2Recovery(storage,locks,ledger){
  const capture=async()=>{
    const source=storage.getItem(STORAGE_KEY);
    const raw=source===LEDGER_MARKER?await ledger.read():source;
    if(storage.getItem(STORAGE_KEY)!==source)throw new Error('The archive changed during backup. Download it again.');
    if(typeof raw!=='string')return null;
    let envelope;try{envelope=JSON.parse(raw);}catch{return null;}
    if(envelope?.format!=='Timekeeping Studio'||envelope.version!==2||!Array.isArray(envelope.records))return null;
    return raw;
  };
  return locks?.request?locks.request(STORAGE_KEY,{mode:'exclusive'},capture):capture();
}

export function createBrowserArchive(storage,locks,ledger,notify=()=>{},now){
  let cache=null,pending,writing=false;
  const reviews=new WeakMap();
  const raw=()=>storage.getItem(STORAGE_KEY);
  const isMigrated=()=>raw()===LEDGER_MARKER;
  const readLedger=async()=>{
    // Keep the last validated snapshot visible while a background refresh is pending.
    // Any mutation still rereads under the exclusive lock; stale reviews cannot commit.
    try{
      const value=await ledger.read();
      if(typeof value!=='string')throw unavailable();
      validate(value);
      cache=value;
    }catch(error){cache=null;throw error;}
  };
  const validate=value=>createStore({getItem:()=>value},null).read();
  const locked=action=>{
    if(!locks?.request)throw new Error('Safe multi-tab saving is unavailable in this browser. Existing cards were not changed.');
    return locks.request(STORAGE_KEY,{mode:'exclusive'},action);
  };
  const io={
    getItem(){
      const value=raw();
      if(value!==LEDGER_MARKER)return value;
      if(cache===null)throw unavailable();
      return cache;
    },
    setItem(key,value){
      if(!isMigrated()){storage.setItem(key,value);return;}
      if(!writing)throw unavailable();
      pending=value;
    }
  };
  const emit=()=>{try{notify();}catch{/* A notification failure never undoes a committed save. */}};
  const writeLocks=locks?.request?{request:(_key,_options,action)=>locked(async()=>{
    if(!isMigrated())return action();
    await readLedger();
    pending=undefined;writing=true;
    try{
      const value=await action();
      if(pending!==undefined){
        await ledger.write(pending);
        cache=pending;
        emit();
      }
      return value;
    }finally{writing=false;pending=undefined;}
  })}:null;
  const store=createStore(io,writeLocks,now);
  return Object.assign(store,{
    isMigrated,
    async refresh(){
      if(!isMigrated())return;
      if(locks?.request)return locked(async()=>{if(isMigrated())await readLedger();});
      await readLedger();
    },
    previewMigration(){
      if(isMigrated())throw new Error('This browser already uses IndexedDB.');
      if(!locks?.request)throw new Error('Safe migration is not available in this browser.');
      const source=raw(),records=validate(source);
      const backup=createStore({getItem:()=>source},null).backup();
      const review=Object.freeze({count:records.length});
      reviews.set(review,{source,backup});
      return review;
    },
    async migrate(review){
      const reviewed=reviews.get(review);
      if(!reviewed)throw new Error('Review the archive again before upgrading storage.');
      reviews.delete(review);
      return locked(async()=>{
        if(raw()!==reviewed.source)throw new Error('Saved cards changed. Review the upgrade again; nothing was moved.');
        // Retain the original bytes until the durable copy has been read back and verified.
        // The exact normalized archive comparison includes every punch, rate and rule input;
        // no recalculation or lossy transformation is involved.
        try{
          await ledger.write(reviewed.backup);
          const copied=await ledger.read();
          if(copied!==reviewed.backup||validate(copied).length!==review.count)
            throw new Error('The new archive did not match the original.');
          if(raw()!==reviewed.source)throw new Error('Saved cards changed. Nothing was moved.');
          storage.setItem(STORAGE_KEY,LEDGER_MARKER);
          cache=copied;
        }catch(error){
          // Never remove the old archive; if publishing the marker failed it is still authoritative.
          if(raw()!==LEDGER_MARKER){try{await ledger.erase();}catch{}}
          throw new Error('Storage upgrade did not finish. The original saved archive remains unchanged. '+error.message,{cause:error});
        }
        emit();
        return review.count;
      });
    }
  });
}
