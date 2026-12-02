'use strict';

(() => {
  const {sampleText,sampleSource,parse,readAll,write,setPinned}=CookbookImport;
  const id = name=>document.getElementById(name);
  const form=id('collect-form'), board=id('board'), message=id('message'), urlField=id('url'), output=id('output');
  const original=id('original');
  original.querySelector('pre').textContent=sampleText;
  original.querySelector('button').onclick=()=>original.close();
  const esc = value=>String(value).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const action = (key,title,cls='text-link',value='',extra='')=>'<button type="button" class="'+cls+'" data-do="'+key+'" data-value="'+esc(value)+'" '+extra+'>'+title+'</button>';
  const useSample = ()=> {
    message.value=sampleText;
    urlField.value='';
    ignored.clear(); selectionText=''; sampleAttached=true;
    syncDraft();
  };

  let draft=[], selected=[], ignored=new Set(), selectionText='', sample=false, sampleAttached=true;
  let screen='draft', previous='draft', opened=null, receipt=[], stats=null, library=[], busy=false;
  let filter='全部', query='';
  let navigation=0;

  function parseMessage() {
    // 整段聊天连同末尾分享链接一起粘贴，也走同一条收录流程。
    const trailing=message.value.match(/(?:^|\n)\s*(?:(?:原帖|原址)(?:链接)?\s*[：:]?\s*)?(https?:\/\/[^\s<>]+)\s*$/i);
    const text=trailing?message.value.slice(0,trailing.index):message.value;
    return {text,link:trailing?.[1] || ''};
  }
  function urlValue(raw) {
    if (!raw) return '';
    try {
      const url=new URL(raw.trim());
      if (!['https:','http:'].includes(url.protocol)||url.username||url.password) return '';
      return url.href;
    } catch { return ''; }
  }
  function draftSource() {
    const input=urlField.value.trim()||parseMessage().link;
    return input ? urlValue(input) : sample && sampleAttached?sampleSource:'';
  }
  function sourceLabel(source) {
    if (source===sampleSource) return '示例原文';
    if (!source) return '尚未附链接';
    return new URL(source).hostname;
  }
  function sourceLink(source) {
    if (!source) return '';
    if (source===sampleSource) return action('source','查看示例原文','source-anchor');
    return '<a target="_blank" rel="noopener noreferrer" class="source-anchor" href="'+esc(source)+'">看原帖 ↗</a>';
  }
  function syncDraft(keepSelection=false) {
    const {text,link}=parseMessage(), parsed=parse(text);
    draft=parsed.entries;
    const currentInstruction=JSON.stringify(parsed.wanted);
    if (!keepSelection && selectionText!==currentInstruction) {
      ignored=new Set(parsed.wanted ? draft.map(e=>e.name).filter(n=>!parsed.wanted.includes(n)) : []);
      selectionText=currentInstruction;
    }
    sample=draft.length>0 && draft.every(e=>['烤牛奶','紫薯米糊','黄瓜厚蛋烧','油泼面'].includes(e.name));
    const attached=sample && sampleAttached && !link && !urlField.value.trim();
    id('sample-attachment').hidden=!attached;
    urlField.hidden=attached;
    selected=draft.filter(e=>!ignored.has(e.name));
    id('choices').innerHTML=draft.map((e,i)=>'<label><input type="checkbox" data-choice="'+i+'" '+(ignored.has(e.name)?'':'checked')+'>'+esc(e.name)+'</label>').join('');
    id('choose').hidden=draft.length<2;
    id('send').disabled=busy || !selected.length;
    id('send').textContent=selected.length?'收进手记 · '+selected.length+' 道':'收进手记';
    id('url-hint').textContent=attached?'本地演示链接，四道菜共用同一来源。':link && !urlField.value.trim()?'已读到文字末尾的原帖链接。':'收下的菜都能点回这个原帖。';
    id('problem').textContent=message.value.trim() && !draft.length?'还没分出菜名。可用「【菜名】」或编号分隔整理文字。':draft.length&&!selected.length?'选一道想收的菜即可。':'';
    screen='draft'; opened=null;
    render();
  }
  function asDraftRows() {
    const source=draftSource();
    return selected.map(content=>({source,name:content.name,content,pinned:false}));
  }
  function rowList(rows) {
    return '<div class="recipe-index">'+rows.map((row,i)=>{
      const e=row.content;
      const brief=e.items.slice(0,3).map(([name,amount])=>amount==='用量未写'?name:name+' '+amount).join('、');
      return action('open','<span><strong>'+esc(row.name)+'</strong><small>'+esc(brief||'查看整理文字')+'</small>'+
        (e.short?'<small>'+esc(e.short)+'</small>':'')+'</span><i class="chevron" aria-hidden="true"></i>','index-row',i);
    }).join('')+'</div>';
  }
  function sourceIntro(source) {
    return source?sourceLink(source):'可在左侧补上原帖链接';
  }
  function preview() {
    const source=draftSource();
    return '<div class="tool-line"><span class="context">随文字整理</span></div><h2>这一帖的方子</h2>'+
      '<p class="intro">'+(selected.length?'已分出 '+draft.length+' 道，准备收下 '+selected.length+' 道。':'贴好整理文字，就能在这里看看每一道。')+'</p>'+
      rowList(asDraftRows())+(selected.length?'<div class="original-line">共同来源　'+sourceIntro(source)+'</div>':'');
  }
  function result() {
    const title=stats.fresh===0 && stats.updated===0?'已经收过了':'收好了';
    const parts=[];
    if (stats.fresh) parts.push(stats.fresh+' 道新菜已放进「想试」');
    if (stats.updated) parts.push('更新 '+stats.updated+' 道');
    if (stats.unchanged) parts.push(stats.unchanged+' 道之前收过');
    return '<div class="tool-line"><span class="context done">下厨手记</span>'+action('compose','返回收录','text-link')+'</div>'+
      '<h2>'+title+'</h2><p class="intro">'+parts.join('，')+'。点菜名就能翻开。</p>'+rowList(receipt)+
      '<div class="original-line">共同来源　'+sourceLink(receipt[0].source)+'</div>'+
      '<div class="result-actions">'+action('library','翻开已收菜谱','outline-btn')+'</div>';
  }
  function libraryRows() {
    return library.filter(row=>(filter==='全部'||(filter==='最近想试'?row.pinned:row.content.categories.includes(filter)))&&row.name.includes(query.trim()));
  }
  function libraryResults() {
    const rows=libraryRows();
    return rows.length?rowList(rows):'<p class="empty">'+(library.length?'没有符合条件的菜谱。':'这里会留着你收下来的方子。')+'</p>';
  }
  function libraryView() {
    const categories=[...new Set(library.flatMap(r=>r.content.categories))];
    return '<div class="tool-line"><span class="context done">已收菜谱</span>'+action('compose','收个方子')+'</div>'+
      '<h2>下厨手记</h2><p class="intro">共收了 '+library.length+' 道菜。</p>'+
      '<input aria-label="搜已收菜谱" type="search" id="search-collection" value="'+esc(query)+'" placeholder="搜菜名">'+
      '<nav class="library-filters" aria-label="筛选已收菜谱">'+['全部','最近想试',...categories].map(c=>action('filter',esc(c),'',c,'aria-pressed="'+(c===filter)+'"')).join('')+'</nav>'+
      '<div id="library-results">'+libraryResults()+'</div>';
  }
  function detail() {
    const row=opened,e=row.content,saved=previous!=='draft';
    return '<div class="tool-line">'+action('back','‹ '+({library:'已收菜谱',receipt:'本次收录',draft:'待收菜谱'}[previous]))+
      (saved?action('pin',row.pinned?'已标为最近想试':'标为最近想试','outline-btn','','aria-pressed="'+row.pinned+'"'):'<span class="context">收录预览</span>')+'</div>'+
      '<h2 class="recipe-name">'+esc(row.name)+'</h2><p class="recipe-meta">'+esc(e.categories.join(' · '))+
      (e.categories.length?'　/　':'')+(saved?'想试':'待收录')+'</p>'+
      '<div class="recipe-block"><h3>食材与用量</h3>'+(e.items.length?'<dl class="ingredients">'+e.items.map(([name,amount])=>'<div><dt>'+esc(name)+'</dt><dd class="'+(amount.includes('未写')?'':'quantified')+'">'+esc(amount)+'</dd></div>').join('')+'</dl>':'<p>整理文字未列出食材。</p>')+'</div>'+
      (e.prep.length?'<div class="recipe-block"><h3>动手前看一眼</h3><ul>'+e.prep.map(s=>'<li>'+esc(s)+'</li>').join('')+'</ul></div>':'')+
      (e.tips.length?'<aside class="recipe-block tip"><h3>评论区小贴士</h3>'+e.tips.map(s=>'<p>'+esc(s)+'</p>').join('')+'</aside>':'')+
      '<div class="original-line">原帖来源　'+sourceLink(row.source)+'</div>';
  }
  function render() {
    const views={draft:preview,receipt:result,library:libraryView,detail};
    output.innerHTML=views[screen]();
  }
  function showOutput() {
    board.dataset.mobile='read';
    if(matchMedia('(max-width:760px)').matches) window.scrollTo(0,0);
    output.focus({preventScroll:true});
  }
  function compose() {
    navigation++;
    board.dataset.mobile='compose';
    screen='draft';render();
    message.focus({preventScroll:true});
    if(matchMedia('(max-width:760px)').matches) window.scrollTo(0,0);
  }
  async function showLibrary() {
    const token=++navigation;
    try {
      const rows=await readAll();
      if(token!==navigation) return;
      library=rows; query=''; filter='全部'; screen='library'; render(); showOutput();
    } catch { id('problem').textContent='暂时无法读取此浏览器的收藏。请检查本地存储后重试。'; board.dataset.mobile='compose'; }
  }
  async function submit(event) {
    event.preventDefault();
    if(busy||!selected.length) return;
    const source=draftSource();
    if(!source) {
      id('problem').textContent='请粘贴完整的 http 或 https 原帖链接。';
      urlField.focus(); return;
    }
    if(new Set(draft.map(e=>e.name)).size!==draft.length) {
      id('problem').textContent='这段文字里有重复的菜名。请区分名称后再收录。';return;
    }
    const entries=[...selected];
    busy=true;
    Array.from(form.elements).forEach(el=>el.disabled=true);
    id('send').textContent='正在收录…';
    try {
      stats=await write(entries,source);
      receipt=entries.map(content=>({source,name:content.name,content,pinned:false}));
      const all=await readAll();
      receipt=receipt.map(row=>all.find(r=>r.name===row.name && r.source===source) || row);
      library=all; screen='receipt'; id('problem').textContent=''; render(); showOutput();
    } catch { id('problem').textContent='本机保存失败，请检查浏览器存储后再试。文字仍在这里。'; }
    finally {
      busy=false; Array.from(form.elements).forEach(el=>el.disabled=false);
      id('send').textContent='收进手记 · '+selected.length+' 道';
    }
  }
  id('choices').addEventListener('change',event=>{
    const index=Number(event.target.dataset.choice), name=draft[index]?.name;
    if(!name) return;
    if(event.target.checked) ignored.delete(name); else ignored.add(name);
    syncDraft(true);
    id('choices').querySelector('[data-choice="'+index+'"]')?.focus();
  });
  message.addEventListener('input',()=>syncDraft());
  urlField.addEventListener('input',()=>syncDraft(true));
  id('sample').onclick=useSample;
  id('open-sample').onclick=()=>original.showModal();
  id('replace-source').onclick=()=>{sampleAttached=false;syncDraft(true);urlField.focus();};
  id('open-library').onclick=showLibrary;
  form.addEventListener('submit',submit);
  output.addEventListener('input',event=>{
    if(event.target.id==='search-collection') {query=event.target.value;id('library-results').innerHTML=libraryResults();}
  });
  output.addEventListener('click',async event=>{
    const b=event.target.closest('[data-do]');if(!b) return;
    const kind=b.dataset.do,v=b.dataset.value;
    if(kind==='source') {original.showModal();return;}
    if(kind==='compose') {compose();return;}
    if(kind==='library') {await showLibrary();return;}
    if(kind==='filter') {filter=v;render();return;}
    if(kind==='open') {
      const rows=screen==='draft'?asDraftRows():screen==='library'?libraryRows():receipt;
      previous=screen;opened=rows[Number(v)];screen='detail';render();showOutput();return;
    }
    if(kind==='back') {screen=previous;render();showOutput();return;}
    if(kind==='pin') {
      const row=opened, target=!row.pinned;
      b.disabled=true;
      try {
        await setPinned(row.source,row.name,target);
        for(const r of [row,...library,...receipt]) if(r.source===row.source && r.name===row.name) r.pinned=target;
        if(screen==='detail' && opened===row) render();
      } catch { b.disabled=false;b.textContent='保存失败，点此重试'; }
    }
  });
  useSample();
  if(location.hash==='#library') showLibrary();
})();
