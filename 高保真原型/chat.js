'use strict';

(() => {
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const button = (action, label, value = '', css = '') => '<button type="button" data-action="'+action+'" data-value="'+esc(value)+'" class="'+css+'">'+label+'</button>';
  const date = (value = new Date()) => [value.getFullYear(), ...[value.getMonth()+1,value.getDate()].map(n=>String(n).padStart(2,'0'))].join('-');
  const dayLabel = value => value.replace(/^(\d+)-0?(\d+)-0?(\d+)$/, (_,year,month,day) => (year === date().slice(0,4) ? '' : year+'年')+month+'月'+day+'日');
  const sesame = {name:'黑芝麻糊',source:'',content:{categories:['早餐'],items:[['黑芝麻','用量未写'],['红枣','用量未写']],prep:[],tips:[]}};
  let scene = 'collect', rows = [], records = [], opened = null, filter = '全部', query = '';
  let sourceText = CookbookImport.sampleText, sourceUrl = '', sampleAttached = true, omitted = new Set();
  let attachment = '', waitingSource = false, waitingPhoto = false, target = '黑芝麻糊', busy = false, db;
  let pendingNote = null;

  function notify(text) { $('problem').textContent = text; }
  function inform(title, html) {
    $('info-title').textContent = title;
    $('info-body').innerHTML = html;
    if (!$('info').open) $('info').showModal();
  }
  function showView(view) {
    document.querySelector('.workbench').dataset.view = view;
    if (view === 'book') $('book').focus({preventScroll:true});
  }
  function append(role, text, extra = '') {
    const element = document.createElement('article');
    element.className = 'message '+role;
    element.innerHTML = (role === 'assistant' ? '<span class="speaker">厨房助手</span>' : '')+'<p>'+esc(text)+'</p>'+extra;
    $('messages').append(element);
    $('messages').scrollTop = $('messages').scrollHeight;
  }
  function sharedDB() {
    return new Promise((resolve,reject) => {
      const request = indexedDB.open('cookbook-sesame-journal-prototype',1);
      request.onupgradeneeded = () => request.result.createObjectStore('records',{keyPath:'id',autoIncrement:true}).createIndex('day','day');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  async function refresh() {
    const [recipes,entries] = await Promise.all([CookbookImport.readAll(), new Promise((resolve,reject) => {
      const req = db.transaction('records').objectStore('records').getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    })]);
    rows = recipes;
    if (opened && opened !== sesame) opened = rows.find(row=>row.source===opened.source && row.name===opened.name) || null;
    records = entries.filter(row=>row.key === 'sesame').sort((a,b)=>b.day.localeCompare(a.day)||b.id-a.id);
  }
  function recipeList(list) {
    return '<div class="result-list">'+list.map(row=>button('open',
      '<span><strong>'+esc(row.name)+'</strong><small>'+esc(row.content.items.slice(0,3).map(item=>item[0]).join('、'))+'</small></span><span class="arrow" aria-hidden="true">›</span>',
      JSON.stringify([row.source,row.name]),'result-row')).join('')+'</div>';
  }
  function summary() {
    return records.length ? (records[0].day === date() ? '今天' : dayLabel(records[0].day))+'做过 · 共 '+records.length+' 次' : '还没记过';
  }
  function ingredients(items) {
    return '<dl class="ingredients">'+items.map(([name,amount])=>'<div><dt>'+esc(name)+'</dt><dd>'+esc(amount)+'</dd></div>').join('')+'</dl>';
  }
  function renderBook(row = opened) {
    opened = row;
    if (!row) { renderLibrary(); return; }
    const isSesame = row === sesame;
    const latest = isSesame && records.find(record=>record.note || record.photo);
    const note = isSesame && records.find(record=>record.note);
    const title = '<h2>'+esc(row.name)+'</h2><p class="book-meta">'+esc(isSesame ? '早餐　/　'+summary() : row.content.categories.join(' · ')+'　/　想试')+'</p>';
    $('book').innerHTML = (isSesame ? '<header class="book-cover"><div>'+title+'</div><img src="photos/sesame.jpg" alt="黑芝麻糊菜谱参考图"></header>' : title) +
      (latest ? '<section class="book-quote"><h3>上次手记<time datetime="'+esc((note||latest).day)+'">'+dayLabel((note||latest).day)+'</time></h3>'+
        (note ? '<blockquote>'+esc(note.note)+'</blockquote>' : '')+
        (latest.photo ? (note && latest.id!==note.id ? '<p class="book-meta">'+dayLabel(latest.day)+'的照片</p>' : '')+'<img class="book-note-photo" src="'+esc(latest.photo)+'" alt="这次下厨的照片">' : '')+'</section>' : '')+
      '<section class="recipe-block"><h3>食材与用量</h3>'+ingredients(row.content.items)+'</section>'+
      (row.content.prep.length ? '<section class="recipe-block"><h3>动手前看一眼</h3><ul>'+row.content.prep.map(s=>'<li>'+esc(s)+'</li>').join('')+'</ul></section>' : '')+
      (row.content.tips.length ? '<section class="recipe-block"><h3>评论区小贴士</h3>'+row.content.tips.map(s=>'<p>'+esc(s)+'</p>').join('')+'</section>' : '')+
      '<div class="book-links">'+(isSesame ? button('history','下厨记录（'+records.length+'）')+button('credits','配图出处') : sourceLink(row.source))+'</div>'+
      (isSesame ? button('prepare-note',records.some(r=>r.day===date()) ? '给今天补一句' : '我做了这道菜','','pin') : '<button type="button" data-action="pin" class="pin" aria-pressed="'+Boolean(row.pinned)+'">'+(row.pinned?'已标为最近想试':'标为最近想试')+'</button>');
  }
  function sourceLink(source) {
    if (source === CookbookImport.sampleSource) return button('original','查看示例原文 ↗');
    try {
      const url = new URL(source);
      return ['http:','https:'].includes(url.protocol) ? '<a href="'+esc(url.href)+'" target="_blank" rel="noopener noreferrer">看原帖 ↗</a>' : '';
    } catch { return ''; }
  }
  function renderLibrary() {
    opened = null;
    const available = [sesame,...rows];
    const visible = available.filter(row=>(filter==='全部' || (filter==='最近想试' ? row.pinned : row.content.categories.includes(filter))) && row.name.includes(query));
    $('book').innerHTML = '<h2>翻翻手记</h2><input class="book-search" type="search" aria-label="搜菜名" placeholder="搜菜名" value="'+esc(query)+'">'+
      '<nav class="book-filters" aria-label="菜谱分类">'+['全部','早餐','面食','点心','最近想试'].map(c=>'<button data-action="filter" data-value="'+c+'" aria-pressed="'+(filter===c)+'">'+c+'</button>').join('')+'</nav><div id="library-results">'+recipeList(visible)+'</div>';
  }
  function showWelcome() {
    $('messages').innerHTML = '<div class="welcome"><h2>'+({collect:'这一帖喜欢的，<br>都收进来。',record:'趁还记得，<br>留给下次的自己。',recall:'想再做一道？<br>翻翻自己的经验。'}[scene])+'</h2><p>'+({collect:'把整理好的文字和原帖放在一起。收下后，点菜名就能看用量。',record:'一句话、一张照片都可以。会记在这一次下厨里。',recall:'可以问菜名，也可以问「最近想试的早餐有哪些」。'}[scene])+'</p></div>';
  }
  function setScene(next) {
    scene = next; waitingPhoto = false; pendingNote = null; attachment = ''; waitingSource = false;
    target = next === 'record' ? '黑芝麻糊' : null;
    $('message').value = {collect:'帮我收下这四道菜。',record:'下次多放点红枣，浓稠度刚好',recall:'黑芝麻糊上次想怎么改？'}[next];
    document.querySelectorAll('[data-scene]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.scene===next)));
    $('edit-source').hidden = next !== 'collect';
    $('add-photo').hidden = next !== 'record';
    showWelcome(); renderContext(); renderPhoto(); notify('');
    if (next==='collect') renderLibrary(); else renderBook(sesame);
    showView('chat');
  }
  function renderContext() {
    const count = CookbookImport.parse(sourceText).entries.filter(row=>!omitted.has(row.name)).length;
    $('context').innerHTML = scene==='collect' ? button('source',sourceText ? '▤ '+count+' 道菜的整理文字' : '＋ 补整理文字')+
      button('source',sourceUrl ? '↗ 已附原帖链接' : sampleAttached ? '↗ 示例原文' : '＋ 原帖链接') :
      scene==='record' && target ? '<span class="context-dish">记在黑芝麻糊 · 今天</span>'+button('unselect','×','','text-button') : '';
  }
  function renderPhoto() {
    $('photo-preview').hidden = !attachment;
    $('photo-preview').innerHTML = attachment ? '<img src="'+esc(attachment)+'" alt="待发送的照片">'+button('remove-photo','移除照片','','text-button') : '';
  }
  function renderChoices() {
    const entries = CookbookImport.parse($('source-text').value).entries;
    $('dish-choices').innerHTML = entries.map(e=>'<label><input type="checkbox" value="'+esc(e.name)+'" '+(omitted.has(e.name)?'':'checked')+'> '+esc(e.name)+'</label>').join('');
    $('selection').hidden = entries.length < 2;
  }
  function editSource() {
    $('source-text').value=sourceText; $('source-url').value=sourceUrl;
    $('source-error').textContent=''; renderChoices(); $('source-dialog').showModal();
  }
  async function collect(text) {
    if (/只收|只要/.test(text)) {
      const named = CookbookImport.parse(sourceText).entries.filter(e=>text.includes(e.name)).map(e=>e.name);
      if (!named.length) { append('assistant','想收哪几道？把菜名写在「只收」后面即可。'); return false; }
      omitted = new Set(CookbookImport.parse(sourceText).entries.map(e=>e.name).filter(name=>!named.includes(name)));
    }
    const link = text.match(/https?:\/\/[^\s<>]+/)?.[0];
    const supplied = CookbookImport.parse(text);
    if (link) { sourceUrl=link; sampleAttached=false; }
    if (supplied.entries.length) sourceText=text;
    if ((link && !supplied.entries.length) || !sourceText.trim()) {
      sourceText=''; waitingSource=true; renderContext();
      append('assistant','链接先留在这里。把小红书整理好的文字贴过来，就能继续收。');
      return false;
    }
    const parsed = CookbookImport.parse(sourceText);
    const entries=parsed.entries.filter(e=>!omitted.has(e.name) && (!parsed.wanted || parsed.wanted.includes(e.name)));
    if (!entries.length) { append('assistant','整理文字里还没分出要收的菜。点「文字与链接」看一下菜名和选择。'); return false; }
    if (new Set(entries.map(e=>e.name)).size !== entries.length) { append('assistant','这里有重复的菜名。点「文字与链接」区分一下，就能分别收下。'); return false; }
    if (!sourceUrl && !sampleAttached) { append('assistant','再附上这帖的链接吧，以后可以点回去看做法。'); return false; }
    const source = sourceUrl || CookbookImport.sampleSource;
    const stats = await CookbookImport.write(entries,source);
    await refresh();
    const saved = entries.map(entry=>rows.find(row=>row.name===entry.name && row.source===source));
    append('assistant',stats.fresh ? '收好了，'+saved.length+' 道菜都在手记里。' : stats.updated ? '这次的整理已保存。' : '这几道之前收过，都在这里。',recipeList(saved));
    renderBook(saved[0]); waitingSource=false; return true;
  }
  async function saveNote(note, photo, again=false, recordId=null) {
    // 复用黑芝麻糊原型的记录库，同一次补写在一个事务里读出并更新。
    const saved = await new Promise((resolve,reject) => {
      const tx=db.transaction('records','readwrite'), store=tx.objectStore('records');
      const req=store.index('day').getAll(date()); let result;
      req.onsuccess=()=>{
        const dayRows=req.result.filter(row=>row.key==='sesame').sort((a,b)=>b.id-a.id);
        if (!again && !recordId && dayRows.length>1) { result={choose:dayRows}; return; }
        const old = again ? null : recordId ? dayRows.find(row=>row.id===recordId) : dayRows[0];
        if (recordId && !old) { tx.abort(); return; }
        const text=old?.note && note && old.note!==note && !old.note.split('\n').includes(note) ? old.note+'\n'+note : note || old?.note || '';
        result={...(old||{key:'sesame',day:date(),tags:[],recipe:{name:'黑芝麻糊',items:sesame.content.items}}),note:text,photo:photo||old?.photo||'',revision:(old?.revision||0)+1};
        const put=store.put(result); put.onsuccess=()=>{result.id=put.result;};
      };
      tx.oncomplete=()=>resolve(result); tx.onabort=()=>reject(tx.error || new Error('记录保存中断'));
    });
    if (saved.choose) {
      pendingNote={note,photo};
      append('assistant','今天记过几次黑芝麻糊，这句补在哪一次？','<div class="reply-actions">'+saved.choose.map((row,i)=>button('choose-entry','第 '+(saved.choose.length-i)+' 次',row.id)).join('')+'</div>');
      return false;
    }
    await refresh();
    append('assistant','记在'+dayLabel(saved.day)+'的黑芝麻糊里了。'+(records.length?'一共做过 '+records.length+' 次。':''),
      (saved.note ? '<blockquote class="reply-note">'+esc(saved.note)+'</blockquote>' : '')+'<div class="reply-actions">'+button('open','翻开这个方子',JSON.stringify(['','黑芝麻糊']))+'</div>');
    renderBook(sesame); pendingNote=null; waitingPhoto=false; return true;
  }
  async function record(text) {
    if (/黑芝麻糊/.test(text)) target='黑芝麻糊';
    if (waitingPhoto && target && pendingNote) return saveNote(pendingNote.note,pendingNote.photo);
    if (!target) {
      waitingPhoto=true;
      pendingNote={note:text,photo:attachment};
      append('assistant','这次记在哪道菜下面？','<div class="reply-actions">'+button('choose-sesame','黑芝麻糊')+'</div>');
      return false;
    }
    const note = text.replace(/^(?:今天|今早)?(?:又)?做了黑芝麻糊[，,。\s]*/,'').trim();
    return saveNote(note,attachment,/又做了|再做了一次/.test(text));
  }
  async function search(text) {
    await refresh();
    if (/芝麻|上次|红枣/.test(text)) {
      const last=records.find(row=>row.note);
      append('assistant',last ? dayLabel(last.day)+'，你给自己留了这句。' : '黑芝麻糊在这里，还没有写过手记。',
        (last ? '<blockquote class="reply-note">'+esc(last.note)+'</blockquote>' : '')+recipeList([sesame]));
      renderBook(sesame); return true;
    }
    const categories=['早餐','正餐','面食','点心'];
    const category=categories.find(value=>text.includes(value));
    const pinned=/最近想试/.test(text);
    const exact=rows.filter(row=>text.includes(row.name));
    const matches=exact.length ? exact : category || pinned ? [sesame,...rows].filter(row=>(!category||row.content.categories.includes(category))&&(!pinned||row.pinned)) : [];
    append('assistant',matches.length ? '手记里找到了这些。' : '没有找到。可以试试菜名，或者问「早餐有哪些」。',recipeList(matches));
    return true;
  }
  async function run(work) {
    if (busy) return;
    busy=true; $('send').disabled=true; $('compose').inert=true; document.querySelector('.scenarios').inert=true;
    notify('');
    try { await work(); }
    catch { notify('这次没能保存，文字和照片还在，请再试一次。'); }
    finally { busy=false; $('send').disabled=false; $('compose').inert=false; document.querySelector('.scenarios').inert=false; }
  }
  $('compose').onsubmit = event=>{
    event.preventDefault();
    const text=$('message').value.trim();
    if (!text && !attachment) return;
    run(async()=>{
      if ($('messages').querySelector('.welcome')) $('messages').innerHTML='';
      append('user',text,attachment ? '<img class="message-image" src="'+esc(attachment)+'" alt="刚发来的照片">' : '');
      const ok = scene==='collect' || waitingSource ? await collect(text) : scene==='record' ? await record(text) : await search(text);
      if (ok) { $('message').value=''; attachment=''; renderPhoto(); }
      else if (waitingSource || waitingPhoto || pendingNote) $('message').value='';
      renderContext();
    });
  };
  $('source-form').onsubmit=event=>{
    event.preventDefault();
    const raw=$('source-url').value.trim();
    if (raw) {
      try { const url=new URL(raw); if (!['http:','https:'].includes(url.protocol)||url.username||url.password) throw new Error(); }
      catch { $('source-error').textContent='请贴完整的 http 或 https 链接。'; return; }
    }
    sourceUrl=raw; sourceText=$('source-text').value;
    sampleAttached=!raw && sourceText===CookbookImport.sampleText;
    omitted=new Set([...$('dish-choices').querySelectorAll('input:not(:checked)')].map(el=>el.value));
    if (CookbookImport.parse(sourceText).entries.length && omitted.size===CookbookImport.parse(sourceText).entries.length) { $('source-error').textContent='至少选一道想收的菜。'; return; }
    $('source-dialog').close(); renderContext();
  };
  $('source-text').oninput=renderChoices;
  $('edit-source').onclick=editSource;
  $('add-photo').onclick=()=>$('photo-file').click();
  $('photo-file').onchange=async event=>{
    const file=event.target.files[0]; if (!file) return;
    if (file.size>12*1024*1024) { notify('这张照片较大，请选 12 MB 以内的图片。'); return; }
    const url=URL.createObjectURL(file);
    await run(async()=>{
      try {
        const img=new Image(); img.src=url; await img.decode();
        const scale=Math.min(1,1600/Math.max(img.naturalWidth,img.naturalHeight));
        const canvas=document.createElement('canvas'); canvas.width=Math.round(img.naturalWidth*scale); canvas.height=Math.round(img.naturalHeight*scale);
        canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
        attachment=canvas.toDataURL('image/jpeg',.85); renderPhoto();
      } catch { notify('这张照片暂时打不开，请换一张 JPG 或 PNG。'); }
      finally { URL.revokeObjectURL(url); event.target.value=''; }
    });
  };
  $('show-book').onclick=()=>{renderLibrary();showView('book');};
  $('library').onclick=()=>renderLibrary();
  $('back-chat').onclick=()=>showView('chat');
  $('book').addEventListener('input',event=>{
    if (!event.target.matches('.book-search')) return;
    query=event.target.value.trim();
    $('library-results').innerHTML=recipeList([sesame,...rows].filter(row=>row.name.includes(query)&&(filter==='全部'||(filter==='最近想试'?row.pinned:row.content.categories.includes(filter)))));
  });
  document.addEventListener('click',event=>{
    const el=event.target.closest('button'); if (!el || busy) return;
    if (el.dataset.close) { $(el.dataset.close).close(); return; }
    if (el.dataset.scene) { setScene(el.dataset.scene); return; }
    const action=el.dataset.action, value=el.dataset.value;
    if (action==='open') {
      const [source,name]=JSON.parse(value);
      const row=!source&&name==='黑芝麻糊' ? sesame : rows.find(row=>row.source===source&&row.name===name);
      if (row) {renderBook(row);showView('book');} return;
    }
    if (action==='source') return editSource();
    if (action==='original') return inform('四道菜的示例原文','<pre>'+esc(CookbookImport.sampleText)+'</pre>');
    if (action==='remove-photo') {attachment='';renderPhoto();return;}
    if (action==='unselect') {target=null;renderContext();return;}
    if (action==='prepare-note') {setScene('record');$('message').value='';$('message').focus();return;}
    if (action==='filter') {filter=value;renderLibrary();return;}
    if (action==='pin') return run(async()=>{const row=opened;await CookbookImport.setPinned(row.source,row.name,!row.pinned);row.pinned=!row.pinned;renderBook(row);});
    if (action==='choose-sesame' && pendingNote) return run(async()=>{target='黑芝麻糊';const ok=await saveNote(pendingNote.note,pendingNote.photo);if(ok){attachment='';renderPhoto();renderContext();}});
    if (action==='choose-entry' && pendingNote) return run(async()=>{const ok=await saveNote(pendingNote.note,pendingNote.photo,false,Number(value));if(ok){attachment='';renderPhoto();}});
    if (action==='history') return inform('下厨记录',records.length ? records.map(row=>'<article class="history-entry"><strong>'+dayLabel(row.day)+'</strong><p>'+esc(row.note||'这次做过了')+'</p>'+(row.photo?'<img class="message-image" src="'+esc(row.photo)+'" alt="这次的照片">':'')+'<a href="做后手记.html#entry-'+row.id+'">'+(row.note?'改这条手记':'补手记')+'</a></article>').join('') : '<p>还没有记过。做完可以在聊天里留一句。</p>');
    if (action==='credits') return inform('配图出处','<p>菜谱参考图由 2225Group8 拍摄，按画面裁切。<a href="https://commons.wikimedia.org/wiki/File:Chinese_tongsui_-_Sesame_paste.jpg" target="_blank" rel="noreferrer">原图</a> · <a href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noreferrer">CC BY-SA 3.0</a></p>');
  });
  document.addEventListener('visibilitychange',()=>{if (!document.hidden && db && !busy) refresh().then(()=>renderBook()).catch(()=>notify('暂时读不到手记，请刷新重试。'));});
  (async()=>{
    try { db=await sharedDB(); db.onversionchange=()=>db.close(); await refresh(); setScene('collect'); }
    catch { notify('暂时读不到浏览器的记录，请允许本地存储后刷新。'); }
  })();
})();
