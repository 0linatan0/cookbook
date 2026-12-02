import {isAbsolute,resolve} from 'node:path';
import {statSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createServer} from 'node:http';
import {networkInterfaces} from 'node:os';
import {createCookbookServer} from './server.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url));
const railway=Boolean(process.env.RAILWAY_ENVIRONMENT_ID);
const volume=process.env.RAILWAY_VOLUME_MOUNT_PATH;
const publicHost=railway ? process.env.RAILWAY_PUBLIC_DOMAIN : undefined;
if (railway) {
  if (!volume || !isAbsolute(volume) || !statSync(volume,{throwIfNoEntry:false})?.isDirectory()) {
    throw new Error('请先为 Railway 服务挂载持久磁盘，再开始试用。');
  }
  if (!publicHost || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(publicHost)) {
    throw new Error('请先在 Railway 为服务生成访问域名。');
  }
}
const directory=railway ? volume : resolve(process.env.COOKBOOK_DATA_DIR || resolve(root,'.local'));
const host=railway ? '0.0.0.0' : process.env.HOST || '127.0.0.1';
const port=Number(process.env.PORT || 8783);
const {server,store}=createCookbookServer({
  directory,publicHost,timeZone:process.env.COOKBOOK_TIME_ZONE || 'Asia/Shanghai',
  secureCookie:railway || process.env.COOKIE_SECURE==='true',
  initialPassword:railway ? process.env.COOKBOOK_INITIAL_PASSWORD : undefined,
});
const listeners=[server];
server.listen(port,host,()=>console.log(railway ? `下厨手记已启动 https://${publicHost}/app` : `下厨手记已启动 http://${host}:${port}/app\n数据目录 ${directory}`));

// 局域网入口只绑定明确指定的本机地址，与本机入口共用同一个业务处理器和数据库连接。
const lanHost=process.env.COOKBOOK_LAN_HOST;
if(!railway && lanHost) {
  const available=Object.values(networkInterfaces()).flat().some(item=>item&&!item.internal&&item.family==='IPv4'&&item.address===lanHost);
  if(!available) console.warn('局域网地址已变化，请更新 .env 中的 COOKBOOK_LAN_HOST；本机入口仍可使用。');
  else if(lanHost!==host && host!=='0.0.0.0') {
    const lanServer=createServer((request,response)=>server.emit('request',request,response));
    lanServer.headersTimeout=server.headersTimeout;lanServer.requestTimeout=server.requestTimeout;
    lanServer.on('error',error=>console.warn('局域网入口未启动：'+error.code+'；本机入口仍可使用。'));
    listeners.push(lanServer);
    lanServer.listen(port,lanHost,()=>console.log(`同一局域网的手机可打开 http://${lanHost}:${port}/app`));
  }
}
let closing=false;
function close() {
  if(closing)return;closing=true;
  Promise.all(listeners.map(listener=>new Promise(done=>listener.close(done)))).then(()=>{store.close();process.exit(0);});
  setTimeout(()=>process.exit(1),5000).unref();
}
process.on('SIGTERM',close);process.on('SIGINT',close);
