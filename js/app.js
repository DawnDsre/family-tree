(function (global) {
  'use strict';

  const DB = global.FamilyDB;
  const K = global.Kinship;
  const IO = global.FamilyIO;
  const R = global.FamilyRender;
  const BD = global.BirthDate;
  const BR = global.BirthRank;
  const S = global.FamilyTreeStyle;
  const esc = R.esc;

  let state = { persons: [], relations: [], sources: [], settings: {} };
  let currentView = 'tree';
  let rootId = null;
  let selectedId = null;
  let firstLoad = true;
  let treeOpts = { up: 3, down: 3, showSpouses: true, showExtended: false, extOpen: [], classifyBy: 'generation' };
  let treeInfo = null;
  let treeLayoutKey = '';
  let forceFit = false;
  let flashId = null;
  let flashTimer = null;
  let inspectorOpen = false;
  let personFilters = { q: '', gender: '', rank: '', photo: false };
  let relMode = 'groups';
  let relFilter = '';
  let graphAuditNotice = '';
  let queryA = null;
  let queryB = null;
  let queryResult = null;
  let desensPreview = null;

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const isMobile = () => global.matchMedia && global.matchMedia('(max-width: 1080px)').matches;
  const dateStr = () => new Date().toISOString().slice(0, 10);

  // ============================================================
  // 图标
  // ============================================================
  const ICONS = {
    tree: '<circle cx="12" cy="5" r="2.2"/><circle cx="5" cy="19" r="2.2"/><circle cx="19" cy="19" r="2.2"/><path d="M12 7.2v4.3M5 16.8v-2.6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v2.6"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
    database: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v7c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 12v7c0 1.7 3.6 3 8 3s8-1.3 8-3v-7"/>',
    layers: '<path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/><path d="M3 17l9 5 9-5"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.6"/><path d="M21 15l-5-5L5 21"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    edit: '<path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3z"/><path d="M13.5 6.5l3 3"/>',
    trash: '<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v5M14 11v5"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    fit: '<path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3M16 21h3a2 2 0 0 0 2-2v-3"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
    arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    swap: '<path d="M7 4L4 7l3 3M4 7h16M17 20l3-3-3-3M20 17H4"/>',
    shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z"/><path d="M9 12l2 2 4-4"/>',
    download: '<path d="M12 4v12M7 11l5 5 5-5"/><path d="M4 19a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2"/>',
    upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    alert: '<path d="M12 3l9.5 17h-19L12 3z"/><path d="M12 9v5M12 17h.01"/>',
    lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
    pin: '<path d="M12 21s7-5.5 7-11a7 7 0 1 0-14 0c0 5.5 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>',
    briefcase: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18"/>',
    file: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/>',
    book: '<path d="M5 4.5A2.5 2.5 0 0 1 7.5 2H19v18H7.5A2.5 2.5 0 0 0 5 22z"/><path d="M9 7h6M9 11h6"/>'
  };
  function ico(name, cls) {
    return '<svg class="ico' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || '') + '</svg>';
  }

  const NAV = [
    { id: 'tree', label: '世系图', short: '世系图', icon: 'tree', title: '世系图', sub: '围绕中心成员，清晰呈现世代与亲属关系' },
    { id: 'documents', label: '家谱文档', short: '文档', icon: 'book', title: '家谱文档', sub: '多文档管理：选择加载、新建与保存独立命名的家谱' },
    { id: 'persons', label: '成员名录', short: '成员', icon: 'users', title: '成员名录', sub: '成员档案、排行标注与快捷维护' },
    { id: 'relations', label: '家庭关系', short: '关系', icon: 'heart', title: '家庭关系', sub: '以家庭组为单位的婚姻、亲子与核查' },
    { id: 'query', label: '称谓查询', short: '查询', icon: 'search', title: '称谓查询', sub: '推算两人之间的亲属称谓与关系路径' },
    { id: 'data', label: '数据备份', short: '数据', icon: 'database', title: '数据与备份', sub: '本地备份、导入导出与脱敏闸门' }
  ];
  const VIEW_META = {};
  NAV.forEach((n) => { VIEW_META[n.id] = n; });

  // ============================================================
  // 基础工具
  // ============================================================
  function toast(msg) {
    const root = $('#toast-root');
    if (!root) return;
    root.innerHTML = '<div class="toast">' + esc(msg) + '</div>';
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { root.innerHTML = ''; }, 2800);
  }

  function openModal(html, cls) {
    $('#modal-root').innerHTML = '<div class="modal-backdrop"><div class="modal ' + (cls || '') + '" role="dialog" aria-modal="true">' + html + '</div></div>';
  }
  function closeModal() {
    const root = $('#modal-root');
    if (root) root.innerHTML = '';
  }

  function download(name, text, mime) {
    const blob = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const genderText = (g) => g === 'M' ? '男' : g === 'F' ? '女' : '未详';
  const firstChar = (name) => String(name || '未命名').trim().slice(0, 1) || '?';
  const nameOf = (id) => {
    const p = state.persons.find((x) => x.id === id);
    return p ? (p.name || '未命名') : '（未知成员）';
  };
  const years = (p) => BD ? BD.formatLifespan(p) : ([p.birthYear, p.deathYear].filter((x) => x != null).join('–') || '年份未详');
  const docBaseName = () => {
    const n = global.FamilyDocs && global.FamilyDocs.activeName ? global.FamilyDocs.activeName() : '';
    return String(n || '家谱').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40) || '家谱';
  };

  function avatarHtml(p, cls) {
    const g = p && p.gender === 'M' ? ' is-male' : p && p.gender === 'F' ? ' is-female' : '';
    if (p && p.photo) return '<span class="avatar ' + (cls || '') + ' has-photo' + g + '"><img src="' + esc(p.photo) + '" alt=""></span>';
    return '<span class="avatar ' + (cls || '') + g + '">' + esc(firstChar(p && p.name)) + '</span>';
  }

  function defaultRoot(s) {
    if (!s.persons.length) return null;
    const idx = K.buildIndex(s);
    const roots = s.persons.filter((p) => !K.parents(idx, p.id).length);
    const pool = roots.length ? roots : s.persons;
    const key = (p) => {
      const k = BD ? BD.sortKey(p) : (p.birthYear == null ? null : p.birthYear * 10000);
      return k == null ? 99999999 : k;
    };
    return pool.slice().sort((a, b) => key(a) - key(b) || String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN'))[0].id;
  }

  function personOptions(selected, includeEmpty) {
    const list = state.persons.slice().sort((a, b) => (a.birthYear || 9999) - (b.birthYear || 9999) || String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN'));
    return (includeEmpty ? '<option value="">请选择成员</option>' : '') +
      list.map((p) => '<option value="' + esc(p.id) + '"' + (p.id === selected ? ' selected' : '') + '>' + esc(p.name || '未命名') + '（' + esc(years(p)) + '）</option>').join('');
  }

  function rankFilterOptions(selected) {
    if (!BR) return '';
    return BR.GROUPS.map((g) => '<optgroup label="' + g.title + '">' +
      BR.OPTIONS.filter((o) => o.gender === g.gender).map((o) =>
        '<option value="' + o.value + '"' + (selected === o.value ? ' selected' : '') + '>' + o.label + '</option>').join('') +
      '</optgroup>').join('');
  }

  // ============================================================
  // 数据加载与刷新
  // ============================================================
  // 当前登录账号（本机模式为 local）：不同账号各自记住自行选择的世界图中心，互不覆盖
  function currentAccount() {
    try {
      const c = global.FamilyOnline && global.FamilyOnline.getCreds ? global.FamilyOnline.getCreds() : null;
      return c && c.account ? String(c.account) : 'local';
    } catch (e) { return 'local'; }
  }
  function centerKey() {
    const docId = (global.FamilyDocs && global.FamilyDocs.activeId && global.FamilyDocs.activeId()) || 'local';
    return 'ft.tree.center.' + currentAccount() + '.' + docId;
  }
  function readCenterPref(validIds) {
    try {
      const v = global.localStorage.getItem(centerKey());
      if (v && (!validIds || validIds.has(v))) return v;
    } catch (e) { /* ignore */ }
    return null;
  }
  function writeCenterPref(id) {
    try { if (id) global.localStorage.setItem(centerKey(), id); } catch (e) { /* ignore */ }
  }

  function revealInTreeNeeded(id) {
    if (!id) return;
    if (!rootId) { rootId = id; writeCenterPref(id); return; }
    // 尚无任何亲属关系的孤立成员不改变当前世系中心，避免新增成员后整棵树被替换
    const linked = state.relations.some((r) => r.from === id || r.to === id);
    if (!linked) return;
    const info = S.computeTree(state, rootId, treeOpts);
    if (info && info.pos.has(id)) return;
    // 若新成员属于某个已收起的扩展亲属分支，优先只展开该分支，避免无故切换当前中心
    const full = S.computeTree(state, rootId, Object.assign({}, treeOpts, { showExtended: true, extOpen: null }));
    if (full && full.pos.has(id)) {
      const bid = full.extBranchOf ? full.extBranchOf.get(id) : '';
      if (bid) {
        const open = Array.isArray(treeOpts.extOpen) ? treeOpts.extOpen.slice() : [];
        if (open.indexOf(bid) < 0) open.push(bid);
        treeOpts.showExtended = true;
        treeOpts.extOpen = open;
        treeLayoutKey = '';
        forceFit = true;
      }
      return;
    }
    // 超出当前世代范围的新成员：将中心调整到该成员以便完整显示其亲属关系
    if (rootId !== id) {
      rootId = id;
      writeCenterPref(id);
      treeOpts.showExtended = false;
      treeOpts.extOpen = [];
      treeLayoutKey = '';
      forceFit = true;
    }
  }

  function refresh(opts) {
    const o = opts || {};
    return DB.loadState().then((s) => {
      state = s;
      const ids = new Set(state.persons.map((p) => p.id));
      if (o.deletedId) {
        if (selectedId === o.deletedId) selectedId = null;
        if (rootId === o.deletedId) rootId = null;
      }
      if (o.rootId && ids.has(o.rootId)) rootId = o.rootId;
      // 中心成员选择按账号 + 文档记忆；没有记录时沿用文档保存的中心或默认可作为起点的祖先
      const prefRoot = readCenterPref(ids);
      if (prefRoot) rootId = prefRoot;
      else if (!rootId || !ids.has(rootId)) {
        const doc = global.FamilyDocs && global.FamilyDocs.activeDoc ? global.FamilyDocs.activeDoc() : null;
        if (doc && doc.rootId && ids.has(doc.rootId)) rootId = doc.rootId;
      }
      if (!rootId || !ids.has(rootId)) rootId = defaultRoot(state);
      if (o.selectId && ids.has(o.selectId)) selectedId = o.selectId;
      else if (firstLoad) selectedId = rootId;
      if (selectedId && !ids.has(selectedId)) selectedId = null;
      if (o.selectId && currentView === 'tree') revealInTreeNeeded(o.selectId);
      if (o.flashId) {
        flashId = o.flashId;
        clearTimeout(flashTimer);
        flashTimer = setTimeout(() => {
          flashId = null;
          const el = $('.ft-card.is-flash');
          if (el) el.classList.remove('is-flash');
        }, 1700);
      }
      if (o.resetFit) forceFit = true;
      if (o.keepInspector === false) inspectorOpen = false;
      else if (o.selectId) inspectorOpen = true;
      firstLoad = false;
      // 每次状态刷新后自动把当前数据写回当前命名的家谱文档（多文档互不覆盖）
      if (global.FamilyDocs) global.FamilyDocs.syncActive(state, { rootId: rootId });
      render();
      if (o.selectId && currentView === 'tree') {
        setTimeout(() => { if (global.FamilyTreeCanvas) global.FamilyTreeCanvas.centerOn(o.selectId); }, 40);
      }
    });
  }

  function setView(view) {
    if (!VIEW_META[view]) return;
    currentView = view;
    queryResult = null;
    inspectorOpen = false;
    if (view === 'tree') forceFit = true;
    hideSearchResults();
    render();
    try { history.replaceState(null, '', '#' + view); } catch (e) {}
  }

  function render() {
    updateChrome();
    $$('.view').forEach((sec) => {
      sec.classList.toggle('active', sec.id === 'view-' + currentView);
    });
    const map = { tree: renderTree, documents: renderDocuments, persons: renderPersons, relations: renderRelations, query: renderQuery, data: renderData };
    (map[currentView] || renderTree)();
  }

  function updateChrome() {
    $$('.nav-link[data-view], .bnav[data-view]').forEach((el) => {
      const on = el.dataset.view === currentView;
      el.classList.toggle('is-active', on);
      if (on) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current');
    });
    const meta = VIEW_META[currentView] || VIEW_META.tree;
    const t = $('#topbar-title'), s = $('#topbar-sub');
    if (t) t.textContent = meta.title;
    if (s) s.textContent = meta.sub;
    const count = $('[data-count="persons"]');
    if (count) count.textContent = state.persons.length;
    if (global.FamilyDocs) global.FamilyDocs.syncIndicator();
    if (global.FamilyPublishUI) global.FamilyPublishUI.syncChrome();
  }

  // ============================================================
  // 家谱文档视图（多文档列表）
  // ============================================================
  function renderDocuments() {
    const view = $('#view-documents');
    if (!view) return;
    view.innerHTML = global.FamilyDocs
      ? global.FamilyDocs.viewHtml()
      : '<div class="page"><div class="panel"><div class="empty-list"><h3>文档模块未加载</h3><p>请刷新页面后重试。</p></div></div></div>';
  }

  // ============================================================
  // 世系图视图
  // ============================================================
  function renderTree() {
    const view = $('#view-tree');
    if (!state.persons.length) {
      view.innerHTML =
        '<div class="tree-view"><div class="empty-stage">' +
          '<div class="empty-art">' + ico('tree') + '</div>' +
          '<h2 class="empty-title">还没有家族成员</h2>' +
          '<p class="empty-desc">从添加第一位成员开始，或载入示例家谱快速体验。<br>所有数据只保存在此浏览器本地，不会上传。</p>' +
          '<div class="empty-actions">' +
            '<button type="button" class="btn btn-primary btn-lg" data-act="add-person">' + ico('plus') + '添加第一位成员</button>' +
            '<button type="button" class="btn btn-lg" data-act="restore-sample">载入示例家谱</button>' +
          '</div>' +
        '</div></div>';
      return;
    }
    let info = S.computeTree(state, rootId, treeOpts);
    if (!info) { rootId = defaultRoot(state); info = S.computeTree(state, rootId, treeOpts); }
    if (!info) return;
    treeInfo = info;
    // 与当前成员结构对齐：清理已不存在的扩展分支状态
    const branchNow = new Set(((info.extStats && info.extStats.branches) || []).map((b) => b.id));
    const extList = (treeOpts.showExtended && Array.isArray(treeOpts.extOpen) ? treeOpts.extOpen : [])
      .filter((bid, i, arr) => branchNow.has(bid) && arr.indexOf(bid) === i);
    treeOpts.extOpen = extList;
    treeOpts.showExtended = extList.length > 0;
    const key = [rootId, treeOpts.up, treeOpts.down, treeOpts.showSpouses, treeOpts.showExtended, extList.slice().sort().join(','), treeOpts.classifyBy, state.persons.length, state.relations.length].join('|');
    const reset = key !== treeLayoutKey || forceFit;
    treeLayoutKey = key;
    forceFit = false;

    const dim = S.DIMENSIONS.find((d) => d.id === treeOpts.classifyBy) || S.DIMENSIONS[0];
    const numOpts = (sel) => [0, 1, 2, 3, 4, 5].map((n) => '<option value="' + n + '"' + (sel === n ? ' selected' : '') + '>' + n + ' 代</option>').join('');
    const eBranches = (info.extStats && info.extStats.branches) || [];
    const openCount = eBranches.filter((b) => b.visible).length;
    const extOn = openCount > 0;

    view.innerHTML =
      '<div class="tree-view">' +
        '<div class="tree-bar">' +
          '<div class="tree-bar-group tree-bar-scroll">' +
            '<label class="inline-field"><span>中心</span><select id="tree-root" aria-label="中心成员">' + personOptions(rootId, false) + '</select></label>' +
            '<label class="inline-field"><span>上溯</span><select id="tree-up" aria-label="上溯代数">' + numOpts(treeOpts.up) + '</select></label>' +
            '<label class="inline-field"><span>下延</span><select id="tree-down" aria-label="下延代数">' + numOpts(treeOpts.down) + '</select></label>' +
            '<label class="inline-field"><span>分类</span><select id="tree-classify" aria-label="分类依据">' + S.DIMENSIONS.map((d) => '<option value="' + d.id + '"' + (treeOpts.classifyBy === d.id ? ' selected' : '') + '>' + d.label + '</option>').join('') + '</select></label>' +
            '<label class="inline-check"><input type="checkbox" id="tree-spouses"' + (treeOpts.showSpouses ? ' checked' : '') + '><span>含配偶</span></label>' +
            '<label class="inline-check ext-check" title="显示或隐藏全部扩展亲属分支；也可在图例下方分别显示/隐藏每个分支"><input type="checkbox" id="tree-extended"' + (extOn ? ' checked' : '') + '><span>扩展亲属</span></label>' +
          '</div>' +
          '<div class="tree-bar-group tree-bar-right">' +
            '<span class="stats-pills" aria-label="族谱统计">' +
              '<span class="stat-pill"><b>' + state.persons.length + '</b> 位成员</span>' +
              '<span class="stat-pill"><b>' + info.sortedLevels.length + '</b> 个世代</span>' +
            '</span>' +
            '<button type="button" class="btn btn-sm" data-act="open-export">' + ico('image') + '<span>导出图谱</span></button>' +
          '</div>' +
        '</div>' +
        '<div class="tree-subbar">' +
          R.renderLegend(info) +
          R.renderExtBranches(info) +
          '<span class="tree-subhint">拖动空白平移 · 滚轮缩放 · 点击成员查看资料 · 悬停卡片可设为中心</span>' +
        '</div>' +
        '<div class="tree-content">' +
          '<div class="ft-viewport" id="ft-viewport" tabindex="0" aria-label="世系图画布">' +
            '<div class="ft-seal" aria-hidden="true"><span>家</span><span>谱</span></div>' +
            '<div class="ft-world" id="ft-world" style="width:' + info.W + 'px;height:' + info.H + 'px">' +
              R.renderBands(info) +
              R.renderEdges(info) +
              R.renderGenerationLabels(info) +
              R.renderCards(info, state, selectedId, rootId, flashId) +
            '</div>' +
            '<div class="ft-zoom" role="group" aria-label="缩放控制">' +
              '<button type="button" class="zoom-btn" data-tree-zoom="out" title="缩小" aria-label="缩小">−</button>' +
              '<span class="zoom-label" data-zoom-label>100%</span>' +
              '<button type="button" class="zoom-btn" data-tree-zoom="in" title="放大" aria-label="放大">＋</button>' +
              '<span class="zoom-sep"></span>' +
              '<button type="button" class="zoom-btn zoom-fit" data-tree-zoom="fit" title="适应屏幕" aria-label="适应屏幕">' + ico('fit') + '</button>' +
            '</div>' +
          '</div>' +
          '<aside class="inspector" id="inspector" aria-label="成员资料" hidden></aside>' +
          '<div class="inspector-scrim" id="inspector-scrim" data-act="close-inspector"></div>' +
        '</div>' +
      '</div>';
    mountCanvas(reset);
    const extChk = $('#tree-extended');
    if (extChk) extChk.indeterminate = openCount > 0 && openCount < eBranches.length;
    refreshInspector();
  }

  // 切换世系中心：按既定规则重新计算亲属层级、扩展分支与布局；按账号记住各自选择
  function setTreeCenter(id, opts) {
    const o = opts || {};
    if (!state.persons.some((p) => p.id === id)) return false;
    const changed = rootId !== id;
    rootId = id;
    if (o.select !== false) selectedId = id;
    if (o.inspector === 'open') inspectorOpen = true;
    else if (o.inspector === 'close') inspectorOpen = false;
    if (changed) {
      // 新中心对应新的扩展亲属分支体系：默认全部收起，避免旧分支状态误展开
      treeOpts.showExtended = false;
      treeOpts.extOpen = [];
      writeCenterPref(id);
      if (global.FamilyDocs) global.FamilyDocs.syncActive(state, { rootId: rootId });
      treeLayoutKey = '';
      forceFit = true;
    }
    if (currentView !== 'tree') {
      currentView = 'tree';
      try { history.replaceState(null, '', '#tree'); } catch (e) { /* ignore */ }
      render();
    } else {
      renderTree();
    }
    if (!o.silent) toast(changed ? ('已将「' + nameOf(id) + '」设为世系中心，亲属关系与布局已重新计算') : ('「' + nameOf(id) + '」已是当前世系中心'));
    return true;
  }

  function extBranchIds() {
    return ((treeInfo && treeInfo.extStats && treeInfo.extStats.branches) || []).map((b) => b.id);
  }
  function applyExtBranches(openIds, rerender) {
    const valid = new Set(extBranchIds());
    treeOpts.extOpen = (openIds || []).filter((bid, i, arr) => valid.has(bid) && arr.indexOf(bid) === i);
    treeOpts.showExtended = treeOpts.extOpen.length > 0;
    treeLayoutKey = '';
    forceFit = true;
    if (rerender !== false) renderTree();
  }
  function toggleExtBranch(bid) {
    if (!bid) return;
    const branches = (treeInfo && treeInfo.extStats && treeInfo.extStats.branches) || [];
    const hit = branches.find((b) => b.id === bid);
    if (!hit) return;
    const open = Array.isArray(treeOpts.extOpen) ? treeOpts.extOpen.slice() : [];
    const idx = open.indexOf(bid);
    if (idx >= 0) open.splice(idx, 1); else open.push(bid);
    applyExtBranches(open);
    toast(idx >= 0 ? ('已隐藏扩展亲属分支「' + hit.label + '」') : ('已显示扩展亲属分支「' + hit.label + '」，其他分支不受影响'));
  }

  function mountCanvas(reset) {
    if (!global.FamilyTreeCanvas || !treeInfo) return;
    const vp = $('#ft-viewport'), world = $('#ft-world');
    if (!vp || !world) return;
    global.FamilyTreeCanvas.mount({
      viewport: vp, world: world, W: treeInfo.W, H: treeInfo.H, reset: reset,
      onBackground: () => { if (isMobile() && inspectorOpen) { inspectorOpen = false; refreshInspector(); } }
    });
  }

  function renderInspectorBody() {
    if (!selectedId) return '';
    const p = state.persons.find((x) => x.id === selectedId);
    if (!p) return '';
    const idx = K.buildIndex(state);
    const cat = (treeInfo && treeInfo.pos.has(p.id)) ? R.catFor(treeInfo, p.id) : null;
    const catStyle = cat ? ' style="--cat:' + cat.palette.color + ';--cat-soft:' + cat.palette.soft + ';--cat-border:' + cat.palette.border + '"' : '';
    const rank = BR ? BR.of(p) : '';
    const G = S.genderOf ? S.genderOf(p) : { key: 'unknown', label: '未详', glyph: '' };
    const isSpouse = !!(treeInfo && treeInfo.spouseIds && treeInfo.spouseIds.has(p.id) && p.id !== rootId);
    const isCenter = p.id === rootId;
    const conf = { certain: '确定', probable: '较可能', uncertain: '待考' }[p.confidence || 'certain'] || '确定';
    const avatar = p.photo ? '<img src="' + esc(p.photo) + '" alt="">' : esc(firstChar(p.name));

    const catDup = !!(cat && (cat.label === '配偶' || ((treeInfo && treeInfo.opts.classifyBy === 'gender') && cat.label === G.label)));
    const groups = [
      { label: '父母', ids: K.parents(idx, p.id) },
      { label: '配偶', ids: K.spouses(idx, p.id) },
      { label: '子女', ids: K.children(idx, p.id) },
      { label: '兄弟姐妹', ids: K.siblings(idx, p.id) }
    ].filter((g) => g.ids.length);
    const relHtml = groups.length ? '<div class="insp-section"><div class="insp-section-title">直系亲属</div>' + groups.map((g) =>
      '<div class="insp-rel-group"><div class="insp-rel-label">' + g.label + '<em>' + g.ids.length + '</em></div><div class="insp-chips">' +
        g.ids.map((rid) => {
          const other = state.persons.find((x) => x.id === rid);
          return '<button type="button" class="insp-chip" data-act="jump-person" data-id="' + esc(rid) + '">' + avatarHtml(other, 'mini-avatar-xs') + '<span>' + esc(other ? (other.name || '未命名') : '未知') + '</span></button>';
        }).join('') +
      '</div></div>').join('') + '</div>' : '';

    const facts = [
      ['出生日期', p.birthYear != null ? (BD ? BD.format(p) : p.birthYear + '年') : '未填写'],
      ['逝世年份', p.deathYear != null ? p.deathYear + ' 年' : '—'],
      ['出生地', p.birthPlace || '—'],
      ['职业', p.occupation || '—']
    ].map((f) => '<div class="fact"><span>' + f[0] + '</span><strong' + (f[1] === '—' || f[1] === '未填写' ? ' class="is-muted"' : '') + '>' + esc(f[1]) + '</strong></div>').join('');

    return (
      '<div class="insp-head">' +
        '<span class="insp-eyebrow">成员资料</span>' +
        '<button type="button" class="icon-btn" data-act="close-inspector" aria-label="关闭资料面板">' + ico('close') + '</button>' +
      '</div>' +
      '<div class="insp-scroll">' +
        '<div class="insp-hero"' + catStyle + '>' +
          '<div class="insp-avatar is-' + esc(G.key) + (p.photo ? ' has-photo' : '') + '">' + avatar + '</div>' +
          '<div class="insp-hero-text">' +
            '<h3 class="insp-name">' + esc(p.name || '未命名') + '</h3>' +
            (p.courtesyName ? '<p class="insp-courtesy">' + esc(p.courtesyName) + '</p>' : '') +
            '<p class="insp-meta">' + esc(years(p)) + '</p>' +
            '<div class="insp-tags">' +
              '<span class="id-chip id-chip-' + esc(G.key) + '">' + (G.glyph ? G.glyph + ' ' : '') + esc(G.label) + '</span>' +
              (isSpouse ? '<span class="id-chip id-chip-spouse">配偶</span>' : '') +
              ((cat && !catDup) ? '<span class="cat-badge">' + esc(cat.label) + '</span>' : '') +
              (rank ? '<span class="chip chip-rank">' + esc(rank) + '</span>' : '') +
              '<span class="chip">' + esc(conf) + '</span>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="insp-actions">' +
          '<button type="button" class="btn btn-primary" data-act="edit-person" data-id="' + esc(p.id) + '">' + ico('edit') + '编辑资料</button>' +
          '<button type="button" class="btn btn-center' + (isCenter ? ' is-current' : '') + '" data-act="set-tree-root" data-id="' + esc(p.id) + '"' + (isCenter ? ' disabled' : '') + ' title="' + (isCenter ? '当前已是世系中心' : '将该成员设为世系中心，按亲属规范重新计算布局') + '">' + ico('tree') + '<span>' + (isCenter ? '当前中心' : '设为中心') + '</span></button>' +
          '<button type="button" class="btn btn-danger-soft" data-act="delete-person" data-id="' + esc(p.id) + '" title="删除成员">' + ico('trash') + '删除</button>' +
        '</div>' +
        '<div class="insp-section">' +
          '<div class="insp-section-title">快捷添加亲属</div>' +
          '<div class="quick-grid">' +
            '<button type="button" class="quick-btn" data-act="quick-add" data-rel="parent" data-id="' + esc(p.id) + '"><span>＋</span>父母</button>' +
            '<button type="button" class="quick-btn" data-act="quick-add" data-rel="spouse" data-id="' + esc(p.id) + '"><span>＋</span>配偶</button>' +
            '<button type="button" class="quick-btn" data-act="quick-add" data-rel="child" data-id="' + esc(p.id) + '"><span>＋</span>子女</button>' +
            '<button type="button" class="quick-btn" data-act="quick-add" data-rel="sibling" data-id="' + esc(p.id) + '"><span>＋</span>兄妹</button>' +
          '</div>' +
          '<div class="quick-links">' +
            '<button type="button" class="link-btn" data-act="supplement-person" data-id="' + esc(p.id) + '">' + ico('plus') + '补充资料</button>' +
            '<button type="button" class="link-btn" data-act="manage-relations" data-id="' + esc(p.id) + '">' + ico('layers') + '关系管理</button>' +
            (isCenter
              ? '<span class="link-btn is-current" aria-current="true">' + ico('tree') + '当前世系中心</span>'
              : '<button type="button" class="link-btn" data-act="set-tree-root" data-id="' + esc(p.id) + '">' + ico('tree') + '设为世系中心</button>') +
          '</div>' +
        '</div>' +
        '<div class="insp-section">' +
          '<div class="insp-section-title">基本档案</div>' +
          '<div class="insp-facts">' + facts + '</div>' +
        '</div>' +
        (p.bio ? '<div class="insp-section"><div class="insp-section-title">生平</div><p class="insp-bio">' + esc(p.bio) + '</p></div>' : '') +
        (p.note ? '<div class="insp-section"><div class="insp-section-title">备注</div><p class="insp-note">' + esc(p.note) + '</p></div>' : '') +
        relHtml +
      '</div>'
    );
  }

  function refreshInspector() {
    const host = $('#inspector');
    const scrim = $('#inspector-scrim');
    if (!host) return;
    host.innerHTML = selectedId ? renderInspectorBody() : '';
    host.hidden = !selectedId;
    host.classList.toggle('is-open', !!(selectedId && inspectorOpen));
    if (scrim) scrim.classList.toggle('is-open', !!(selectedId && inspectorOpen && isMobile()));
  }

  function selectPerson(id) {
    if (!state.persons.some((p) => p.id === id)) return;
    selectedId = id;
    inspectorOpen = true;
    updateSelectionUI();
  }

  function updateSelectionUI() {
    $$('.ft-card').forEach((c) => c.classList.toggle('is-selected', c.dataset.personId === selectedId));
    refreshInspector();
  }

  function closeInspector() {
    selectedId = null;
    inspectorOpen = false;
    updateSelectionUI();
  }

  function focusPerson(id) {
    if (!state.persons.some((p) => p.id === id)) return;
    selectedId = id;
    inspectorOpen = true;
    if (currentView !== 'tree') {
      currentView = 'tree';
      revealInTreeNeeded(id);
      forceFit = true;
      render();
      setTimeout(() => { if (global.FamilyTreeCanvas) global.FamilyTreeCanvas.centerOn(id); }, 50);
      return;
    }
    if (!treeInfo || !treeInfo.pos.has(id)) {
      setTreeCenter(id, { inspector: 'open', silent: true });
      setTimeout(() => { if (global.FamilyTreeCanvas) global.FamilyTreeCanvas.centerOn(id); }, 50);
      return;
    }
    updateSelectionUI();
    setTimeout(() => { if (global.FamilyTreeCanvas) global.FamilyTreeCanvas.centerOn(id); }, 30);
  }

  // ============================================================
  // 成员名录
  // ============================================================
  function filteredPersons() {
    return K.search(state, personFilters.q, {
      gender: personFilters.gender, birthRank: personFilters.rank, hasPhoto: personFilters.photo
    });
  }

  function personRowHtml(p, idx) {
    const rank = BR ? BR.of(p) : '';
    const parents = K.parents(idx, p.id).length;
    const children = K.children(idx, p.id).length;
    const spouses = K.spouses(idx, p.id).length;
    return '<div class="person-row" data-id="' + esc(p.id) + '">' +
      '<button type="button" class="person-main" data-act="detail-person" data-id="' + esc(p.id) + '" title="查看完整资料">' +
        avatarHtml(p) +
        '<span class="person-main-text">' +
          '<span class="person-name">' + esc(p.name || '未命名') + '</span>' +
          '<span class="person-sub">' + (p.courtesyName ? esc(p.courtesyName) + ' · ' : '') + esc(genderText(p.gender)) + ' · ' + esc(years(p)) + (p.birthPlace ? ' · ' + esc(p.birthPlace) : '') + '</span>' +
        '</span>' +
        (rank ? '<span class="chip chip-rank person-rank-chip">' + esc(rank) + '</span>' : '') +
      '</button>' +
      '<div class="person-cell person-facts">' +
        '<span><b>' + parents + '</b> 父母</span><span><b>' + spouses + '</b> 配偶</span><span><b>' + children + '</b> 子女</span>' +
      '</div>' +
      '<div class="person-actions">' +
        '<button type="button" class="btn btn-sm" data-act="edit-person" data-id="' + esc(p.id) + '">' + ico('edit') + '<span>编辑</span></button>' +
        '<button type="button" class="btn btn-sm btn-danger-soft" data-act="delete-person" data-id="' + esc(p.id) + '">' + ico('trash') + '<span>删除</span></button>' +
      '</div>' +
    '</div>';
  }

  function personsListHtml() {
    const list = filteredPersons();
    if (!state.persons.length) {
      return '<div class="empty-list"><div class="empty-art small">' + ico('users') + '</div><h3>还没有成员</h3><p>点击「添加成员」录入第一位家族成员。</p><button type="button" class="btn btn-primary" data-act="add-person">' + ico('plus') + '添加成员</button></div>';
    }
    if (!list.length) return '<div class="empty-list"><h3>未找到符合条件的成员</h3><p>尝试调整关键词或筛选条件。</p></div>';
    const idx = K.buildIndex(state);
    return list.map((p) => personRowHtml(p, idx)).join('');
  }

  function updatePersonsList() {
    const host = $('#persons-list');
    if (host) host.innerHTML = personsListHtml();
    const count = $('#persons-count');
    if (count) count.textContent = '共 ' + filteredPersons().length + ' 位';
  }

  function renderPersons() {
    const f = personFilters;
    $('#view-persons').innerHTML =
      '<div class="page">' +
        '<div class="list-card">' +
          '<div class="page-toolbar">' +
            '<div class="search-field">' + ico('search') +
              '<input type="search" id="persons-q" placeholder="搜索姓名、字号、排行、籍贯、职业、备注…" value="' + esc(f.q) + '" autocomplete="off" aria-label="搜索成员">' +
            '</div>' +
            '<select id="persons-gender" aria-label="按性别筛选"><option value="">全部性别</option>' +
              ['M', 'F', 'U'].map((g) => '<option value="' + g + '"' + (f.gender === g ? ' selected' : '') + '>' + genderText(g) + '</option>').join('') +
            '</select>' +
            '<select id="persons-rank" aria-label="按排行筛选"><option value="">全部排行</option>' + rankFilterOptions(f.rank) +
              '<option value="NONE"' + (f.rank === 'NONE' ? ' selected' : '') + '>未填写排行</option></select>' +
            '<label class="inline-check filter-check"><input type="checkbox" id="persons-photo"' + (f.photo ? ' checked' : '') + '><span>仅有照片</span></label>' +
            '<span class="toolbar-spacer"></span>' +
            '<span class="list-count" id="persons-count"></span>' +
            '<button type="button" class="btn btn-primary" data-act="add-person">' + ico('plus') + '添加成员</button>' +
          '</div>' +
          '<div class="person-list" id="persons-list">' + personsListHtml() + '</div>' +
        '</div>' +
      '</div>';
    const count = $('#persons-count');
    if (count) count.textContent = '共 ' + filteredPersons().length + ' 位';
  }

  // ============================================================
  // 家庭关系
  // ============================================================
  function relTypeText(r) {
    if (r.type === 'PARENT_CHILD') {
      const sub = { biological: '亲生', adoptive: '收养', step: '继亲', unknown: '未详' }[r.subtype] || '亲子';
      return sub + '（父母 → 子女）';
    }
    return { married: '婚姻', divorced: '离异', partner: '伴侣' }[r.subtype] || '配偶';
  }

  function renderRelations() {
    const FU = global.FamilyUnits;
    let audit = null;
    try { audit = FU ? FU.audit(state) : null; } catch (e) { audit = null; }
    const list = state.relations.filter((r) => !relFilter || r.type === relFilter);

    const bar =
      '<div class="page-toolbar rel-toolbar">' +
        '<div class="seg-tabs" role="tablist" aria-label="关系视图">' +
          '<button type="button" class="seg-tab' + (relMode === 'groups' ? ' is-active' : '') + '" data-act="rel-mode" data-mode="groups">家庭组</button>' +
          '<button type="button" class="seg-tab' + (relMode === 'list' ? ' is-active' : '') + '" data-act="rel-mode" data-mode="list">关系明细</button>' +
        '</div>' +
        (relMode === 'list' ? '<select id="rel-filter" aria-label="按关系类型筛选"><option value="">全部关系</option><option value="PARENT_CHILD"' + (relFilter === 'PARENT_CHILD' ? ' selected' : '') + '>亲子关系</option><option value="UNION"' + (relFilter === 'UNION' ? ' selected' : '') + '>配偶关系</option></select>' : '') +
        '<span class="toolbar-spacer"></span>' +
        (audit ? '<span class="audit-pill ' + (audit.summary.errors ? 'is-error' : audit.summary.warnings ? 'is-warn' : 'is-ok') + '">' +
          (audit.summary.errors ? '发现 ' + audit.summary.errors + ' 项错误' : audit.summary.warnings ? '核查通过 · ' + audit.summary.warnings + ' 项提示' : '关系核查通过') + '</span>' : '') +
        '<button type="button" class="btn" data-act="audit-graph">核查并规范化</button>' +
        '<button type="button" class="btn btn-primary" data-act="add-relation">' + ico('plus') + '添加关系</button>' +
      '</div>';

    let body = '';
    if (relMode === 'list' || !audit) {
      body = '<div class="list-card"><div class="rel-list">' + (list.length ? list.map((r) =>
        '<div class="rel-item">' +
          '<div class="rel-item-main">' +
            '<span class="rel-item-names">' + esc(nameOf(r.from)) + '<span class="rel-arrow">' + (r.type === 'PARENT_CHILD' ? '→' : '↔') + '</span>' + esc(nameOf(r.to)) + '</span>' +
            '<span class="rel-item-meta">' + esc([r.startDate, r.endDate].filter(Boolean).join(' – ') || '日期未详') + (r.place ? ' · ' + esc(r.place) : '') + (r.note ? ' · ' + esc(r.note) : '') + '</span>' +
          '</div>' +
          '<span class="chip chip-soft">' + esc(relTypeText(r)) + '</span>' +
          '<button type="button" class="icon-action icon-action-danger" data-act="del-relation" data-id="' + esc(r.id) + '" title="移除关系" aria-label="移除关系">' + ico('trash') + '</button>' +
        '</div>').join('') : '<div class="empty-list"><h3>暂无关系记录</h3><p>点击「添加关系」建立父母子女或配偶连线。</p></div>') + '</div></div>';
      $('#view-relations').innerHTML = '<div class="page">' + bar + body + '</div>';
      return;
    }

    const idx = audit.model.index;
    const gens = Array.from(audit.generations.keys()).sort((a, b) => a - b);
    const blocks = gens.map((d) => {
      const members = audit.generations.get(d);
      const fams = audit.model.units.filter((u) => members.indexOf(u.parents[0]) >= 0);
      const famHtml = fams.map((u) => {
        const s = FU.relationSummary(u, idx);
        const kids = u.children.map((cid, i) => {
          const p = idx.persons.get(cid);
          const rk = BR ? BR.of(p) : '';
          return '<li class="kid">' +
            '<span class="kid-order">' + (i + 1) + '</span>' +
            '<button type="button" class="kid-name" data-act="jump-person" data-id="' + esc(cid) + '">' + esc(p.name || '未命名') + '</button>' +
            '<span class="kid-meta">' + esc(BD ? BD.format(p) : (p.birthYear == null ? '年份未详' : p.birthYear)) + (rk ? ' · ' + esc(rk) : '') + '</span>' +
          '</li>';
        }).join('');
        const typeLabel = u.kind === 'couple' ? '夫妻家庭组' : u.kind === 'unregistered' ? '双亲待核组' : '单亲家庭组';
        return '<div class="family-card">' +
          '<div class="family-card-head">' +
            '<div class="family-card-title">' +
              '<span class="family-type">' + typeLabel + '</span>' +
              '<strong>' + esc(s.unionText) + '</strong>' +
              (u.union && u.union.subtype ? '<span class="chip chip-soft">' + esc(relTypeText(u.union)) + '</span>' : '') +
              (u.note ? '<span class="family-note">' + esc(u.note) + '</span>' : '') +
            '</div>' +
            '<span class="family-count">子女 ' + s.childCount + ' 人</span>' +
          '</div>' +
          '<div class="family-kids-label">子女组 · 按出生顺序，父母双方共同指向</div>' +
          (kids ? '<ol class="kids">' + kids + '</ol>' : '<div class="family-empty">该家庭组暂无子女</div>') +
        '</div>';
      }).join('');
      return '<section class="gen-block">' +
        '<div class="gen-head"><span class="gen-badge">第 ' + (d + 1) + ' 代</span><span class="gen-members">' + esc(members.map((id) => nameOf(id)).join('、')) + '</span></div>' +
        '<div class="gen-body">' + (famHtml || '<div class="family-empty">本代成员尚未登记家庭组</div>') + '</div>' +
      '</section>';
    }).join('');

    const issueHtml = audit.issues.length
      ? '<details class="audit-details"><summary>查看核查明细：' + audit.summary.errors + ' 项错误 · ' + audit.summary.warnings + ' 项提示</summary><div class="audit-list">' +
        audit.issues.map((it) => '<div class="audit-row"><span class="chip ' + (it.level === 'error' ? 'chip-danger' : 'chip-warn') + '">' + esc(it.type) + '</span><span>' + esc(it.detail) + '</span></div>').join('') +
        '</div></details>'
      : '<div class="notice notice-ok">' + ico('check') + '<span>关系核查通过：无重复关系、无辈分循环、无家庭组归属冲突。</span></div>';

    const standard = (K.TERM_STANDARD || []).map((t) =>
      '<span class="standard-term"><strong>' + esc(t.level) + '</strong>' + esc(t.terms) + '</span>').join('');

    $('#view-relations').innerHTML =
      '<div class="page">' + bar +
        (graphAuditNotice ? '<div class="notice notice-info">' + ico('info') + '<span>' + esc(graphAuditNotice) + '</span></div>' : '') +
        issueHtml +
        '<div class="standard-card"><div class="standard-card-title">规范称谓层级 <span>世代 → 血亲 → 姻亲</span></div><div class="standard-terms">' + standard + '</div></div>' +
        (blocks || '<div class="empty-list"><h3>暂无成员</h3></div>') +
      '</div>';
  }

  function auditAndNormalize() {
    const FU = global.FamilyUnits;
    if (!FU) return;
    const before = FU.audit(state);
    const res = FU.normalize(state, { repairJoint: true });
    const toDelete = before.model.duplicates.concat(before.model.dangling).map((r) => r.id);
    const origIds = new Set(state.relations.map((r) => r.id));
    const toPut = res.state.relations.filter((r) => !origIds.has(r.id));
    DB.commitBatch({ relationsToDelete: toDelete, relationsToPut: toPut, revision: '关系核查与规范化', revisionAction: '关系核查与规范化' })
      .then(() => refresh({ keepInspector: false }))
      .then(() => {
        graphAuditNotice = '关系核查完成：' + (res.log.length ? res.log.join('；') : '未发现重复关系或错误归属，家庭组结构保持规范') +
          '。当前共 ' + before.summary.families + ' 个家庭组、' + before.summary.relations + ' 条有效关系。';
        renderRelations();
        toast('关系核查完成');
      })
      .catch((err) => toast('核查失败：' + (err && err.message ? err.message : '未知错误')));
  }

  function askDeleteRelation(id) {
    const rel = state.relations.find((r) => r.id === id);
    if (!rel) return;
    const title = rel.type === 'UNION'
      ? nameOf(rel.from) + ' 与 ' + nameOf(rel.to) + ' 的配偶关系'
      : nameOf(rel.from) + ' → ' + nameOf(rel.to) + ' 的亲子关系';
    global.FamilyEditors.openConfirm({
      eyebrow: '移除关系',
      title: '移除这条关系记录？',
      message: '成员资料不会被删除，仅解除双方之间的这条连线。',
      bodyHtml: '<div class="confirm-route"><span class="chip chip-warn">' + esc(title) + ' · ' + esc(relTypeText(rel)) + '</span></div>',
      confirmLabel: '确认移除',
      onConfirm: () => {
        DB.deleteRelation(id)
          .then(() => DB.appendRevision('删除关系', title))
          .then(() => refresh({ keepInspector: false }))
          .then(() => toast('关系已移除'));
      }
    });
  }

  // ============================================================
  // 称谓查询
  // ============================================================
  function pathChain(res) {
    if (!res || !res.path) return '';
    if (!res.path.length) return '<div class="path-chain"><span class="path-step">本人</span></div>';
    return '<div class="path-chain">' + res.path.map((s, i) => {
      const label = s.kind === 'UP' ? '父母' : s.kind === 'DOWN' ? '子女' : '配偶';
      return (i ? '<span class="path-arrow">→</span>' : '') +
        '<span class="path-step">' + esc(nameOf(s.from)) + '<small>' + label + '</small>' + esc(nameOf(s.to)) + '</span>';
    }).join('') + '</div>';
  }

  function renderQuery() {
    const ids = new Set(state.persons.map((p) => p.id));
    if (!queryA || !ids.has(queryA)) queryA = selectedId && ids.has(selectedId) ? selectedId : (state.persons[0] ? state.persons[0].id : null);
    if (!queryB || !ids.has(queryB)) queryB = (state.persons.find((p) => p.id !== queryA) || {}).id || queryA;
    const idx = K.buildIndex(state);
    const ancMap = queryA ? K.ancestors(idx, queryA) : new Map();
    const descMap = queryA ? K.descendants(idx, queryA) : new Map();
    const anc = Array.from(ancMap.entries());
    const desc = Array.from(descMap.entries());
    const common = (queryA && queryB) ? K.commonAncestors(idx, queryA, queryB) : [];

    const resultHtml = queryResult
      ? '<div class="result-card">' +
          '<div class="result-label">' + esc(nameOf(queryResult.a)) + ' <span>与</span> ' + esc(nameOf(queryResult.b)) + ' 的称谓</div>' +
          '<div class="result-term">' + esc(queryResult.result.term) + '</div>' +
          (queryResult.result.note ? '<div class="result-note">' + esc(queryResult.result.note) + '</div>' : '') +
          (queryResult.result.path !== null ? pathChain(queryResult.result) : '') +
        '</div>'
      : '';

    $('#view-query').innerHTML =
      '<div class="page page-narrow">' +
        '<div class="panel">' +
          '<div class="panel-head"><div><h2 class="panel-title">两人称谓推算</h2><p class="panel-sub">基于已登记的最短亲属路径计算；复杂姻亲关系建议结合家族资料人工核对。</p></div></div>' +
          '<div class="query-grid">' +
            '<div class="field"><label for="query-a">成员 A <span class="label-opt">视角</span></label><select id="query-a">' + personOptions(queryA, true) + '</select></div>' +
            '<button type="button" class="swap-btn" data-act="swap-query" title="交换方向" aria-label="交换方向">' + ico('swap') + '</button>' +
            '<div class="field"><label for="query-b">成员 B <span class="label-opt">推算对象</span></label><select id="query-b">' + personOptions(queryB, true) + '</select></div>' +
          '</div>' +
          '<div class="query-actions"><button type="button" class="btn btn-primary btn-lg" data-act="run-query">' + ico('search') + '推算称谓与路径</button></div>' +
          (resultHtml ? resultHtml : '<div class="query-placeholder">选择两位成员并点击「推算称谓与路径」查看结果</div>') +
        '</div>' +
        '<div class="grid grid-2">' +
          '<div class="panel"><div class="panel-head"><h3 class="panel-title-sm">' + esc(nameOf(queryA)) + ' 的已知祖先</h3><span class="chip">' + anc.length + ' 人</span></div>' +
            '<div class="mini-list">' + (anc.length ? anc.map(([id, depth]) => '<button type="button" class="mini-row" data-act="jump-person" data-id="' + esc(id) + '"><span>' + esc(nameOf(id)) + '</span><em>上溯 ' + depth + ' 代</em></button>').join('') : '<div class="mini-empty">暂无祖先记录</div>') + '</div></div>' +
          '<div class="panel"><div class="panel-head"><h3 class="panel-title-sm">' + esc(nameOf(queryA)) + ' 的已知后代</h3><span class="chip">' + desc.length + ' 人</span></div>' +
            '<div class="mini-list">' + (desc.length ? desc.map(([id, depth]) => '<button type="button" class="mini-row" data-act="jump-person" data-id="' + esc(id) + '"><span>' + esc(nameOf(id)) + '</span><em>下延 ' + depth + ' 代</em></button>').join('') : '<div class="mini-empty">暂无后代记录</div>') + '</div></div>' +
        '</div>' +
        '<div class="panel"><div class="panel-head"><h3 class="panel-title-sm">共同祖先</h3><span class="panel-sub">按共同路径长度排序</span></div>' +
          '<div class="mini-list">' + (common.length ? common.map((c) => '<button type="button" class="mini-row" data-act="jump-person" data-id="' + esc(c.id) + '"><span>' + esc(nameOf(c.id)) + '</span><em>' + esc(nameOf(queryA)) + ' 上溯 ' + c.depthA + ' 代 · ' + esc(nameOf(queryB)) + ' 上溯 ' + c.depthB + ' 代</em></button>').join('') : '<div class="mini-empty">两位成员尚无共同祖先记录</div>') + '</div>' +
        '</div>' +
      '</div>';
  }

  // ============================================================
  // 数据与备份
  // ============================================================
  function checkCard(id, label, desc, on) {
    return '<label class="toggle-card"><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + '>' +
      '<span class="toggle-box">' + ico('check') + '</span><span class="toggle-text"><strong>' + esc(label) + '</strong><small>' + esc(desc) + '</small></span></label>';
  }

  function renderData() {
    const opts = desensPreview ? desensPreview.opts : {};
    const preview = desensPreview ? JSON.stringify(desensPreview.result.data, null, 2) : '';
    $('#view-data').innerHTML =
      '<div class="page page-narrow">' +
        (global.FamilyPublishUI ? global.FamilyPublishUI.panelHtml(state) : '') +
        '<div class="panel">' +
          '<div class="panel-head"><div><h2 class="panel-title">本地备份与导入</h2><p class="panel-sub">所有文件均通过浏览器本地下载与读取，不经过任何服务器。加密使用 Web Crypto（PBKDF2-SHA256 + AES-GCM），口令不保存。</p></div><span class="pill pill-pine">' + ico('shield') + '不联网</span></div>' +
          '<div class="backup-grid">' +
            '<button type="button" class="backup-tile" data-act="export-json">' + ico('download') + '<strong>导出完整 JSON</strong><span>包含全部成员、关系与设置</span></button>' +
            '<button type="button" class="backup-tile" data-act="export-encrypted">' + ico('lock') + '<strong>导出加密备份</strong><span>以口令加密，适合离线保存</span></button>' +
            '<button type="button" class="backup-tile" data-act="export-gedcom">' + ico('file') + '<strong>导出 GEDCOM 7.0</strong><span>可与其他家谱软件互通</span></button>' +
            '<button type="button" class="backup-tile" data-act="import-file">' + ico('upload') + '<strong>导入本地文件</strong><span>支持 JSON、加密备份与 GEDCOM</span></button>' +
          '</div>' +
          '<input type="file" id="import-input" accept=".json,.ged,.gedcom,.txt" hidden>' +
          '<div class="data-tools-row">' +
            '<button type="button" class="link-btn" data-act="open-export">' + ico('image') + '导出家族图谱图片</button>' +
            '<button type="button" class="link-btn" data-act="open-mindmap">' + ico('layers') + '打开层级结构录入</button>' +
          '</div>' +
        '</div>' +

        '<div class="panel">' +
          '<div class="panel-head"><div><h2 class="panel-title">脱敏与外传闸门</h2><p class="panel-sub">除你主动点击「保存并发布」外，本应用<strong>不会向任何服务器发送数据</strong>。若需把数据交给他人或外部服务，请先生成脱敏副本、逐字段核对并明确确认。</p></div><span class="pill pill-warn">默认关闭</span></div>' +
          '<div class="toggle-grid">' +
            checkCard('ds-names', '姓名替换为编号', '以「成员001」形式替代真实姓名', opts.names !== false) +
            checkCard('ds-dates', '年份归整至年代', '清除月、日并将年份按十年取整', opts.dates !== false) +
            checkCard('ds-places', '清除籍贯与地点', '移除出生地、逝世地与关系地点', opts.places !== false) +
            checkCard('ds-notes', '清除生平与备注', '移除生平、考据备注与来源信息', opts.notes !== false) +
            checkCard('ds-ranks', '清除子女排行标识', '移除长子、次女等排行标注', opts.ranks !== false) +
            checkCard('ds-photos', '清除成员照片', '不导出任何照片数据', opts.photos !== false) +
          '</div>' +
          '<div class="panel-actions"><button type="button" class="btn" data-act="make-preview">生成脱敏预览</button></div>' +
          (preview ? '<div class="desens-preview">' +
            '<div class="desens-meta">已处理字段：' + esc(desensPreview.result.report.fieldsChanged.join('、') || '无') + ' · 共 ' + desensPreview.result.report.personCount + ' 位成员、' + desensPreview.result.report.relationCount + ' 条关系</div>' +
            '<pre class="code">' + esc(preview.slice(0, 6000)) + (preview.length > 6000 ? '\n…（预览仅显示前 6000 字符，下载包含全部内容）' : '') + '</pre>' +
            '<label class="check-row confirm-check"><input type="checkbox" id="ds-confirm"><span>我已核对脱敏预览，确认可导出脱敏副本用于后续传输</span></label>' +
            '<div class="panel-actions"><button type="button" class="btn btn-primary" data-act="download-desens">确认并下载脱敏副本</button></div>' +
          '</div>' : '') +
        '</div>' +

        '<div class="panel panel-privacy">' +
          '<div class="panel-head"><div><h2 class="panel-title">隐私与本地数据管理</h2><p class="panel-sub">内容安全策略仅在你主动点击「保存并发布」时允许访问 api.github.com，未引用 CDN、字体、统计或第三方脚本。数据存于当前浏览器的 IndexedDB（库名 family-tree-local）；发布用的仓库配置、令牌与访问密码存于本机 localStorage。在线固定链接上的真实家谱始终以 AES-GCM 密文保存在仓库，未登录无法查看。清除浏览器站点数据会删除本地族谱与发布设置，请定期导出备份。</p></div></div>' +
          '<div class="panel-actions">' +
            '<button type="button" class="btn btn-danger-soft" data-act="clear-all">' + ico('trash') + '清空本地数据</button>' +
            '<button type="button" class="btn" data-act="restore-sample">恢复脱敏样例</button>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  // ============================================================
  // 成员详情弹窗
  // ============================================================
  function openPersonDetail(id) {
    const p = state.persons.find((x) => x.id === id);
    if (!p) return;
    const idx = K.buildIndex(state);
    const rank = BR ? BR.of(p) : '';
    const conf = { certain: '确定', probable: '较可能', uncertain: '待考' }[p.confidence || 'certain'] || '确定';
    const chipList = (title, ids) => {
      if (!ids.length) return '';
      return '<div class="detail-group"><div class="detail-group-title">' + title + '<em>' + ids.length + '</em></div><div class="detail-chips">' +
        ids.map((rid) => '<button type="button" class="insp-chip" data-act="jump-person" data-id="' + esc(rid) + '">' + avatarHtml(state.persons.find((x) => x.id === rid), 'mini-avatar-xs') + '<span>' + esc(nameOf(rid)) + '</span></button>').join('') + '</div></div>';
    };
    openModal(
      '<div class="modal-head"><div class="modal-head-text"><span class="modal-eyebrow">成员档案</span><h2>' + esc(p.name || '未命名') + '</h2>' +
        '<p class="modal-sub">' + esc(genderText(p.gender)) + (rank ? ' · ' + esc(rank) : '') + ' · ' + esc(years(p)) + '</p></div>' +
        '<button type="button" class="icon-btn" data-act="close-modal" aria-label="关闭">' + ico('close') + '</button></div>' +
      '<div class="modal-body">' +
        '<div class="detail-hero">' +
          '<div class="detail-avatar' + (p.photo ? ' has-photo' : '') + '">' + (p.photo ? '<img src="' + esc(p.photo) + '" alt="">' : esc(firstChar(p.name))) + '</div>' +
          '<div class="detail-hero-info">' +
            '<div class="detail-tags">' + (rank ? '<span class="chip chip-rank">' + esc(rank) + '</span>' : '') + '<span class="chip">' + esc(conf) + '</span>' + (p.courtesyName ? '<span class="chip">' + esc(p.courtesyName) + '</span>' : '') + '</div>' +
            '<p class="detail-line">' + (p.birthYear != null ? '生于 ' + esc(BD ? BD.format(p) : p.birthYear + '年') : '出生日期未详') + (p.birthPlace ? ' · ' + esc(p.birthPlace) : '') + '</p>' +
            '<p class="detail-line">' + (p.deathYear != null ? '卒于 ' + p.deathYear + ' 年' + (p.deathPlace ? ' · ' + esc(p.deathPlace) : '') : '在世或逝世年份未填') + '</p>' +
          '</div>' +
        '</div>' +
        '<div class="detail-facts">' +
          '<div class="fact"><span>出生日期</span><strong>' + esc(p.birthYear != null ? (BD ? BD.format(p) : p.birthYear + '年') : '未填写') + '</strong></div>' +
          '<div class="fact"><span>逝世年份</span><strong>' + esc(p.deathYear != null ? p.deathYear + ' 年' : '—') + '</strong></div>' +
          '<div class="fact"><span>出生地</span><strong>' + esc(p.birthPlace || '—') + '</strong></div>' +
          '<div class="fact"><span>职业 / 身份</span><strong>' + esc(p.occupation || '—') + '</strong></div>' +
        '</div>' +
        (p.bio ? '<div class="detail-block"><div class="detail-block-title">生平</div><p>' + esc(p.bio) + '</p></div>' : '') +
        (p.note ? '<div class="detail-block"><div class="detail-block-title">备注</div><p>' + esc(p.note) + '</p></div>' : '') +
        chipList('父母', K.parents(idx, id)) + chipList('配偶', K.spouses(idx, id)) + chipList('子女', K.children(idx, id)) + chipList('兄弟姐妹', K.siblings(idx, id)) +
      '</div>' +
      '<div class="modal-foot"><button type="button" class="btn btn-danger-soft" data-act="delete-person" data-id="' + esc(id) + '">' + ico('trash') + '删除</button><span class="foot-spacer"></span>' +
        '<button type="button" class="btn btn-ghost" data-act="close-modal">关闭</button>' +
        '<button type="button" class="btn" data-act="set-tree-root" data-id="' + esc(id) + '">' + ico('tree') + '设为世系中心</button>' +
        '<button type="button" class="btn btn-primary" data-act="edit-person" data-id="' + esc(id) + '">' + ico('edit') + '编辑资料</button></div>'
    , 'modal-member');
  }

  // ============================================================
  // 全局搜索
  // ============================================================
  function hideSearchResults() {
    const box = $('#global-search-results');
    if (box) { box.hidden = true; box.innerHTML = ''; }
  }

  function renderSearchResults(q) {
    const box = $('#global-search-results');
    if (!box) return;
    const query = String(q || '').trim();
    if (!query) { hideSearchResults(); return; }
    const hits = K.search(state, query, {}).slice(0, 8);
    box.hidden = false;
    if (!hits.length) {
      box.innerHTML = '<div class="gs-empty">未找到匹配「' + esc(query) + '」的成员</div>';
      return;
    }
    box.innerHTML = hits.map((p) => {
      const rk = BR ? BR.of(p) : '';
      return '<button type="button" class="gs-item" data-act="pick-person" data-id="' + esc(p.id) + '">' +
        avatarHtml(p, 'mini-avatar-sm') +
        '<span class="gs-item-text"><strong>' + esc(p.name || '未命名') + '</strong><small>' + esc(genderText(p.gender)) + ' · ' + esc(years(p)) + (rk ? ' · ' + esc(rk) : '') + '</small></span>' +
        ico('arrowRight') +
      '</button>';
    }).join('');
  }

  // ============================================================
  // 导入导出
  // ============================================================
  function askImportConfirm(data) {
    global.FamilyEditors.openConfirm({
      eyebrow: '导入本地文件',
      title: '确认导入并覆盖本机数据？',
      message: '导入将替换当前本机全部族谱数据，建议先导出备份。',
      bodyHtml: '<div class="import-summary"><div><b>' + data.persons.length + '</b><span>位成员</span></div><div><b>' + data.relations.length + '</b><span>条关系</span></div></div>',
      confirmLabel: '覆盖导入',
      onConfirm: () => {
        const keepTitle = state.settings && state.settings.treeTitle ? state.settings.treeTitle : '';
        DB.replaceAll(Object.assign({}, data, { settings: { seeded: true, isSample: false, gateConfirmed: false, treeTitle: keepTitle } }))
          .then(() => DB.appendRevision('导入数据', data.persons.length + ' 位成员'))
          .then(() => { selectedId = null; rootId = null; queryResult = null; firstLoad = true; return refresh({}); })
          .then(() => toast('导入完成，共 ' + data.persons.length + ' 位成员'))
          .catch((err) => toast('导入失败：' + (err && err.message ? err.message : '未知错误')));
      }
    });
  }

  async function handleImport(file) {
    if (!file) return;
    let trimmed = '';
    try { trimmed = (await file.text()).trim(); } catch (e) { toast('读取文件失败'); return; }
    if (!trimmed) { toast('文件内容为空'); return; }
    if (trimmed.charAt(0) === '{') {
      let parsed = null;
      try { parsed = JSON.parse(trimmed); } catch (e) { toast('导入失败：文件格式不正确'); return; }
      if (parsed && parsed.alg === 'PBKDF2-SHA256+AES-GCM') {
        global.FamilyEditors.openPassphrase({
          eyebrow: '加密备份', title: '输入解密口令', desc: '该文件为加密备份，请输入导出时设置的口令。',
          inputLabel: '解密口令', confirmLabel: '解密并继续', closeOnSuccess: false,
          onSubmit: async (pass) => {
            const plain = await IO.decryptText(trimmed, pass);
            const data = IO.fromJsonBackup(plain);
            global.FamilyEditors.closeModal();
            askImportConfirm(data);
          }
        });
        return;
      }
      try { askImportConfirm(IO.fromJsonBackup(trimmed)); } catch (e) { toast('导入失败：' + e.message); }
      return;
    }
    try { askImportConfirm(IO.fromGedcom(trimmed)); } catch (e) { toast('导入失败：' + e.message); }
  }

  // ============================================================
  // 事件：点击
  // ============================================================
  function handleAction(act, el, ev) {
    const id = el.dataset.id;
    // 保存 / 保存并发布 / 发布设置等动作由发布模块处理
    if (global.FamilyPublishUI && (act === 'save-local' || act === 'save-and-publish' || act.indexOf('pub-') === 0)) {
      global.FamilyPublishUI.handleAction(act, el, ev);
      return;
    }
    switch (act) {
      case 'online-logout':
        if (global.FamilyOnline) global.FamilyOnline.logout();
        break;
      case 'add-person': closeModal(); global.FamilyEditors.openPersonForm(); break;
      case 'edit-person': closeModal(); global.FamilyEditors.openPersonForm(id); break;
      case 'delete-person': global.FamilyEditors.openDeletePerson(id); break;
      case 'quick-add-menu': global.FamilyEditors.openRelChooser(id); break;
      case 'quick-add': global.FamilyEditors.openQuickAdd(el.dataset.rel || 'child', id); break;
      case 'supplement-person': closeModal(); global.FamilyEditors.openSupplement(id); break;
      case 'manage-relations': closeModal(); global.FamilyEditors.openRelations(id); break;
      case 'detail-person': openPersonDetail(id); break;
      case 'close-modal': closeModal(); break;
      case 'close-inspector': closeInspector(); break;
      case 'jump-person': closeModal(); focusPerson(id); break;
      case 'pick-person': {
        const inp = $('#global-search');
        if (inp) inp.value = '';
        hideSearchResults();
        closeModal();
        focusPerson(id);
        break;
      }
      case 'set-tree-root':
        closeModal();
        setTreeCenter(id, { inspector: 'open' });
        break;
      case 'open-export':
        closeModal();
        global.FamilyTreeExport.openDialog({
          getState: () => state,
          getRootId: () => rootId,
          getTreeOpts: () => treeOpts,
          toast: toast,
          saveTitle: (title) => {
            state.settings = Object.assign({}, state.settings, { treeTitle: title });
            DB.setSetting('settings', state.settings).catch(() => {});
            if (global.FamilyDocs && global.FamilyDocs.renameActive) global.FamilyDocs.renameActive(title).catch(() => {});
          }
        });
        break;
      case 'open-mindmap':
        closeModal();
        if (!global.MindMap) break;
        global.MindMap.open(state, (report) => refresh({ keepInspector: false }).then(() => toast('已同步：新增成员 ' + report.addedPersons + '、更新 ' + report.updatedPersons + '、新增关系 ' + report.addedRelations + (report.deletedRelations ? '、删除关系 ' + report.deletedRelations : ''))));
        break;
      case 'rel-mode': relMode = el.dataset.mode === 'list' ? 'list' : 'groups'; renderRelations(); break;
      case 'toggle-extended': {
        const anyVisible = !!(treeInfo && treeInfo.extStats && treeInfo.extStats.visible > 0);
        if (anyVisible) {
          applyExtBranches([]);
          toast('已隐藏全部扩展亲属分支，仅保留主线成员与层级');
        } else {
          applyExtBranches(extBranchIds());
          toast('已显示全部扩展亲属分支（完整卡片与关系）');
        }
        break;
      }
      case 'toggle-ext-branch':
        toggleExtBranch(el.dataset.branch || '');
        break;
      case 'audit-graph': auditAndNormalize(); break;
      case 'add-relation': closeModal(); global.FamilyEditors.openAddRelation(selectedId || undefined); break;
      case 'del-relation': askDeleteRelation(id); break;
      case 'swap-query': {
        const tmp = queryA; queryA = queryB; queryB = tmp; queryResult = null; renderQuery();
        break;
      }
      case 'run-query': {
        const a = $('#query-a') ? $('#query-a').value : '';
        const b = $('#query-b') ? $('#query-b').value : '';
        if (!a || !b) { toast('请选择两位成员'); break; }
        queryA = a; queryB = b;
        queryResult = { a: a, b: b, result: K.term(K.buildIndex(state), a, b) };
        renderQuery();
        break;
      }
      case 'export-json': {
        const base = docBaseName();
        download(base + '-完整备份-' + dateStr() + '.json', IO.toJsonBackup(state), 'application/json;charset=utf-8');
        toast('已导出「' + (global.FamilyDocs ? global.FamilyDocs.activeName() || '当前文档' : '家谱') + '」的完整备份');
        break;
      }
      case 'export-gedcom': {
        const base = docBaseName();
        download(base + '-' + dateStr() + '.ged', IO.toGedcom(state), 'text/plain;charset=utf-8');
        toast('已导出 GEDCOM 7.0（当前文档）');
        break;
      }
      case 'export-encrypted':
        global.FamilyEditors.openPassphrase({
          eyebrow: '加密备份', title: '设置加密口令', desc: '口令用于 AES-GCM 加密，请妥善保存；遗失后无法找回。', needConfirm: true,
          inputLabel: '设置口令（至少 4 位）', placeholder: '请输入口令', confirmLabel: '加密并导出',
          onSubmit: async (pass) => {
            const enc = await IO.encryptText(IO.toJsonBackup(state), pass);
            download(docBaseName() + '-加密备份-' + dateStr() + '.json', enc, 'application/json;charset=utf-8');
            toast('已导出当前文档的加密备份');
          }
        });
        break;
      case 'import-file': {
        const inp = $('#import-input');
        if (inp) inp.click();
        break;
      }
      case 'make-preview': {
        const opts = {
          names: $('#ds-names').checked, dates: $('#ds-dates').checked,
          places: $('#ds-places').checked, notes: $('#ds-notes').checked,
          ranks: $('#ds-ranks').checked, photos: $('#ds-photos').checked
        };
        desensPreview = { opts: opts, result: IO.desensitize(state, opts) };
        const sc = $('#view-data') ? $('#view-data').scrollTop : 0;
        renderData();
        setTimeout(() => { const v = $('#view-data'); if (v) v.scrollTop = sc; }, 0);
        break;
      }
      case 'download-desens':
        if (!desensPreview) { toast('请先生成脱敏预览'); break; }
        if (!$('#ds-confirm') || !$('#ds-confirm').checked) { toast('请先勾选确认已完成脱敏核对'); break; }
        download('家谱脱敏副本-' + dateStr() + '.json', JSON.stringify(desensPreview.result.data, null, 2), 'application/json;charset=utf-8');
        DB.setSetting('gateConfirmed', true).catch(() => {});
        toast('脱敏副本已下载；本应用不执行上传');
        break;
      case 'clear-all':
        global.FamilyEditors.openConfirm({
          eyebrow: '清空数据', title: '清空当前文档的全部内容？',
          message: '将删除当前文档中的全部成员、关系与照片，此操作不可撤销；其他家谱文档不受影响。建议先导出备份。',
          confirmLabel: '确认清空', danger: true,
          onConfirm: () => {
            DB.replaceAll({ persons: [], relations: [], sources: [], settings: { seeded: true, isSample: false, gateConfirmed: false, treeTitle: global.FamilyDocs ? global.FamilyDocs.activeName() : '我的家谱' } })
              .then(() => DB.appendRevision('清空数据', ''))
              .then(() => { selectedId = null; rootId = null; desensPreview = null; queryResult = null; firstLoad = true; return refresh({}); })
              .then(() => toast('当前文档内容已清空'));
          }
        });
        break;
      case 'restore-sample': {
        const doRestore = () => {
          selectedId = null; rootId = null; firstLoad = true;
          DB.seedIfEmpty(true).then(() => refresh({})).then(() => toast('已载入示例家谱'));
        };
        if (!state.persons.length) { doRestore(); break; }
        global.FamilyEditors.openConfirm({
          eyebrow: '载入示例', title: '用示例家谱替换当前文档？',
          message: '当前文档的本地数据将被脱敏样例数据替换，其他家谱文档不受影响；建议先导出备份。',
          confirmLabel: '载入示例', danger: true,
          onConfirm: doRestore
        });
        break;
      }
      default: break;
    }
  }

  document.addEventListener('click', (ev) => {
    const viewEl = ev.target.closest('.nav-link[data-view], .bnav[data-view]');
    if (viewEl) { ev.preventDefault(); setView(viewEl.dataset.view); return; }

    const zoomBtn = ev.target.closest('[data-tree-zoom]');
    if (zoomBtn) {
      ev.preventDefault();
      const z = zoomBtn.dataset.treeZoom;
      if (!global.FamilyTreeCanvas) return;
      if (z === 'in') global.FamilyTreeCanvas.zoomBy(1.18);
      else if (z === 'out') global.FamilyTreeCanvas.zoomBy(1 / 1.18);
      else global.FamilyTreeCanvas.fit();
      return;
    }

    const actEl = ev.target.closest('[data-act]');
    if (actEl) {
      if (actEl.tagName === 'A') ev.preventDefault();
      handleAction(actEl.dataset.act, actEl, ev);
      return;
    }

    const card = ev.target.closest('.ft-card');
    if (card) { selectPerson(card.dataset.personId); return; }

    if (ev.target.classList && ev.target.classList.contains('modal-backdrop')) {
      global.FamilyEditors.closeModal();
      return;
    }
    if (!ev.target.closest('.global-search')) hideSearchResults();
  });

  // ============================================================
  // 事件：变更 / 输入 / 键盘
  // ============================================================
  document.addEventListener('change', (ev) => {
    const el = ev.target;
    const id = el.id || '';
    if (id === 'tree-root') {
      setTreeCenter(el.value, { inspector: 'close' });
    } else if (id === 'tree-up') { treeOpts.up = Number(el.value); treeLayoutKey = ''; forceFit = true; renderTree(); }
    else if (id === 'tree-down') { treeOpts.down = Number(el.value); treeLayoutKey = ''; forceFit = true; renderTree(); }
    else if (id === 'tree-spouses') { treeOpts.showSpouses = el.checked; treeLayoutKey = ''; forceFit = true; renderTree(); }
    else if (id === 'tree-extended') {
      if (el.checked) applyExtBranches(extBranchIds());
      else applyExtBranches([]);
    }
    else if (id === 'tree-classify') { treeOpts.classifyBy = el.value; renderTree(); }
    else if (id === 'persons-gender') { personFilters.gender = el.value; updatePersonsList(); }
    else if (id === 'persons-rank') { personFilters.rank = el.value; updatePersonsList(); }
    else if (id === 'persons-photo') { personFilters.photo = el.checked; updatePersonsList(); }
    else if (id === 'rel-filter') { relFilter = el.value; renderRelations(); }
    else if (id === 'import-input') {
      const f = el.files && el.files[0];
      el.value = '';
      if (f) handleImport(f);
    } else if (id === 'query-a') { queryA = el.value; queryResult = null; renderQuery(); }
    else if (id === 'query-b') { queryB = el.value; queryResult = null; renderQuery(); }
  });

  document.addEventListener('input', (ev) => {
    const el = ev.target;
    if (el.id === 'persons-q') {
      personFilters.q = el.value;
      updatePersonsList();
      const q = $('#persons-q');
      if (q) { q.focus(); const pos = q.selectionStart; try { q.setSelectionRange(pos, pos); } catch (e) {} }
    } else if (el.id === 'global-search') {
      renderSearchResults(el.value);
    }
  });

  document.addEventListener('keydown', (ev) => {
    const t = ev.target;
    if (ev.key === 'Escape') {
      const modal = $('#modal-root');
      if (modal && modal.innerHTML.trim()) { global.FamilyEditors.closeModal(); return; }
      if (!$('#global-search-results').hidden) { hideSearchResults(); return; }
      if (inspectorOpen && selectedId) { inspectorOpen = false; refreshInspector(); return; }
    }
    if ((ev.ctrlKey || ev.metaKey) && (ev.key === 'k' || ev.key === 'K')) {
      ev.preventDefault();
      const inp = $('#global-search');
      if (inp) { inp.focus(); inp.select(); }
      return;
    }
    if (ev.key === 'Enter' && t && t.id === 'global-search') {
      const first = $('#global-search-results .gs-item');
      if (first) { ev.preventDefault(); first.click(); }
      return;
    }
    if ((ev.key === 'Enter' || ev.key === ' ') && t && t.classList && t.classList.contains('ft-card')) {
      ev.preventDefault();
      selectPerson(t.dataset.personId);
      return;
    }
    if (ev.key === 'Enter' && t && t.tagName === 'BUTTON') return;
  });

  // 弹窗打开时：阻止背景滚动（移动端）
  document.addEventListener('wheel', (ev) => {
    if (ev.target.closest && ev.target.closest('.modal')) ev.stopPropagation();
  }, { passive: true });

  // ============================================================
  // 启动
  // ============================================================
  function buildNav() {
    const side = $('#side-nav'), tools = $('#side-tools'), bottom = $('#bottom-nav');
    if (side) {
      side.innerHTML = NAV.map((n) =>
        '<button type="button" class="nav-link" data-view="' + n.id + '">' + ico(n.icon) +
        '<span class="nav-label">' + n.label + '</span>' +
        (n.id === 'persons' ? '<span class="nav-count" data-count="persons">0</span>' : '') + '</button>').join('');
    }
    if (tools) {
      tools.innerHTML =
        '<button type="button" class="nav-link nav-tool" data-act="open-mindmap">' + ico('layers') + '<span class="nav-label">层级录入</span></button>' +
        '<button type="button" class="nav-link nav-tool" data-act="open-export">' + ico('image') + '<span class="nav-label">导出图谱</span></button>' +
        '<button type="button" class="nav-link nav-tool" data-act="add-relation">' + ico('plus') + '<span class="nav-label">添加关系</span></button>';
    }
    if (bottom) {
      bottom.innerHTML = NAV.map((n) =>
        '<button type="button" class="bnav" data-view="' + n.id + '">' + ico(n.icon) + '<span>' + n.short + '</span></button>').join('');
    }
  }

  function init() {
    buildNav();
    if (global.FamilyEditors) {
      global.FamilyEditors.init({
        getState: () => state,
        getSelectedId: () => selectedId,
        refresh: refresh,
        toast: toast
      });
    }
    if (global.FamilyDocs) {
      global.FamilyDocs.init({
        getState: () => state,
        getRootId: () => rootId,
        refresh: refresh,
        toast: toast,
        openModal: openModal,
        closeModal: closeModal,
        setView: setView,
        onSwitch: async (doc) => {
          // 切换到另一文档：清空界面选择状态与查询结果，载入该文档并回到世系图继续编辑
          selectedId = null;
          rootId = readCenterPref() || (doc && doc.rootId) || null;
          treeOpts.showExtended = false; treeOpts.extOpen = [];
          firstLoad = true;
          queryResult = null; queryA = null; queryB = null;
          desensPreview = null; graphAuditNotice = '';
          relFilter = '';
          inspectorOpen = false;
          treeLayoutKey = ''; forceFit = true;
          currentView = 'tree';
          try { history.replaceState(null, '', '#tree'); } catch (e) {}
          await refresh({ rootId: rootId || undefined, resetFit: true, keepInspector: false });
        },
        onRenamed: (doc) => {
          state.settings = Object.assign({}, state.settings, { treeTitle: doc.name });
          // 同步写入工作区设置（meta.settings），保证「保存（本机）」刷新后标题仍为新名称
          try { if (global.FamilyDB && global.FamilyDB.setSetting) global.FamilyDB.setSetting('settings', state.settings).catch(() => {}); } catch (e) { /* ignore */ }
          updateChrome();
          if (currentView === 'documents') renderDocuments(); else render();
        },
        rerender: () => {
          updateChrome();
          if (currentView === 'documents') renderDocuments(); else render();
        }
      });
    }
    if (global.FamilyPublishUI) {
      global.FamilyPublishUI.init({
        getState: () => state,
        getRootId: () => rootId,
        getTreeTitle: () => (global.FamilyDocs && global.FamilyDocs.activeName()) || (state.settings && state.settings.treeTitle) || '家谱',
        getDocName: () => (global.FamilyDocs && global.FamilyDocs.activeName()) || '',
        refresh: refresh,
        toast: toast,
        openModal: openModal,
        closeModal: closeModal
      });
    }
    if (global.TreeEditor) {
      global.TreeEditor.bind({
        getState: () => state,
        getSelectedId: () => selectedId,
        refresh: refresh,
        toast: toast
      });
    }
    const hash = (location.hash || '').replace('#', '');
    if (VIEW_META[hash]) currentView = hash;

    if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
      navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
        .then((reg) => { if (reg && reg.update) reg.update().catch(() => {}); })
        .catch(() => {});
    }

    // 在线托管模式：先显示登录门，验证账号密码并解密 data/secure.json 后才加载真实数据
    if (global.FamilyOnline && global.FamilyOnline.isOnlineMode()) {
      global.FamilyOnline.boot({
        onUnlocked: async (payload) => {
          const st = (payload && payload.state) || {};
          await DB.replaceAll({
            persons: st.persons || [],
            relations: st.relations || [],
            sources: st.sources || [],
            settings: st.settings || {}
          });
          // 把解密出的线上家谱登记为一个命名文档（多文档模式下仍可新建本机其他文档）
          if (global.FamilyDocs) {
            try { await global.FamilyDocs.adoptOnline(payload || {}); } catch (e) { /* ignore */ }
          }
          treeOpts.showExtended = false; treeOpts.extOpen = [];
          firstLoad = true;
          await refresh({ rootId: (payload && payload.rootId) || null, resetFit: true });
          if (global.FamilyPublish && global.FamilyPublish.recordSynced) {
            try { global.FamilyPublish.recordSynced(state, payload || {}); } catch (e) { /* ignore */ }
          }
          if (global.FamilyPublishUI && global.FamilyPublishUI.syncChrome) global.FamilyPublishUI.syncChrome();
        }
      });
      return;
    }

    // 本机模式：先初始化多文档（首次使用会把现有数据或示例数据保存为第一个命名文档），再刷新界面
    const boot = global.FamilyDocs ? global.FamilyDocs.bootLocal() : DB.seedIfEmpty(false);
    boot.then(() => refresh({})).catch((err) => {
      if (global.console && console.error) console.error('[boot]', err);
      return DB.seedIfEmpty(false).then(() => refresh({}));
    });
  }

  // 供调试与自动化测试使用（只读引用）
  global.FamilyApp = {
    getState: () => state,
    getView: () => currentView,
    getRootId: () => rootId,
    getSelectedId: () => selectedId,
    getTreeOpts: () => Object.assign({}, treeOpts, { extOpen: (treeOpts.extOpen || []).slice() }),
    getTreeInfo: () => treeInfo,
    setCenter: (id) => setTreeCenter(id, { silent: true, inspector: 'keep' }),
    refresh: refresh,
    setView: setView,
    selectPerson: selectPerson
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window);
