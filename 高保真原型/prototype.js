'use strict';

const photos = {
  plate: 'photos/egg-plate.jpg',
  layers: 'photos/egg-layers.jpg',
  sesame: 'photos/sesame.jpg',
};
const dishes = {
  egg: {name:'黄瓜厚蛋烧', categories:['早餐','正餐'], brief:'蛋清、全蛋、黄瓜', cover:photos.plate,
    items:[['蛋清','3 个'],['全蛋','1 个'],['黄瓜','用量未写'],['海盐、黑胡椒','用量未写'],['油','少许']],
    prep:'黄瓜削薄片，蛋液用最小火分层慢卷。'},
  sesame: {name:'黑芝麻糊', categories:['早餐'], brief:'黑芝麻、红枣', cover:photos.sesame,
    items:[['黑芝麻','用量未写'],['红枣','用量未写']], prep:'用量和配比待补。'},
  purple: {name:'紫薯米糊', categories:['早餐'], brief:'紫薯、大米、红枣、小米、银耳', items:[['紫薯、大米、小米','用量未写'],['去皮无核红枣、银耳','用量未写'],['纯净水','水位未写']], prep:'破壁机米糊模式 23 分钟。'},
  milk: {name:'烤牛奶', categories:['早餐','点心'], brief:'蛋黄、玉米淀粉、芝士、纯牛奶', items:[['蛋黄','2 个'],['白糖','适量'],['玉米淀粉','50 克'],['芝士','1 片'],['纯牛奶','500 毫升'],['刷面蛋黄液','用量未写']], prep:'前一晚煮奶糊，冷藏至少 4 小时。早上刷蛋黄液，160°C 烤 20 分钟。'},
  noodle: {name:'油泼面', categories:['面食','正餐'], brief:'刀削面、青菜、芝麻、调味料', items:[['刀削面、青菜、芝麻','用量未写'],['油泼面调味料、生抽、陈醋','用量未写'],['食用油','用量未写']], prep:'煮面后还要烧热油。'},
};
const sampleNote = '两层早上有点赶，一层就够。';
const categories = ['全部','早餐','正餐','面食','点心'];
const symbols = {
  back:'<path d="m14.5 5-7 7 7 7"/>',
  next:'<path d="m9.5 5 7 7-7 7"/>',
  search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  calendar:'<rect x="3.3" y="5" width="17.4" height="15.8" rx="2"/><path d="M7 3v4m10-4v4M4 10h16m-11 4h2m3 0h2"/>',
  bookmark:'<path d="M6.5 4.5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1V21L12 17.5 6.5 21Z"/>',
  dots:'<circle cx="4" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="20" cy="12" r="1"/>',
  external:'<path d="M14 4h6v6m0-6L10 14m0-8H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"/>',
  picture:'<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="9" r="1.4"/><path d="m4 17 5-5 4 3 3-4 5 6"/>',
  pen:'<path d="m5 16-1 4 4-1L19 8l-3-3ZM14 7l3 3"/>',
};
const icon = name => '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">'+symbols[name]+'</svg>';
const escapeText = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dayText = day => day.slice(5).replace(/^0/,'').replace(/-0?/,'月')+'日';
const image = (src,alt) => '<img src="'+escapeText(src)+'" alt="'+escapeText(alt)+'">';
const btn = (action, label, css='', value='', attrs='') => '<button type="button" class="'+css+'" data-action="'+action+'" data-value="'+escapeText(value)+'" '+attrs+'>'+label+'</button>';

const dialog = document.querySelector('#info');
function openDialog(title, html, onAction) {
  document.querySelector('#info-title').textContent = title;
  const body = document.querySelector('#info-body');
  body.innerHTML = html;
  body.onclick = event => {
    const control = event.target.closest('[data-action]');
    if (control && onAction) onAction(control.dataset.action, control.dataset.value);
  };
  if (!dialog.open) dialog.showModal();
}
document.querySelector('#dismiss').onclick = () => dialog.close();
dialog.addEventListener('click', event => {
  if (event.target !== dialog) return;
  const box = dialog.getBoundingClientRect();
  if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
});

