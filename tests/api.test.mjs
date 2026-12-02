import {test} from 'node:test';
import {request as httpRequest} from 'node:http';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {createCookbookServer} from '../services/cookbook-api/server.mjs';
import {backupCookbook} from '../scripts/backup.mjs';

async function fixture(t) {
  const root=await mkdtemp(join(tmpdir(),'cookbook-api-test-'));
  const {server,store}=createCookbookServer({directory:join(root,'data')});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));store.close();await rm(root,{recursive:true,force:true});});
  const base='http://127.0.0.1:'+server.address().port;let cookie='';
  async function request(path,{method='GET',body,key,anonymous=false,headers={}}={}) {
    const response=await fetch(base+path,{method,headers:{...(anonymous?{}:{cookie}),...(body!==undefined?{'Content-Type':'application/json'}:{}),...(key?{'Idempotency-Key':key}:{}),...headers},body:body===undefined?undefined:JSON.stringify(body)});
    if(response.headers.get('set-cookie'))cookie=response.headers.get('set-cookie').split(';')[0];
    return {status:response.status,data:await response.json(),headers:response.headers};
  }
  const send=(path,body,key=randomUUID(),method='POST')=>request(path,{method,body,key});
  const login=()=>request('/api/setup',{method:'POST',body:{password:'test-passphrase-2026'}});
  const recipes=async()=>{const {data}=await request('/api/examples');const preview=await send('/api/imports/preview',{text:data.four});return {text:data.four,entries:preview.data.entries,url:'https://example.com/video?utm_source=test'};};
  const create=async()=>{const input=await recipes();return (await send('/api/imports',input)).data.recipes;};
  const today=(await request('/api/status')).data.today;
  return {root,base,store,request,send,login,recipes,create,today,getCookie:()=>cookie};
}

