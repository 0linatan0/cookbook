'use strict';

const sesameNote = '下次多放点红枣，浓稠度刚好';
const sesameRecipe = dishes.sesame;

function localDay(date = new Date()) {
  return [date.getFullYear(), ...[date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, '0'))].join('-');
}

function noteDate(day) {
  return (day.slice(0, 4) === localDay().slice(0, 4) ? '' : day.slice(0, 4) + '年') + dayText(day);
}

function ingredientRows(items) {
  return '<dl class="ingredients">' + items.map(([name, amount]) =>
    '<div><dt>' + escapeText(name) + '</dt><dd>' + escapeText(amount) + '</dd></div>'
  ).join('') + '</dl>';
}

async function openJournal() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('cookbook-sesame-journal-prototype', 1);
    request.onupgradeneeded = () => {
      const records = request.result.createObjectStore('records', {keyPath:'id', autoIncrement:true});
      records.createIndex('day', 'day');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function readRecords(db) {
  return new Promise((resolve, reject) => {
    const read = db.transaction('records').objectStore('records').getAll();
    read.onsuccess = () => resolve(read.result);
    read.onerror = () => reject(read.error);
  });
}

class SesameJournal extends Scene {
  async reset() {
    this.key = 'sesame';
    this.today = localDay();
    this.records = [];
    this.view = 'detail';
    try {
      this.db = await openJournal();
      this.db.onversionchange = () => this.db.close();
      await this.reload();
      this.render();
      const route = location.hash.slice(1);
      if (route) history.replaceState(null, '', location.pathname + location.search);
      if (route === 'write') {
        const today = this.forDish().find(row => row.day === this.today);
        if (today) { this.edit(today); this.render(); }
        else await this.run(() => this.startEntry());
      } else if (route.startsWith('entry-')) {
        const row = this.records.find(item => item.id === Number(route.slice(6)));
        if (row) { this.edit(row); this.render(); }
      }
    } catch {
      this.phone.textContent = '手记暂时打不开，请允许浏览器储存数据后刷新。';
    }
  }

  async reload() {
    this.records = await readRecords(this.db);
    this.today = localDay();
  }

  // 在同一事务里查找并更新。反复点开当天的记录只算一次。
  write(lookup, update) {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction('records', 'readwrite');
      const store = tx.objectStore('records');
      const get = lookup(store);
      let row, failure;
      get.onsuccess = () => {
        try {
          row = update(get.result);
          const put = store.put(row);
          put.onsuccess = () => { row.id = put.result; };
        } catch (error) {
          failure = error;
          tx.abort();
        }
      };
      tx.oncomplete = () => resolve(row);
      tx.onabort = () => reject(failure || tx.error);
    });
  }

  async run(action) {
    if (this.busy) return;
    this.busy = true;
    this.phone.inert = true;
    try {
      await action();
    } catch (error) {
      this.notify(error?.message === '记录已更新' ? '这条手记在另一页改过了。请复制草稿，刷新后再补写。' : '这次没能保存，请再试一次。');
    } finally {
      this.phone.inert = false;
      this.busy = false;
    }
  }

  async startEntry(again = false) {
    await this.reload();
    const first = !this.records.length;
    const day = this.today;
    const item = await this.write(store => store.index('day').get(day), existing =>
      (!again && existing) || {key:'sesame', day, note:'', photo:'', tags:[], recipe:{name:sesameRecipe.name, items:sesameRecipe.items}}
    );
    await this.reload();
    this.edit(item);
    if (first && !item.note && !item.photo) this.draft.note = sesameNote;
    this.render();
  }

  updateEntry(update) {
    const {id, revision} = this.activeRecord;
    return this.write(store => store.get(id), row => {
      if (!row || row.revision !== revision) throw new Error('记录已更新');
      return {...row, ...update, revision:(revision || 0) + 1};
    });
  }

  changeDay(day) {
    this.run(async () => {
      this.activeRecord = await this.updateEntry({day});
      await this.reload();
      this.render();
    });
  }

  async attach(file) {
    if (!file) return;
    const draft = this.draft;
    await this.run(async () => {
      const url = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      const photo = new Image();
      photo.src = url;
      try { await photo.decode(); }
      catch { this.notify('照片打不开，请换一张'); return; }
      if (this.view === 'feedback' && this.draft === draft) {
        draft.photo = url;
        this.render();
      }
    });
  }

  summary() {
    const rows = this.forDish();
    if (!rows.length) return '还没记过';
    return (rows[0].day === localDay() ? '今天' : noteDate(rows[0].day)) + '做过 · 共 ' + rows.length + ' 次';
  }

  book() {
    return '<div class="pane inset"><header class="book-head row"><h1 class="headline">早餐</h1>' +
      btn('calendar', icon('calendar'), 'icon-btn calendar-btn', '', 'aria-label="查看做饭日历"') +
      '</header><section class="rest">' + this.bookRow('sesame') + '</section></div>';
  }

  lastNote(rows) {
    const last = rows.find(row => row.note || row.photo || row.tags.length);
    if (!last) return '';
    const written = last.note ? last : rows.find(row => row.note);
    const label = row => '<div class="entry-caption"><strong>上次手记</strong><time datetime="' + row.day + '">' + noteDate(row.day) + '</time></div>';
    const photo = last.photo ? '<figure class="note-photo">' + image(last.photo, '这次下厨留下的成品照') + '</figure>' : '';
    const tags = last.tags.length ? '<p class="entry-tags">' + last.tags.map(escapeText).join(' · ') + '</p>' : '';
    return '<section class="reading-note" aria-label="上次手记">' + label(written || last) +
      (written ? '<blockquote>' + escapeText(written.note) + '</blockquote>' : '') +
      (written && written.id !== last.id ? '<small>' + noteDate(last.day) + '的记录</small>' : '') +
      photo + tags + '</section>';
  }

  detail() {
    const rows = this.forDish();
    const today = rows.find(r => r.day === this.today);
    return '<div class="pane inset">' + this.nav('早餐') +
      '<header class="recipe-heading"><div><h1 class="dish-title">黑芝麻糊</h1><p class="meta">' + this.summary() +
      '</p></div><img src="photos/sesame.jpg" alt="黑芝麻糊菜谱配图"></header>' + this.lastNote(rows) +
      '<section class="recipe-ingredients"><div class="ingredients-heading"><h2>食材与用量</h2></div>' + ingredientRows(sesameRecipe.items) +
      '</section>' + (rows.length ? btn('history', '下厨记录（' + rows.length + '）' + icon('next'), 'action-link history-btn') : '') +
      '</div><div class="dock">' + btn(today ? 'today' : 'cook', today ? '查看今天的记录' : '我做了这道菜', 'primary') + '</div>';
  }

  renderRecords(rows) {
    return rows.map(row => '<article class="history-item"><strong>' + sesameRecipe.name + '</strong><p class="meta">' + noteDate(row.day) + '</p>' +
      (row.note ? '<p class="history-note">' + escapeText(row.note) + '</p>' : '') +
      (row.photo ? '<figure class="mini-photo">' + image(row.photo, '这次的照片') + '</figure>' : '') +
      (row.tags.length ? '<p class="meta">' + row.tags.map(escapeText).join(' · ') + '</p>' : '') +
      '<details class="used-recipe"><summary>这次用的方子</summary>' + ingredientRows(row.recipe.items) + '</details>' +
      btn('edit', row.note || row.photo || row.tags.length ? '改这条手记' : '补手记', 'action-link', row.id) + '</article>').join('');
  }

  openHistory(todayOnly) {
    const rows = this.forDish().filter(row => !todayOnly || row.day === this.today);
    openDialog(todayOnly ? '今天的记录' : '下厨记录', this.renderRecords(rows) +
      (todayOnly ? btn('again', '今天又做了一次', 'action-link') : ''), (action, value) => {
      dialog.close();
      if (action === 'again') this.run(() => this.startEntry(true));
      else { this.edit(this.records.find(row => row.id === Number(value))); this.render(); }
    });
  }

  render() {
    const previous = this.phone.dataset.view;
    this.phone.dataset.view = this.view;
    super.render();
    if (previous && previous !== this.view) {
      const heading = this.phone.querySelector('h1');
      heading.tabIndex = -1;
      heading.focus({preventScroll:true});
      this.phone.scrollIntoView({block:'nearest'});
    }
  }

  click(event) {
    const action = event.target.closest('[data-action]')?.dataset.action;
    if (action === 'cook') return this.run(() => this.startEntry());
    if (action === 'today' || action === 'history') return this.openHistory(action === 'today');
    if (action === 'save') return this.run(async () => {
      await this.updateEntry({...this.draft, note:this.draft.note.trim()});
      await this.reload();
      this.view = 'detail';
      this.render();
      this.notify('手记已保存');
    });
    if (action === 'skip') {
      this.view = 'detail';
      this.render();
      this.notify('已记下这次下厨');
      return;
    }
    super.click(event);
  }
}

async function syncBreakfast(scene) {
  const db = await openJournal();
  try {
    const rows = await readRecords(db);
    // 三屏中的其他菜仍沿用示例记录。分开编号，日历才能打开对应的手记。
    scene.journalRecords = rows.map(row => ({...row, id:1000000000 + row.id, journalId:row.id}));
    scene.records = [...scene.records.filter(row => row.key !== 'sesame'), ...scene.journalRecords];
    if (scene.view !== 'feedback') scene.render();
  } finally { db.close(); }
}

if (boardScenes.length) {
  const refresh = () => syncBreakfast(boardScenes[0]).catch(() => {});
  refresh();
  window.addEventListener('pageshow', event => { if (event.persisted) refresh(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
} else {
  new SesameJournal(document.querySelector('#journal'));
  document.querySelector('#credits').onclick = () => openDialog('摄影出处',
  '<p>黑芝麻糊菜谱配图由 2225Group8 拍摄，按版面裁切。<a href="https://commons.wikimedia.org/wiki/File:Chinese_tongsui_-_Sesame_paste.jpg" target="_blank" rel="noreferrer">原图</a> · <a href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noreferrer">CC BY-SA 3.0</a></p>');
}
