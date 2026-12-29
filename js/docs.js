(function (global) {
  'use strict';

  // ============================================================
  // 多文档管理
  // - IndexedDB docs 存储保存每个命名文档的完整快照（成员、关系、来源、设置、中心成员）
  // - persons/relations/sources/meta 工作区始终对应当前打开的文档，原有编辑逻辑无需改动
  // - 每次刷新（新增/编辑/删除/导入等）都会自动把当前状态写回当前文档；各文档互不覆盖
  // ============================================================
  const DB = global.FamilyDB;
  const ACTIVE_KEY = 'ft.docs.active';

  let ctx = {
    getState: () => ({ persons: [], relations: [], sources: [], settings: {} }),
    getRootId: () => null,
    refresh: () => Promise.resolve(),
    toast: () => {},
    openModal: () => {},
    closeModal: () => {},
    setView: () => {},
    onSwitch: () => Promise.resolve(),
    onRenamed: () => {},
    rerender: () => {}
  };

  let ready = false;
  let docs = [];      // 摘要列表（不含大字段）
  let activeId = '';
  let chain = Promise.resolve();
  let dialog = { mode: 'new', id: '' };
  let eventsBound = false;

  function now() { return new Date().toISOString(); }
  function readActive() {
    try { return global.localStorage.getItem(ACTIVE_KEY) || ''; } catch (e) { return ''; }
  }
  function writeActive(id) {
    try { if (id) global.localStorage.setItem(ACTIVE_KEY, id); else global.localStorage.removeItem(ACTIVE_KEY); } catch (e) { /* ignore */ }
  }
  function enqueue(task) {
    chain = chain.then(task).catch((err) => {
      // 保持队列继续运行，但不吞掉诊断信息
      if (global.console && console.error) console.error('[FamilyDocs]', err);
    });
    return chain;
  }
  function sanitizeName(name) {
    return String(name == null ? '' : name).replace(/[\r\n\t]+/g, ' ').trim().slice(0, 40);
  }
  function sortUpdated(a, b) {
    return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
  }
  function nameExists(name, exceptId) {
    return docs.some((d) => d.name === name && d.id !== exceptId);
  }
  function fmtTime(value) {
    if (!value) return '—';
    const d = new Date(value);
    if (isNaN(d.getTime())) return String(value);
    const p = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function summaryOf(rec) {
    const ps = Array.isArray(rec.persons) ? rec.persons : [];
    return {
      id: rec.id,
      name: rec.name || '未命名家谱',
      createdAt: rec.createdAt || '',
      updatedAt: rec.updatedAt || '',
      rootId: rec.rootId || '',
      personCount: ps.length,
      relationCount: Array.isArray(rec.relations) ? rec.relations.length : 0,
      previewNames: ps.slice(0, 4).map((p) => (p && p.name) || '未命名'),
      isSample: !!(rec.settings && rec.settings.isSample)
    };
  }
  function updateSummary(rec) {
    const s = summaryOf(rec);
    const idx = docs.findIndex((d) => d.id === s.id);
    if (idx >= 0) docs[idx] = s; else docs.push(s);
  }
  function capture(state, rootId) {
    const st = state || {};
    return {
      rootId: rootId || '',
      persons: (st.persons || []).slice(),
      relations: (st.relations || []).slice(),
      sources: (st.sources || []).slice(),
      settings: Object.assign({}, st.settings || {})
    };
  }
  async function reloadList() {
    docs = await DB.listDocs();
    return docs;
  }
  function activeDoc() {
    return docs.find((d) => d.id === activeId) || null;
  }
  function activeName() {
    const d = activeDoc();
    return d ? d.name : '';
  }

  // 把文档快照装入工作区（工作区存储即当前文档）
  async function loadIntoWorking(rec) {
    await DB.replaceAll({
      persons: rec.persons || [],
      relations: rec.relations || [],
      sources: rec.sources || [],
      settings: Object.assign({ seeded: true, gateConfirmed: false }, rec.settings || {}, {
        treeTitle: rec.name || (rec.settings && rec.settings.treeTitle) || '我的家谱'
      })
    });
  }
  function makeDoc(id, name, state, rootId) {
    const st = state || {};
    return {
      id: id,
      name: name,
      createdAt: now(),
      updatedAt: now(),
      rootId: rootId || '',
      persons: (st.persons || []).slice(),
      relations: (st.relations || []).slice(),
      sources: (st.sources || []).slice(),
      settings: Object.assign({ seeded: true, gateConfirmed: false }, st.settings || {}, { treeTitle: name })
    };
  }

  // ------------------------------------------------------------
  // 启动
  // ------------------------------------------------------------
  async function bootLocal() {
    await reloadList();
    const stored = readActive();
    if (!docs.length) {
      // 首次使用 / 旧版单文档升级：把现有工作区数据（或示例数据）存为第一个命名文档
      await DB.seedIfEmpty(false);
      const st = await DB.loadState();
      const name = sanitizeName((st.settings && st.settings.treeTitle) || '') || '我的家谱';
      const rec = makeDoc(DB.uid(), name, st, '');
      await DB.putDoc(rec);
      await reloadList();
      activeId = rec.id;
      writeActive(activeId);
    } else {
      const hit = docs.find((d) => d.id === stored);
      const target = hit || docs.slice().sort(sortUpdated)[0];
      activeId = target.id;
      writeActive(activeId);
      const rec = await DB.getDoc(activeId);
      if (rec) await loadIntoWorking(rec);
    }
    ready = true;
    syncIndicator();
    return activeDoc();
  }

  // 在线固定链接登录解锁后：把远端解密出的家谱登记为「线上发布文档」并设为当前文档
  async function adoptOnline(payload) {
    const st = (payload && payload.state) || {};
    const title = sanitizeName((payload && payload.title) || '') || '线上家谱';
    const id = 'online-published';
    await reloadList();
    const existing = await DB.getDoc(id);
    // 重命名持久化：publishedTitle 记录上次与远端同步的标题。
    // 若本地文档名已被用户重命名（name 与 publishedTitle 不同），刷新后重新登录解锁时保留本地名称，
    // 不被远端旧标题覆盖；本地未重命名时才跟随远端标题（远端发布新标题后可同步过来）。
    const prevName = existing ? sanitizeName(existing.name || '') : '';
    const prevRemote = existing ? sanitizeName(existing.publishedTitle || '') : '';
    const keepLocalName = !!(prevName && prevRemote && prevName !== prevRemote);
    const finalName = keepLocalName ? prevName : title;
    const rec = Object.assign({}, existing || { id: id, createdAt: now() }, {
      id: id,
      name: finalName,
      publishedTitle: title,
      updatedAt: now(),
      rootId: (payload && payload.rootId) || '',
      persons: st.persons || [],
      relations: st.relations || [],
      sources: st.sources || [],
      settings: Object.assign({ seeded: true, gateConfirmed: false }, st.settings || {}, { treeTitle: finalName })
    });
    await DB.putDoc(rec);
    // 工作区 meta.settings 同步为最终名称：刷新后的标题、导出与发布标题均以本地已保存名称为准
    try {
      const ws = await DB.getMeta('settings');
      if (ws && typeof ws === 'object') await DB.setSetting('settings', Object.assign({}, ws, { treeTitle: finalName }));
    } catch (e) { /* ignore */ }
    await reloadList();
    activeId = id;
    writeActive(id);
    ready = true;
    syncIndicator();
    return rec;
  }

  // ------------------------------------------------------------
  // 自动保存：把当前状态写回当前文档
  // ------------------------------------------------------------
  function syncActive(state, opts) {
    if (!ready || !activeId || !state) return Promise.resolve();
    const id = activeId;
    const snap = capture(state, opts && opts.rootId);
    return enqueue(async () => {
      const cur = await DB.getDoc(id);
      if (!cur) return;
      const name = cur.name || sanitizeName(snap.settings.treeTitle) || '我的家谱';
      const rec = Object.assign({}, cur, {
        id: id,
        name: name,
        updatedAt: now(),
        rootId: snap.rootId,
        persons: snap.persons,
        relations: snap.relations,
        sources: snap.sources,
        settings: Object.assign({}, snap.settings, { treeTitle: name })
      });
      await DB.putDoc(rec);
      updateSummary(rec);
    });
  }

  function flush() {
    if (ready && activeId) syncActive(ctx.getState(), { rootId: ctx.getRootId() });
    return chain;
  }

  // ------------------------------------------------------------
  // 文档操作
  // ------------------------------------------------------------
  async function openDoc(id) {
    if (!id || !ready) return;
    if (id === activeId) { ctx.setView('tree'); return; }
    await flush();
    const rec = await DB.getDoc(id);
    if (!rec) {
      await reloadList();
      ctx.toast('未找到该家谱文档，列表已刷新');
      ctx.rerender();
      return;
    }
    activeId = id;
    writeActive(id);
    await loadIntoWorking(rec);
    await reloadList();
    if (ctx.onSwitch) await ctx.onSwitch(rec);
    ctx.toast('已打开文档「' + rec.name + '」');
  }

  async function createDoc(name) {
    const clean = sanitizeName(name);
    if (!clean) { ctx.toast('请输入文档名称'); return null; }
    if (nameExists(clean)) { ctx.toast('已存在同名文档，请换一个名称'); return null; }
    await flush();
    const rec = makeDoc(DB.uid(), clean, { persons: [], relations: [], sources: [], settings: { seeded: true, isSample: false, gateConfirmed: false } }, '');
    await DB.putDoc(rec);
    await reloadList();
    activeId = rec.id;
    writeActive(rec.id);
    await loadIntoWorking(rec);
    if (ctx.onSwitch) await ctx.onSwitch(rec);
    ctx.toast('已新建并打开文档「' + clean + '」');
    return rec;
  }

  async function duplicateDoc(id) {
    const src = await DB.getDoc(id);
    if (!src) return null;
    let name = sanitizeName((src.name || '家谱') + ' 副本');
    let seq = 2;
    while (nameExists(name)) {
      name = sanitizeName((src.name || '家谱') + ' 副本 ' + seq);
      seq++;
      if (seq > 99) break;
    }
    await flush();
    const copy = {
      id: DB.uid(),
      name: name,
      createdAt: now(),
      updatedAt: now(),
      rootId: src.rootId || '',
      persons: JSON.parse(JSON.stringify(src.persons || [])),
      relations: JSON.parse(JSON.stringify(src.relations || [])),
      sources: JSON.parse(JSON.stringify(src.sources || [])),
      settings: Object.assign({}, src.settings || {}, { treeTitle: name })
    };
    await DB.putDoc(copy);
    await reloadList();
    ctx.rerender();
    ctx.toast('已另存为副本「' + name + '」');
    return copy;
  }

  async function renameDoc(id, name) {
    const clean = sanitizeName(name);
    if (!clean) { ctx.toast('请输入文档名称'); return false; }
    if (nameExists(clean, id)) { ctx.toast('已存在同名文档，请换一个名称'); return false; }
    if (id === activeId) await flush();
    const rec = await DB.getDoc(id);
    if (!rec) return false;
    rec.name = clean;
    rec.updatedAt = now();
    rec.settings = Object.assign({}, rec.settings || {}, { treeTitle: clean });
    await DB.putDoc(rec);
    await reloadList();
    if (id === activeId) {
      if (ctx.onRenamed) ctx.onRenamed(rec);
    } else {
      ctx.rerender();
    }
    return true;
  }

  async function renameActive(name) {
    const clean = sanitizeName(name);
    if (!clean || !activeId) return false;
    if (nameExists(clean, activeId)) return false;
    await flush();
    const rec = await DB.getDoc(activeId);
    if (!rec) return false;
    rec.name = clean;
    rec.updatedAt = now();
    rec.settings = Object.assign({}, rec.settings || {}, { treeTitle: clean });
    await DB.putDoc(rec);
    await reloadList();
    if (ctx.onRenamed) ctx.onRenamed(rec);
    return true;
  }

  async function removeDoc(id) {
    if (docs.length <= 1) {
      ctx.toast('至少保留一个家谱文档；如需清空内容，请使用「数据备份 → 清空本地数据」');
      return;
    }
    const wasActive = id === activeId;
    if (wasActive) await flush();
    const rec = await DB.getDoc(id);
    if (!rec) return;
    await DB.deleteDoc(id);
    await reloadList();
    if (wasActive) {
      const next = docs.slice().sort(sortUpdated)[0];
      activeId = next.id;
      writeActive(activeId);
      const nextRec = await DB.getDoc(activeId);
      if (nextRec) await loadIntoWorking(nextRec);
      if (ctx.onSwitch && nextRec) await ctx.onSwitch(nextRec);
      ctx.toast('已删除文档「' + rec.name + '」，并打开「' + next.name + '」');
    } else {
      ctx.rerender();
      ctx.toast('已删除文档「' + rec.name + '」');
    }
  }

  function askDeleteDoc(id) {
    const rec = docs.find((d) => d.id === id);
    if (!rec) return;
    global.FamilyEditors.openConfirm({
      eyebrow: '删除家谱文档',
      title: '删除文档「' + rec.name + '」？',
      message: '该文档的全部成员、关系、照片与设置都会被删除，且无法恢复；其他文档不受影响。',
      bodyHtml: '<div class="import-summary"><div><b>' + rec.personCount + '</b><span>位成员</span></div><div><b>' + rec.relationCount + '</b><span>条关系</span></div></div>',
      confirmLabel: '确认删除',
      danger: true,
      onConfirm: () => { removeDoc(id); }
    });
  }

  // ------------------------------------------------------------
  // 命名弹窗（新建 / 重命名）
  // ------------------------------------------------------------
  function openNameDialog(mode, id) {
    const repo = id ? docs.find((d) => d.id === id) : null;
    const current = repo ? repo.name : '';
    dialog = { mode: mode, id: id || '' };
    const isNew = mode === 'new';
    ctx.openModal(
      '<div class="modal-head"><div class="modal-head-text">' +
        '<span class="modal-eyebrow">' + (isNew ? '新建家谱文档' : '重命名家谱文档') + '</span>' +
        '<h2>' + (isNew ? '为新的家谱文档命名' : '修改文档名称') + '</h2>' +
        '<p class="modal-sub">' + (isNew
          ? '新文档是一份独立家谱，不会影响当前文档；创建后将自动打开，可随时在「家谱文档」列表间切换。'
          : '新名称会同步作为该文档的世系图标题与发布标题。') + '</p>' +
      '</div><button type="button" class="icon-btn" data-dact="close-modal" aria-label="关闭">×</button></div>' +
      '<div class="modal-body">' +
        '<div class="field"><label for="doc-name-input">文档名称</label>' +
          '<input type="text" id="doc-name-input" maxlength="40" autocomplete="off" placeholder="如：张氏家谱 · 长房支谱" value="' + global.FamilyRender.esc(current) + '">' +
        '</div>' +
        '<p class="field-hint">最多 40 个字符；之后可在文档列表中重命名或另存副本。</p>' +
      '</div>' +
      '<div class="modal-foot"><span class="foot-spacer"></span>' +
        '<button type="button" class="btn btn-ghost" data-dact="close-modal">取消</button>' +
        '<button type="button" class="btn btn-primary" data-dact="save-doc-name">' + (isNew ? '创建并打开文档' : '保存名称') + '</button>' +
      '</div>'
    , 'modal-sm');
    setTimeout(() => {
      const inp = global.document.getElementById('doc-name-input');
      if (inp) { try { inp.focus(); inp.select(); } catch (e) {} }
    }, 40);
  }

  function submitNameDialog(btn) {
    const inp = global.document.getElementById('doc-name-input');
    const name = sanitizeName(inp ? inp.value : '');
    if (!name) {
      ctx.toast('请输入文档名称');
      if (inp) inp.focus();
      return;
    }
    const mode = dialog.mode;
    const id = dialog.id;
    if (btn) btn.disabled = true;
    const task = mode === 'new' ? createDoc(name) : renameDoc(id, name);
    Promise.resolve(task).then((res) => {
      if (!res) { if (btn) btn.disabled = false; return; }
      ctx.closeModal();
      if (mode === 'new') {
        if (ctx.setView) ctx.setView('tree');
        ctx.rerender();
      } else {
        ctx.rerender();
        ctx.toast('已重命名为「' + name + '」');
      }
    }).catch((err) => {
      if (btn) btn.disabled = false;
      ctx.toast('操作失败：' + (err && err.message ? err.message : '未知错误'));
    });
  }

  // ------------------------------------------------------------
  // 界面：文档列表视图 + 侧栏当前文档指示
  // ------------------------------------------------------------
  function viewHtml() {
    const esc = global.FamilyRender.esc;
    const current = activeDoc();
    const sorted = docs.slice().sort((a, b) => {
      if (a.id === activeId) return -1;
      if (b.id === activeId) return 1;
      return sortUpdated(a, b);
    });
    const cards = sorted.map((d) => {
      const isActive = d.id === activeId;
      const names = (d.previewNames || []).filter(Boolean);
      const preview = d.personCount
        ? '<div class="doc-preview">' + names.map((n) => '<span class="doc-name-chip">' + esc(n) + '</span>').join('') +
          (d.personCount > names.length ? '<span class="doc-more">+' + (d.personCount - names.length) + '</span>' : '') + '</div>'
        : '<div class="doc-preview doc-preview-empty">空白家谱文档 · 打开后从添加第一位成员开始</div>';
      return '<article class="doc-card' + (isActive ? ' is-active' : '') + '" data-doc-id="' + esc(d.id) + '">' +
        '<div class="doc-card-top">' +
          '<span class="doc-emblem" aria-hidden="true">' + esc(String(d.name || '谱').trim().slice(0, 1) || '谱') + '</span>' +
          '<div class="doc-card-title">' +
            '<h3>' + esc(d.name) + '</h3>' +
            '<p>' + (isActive ? '当前正在编辑' : '更新于 ' + esc(fmtTime(d.updatedAt))) + (d.isSample ? ' · 含脱敏样例' : '') + '</p>' +
          '</div>' +
          (isActive ? '<span class="doc-state">当前文档</span>' : '<span class="doc-state doc-state-idle">可打开</span>') +
        '</div>' +
        '<div class="doc-stats">' +
          '<span><b>' + d.personCount + '</b> 位成员</span>' +
          '<span><b>' + d.relationCount + '</b> 条关系</span>' +
          '<span><b>' + esc(fmtTime(d.updatedAt)) + '</b></span>' +
        '</div>' +
        preview +
        '<div class="doc-actions">' +
          '<button type="button" class="btn btn-sm' + (isActive ? '' : ' btn-primary') + '" data-dact="open-doc" data-id="' + esc(d.id) + '">' +
            (isActive ? '进入编辑' : '打开并编辑') + '</button>' +
          '<button type="button" class="btn btn-sm" data-dact="rename-doc" data-id="' + esc(d.id) + '">重命名</button>' +
          '<button type="button" class="btn btn-sm" data-dact="duplicate-doc" data-id="' + esc(d.id) + '">另存副本</button>' +
          '<button type="button" class="btn btn-sm btn-danger-soft" data-dact="delete-doc" data-id="' + esc(d.id) + '">删除</button>' +
        '</div>' +
      '</article>';
    }).join('');

    return '<div class="page">' +
      '<div class="docs-head">' +
        '<div class="docs-head-text">' +
          '<span class="panel-eyebrow">多文档 · 相互独立</span>' +
          '<h2 class="panel-title">家谱文档</h2>' +
          '<p class="panel-sub">每个文档都是独立家谱：成员、关系、照片与设置互不影响。切换到某个文档后可继续编辑，修改会自动保存回对应文档；也可新建独立命名文档。</p>' +
        '</div>' +
        '<div class="docs-head-actions">' +
          '<span class="docs-count">共 <b>' + docs.length + '</b> 个文档' + (current ? ' · 当前「' + esc(current.name) + '」' : '') + '</span>' +
          '<button type="button" class="btn btn-primary" data-dact="new-doc">' +
            '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>' +
            '<span>新建家谱文档</span></button>' +
        '</div>' +
      '</div>' +
      '<div class="doc-grid">' + (cards || '<div class="empty-list"><h3>还没有家谱文档</h3></div>') + '</div>' +
      '<div class="notice notice-info doc-tip">' +
        '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>' +
        '<span>顶栏「保存」与「保存并发布」均针对<strong>当前打开的文档</strong>；其余文档独立保存在本机浏览器（IndexedDB）。导出完整备份 / GEDCOM 时也只导出当前文档。</span>' +
      '</div>' +
    '</div>';
  }

  function syncIndicator() {
    const doc = global.document;
    if (!doc) return;
    const d = activeDoc();
    const name = d ? d.name : '';
    const nameEl = doc.getElementById('doc-current-name');
    if (nameEl) nameEl.textContent = name || '我的家谱';
    const metaEl = doc.getElementById('doc-current-meta');
    if (metaEl) metaEl.textContent = d ? (d.personCount + ' 成员 · ' + d.relationCount + ' 关系') : '';
    if (name) doc.title = name + ' · 家谱';
  }

  // ------------------------------------------------------------
  // 事件
  // ------------------------------------------------------------
  function bindEvents() {
    if (eventsBound) return;
    eventsBound = true;
    const doc = global.document;
    doc.addEventListener('click', (ev) => {
      const t = ev.target.closest('[data-dact]');
      if (!t) return;
      ev.preventDefault();
      const act = t.dataset.dact;
      const id = t.dataset.id || '';
      switch (act) {
        case 'open-docs-view':
          if (ctx.setView) ctx.setView('documents');
          break;
        case 'new-doc':
          openNameDialog('new');
          break;
        case 'open-doc':
          if (id === activeId) { if (ctx.setView) ctx.setView('tree'); }
          else openDoc(id);
          break;
        case 'rename-doc':
          openNameDialog('rename', id);
          break;
        case 'duplicate-doc':
          duplicateDoc(id);
          break;
        case 'delete-doc':
          askDeleteDoc(id);
          break;
        case 'save-doc-name':
          submitNameDialog(t);
          break;
        case 'close-modal':
          ctx.closeModal();
          break;
        default:
          break;
      }
    });
    doc.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter' || !ev.target) return;
      if (ev.target.id === 'doc-name-input' && !ev.isComposing) {
        ev.preventDefault();
        const btn = doc.querySelector('[data-dact="save-doc-name"]');
        if (btn) submitNameDialog(btn);
      }
    });
    // 页面隐藏/关闭前尽量把最后一次改动写回文档
    doc.addEventListener('visibilitychange', () => {
      if (doc.visibilityState === 'hidden') flush();
    });
  }

  function init(c) {
    ctx = Object.assign(ctx, c || {});
    bindEvents();
  }

  global.FamilyDocs = {
    init: init,
    bootLocal: bootLocal,
    adoptOnline: adoptOnline,
    syncActive: syncActive,
    flush: flush,
    viewHtml: viewHtml,
    syncIndicator: syncIndicator,
    openDoc: openDoc,
    createDoc: createDoc,
    duplicateDoc: duplicateDoc,
    renameDoc: renameDoc,
    renameActive: renameActive,
    removeDoc: removeDoc,
    list: () => docs.slice(),
    activeId: () => activeId,
    activeName: activeName,
    activeDoc: activeDoc,
    isReady: () => ready
  };
})(window);
