(function (global) {
  'use strict';

  // ============================================================
  // 公开只读脱敏页：读取 data/published.json（或本机发布预览）并渲染只读世系图
  // 本页不包含任何编辑、删除或新增入口。
  // ============================================================
  const R = global.FamilyRender;
  const S = global.FamilyTreeStyle;
  const esc = R.esc;

  const opts = { up: 3, down: 3, showSpouses: true, showExtended: false, extOpen: [], classifyBy: 'generation' };
  const PREVIEW_KEY = 'ft.publish.preview';
  const ICON_FIT = '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3M16 21h3a2 2 0 0 0 2-2v-3"/></svg>';

  let payload = null;
  let info = null;
  let rootId = null;
  let fromPreview = false;
  let lastPayloadText = '';

  function $(id) { return global.document.getElementById(id); }

  function fmtTime(value) {
    if (!value) return '';
    const d = new Date(value);
    if (isNaN(d.getTime())) return String(value);
    const p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function readPreview() {
    try {
      const raw = global.localStorage.getItem(PREVIEW_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  function isLocalHost() {
    const host = global.location.hostname;
    return global.location.protocol === 'file:' || host === 'localhost' || host === '127.0.0.1' || host === '';
  }

  async function loadPayload() {
    if (isLocalHost()) {
      const p = readPreview();
      if (p && p.data && Array.isArray(p.data.persons)) { fromPreview = true; return p; }
    }
    const res = await global.fetch('./data/published.json', { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    if (!data || !data.data || !Array.isArray(data.data.persons)) throw new Error('数据格式不正确');
    return data;
  }

  function pickRoot(state, wanted) {
    const ids = new Set(state.persons.map(function (p) { return p.id; }));
    if (wanted && ids.has(wanted)) return wanted;
    const hasParent = new Set();
    (state.relations || []).forEach(function (r) {
      if (r.type === 'PARENT_CHILD') hasParent.add(r.to);
    });
    const roots = state.persons.filter(function (p) { return !hasParent.has(p.id); });
    return (roots[0] || state.persons[0] || {}).id || null;
  }

  function personOptions(state, selected) {
    return state.persons.map(function (p) {
      return '<option value="' + esc(p.id) + '"' + (p.id === selected ? ' selected' : '') + '>' + esc(p.name || '未命名') + '</option>';
    }).join('');
  }
  function numOptions(sel) {
    return [0, 1, 2, 3, 4, 5].map(function (n) {
      return '<option value="' + n + '"' + (sel === n ? ' selected' : '') + '>' + n + ' 代</option>';
    }).join('');
  }
  function dimOptions(sel) {
    return S.DIMENSIONS.map(function (d) {
      return '<option value="' + esc(d.id) + '"' + (d.id === sel ? ' selected' : '') + '>' + esc(d.label) + '</option>';
    }).join('');
  }

  function showState(html) {
    const main = $('pub-main');
    if (main) main.innerHTML = '<div class="pub-state">' + html + '</div>';
  }
  function showContent(html) {
    const main = $('pub-main');
    if (main) main.innerHTML = html;
  }

  function showEmpty() {
    showState(
      '<div class="pub-state-card">' +
        '<div class="pub-empty-art" aria-hidden="true">' +
          '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="16" cy="6" r="3"/><circle cx="7" cy="26" r="3"/><circle cx="25" cy="26" r="3"/><path d="M16 9v6M7 23v-3.5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2V23"/></svg>' +
        '</div>' +
        '<h2 class="pub-empty-title">尚未发布或无法读取数据</h2>' +
        '<p class="pub-empty-desc">本页需要仓库中的 <code>data/published.json</code>。请在家谱应用「数据备份 → 保存与发布」中完成设置并点击「保存并发布」，稍候片刻后刷新本页。</p>' +
        '<button type="button" class="btn btn-primary" id="pub-retry">重新载入</button>' +
      '</div>'
    );
    const btn = $('pub-retry');
    if (btn) btn.addEventListener('click', boot);
  }

  function renderHeader() {
    const title = (payload && payload.title) || '家谱';
    global.document.title = title + ' · 只读脱敏世系图';
    if ($('pub-title')) $('pub-title').textContent = title;
    if ($('pub-sub')) $('pub-sub').textContent = '只读脱敏世系图 · 由 GitHub Pages 托管';
    const badges = [];
    if (fromPreview) badges.push('<span class="pub-badge pub-badge-local">本机发布预览</span>');
    badges.push('<span class="pub-badge pub-badge-readonly">只读 · 已脱敏</span>');
    const stamp = '发布于 ' + fmtTime(payload && payload.publishedAt);
    if ($('pub-badges')) $('pub-badges').innerHTML = badges.join('');
    if ($('pub-stamp')) $('pub-stamp').textContent = stamp;
  }

  function render() {
    const state = payload.data;
    if (!state.persons.length) {
      showEmpty();
      return;
    }
    rootId = pickRoot(state, rootId || payload.rootId);
    info = S.computeTree({ persons: state.persons, relations: state.relations, sources: [] }, rootId, opts);
    if (!info) { showEmpty(); return; }
    const dim = S.DIMENSIONS.find(function (d) { return d.id === opts.classifyBy; }) || S.DIMENSIONS[0];
    const branchNow = new Set(((info.extStats && info.extStats.branches) || []).map(function (b) { return b.id; }));
    opts.extOpen = (opts.extOpen || []).filter(function (bid, i, arr) { return branchNow.has(bid) && arr.indexOf(bid) === i; });
    opts.showExtended = opts.extOpen.length > 0;
    const eBranches = (info.extStats && info.extStats.branches) || [];
    const openCount = eBranches.filter(function (b) { return b.visible; }).length;

    showContent(
      '<div class="tree-view pub-tree">' +
        '<div class="tree-bar">' +
          '<div class="tree-bar-group tree-bar-scroll">' +
            '<label class="inline-field"><span>中心</span><select id="pub-root" aria-label="中心成员">' + personOptions(state, rootId) + '</select></label>' +
            '<label class="inline-field"><span>上溯</span><select id="pub-up" aria-label="上溯代数">' + numOptions(opts.up) + '</select></label>' +
            '<label class="inline-field"><span>下延</span><select id="pub-down" aria-label="下延代数">' + numOptions(opts.down) + '</select></label>' +
            '<label class="inline-field"><span>分类</span><select id="pub-classify" aria-label="分类依据">' + dimOptions(opts.classifyBy) + '</select></label>' +
            '<label class="inline-check"><input type="checkbox" id="pub-spouses"' + (opts.showSpouses ? ' checked' : '') + '><span>含配偶</span></label>' +
            '<label class="inline-check ext-check"><input type="checkbox" id="pub-extended"' + (openCount > 0 ? ' checked' : '') + '><span>扩展亲属</span></label>' +
          '</div>' +
          '<div class="tree-bar-group tree-bar-right">' +
            '<span class="stats-pills" aria-label="族谱统计">' +
              '<span class="stat-pill"><b>' + state.persons.length + '</b> 位成员</span>' +
              '<span class="stat-pill"><b>' + info.sortedLevels.length + '</b> 个世代</span>' +
            '</span>' +
          '</div>' +
        '</div>' +
        '<div class="tree-subbar">' +
          R.renderLegend(info) +
          R.renderExtBranches(info, 'pub') +
          '<span class="tree-subhint">只读视图 · 依据：' + esc(dim.label) + ' · 点击成员可设为中心 · 拖动平移，滚轮缩放，双击适应屏幕</span>' +
        '</div>' +
        '<div class="tree-content">' +
          '<div class="ft-viewport" id="pub-viewport" tabindex="0" aria-label="脱敏世系图（只读）">' +
            '<div class="ft-seal" aria-hidden="true"><span>家</span><span>谱</span></div>' +
            '<div class="ft-world" id="pub-world" style="width:' + info.W + 'px;height:' + info.H + 'px">' +
              R.renderBands(info) +
              R.renderEdges(info) +
              R.renderGenerationLabels(info) +
              R.renderCards(info, state, null, rootId, null, true) +
            '</div>' +
            '<div class="ft-zoom" role="group" aria-label="缩放控制">' +
              '<button type="button" class="zoom-btn" data-pub-zoom="out" title="缩小" aria-label="缩小">−</button>' +
              '<span class="zoom-label" data-zoom-label>100%</span>' +
              '<button type="button" class="zoom-btn" data-pub-zoom="in" title="放大" aria-label="放大">＋</button>' +
              '<span class="zoom-sep"></span>' +
              '<button type="button" class="zoom-btn zoom-fit" data-pub-zoom="fit" title="适应屏幕" aria-label="适应屏幕">' + ICON_FIT + '</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>'
    );

    if (global.FamilyTreeCanvas) {
      const vp = $('pub-viewport');
      const world = $('pub-world');
      if (vp && world) {
        global.FamilyTreeCanvas.mount({
          viewport: vp, world: world,
          W: info.W, H: info.H,
          reset: true,
          onBackground: null
        });
      }
    }
    const extChk = $('pub-extended');
    if (extChk) extChk.indeterminate = openCount > 0 && openCount < eBranches.length;
    bindControls();
  }

  function branchIds() {
    return ((info && info.extStats && info.extStats.branches) || []).map(function (b) { return b.id; });
  }
  function applyBranches(ids) {
    const valid = new Set(branchIds());
    opts.extOpen = (ids || []).filter(function (bid, i, arr) { return valid.has(bid) && arr.indexOf(bid) === i; });
    opts.showExtended = opts.extOpen.length > 0;
    render();
  }
  function setPubRoot(id) {
    if (!id || id === rootId) return;
    rootId = id;
    opts.extOpen = [];
    opts.showExtended = false;
    render();
  }

  function bindControls() {
    const rootSel = $('pub-root');
    if (rootSel) {
      rootSel.addEventListener('change', function () { setPubRoot(rootSel.value); });
    }
    const up = $('pub-up');
    if (up) up.addEventListener('change', function () { opts.up = Number(up.value); render(); });
    const down = $('pub-down');
    if (down) down.addEventListener('change', function () { opts.down = Number(down.value); render(); });
    const cls = $('pub-classify');
    if (cls) cls.addEventListener('change', function () { opts.classifyBy = cls.value; render(); });
    const sp = $('pub-spouses');
    if (sp) sp.addEventListener('change', function () { opts.showSpouses = sp.checked; render(); });
    const ext = $('pub-extended');
    if (ext) ext.addEventListener('change', function () {
      if (ext.checked) applyBranches(branchIds()); else applyBranches([]);
    });
    const subbar = global.document.querySelector('.pub-tree .tree-subbar');
    if (subbar) {
      subbar.addEventListener('click', function (ev) {
        const br = ev.target.closest('[data-pub-branch]');
        if (br) {
          ev.preventDefault();
          const bid = br.dataset.branch;
          const open = (opts.extOpen || []).slice();
          const idx = open.indexOf(bid);
          if (idx >= 0) open.splice(idx, 1); else open.push(bid);
          applyBranches(open);
          return;
        }
        if (!ev.target.closest('[data-pub-ext]')) return;
        ev.preventDefault();
        const anyOpen = opts.extOpen && opts.extOpen.length > 0;
        applyBranches(anyOpen ? [] : branchIds());
      });
    }
    const vp = $('pub-viewport');
    if (vp) {
      vp.addEventListener('click', function (ev) {
        const btn = ev.target.closest('[data-pub-zoom]');
        if (btn) {
          ev.preventDefault();
          const z = btn.dataset.pubZoom;
          if (!global.FamilyTreeCanvas) return;
          if (z === 'in') global.FamilyTreeCanvas.zoomBy(1.18);
          else if (z === 'out') global.FamilyTreeCanvas.zoomBy(1 / 1.18);
          else global.FamilyTreeCanvas.fit();
          return;
        }
        const card = ev.target.closest('.ft-card');
        if (card && card.dataset.personId && !ev.target.closest('button')) {
          setPubRoot(card.dataset.personId);
        }
      });
    }
  }

  async function boot() {
    try {
      payload = await loadPayload();
      if (fromPreview) { try { lastPayloadText = global.localStorage.getItem(PREVIEW_KEY) || ''; } catch (e) { /* ignore */ } }
      renderHeader();
      render();
    } catch (e) {
      showEmpty();
      if ($('pub-sub')) $('pub-sub').textContent = '只读脱敏世系图';
    }
  }

  // 本机预览时，若应用在另一标签页重新发布了数据，自动同步（仅本机）
  global.addEventListener('storage', function (ev) {
    if (ev.key !== PREVIEW_KEY || !isLocalHost()) return;
    if (!ev.newValue || ev.newValue === lastPayloadText) return;
    lastPayloadText = ev.newValue;
    boot();
  });

  if (global.document.readyState === 'loading') global.document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
