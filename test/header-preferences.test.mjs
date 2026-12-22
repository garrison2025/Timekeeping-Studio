import assert from 'node:assert/strict';
import test from 'node:test';
import {createHeaderPreference,headerFill,HEADER_PREFERENCE_KEY} from '../src/core/header-preferences.mjs';
const header={company:'Example & Co.',employee:'Sample Employee',department:'Support'};
function fixture(){
  const bytes=new Map([['timekeeping-studio:v1','archive']]);
  const storage={getItem:k=>bytes.get(k)??null,setItem:(k,v)=>bytes.set(k,v),removeItem:k=>bytes.delete(k)};
  return {bytes,prefs:createHeaderPreference(storage)};
}
test('optional header profile stores only three fields, independently of cards',()=>{
  const {bytes,prefs}=fixture();assert.equal(prefs.read(),null);
  assert.deepEqual(prefs.save({...header,signature:'not saved',notes:'not saved',rate:'40'}),header);
  assert.deepEqual(prefs.read(),header);
  assert.deepEqual(JSON.parse(bytes.get(HEADER_PREFERENCE_KEY)),{version:1,header});
  prefs.clear();assert.equal(prefs.read(),null);assert.equal(bytes.get('timekeeping-studio:v1'),'archive');
});
test('fill only genuinely empty fields, not text or whitespace already entered',()=>{
  const current={company:'Other Company',employee:'',department:' ',notes:'keep'};
  assert.deepEqual(headerFill(current,header),{employee:'Sample Employee'});
  assert.equal(current.employee,'');
});
test('invalid replacement leaves the existing profile intact; incompatible data is never applied',()=>{
  const {bytes,prefs}=fixture();prefs.save(header);
  const original=bytes.get(HEADER_PREFERENCE_KEY);
  for(const invalid of [{...header,company:'a'.repeat(151)},{company:' ',employee:'',department:''},{...header,employee:42}]){
    assert.throws(()=>prefs.save(invalid));assert.equal(bytes.get(HEADER_PREFERENCE_KEY),original);
  }
  for(const raw of ['{',JSON.stringify({version:2,header}),JSON.stringify({version:1,header:{...header,notes:'x'}})]){
    bytes.set(HEADER_PREFERENCE_KEY,raw);assert.throws(()=>prefs.read());assert.equal(bytes.get(HEADER_PREFERENCE_KEY),raw);
  }
});
test('storage errors are not reported as saved or cleared',()=>{
  const fail=()=>{throw Error('denied')},prefs=createHeaderPreference({getItem:fail,setItem:fail,removeItem:fail});
  for(const action of [()=>prefs.read(),()=>prefs.save(header),()=>prefs.clear()])assert.throws(action,/denied/);
});
