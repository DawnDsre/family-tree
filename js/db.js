(function (global) {
  'use strict';

  const DB_NAME = 'family-tree-local';
  const DB_VERSION = 2;
  const STORES = ['persons', 'relations', 'sources', 'meta'];
  // 工作区存储（persons/relations/sources/meta）始终对应「当前打开的文档」；
  // docs 存储保存每个命名文档的完整快照，彼此独立、互不覆盖。
  let dbPromise = null;

  function uid() {
    if (global.crypto && typeof global.crypto.randomUUID === 'function') return global.crypto.randomUUID();
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  function now() { return new Date().toISOString(); }

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (ev) => {
        const db = ev.target.result;
        if (!db.objectStoreNames.contains('persons')) {
          const s = db.createObjectStore('persons', { keyPath: 'id' });
          s.createIndex('name', 'name', { unique: false });
          s.createIndex('updatedAt', 'updatedAt', { unique: false });
        }
        if (!db.objectStoreNames.contains('relations')) {
          const s = db.createObjectStore('relations', { keyPath: 'id' });
          s.createIndex('from', 'from', { unique: false });
          s.createIndex('to', 'to', { unique: false });
          s.createIndex('type', 'type', { unique: false });
        }
        if (!db.objectStoreNames.contains('sources')) {
          db.createObjectStore('sources', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains('docs')) {
          const ds = db.createObjectStore('docs', { keyPath: 'id' });
          ds.createIndex('updatedAt', 'updatedAt', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('无法打开本地数据库'));
    });
    return dbPromise;
  }

  function tx(storeNames, mode, fn) {
    return open().then((db) => new Promise((resolve, reject) => {
      const t = db.transaction(storeNames, mode);
      let result;
      t.oncomplete = () => resolve(result);
      t.onerror = () => reject(t.error || new Error('本地数据库写入失败'));
      t.onabort = () => reject(t.error || new Error('本地数据库事务中止'));
      try { result = fn(t, (v) => { result = v; }); } catch (e) { t.abort(); reject(e); }
    }));
  }

  function getAll(store) {
    return tx([store], 'readonly', (t, setResult) => {
      const req = t.objectStore(store).getAll();
      req.onsuccess = () => setResult(req.result || []);
    });
  }

  function get(store, key) {
    return tx([store], 'readonly', (t, setResult) => {
      const req = t.objectStore(store).get(key);
      req.onsuccess = () => setResult(req.result || null);
    });
  }

  function put(store, value) {
    return tx([store], 'readwrite', (t) => { t.objectStore(store).put(value); });
  }

  function remove(store, key) {
    return tx([store], 'readwrite', (t) => { t.objectStore(store).delete(key); });
  }

  function loadState() {
    return Promise.all([getAll('persons'), getAll('relations'), getAll('sources'), get('meta', 'settings')])
      .then(([persons, relations, sources, settings]) => ({
        persons, relations, sources,
        settings: settings && settings.value ? settings.value : { seeded: false, gateConfirmed: false }
      }));
  }

  function savePerson(person) {
    const rec = Object.assign({ id: uid(), createdAt: now(), updatedAt: now() }, person);
    rec.updatedAt = now();
    return put('persons', rec).then(() => rec);
  }

  function deletePerson(id) {
    return tx(['persons', 'relations'], 'readwrite', (t) => {
      t.objectStore('persons').delete(id);
      const store = t.objectStore('relations');
      ['from', 'to'].forEach((field) => {
        const req = store.index(field).openCursor(IDBKeyRange.only(id));
        req.onsuccess = () => {
          const c = req.result;
          if (c) { store.delete(c.value.id); c.continue(); }
        };
      });
    });
  }

  function saveRelation(rel) {
    const rec = Object.assign({ id: uid(), createdAt: now(), updatedAt: now() }, rel);
    rec.updatedAt = now();
    return put('relations', rec).then(() => rec);
  }

  function deleteRelation(id) { return remove('relations', id); }

  // ---------- 多文档存储 ----------
  function listDocs() {
    return tx(['docs'], 'readonly', (t, setResult) => {
      const out = [];
      const req = t.objectStore('docs').openCursor();
      req.onsuccess = () => {
        const c = req.result;
        if (!c) { setResult(out); return; }
        const v = c.value || {};
        const ps = Array.isArray(v.persons) ? v.persons : [];
        out.push({
          id: v.id,
          name: v.name || '未命名家谱',
          createdAt: v.createdAt || '',
          updatedAt: v.updatedAt || '',
          rootId: v.rootId || '',
          personCount: ps.length,
          relationCount: Array.isArray(v.relations) ? v.relations.length : 0,
          previewNames: ps.slice(0, 4).map((p) => (p && p.name) || '未命名'),
          isSample: !!(v.settings && v.settings.isSample)
        });
        c.continue();
      };
    });
  }
  function getDoc(id) { return get('docs', id); }
  function putDoc(doc) { return put('docs', doc); }
  function deleteDoc(id) { return remove('docs', id); }

  function setSetting(key, value) {
    return put('meta', { key, value, updatedAt: now() });
  }

  function appendRevision(action, detail) {
    return get('meta', 'revisions').then((row) => {
      const list = (row && row.value) || [];
      list.unshift({ at: now(), action, detail });
      return setSetting('revisions', list.slice(0, 300));
    });
  }

  function replaceAll(data) {
    return tx(STORES, 'readwrite', (t) => {
      STORES.forEach((s) => t.objectStore(s).clear());
      (data.persons || []).forEach((p) => t.objectStore('persons').put(p));
      (data.relations || []).forEach((r) => t.objectStore('relations').put(r));
      (data.sources || []).forEach((s) => t.objectStore('sources').put(s));
      if (data.settings) t.objectStore('meta').put({ key: 'settings', value: data.settings });
    });
  }

  function getMeta(key) {
    return get('meta', key).then((row) => row ? row.value : null);
  }

  function commitBatch(plan) {
    return tx(['persons', 'relations', 'meta'], 'readwrite', (t) => {
      const ps = t.objectStore('persons');
      const rs = t.objectStore('relations');
      const ms = t.objectStore('meta');
      (plan.relationsToDelete || []).forEach((id) => rs.delete(id));
      (plan.personsToDelete || []).forEach((id) => ps.delete(id));
      (plan.personsToPut || []).forEach((p) => ps.put(p));
      (plan.relationsToPut || []).forEach((r) => rs.put(r));
      if (plan.bindings) ms.put({ key: 'mindmapBindings', value: plan.bindings });
      if (plan.relationKeys) ms.put({ key: 'mindmapRelationKeys', value: plan.relationKeys });
      if (plan.revision) {
        const req = ms.get('revisions');
        req.onsuccess = () => {
          const list = (req.result && req.result.value) || [];
          list.unshift({ at: now(), action: plan.revisionAction || '层级录入同步', detail: plan.revision });
          ms.put({ key: 'revisions', value: list.slice(0, 300) });
        };
      }
    });
  }

  function sampleData() {
    const P = (id, name, gender, birth, death, note, rank) => ({
      id, name, gender, birthYear: birth, deathYear: death, note: note || '',
      birthRank: rank || '',
      birthPlace: '', occupation: '', bio: '', photo: '', confidence: 'certain',
      tags: ['脱敏样例'], createdAt: now(), updatedAt: now()
    });
    const persons = [
      P('demo-01', '成员A', 'M', 1948, 2019, '示例祖辈，姓名与年份均为脱敏占位'),
      P('demo-02', '成员B', 'F', 1950, null, '示例祖辈'),
      P('demo-03', '成员C', 'M', 1972, null, '示例父辈', 'M1'),
      P('demo-04', '成员D', 'M', 1975, null, '示例父辈', 'M2'),
      P('demo-05', '成员E', 'F', 1978, null, '示例父辈', 'F1'),
      P('demo-06', '成员F', 'F', 1974, null, '示例母辈'),
      P('demo-07', '成员G', 'M', 1998, null, '示例本人，用于演示称谓推算', 'M1'),
      P('demo-08', '成员H', 'F', 2001, null, '示例同辈', 'F1'),
      P('demo-09', '成员I', 'M', 1996, null, '示例堂辈'),
      P('demo-10', '成员J', 'F', 1999, null, '示例表辈'),
      P('demo-11', '成员K', 'F', 1996, null, '示例配偶')
    ];
    const R = (id, type, from, to, subtype, extra) => Object.assign({
      id, type, from, to, subtype: subtype || 'biological',
      startDate: '', endDate: '', place: '', note: '', confidence: 'certain',
      createdAt: now(), updatedAt: now()
    }, extra || {});
    const relations = [
      R('rel-01', 'UNION', 'demo-01', 'demo-02', 'married'),
      R('rel-02', 'PARENT_CHILD', 'demo-01', 'demo-03'),
      R('rel-03', 'PARENT_CHILD', 'demo-01', 'demo-04'),
      R('rel-04', 'PARENT_CHILD', 'demo-01', 'demo-05'),
      R('rel-05', 'PARENT_CHILD', 'demo-02', 'demo-03'),
      R('rel-06', 'PARENT_CHILD', 'demo-02', 'demo-04'),
      R('rel-07', 'PARENT_CHILD', 'demo-02', 'demo-05'),
      R('rel-08', 'UNION', 'demo-03', 'demo-06', 'married'),
      R('rel-09', 'PARENT_CHILD', 'demo-03', 'demo-07'),
      R('rel-10', 'PARENT_CHILD', 'demo-03', 'demo-08'),
      R('rel-11', 'PARENT_CHILD', 'demo-06', 'demo-07'),
      R('rel-12', 'PARENT_CHILD', 'demo-06', 'demo-08'),
      R('rel-13', 'PARENT_CHILD', 'demo-04', 'demo-09'),
      R('rel-14', 'PARENT_CHILD', 'demo-05', 'demo-10'),
      R('rel-15', 'UNION', 'demo-07', 'demo-11', 'married')
    ];
    return { persons, relations, sources: [] };
  }

  function seedIfEmpty(force) {
    return loadState().then((state) => {
      if (state.persons.length > 0 && !force) return state;
      return replaceAll(Object.assign(sampleData(), { settings: { seeded: true, gateConfirmed: false, isSample: true } }))
        .then(() => loadState());
    });
  }

  global.FamilyDB = {
    open, getAll, get, put, remove, loadState, savePerson, saveRelation,
    deletePerson, deleteRelation, setSetting, appendRevision, replaceAll,
    getMeta, commitBatch, sampleData, seedIfEmpty, uid, now,
    listDocs, getDoc, putDoc, deleteDoc
  };
})(window);
