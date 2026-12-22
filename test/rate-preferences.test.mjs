import assert from 'node:assert/strict';
import test from 'node:test';
import {createRatePreference,prepareRateFill,normalizeRate,RATE_PREFERENCE_KEY} from '../src/core/rate-preferences.mjs';
const base={mode:'weekly',start:'2026-12-14',weekAt:'00:00',timeMode:'wall',zone:'America/New_York',federalOvertime:false,hideRate:false};
const shift=(date,rate='',inTime='09:00',out='17:00')=>({date,in:inTime,out,meal:'30',rate,kind:'work'});
test('apply fills only complete worked rows with no existing rate; zero is an existing rate',()=>{
  const card={...base,rows:[shift('2026-12-14'),shift('2026-12-15','0'),shift('2026-12-16','29.50'),{date:'2026-12-17',kind:'leave',leaveMinutes:'480',rate:''},{date:'2026-12-18',kind:'work',in:'',out:'',rate:''}]};
  const before=structuredClone(card);
  assert.deepEqual(prepareRateFill(card,'21.5'),{rate:'21.50',indices:[0]});
  assert.deepEqual(card,before);
});
test('invalid, overlapping and hidden-pay cards cannot be bulk filled',()=>{
  assert.throws(()=>prepareRateFill({...base,rows:[shift('2026-12-14','','09:00','')]},'20'),/invalid shifts/);
  assert.throws(()=>prepareRateFill({...base,rows:[shift('2026-12-14'),shift('2026-12-14','','12:00','18:00')]},'20'),/invalid shifts/);
  assert.throws(()=>prepareRateFill({...base,hideRate:true,rows:[shift('2026-12-14')]},'20'),/Show pay/);
});
test('validate numeric rates without interpreting blank, rounding, negative or excessive input',()=>{
  for(const invalid of ['',20,'-1','1.001','100000',' 1','1e2'])assert.throws(()=>normalizeRate(invalid));
  assert.equal(normalizeRate('0'),'0.00');assert.equal(normalizeRate('99999.99'),'99999.99');
});
test('optional preference independent of cards; invalid saved values are never applied',()=>{
  const data=new Map([['timekeeping-studio:v1','archive']]);
  const storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
  const prefs=createRatePreference(storage);
  assert.equal(prefs.read(),null);assert.equal(prefs.save('23.5'),'23.50');
  assert.equal(prefs.read(),'23.50');
  assert.throws(()=>prefs.save('bad'));assert.equal(prefs.read(),'23.50');
  data.set(RATE_PREFERENCE_KEY,'{"version":2,"rate":"20"}');assert.throws(()=>prefs.read());
  prefs.clear();assert.equal(prefs.read(),null);assert.equal(data.get('timekeeping-studio:v1'),'archive');
});
