import assert from 'node:assert/strict';
import test from 'node:test';
import {createShiftPreference,SHIFT_PREFERENCE_KEY} from '../src/core/shift-preferences.mjs';
const office={in:'09:00',out:'17:00',meal:'30',mealStart:'12:00'};
function fixture(){
  const data=new Map([['timekeeping-studio:v1','original archive bytes']]);
  const storage={getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)};
  return {data,storage,prefs:createShiftPreference(storage)};
}
test('one local reusable preset persists with only timing fields, never modifying the archive',()=>{
  const {data,storage,prefs}=fixture();
  assert.equal(prefs.read(),null);
  assert.deepEqual(prefs.save({...office,rate:'25',employee:'private'}),office);
  assert.deepEqual(createShiftPreference(storage).read(),office);
  assert.deepEqual(JSON.parse(data.get(SHIFT_PREFERENCE_KEY)),{version:1,preset:office});
  prefs.clear();assert.equal(prefs.read(),null);
  assert.equal(data.get('timekeeping-studio:v1'),'original archive bytes');
});
test('invalid or partially entered values cannot replace a saved schedule',()=>{
  const {data,prefs}=fixture();prefs.save(office);
  for(const partial of [{in:''},{out:'09:00'},{meal:'480'},{mealStart:'20:00'},{meal:'1.5'},{meal:'0'}]){
    const raw=data.get(SHIFT_PREFERENCE_KEY);
    assert.throws(()=>prefs.save({...office,...partial}));
    assert.equal(data.get(SHIFT_PREFERENCE_KEY),raw);
  }
});
test('overnight presets are reusable and invalid stored versions fail without touching bytes',()=>{
  const {prefs,data}=fixture();const night={in:'22:00',out:'06:30',meal:'30',mealStart:'02:00'};
  assert.deepEqual(prefs.save(night),night);
  for(const raw of ['bad json',JSON.stringify({version:2,preset:night}),JSON.stringify({version:1,preset:{...night,rate:'20'}})]){
    data.set(SHIFT_PREFERENCE_KEY,raw);assert.throws(()=>prefs.read());
    assert.equal(data.get(SHIFT_PREFERENCE_KEY),raw);
  }
  prefs.clear();assert.equal(prefs.read(),null);
});
test('storage denial is surfaced, not reported as success',()=>{
  const fail=()=>{throw new Error('storage denied')};
  const prefs=createShiftPreference({getItem:fail,setItem:fail,removeItem:fail});
  for(const action of [()=>prefs.read(),()=>prefs.save(office),()=>prefs.clear()])assert.throws(action,/storage denied/);
});
