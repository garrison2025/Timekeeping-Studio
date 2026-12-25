import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,cpSync,readFileSync,existsSync,rmSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

test('public URLs and preview directives stay isolated even across rebuilds',t=>{
  const dir=mkdtempSync(join(tmpdir(),'studio-release-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  for(const folder of ['scripts','static','src'])cpSync(folder,join(dir,folder),{recursive:true});
  const build=origin=>execFileSync(process.execPath,['scripts/build.mjs'],{cwd:dir,
    env:{...process.env,TIMEKEEPING_PUBLIC_ORIGIN:origin},stdio:'pipe'});
  const dist=join(dir,'dist'),read=f=>readFileSync(join(dist,f),'utf8');
  const site='https://studio.example.com';
  for(const bad of ['https://branch.studio.pages.dev','http://studio.example.com',site+'/extra'])
    assert.throws(()=>build(bad),/custom origin/);
  build(site);
  const map=read('sitemap.xml');
  const pages=readdirSync(dist,{recursive:true}).filter(f=>f.endsWith('index.html'));
  assert.equal(pages.length,12);
  assert.equal(map.match(/<loc>/g).length,11);
  assert.ok(read('robots.txt').includes('Sitemap: '+site+'/sitemap.xml'));
  const descriptions=new Set();
  for(const file of pages){
    const html=read(file),path='/'+file.replaceAll('\\','/').slice(0,-10);
    const privatePage=path==='/my-timesheets/';
    assert.equal(html.includes('noindex, follow'),privatePage);
    assert.equal(map.includes('<loc>'+site+path+'</loc>'),!privatePage);
    assert.equal(html.includes('rel="canonical" href="'+site+path+'"'),!privatePage);
    assert.equal((html.match(/rel="canonical"/g)||[]).length,Number(!privatePage));
    assert.equal(html.match(/<h1>/g)?.length,1);
    const description=html.match(/name="description" content="([^"]+)"/)?.[1];
    assert.ok(description&&!descriptions.has(description));
    descriptions.add(description);
    const ids=[...html.matchAll(/\sid="([^"]+)"/g)].map(m=>m[1]);
    assert.equal(ids.length,new Set(ids).size,path);
  }
  build('');
  assert.ok(!existsSync(join(dist,'sitemap.xml')));
  assert.equal(read('robots.txt'),'User-agent: *\nAllow: /\n');
  for(const file of pages){
    assert.match(read(file),/noindex, follow/);
    assert.doesNotMatch(read(file),/rel="canonical"/);
  }
});
