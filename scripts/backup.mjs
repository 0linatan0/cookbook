import {DatabaseSync,backup} from 'node:sqlite';
import {mkdir,copyFile,chmod,writeFile,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
export async function backupCookbook(source,destination) {
  const sourceDb=new DatabaseSync(join(source,'cookbook.sqlite'),{readOnly:true});
  try {await mkdir(destination,{mode:0o700});}
  catch(error){sourceDb.close();throw error;}
  let snapshot;
  try {
    await backup(sourceDb,join(destination,'cookbook.sqlite'));
    snapshot=new DatabaseSync(join(destination,'cookbook.sqlite'));
    // 备份保留口令，但恢复后需要重新登录。
    snapshot.exec('DELETE FROM sessions; PRAGMA wal_checkpoint(TRUNCATE);');
    const photos=snapshot.prepare('SELECT filename FROM photos').all();
    await mkdir(join(destination,'photos'),{mode:0o700});
    for(const {filename} of photos) {await copyFile(join(source,'photos',filename),join(destination,'photos',filename));await chmod(join(destination,'photos',filename),0o600);}
    await chmod(join(destination,'cookbook.sqlite'),0o600);
    await writeFile(join(destination,'backup.json'),JSON.stringify({version:1,createdAt:new Date().toISOString(),photos:photos.length},null,2),{mode:0o600});
  }catch(error){snapshot?.close();snapshot=null;await rm(destination,{recursive:true,force:true});throw error;}
  finally{snapshot?.close();sourceDb.close();}
  return destination;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const source=resolve(process.env.RAILWAY_VOLUME_MOUNT_PATH||process.env.COOKBOOK_DATA_DIR||join(root,'.local'));
  const destination=resolve(process.argv[2]||join(root,'backups',new Date().toISOString().replace(/[:.]/g,'-')));
  await mkdir(resolve(destination,'..'),{recursive:true});
  try{await backupCookbook(source,destination);console.log('备份已保存：'+destination);}
  catch(error){console.error('备份未完成：'+error.message);process.exitCode=1;}
}