class Scene {
  constructor(phone, index) {
    this.phone = phone;
    this.index = index;
    phone.addEventListener('click', event => this.click(event));
    phone.addEventListener('input', event => {
      if (event.target.matches('[data-query]')) {
        this.query = event.target.value;
        this.phone.querySelector('.book-results').innerHTML = this.bookResults();
      }
      if (event.target.matches('.note-input')) this.draft.note = event.target.value;
    });
    phone.addEventListener('change', event => {
      if (event.target.matches('.native-file')) this.attach(event.target.files[0]);
      if (event.target.matches('[data-date]') && event.target.value && event.target.validity.valid) {
        this.changeDay(event.target.value);
      }
    });
    this.reset();
  }

  reset() {
    clearTimeout(this.timer);
    this.today = this.index === 2 ? '2026-11-12' : '2026-11-09';
    this.records = [{id:1, key:'sesame', day:'2026-11-06', note:'不算甜，可以多放点红枣。浓稠度刚好，可以保持这个比例。', photo:'', tags:[]}];
    if (this.journalRecords) this.records = [...this.journalRecords];
    this.seq = 1;
    this.pinned = new Set(this.index === 0 ? ['egg'] : []);
    this.key = 'egg';
    this.category = '早餐';
    this.query = '';
    this.bookScroll = 0;
    this.activeRecord = null;
    this.draft = null;
    if (this.index === 0) this.view = 'book';
    else {
      const record = this.createRecord('2026-11-09');
      if (this.index === 1) {
        this.edit(record);
        this.draft = {note:sampleNote,photo:photos.layers,tags:[]};
      } else {
        Object.assign(record,{note:sampleNote,photo:photos.layers});
        this.view = 'detail';
      }
    }
    this.render();
  }

