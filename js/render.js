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
      const srcX = ps.length >= 2
        ? (pPos[0].x + pPos[pPos.length - 1].x) / 2 + NODE_W / 2
        : pPos[0].x + NODE_W / 2;
      const cPos = cs.map((c) => pos.get(c));
      const childY = Math.min.apply(null, cPos.map((p) => p.y));
      const busY = Math.min(childY - 26, srcY + 30);
      const xs = cPos.map((p) => p.x + NODE_W / 2);
      const minX = Math.min.apply(null, xs), maxX = Math.max.apply(null, xs);

      out.push('<path class="ft-edge ft-edge-tree" d="M' + srcX + ' ' + srcY + ' V' + busY + '"/>');
      out.push('<circle class="ft-edge-joint" cx="' + srcX + '" cy="' + srcY + '" r="2.8"/>');
      if (xs.length > 1) {
        out.push('<path class="ft-edge ft-edge-tree" d="M' + minX + ' ' + busY + ' H' + maxX + '"/>');
      }
      xs.forEach((cx) => {
        out.push('<path class="ft-edge ft-edge-tree" d="M' + cx + ' ' + busY + ' V' + childY + '"/>');
        out.push('<circle class="ft-edge-dot" cx="' + cx + '" cy="' + childY + '" r="2.8"/>');
      });
    });

    return '<svg class="ft-edges" xmlns="http://www.w3.org/2000/svg" width="' + info.W + '" height="' + info.H + '" viewBox="0 0 ' + info.W + ' ' + info.H + '" aria-hidden="true">' + out.join('') + '</svg>';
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

  // plain = true 时输出只读卡片（公开脱敏页使用）：不含编辑/删除/添加按钮，不带按钮语义
  function renderCard(info, id, selectedId, rootId, flashId, plain) {
    const person = info.index.persons.get(id);
    const p = info.pos.get(id);
    if (!person || !p) return '';
    const S = global.FamilyTreeStyle;
    const BR = global.BirthRank;
    const cat = catFor(info, id);
    const pal = cat.palette;
    const rank = BR ? BR.of(person) : '';
    const years = lifespan(person);
    const gender = genderText(person.gender);
    const cls = ['ft-card'];
    if (plain) cls.push('is-plain');
    if (id === rootId) cls.push('is-root');
    if (id === selectedId) cls.push('is-selected');
    if (!person.gender || person.gender === 'U') cls.push('is-unknown');
    if (flashId && id === flashId) cls.push('is-flash');
    const avatar = person.photo
      ? '<img src="' + esc(person.photo) + '" alt="">'
      : '<span>' + esc(firstChar(person.name)) + '</span>';
    const title = (person.name || '未命名') + ' · ' + cat.label + ' · ' + years + ' · ' + gender;
    const W = info.geom.NODE_W, H = info.geom.NODE_H;
    const a11y = plain
      ? ' aria-label="' + esc(title) + '"'
      : ' role="button" tabindex="0" aria-label="' + esc(title) + '，点击查看成员资料"';
    return '<div class="' + cls.join(' ') + '" data-person-id="' + esc(id) + '"' + a11y + ' title="' + esc(title) + '"' +
      ' style="left:' + p.x + 'px;top:' + p.y + 'px;width:' + W + 'px;height:' + H + 'px;--cat:' + pal.color + ';--cat-soft:' + pal.soft + ';--cat-border:' + pal.border + '">' +
      '<span class="ft-card-accent" aria-hidden="true"></span>' +
      '<span class="ft-avatar' + (person.photo ? ' has-photo' : '') + '">' + avatar + '</span>' +
      '<span class="ft-card-body">' +
        '<span class="ft-name-row"><span class="ft-name">' + esc(person.name || '未命名') + '</span>' +
          (rank ? '<span class="ft-rank">' + esc(rank) + '</span>' : '') + '</span>' +
        '<span class="ft-life">' + esc(years) + ' · ' + esc(gender) + '</span>' +
        '<span class="ft-cat-chip">' + esc(cat.label) + '</span>' +
      '</span>' +
      (plain ? '' : '<span class="ft-tools">' +
        '<button type="button" class="ft-tool" data-act="edit-person" data-id="' + esc(id) + '" title="编辑资料" aria-label="编辑' + esc(person.name || '未命名') + '">' + ICON_EDIT + '</button>' +
        '<button type="button" class="ft-tool ft-tool-danger" data-act="delete-person" data-id="' + esc(id) + '" title="删除成员" aria-label="删除' + esc(person.name || '未命名') + '">' + ICON_TRASH + '</button>' +
        '<button type="button" class="ft-tool ft-tool-add" data-act="quick-add-menu" data-id="' + esc(id) + '" title="添加亲属" aria-label="为' + esc(person.name || '未命名') + '添加亲属">' + ICON_PLUS + '</button>' +
      '</span>') +
      (id === rootId ? '<span class="ft-root-flag">中心</span>' : '') +
      '</div>';
  }

  function renderCards(info, state, selectedId, rootId, flashId, plain) {
    const parts = [];
    info.pos.forEach((_, id) => { parts.push(renderCard(info, id, selectedId, rootId, flashId, plain)); });
    return parts.join('');
  }

  function renderLegend(info) {
    if (!info) return '';
    return '<div class="tree-legend" aria-label="分类图例">' + info.legend.map((c) =>
      '<span class="lg-pill" style="--cat:' + c.palette.color + ';--cat-soft:' + c.palette.soft + ';--cat-border:' + c.palette.border + '" title="' + esc(c.label) + '：' + c.count + ' 人">' +
        '<i></i><span>' + esc(c.label) + '</span><em>' + c.count + '</em></span>'
    ).join('') + '</div>';
  }

  global.FamilyRender = {
    esc, renderEdges, renderCards, renderCard, renderGenerationLabels, renderLegend,
    catFor, lifespan, genderText, firstChar, truncate
  };
})(window);
