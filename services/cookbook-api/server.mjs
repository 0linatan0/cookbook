import {createServer} from 'node:http';
import {randomBytes,createHash,scryptSync,timingSafeEqual,randomUUID} from 'node:crypto';
import {readFile,writeFile,rename,unlink} from 'node:fs/promises';
import {join,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {networkInterfaces} from 'node:os';
import {createRequire} from 'node:module';
import sharp from 'sharp';
import {z} from 'zod';
import {CookbookStore} from './store.mjs';
import {AppError,importInput,sourceInput,entryInput,entryEdit,adoptInput,localDay} from '../../packages/contracts/index.mjs';

import {sharedPost} from '../../packages/contracts/shared-post.mjs';

const require=createRequire(import.meta.url);
const parser=require('../../高保真原型/collect-data.js');
const project=fileURLToPath(new URL('../../',import.meta.url));
const digest=value=>createHash('sha256').update(value).digest('hex');
const passwordSchema=z.object({password:z.string().min(8,'口令至少 8 位。').max(200)});
const safeEqual=(a,b)=>a.length===b.length && timingSafeEqual(Buffer.from(a),Buffer.from(b));
const loopback=address=>['127.0.0.1','::1','::ffff:127.0.0.1'].includes(address);

async function body(request,limit=200000) {
  let size=0;const chunks=[];
  for await (const chunk of request) {size+=chunk.length;if(size>limit) throw new AppError(413,'内容太大，请分开保存。');chunks.push(chunk);}
  return Buffer.concat(chunks);
}
async function jsonBody(request,limit) {
  try {return JSON.parse((await body(request,limit)).toString('utf8'));}
  catch(error) {if(error instanceof AppError) throw error;throw new AppError(400,'内容格式有误，请重新提交。');}
}
function json(response,status,value,headers={}) {
  response.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff',...headers});
  response.end(JSON.stringify(value));
}

export function createCookbookServer({directory,timeZone='Asia/Shanghai',publicHost,secureCookie=Boolean(publicHost),initialPassword}={}) {
  const store=new CookbookStore(directory,timeZone);
  const hosts=new Set(publicHost ? [publicHost.toLowerCase()] : ['localhost','127.0.0.1','[::1]']);
  if (!publicHost) {
    for (const list of Object.values(networkInterfaces())) for(const entry of list || []) hosts.add(entry.address);
  }
  function setPassword(password) {
    const salt=randomBytes(16).toString('hex');
    const key=scryptSync(password,salt,64).toString('hex');
    store.put('INSERT INTO settings VALUES (?,?)','password',JSON.stringify({salt,key}));
  }
  // 云端口令只初始化一次，重新部署沿用持久盘中已有的口令。
  if (publicHost) {
    try {
      store.transaction(()=>{
        if (store.one("SELECT 1 FROM settings WHERE key='password'")) return;
        if (!passwordSchema.safeParse({password:initialPassword}).success) {
          throw new Error('首次云端启动需要配置 COOKBOOK_INITIAL_PASSWORD（8 至 200 个字符）。');
        }
        setPassword(initialPassword);
      });
    } catch(error) {store.close();throw error;}
  }
  const attempts=new Map();
  const authenticated=request=>{
    const token=(request.headers.cookie || '').split(';').map(s=>s.trim()).find(s=>s.startsWith('cookbook_session='))?.slice(17);
    return token && store.one('SELECT hash FROM sessions WHERE hash=? AND expires>?',digest(token),Date.now());
  };
  function signIn(response) {
    const token=randomBytes(32).toString('base64url');
    store.put('DELETE FROM sessions WHERE expires<?',Date.now());
    store.put('INSERT INTO sessions VALUES (?,?)',digest(token),Date.now()+30*86400000);
    json(response,200,{ok:true},{'set-cookie':`cookbook_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000${secureCookie?'; Secure':''}`});
  }
  const server=createServer(async(request,response)=>{
    try {
      const authority=request.headers.host || '';
      const hostname=authority.toLowerCase().replace(/:\d+$/,'');
      const method=request.method;
      if (publicHost && method==='GET' && request.url==='/healthz' &&
          (hostname==='healthcheck.railway.app' || hosts.has(hostname))) {
        return json(response,200,{ok:true});
      }
      if (!hosts.has(hostname)) throw new AppError(403,'请通过手记的访问地址打开。');
      if (!request.url.startsWith('/') || request.url.startsWith('//')) throw new AppError(400,'请求地址无效。');
      const origin=`${secureCookie?'https':'http'}://${authority}`;
      const url=new URL(request.url,origin);
      if (url.origin!==new URL(origin).origin) throw new AppError(400,'请求地址无效。');
      if (!['GET','HEAD'].includes(method) && request.headers.origin && request.headers.origin!==origin) throw new AppError(403,'请在下厨手记页面里提交。');
      const path=decodeURIComponent(url.pathname);
      const canSetup=!publicHost && loopback(request.socket.remoteAddress);
      if (path==='/api/status' && method==='GET') return json(response,200,{initialized:Boolean(store.one("SELECT value FROM settings WHERE key='password'")),authenticated:Boolean(authenticated(request)),canSetup,storage:publicHost?'cloud':'local',today:localDay(timeZone),timeZone,agentConfigured:false});
      if (path==='/api/setup' && method==='POST') {
        if (!canSetup) throw new AppError(403,'首次设置请在运行服务的电脑上完成。');
        const {password}=passwordSchema.parse(await jsonBody(request));
        store.transaction(()=>{
          if (store.one("SELECT value FROM settings WHERE key='password'")) throw new AppError(409,'已经设过口令，请直接登录。');
          setPassword(password);
        });
        return signIn(response);
      }
      if (path==='/api/login' && method==='POST') {
        const address=request.socket.remoteAddress,previous=attempts.get(address);
        const limit=previous && previous.until>Date.now() ? previous : {count:0,until:Date.now()+600000};
        if (++limit.count>20) throw new AppError(429,'尝试次数较多，十分钟后再试。');
        attempts.set(address,limit);
        const {password}=passwordSchema.parse(await jsonBody(request));
        const saved=store.one("SELECT value FROM settings WHERE key='password'");
        if (!saved) throw new AppError(409,'请先在电脑上设置口令。');
        const {salt,key}=JSON.parse(saved.value);
        if (!safeEqual(scryptSync(password,salt,64).toString('hex'),key)) throw new AppError(401,'口令不对，再试一下。');
        attempts.delete(address);return signIn(response);
      }
      if (path.startsWith('/api/')) {
        if (!authenticated(request)) throw new AppError(401,'请先登录你的下厨手记。');
        if (path==='/api/logout' && method==='POST') {
          const token=authenticated(request);store.put('DELETE FROM sessions WHERE hash=?',token.hash);
          return json(response,200,{ok:true},{'set-cookie':'cookbook_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0'});
        }
        if (path==='/api/examples' && method==='GET') return json(response,200,{four:parser.sampleText,sesame:'菜名：黑芝麻糊\n食材：黑芝麻、红枣'});
        if (path==='/api/imports/preview' && method==='POST') {
          const input=sourceInput.extend({manual:z.boolean().default(false)}).parse(await jsonBody(request,600000));
          const shared=sharedPost(input);
          const source={url:shared.url,urls:shared.urls};
          if(input.manual) return json(response,200,{source,manualText:shared.recipeText});
          const parsed=parser.parse(shared.recipeText);
          if (parsed.wanted) {
            const entries=parsed.entries.filter(entry=>parsed.wanted.includes(entry.name));
            return json(response,200,{source,entries,notice:entries.length?'':'没有对上你点名的菜，请核对菜名或调整收录范围。'});
          }
          const notice=parsed.incomplete ? `原文提到 ${parsed.incomplete} 道菜，现有分段和数量对不上。可以在上方补一下菜名，再点「整理看看」。` : '';
          if (parsed.incomplete && parsed.parts.length<2) {
            return json(response,200,{source,entries:[],notice,whole:parsed.whole});
          }
          if (parsed.parts.length>1) {
            return json(response,200,{source,entries:parsed.ask?[]:parsed.parts,notice,grouping:{ask:parsed.ask,parts:parsed.parts,whole:parsed.whole}});
          }
          return json(response,200,{source,entries:[parsed.whole]});
        }
        if (path==='/api/imports' && method==='POST') {
          const submitted=importInput.parse(await jsonBody(request,1500000));
          const shared=sharedPost(submitted);
          if (shared.urls.length>1 && !shared.url) throw new AppError(400,'请选择要保存的原帖链接。');
          const input={...submitted,text:shared.original,url:shared.url};
          return json(response,200,store.command(request.headers['idempotency-key'],path,input,()=>store.importRecipes(input,shared.recipeText)));
        }
        if (path==='/api/recipes' && method==='GET') return json(response,200,{recipes:store.recipes(url.searchParams.get('q')||'',url.searchParams.get('category')||'',url.searchParams.get('pinned')==='true')});
        if (path==='/api/trash' && method==='GET') return json(response,200,{recipes:store.trashedRecipes()});
        const recipeMatch=path.match(/^\/api\/recipes\/([a-f0-9-]+)(?:\/(pin|adopt|trash|restore|merge))?$/);
        if (recipeMatch) {
          const [,id,action]=recipeMatch;
          if (!action && method==='GET') return json(response,200,store.recipe(id));
          if (action && method==='POST') {
            const revision=z.object({revision:z.number().int().positive()});
            const schemas={pin:z.object({pinned:z.boolean()}),adopt:adoptInput,trash:revision,restore:revision,
              merge:revision.extend({duplicateId:z.string().uuid(),duplicateRevision:z.number().int().positive()})};
            const input=schemas[action].parse(await jsonBody(request));
            const actions={pin:()=>store.pin(id,input.pinned),adopt:()=>store.adopt(id,input),
              trash:()=>store.trash(id,input.revision),restore:()=>store.restore(id,input.revision),merge:()=>store.merge(id,input)};
            return json(response,200,store.command(request.headers['idempotency-key'],path,input,actions[action]));
          }
        }
        if (path==='/api/entries' && method==='POST') {
          const input=entryInput.parse(await jsonBody(request));
          return json(response,200,store.command(request.headers['idempotency-key'],path,input,()=>store.createEntry(input)));
        }
        const entryMatch=path.match(/^\/api\/entries\/([a-f0-9-]+)$/);
        if(entryMatch) {
          const id=entryMatch[1];
          if(method==='GET') {const entry=store.entry(id);return json(response,200,{...entry,version:store.version(entry.versionId)});}
          if(method==='PATCH') {const input=entryEdit.parse(await jsonBody(request));return json(response,200,store.command(request.headers['idempotency-key'],path,input,()=>store.updateEntry(id,input)));}
        }
        if (path==='/api/calendar' && method==='GET') return json(response,200,{entries:store.calendar(url.searchParams.get('month') || localDay(timeZone).slice(0,7))});
        if (path==='/api/photos' && method==='POST') {
          const bytes=await body(request,12*1024*1024);
          let output;
          try {output=await sharp(bytes,{limitInputPixels:40000000}).rotate().resize({width:1600,height:1600,fit:'inside',withoutEnlargement:true}).jpeg({quality:86}).toBuffer();}
          catch {throw new AppError(400,'照片打不开，请换一张 JPG、PNG 或 WebP。');}
          const id=randomUUID(),filename=id+'.jpg',temporary=join(directory,'photos',id+'.tmp');
          await writeFile(temporary,output,{mode:0o600});
          try {
            await rename(temporary,join(directory,'photos',filename));
            store.put('INSERT INTO photos VALUES (?,?,?,?,NULL,?)',id,filename,'image/jpeg',output.length,new Date().toISOString());
          }catch(error){await unlink(temporary).catch(()=>{});await unlink(join(directory,'photos',filename)).catch(()=>{});throw error;}
          return json(response,200,{id});
        }
        const photoMatch=path.match(/^\/api\/photos\/([a-f0-9-]+)$/);
        if (photoMatch && method==='GET') {
          const photo=store.one('SELECT p.* FROM photos p LEFT JOIN entries e ON e.id=p.entry_id LEFT JOIN recipes r ON r.id=e.recipe_id WHERE p.id=? AND r.deleted_at IS NULL',photoMatch[1]);if(!photo) throw new AppError(404,'找不到照片。');
          const data=await readFile(join(directory,'photos',photo.filename));
          response.writeHead(200,{'content-type':photo.mime,'cache-control':'private, no-store','x-content-type-options':'nosniff'});response.end(data);return;
        }
        throw new AppError(404,'找不到这个操作。');
      }
      if (!['GET','HEAD'].includes(method)) throw new AppError(405,'请使用页面提供的操作。');
      const files={
        '/':'apps/mobile-web/index.html','/app':'apps/mobile-web/index.html','/chat':'apps/mobile-web/index.html',
        '/app.js':'apps/mobile-web/app.js','/app.css':'apps/mobile-web/app.css','/theme.css':'高保真原型/style.css',
      };
      const relative=files[path];if(!relative) throw new AppError(404,'找不到页面。');
      const bytes=await readFile(join(project,relative));
      const type={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8'}[extname(relative)];
      response.writeHead(200,{'content-type':type,'cache-control':'no-cache','x-content-type-options':'nosniff','referrer-policy':'same-origin',
        'content-security-policy':"default-src 'self'; img-src 'self' blob: data:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"});
      response.end(method==='HEAD'?undefined:bytes);
    } catch(error) {
      if(response.headersSent) {response.end();return;}
      const validation=error instanceof z.ZodError;
      const status=validation?400:error.status||500;
      if(status===500) console.error('请求处理失败',error.code || error.name);
      json(response,status,{error:validation?'填写内容不完整或格式有误，请检查后重试。':status===500?'暂时没能完成，请保留输入后重试。':error.message,...(error.extra||{})});
    }
  });
  server.headersTimeout=15000;server.requestTimeout=30000;
  return {server,store};
}