test('私人访问：初始化、登录、来源检查及静态文件边界',async t=>{
  const f=await fixture(t);
  assert.equal((await f.request('/api/recipes')).status,401);
  assert.equal((await f.login()).status,200);
  assert.equal((await f.request('/api/status')).data.authenticated,true);
  assert.equal((await f.login()).status,409);
  assert.equal((await f.request('/api/recipes',{anonymous:true})).status,401);
  assert.equal((await f.request('/api/imports/preview',{method:'POST',body:{},headers:{Origin:'https://unrelated.test'}})).status,403);
  const hostileStatus=await new Promise((resolve,reject)=>{const req=httpRequest(f.base+'/api/status',{headers:{Host:'evil.test'}},res=>{res.resume();resolve(res.statusCode);});req.on('error',reject);req.end();});
  assert.equal(hostileStatus,403);
  assert.equal((await fetch(f.base+'/.env')).status,404);
  assert.equal((await fetch(f.base+'/.local/cookbook.sqlite')).status,404);
  const app=await fetch(f.base+'/app');assert.equal(app.status,200);assert.match(app.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  await f.send('/api/logout',{});
  assert.equal((await f.request('/api/recipes')).status,401);
  assert.equal((await f.send('/api/login',{password:'wrong-password'})).status,401);
  assert.equal((await f.send('/api/login',{password:'test-passphrase-2026'})).status,200);
});

test('四菜收录：原文用量、缺项、备料要点和只收所选菜',async t=>{
  const f=await fixture(t);await f.login();const input=await f.recipes();
  assert.equal(input.entries.length,4);
  const [milk,purple,egg,noodles]=input.entries;
  assert.deepEqual(milk.items.find(i=>i[0]==='纯牛奶'),['纯牛奶','500 毫升']);
  assert.ok(milk.prep.some(s=>s.includes('冷藏4小时以上')));
  assert.ok(milk.prep.some(s=>s.includes('160度烤20分钟')));
  assert.equal(purple.items.length,6);assert.ok(purple.items.every(i=>i[1]==='用量未写'));
  assert.ok(purple.prep.some(s=>s.includes('23分钟')));
  assert.ok(egg.tips.some(s=>s.includes('半凝固')));assert.ok(!egg.tips.some(s=>s.includes('69元')));
  assert.deepEqual(noodles.items.find(i=>i[0]==='食用油'),['食用油','用量未写']);
  const key=randomUUID(),selected={...input,entries:[milk,purple]};
  const first=await f.send('/api/imports',selected,key),retry=await f.send('/api/imports',selected,key);
  assert.equal(first.status,200);assert.deepEqual(first.data,retry.data);
  assert.equal((await f.send('/api/imports',input,key)).status,409);
  const again=await f.send('/api/imports',selected);assert.ok(again.data.recipes.every(r=>r.status==='existing'));
  assert.equal((await f.request('/api/recipes')).data.recipes.length,2);
  const search=(await f.request('/api/recipes?q='+encodeURIComponent('牛奶'))).data.recipes;assert.equal(search.length,1);
  const detail=(await f.request('/api/recipes/'+search[0].id)).data;
  assert.equal(detail.current.source,'https://example.com/video');assert.equal(detail.versions.length,1);
  assert.equal((await f.send('/api/imports',{...selected,url:'javascript:alert(1)'})).status,400);
  assert.equal((await f.send('/api/imports',{...input,entries:[milk,milk]})).status,400);
  assert.equal((await f.request('/api/recipes')).data.recipes.length,2);
});

test('方子版本：需明确采用，历史下厨保留旧用量',async t=>{
  const f=await fixture(t);await f.login();const [r]=await f.create();
  const original=(await f.request('/api/recipes/'+r.id)).data;
  const entry=(await f.send('/api/entries',{recipeId:r.id,day:f.today})).data;
  const changed=structuredClone(original.current.content);changed.items[0][1]='3 个';
  const added=await f.send('/api/imports',{url:'https://example.com/b',entries:[changed],targetRecipeId:r.id});
  assert.equal(added.data.recipes[0].status,'version_added');
  let recipe=(await f.request('/api/recipes/'+r.id)).data;
  assert.equal(recipe.current.id,original.current.id);
  const versionId=added.data.recipes[0].versionId;
  assert.equal((await f.send('/api/recipes/'+r.id+'/adopt',{versionId,revision:recipe.revision})).status,200);
  assert.equal((await f.send('/api/recipes/'+r.id+'/adopt',{versionId,revision:recipe.revision})).status,409);
  recipe=(await f.request('/api/recipes/'+r.id)).data;
  assert.equal(recipe.current.content.items[0][1],'3 个');
  const old=(await f.request('/api/entries/'+entry.id)).data;
  assert.equal(old.version.id,original.current.id);assert.equal(old.version.content.items[0][1],'2 个');
});

test('下厨次数、同日复用、实际日期、最近有内容的手记和冲突保护',async t=>{
  const f=await fixture(t);await f.login();const [r]=await f.create();
  await f.send('/api/recipes/'+r.id+'/pin',{pinned:true});
  const responses=await Promise.all([f.send('/api/entries',{recipeId:r.id,day:f.today}),f.send('/api/entries',{recipeId:r.id,day:f.today})]);
  assert.equal(responses[0].data.id,responses[1].data.id);
  const entry=responses[0].data;
  let recipe=(await f.request('/api/recipes/'+r.id)).data;assert.equal(recipe.count,1);assert.equal(recipe.pinned,false);
  const yesterday=new Date(Date.parse(f.today+'T12:00:00Z')-86400000).toISOString().slice(0,10);
  const edit={revision:entry.revision,day:yesterday,note:'下次多放点红枣，浓稠度刚好',tags:['好吃'],photoIds:[]},key=randomUUID();
  const saved=await f.send('/api/entries/'+entry.id,edit,key,'PATCH');
  assert.equal(saved.status,200);assert.deepEqual((await f.send('/api/entries/'+entry.id,edit,key,'PATCH')).data,saved.data);
  assert.equal((await f.send('/api/entries/'+entry.id,edit,randomUUID(),'PATCH')).status,409);
  const newer=await f.send('/api/entries',{recipeId:r.id,day:f.today});assert.equal(newer.status,200);
  recipe=(await f.request('/api/recipes/'+r.id)).data;assert.equal(recipe.count,2);assert.equal(recipe.lastDay,f.today);assert.equal(recipe.latestNote.day,yesterday);
  assert.equal((await f.request('/api/calendar?month='+yesterday.slice(0,7))).data.entries.filter(e=>e.day===yesterday).length,1);
  await f.send('/api/entries',{recipeId:r.id,day:f.today,again:true});
  const choose=await f.send('/api/entries',{recipeId:r.id,day:f.today});assert.equal(choose.status,409);assert.equal(choose.data.entries.length,2);
  assert.equal((await f.send('/api/entries',{recipeId:r.id,day:'2026-02-30'})).status,400);
  assert.equal((await f.send('/api/entries',{recipeId:r.id,day:'2099-01-01'})).status,400);
  assert.equal((await f.request('/api/recipes/'+r.id)).data.count,3);
});

test('照片：解码处理、私人访问、归属检查及失败回滚',async t=>{
  const f=await fixture(t);await f.login();const [r,other]=await f.create();
  const e=(await f.send('/api/entries',{recipeId:r.id,day:f.today})).data;
  const otherEntry=(await f.send('/api/entries',{recipeId:other.id,day:f.today})).data;
  const image=await sharp({create:{width:12,height:10,channels:3,background:'#C86F4D'}}).png().toBuffer();
  const response=await fetch(f.base+'/api/photos',{method:'POST',headers:{cookie:f.getCookie()},body:image});
  assert.equal(response.status,200);const {id}=await response.json();
  assert.equal((await fetch(f.base+'/api/photos/'+id)).status,401);
  const photo=await fetch(f.base+'/api/photos/'+id,{headers:{cookie:f.getCookie()}});assert.equal(photo.headers.get('content-type'),'image/jpeg');
  assert.equal((await sharp(Buffer.from(await photo.arrayBuffer())).metadata()).format,'jpeg');
  const bad=await fetch(f.base+'/api/photos',{method:'POST',headers:{cookie:f.getCookie()},body:'invalid image'});assert.equal(bad.status,400);
  const input={day:f.today,note:'照片记录',tags:[],photoIds:[id]};
  assert.equal((await f.send('/api/entries/'+e.id,{...input,revision:e.revision},randomUUID(),'PATCH')).status,200);
  assert.equal((await f.send('/api/entries/'+otherEntry.id,{...input,revision:otherEntry.revision},randomUUID(),'PATCH')).status,400);
  const after=(await f.request('/api/entries/'+otherEntry.id)).data;assert.equal(after.note,'');assert.equal(after.revision,1);
  assert.deepEqual((await f.request('/api/entries/'+e.id)).data.photos,[id]);
});

test('在线备份和恢复：保留菜谱照片、恢复后重登、原库继续可用',async t=>{
  const f=await fixture(t);await f.login();const [r]=await f.create();
  const e=(await f.send('/api/entries',{recipeId:r.id,day:f.today})).data;
  const image=await sharp({create:{width:2,height:2,channels:3,background:'white'}}).png().toBuffer();
  const photo=await (await fetch(f.base+'/api/photos',{method:'POST',headers:{cookie:f.getCookie()},body:image})).json();
  await f.send('/api/entries/'+e.id,{day:f.today,note:'会保留下来的话',revision:1,tags:[],photoIds:[photo.id]},randomUUID(),'PATCH');
  const destination=join(f.root,'backup');await backupCookbook(join(f.root,'data'),destination);
  await assert.rejects(backupCookbook(join(f.root,'data'),destination),{code:'EEXIST'});
  assert.equal(JSON.parse(await readFile(join(destination,'backup.json'),'utf8')).version,1);
  await assert.rejects(backupCookbook(join(f.root,'missing'),join(f.root,'failed')));
  await assert.rejects(readFile(join(f.root,'failed','cookbook.sqlite')),{code:'ENOENT'});
  const restored=createCookbookServer({directory:destination});
  try {
    assert.equal(restored.store.recipe(r.id).latestNote.note,'会保留下来的话');
    assert.equal(restored.store.one('SELECT COUNT(*) AS n FROM sessions').n,0);
    assert.equal((await readFile(join(destination,'photos',photo.id+'.jpg'))).length>0,true);
    assert.equal((await f.request('/api/status')).data.authenticated,true);
    assert.equal(restored.store.one('PRAGMA integrity_check').integrity_check,'ok');
  }finally{restored.store.close();}
});

test('分段不明时预览不选定多菜，两种草稿可供选择且不写库',async t=>{
  const f=await fixture(t);await f.login();
  const text='早餐饼\n【调面糊】\n食材：水100ml、面粉\n【调配汁】\n食材：水20ml、盐';
  const {data}=await f.send('/api/imports/preview',{text});
  assert.deepEqual(data.entries,[]);assert.equal(data.grouping.ask,true);
  assert.deepEqual(data.grouping.parts.map(e=>e.name),['调面糊','调配汁']);
  assert.equal(data.grouping.whole.name,'早餐饼');assert.equal(data.grouping.whole.raw,text);
  assert.equal((await f.request('/api/recipes')).data.recipes.length,0);
  assert.equal((await f.send('/api/imports',{text,entries:[data.grouping.whole]})).data.recipes.length,1);
  const noMatch=await f.send('/api/imports/preview',{text:text+'\n只收米糊'});
  assert.deepEqual(noMatch.data.entries,[]);assert.ok(noMatch.data.notice);assert.ok(!noMatch.data.grouping);
});

test('整段分享文案可贴入任一栏，同一个 Markdown 链接只识别一次', async t=>{
  const f=await fixture(t);await f.login();
  const url='http://xxx.xxx.xxx/xx/xx';
  const snippet='姜汁撞奶 ['+url+']('+url+') 快来小红书来查看，xxx';
  const text='食材：牛奶、生姜\n1. 榨姜汁，静置后把底部沉淀重新搅匀。\n2. 牛奶微微冒泡时离火。\n3. 冲入后静置，不要搅动。';
  for(const body of [{text:snippet+'\n'+text},{text,url:snippet},{url:snippet+'\n'+text}]) {
    const {data,status}=await f.send('/api/imports/preview',body);
    assert.equal(status,200);assert.deepEqual(data.source,{url,urls:[url]});
    assert.equal(data.entries[0].name,'姜汁撞奶');
    assert.ok(data.entries[0].raw.includes(text));
    assert.ok(!data.entries[0].raw.includes('快来小红书'));
  }
  const preview=(await f.send('/api/imports/preview',{text:snippet})).data;
  assert.equal(preview.entries[0].name,'姜汁撞奶');
  assert.deepEqual(preview.entries[0].items,[]);
});

test('保留链接参数和路由，多个不同原帖需要选定后才写库',async t=>{
  const f=await fixture(t);await f.login();
  const first='https://example.com/recipe_(home)?token=x%2By#/note/12';
  const second='https://example.org/b';
  const body={text:'菜名：蒸蛋\n食材：鸡蛋\n来源：['+second+']('+first+')。 另一份参考 '+second};
  const preview=(await f.send('/api/imports/preview',body)).data;
  assert.deepEqual(preview.source,{url:'',urls:[first,second]});
  const input={...body,entries:preview.entries};
  assert.equal((await f.send('/api/imports',input)).status,400);
  assert.equal((await f.send('/api/imports',{...input,selectedUrl:'https://other.example/'})).status,400);
  const saved=await f.send('/api/imports',{...input,selectedUrl:first});
  const id=saved.data.recipes[0].id;
  assert.equal((await f.request('/api/recipes/'+id)).data.current.source,first);
});

test('详细长步骤随各自方子保存，切换展开偏好不产生菜谱版本',async t=>{
  const f=await fixture(t);await f.login();
  const longStep='1. '+('轻轻折叠面团，直到表面变得光滑。'.repeat(1600))+'然后盖好。';
  const text='菜名：花卷\n食材：面粉\n'+longStep+'\n菜名：蒸蛋\n食材：鸡蛋\n1. 用细筛过滤两遍。';
  const preview=await f.send('/api/imports/preview',{text});
  const entries=preview.data.entries;
  assert.ok(entries[0].raw.includes(longStep));assert.ok(!entries[0].raw.includes('细筛'));
  assert.ok(!entries[1].raw.includes('折叠面团'));
  const body={text,entries:entries.map(e=>({...e,expandOriginal:true}))};
  const saved=await f.send('/api/imports',body);
  assert.equal(saved.status,200);
  const recipeId=saved.data.recipes[0].id;
  const recipe=(await f.request('/api/recipes/'+recipeId)).data;
  assert.equal(recipe.expandOriginal,true);assert.equal(recipe.current.content.raw,entries[0].raw);
  const updated=await f.send('/api/imports',{text,entries:[{...entries[0],expandOriginal:false}]});
  assert.equal(updated.data.recipes[0].status,'existing');
  const changed=(await f.request('/api/recipes/'+recipeId)).data;
  assert.equal(changed.expandOriginal,false);assert.equal(changed.versions.length,1);
});

test('同名异源先选择，批量收录不部分写入，同来源重复重试仍只有一条',async t=>{
  const f=await fixture(t);await f.login();
  const [original]=await f.create();
  const current=(await f.request('/api/recipes/'+original.id)).data.current;
  const entry=current.content;
  const input={entries:[{...entry,name:'单独的新菜'},entry],url:'https://example.com/another-short-link'};
  const rejected=await f.send('/api/imports',input);
  assert.equal(rejected.status,409);
  assert.equal(rejected.data.duplicates[0].candidates[0].id,original.id);
  assert.equal((await f.request('/api/recipes')).data.recipes.length,4);
  const attach={...input,duplicateChoices:[{name:entry.name,attach:original.id}]};
  const saved=await f.send('/api/imports',attach);
  assert.deepEqual(saved.data.recipes.map(r=>r.status),['created','version_added']);
  assert.equal(saved.data.recipes[1].id,original.id);
  const same=await f.send('/api/imports',input);
  assert.ok(same.data.recipes.every(r=>r.status==='existing'));
  const after=(await f.request('/api/recipes/'+original.id)).data;
  assert.equal(after.versions.length,2);assert.equal(after.current.id,current.id);
});

test('合并保留当前方子和历史用量、同日记录、照片、别名和来源',async t=>{
  const f=await fixture(t);await f.login();
  const [original]=await f.create();
  const path='/api/recipes/'+original.id;
  const a=(await f.request(path)).data;
  const entry={...a.current.content,items:[['红枣','3 颗']]};
  const input={entries:[entry],url:'https://example.com/second',duplicateChoices:[{name:entry.name,separate:true}]};
  const second=(await f.send('/api/imports',input)).data.recipes[0];
  assert.notEqual(second.id,original.id);
  const firstLog=(await f.send('/api/entries',{recipeId:original.id,day:f.today})).data;
  const secondLog=(await f.send('/api/entries',{recipeId:second.id,day:f.today})).data;
  const bytes=await sharp({create:{width:2,height:3,channels:3,background:'white'}}).png().toBuffer();
  const image=await (await fetch(f.base+'/api/photos',{method:'POST',headers:{cookie:f.getCookie()},body:bytes})).json();
  await f.send('/api/entries/'+secondLog.id,{revision:1,day:f.today,note:'减一点糖',tags:[],photoIds:[image.id]},randomUUID(),'PATCH');
  await f.send('/api/recipes/'+second.id+'/pin',{pinned:true});
  const source=(await f.request('/api/recipes/'+second.id)).data;
  const target=(await f.request(path)).data;
  const merge={revision:target.revision,duplicateId:second.id,duplicateRevision:source.revision};
  assert.equal((await f.send(path+'/merge',{...merge,duplicateRevision:1})).status,409);
  assert.equal((await f.send(path+'/merge',{...merge,duplicateId:original.id})).status,400);
  const key=randomUUID();
  assert.equal((await f.send(path+'/merge',merge,key)).status,200);
  assert.equal((await f.send(path+'/merge',merge,key)).status,200);
  const merged=(await f.request(path)).data;
  assert.equal(merged.count,2);assert.ok(merged.pinned);assert.equal(merged.current.id,a.current.id);
  assert.equal(merged.versions.length,2);
  const log=(await f.request('/api/entries/'+secondLog.id)).data;
  assert.deepEqual(log.version.content.items,[['红枣','3 颗']]);assert.deepEqual(log.photos,[image.id]);assert.equal(log.recipeId,original.id);
  assert.equal((await f.request('/api/entries/'+firstLog.id)).data.versionId,a.current.id);
  assert.equal((await f.request('/api/recipes/'+second.id)).data.id,original.id);
  assert.equal((await f.request('/api/calendar?month='+f.today.slice(0,7))).data.entries.length,2);
  const again=await f.send('/api/imports',{url:input.url,entries:input.entries});
  assert.equal(again.data.recipes[0].id,original.id);assert.equal(again.data.recipes[0].status,'existing');
});

test('删除与恢复同时作用于列表、照片和日历，同原帖再次收录需要明确恢复',async t=>{
  const f=await fixture(t);await f.login();const [r]=await f.create();
  const log=(await f.send('/api/entries',{recipeId:r.id,day:f.today})).data;
  const image=await sharp({create:{width:4,height:4,channels:3,background:'white'}}).png().toBuffer();
  const photo=await (await fetch(f.base+'/api/photos',{method:'POST',headers:{cookie:f.getCookie()},body:image})).json();
  await f.send('/api/entries/'+log.id,{revision:1,day:f.today,note:'放凉再吃',tags:[],photoIds:[photo.id]},randomUUID(),'PATCH');
  const path='/api/recipes/'+r.id;const current=(await f.request(path)).data;
  assert.equal((await f.send(path+'/trash',{revision:1})).status,409);
  const key=randomUUID();
  assert.equal((await f.send(path+'/trash',{revision:current.revision},key)).status,200);
  assert.equal((await f.send(path+'/trash',{revision:current.revision},key)).status,200);
  assert.equal((await f.request(path)).status,404);
  assert.equal((await f.request('/api/recipes')).data.recipes.length,3);
  assert.equal((await f.request('/api/calendar?month='+f.today.slice(0,7))).data.entries.length,0);
  assert.equal((await f.request('/api/entries/'+log.id)).status,404);
  const fetchPhoto=()=>fetch(f.base+'/api/photos/'+photo.id,{headers:{cookie:f.getCookie()}});
  assert.equal((await fetchPhoto()).status,404);
  const input={entries:[current.current.content],url:current.current.source};
  const conflict=await f.send('/api/imports',input);
  assert.equal(conflict.status,409);assert.equal(conflict.data.duplicates[0].deleted,true);
  const trash=(await f.request('/api/trash')).data.recipes[0];
  assert.equal(trash.id,r.id);assert.equal(trash.count,1);
  assert.equal((await f.send(path+'/restore',{revision:trash.revision})).status,200);
  assert.equal((await f.request('/api/entries/'+log.id)).data.note,'放凉再吃');
  assert.equal((await fetchPhoto()).status,200);
  assert.equal((await f.request('/api/calendar?month='+f.today.slice(0,7))).data.entries.length,1);
  const restored=(await f.request(path)).data;
  await f.send(path+'/trash',{revision:restored.revision});
  const res=await f.send('/api/imports',{...input,duplicateChoices:[{name:r.name,attach:r.id}]});
  assert.equal(res.data.recipes[0].id,r.id);
  assert.equal((await f.request('/api/trash')).data.recipes.length,0);
  assert.equal((await f.request(path)).data.count,1);
});
