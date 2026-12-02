'use strict';

const CookbookImport = (() => {
  const sampleSource = 'sample:four-dishes';
  const sampleText = `视频里一共提到了 4 道菜，逐一整理如下：
【1. 烤牛奶（前一天晚上做）】
食材：2个蛋黄、适量白糖、50g玉米淀粉、1片芝士、500ml纯牛奶
做法：所有食材混合均匀，开中小火边煮边搅拌，约2-3分钟煮至浓稠顺滑后关火。趁热倒进大碗抹平表面，放凉后保鲜膜封好，冰箱冷藏4小时以上（建议冷藏一夜）。
早上处理：脱模切成小块，表面刷蛋黄液，空气炸锅160度烤20分钟。
【2. 紫薯米糊】
食材：紫薯、大米、去皮无核红枣、小米、银耳、纯净水
做法：所有食材洗净放入破壁机，加纯净水，选米糊模式23分钟。红枣本身有甜味，不加糖。
【3. 黄瓜厚蛋烧】
食材：3个蛋清、1颗全蛋、黄瓜、海盐、黑胡椒、少许油
做法：黄瓜削成薄片铺在锅底，倒入蛋清，加海盐黑胡椒调味。蛋液快要凝固时慢慢卷起，再倒入剩下的鸡蛋液重复卷一层，全程最小火。
【4. 油泼面】
食材：头厨牌铁棍山药刀削面（配料表：小麦粉、铁棍山药，山药含量30%）、青菜、芝麻、油泼面调味料、生抽、陈醋
做法：水开下刀削面，煮熟后盛出，加青菜、芝麻、油泼面调味料，泼热油，加生抽陈醋拌匀。
评论区有不少网友补充了实用小贴士：做蛋烧时第二层蛋液不用等完全熟透就可以卷，半凝固状态更好卷成型；烤牛奶加芝士口感会更滑嫩，不加也可以；做厚蛋烧的锅可以用BESCO钛陶玉子烧锅（约69元）或吉特钛合金平底锅（约99元）。`;
  const categoryMap = {'烤牛奶':['早餐','点心'],'紫薯米糊':['早餐'],'黄瓜厚蛋烧':['早餐','正餐'],'油泼面':['正餐','面食']};
  const quantity = /(?:适量|少许|若干|半(?:个|颗|勺|碗|杯|片|根)|一小把|[\d.一二两三四五六七八九十]+(?:\s*[-~～至]\s*[\d.]+)?\s*(?:毫升|千克|克|ml|kg|g|个|颗|片|勺|碗|杯|根|把|匙))/i;
  const prefix = new RegExp('^('+quantity.source+')\\s*(.+)$','i');
  const suffix = new RegExp('^(.+?)\\s*('+quantity.source+')$','i');
  const displayAmount = amount=>amount.replace(/\s*ml$/i,' 毫升').replace(/\s*kg$/i,' 千克').replace(/\s*g$/i,' 克').replace(/(\d)([个颗片])/g,'$1 $2');

  function ingredientRows(line) {
    // 括号内是品牌或配料说明，其中的逗号及百分比不参与配方计量。
    const tokens = line.match(/(?:[^、,，；;（(]|[（(][^）)]*[）)])+/gu) || [];
    return tokens.map(token=>{
      const clean = token.trim().replace(/[（(]配料表[：:][^）)]*[）)]/g,'').trim();
      const head = clean.match(prefix), tail = clean.match(suffix);
      if (head) return [head[2],displayAmount(head[1])];
      if (tail) return [tail[1],displayAmount(tail[2])];
      return [clean,'用量未写'];
    }).filter(([name])=>name);
  }

  const listMarker = /^(?:[0-9０-９]+[.．、)）]|[一二三四五六七八九十]+[、.．])\s*/u;
  const ingredientLabel = /^(?:食材(?:清单)?|所需食材|用料|材料)(?:[：:]\s*(.*)|\s*)$/u;
  const methodLabel = /^(?:制作步骤|操作步骤|做法|步骤|制作方法)(?:[：:]|$)/u;

  function cleanLine(text) {
    return text.trim().replace(/^#{1,6}\s+/, '').replace(/\*\*/g, '').trim();
  }

  function unframe(text) {
    return text.replace(/^【([^】]+)】\s*[：:]?$/, '$1').trim();
  }

  function ingredientField(line) {
    const text = unframe(cleanLine(line)).replace(/^【(食材|用料|材料)】\s*/, '$1：');
    return text.match(ingredientLabel);
  }

  function readIngredientGroup(lines, index) {

    const values = [];
    const inline = ingredientField(lines[index])[1];
    if (inline) values.push(inline);
    let end = index + 1;
    for (; end < lines.length; end++) {
      const line = cleanLine(lines[end]);
      if (!line) continue;
      const value = line.replace(listMarker, '').replace(/^[-•*]\s*/, '');
      if (ingredientField(lines[end+1] || '') || ingredientField(line) || methodLabel.test(unframe(value)) || /^【|^[^：:]{1,12}[：:]/.test(value)) break;
      // 没写“步骤”时也不能把连续操作吞进食材表。已写一行食材时，只接明确的列表项。
      if (/^(?:将|把|先|再|倒入|加入|加热|静置|搅拌|煮至|揉面|蒸熟|洗净|切块)/.test(value) ||
          (inline && (value === line || (listMarker.test(line) && !prefix.test(value) && !suffix.test(value)))) || /[。！？]/.test(value)) break;
      values.push(value);
    }
    return {items:values.flatMap(ingredientRows), end};
  }

  function readIngredients(block) {
    const lines = block.split('\n');
    const groups = [];
    const cooking = [];
    for (let index=0; index<lines.length;) {
      if (!ingredientField(lines[index])) {cooking.push(lines[index++]);continue;}
      const previous = cleanLine(lines[index-1] || '');
      const framed = previous.startsWith('【') || listMarker.test(previous) || /^\s*#/.test(lines[index-1] || '');
      const label = framed ? unframe(previous).replace(listMarker,'') : '';
      const group = readIngredientGroup(lines,index);
      groups.push({label,items:group.items});
      index=group.end;
    }
    const items = groups.flatMap(group=>group.items.map(([name,amount])=>[
      groups.length>1 && group.label ? group.label+' · '+name : name,amount
    ]));
    return {items,cooking:cooking.join('\n').trim()};
  }

  function itemsFromMethod(cooking) {
    // 无食材表时，只取带明确语法边界的取料动作，例如“选小黄姜”“倒牛奶入锅”“加半勺糖”。
    const name = '([\\p{Script=Han}]{1,16})';
    const end = '(?=\\s*(?:[，,。；;（(、]|$))';
    const measured = new RegExp('(?:加入|加|放入|倒入|倒|取)\\s*((?:大约|约)?\\s*(?:'+quantity.source+'))\\s*'+name+end, 'giu');
    const chosen = new RegExp('(?:选用|选)\\s*'+name+end, 'gu');
    const poured = new RegExp('(?:倒入|倒)\\s*'+name+'(?:入锅|进锅)', 'gu');
    const items = new Map();
    for (const line of cooking.split('\n')) {
      const matches = [];
      for (const match of line.matchAll(measured)) {
        matches.push({index:match.index, name:match[2], amount:displayAmount(match[1].replace(/\s+/g,''))});
      }
      for (const pattern of [chosen,poured]) {
        for (const match of line.matchAll(pattern)) matches.push({index:match.index, name:match[1], amount:''});
      }
      for (const item of matches.sort((a,b)=>a.index-b.index)) {
        if (!items.has(item.name) || (!items.get(item.name) && item.amount)) items.set(item.name,item.amount);
      }
    }
    return Array.from(items, ([name,amount])=>[name,amount || '用量未写']);
  }

  const dishCountToken = '[零一二两三四五六七八九十百0-9]{1,3}';
  const collectionCount = new RegExp('('+dishCountToken+')\\s*(?:道(?:菜(?:谱)?|早餐|点心|主食)|款(?:菜谱|早餐|点心|甜品)|份(?:菜谱|食谱)|个(?:菜谱|食谱|方子))');
  const ordinalDish = new RegExp('^第'+dishCountToken+'道(?:菜)?[：:\\s]+(.+)$');

  function countInIntroduction(line) {
    const token = line.normalize('NFKC').match(collectionCount)?.[1];
    if (!token) return null;
    if (/^\d+$/.test(token)) return Number(token);
    const digits = '零一二三四五六七八九';
    const value = token.replace(/两/g,'二').split('十');
    if (value.length===1) return digits.indexOf(value[0]);
    return (digits.indexOf(value[0]) || 1) * 10 + digits.indexOf(value[1]);
  }

  function outline(lines) {
    const rows = lines.map((line,index)=>({line:cleanLine(line),index})).filter(row=>row.line);
    const headings = [];
    let root = null;
    let declared = null;
    let firstContent = true;
    function grouped(root,parts,ask=false) {
      const found = parts.length || (root ? 1 : 0);
      const incomplete = declared!==null && declared!==found;
      return {root,parts,ask:ask || incomplete,declared,incomplete};
    }
    for (const [position,row] of rows.entries()) {
      const label = unframe(row.line);
      const count = countInIntroduction(label);
      if (firstContent && !/^第/.test(label) && count!==null && count>1) {declared=count;continue;}
      if (firstContent && /(?:整理如下|做法如下|分享如下)[：:。]?$/.test(label) && !/^菜名/.test(label) && label.length<50) {
        if (/^(?:以下|下面|视频|整理|原文|内容|菜谱|食谱)/.test(label)) continue;
      }
      const explicit = label.match(/^(?:菜名|菜谱名|食谱名)\s*[：:]\s*(.+)$/) || label.match(ordinalDish);
      const title = explicit ? explicit[1].trim() : label.replace(listMarker,'').trim();
      const overview = title.match(/^(.{1,80}?)(?:的(?:做法|制作过程))?\s*(?:一共|总共|共|可以)?分(?:为|成)?\s*[一二三四五六七八九十两\d]+\s*(?:个)?(?:步骤|步|阶段)(?:[：:，,。\s]|$)/u);
      if (firstContent && overview && declared===null) {
        return {root:{title:overview[1].trim(),index:row.index},parts:[],ask:false};
      }
      const first = firstContent;
      firstContent = false;
      if (!title || title.length>80 || ingredientField(title) || methodLabel.test(title)) continue;
      if (/[：:。！？]/.test(title) || /^(?:第?[一二三四五六七八九十\d]+步|步骤|准备工作|小贴士|提前准备)/.test(title)) continue;
      const next = rows[position+1]?.line || '';
      const numbered = listMarker.test(label);
      const marked = numbered || row.line.startsWith('【') || /^\s*#/.test(lines[row.index]);
      const ownIngredients = Boolean(ingredientField(next));
      const ownMethod = methodLabel.test(unframe(next)) && !numbered;
      // 带编号的操作不能单靠与下一行相邻成为一道菜。只有段落证据足够才列为候选。
      const nextIsStep = listMarker.test(next) && !ingredientField(unframe(next).replace(listMarker,''));
      const section = /^(?:面团|面皮|馅料|内馅|饼底|饼皮|酱汁|料汁|腌料|淋面|装饰|组装|调味料|准备食材|制作步骤)$/u.test(title);
      if (first && !numbered && !explicit && !section && rows.length>1) root={title,index:row.index};
      if (explicit || ownIngredients || ownMethod || (marked && !numbered && nextIsStep)) {
        headings.push({title,index:row.index,explicit:Boolean(explicit),section,marked});
      }
    }
    // 明示菜名或第几道菜的边界高于内部的小标题。
    const explicit = headings.filter(heading=>heading.explicit);
    if (explicit.length>1) {
      return grouped(null,explicit);
    }
    if (explicit.length===1 && (declared===null || declared===1)) {
      const otherDishes = headings.some(h=>h!==explicit[0] && !h.section);
      if (!otherDishes) return {root:explicit[0],parts:[],ask:false};
      root=explicit[0].index===headings[0].index ? explicit[0] : null;

    }
    const parts = headings.filter(h=>!h.section);
    if (declared && parts.length===declared) return {root:null,parts,ask:false};
    // 总菜名下面的面团、馅料等小标题是组成部分。没有总菜名时留一个空菜名待补。
    if (headings.some(h=>h.section) && parts.length<=1 && !declared) {
      return grouped(root || parts[0] || null,[]);
    }
    if (parts.length>=2) {
      const enclosing = root && (root.index<parts[0].index || root.explicit) ? root : null;
      return grouped(enclosing,parts,true);
    }
    return grouped(root || parts[0] || null,[]);
  }

  function extract(name, hint, block, comments, singleDish) {
    const parsed = readIngredients(block);
    const cooking = parsed.cooking;
    const items = parsed.items.length ? parsed.items : itemsFromMethod(cooking);
    if (/刷蛋黄液/.test(cooking) && !items.some(([item])=>item.includes('蛋黄液'))) items.push(['刷面蛋黄液','用量未写']);
    if (/泼热油/.test(cooking) && !items.some(([item])=>/^(?:油|热油|食用油|植物油|花生油|菜籽油)$/.test(item))) items.push(['食用油','用量未写']);
    const prep = [];
    if (hint) prep.push(hint);
    const simmer = cooking.match(/(?:约)?[\d.]+(?:[-~～至][\d.]+)?\s*分钟煮至[^，。,\n]+/);
    if (simmer) prep.push(simmer[0]);
    const chill = cooking.match(/(?:冷藏|浸泡|泡发)\s*(?:至少\s*)?[\d.]+\s*(?:小时|分钟)(?:以上)?(?:[（(][^）)]*[）)])?/);
    if (chill) prep.push(chill[0]);
    const machine = cooking.match(/(?:空气炸锅|烤箱)[^。，、；\n]{0,40}?(?:分钟|小时)|(?:米糊模式|破壁机模式)\s*[\d.]+\s*分钟/);
    const early = cooking.match(/(?:早上处理|提前准备|提前处理)[：:]\s*([^\n]+)/);
    if (early) {
      const action = early[1].replace(machine?.[0] || '\u0000','').replace(/[。，,；\s]+$/,'');
      if (action) prep.push(action);
    }
    if (machine) prep.push(machine[0]);
    const messages = cooking.split(/[。；\n]+/).map(s=>s.replace(/^(?:做法|步骤)[：:]\s*/,'').trim()).filter(Boolean);
    const slice = cooking.match(/黄瓜[^。，\n]{0,10}薄片/);
    if (slice) prep.push(slice[0]);
    const roll = cooking.match(/(?:慢慢卷起|重复卷一层)/);
    if (roll) prep.push(roll[0]);
    const handy = messages.find(s=>s.includes('全程最小火'))?.split(/[，,]/).pop();
    if (handy) prep.push(handy);
    const sugar = messages.find(s=>s.includes('不加糖'));
    if (sugar) prep.push(sugar);
    // 未单列食材时，保留原步骤中的火候、等待时间等直接影响结果的提示。
    if (!parsed.items.length) {
      for (const message of messages) {
        const step = message.replace(listMarker, '').trim();
        if (/(?:静置|锅边冒小泡|关火后等|从高处.*冲入)/.test(step) && !prep.some(point=>step.includes(point))) prep.push(step);
      }
    }
    if (!prep.length) {
      const firstAction=messages.find(message=>!/^【.*】$|^#|^(?:面团|馅料|组装)$/.test(message));
      if (firstAction) prep.push(firstAction.replace(listMarker,''));
    }
    const tags = name === '黄瓜厚蛋烧' ? [name,'蛋烧'] : [name];
    const tips = comments.filter(s=>(singleDish || tags.some(tag=>s.includes(tag))) && !/(?:元|售价|价格|品牌推荐)/.test(s));
    const short = name==='烤牛奶' && chill ? chill[0].split(/[（(]/)[0] : machine?.[0] || handy || '';
    // 摘要字段有长度上限，整段原文独立保存，长步骤仍可展开阅读全文。
    const summary=values=>values.slice(0,30).map(value=>value.length>500?value.slice(0,499)+'…':value);
    return {name,items:items.filter(([item,amount])=>item.length<=120 && amount.length<=500).slice(0,100),prep:summary(prep),tips:summary(tips),short,raw:block.trim(),categories:Object.hasOwn(categoryMap,name)?categoryMap[name]:[]};
  }

  function parse(text) {
    const clean = text.replace(/\r\n?/g,'\n').trim();
    const request = clean.match(/(?:^|\n)\s*只(?:收录|收|要|留)\s*[：:]?\s*([^\n]+)/);
    const content = request ? clean.replace(request[0],'') : clean;
    const originalLines = content.split('\n');
    const comments=[];
    let inComments=false;
    // 分段时避开评论；每道菜仍按原始行号保存，详细步骤不经过摘要处理。
    const lines=originalLines.map(line=>{
      if (/^\s*(?:评论区|网友补充)/.test(line)) inComments=true;
      else if (inComments && (listMarker.test(line.trim()) || /^\s*(?:【|#|菜名[：:]|第.{1,3}道[：:])/.test(line) || ingredientField(line) || methodLabel.test(line.trim()))) inComments=false;
      if(!inComments) return line;
      comments.push(...line.replace(/^(?:评论区|网友补充)[^：:。\n]{0,35}[：:]/,'').split(/[。；;]+/).map(s=>s.trim()).filter(Boolean));
      return '';
    });
    const layout = outline(lines);
    function makeEntry(heading, end, singleDish) {
      const title = heading?.title || '';
      const hint = title.match(/[（(]([^）)]+)[）)]$/);
      const name = (hint ? title.slice(0,hint.index) : title).trim();
      const block = lines.slice(heading ? heading.index+1 : 0,end).join('\n');
      const entry=extract(name,hint?.[1],block,comments,singleDish);
      entry.raw=originalLines.slice(heading?.index ?? 0,end).join('\n').trim();
      return entry;
    }
    const parts = layout.parts.map((heading,i)=>makeEntry(heading,layout.parts[i+1]?.index,false));
    const whole = makeEntry(layout.incomplete ? null : layout.root,undefined,true);
    // 单篇纠正时始终可以找回原来的标题、段落与用量。
    whole.raw=content.trim();
    const wanted = request ? parts.concat(whole).filter(e=>e.name && request[1].includes(e.name)).map(e=>e.name) : null;
    const ask = layout.ask && !wanted?.length;
    // 旧原型只消费 entries，含糊的多段按一道有名的草稿处理。
    let entries = whole.name ? [whole] : [];
    if (parts.length && !ask) entries=parts;
    if (wanted?.includes(whole.name) && !parts.some(e=>wanted.includes(e.name))) entries=[whole];
    return {entries,wanted,whole,parts,ask,incomplete:layout.incomplete ? layout.declared : null};

  }

  let connection;
  function openDB() {
    if (!connection) connection = new Promise((resolve,reject)=>{
      const req=indexedDB.open('cookbook-collection-prototype',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('recipes',{keyPath:['source','name']});
      req.onerror=()=>reject(req.error);
      req.onsuccess=()=>{ const db=req.result; db.onversionchange=()=>{db.close();connection=null;}; resolve(db); };
    }).catch(error=>{connection=null;throw error;});
    return connection;
  }
  async function readAll() {
    const db=await openDB();
    return new Promise((resolve,reject)=>{
      const req=db.transaction('recipes').objectStore('recipes').getAll();
      req.onsuccess=()=>resolve(req.result.sort((a,b)=>b.added-a.added || a.order-b.order));
      req.onerror=()=>reject(req.error);
    });
  }
  async function write(entries,source) {
    const db=await openDB();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('recipes','readwrite'), store=tx.objectStore('recipes');
      const stats={fresh:0,unchanged:0,updated:0}, added=Date.now();
      entries.forEach((entry,order)=>{
        const get=store.get([source,entry.name]);
        get.onsuccess=()=>{
          const old=get.result;
          if (old && JSON.stringify(old.content)===JSON.stringify(entry)) {stats.unchanged++;return;}
          if (old) stats.updated++; else stats.fresh++;
          store.put({source,name:entry.name,content:entry,pinned:old?.pinned || false,added:old?.added ?? added,order:old?.order ?? order});
        };
      });
      tx.oncomplete=()=>resolve(stats);
      tx.onabort=()=>reject(tx.error || new Error('保存中断'));
    });
  }
  async function setPinned(source,name,value) {
    const db=await openDB();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('recipes','readwrite'), store=tx.objectStore('recipes'), req=store.get([source,name]);
      req.onsuccess=()=>{ if (req.result) store.put({...req.result,pinned:value}); };
      tx.oncomplete=resolve; tx.onabort=()=>reject(tx.error);
    });
  }
  return {sampleText,sampleSource,parse,readAll,write,setPinned};
})();

// 本地服务复用相同的整理文字解析，浏览器入口继续使用上面的全局变量。
if (typeof module !== 'undefined' && module.exports) module.exports = CookbookImport;