  forDish(key=this.key) {
    return this.records.filter(item=>item.key===key).sort((a,b)=> b.day.localeCompare(a.day) || b.id-a.id);
  }
  changeDay(day) {
    this.activeRecord.day = day;
    this.render();
  }
  createRecord(day) {
    const item = {id:++this.seq, key:this.key, day, note:'', photo:'', tags:[]};
    this.records.push(item);
    this.pinned.delete(this.key);
    return item;
  }
  edit(item) {
    if (item.journalId) {
      location.href = '做后手记.html#entry-' + item.journalId;
      return;
    }
    this.activeRecord = item;
    this.key = item.key;
    this.draft = {note:item.note, photo:item.photo, tags:[...item.tags]};
    this.view = 'feedback';
  }
  summary(key) {
    const records = this.forDish(key);
    return records.length ? dayText(records[0].day)+'做过 · 共 '+records.length+' 次' : '想试';
  }
  bookRow(key) {
    const dish = dishes[key];
    const note = this.forDish(key).find(item=>item.note);
    const row = '<span class="row-copy"><strong>'+dish.name+'</strong><small>'+dish.brief+'</small><small>'+this.summary(key)+'</small>'+
      (note ? '<small class="ellipsis">'+escapeText(note.note)+'</small>' : '')+'</span>';
    return btn('dish',(dish.cover ? '<span class="thumb">'+image(dish.cover,dish.name+'参考图')+'</span>' : '')+row+'<span class="chev">'+icon('next')+'</span>','book-row',key);
  }
  bookResults() {
    const query = this.query.trim();
    const keys = Object.keys(dishes).filter(key=>(this.category==='全部' || dishes[key].categories.includes(this.category)) && dishes[key].name.includes(query));
    const pinned = query ? [] : keys.filter(k=>this.pinned.has(k));
    const normal = keys.filter(k=>!pinned.includes(k));
    const feature = pinned.map(k=>{
      const dish=dishes[k];
      return '<div class="section-line"><h3 class="section-title label-icon">'+icon('bookmark')+'最近想试</h3>'+
        btn('memo-menu',icon('dots'),'icon-btn',k,'aria-label="'+dish.name+'备忘操作" aria-expanded="false"')+'</div>'+
        btn('dish',(dish.cover?'<div class="cover-photo">'+image(dish.cover,dish.name+'参考图')+'</div>':'')+
          '<span class="hero-name">'+dish.name+icon('next')+'</span><p>'+dish.brief+'</p>','feature',k);
    }).join('');
    const heading = query ? '搜索结果' : pinned.length ? '其他'+(this.category==='全部'?'菜谱':this.category) : (this.category==='全部'?'全部菜谱':this.category);
    return feature+(normal.length?'<section class="rest"><h3 class="section-title">'+heading+'</h3>'+normal.map(k=>this.bookRow(k)).join('')+'</section>':'')+
      (!keys.length?'<p class="empty">没有找到这道菜。'+btn('clear-search','查看全部菜谱','action-link')+'</p>':'');
  }
  book() {
    return '<div class="pane inset"><header class="book-head row"><h1 class="headline">下厨手记</h1>'+
      '<div class="book-tools"><a href="收录.html#library">已收菜谱</a>'+btn('calendar',icon('calendar'),'icon-btn calendar-btn','','aria-label="查看做饭日历"')+'</div></header>'+
      '<label class="search-field">'+icon('search')+'<input type="search" data-query placeholder="搜菜名" aria-label="搜菜名" value="'+escapeText(this.query)+'"></label>'+
      '<nav class="category-bar" aria-label="菜谱分类">'+categories.map(c=>btn('category',c,'',c,'aria-pressed="'+(c===this.category)+'"')).join('')+'</nav>'+
      '<div class="book-results">'+this.bookResults()+'</div></div>';
  }
  nav(label, end='') {
    return '<div class="device-nav">'+btn('back',icon('back')+label,'back')+end+'</div>';
  }
  detail() {
    const dish=dishes[this.key], records=this.forDish();
    const last=records.find(r=>r.note||r.photo||r.tags.length);
    const today=records.find(r=>r.day===(this.journalRecords && this.key==='sesame' ? localDay() : this.today));
    const pinned=this.pinned.has(this.key);
    const mark=btn('pin',icon('bookmark'),'icon-btn pin','','aria-pressed="'+pinned+'" aria-label="'+(pinned?'取消备忘':'加入最近想试')+'"');
    const note=last ? '<div class="last-note"><div class="note-label">'+dayText(last.day)+'的手记</div>'+
      (last.note?'<p>'+escapeText(last.note)+'</p>':'')+(last.tags.length?'<small>'+last.tags.map(escapeText).join(' · ')+'</small>':'')+'</div>':'';
    return '<div class="pane"><div class="inset">'+this.nav('下厨手记',mark)+'<header class="dish-head"><h1 class="dish-title">'+dish.name+'</h1><p class="meta">'+dish.categories[0]+'　/　'+this.summary(this.key)+'</p></header></div>'+
      (last?.photo?'<figure class="detail-photo">'+image(last.photo,dayText(last.day)+'的成品照片')+'</figure>':'')+
      '<div class="inset">'+note+'<div class="ingredients-heading"><h3>食材与用量</h3>'+btn('source','看原帖 '+icon('external'))+'</div>'+
      '<dl class="ingredients">'+dish.items.map(([name,amount])=>'<div><dt>'+name+'</dt><dd class="'+(amount.includes('未写')?'':'quantified')+'">'+amount+'</dd></div>').join('')+
      '</dl><p class="prep">'+dish.prep+'</p>'+
      (records.length?btn('history','下厨记录（'+records.length+'）'+icon('next'),'action-link history-btn'):'')+'</div></div>'+
      '<div class="dock">'+btn(today?'today':'cook',today?'查看今天的记录':'我做了这道菜','primary')+'</div>';
  }
  feedback() {
    const item=this.activeRecord, draft=this.draft;
    const date='<label class="date-pick">'+icon('calendar')+dayText(item.day)+'<input type="date" data-date aria-label="本次下厨日期" max="'+this.today+'" value="'+item.day+'"></label>';
    return '<div class="feedback"><div class="pane inset">'+this.nav('菜谱', date)+
      '<div class="feedback-head row"><span class="dish-strip">'+dishes[this.key].name+'</span><span class="done-label">已记入日历</span></div>'+
      '<h1 class="question">这次做得<br>怎么样？</h1>'+
      '<textarea class="note-input" aria-label="这次做菜的手记" placeholder="给下次的自己留一句">'+escapeText(draft.note)+'</textarea>'+
      '<div class="photo-caption"><span class="label-icon">'+icon('picture')+'这次的照片</span></div>'+
      '<div class="attachment-row">'+
      btn('photo', draft.photo?image(draft.photo,'本次手记的成品照片'):icon('picture')+'放张照片',
        'attachment'+(draft.photo?'':' empty-photo'),'','aria-label="'+(draft.photo?'更换这次的照片':'添加这次的照片')+'"')+
      (draft.photo?'<div class="photo-tools">'+btn('photo','换张照片','action-link')+btn('remove-photo','移除','action-link')+'</div>':'')+'</div>'+
      '<input class="native-file" type="file" accept="image/*" aria-label="选择照片">'+
      '<div class="tags" aria-label="个人标记">'+['好吃','省事','费工'].map(tag=>btn('tag',tag,'',tag,'aria-pressed="'+draft.tags.includes(tag)+'"')).join('')+'</div></div>'+
      '<div class="dock">'+btn('save','保存手记','primary')+btn('skip','以后再补','secondary')+'</div></div>';
  }
  render() {
    this.phone.innerHTML=this.view==='book'?this.book():this.view==='detail'?this.detail():this.feedback();
    if(this.view==='book') this.phone.querySelector('.pane').scrollTop=this.bookScroll;
  }
  notify(message) {
    this.phone.querySelector('.snack')?.remove();
    const snack=document.createElement('div');
    snack.className='snack'; snack.setAttribute('role','status'); snack.textContent=message;
    this.phone.append(snack);
    clearTimeout(this.timer); this.timer=setTimeout(()=>snack.remove(),2300);
  }
  click(event) {
    const control=event.target.closest('[data-action]');
    const menu=this.phone.querySelector('.floating-menu');
    if(menu) {
      this.phone.querySelector('[aria-expanded=true]')?.setAttribute('aria-expanded','false');
      menu.remove();
    }
    if(!control) return;
    const action=control.dataset.action, value=control.dataset.value;
    if (this.journalRecords && this.key === 'sesame' && ['cook','today'].includes(action)) {
      location.href = '做后手记.html#write';
      return;
    }
    if (action === 'try' && this.journalRecords && value === 'sesame') {
      this.pinned.delete(value);
      location.href = '做后手记.html#write';
      return;
    }
    switch(action) {
      case 'category': this.category=value; this.bookScroll=0; break;
      case 'clear-search': this.category='全部'; this.query=''; this.bookScroll=0; break;
      case 'dish':
        this.bookScroll=this.phone.querySelector('.pane').scrollTop;
        this.key=value; this.view='detail'; break;
      case 'back':
        this.view=this.view==='feedback'?'detail':'book'; break;
      case 'memo-menu': {
        if(menu) return;
        control.setAttribute('aria-expanded','true');
        const popup=document.createElement('div');
        popup.className='floating-menu';
        popup.style.top=(control.getBoundingClientRect().bottom-this.phone.getBoundingClientRect().top)+'px';
        popup.innerHTML=btn('try','试过了','',value)+btn('cancel','取消备忘','',value);
        this.phone.append(popup);
        popup.querySelector('button').focus();
        return;
      }
      case 'cancel': this.pinned.delete(value); this.render(); this.notify('已取消备忘，菜谱还在'); return;
      case 'pin':
        if(this.pinned.has(this.key)) this.pinned.delete(this.key); else this.pinned.add(this.key);
        this.render(); this.notify(this.pinned.has(this.key)?'已加入最近想试':'已取消备忘'); return;
      case 'try': this.key=value; this.edit(this.createRecord(this.today)); break;
      case 'cook': this.edit(this.createRecord(this.today)); break;
      case 'today': this.showHistory(this.today); return;
      case 'history': this.showHistory(); return;
      case 'calendar': this.showCalendar(this.today); return;
      case 'source':
        openDialog('原帖来源','<p>这道菜来自讨论中的菜谱样例，尚未附上原帖链接。</p><p class="muted">收录真实方子时，这里会打开随方子保存的原帖。</p>'); return;
      case 'photo': this.phone.querySelector('.native-file').click(); return;
      case 'remove-photo': this.draft.photo=''; break;
      case 'tag':
        this.draft.tags=this.draft.tags.includes(value)?this.draft.tags.filter(t=>t!==value):[...this.draft.tags,value];
        control.setAttribute('aria-pressed',String(this.draft.tags.includes(value))); return;
      case 'save':
        Object.assign(this.activeRecord,{...this.draft,note:this.draft.note.trim(),tags:[...this.draft.tags]});
        this.view='detail'; this.render(); this.notify('手记已保存'); return;
      case 'skip': this.view='detail'; this.render(); this.notify('已记下这次下厨'); return;
      default: return;
    }
    this.render();
  }
  async attach(file) {
    if(!file) return;
    const draft=this.draft, url=URL.createObjectURL(file);
    try {
      const test=new Image(); test.src=url; await test.decode();
      if(this.view!=='feedback'||this.draft!==draft) { URL.revokeObjectURL(url); return; }
      draft.photo=url; this.render();
    } catch { URL.revokeObjectURL(url); this.notify('照片无法打开，请换一张图片'); }
  }
  renderRecords(records) {
    return records.map(r=>'<div class="history-item"><strong>'+dishes[r.key].name+'</strong><p class="meta">'+dayText(r.day)+'</p>'+
      (r.photo?'<div class="mini-photo">'+image(r.photo,'这次的照片')+'</div>':'')+
      (r.note?'<p>'+escapeText(r.note)+'</p>':'')+btn('edit','补手记','action-link',r.id)+'</div>').join('');
  }
  showHistory(day) {
    const records=this.forDish().filter(r=>!day||r.day===day);
    openDialog(day?'今天的记录':'下厨记录',this.renderRecords(records)+(day?btn('again','今天又做了一次','action-link'):''),(action,value)=>{
      dialog.close();
      this.edit(action==='again'?this.createRecord(this.today):this.records.find(r=>r.id===Number(value)));
      this.render();
    });
  }
  showCalendar(day) {
    const month=day.slice(0,7);
    const offset=(new Date(month+'-01T12:00:00').getDay()+6)%7;
    const year=Number(month.slice(0,4)), monthNumber=Number(month.slice(5));
    const days=new Date(year,monthNumber,0).getDate();
    const cells=Array.from({length:days},(_,i)=>{
      const date=month+'-'+String(i+1).padStart(2,'0');
      return btn('day',i+1,this.records.some(r=>r.day===date)?'recorded':'',date,'aria-pressed="'+(day===date)+'" aria-label="'+dayText(date)+'"');
    }).join('');
    const rows=this.records.filter(r=>r.day===day);
    openDialog('做饭日历','<label>查看日期 <input type="date" aria-label="查看日历日期" value="'+day+'" max="'+this.today+'"></label>'+
      '<div class="day-grid">'+[...'一二三四五六日'].map(d=>'<span>'+d+'</span>').join('')+'<span></span>'.repeat(offset)+cells+'</div>'+
      '<strong>'+dayText(day)+'</strong>'+(this.renderRecords(rows)||'<p class="muted">这天还没有下厨记录。</p>'),(action,value)=>{
      if(action==='day') this.showCalendar(value);
      if(action==='edit') {
        dialog.close(); this.edit(this.records.find(r=>r.id===Number(value))); this.render();
      }
    });
    const picker=dialog.querySelector('input');
    picker.onchange=()=>{ if(picker.value && picker.validity.valid) this.showCalendar(picker.value); };
  }
}

