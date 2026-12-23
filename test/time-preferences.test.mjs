import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeTimeSettings,prepareTimeSettings,createTimePreference,TIME_PREFERENCE_KEY} from '../src/core/time-preferences.mjs';
const pref={timeMode:'elapsed',zone:'America/Chicago',weekAt:'07:00',interval:15};
const card={start:'2026-12-14',mode:'weekly',timeMode:'wall',zone:'America/New_York',weekAt:'00:00',interval:1,rows:[{date:'2026-12-14',kind:'work',in:'',out:'',meal:'',rate:''}],company:'Keep me'};
test('apply validates the actual period without mutating the blank card',()=>{
  const copy=structuredClone(card);
  assert.deepEqual(prepareTimeSettings(card,pref),pref);
  assert.deepEqual(card,copy);
  assert.throws(()=>prepareTimeSettings({...card,start:'2026-03-08',rows:[]},{...pref,zone:'America/New_York',weekAt:'02:30'}),/does not exist/);
});
test('existing details and independent workweek anchors are protected',()=>{
  for(const item of [{rate:'0'},{in:'09:00'},{meal:'0'},{project:'P'},{kind:'leave'},{overnight:true},{startFold:'earlier'}]){
    assert.throws(()=>prepareTimeSettings({...card,rows:[{...card.rows[0],...item}]},pref),/no entered shifts/);
  }
  assert.throws(()=>prepareTimeSettings({...card,workweek:{}},pref),/fixed workweek/);
});
test('validate timezone, time mode, anchor and rounding before persistence',()=>{
  for(const invalid of [{...pref,zone:'No/SuchZone'},{...pref,zone:'+05:00'},{...pref,weekAt:'24:00'},{...pref,interval:3},{...pref,timeMode:'local'}])assert.throws(()=>normalizeTimeSettings(invalid));
});
test('only explicit time preferences are persisted, and corrupt or newer records remain unchanged',()=>{
 const data=new Map([['timekeeping-studio:v1','archive']]);
 const prefs=createTimePreference({getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)});
 assert.equal(prefs.read(),null);
 assert.deepEqual(prefs.save({...pref,workweek:{},start:'2020-01-01',rate:'20'}),pref);
 assert.deepEqual(prefs.read(),pref);
 const raw='{"version":2,"settings":{}}';data.set(TIME_PREFERENCE_KEY,raw);
 assert.throws(()=>prefs.read());assert.equal(data.get(TIME_PREFERENCE_KEY),raw);
 prefs.clear();assert.equal(prefs.read(),null);assert.equal(data.get('timekeeping-studio:v1'),'archive');
});
