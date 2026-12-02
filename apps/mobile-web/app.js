const $ = selector => document.querySelector(selector);
const app = $('#app'), dialog = $('#dialog'), dialogBody = $('#dialog-body');
const categories = ['早餐','正餐','面食','点心'];
const state = {status:null,recipes:[],category:'',query:'',month:'',day:'',entry:null,photos:[],tags:[],source:null,target:null};
const pending = new Map();
const requestId=()=>crypto.randomUUID?.() || 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{const n=crypto.getRandomValues(new Uint8Array(1))[0]&15;return (c==='x'?n:(n&3)|8).toString(16);});
let routing = 0, busy = false, toastTimer, editorInitial = '';
const esc = value => String(value ?? '').replace(/[&<>"']/g, char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const dayLabel = day => day ? `${Number(day.slice(5,7))} 月 ${Number(day.slice(8))} 日` : '';
const photo = (id,alt='这次下厨的照片') => `<img src="/api/photos/${esc(id)}" alt="${esc(alt)}" loading="lazy">`;
const lines = value => value.split('\n').map(s=>s.trim()).filter(Boolean);
function toast(message) { clearTimeout(toastTimer);$('#status').textContent=message;toastTimer=setTimeout(()=>$('#status').textContent='',4500); }
async function api(path,options={}) {
  const method=options.method || 'GET';
  const payload=options.body===undefined ? undefined : JSON.stringify(options.body);
  const signature=method+path+payload;
  const headers={...(payload?{'Content-Type':'application/json'}:{})};
  if(options.command) {
    if(!pending.has(signature)) pending.set(signature,requestId());
    headers['Idempotency-Key']=pending.get(signature);
  }
  let response;
  try { response=await fetch(path,{method,headers,body:payload,credentials:'same-origin'}); }
  catch { throw new Error('连接中断，输入已保留。请检查连接后重试。'); }
  const result=await response.json();
  if(!response.ok) {const error=new Error(result.error || '暂时没能完成，请重试。');Object.assign(error,result,{status:response.status});throw error;}
  if(options.command) pending.delete(signature);
  return result;
}
const command=(path,body,method='POST')=>api(path,{body,method,command:true});
async function run(action) {
  if(busy) return;
  busy=true;const surface=dialog.open?dialogBody:app;surface.inert=true;surface.setAttribute('aria-busy','true');
  if(dialog.open) $('#dialog-error').textContent='';
  try { await action(); }
  catch(error) {if(dialog.open) $('#dialog-error').textContent=error.message;else toast(error.message);}
  finally {busy=false;surface.inert=false;surface.removeAttribute('aria-busy');}
}
function openDialog(title,html) {
  $('#dialog-title').textContent=title;dialogBody.innerHTML=html;$('#dialog-error').textContent='';
  if(!dialog.open) dialog.showModal();
}
function editorValue() {
  if(!state.entry || !$('#entry-form')) return '';
  return JSON.stringify({day:$('#entry-day').value,note:$('#entry-note').value,tags:state.tags,photos:state.photos});
}
function closeDialog(force=false,refresh=true) {
  if(busy && !force) return;
  if(!force && state.entry && editorValue()!==editorInitial && !window.confirm('这次修改还没保存。要放弃修改吗？')) return;
  state.entry=null;dialog.close();dialogBody.innerHTML='';if(refresh && location.hash!=='#import')route();
}
const ingredients = items => `<dl class="ingredients">${items.map(([name,amount])=>`<div><dt>${esc(name)}</dt><dd class="${amount&&amount!=='用量未写'?'quantified':''}">${esc(amount||'用量未写')}</dd></div>`).join('') || '<p class="hint">食材还没补全。</p>'}</dl>`;
const bullets = items => items.length ? `<ul>${items.map(item=>`<li>${esc(item)}</li>`).join('')}</ul>` : '';
const sourceLink = version => version.source ? `<a href="${esc(version.source)}" target="_blank" rel="noopener noreferrer">打开原帖 ↗</a>` : version.sample?'讨论中的示例，尚未附原帖':'自己记下的方子';
function auth() {
  const setup=!state.status.initialized;
  $('#navigation').hidden=true;$('#account-button').hidden=true;
  app.innerHTML=`<section class="auth fields"><h1>${setup?'翻开你的下厨手记':'欢迎回到厨房'}</h1><p class="lead">${setup?'给这本手记设一个私人口令。菜谱、照片和每次下厨的记录，都保存在这台电脑上。':'输入私人口令，接着翻你的方子。'}</p>${setup&&!state.status.canSetup?'<p>请先在运行服务的电脑上打开此页面，设置口令。</p>':`<form id="auth-form"><label for="password">私人口令</label><input type="password" id="password" name="password" minlength="8" maxlength="200" autocomplete="${setup?'new-password':'current-password'}" required><p class="hint">${setup?'至少 8 位，请妥善记住。以后在手机上也用它登录。':''}</p><button class="action wide">${setup?'开始记下厨':'打开手记'}</button></form>`}</section>`;
}
function row(recipe) {
  const note=recipe.latestNote?.note;
  return `<a class="recipe-row" href="#recipe/${recipe.id}">${recipe.latestPhoto?photo(recipe.latestPhoto.photos[0],recipe.name):''}<div class="copy"><strong>${esc(recipe.name)}</strong><small>${recipe.current.content.items.slice(0,4).map(i=>esc(i[0])).join('、')||'食材待补'}</small>${note?`<small class="excerpt">${esc(note)}</small>`:''}<small>${recipe.count?`做过 ${recipe.count} 次，最近 ${dayLabel(recipe.lastDay)}`:'还没做过'}</small></div><span class="arrow" aria-hidden="true">›</span></a>`;
}
function homeLists() {
  const q=state.query.trim().normalize('NFKC').toLowerCase();
  const recipes=state.recipes.filter(r=>(!state.category||r.categories.includes(state.category))&&(!q||(r.name+' '+r.current.content.items.map(i=>i[0]).join(' ')).normalize('NFKC').toLowerCase().includes(q)));
  const pinned=recipes.filter(r=>r.pinned),other=recipes.filter(r=>!r.pinned);
  $('#recipe-lists').innerHTML=recipes.length?`${pinned.length?`<section><h2 class="list-title">最近想试</h2><div class="recipe-columns">${pinned.map(row).join('')}</div></section>`:''}${other.length?`<section><h2 class="list-title">${pinned.length?'其余方子':'收进来的方子'}</h2><div class="recipe-columns">${other.map(row).join('')}</div></section>`:''}`:`<div class="empty-state"><h2>${state.recipes.length?'暂时没找到':'从一道想做的菜开始'}</h2><p class="lead">${state.recipes.length?'换个菜名、食材或分类试试。':'贴上整理好的食材和原帖，做完再留一句自己的体会。'}</p>${!state.recipes.length?'<div class="buttons"><a class="action" href="#import">收第一个方子</a><button class="quiet" data-action="example" data-example="four">用之前的四菜例子试试</button></div>':''}</div>`;
}
async function home(token) {
  const data=await api('/api/recipes');if(token!==routing) return;state.recipes=data.recipes;
  app.innerHTML=`<div class="page-head"><h1>我的方子</h1><a class="action" href="#import">收个方子</a></div><input class="search" type="search" id="recipe-search" value="${esc(state.query)}" placeholder="找一道菜，或一种食材" aria-label="搜索菜名或食材"><div class="filters" aria-label="菜谱分类">${['',...categories].map(c=>`<button data-action="category" data-category="${c}" aria-pressed="${state.category===c}">${c||'全部'}</button>`).join('')}</div><div id="recipe-lists"></div>`;
  homeLists();
}
function historyRow(entry) {
  return `<div class="entry-item"><button data-action="edit-entry" data-id="${entry.id}"><small>${esc(entry.day)}${entry.photos.length?`　${entry.photos.length} 张照片`:''}</small><p>${esc(entry.note||'这次做过，手记还没补。')}</p>${entry.tags.length?`<small>${entry.tags.map(esc).join(' / ')}</small>`:''}</button></div>`;
}
function originalText(content,preview=false) {
  if(!content.raw) return '';
  const preference=preview ? `<label class="original-preference"><input type="checkbox" class="expand-original" ${content.expandOriginal?'checked':''}>下次打开这道菜时展开全文</label>` : '';
  return `<div class="dish-original"><details ${content.expandOriginal?'open':''}><summary>完整原文</summary><p class="raw-text">${esc(content.raw)}</p></details>${preference}</div>`;
}
async function detail(id,token) {
  const r=await api('/api/recipes/'+id);if(token!==routing)return;state.recipe=r;
  const note=r.latestNote,picture=note?.photos.length?note:r.latestPhoto;
  app.innerHTML=`<article class="detail-wrap"><div class="detail-actions"><a class="quiet" href="#home">‹ 所有方子</a><button class="quiet" data-action="pin" data-id="${r.id}">${r.pinned?'取消最近想试':'放进最近想试'}</button><button class="quiet" data-action="manage">管理</button></div><h1 class="detail-title">${esc(r.name)}</h1><p class="detail-meta">${r.categories.map(esc).join(' / ')}${r.categories.length?'　':''}${r.count?`做过 ${r.count} 次，最近 ${dayLabel(r.lastDay)}`:'还没做过'}</p>${note?`<section class="note"><h2>上次留给自己的话 <time>${esc(note.day)}</time></h2><blockquote>${esc(note.note)}</blockquote>${note.versionId!==r.current.id?'<p class="hint">这条手记来自之前的方子，可在下厨记录中查看当时用量。</p>':''}</section>`:''}${picture?`<figure class="entry-figure"><a href="/api/photos/${picture.photos[0]}" target="_blank" rel="noopener">${photo(picture.photos[0],`${r.name}，${picture.day}`)}</a><figcaption>${esc(picture.day)} 的下厨照片${note&&picture.id!==note.id?'，来自另一次记录':''}</figcaption>${picture.photos.length>1?`<div class="photo-strip">${picture.photos.slice(1).map(id=>`<a href="/api/photos/${id}" target="_blank" rel="noopener">${photo(id)}</a>`).join('')}</div>`:''}</figure>`:''}<section class="detail-section"><div class="section-line"><h2>这次备料</h2><button class="quiet" data-action="versions">${r.versions.length>1?`${r.versions.length} 个方子`:'方子与来源'}</button></div>${ingredients(r.current.content.items)}<div class="section-line"><p class="source">${sourceLink(r.current)}</p><button class="quiet" data-action="edit-version">补充用量与要点</button></div></section>${r.current.content.prep.length?`<section class="detail-section"><h2>做之前看一眼</h2>${bullets(r.current.content.prep)}</section>`:''}${originalText({...r.current.content,expandOriginal:r.expandOriginal})}${r.current.content.tips.length?`<details class="source-tips"><summary>原帖与评论里的补充</summary>${bullets(r.current.content.tips)}</details>`:''}<div class="sticky-actions"><button class="action wide" data-action="cooked" data-id="${r.id}">${r.entries.some(e=>e.day===state.status.today)?'查看今天的记录':'我做了这道菜'}</button></div><section class="detail-section"><div class="section-line"><h2>下厨记录</h2><button class="quiet" data-action="backdate" data-id="${r.id}">补记以前做过</button>${r.entries.some(e=>e.day===state.status.today)?`<button class="quiet" data-action="cooked-again" data-id="${r.id}">今天又做了一次</button>`:''}</div>${r.entries.map(historyRow).join('')||'<p class="hint">做过之后，留句话给下次的自己。</p>'}</section></article>`;
}
function importView() {
  app.innerHTML=`<div class="page-head"><h1>${state.target?'添一个方子':'收个方子'}</h1><a class="quiet" href="${state.target?'#recipe/'+state.target:'#home'}">返回</a></div><p class="lead">菜谱和 App 分享文案可以一起贴。</p><form id="source-form" class="fields"><label for="source-text">菜谱或分享文案</label><textarea id="source-text" rows="8" maxlength="80000" placeholder="菜名：黑芝麻糊&#10;食材：……&#10;提前准备：……">${esc(state.source?.text||'')}</textarea><details class="separate-source" ${state.source?.url?'open':''}><summary>另外粘贴分享文案或链接</summary><label for="source-url">原帖分享</label><textarea id="source-url" rows="2" maxlength="80000" placeholder="直接粘贴从 App 复制的内容">${esc(state.source?.url||'')}</textarea></details><div class="buttons"><button class="action">整理看看</button><button type="button" class="quiet" data-action="manual">自己填一个</button></div></form><details class="source-tips"><summary>用之前讨论的例子</summary><div class="buttons"><button class="outline" data-action="example" data-example="four">视频里的四道菜</button><button class="outline" data-action="example" data-example="sesame">黑芝麻糊</button></div><p class="hint">示例只会填入文字，确认后才收录。黑芝麻糊的具体用量需要你补上。</p></details><div id="source-found"></div><div id="preview"></div>`;
}
const emptyDraft=()=>({name:'',items:[['','']],categories:[],prep:[],tips:[],raw:''});
function draftMarkup(entry,index) {
  return `<details class="draft-recipe" data-index="${index}" open><summary><input aria-label="收录第 ${index+1} 道菜" type="checkbox" class="select-draft" ${entry.selected===false?'':'checked'}><span>${esc(entry.name||'新方子')}</span></summary><label>菜名<input class="draft-name" value="${esc(entry.name)}" maxlength="80" required></label><div class="category-checks">${categories.map(c=>`<label><input type="checkbox" value="${c}" ${entry.categories.includes(c)?'checked':''}>${c}</label>`).join('')}</div><p class="field-label">食材与用量</p><div class="draft-items">${entry.items.map(ingredientEdit).join('')}</div><button class="quiet" data-action="add-ingredient" type="button">＋ 加一项食材</button><p class="hint">原文没写的用量先留空；删除食材名可移除这一项。</p><label>提前处理与要点<textarea class="draft-prep" rows="3">${esc(entry.prep.join('\n'))}</textarea></label>${originalText(entry,true)}${entry.tips.length?`<details><summary>原帖与评论补充</summary>${bullets(entry.tips)}</details>`:''}</details>`;
}
function ingredientEdit(item) { return `<div class="ingredient-edit"><input class="ingredient-name" aria-label="食材名" value="${esc(item[0])}" maxlength="120" placeholder="食材"><input class="ingredient-amount" aria-label="用量" value="${esc(item[1]==='用量未写'?'':item[1])}" maxlength="500" placeholder="用量未写"></div>`; }
function preview(entries, groupingButton='') {
  state.drafts=entries;
  const hint = state.target ? '给这道菜添方子时，只勾选一份。' : '';
  $('#preview').innerHTML=`<form id="draft-form" class="fields"><div class="section-line"><h2>准备收录 · ${entries.length} 道</h2>${groupingButton}</div>${hint?'<p class="hint">'+hint+'</p>':''}${entries.map(draftMarkup).join('')}<div class="buttons"><button class="action">确认收录</button></div></form>`;
  $('#preview').scrollIntoView({behavior:'smooth',block:'start'});
}

function chooseGrouping(mode) {
  const grouping=state.grouping;
  if(!grouping)return;
  // 两种排法分别保留编辑内容，切回时无需重新填写用量。
  if(grouping.mode && $('#draft-form')) {
    grouping[grouping.mode]=Array.from(document.querySelectorAll('.draft-recipe'),readDraft);
  }
  grouping.mode=mode;
  const other=mode==='whole'?'parts':'whole';
  const label=other==='whole'?'合成一道':'分成 '+grouping.parts.length+' 道';
  preview(grouping[mode],`<button type="button" class="quiet" data-action="group-dishes" data-mode="${other}">${label}</button>`);
}

function showSource(found) {
  const area=$('#source-found');
  if(!found?.urls.length) {area.replaceChildren();return;}
  if(found.urls.length===1) {
    area.innerHTML=`<p class="hint">原帖已识别　<a href="${esc(found.url)}" target="_blank" rel="noopener noreferrer">${esc(new URL(found.url).hostname)} ↗</a></p>`;
    return;
  }
  area.innerHTML=`<label for="choose-source">要保存哪个原帖？</label><select id="choose-source"><option value="">选择链接</option>${found.urls.map(url=>`<option value="${esc(url)}" ${found.url===url?'selected':''}>${esc(url)}</option>`).join('')}</select>`;
}

async function previewSource(manual=false) {
  state.previewSource=readSource();
  const data=await api('/api/imports/preview',{method:'POST',body:{...state.previewSource,manual}});
  state.grouping=null;
  showSource(data.source);
  if(data.source?.url) state.previewSource.selectedUrl=data.source.url;
  if(manual) {preview([{...emptyDraft(),raw:data.manualText || ''}]);return;}
  if(data.notice && !data.entries.length && !data.grouping) {
    state.unresolvedWhole=data.whole || null;
    $('#preview').innerHTML=`<p class="lead" role="status">${esc(data.notice)}</p>${data.whole?'<button class="outline" data-action="keep-whole">整篇收成一道</button>':''}`;
    return;
  }
  if(!data.grouping) {preview(data.entries);return;}
  const {parts,whole,ask}=data.grouping;
  state.grouping={parts,whole:[whole],mode:null};
  if(!ask) {chooseGrouping('parts');return;}
  const names=parts.map(dish=>dish.name).join('、');
  $('#preview').innerHTML=`<section aria-label="确认菜谱数量"><h2>这几段要收成几道菜？</h2><p class="lead">${esc(names)}</p>${data.notice?'<p class="hint">'+esc(data.notice)+'</p>':''}<div class="buttons"><button class="action" data-action="group-dishes" data-mode="whole">合成一道</button><button class="outline" data-action="group-dishes" data-mode="parts">分成 ${parts.length} 道</button></div></section>`;
  $('#preview').scrollIntoView({behavior:'smooth',block:'start'});
}
function readSource() {
  const text=$('#source-text').value.trim(),url=$('#source-url').value.trim();
  return {text,url,sample:state.source?.sample===true&&text===state.source.text&&!url};
}
async function example(which) {
  const data=await api('/api/examples');state.source={text:data[which],url:'',sample:true};state.target=null;
  if(location.hash==='#import') importView();else location.hash='import';
}
function readDraft(el) {
  return {
    selected:el.querySelector('.select-draft').checked,
    name:el.querySelector('.draft-name').value.trim(),categories:[...el.querySelectorAll('.category-checks input:checked')].map(i=>i.value),
    items:[...el.querySelectorAll('.ingredient-edit')].map(row=>[row.querySelector('.ingredient-name').value.trim(),row.querySelector('.ingredient-amount').value.trim()]).filter(i=>i[0]),
    ...(el.querySelector('.expand-original')?{expandOriginal:el.querySelector('.expand-original').checked}:{}),
    prep:lines(el.querySelector('.draft-prep').value),tips:state.drafts[Number(el.dataset.index)].tips,raw:state.drafts[Number(el.dataset.index)].raw,
  };
}
async function saveImport() {
  if($('#choose-source') && !$('#choose-source').value) {
    $('#choose-source').focus();
    throw new Error('检测到几个链接，请选择这次的原帖。');
  }
  const entries=Array.from(document.querySelectorAll('.draft-recipe'),readDraft)
    .filter(draft=>draft.selected).map(({selected,...entry})=>entry);
  if(!entries.length) throw new Error('先勾选至少一道想收的菜。');
  await submitImport({...state.previewSource,entries,targetRecipeId:state.target});
}
async function submitImport(input) {
  let result;
  try {result=await command('/api/imports',input);}
  catch(error) {
    if(!error.duplicates)throw error;
    presentDuplicates(error.duplicates,input);
    return;
  }
  if(dialog.open)closeDialog(true,false);
  state.importToResolve=null;
  state.source=null;
  app.innerHTML=`<div class="page-head"><h1>收好了</h1><a class="quiet" href="#home">翻翻我的方子</a></div><p class="lead">下次想做的时候，从这里翻回来。</p>${result.recipes.map(r=>`<a class="recipe-row" href="#recipe/${r.id}"><div class="copy"><strong>${esc(r.name)}</strong><small>${{created:'已收进手记',existing:'已收过，保留原来的记录',version_added:'已保留新方子，打开后可以选为下次使用'}[r.status]}</small></div><span class="arrow" aria-hidden="true">›</span></a>`).join('')}<div class="buttons"><button class="outline" data-action="new-import">继续收录</button></div>`;
}
function storedRecipeInfo(recipe) {
  const date=new Date(recipe.createdAt).toLocaleString('zh-CN',{hour12:false});
  const items=recipe.items || recipe.current?.content.items || [];
  const source=recipe.source ?? recipe.current?.source;
  const versions=Array.isArray(recipe.versions)?recipe.versions.length:recipe.versions;
  return `<p class="hint">${esc(date)} 收录 · 做过 ${recipe.count} 次 · ${versions} 份方子</p>
    <p>${items.slice(0,4).map(([name,amount])=>esc([name,amount].filter(Boolean).join(' '))).join('、')}</p>
    ${source?`<a class="source" href="${esc(source)}" target="_blank" rel="noopener noreferrer">核对原帖 ↗</a>`:'<small class="hint">未附原帖</small>'}`;
}

function presentDuplicates(conflicts,input) {
  state.importToResolve=input;
  state.importConflicts=conflicts;
  const fields=conflicts.map((conflict,index)=>{
    const candidates=conflict.candidates;
    const choices=candidates.map((recipe,i)=>`<option value="${recipe.id}">${conflict.deleted?'恢复并收进':'收进'}「${esc(recipe.name)}」${candidates.length>1?'（'+(i+1)+'）':''}</option>`).join('');
    const info=candidates.map((recipe,i)=>`<div class="manage-item">${candidates.length>1?`<strong>已有菜谱 ${i+1}</strong>`:''}${storedRecipeInfo(recipe)}</div>`).join('');
    return `<section><h3>${esc(conflict.name)}</h3><p>${conflict.deleted?'这份原帖在最近删除里。':'同名菜谱已收过。收进已有菜谱后，两份来源都可以回看。'}</p>${info}
      <label for="duplicate-${index}">这次收在哪里</label><select id="duplicate-${index}" required>${candidates.length>1?'<option value="">选择菜谱</option>':''}${choices}${conflict.deleted?'':'<option value="separate">单独收为另一道菜</option>'}</select></section>`;
  }).join('');
  openDialog('这道菜已经收过',`<form class="fields" id="duplicate-form">${fields}<div class="buttons"><button class="action">按选择收录</button><button type="button" class="quiet" data-action="close-dialog">回去看看</button></div></form>`);
}

async function resolveDuplicates() {
  const choices=state.importConflicts.map((conflict,index)=>{
    const value=$('#duplicate-'+index).value;
    return value==='separate'?{name:conflict.name,separate:true}:{name:conflict.name,attach:value};
  });
  const old=state.importToResolve.duplicateChoices || [];
  const remaining=old.filter(choice=>!choices.some(next=>next.name===choice.name));
  await submitImport({...state.importToResolve,duplicateChoices:remaining.concat(choices)});
}

async function manageRecipe() {
  const {recipes}=await api('/api/recipes');
  const current=recipes.find(recipe=>recipe.id===state.recipe.id);
  if(!current) throw new Error('菜谱已变化，请重新打开。');
  state.recipe=current;
  const others=recipes.filter(recipe=>recipe.id!==current.id)
    .sort((a,b)=>Number(b.name===current.name)-Number(a.name===current.name));
  state.mergeCandidates=others;
  const same=others.filter(recipe=>recipe.name===current.name);
  const options=others.map(recipe=>`<option value="${recipe.id}">${esc(recipe.name)} · ${esc(new Date(recipe.createdAt).toLocaleString('zh-CN',{hour12:false}))} · 做过 ${recipe.count} 次</option>`).join('');
  openDialog('管理菜谱',`<section class="manage-item"><h3>${esc(current.name)}</h3>${storedRecipeInfo(current)}</section>
    ${others.length?`<div class="fields"><label for="merge-candidate">把重复条目合并到当前菜谱</label><select id="merge-candidate"><option value="">选择另一条菜谱</option>${options}</select>
    ${same.length?`<p class="hint">还有 ${same.length} 条同名菜谱，已排在最前面。</p>`:''}<button class="outline" data-action="review-merge">核对两条菜谱</button></div>`:''}
    <div class="buttons"><button class="quiet" data-action="review-trash">删除这道菜</button></div>`);
  if(same.length===1) $('#merge-candidate').value=same[0].id;
}

function reviewMerge() {
  const duplicate=state.mergeCandidates.find(recipe=>recipe.id===$('#merge-candidate').value);
  if(!duplicate) throw new Error('请选择要合并进来的另一条菜谱。');
  const current=state.recipe;
  state.mergeFrom=duplicate;
  openDialog('合并这两条菜谱？',`<section class="manage-item"><h3>保留 · ${esc(current.name)}</h3>${storedRecipeInfo(current)}</section>
    <section class="manage-item"><h3>合入 · ${esc(duplicate.name)}</h3>${storedRecipeInfo(duplicate)}</section>
    <p>合并后保留第一条的常用方子。两边的原帖、方子、${current.count+duplicate.count} 次下厨记录及照片都会归到一起。</p>
    <div class="buttons"><button class="action" data-action="confirm-merge">确认合并</button><button class="quiet" data-action="manage">返回</button></div>`);
}

function reviewTrash() {
  const recipe=state.recipe;
  openDialog('将这道菜移到最近删除？',`<h3>${esc(recipe.name)}</h3>${storedRecipeInfo(recipe)}
    <p>这条菜谱和它的下厨记录会从菜谱列表和日历中收起。可在「我的 → 最近删除」一起恢复。</p>
    <div class="buttons"><button class="action" data-action="confirm-trash">移到最近删除</button><button class="quiet" data-action="close-dialog">取消</button></div>`);
}

async function trashPage(token) {
  const {recipes}=await api('/api/trash');
  if(token!==routing)return;
  app.innerHTML=`<div class="page-head"><h1>最近删除</h1><a class="quiet" href="#home">返回菜谱</a></div>
    ${recipes.map(recipe=>`<section class="manage-item"><h3>${esc(recipe.name)}</h3>${storedRecipeInfo(recipe)}
    <button class="outline" data-action="restore" data-id="${recipe.id}" data-revision="${recipe.revision}">恢复菜谱</button></section>`).join('')||'<p class="lead">这里还没有删除的菜谱。</p>'}`;
}

function versionContent(version) {return `${ingredients(version.content.items)}${bullets(version.content.prep)}<p class="source">${sourceLink(version)}</p>${version.content.raw?`<details><summary>收录时的文字</summary><p class="raw-text">${esc(version.content.raw)}</p></details>`:''}`;}
function versions() {
  const r=state.recipe;
  openDialog('留存的方子',`${r.versions.map((v,i)=>`<section class="version"><h3>${v.id===r.current.id?'下次正在用的方子':'留存的另一份方子'}</h3><p class="hint">${esc(v.createdAt.slice(0,10))} 收录</p><details ${v.id===r.current.id?'open':''}><summary>食材、用量与来源</summary>${versionContent(v)}</details>${v.id!==r.current.id?`<button class="outline" data-action="adopt" data-id="${v.id}">下次用这个</button>`:''}</section>`).join('')}<div class="buttons"><button class="action" data-action="add-version">添一个方子</button></div>`);
}
async function cooked(id,again=false,day) {
  state.status=await api('/api/status');
  try {const entry=await command('/api/entries',{recipeId:id,day:day||state.status.today,again});await editEntry(entry.id);}
  catch(error) {
    if(!error.entries) throw error;
    openDialog('补哪一次的手记？',error.entries.map(historyRow).join('')+`<button class="outline" data-action="cooked-again" data-id="${id}" data-day="${day||state.status.today}">这天另做了一次</button>`);
  }
}
async function editEntry(id) {
  state.entry=await api('/api/entries/'+id);const e=state.entry;state.photos=[...e.photos];state.tags=[...e.tags];
  openDialog('这次做得怎么样？',`<p class="lead">${esc(e.name)}，这次做过已经记下了。</p><form id="entry-form" class="fields"><label for="entry-day">下厨日期</label><input id="entry-day" type="date" min="1900-01-01" max="${state.status.today}" value="${e.day}" required><label for="entry-note">留句话给下次的自己</label><textarea id="entry-note" maxlength="10000" rows="4" placeholder="下次多放点红枣，浓稠度刚好">${esc(e.note)}</textarea><div class="tag-buttons">${['好吃','省事','费工'].map(tag=>`<button type="button" data-action="tag" data-tag="${tag}" aria-pressed="${state.tags.includes(tag)}">${tag}</button>`).join('')}</div><div id="entry-photos" class="photo-strip"></div><label class="upload-label" for="photo-input">＋ 加几张照片</label><input type="file" id="photo-input" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" multiple><p class="hint">最多 8 张，每张不超过 12 MB。</p><details class="used-version"><summary>这次照着做的方子</summary>${versionContent(e.version)}</details><div class="buttons"><button class="action">保存手记</button><button type="button" class="quiet" data-action="close-dialog">以后再补</button></div></form>`);
  renderPhotos();editorInitial=editorValue();
}
function renderPhotos() {$('#entry-photos').innerHTML=state.photos.map(id=>`<div class="photo-tile">${photo(id)}<button type="button" data-action="remove-photo" data-id="${id}">移除照片</button></div>`).join('');}
async function upload(files) {
  if(state.photos.length+files.length>8) throw new Error('每次下厨最多放 8 张照片。');
  for(const file of files) {
    if(file.size>12*1024*1024) throw new Error(`${file.name} 超过 12 MB，请换小一点的照片。`);
    const response=await fetch('/api/photos',{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:file});
    const data=await response.json();if(!response.ok)throw new Error(data.error);
    state.photos.push(data.id);renderPhotos();
  }
  $('#photo-input').value='';
}
async function saveEntry() {
  await command('/api/entries/'+state.entry.id,{revision:state.entry.revision,day:$('#entry-day').value,note:$('#entry-note').value,tags:state.tags,photoIds:state.photos},'PATCH');
  closeDialog(true);toast('手记已保存，下次打开这道菜就能看到。');
}
async function calendar(token) {
  if(!state.month)state.month=state.status.today.slice(0,7);
  const data=await api('/api/calendar?month='+state.month);if(token!==routing)return;state.calendar=data.entries;
  if(!state.day.startsWith(state.month))state.day=state.month===state.status.today.slice(0,7)?state.status.today:state.month+'-01';
  const [year,month]=state.month.split('-').map(Number),count=new Date(year,month,0).getDate(),offset=(new Date(year,month-1,1).getDay()+6)%7;
  app.innerHTML=`<div class="page-head"><h1>下厨日历</h1></div><div class="month-bar"><p class="hint">这个月做过 ${data.entries.length} 次</p><input type="month" id="calendar-month" min="1900-01" max="${state.status.today.slice(0,7)}" value="${state.month}" aria-label="选择月份"></div><div class="calendar-grid">${['一','二','三','四','五','六','日'].map(s=>`<small>${s}</small>`).join('')}${'<span></span>'.repeat(offset)}${Array.from({length:count},(_,i)=>{const day=state.month+'-'+String(i+1).padStart(2,'0'),has=data.entries.some(e=>e.day===day);return `<button data-action="day" data-day="${day}" aria-label="${day}${has?'，做过菜':''}" aria-pressed="${state.day===day}" class="${has?'has-entry':''}">${i+1}</button>`;}).join('')}</div><div id="day-entries"></div>`;
  dayEntries();
}
function dayEntries() {const entries=state.calendar.filter(e=>e.day===state.day);$('#day-entries').innerHTML=`<h2 class="list-title">${dayLabel(state.day)}</h2>${entries.map(e=>`<div class="entry-item"><a href="#recipe/${e.recipeId}"><strong>${esc(e.name)}</strong></a><button data-action="edit-entry" data-id="${e.id}"><p>${esc(e.note||'这次做过，手记还没补。')}</p><small>${e.photos.length?`${e.photos.length} 张照片　`:''}补写这次手记</small></button></div>`).join('')||'<p class="lead">这天还没有下厨记录。</p>'}`;}
async function route() {
  const token=++routing;
  try {
    if(!state.status) state.status=await api('/api/status');
    if(!state.status.authenticated) {auth();return;}
    $('#navigation').hidden=false;$('#account-button').hidden=false;
    const hash=(location.hash.slice(1)||(location.pathname==='/chat'?'chat':'home')).split('/');
    $('#navigation').querySelectorAll('a').forEach(a=>a.toggleAttribute('aria-current',false));
    const active=$(`#navigation a[href="#${['calendar','chat'].includes(hash[0])?hash[0]:'home'}"]`);active?.setAttribute('aria-current','page');
    if(hash[0]==='recipe'&&hash[1]) await detail(hash[1],token);
    else if(hash[0]==='import') {importView();if(state.editDraft){state.previewSource=state.source;preview([state.editDraft]);state.editDraft=null;}}
    else if(hash[0]==='trash') await trashPage(token);
    else if(hash[0]==='calendar') await calendar(token);
    else if(hash[0]==='chat') app.innerHTML='<div class="page-head"><h1>厨房聊聊</h1></div><p class="lead">厨房助手还在准备中。配置模型 API 后，就可以在这里发链接、找方子和记下厨。</p><div class="buttons"><a class="action" href="#import">先收个方子</a><a class="quiet" href="#home">翻翻我的手记</a></div>';
    else await home(token);
  }catch(error) {if(token!==routing)return;app.innerHTML=`<div class="empty-state"><h2>暂时没能打开</h2><p class="lead">${esc(error.message)}</p><button class="outline" data-action="reload">重新打开</button></div>`;}
}
document.addEventListener('submit',event=>{
  event.preventDefault();
  run(async()=>{
    if(event.target.id==='auth-form') {await api(state.status.initialized?'/api/login':'/api/setup',{method:'POST',body:{password:$('#password').value}});state.status=await api('/api/status');await route();}
    if(event.target.id==='source-form') await previewSource();
    if(event.target.id==='duplicate-form') await resolveDuplicates();
    if(event.target.id==='draft-form') await saveImport();
    if(event.target.id==='entry-form') await saveEntry();
    if(event.target.id==='backdate-form') await cooked(state.recipe.id,false,$('#backdate-day').value);
  });
});
document.addEventListener('click',event=>{
  const button=event.target.closest('[data-action]');if(!button)return;const action=button.dataset.action;
  if(action==='close-dialog'){closeDialog();return;}
  run(async()=>{
    if(action==='category'){state.category=button.dataset.category;document.querySelectorAll('.filters button').forEach(b=>b.setAttribute('aria-pressed',b===button));homeLists();}
    if(action==='pin'){await command('/api/recipes/'+button.dataset.id+'/pin',{pinned:!state.recipe.pinned});await route();}
    if(action==='example')await example(button.dataset.example);
    if(action==='keep-whole' && state.unresolvedWhole)preview([state.unresolvedWhole]);
    if(action==='group-dishes')chooseGrouping(button.dataset.mode);
    if(action==='manual')await previewSource(true);
    if(action==='new-import'){state.source=null;state.target=null;importView();}
    if(action==='add-ingredient')button.closest('.draft-recipe').querySelector('.draft-items').insertAdjacentHTML('beforeend',ingredientEdit(['','']));
    if(action==='manage')await manageRecipe();
    if(action==='review-merge')reviewMerge();
    if(action==='review-trash')reviewTrash();
    if(action==='confirm-trash'){
      await command('/api/recipes/'+state.recipe.id+'/trash',{revision:state.recipe.revision});
      closeDialog(true,false);location.hash='home';toast('已移到最近删除。');
    }
    if(action==='confirm-merge'){
      await command('/api/recipes/'+state.recipe.id+'/merge',{revision:state.recipe.revision,duplicateId:state.mergeFrom.id,duplicateRevision:state.mergeFrom.revision});
      closeDialog(true);toast('已合并到这道菜。');
    }
    if(action==='show-trash'){closeDialog(true,false);location.hash='trash';}
    if(action==='restore'){
      await command('/api/recipes/'+button.dataset.id+'/restore',{revision:Number(button.dataset.revision)});
      location.hash='recipe/'+button.dataset.id;toast('菜谱和下厨记录已恢复。');
    }
    if(action==='versions')versions();
    if(action==='edit-version'){const v=state.recipe.current;state.target=state.recipe.id;state.source={text:v.content.raw,url:v.source,sample:v.sample};state.editDraft={...structuredClone(v.content),expandOriginal:state.recipe.expandOriginal};location.hash='import';}
    if(action==='backdate')openDialog('补记一次下厨',`<form id="backdate-form" class="fields"><label for="backdate-day">哪天做的 ${esc(state.recipe.name)}？</label><input id="backdate-day" type="date" min="1900-01-01" max="${state.status.today}" value="${state.status.today}" required><button class="action">记下这次</button></form>`);
    if(action==='add-version'){state.target=state.recipe.id;state.source=null;closeDialog(true);location.hash='import';}
    if(action==='adopt'){await command('/api/recipes/'+state.recipe.id+'/adopt',{versionId:button.dataset.id,revision:state.recipe.revision});closeDialog(true);toast('下次就用这个方子。');}
    if(action==='cooked'||action==='cooked-again')await cooked(button.dataset.id,action==='cooked-again',button.dataset.day);
    if(action==='edit-entry')await editEntry(button.dataset.id);
    if(action==='tag'){const tag=button.dataset.tag;state.tags=state.tags.includes(tag)?state.tags.filter(t=>t!==tag):[...state.tags,tag];button.setAttribute('aria-pressed',state.tags.includes(tag));}
    if(action==='remove-photo'){state.photos=state.photos.filter(id=>id!==button.dataset.id);renderPhotos();}
    if(action==='day'){state.day=button.dataset.day;document.querySelectorAll('.calendar-grid button').forEach(b=>b.setAttribute('aria-pressed',b===button));dayEntries();}
    if(action==='account')openDialog('我的下厨手记',(state.status.storage==='cloud' ? '<p>菜谱、照片和下厨记录保存在云端。在手机或电脑上打开这个网址，就能翻阅同一本手记。</p>' : '<p>菜谱、照片和下厨记录保存在运行服务的这台电脑上。手机与电脑打开同一个服务，就能翻同一本手记。</p><p class="hint">备份方式见项目中的「本地使用说明」。</p>')+'<div class="buttons"><button class="outline" data-action="show-trash">最近删除</button><button class="quiet" data-action="logout">退出登录</button></div>');
    if(action==='logout'){await api('/api/logout',{method:'POST'});state.status=null;closeDialog(true);}
    if(action==='reload'){state.status=null;await route();}
  });
});
document.addEventListener('input',event=>{
  if(['source-text','source-url'].includes(event.target.id)) {$('#preview').replaceChildren();$('#source-found').replaceChildren();}
  if(event.target.id==='recipe-search'){state.query=event.target.value;homeLists();}
  if(event.target.matches('.draft-name'))event.target.closest('.draft-recipe').querySelector('summary span').textContent=event.target.value||'新方子';
});
document.addEventListener('change',event=>{
  if(event.target.id==='choose-source')state.previewSource.selectedUrl=event.target.value;
  if(event.target.id==='calendar-month'&&event.target.value){state.month=event.target.value;run(()=>route());}
  if(event.target.id==='photo-input'){const files=[...event.target.files];run(()=>upload(files));}
});
dialog.addEventListener('cancel',event=>{event.preventDefault();closeDialog();});
window.addEventListener('hashchange',()=>{if(location.hash!=='#import'){state.source=null;state.target=null;}route();window.scrollTo(0,0);});
window.addEventListener('beforeunload',event=>{if(state.entry&&editorValue()!==editorInitial){event.preventDefault();event.returnValue='';}});
route();