function startThreeScenes() {
  const scenes=[...document.querySelectorAll('.phone')].map((el,i)=>new Scene(el,i));
  document.querySelector('.scene-tabs').addEventListener('click',event=>{
    const target=event.target.closest('[data-scene]');
    if(!target) return;
    document.querySelectorAll('[data-scene]').forEach(b=>b.setAttribute('aria-pressed',String(b===target)));
    document.querySelectorAll('.scene').forEach((s,i)=>s.classList.toggle('active',i===Number(target.dataset.scene)));
  });
  document.querySelector('[data-board="reset"]').onclick=()=>{ scenes.forEach(scene=>scene.reset()); };
  document.querySelector('[data-board="credits"]').onclick=()=>openDialog('示例说明',
    '<p>三个场景可以独立试用。照片、日期与次数仅供预览，改动保留至当前页面关闭或还原。</p>'+
    '<p>蛋卷示意照片拍摄的是西葫芦蛋卷，与示例黄瓜厚蛋烧食材略有不同。摄影 굿바이 조미료。'+
    '<a href="https://commons.wikimedia.org/wiki/File:Aehobak-gyeran-mari.jpg" target="_blank" rel="noreferrer">整盘</a> · '+
    '<a href="https://commons.wikimedia.org/wiki/File:Aehobak-gyeran-mari_2.jpg" target="_blank" rel="noreferrer">切面</a> · '+
    '<a href="https://creativecommons.org/licenses/by/2.0/kr/" target="_blank" rel="noreferrer">CC BY 2.0 KR</a></p>'+
    '<p>黑芝麻糊摄影 2225Group8。<a href="https://commons.wikimedia.org/wiki/File:Chinese_tongsui_-_Sesame_paste.jpg" target="_blank" rel="noreferrer">照片来源</a> · '+
    '<a href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noreferrer">CC BY-SA 3.0</a>。图像按界面比例裁切显示。</p>');
  return scenes;
}
const boardScenes = document.querySelector('.scene-tabs') ? startThreeScenes() : [];
