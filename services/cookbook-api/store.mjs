import {DatabaseSync} from 'node:sqlite';
import {readFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {AppError,normalize,canonicalSource,validateDay} from '../../packages/contracts/index.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const now = () => new Date().toISOString();

export class CookbookStore {
  constructor(directory,timeZone = 'Asia/Shanghai') {
    this.directory=directory; this.timeZone=timeZone;
    mkdirSync(directory,{recursive:true,mode:0o700});
    mkdirSync(join(directory,'photos'),{recursive:true,mode:0o700});
    this.db=new DatabaseSync(join(directory,'cookbook.sqlite'));
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    this.transaction(()=>{
      const version=this.one('PRAGMA user_version').user_version;
      if (version>2) throw new Error('数据版本较新，请使用对应版本的下厨手记。');
      for(let next=version+1;next<=2;next++) {
        const file=new URL('../../db/migrations/'+String(next).padStart(3,'0')+'.sql',import.meta.url);
        this.db.exec(readFileSync(file,'utf8'));
      }
    });
  }
  one(sql,...args) {return this.db.prepare(sql).get(...args);}
  all(sql,...args) {return this.db.prepare(sql).all(...args);}
  put(sql,...args) {return this.db.prepare(sql).run(...args);}
  transaction(action) {
    this.db.exec('BEGIN IMMEDIATE');
    try {const result=action();this.db.exec('COMMIT');return result;}
    catch(error) {this.db.exec('ROLLBACK');throw error;}
  }
  command(key,route,input,action) {
    if (!/^[a-zA-Z0-9_-]{16,160}$/.test(key || '')) throw new AppError(400,'缺少请求标识，请刷新页面后重试。');
    const digest=hash(JSON.stringify([route,input]));
    return this.transaction(()=>{
      const old=this.one('SELECT * FROM operations WHERE key=?',key);
      if (old) {
        if (old.hash!==digest) throw new AppError(409,'这次请求的内容已变化，请重新提交。');
        return JSON.parse(old.result);
      }
      const result=action();
      this.put('INSERT INTO operations VALUES (?,?,?,?)',key,digest,JSON.stringify(result),now());
      return result;
    });
  }
  resolveImports(input,url) {
    const decisions=new Map((input.duplicateChoices || []).map(choice=>[normalize(choice.name),choice]));
    const conflicts=[];
    const plans=input.entries.map(entry=>{
      const key=normalize(entry.name);
      const sourceKey=url || (input.sample?'sample:discussion':'personal:'+key);
      const linked=this.one(`SELECT r.id,r.deleted_at FROM recipe_sources rs
        JOIN sources s ON s.id=rs.source_id JOIN recipes r ON r.id=rs.recipe_id
        WHERE s.source_key=? AND rs.name_key=?`,sourceKey,key);
      const decision=decisions.get(key);
      let id=input.targetRecipeId || linked?.id;
      if (linked && input.targetRecipeId && linked.id!==input.targetRecipeId) {
        throw new AppError(409,'这个来源已属于另一道菜。可以在菜谱的「管理」里合并。');
      }
      if (linked?.deleted_at && decision?.attach!==linked.id) {
        conflicts.push({name:entry.name,deleted:true,candidates:[this.recipeSummary(linked.id)]});
      } else if (!id) {
        // 一帖可以包含几道菜。链接相同本身不足以判断菜谱重复。
        const candidates=this.all(`SELECT id FROM recipes WHERE deleted_at IS NULL AND
          (search_name=? OR id IN (SELECT recipe_id FROM recipe_sources WHERE name_key=?))
          ORDER BY created_at DESC,id`,key,key);
        if (decision?.attach && candidates.some(row=>row.id===decision.attach)) id=decision.attach;
        else if (candidates.length && !decision?.separate) {
          conflicts.push({name:entry.name,deleted:false,candidates:candidates.map(row=>this.recipeSummary(row.id))});
        } else if (decision?.attach) throw new AppError(409,'选择的菜谱已变化，请重新确认收录。');
      }
      return {entry,sourceKey,id,restore:Boolean(linked?.deleted_at)};
    });
    if(conflicts.length) throw new AppError(409,'已有同名菜谱，请选择这次收在哪里。',{duplicates:conflicts});
    return plans;
  }

  recipeSummary(id) {
    const row=this.one(`SELECT r.id,r.name,r.revision,r.created_at,r.deleted_at,s.url,v.content,
      (SELECT COUNT(*) FROM entries WHERE recipe_id=r.id) AS count,
      (SELECT COUNT(*) FROM versions WHERE recipe_id=r.id) AS versions
      FROM recipes r JOIN versions v ON v.id=r.current_version JOIN sources s ON s.id=v.source_id WHERE r.id=?`,id);
    return {id:row.id,name:row.name,count:row.count,versions:row.versions,revision:row.revision,
      createdAt:row.created_at,deletedAt:row.deleted_at,source:row.url,items:JSON.parse(row.content).items.slice(0,4)};
  }

  importRecipes(input,fallbackText=input.text) {
    const url=canonicalSource(input.url);
    if (input.targetRecipeId && input.entries.length!==1) throw new AppError(400,'给一道菜添加方子时，请只选一个方子。');
    if (input.targetRecipeId) this.requireRecipe(input.targetRecipeId);
    const keys=input.entries.map(e=>normalize(e.name));
    if (new Set(keys).size!==keys.length) throw new AppError(400,'有重复的菜名，请区分后再保存。');
    const result=[];
    for (const plan of this.resolveImports(input,url)) {
      const {entry,sourceKey}=plan;
      let id=plan.id;
      if(plan.restore) this.put('UPDATE recipes SET deleted_at=NULL,revision=revision+1 WHERE id=?',id);
      let source=this.one('SELECT * FROM sources WHERE source_key=?',sourceKey);
      if (!source) {
        source={id:randomUUID()};this.put('INSERT INTO sources VALUES (?,?,?,?)',source.id,sourceKey,url,input.text);
      }
      const fresh=!id;
      if (!id) {
        id=randomUUID();
        this.put('INSERT INTO recipes(id,name,search_name,categories,created_at) VALUES (?,?,?,?,?)',id,entry.name,normalize(entry.name),JSON.stringify(entry.categories),now());
      }
      this.put('INSERT OR IGNORE INTO recipe_sources VALUES (?,?,?)',source.id,normalize(entry.name),id);
      const {expandOriginal,...fields}=entry;
      // 阅读偏好跟随这道菜，不作为新方子的版本内容。
      if (expandOriginal!==undefined) {
        const preference='expand-original:'+id;
        if (expandOriginal) this.put('INSERT OR REPLACE INTO settings(key,value) VALUES (?,?)',preference,'1');
        else this.put('DELETE FROM settings WHERE key=?',preference);
      }
      const content={...fields,raw:entry.raw || fallbackText};
      const digest=hash(JSON.stringify(content));
      let version=this.one('SELECT id FROM versions WHERE recipe_id=? AND source_id=? AND hash=?',id,source.id,digest);
      const unchanged=Boolean(version);
      if (!version) {
        version={id:randomUUID()};this.put('INSERT INTO versions VALUES (?,?,?,?,?,?)',version.id,id,source.id,JSON.stringify(content),digest,now());
      }
      if (fresh) this.put('UPDATE recipes SET current_version=? WHERE id=?',version.id,id);
      else if (!unchanged) this.put('UPDATE recipes SET revision=revision+1 WHERE id=?',id);
      result.push({id,name:entry.name,versionId:version.id,status:fresh?'created':unchanged?'existing':'version_added'});
    }
    return {recipes:result};
  }
  requireRecipe(id) {
    const row=this.one('SELECT * FROM recipes WHERE id=? AND deleted_at IS NULL',id);
    if (!row) throw new AppError(404,'找不到这道菜。');
    return row;
  }
  version(id) {
    const row=this.one('SELECT v.*,s.url,s.source_key FROM versions v JOIN sources s ON s.id=v.source_id WHERE v.id=?',id);
    if (!row) throw new AppError(404,'找不到这个方子。');
    return {id:row.id,recipeId:row.recipe_id,source:row.url,sample:row.source_key.startsWith('sample:'),content:JSON.parse(row.content),createdAt:row.created_at};
  }
  entry(id) {
    const row=this.one('SELECT e.*,r.name FROM entries e JOIN recipes r ON r.id=e.recipe_id WHERE e.id=? AND r.deleted_at IS NULL',id);
    if (!row) throw new AppError(404,'找不到这次下厨记录。');
    return {id:row.id,recipeId:row.recipe_id,name:row.name,versionId:row.version_id,day:row.day,note:row.note,tags:JSON.parse(row.tags),revision:row.revision,
      photos:this.all('SELECT id FROM photos WHERE entry_id=? ORDER BY created_at,id',id).map(p=>p.id)};
  }
  recipe(id) {
    const redirect=this.one('SELECT recipe_id FROM recipe_redirects WHERE old_id=?',id);
    if(redirect) id=redirect.recipe_id;
    const row=this.requireRecipe(id);
    const entries=this.all('SELECT id FROM entries WHERE recipe_id=? ORDER BY day DESC,created_at DESC,id DESC',id).map(e=>this.entry(e.id));
    return {id:row.id,name:row.name,createdAt:row.created_at,expandOriginal:Boolean(this.one('SELECT 1 FROM settings WHERE key=?','expand-original:'+id)),categories:JSON.parse(row.categories),pinned:Boolean(row.pinned),revision:row.revision,
      current:this.version(row.current_version),versions:this.all('SELECT id FROM versions WHERE recipe_id=? ORDER BY created_at DESC,id DESC',id).map(v=>this.version(v.id)),
      entries,count:entries.length,lastDay:entries[0]?.day || null,latestNote:entries.find(e=>e.note)||null,latestPhoto:entries.find(e=>e.photos.length)||null};
  }
  recipes(query='',category='',pinned=false) {
    const text=normalize(query);
    return this.all('SELECT id FROM recipes WHERE deleted_at IS NULL ORDER BY created_at DESC,id').map(r=>this.recipe(r.id))
      .filter(r=>(!category||r.categories.includes(category))&&(!pinned||r.pinned)&&(!text||normalize(r.name+' '+r.current.content.items.map(i=>i[0]).join(' ')).includes(text)));
  }
  trash(id,revision) {
    const recipe=this.requireRecipe(id);
    if(recipe.revision!==revision) throw new AppError(409,'这道菜刚刚更新过，请重新打开后删除。');
    this.put('UPDATE recipes SET deleted_at=?,revision=revision+1 WHERE id=?',now(),id);
    return {id};
  }

  trashedRecipes() {
    return this.all('SELECT id FROM recipes WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC,id')
      .map(({id})=>this.recipeSummary(id));
  }

  restore(id,revision) {
    const row=this.one('SELECT revision FROM recipes WHERE id=? AND deleted_at IS NOT NULL',id);
    if(!row) throw new AppError(404,'这道菜已不在最近删除中。');
    if(row.revision!==revision) throw new AppError(409,'这道菜刚刚更新过，请重新打开最近删除。');
    this.put('UPDATE recipes SET deleted_at=NULL,revision=revision+1 WHERE id=?',id);
    return {id};
  }

  merge(id,{duplicateId,revision,duplicateRevision}) {
    if(id===duplicateId) throw new AppError(400,'请选择另一条菜谱。');
    const keep=this.requireRecipe(id),duplicate=this.requireRecipe(duplicateId);
    if(keep.revision!==revision || duplicate.revision!==duplicateRevision) {
      throw new AppError(409,'这两条菜谱中有一条已更新，请重新核对后合并。');
    }
    // 每次下厨继续引用原来的版本。仅当来源与版本内容均相同时才复用同一份快照。
    for(const version of this.all('SELECT id,source_id,hash FROM versions WHERE recipe_id=?',duplicateId)) {
      const identical=this.one('SELECT id FROM versions WHERE recipe_id=? AND source_id=? AND hash=?',id,version.source_id,version.hash);
      if(identical) {
        this.put('UPDATE entries SET version_id=? WHERE version_id=?',identical.id,version.id);
        this.put('DELETE FROM versions WHERE id=?',version.id);
      } else this.put('UPDATE versions SET recipe_id=? WHERE id=?',id,version.id);
    }
    this.put('UPDATE entries SET recipe_id=?,revision=revision+1 WHERE recipe_id=?',id,duplicateId);
    this.put('UPDATE recipe_sources SET recipe_id=? WHERE recipe_id=?',id,duplicateId);
    this.put('UPDATE recipe_redirects SET recipe_id=? WHERE recipe_id=?',id,duplicateId);
    this.put('INSERT INTO recipe_redirects(old_id,recipe_id) VALUES (?,?)',duplicateId,id);
    const categories=[...new Set([...JSON.parse(keep.categories),...JSON.parse(duplicate.categories)])];
    this.put('UPDATE recipes SET categories=?,pinned=?,revision=revision+1 WHERE id=?',
      JSON.stringify(categories),keep.pinned || duplicate.pinned,id);
    this.put('DELETE FROM settings WHERE key=?','expand-original:'+duplicateId);
    this.put('DELETE FROM recipes WHERE id=?',duplicateId);
    return {id};
  }

  pin(id,value) {this.requireRecipe(id);this.put('UPDATE recipes SET pinned=?,revision=revision+1 WHERE id=?',value?1:0,id);return this.recipe(id);}
  adopt(id,input) {
    const row=this.requireRecipe(id),version=this.version(input.versionId);
    if (version.recipeId!==id) throw new AppError(400,'这个方子属于另一道菜。');
    if (row.revision!==input.revision) throw new AppError(409,'菜谱已在别处更新，请重新打开后选择。');
    this.put('UPDATE recipes SET current_version=?,categories=?,revision=revision+1 WHERE id=?',version.id,JSON.stringify(version.content.categories),id);
    return this.recipe(id);
  }
  createEntry(input) {
    const recipe=this.requireRecipe(input.recipeId);
    validateDay(input.day,this.timeZone);
    const version=this.version(input.versionId || recipe.current_version);
    if (version.recipeId!==recipe.id) throw new AppError(400,'请选择这道菜使用的方子。');
    const previous=this.all('SELECT id FROM entries WHERE recipe_id=? AND day=? ORDER BY created_at DESC,id DESC',recipe.id,input.day);
    if (!input.again && previous.length>1) throw new AppError(409,'这天做过几次，请选择要补写的那次。',{entries:previous.map(e=>this.entry(e.id))});
    if (!input.again && previous.length===1) return this.entry(previous[0].id);
    const id=randomUUID(),stamp=now();
    this.put('INSERT INTO entries(id,recipe_id,version_id,day,created_at,updated_at) VALUES (?,?,?,?,?,?)',id,recipe.id,version.id,input.day,stamp,stamp);
    this.put('UPDATE recipes SET pinned=0,revision=revision+1 WHERE id=?',recipe.id);
    return this.entry(id);
  }
  updateEntry(id,input) {
    const row=this.entry(id);validateDay(input.day,this.timeZone);
    if (row.revision!==input.revision) throw new AppError(409,'这条手记刚在别处改过，请保留文字，重新打开后补写。');
    if (new Set(input.photoIds).size!==input.photoIds.length) throw new AppError(400,'同一张照片只能添加一次。');
    for (const photoId of input.photoIds) {
      const photo=this.one('SELECT entry_id FROM photos WHERE id=?',photoId);
      if (!photo || (photo.entry_id && photo.entry_id!==id)) throw new AppError(400,'照片已归到其他记录，请重新选择。');
    }
    this.put('UPDATE entries SET day=?,note=?,tags=?,revision=revision+1,updated_at=? WHERE id=?',input.day,input.note,JSON.stringify(input.tags),now(),id);
    this.put('UPDATE photos SET entry_id=NULL WHERE entry_id=?',id);
    for(const photoId of input.photoIds) this.put('UPDATE photos SET entry_id=? WHERE id=?',id,photoId);
    this.put('UPDATE recipes SET revision=revision+1 WHERE id=?',row.recipeId);
    return this.entry(id);
  }
  calendar(month) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new AppError(400,'请选择有效月份。');
    return this.all('SELECT e.id FROM entries e JOIN recipes r ON r.id=e.recipe_id WHERE r.deleted_at IS NULL AND e.day LIKE ? ORDER BY e.day DESC,e.created_at DESC',month+'-%').map(e=>this.entry(e.id));
  }
  close() {this.db.close();}
}
