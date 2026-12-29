(function (global) {
  'use strict';

  // 世系图渲染：SVG 负责family edges / 配偶连线，HTML 卡片负责成员节点与直接操作按钮。
  const BD = global.BirthDate;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function truncate(str, maxChars) {
    const s = String(str || '');
    return s.length > maxChars ? s.slice(0, Math.max(1, maxChars - 1)) + '…' : s;
  }

  function firstChar(name) {
    const s = String(name || '').trim();
    return s ? s.slice(0, 1) : '?';
  }

  function lifespan(p) {
    return BD ? BD.formatLifespan(p) : ([p.birthYear, p.deathYear].filter((x) => x != null).join('–') || '年份未详');
  }

  function genderText(g) {
    return g === 'M' ? '男' : g === 'F' ? '女' : '未详';
  }

  function catFor(info, id) {
    const S = global.FamilyTreeStyle;
    const person = info.index.persons.get(id) || {};
    return S.classify(person, {
      id,
      lv: info.levels.get(id),
      isRoot: id === info.rootId,
      isSpouseOnly: info.spouseIds.has(id),
      bloodUp: info.bloodUp,
      bloodDown: info.bloodDown
    }, info.opts.classifyBy);
  }

  // 连线：配偶线 + 家庭组共享子女支线
  function renderEdges(info) {
    const { pos, geom, index } = info;
    const { NODE_W, NODE_H, COL } = geom;
    const out = [];

    const drawnUnions = new Set();
    (info.stateRelations || []).forEach((r) => {
      if (r.type !== 'UNION') return;
      const FU = global.FamilyUnits;
      const uk = FU ? FU.keyOf(r) : [r.from, r.to].sort().join('|');
      if (drawnUnions.has(uk)) return;
      drawnUnions.add(uk);
      const a = pos.get(r.from), b = pos.get(r.to);
      if (!a || !b || Math.abs(a.y - b.y) >= 1) return;
      const left = a.x <= b.x ? a : b;
      const right = a.x <= b.x ? b : a;
      const y = left.y + NODE_H / 2;
      const gap = right.x - (left.x + NODE_W);
      if (gap <= COL - NODE_W + 6) {
        const mx = left.x + NODE_W + gap / 2;
        out.push('<path class="ft-edge ft-edge-union" d="M' + (left.x + NODE_W) + ' ' + y + ' H' + right.x + '"/>');
        out.push('<circle class="ft-edge-ring" cx="' + mx + '" cy="' + y + '" r="4.2"/>');
        out.push('<circle class="ft-edge-ring-dot" cx="' + mx + '" cy="' + y + '" r="1.7"/>');
      } else {
        const cx1 = left.x + NODE_W / 2, cx2 = right.x + NODE_W / 2;
        const topY = left.y;
        const lift = Math.min(46, 26 + gap * 0.06);
        out.push('<path class="ft-edge ft-edge-union ft-edge-arc" d="M' + cx1 + ' ' + topY + ' C' + cx1 + ' ' + (topY - lift) + ' ' + cx2 + ' ' + (topY - lift) + ' ' + cx2 + ' ' + topY + '"/>');
      }
    });

    (info.familyEdges || []).forEach((fe) => {
      const ps = fe.parents.filter((p) => pos.has(p));
      const cs = fe.children.filter((c) => pos.has(c));
      if (!ps.length || !cs.length) return;
      const pPos = ps.map((p) => pos.get(p));
      const srcY = Math.max.apply(null, pPos.map((p) => p.y + NODE_H));
      const pCenters = pPos.map((p) => p.x + NODE_W / 2);
      const xs = cs.map((c) => pos.get(c)).map((p) => p.x + NODE_W / 2);
      const cPos = cs.map((c) => pos.get(c));
      const childY = Math.min.apply(null, cPos.map((p) => p.y));
      const busY = Math.min(childY - 26, srcY + 30);
      // 同排相邻的两位父母：从夫妻中点引出一条主干；不相邻（如再婚 / 单亲）时各自引出竖线，避免从他人卡片下方穿出
      const coupleAdjacent = pPos.length === 2 &&
        Math.abs(pPos[0].y - pPos[1].y) < 1 &&
        Math.abs(pPos[0].x - pPos[1].x) <= COL + 0.5;
      const srcPoints = coupleAdjacent ? [(pPos[0].x + pPos[1].x) / 2 + NODE_W / 2] : pCenters;
      // 主干竖线 → 横向汇总母线（覆盖所有父母与子女）→ 每个子女各一条竖向支线并落到对应节点顶部
      const minX = Math.min(Math.min.apply(null, srcPoints), Math.min.apply(null, xs));
      const maxX = Math.max(Math.max.apply(null, srcPoints), Math.max.apply(null, xs));
      srcPoints.forEach((sx) => {
        out.push('<path class="ft-edge ft-edge-tree" d="M' + sx + ' ' + srcY + ' V' + busY + '"/>');
        out.push('<circle class="ft-edge-joint" cx="' + sx + '" cy="' + srcY + '" r="2.8"/>');
      });
      if (maxX - minX > 0.5) {
        out.push('<path class="ft-edge ft-edge-tree" d="M' + minX + ' ' + busY + ' H' + maxX + '"/>');
      }
      xs.forEach((cx) => {
        out.push('<path class="ft-edge ft-edge-tree" d="M' + cx + ' ' + busY + ' V' + childY + '"/>');
        out.push('<circle class="ft-edge-dot" cx="' + cx + '" cy="' + childY + '" r="2.8"/>');
      });
    });

    return '<svg class="ft-edges" xmlns="http://www.w3.org/2000/svg" width="' + info.W + '" height="' + info.H + '" viewBox="0 0 ' + info.W + ' ' + info.H + '" aria-hidden="true">' + out.join('') + '</svg>';
  }

  // 世代分层底纹：每代一条横向纸色带，帮助视觉分组（位于连线与卡片下方）
  function renderBands(info) {
    if (!info || !info.geom) return '';
    const g = info.geom;
    const out = [];
    info.sortedLevels.forEach((lv, li) => {
      const top = g.PAD_Y + li * g.ROW - 15;
      const height = g.NODE_H + 34;
      out.push('<span class="ft-band' + (li % 2 ? ' is-alt' : '') + '" aria-hidden="true" style="left:14px;top:' + top + 'px;width:' + Math.max(120, info.W - 28) + 'px;height:' + height + 'px"></span>');
    });
    return out.join('');
  }

  function renderGenerationLabels(info) {
    const S = global.FamilyTreeStyle;
    const out = [];
    info.sortedLevels.forEach((lv, li) => {
      const first = info.byLevel.get(lv)[0];
      const cat = catFor(info, first);
      const label = info.opts.classifyBy === 'generation' ? S.genLabel(lv) : ('第 ' + (lv + 1) + ' 代');
      const top = info.geom.PAD_Y + li * info.geom.ROW + info.geom.NODE_H / 2 - 11;
      out.push('<span class="ft-gen-label" style="top:' + top + 'px;--cat:' + cat.palette.color + '">' + esc(label) + '</span>');
    });
    return out.join('');
  }

  const ICON_EDIT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3z"/><path d="M13.5 6.5l3 3"/></svg>';
  const ICON_TRASH = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v5M14 11v5"/></svg>';
  const ICON_PLUS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
  const ICON_CENTER = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>';

  // plain = true 时输出只读卡片（公开脱敏页使用）：不含编辑/删除/添加按钮，不带按钮语义
  function renderCard(info, id, selectedId, rootId, flashId, plain) {
    const person = info.index.persons.get(id);
    const p = info.pos.get(id);
    if (!person || !p) return '';
    const S = global.FamilyTreeStyle;
    const BR = global.BirthRank;
    const cat = catFor(info, id);
    const pal = cat.palette;
    const G = S.genderOf ? S.genderOf(person) : { key: 'unknown', label: '未详', glyph: '', color: '#6b7872', soft: '#eef1ee', border: '#d3dad5', deep: '#58645e' };
    const isSpouse = !!(info.spouseIds && info.spouseIds.has(id) && id !== rootId);
    const isExtended = !!(info.mainIds && !info.mainIds.has(id));
    const isInlaw = !!(info.inlawIds && info.inlawIds.has(id));
    const rank = BR ? BR.of(person) : '';
    const years = lifespan(person);
    const genderLabel = G.label;
    const gCls = G.key === 'male' ? 'is-male' : G.key === 'female' ? 'is-female' : 'is-gender-unknown';
    const cls = ['ft-card', gCls];
    if (plain) cls.push('is-plain');
    if (id === rootId) cls.push('is-root');
    if (isSpouse) cls.push('is-spouse');
    if (isExtended) cls.push('is-extended');
    if (isInlaw) cls.push('is-inlaw');
    if (id === selectedId) cls.push('is-selected');
    if (flashId && id === flashId) cls.push('is-flash');
    const avatar = person.photo
      ? '<img src="' + esc(person.photo) + '" alt="">'
      : '<span>' + esc(firstChar(person.name)) + '</span>';
    const sexGlyph = (G.key === 'male' || G.key === 'female')
      ? '<span class="ft-sex" aria-hidden="true">' + G.glyph + '</span>' : '';
    const extLabel = isExtended ? '扩展亲属' : '';
    const extBranch = isExtended && info.extBranchOf ? (info.extBranchOf.get(id) || '') : '';
    const title = (person.name || '未命名') + ' · ' + genderLabel + (isSpouse ? '（配偶）' : '') + (extLabel ? '（' + extLabel + '）' : '') + ' · ' + cat.label + ' · ' + years;
    const W = info.geom.NODE_W, H = info.geom.NODE_H;
    const a11y = plain
      ? ' aria-label="' + esc(title) + '"'
      : ' role="button" tabindex="0" aria-label="' + esc(title) + '，点击查看成员资料"';
    const flag = id === rootId
      ? '<span class="ft-root-flag ft-flag ft-flag-root">中心</span>'
      : (isExtended ? '<span class="ft-flag ft-flag-ext">' + extLabel + '</span>'
        : (isSpouse ? '<span class="ft-flag ft-flag-spouse">配偶</span>' : ''));
    return '<div class="' + cls.join(' ') + '" data-person-id="' + esc(id) + '" data-gender="' + esc(G.key) + '"' +
      (isSpouse ? ' data-spouse="1"' : '') + (isExtended ? ' data-extended="' + esc(extLabel) + '" data-ext-branch="' + esc(extBranch) + '"' : '') + a11y + ' title="' + esc(title) + '"' +
      ' style="left:' + p.x + 'px;top:' + p.y + 'px;width:' + W + 'px;height:' + H + 'px;--cat:' + pal.color + ';--cat-soft:' + pal.soft + ';--cat-border:' + pal.border + ';--g:' + G.color + ';--g-soft:' + G.soft + ';--g-border:' + G.border + ';--g-deep:' + G.deep + '">' +
      '<span class="ft-card-accent" aria-hidden="true"></span>' +
      '<span class="ft-avatar' + (person.photo ? ' has-photo' : '') + '">' + avatar + sexGlyph + '</span>' +
      '<span class="ft-card-body">' +
        '<span class="ft-name-row"><span class="ft-name">' + esc(person.name || '未命名') + '</span>' +
          (rank ? '<span class="ft-rank">' + esc(rank) + '</span>' : '') + '</span>' +
        '<span class="ft-life-row"><span class="ft-life">' + esc(years) + '</span>' +
          '<span class="ft-gender ft-gender-' + G.key + '">' + (G.glyph ? G.glyph + ' ' : '') + esc(genderLabel) + '</span></span>' +
        '<span class="ft-cat-chip">' + esc(cat.label) + '</span>' +
      '</span>' +
      (plain ? '' : '<span class="ft-tools">' +
        (id === rootId ? '' : '<button type="button" class="ft-tool ft-tool-center" data-act="set-tree-root" data-id="' + esc(id) + '" title="设为世系中心" aria-label="将' + esc(person.name || '未命名') + '设为世系中心">' + ICON_CENTER + '</button>') +
        '<button type="button" class="ft-tool" data-act="edit-person" data-id="' + esc(id) + '" title="编辑资料" aria-label="编辑' + esc(person.name || '未命名') + '">' + ICON_EDIT + '</button>' +
        '<button type="button" class="ft-tool ft-tool-danger" data-act="delete-person" data-id="' + esc(id) + '" title="删除成员" aria-label="删除' + esc(person.name || '未命名') + '">' + ICON_TRASH + '</button>' +
        '<button type="button" class="ft-tool ft-tool-add" data-act="quick-add-menu" data-id="' + esc(id) + '" title="添加亲属" aria-label="为' + esc(person.name || '未命名') + '添加亲属">' + ICON_PLUS + '</button>' +
      '</span>') +
      flag +
      '</div>';
  }

  function renderCards(info, state, selectedId, rootId, flashId, plain) {
    const parts = [];
    info.pos.forEach((_, id) => { parts.push(renderCard(info, id, selectedId, rootId, flashId, plain)); });
    return parts.join('');
  }

  function renderLegend(info) {
    if (!info) return '';
    const S = global.FamilyTreeStyle;
    const G = S.GENDER || {};
    const SP = S.SPOUSE || { color: '#9a6a1f', soft: '#fbf1dc', border: '#e0c085', label: '配偶' };
    const catPills = info.legend.map((c) =>
      '<span class="lg-pill" style="--cat:' + c.palette.color + ';--cat-soft:' + c.palette.soft + ';--cat-border:' + c.palette.border + '" title="' + esc(c.label) + '：' + c.count + ' 人">' +
        '<i></i><span>' + esc(c.label) + '</span><em>' + c.count + '</em></span>'
    ).join('');
    const idc = info.identity || { M: 0, F: 0, U: 0, spouse: 0 };
    const idPill = (pal, label, count, title) =>
      '<span class="lg-pill lg-id" style="--cat:' + pal.color + ';--cat-soft:' + pal.soft + ';--cat-border:' + pal.border + '" title="' + esc(title || (label + '：' + count + ' 人')) + '">' +
        '<i></i><span>' + esc(label) + '</span><em>' + count + '</em></span>';
    const idPills = [];
    if (G.M) idPills.push(idPill(G.M, '男', idc.M, '男性成员：' + idc.M + ' 人（蓝色头像与性别标识）'));
    if (G.F) idPills.push(idPill(G.F, '女', idc.F, '女性成员：' + idc.F + ' 人（玫红头像与性别标识）'));
    if (G.U && idc.U > 0) idPills.push(idPill(G.U, '未详', idc.U, '性别未详：' + idc.U + ' 人（灰色头像）'));
    if (idc.spouse > 0) idPills.push(idPill(SP, '配偶', idc.spouse, '配偶：' + idc.spouse + ' 人（金色边框与「配偶」旗标）'));
    return '<div class="tree-legend" aria-label="分类与身份图例">' +
      '<div class="lg-group"><span class="lg-group-label">分类</span>' + catPills + '</div>' +
      '<span class="lg-sep" aria-hidden="true"></span>' +
      '<div class="lg-group"><span class="lg-group-label">身份</span>' + idPills.join('') + '</div>' +
      '</div>';
  }

  // 扩展亲属分支：每个分支一个独立的显示/隐藏按钮，互不影响；附「全部显示 / 全部隐藏」总按钮
  function renderExtBranches(info, mode) {
    const st = info && info.extStats;
    if (!st || !st.total) return '';
    const branches = st.branches || [];
    const anyOpen = branches.some((b) => b.visible);
    const allOpen = branches.length > 0 && branches.every((b) => b.visible);
    const isPub = mode === 'pub';
    const branchAttr = isPub ? 'data-pub-branch' : 'data-act="toggle-ext-branch"';
    const masterAttr = isPub ? 'data-pub-ext="toggle"' : 'data-act="toggle-extended"';
    const pills = branches.map((b) => {
      const open = !!b.visible;
      const title = open
        ? '隐藏扩展亲属分支「' + b.label + '」（' + b.count + ' 位），不影响其他分支'
        : '显示扩展亲属分支「' + b.label + '」（' + b.count + ' 位），不影响其他分支';
      return '<button type="button" class="ext-branch' + (open ? ' is-open' : '') + '" ' + branchAttr +
        ' data-branch="' + esc(b.id) + '" aria-pressed="' + (open ? 'true' : 'false') + '" title="' + esc(title) + '">' +
        '<span class="ext-branch-dot" aria-hidden="true"></span>' +
        '<span class="ext-branch-label">' + esc(b.label) + '</span>' +
        '<em>' + b.count + '</em>' +
        '<span class="ext-branch-state">' + (open ? '隐藏' : '显示') + '</span>' +
        '</button>';
    }).join('');
    const master = '<button type="button" class="ext-master' + (anyOpen ? ' is-open' : '') + '" ' + masterAttr +
      ' aria-pressed="' + (allOpen ? 'true' : 'false') + '" title="' + (anyOpen ? '隐藏全部扩展亲属分支' : '显示全部扩展亲属分支') + '">' +
      '<span>' + (anyOpen ? '全部隐藏' : '全部显示') + '</span><em>' + st.total + '</em></button>';
    return '<div class="ext-branches" role="group" aria-label="扩展亲属分支显示与隐藏">' +
      '<span class="ext-branches-title">扩展亲属分支</span>' +
      pills + master +
      '</div>';
  }
  // 兼容旧调用名
  function renderExtToggle(info, mode) { return renderExtBranches(info, mode === 'pub' ? 'pub' : ''); }

  global.FamilyRender = {
    esc, renderEdges, renderCards, renderCard, renderBands, renderGenerationLabels, renderLegend, renderExtToggle, renderExtBranches,
    catFor, lifespan, genderText, firstChar, truncate
  };
})(window);
