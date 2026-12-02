import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {request} from 'node:http';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {createCookbookServer} from '../services/cookbook-api/server.mjs';

const publicHost='cookbook-test.example';
const origin='https://'+publicHost;

test('Railway 没有持久盘或公网域名时中止启动',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'cookbook-cloud-config-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const run=env=>spawnSync(process.execPath,['services/cookbook-api/main.mjs'],{
    encoding:'utf8',env:{RAILWAY_ENVIRONMENT_ID:'test',...env},
  });
  const missingVolume=run({RAILWAY_PUBLIC_DOMAIN:publicHost});
  assert.notEqual(missingVolume.status,0);
  assert.match(missingVolume.stderr,/持久磁盘/);
  const missingDomain=run({RAILWAY_VOLUME_MOUNT_PATH:directory});
  assert.notEqual(missingDomain.status,0);
  assert.match(missingDomain.stderr,/访问域名/);
});

test('云端试用：口令保护、收录和照片在重启后保留', async t=>{
  const directory=await mkdtemp(join(tmpdir(),'cookbook-cloud-restart-'));
  const password=randomUUID();
  let service;
  async function stop() {
    if (!service) return;
    await new Promise(done=>service.server.close(done));
    service.store.close();
    service=undefined;
  }
  t.after(async()=>{await stop();await rm(directory,{recursive:true,force:true});});
  assert.throws(()=>createCookbookServer({directory,publicHost}),/COOKBOOK_INITIAL_PASSWORD/);
  async function start(initialPassword) {
    service=createCookbookServer({directory,publicHost,initialPassword});
    await new Promise((done,reject)=>service.server.once('error',reject).listen(0,'127.0.0.1',done));
  }
  function call(path,{data,headers={},method=data===undefined?'GET':'POST'}={}) {
    return new Promise((done,reject)=>{
      const req=request({host:'127.0.0.1',port:service.server.address().port,path,method,
        headers:{host:publicHost,origin,cookie,'Idempotency-Key':randomUUID(),...headers}},res=>{
        const chunks=[];
        res.on('data',chunk=>chunks.push(chunk));
        res.on('end',()=>{
          const bytes=Buffer.concat(chunks);
          done({status:res.statusCode,headers:res.headers,bytes,
            data:res.headers['content-type']?.includes('json')?JSON.parse(bytes):null});
        });
        res.on('error',reject);
      });
      req.on('error',reject);
      req.end(Buffer.isBuffer(data)?data:JSON.stringify(data));
    });
  }
  let cookie='';
  await start(password);
  assert.equal((await call('/healthz',{headers:{host:'healthcheck.railway.app'}})).status,200);
  assert.equal((await call('/api/status',{headers:{host:'healthcheck.railway.app'}})).status,403);
  const status=(await call('/api/status')).data;
  assert.equal(status.initialized,true);
  assert.equal(status.canSetup,false);
  assert.equal(status.storage,'cloud');
  assert.equal((await call('/api/setup',{data:{password}})).status,403);
  assert.equal((await call('/api/recipes')).status,401);
  const login=()=>call('/api/login',{data:{password}});
  const signed=await login();
  assert.equal(signed.status,200);
  assert.match(signed.headers['set-cookie'][0],/; Secure/);
  cookie=signed.headers['set-cookie'][0].split(';')[0];
  assert.equal((await call('/api/imports/preview',{data:{text:'芝麻糊'},headers:{origin:'https://other.example'}})).status,403);
  assert.equal((await call('/app')).status,200);
  const text='菜名：黑芝麻糊\n食材：黑芝麻、红枣';
  const preview=await call('/api/imports/preview',{data:{text}});
  assert.equal(preview.status,200);
  const imported=await call('/api/imports',{data:{text,entries:preview.data.entries}});
  assert.equal(imported.status,200);
  const recipeId=imported.data.recipes[0].id;
  const generated=await sharp({create:{width:8,height:8,channels:3,background:'tan'}}).png().toBuffer();
  const upload=await call('/api/photos',{data:generated});
  assert.equal(upload.status,200);
  const photoPath='/api/photos/'+upload.data.id;
  const image=await call(photoPath);
  assert.equal(image.headers['content-type'],'image/jpeg');
  const note='下次多放点红枣，浓稠度刚好';
  const entry=await call('/api/entries',{data:{recipeId,day:status.today}});
  assert.equal(entry.status,200);
  const saved=await call('/api/entries/'+entry.data.id,{method:'PATCH',data:{
    revision:entry.data.revision,day:status.today,note,tags:[],photoIds:[upload.data.id],
  }});
  assert.equal(saved.status,200);
  await stop();
  await start();
  cookie='';
  assert.equal((await call(photoPath)).status,401);
  const again=await login();
  assert.equal(again.status,200);
  cookie=again.headers['set-cookie'][0].split(';')[0];
  const recipe=await call('/api/recipes/'+recipeId);
  assert.equal(recipe.data.name,'黑芝麻糊');
  assert.equal(recipe.data.entries[0].note,note);
  assert.deepEqual(recipe.data.entries[0].photos,[upload.data.id]);
  assert.deepEqual((await call(photoPath)).bytes,image.bytes);
});
