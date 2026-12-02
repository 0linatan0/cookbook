'use strict';

const Notebook = (() => {
  const tastes = ['好吃', '一般', '不合口味'];
  const efforts = ['省事', '还好', '费工'];
  const emptyMethod = () => ({ text: '', sources: '' });
  const keyFor = name => name.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase();
  const sameMethod = (a, b) => a.text === b.text && a.sources === b.sources;
  const last = dish => dish.attempts[dish.attempts.length - 1];
  let connection;

  function open() {
    if (!connection) {
      connection = new Promise((resolve, reject) => {
        const request = indexedDB.open('personal-cooking-notebook', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('dishes', { keyPath: 'id' });
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          db.onversionchange = () => { db.close(); connection = null; };
          resolve(db);
        };
      }).catch(error => { connection = null; throw error; });
    }
    return connection;
  }

  async function readAll() {
    const db = await open();
    return new Promise((resolve, reject) => {
      const read = db.transaction('dishes').objectStore('dishes').getAll();
      read.onsuccess = () => resolve(read.result.sort((a, b) => last(b).date - last(a).date));
      read.onerror = () => reject(read.error);
    });
  }

  // 同一事务中读取并写回，多个页面记同一道菜时保留各次心得。
  async function change(id, update) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('dishes', 'readwrite');
      const store = tx.objectStore('dishes');
      const read = store.get(id);
      let failure;
      read.onsuccess = () => {
        try { store.put(update(read.result)); }
        catch (error) { failure = error; tx.abort(); }
      };
      tx.oncomplete = () => resolve(id);
      tx.onabort = () => reject(failure || tx.error || new Error('保存中断'));
    });
  }

  function guardMethod(dish, expected) {
    if (!sameMethod(dish.method, expected))
      throw new Error('当前做法已在另一页改过。请先复制刚写的内容，再重新打开核对。');
  }

  function addAttempt({ name, token, taste, effort, note, method, adopt, expected }) {
    const id = keyFor(name);
    return change(id, previous => {
      const dish = previous || { id, name: name.trim(), method: emptyMethod(), attempts: [] };
      if (dish.attempts.some(item => item.id === token)) return dish;
      const actual = method || dish.method;
      if (method && adopt) {
        if (previous) guardMethod(dish, expected);
        dish.method = actual;
      }
      dish.attempts.push({ id: token, date: Date.now(), taste, effort, note, method: { ...actual } });
      return dish;
    });
  }

  function setMethod(id, method, expected) {
    return change(id, dish => {
      guardMethod(dish, expected);
      return { ...dish, method };
    });
  }

  const first = { text: '藕切薄片，和肉片一起下锅炒。', sources: 'A 的家常炒法' };
  const second = { text: '藕还是切薄片。肉片先滑炒盛出，藕片炒好后再合锅，肉更嫩。', sources: 'A 的家常炒法\nB 的滑炒顺序' };
  const sample = {
    id: 'sample', name: '莲藕炒肉片', method: second, attempts: [
      { id: 'a', date: new Date(2026, 9, 24, 18).getTime(), taste: '一般', effort: '省事',
        note: '藕片很脆，但肉和藕一起炒，出锅时肉有点老。', method: first },
      { id: 'b', date: new Date(2026, 10, 6, 18).getTime(), taste: '好吃', effort: '省事',
        note: '这次照 B 的顺序，把肉先盛出来。藕还是脆的，肉嫩多了。', method: second }
    ]
  };
  return { tastes, efforts, emptyMethod, sameMethod, keyFor, last, readAll, addAttempt, setMethod, sample };
})();
