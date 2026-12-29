(function (global) {
  'use strict';

  // 图谱图片导出：生成独立 SVG（含标题、图例、连线、卡片、照片），支持 SVG / PNG 与三套主题。
  const THEMES = [
    {
      id: 'scroll', label: '宣纸卷轴', desc: '暖纸、松烟墨与朱砂印',
      swatches: ['#f6efdf', '#1f5a4a', '#b45f3c'],
      bg: '#f6efdf', band: '#ece0c8', frame: '#d6c5a4', card: '#fffaf0', cardStroke: '#d6c5a4',
      text: '#2c2a24', muted: '#7d7260', line: '#b3a184', accent: '#1f5a4a', seal: '#b45f3c', shadow: '#3b2f1c'
    },
    {
      id: 'jade', label: '青碧', desc: '清透青绿、现代留白',
      swatches: ['#edf6f2', '#1e6b58', '#2b7a9b'],
      bg: '#edf6f2', band: '#dfeee7', frame: '#b9d6cb', card: '#ffffff', cardStroke: '#c3dbd2',
      text: '#1c2b27', muted: '#5f786f', line: '#9dc0b4', accent: '#1e6b58', seal: '#1e6b58', shadow: '#1c3a33'
    },
    {
      id: 'night', label: '墨夜', desc: '深墨底色、柔光线条',
      swatches: ['#101918', '#6fc0a4', '#e2c07a'],
      bg: '#101918', band: '#162422', frame: '#2d423e', card: '#1b2b28', cardStroke: '#36504b',
      text: '#e9f0ec', muted: '#9db1aa', line: '#3f5a54', accent: '#6fc0a4', seal: '#6fc0a4', shadow: '#000000'
    }
  ];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function truncate(str, max) {
    const s = String(str || '');
    return s.length > max ? s.slice(0, Math.max(1, max - 1)) + '…' : s;
  }

  function pad2(n) { return String(n).padStart(2, '0'); }

  function compactLife(p) {
    let birth = '';
    if (p && p.birthYear != null) {
      birth = String(p.birthYear);
      if (p.birthMonth != null) birth += '.' + pad2(p.birthMonth);
      if (p.birthDay != null) birth += '.' + pad2(p.birthDay);
    }
    const death = p && p.deathYear != null ? '–' + p.deathYear : '';
    if (!birth) return death ? '卒于 ' + p.deathYear : '年份未详';
    return birth + death;
  }

  function themeOf(id) {
    return THEMES.find((t) => t.id === id) || THEMES[0];
  }

  function build(state, rootId, opts, config) {
    const S = global.FamilyTreeStyle;
    const R = global.FamilyRender;
    const info = S.computeTree(state, rootId, opts || {});
    if (!info) return null;
    const th = themeOf(config && config.theme);
    const title = String((config && config.title) || '家族图谱').trim() || '家族图谱';

    const marginX = 56;
    const headerH = 118;
    const W = Math.max(760, info.W + marginX * 2);
    const { pos, geom, index } = info;
    const { NODE_W, NODE_H, COL, ROW, PAD_Y } = geom;

    // 图例分行计算
    const legendItems = info.legend.map((c) => ({ label: c.label, count: c.count, color: c.palette.color }));
    const legendRows = [];
    let row = [], rowW = 0;
    const maxW = W - marginX * 2;
    legendItems.forEach((it) => {
      const w = 22 + it.label.length * 12.2 + 30;
      if (row.length && rowW + w > maxW) { legendRows.push(row); row = []; rowW = 0; }
      row.push({ it, w });
      rowW += w;
    });
    if (row.length) legendRows.push(row);
    const legendH = 26 + Math.max(1, legendRows.length) * 24 + 16;
    const treeTop = headerH;
    const legendTop = treeTop + info.H + 30;
    const identityTitleY = legendTop + 30 + legendRows.length * 24 + 6;
    const identityItemsY = identityTitleY + 20;
    const H = identityItemsY + 42;
    const G = S.GENDER;
    const SP = S.SPOUSE;
    const lightGender = th.id === 'night'
      ? { M: '#7fb6ec', F: '#f2a4c0', U: '#b7c4bd', spouse: '#e8c27a' }
      : { M: G.M.color, F: G.F.color, U: G.U.color, spouse: SP.color };

    const out = [];
    out.push('<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" font-family="-apple-system, BlinkMacSystemFont, \'PingFang SC\', \'Microsoft YaHei\', \'Noto Sans CJK SC\', sans-serif">');
    out.push('<defs><clipPath id="exp-clip"><circle cx="32" cy="42" r="18"/></clipPath></defs>');
    out.push('<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="' + th.bg + '"/>');
    out.push('<rect x="14" y="14" width="' + (W - 28) + '" height="' + (H - 28) + '" rx="20" fill="none" stroke="' + th.frame + '" stroke-width="1.2"/>');
    out.push('<rect x="22" y="22" width="' + (W - 44) + '" height="' + (H - 44) + '" rx="14" fill="none" stroke="' + th.frame + '" stroke-width="0.6" opacity="0.55"/>');

    // 标题与印章
    out.push('<text x="' + marginX + '" y="68" font-family="Songti SC, STSong, Noto Serif CJK SC, SimSun, serif" font-size="30" font-weight="700" letter-spacing="2" fill="' + th.text + '">' + esc(title) + '</text>');
    const gens = info.sortedLevels.length;
    const rootP = index.persons.get(rootId) || {};
    out.push('<text x="' + (marginX + 2) + '" y="94" font-size="12.5" fill="' + th.muted + '">共 ' + state.persons.length + ' 位成员 · ' + gens + ' 个世代 · 以「' + esc(rootP.name || '未命名') + '」为中心</text>');
    const sealText = esc(String(title).slice(0, 1) || '谱');
    out.push('<rect x="' + (W - 86) + '" y="40" width="38" height="38" rx="9" fill="' + th.seal + '"/>');
    out.push('<text x="' + (W - 67) + '" y="66" font-family="Songti SC, STSong, Noto Serif CJK SC, SimSun, serif" font-size="20" font-weight="700" text-anchor="middle" fill="#ffffff">' + sealText + '</text>');

    out.push('<g transform="translate(' + marginX + ',' + treeTop + ')">');

    // 分代底纹
    info.sortedLevels.forEach((lv, li) => {
      const y = PAD_Y + li * ROW - 18;
      out.push('<rect x="4" y="' + y + '" width="' + (info.W - 8) + '" height="' + (NODE_H + 36) + '" rx="20" fill="' + th.band + '" opacity="' + (li % 2 === 0 ? '0.85' : '0.45') + '"/>');
      const first = info.byLevel.get(lv)[0];
      const label = info.opts.classifyBy === 'generation' ? S.genLabel(lv) : ('第 ' + (lv + 1) + ' 代');
      out.push('<text x="22" y="' + (PAD_Y + li * ROW + NODE_H / 2 + 4) + '" font-size="11.5" font-weight="600" fill="' + th.accent + '">' + esc(label) + '</text>');
    });

    // 连线
    const drawnUnions = new Set();
    (state.relations || []).forEach((r) => {
      if (r.type !== 'UNION') return;
      const FU = global.FamilyUnits;
      const uk = FU ? FU.keyOf(r) : [r.from, r.to].sort().join('|');
      if (drawnUnions.has(uk)) return;
      drawnUnions.add(uk);
      const a = pos.get(r.from), b = pos.get(r.to);
      if (!a || !b || Math.abs(a.y - b.y) >= 1) return;
      const left = a.x <= b.x ? a : b, right = a.x <= b.x ? b : a;
      const y = left.y + NODE_H / 2;
      const gap = right.x - (left.x + NODE_W);
      if (gap <= COL - NODE_W + 6) {
        out.push('<path d="M' + (left.x + NODE_W) + ' ' + y + ' H' + right.x + '" fill="none" stroke="' + th.accent + '" stroke-width="1.6"/>');
        const mx = left.x + NODE_W + gap / 2;
        out.push('<circle cx="' + mx + '" cy="' + y + '" r="4.2" fill="' + th.bg + '" stroke="' + th.accent + '" stroke-width="1.4"/>');
        out.push('<circle cx="' + mx + '" cy="' + y + '" r="1.6" fill="' + th.accent + '"/>');
      } else {
        const cx1 = left.x + NODE_W / 2, cx2 = right.x + NODE_W / 2, topY = left.y;
        const lift = Math.min(46, 26 + gap * 0.06);
        out.push('<path d="M' + cx1 + ' ' + topY + ' C' + cx1 + ' ' + (topY - lift) + ' ' + cx2 + ' ' + (topY - lift) + ' ' + cx2 + ' ' + topY + '" fill="none" stroke="' + th.accent + '" stroke-width="1.5"/>');
      }
    });
    (info.familyEdges || []).forEach((fe) => {
      const ps = fe.parents.filter((p) => pos.has(p));
      const cs = fe.children.filter((c) => pos.has(c));
      if (!ps.length || !cs.length) return;
      const pPos = ps.map((p) => pos.get(p));
      const srcY = Math.max.apply(null, pPos.map((p) => p.y + NODE_H));
      const pCenters = pPos.map((p) => p.x + NODE_W / 2);
      const cPos = cs.map((c) => pos.get(c));
      const childY = Math.min.apply(null, cPos.map((p) => p.y));
      const busY = Math.min(childY - 26, srcY + 30);
      const xs = cPos.map((p) => p.x + NODE_W / 2);
      const coupleAdjacent = pPos.length === 2 &&
        Math.abs(pPos[0].y - pPos[1].y) < 1 &&
        Math.abs(pPos[0].x - pPos[1].x) <= COL + 0.5;
      const srcPoints = coupleAdjacent ? [(pPos[0].x + pPos[1].x) / 2 + NODE_W / 2] : pCenters;
      const minX = Math.min(Math.min.apply(null, srcPoints), Math.min.apply(null, xs));
      const maxX = Math.max(Math.max.apply(null, srcPoints), Math.max.apply(null, xs));
      srcPoints.forEach((sx) => {
        out.push('<path d="M' + sx + ' ' + srcY + ' V' + busY + '" fill="none" stroke="' + th.line + '" stroke-width="1.6" stroke-linecap="round"/>');
        out.push('<circle cx="' + sx + '" cy="' + srcY + '" r="2.8" fill="' + th.accent + '"/>');
      });
      if (maxX - minX > 0.5) out.push('<path d="M' + minX + ' ' + busY + ' H' + maxX + '" fill="none" stroke="' + th.line + '" stroke-width="1.6" stroke-linecap="round"/>');
      xs.forEach((cx) => {
        out.push('<path d="M' + cx + ' ' + busY + ' V' + childY + '" fill="none" stroke="' + th.line + '" stroke-width="1.5" stroke-linecap="round"/>');
        out.push('<circle cx="' + cx + '" cy="' + childY + '" r="2.8" fill="' + th.line + '"/>');
      });
    });

    // 节点卡片（头像按性别上色，配偶金边并带旗标，分类色保留在左侧色条与分类徽标）
    let clipSeq = 0;
    const textW = (str, size) => {
      let w = 0;
      for (const ch of String(str || '')) w += ch.charCodeAt(0) > 255 ? size : size * 0.56;
      return w;
    };
    info.pos.forEach((p, id) => {
      const person = index.persons.get(id) || {};
      const cat = R.catFor(info, id);
      const pal = cat.palette;
      const isRoot = id === rootId;
      const isSpouse = !isRoot && info.spouseIds && info.spouseIds.has(id);
      const isExtended = !isRoot && !isSpouse && !!(info.mainIds && !info.mainIds.has(id));
      const gp = person.gender === 'M' ? G.M : person.gender === 'F' ? G.F : G.U;
      const rank = global.BirthRank ? global.BirthRank.of(person) : '';
      const nameMax = rank ? 4 : 6;
      const g = [];
      g.push('<g transform="translate(' + p.x + ',' + p.y + ')">');
      g.push('<rect x="0" y="0" width="' + NODE_W + '" height="' + NODE_H + '" rx="14" fill="' + th.card + '" stroke="' + (isRoot ? th.accent : isSpouse ? '#c79a46' : gp.border) + '" stroke-width="' + (isRoot ? '2' : isSpouse ? '1.7' : '1.2') + '"/>');
      g.push('<rect x="0" y="12" width="3.6" height="' + (NODE_H - 24) + '" rx="1.8" fill="' + pal.color + '"/>');
      if (person.photo) {
        const cid = 'exp-c' + (++clipSeq);
        g.push('<clipPath id="' + cid + '"><circle cx="32" cy="42" r="18"/></clipPath>');
        g.push('<image href="' + esc(person.photo) + '" x="14" y="24" width="36" height="36" preserveAspectRatio="xMidYMid slice" clip-path="url(#' + cid + ')"/>');
        g.push('<circle cx="32" cy="42" r="18" fill="none" stroke="' + gp.color + '" stroke-width="1.6"/>');
      } else {
        const ch = String(person.name || '?').trim().slice(0, 1) || '?';
        g.push('<circle cx="32" cy="42" r="18" fill="' + gp.color + '" stroke="' + gp.color + '" stroke-width="1"/>');
        g.push('<text x="32" y="47.5" font-size="15" font-weight="700" text-anchor="middle" fill="#ffffff">' + esc(ch) + '</text>');
      }
      // 头像右下角性别小徽标
      if (person.gender === 'M' || person.gender === 'F') {
        g.push('<circle cx="46" cy="55" r="7" fill="' + th.card + '" stroke="' + gp.color + '" stroke-width="1.2"/>');
        g.push('<text x="46" y="58.6" font-size="9.5" font-weight="700" text-anchor="middle" fill="' + lightGender[person.gender] + '">' + (person.gender === 'M' ? '♂' : '♀') + '</text>');
      }
      g.push('<text x="60" y="31" font-size="14.5" font-weight="700" fill="' + th.text + '">' + esc(truncate(person.name || '未命名', nameMax)) + '</text>');
      if (rank) {
        g.push('<text x="' + (60 + Math.min(nameMax, String(person.name || '').length) * 14.5 + 4) + '" y="30.5" font-size="10" fill="' + th.muted + '">' + esc(rank) + '</text>');
      }
      const lifeStr = truncate(compactLife(person), 11);
      g.push('<text x="60" y="49" font-size="10.5" fill="' + th.muted + '">' + esc(lifeStr) + '</text>');
      const gx = Math.min(120, 60 + textW(lifeStr, 10.5) + 5);
      const gt = person.gender === 'M' ? '♂ 男' : person.gender === 'F' ? '♀ 女' : '未详';
      g.push('<text x="' + gx + '" y="49" font-size="9.8" font-weight="700" fill="' + (person.gender === 'M' ? lightGender.M : person.gender === 'F' ? lightGender.F : lightGender.U) + '">' + gt + '</text>');
      const chipW = Math.max(40, Math.round(cat.label.length * 10.4 + 16));
      g.push('<rect x="60" y="57" width="' + chipW + '" height="17" rx="8.5" fill="' + pal.soft + '" stroke="' + pal.border + '" stroke-width="0.8"/>');
      g.push('<text x="' + (60 + chipW / 2) + '" y="69.3" font-size="9.8" font-weight="600" text-anchor="middle" fill="' + pal.color + '">' + esc(cat.label) + '</text>');
      // 旗标：中心 / 配偶 / 扩展亲属（统一关系标识）
      if (isRoot || isSpouse || isExtended) {
        const flagText = isRoot ? '中心' : isSpouse ? '配偶' : '扩展亲属';
        const fw = flagText.length * 9.6 + 14, fx = 8, fy = -9;
        const flagFill = isRoot ? th.accent : isSpouse ? '#b9883c' : '#75877f';
        g.push('<rect x="' + fx + '" y="' + fy + '" width="' + fw + '" height="17" rx="5" fill="' + flagFill + '"/>');
        g.push('<text x="' + (fx + fw / 2) + '" y="' + (fy + 12) + '" font-size="9.5" font-weight="700" text-anchor="middle" fill="#ffffff">' + flagText + '</text>');
      }
      g.push('</g>');
      out.push(g.join(''));
    });

    out.push('</g>');

    // 图例
    const dim = S.DIMENSIONS.find((d) => d.id === info.opts.classifyBy) || S.DIMENSIONS[0];
    out.push('<text x="' + marginX + '" y="' + (legendTop + 6) + '" font-size="11.5" font-weight="600" letter-spacing="1" fill="' + th.muted + '">分类图例 · 依据：' + esc(dim.label) + '</text>');
    legendRows.forEach((items, ri) => {
      let x = marginX;
      const y = legendTop + 30 + ri * 24;
      items.forEach(({ it, w }) => {
        out.push('<circle cx="' + (x + 5) + '" cy="' + (y - 4) + '" r="4.5" fill="' + it.color + '"/>');
        out.push('<text x="' + (x + 16) + '" y="' + y + '" font-size="12" fill="' + th.text + '">' + esc(it.label) + '<tspan fill="' + th.muted + '" font-size="11">  ' + it.count + '</tspan></text>');
        x += w;
      });
    });
    // 身份图例（男 / 女 / 未详 / 配偶）
    out.push('<text x="' + marginX + '" y="' + identityTitleY + '" font-size="11.5" font-weight="600" letter-spacing="1" fill="' + th.muted + '">身份图例 · 头像与旗标固定配色，不随分类变化</text>');
    const idc = info.identity || { M: 0, F: 0, U: 0, spouse: 0 };
    const identityItems = [];
    identityItems.push({ label: '男', count: idc.M, color: lightGender.M });
    identityItems.push({ label: '女', count: idc.F, color: lightGender.F });
    if (idc.U > 0) identityItems.push({ label: '未详', count: idc.U, color: lightGender.U });
    if (idc.spouse > 0) identityItems.push({ label: '配偶', count: idc.spouse, color: lightGender.spouse });
    let ix = marginX;
    identityItems.forEach((it) => {
      out.push('<circle cx="' + (ix + 5) + '" cy="' + (identityItemsY - 4) + '" r="5" fill="' + it.color + '"/>');
      out.push('<text x="' + (ix + 17) + '" y="' + identityItemsY + '" font-size="12" font-weight="600" fill="' + th.text + '">' + esc(it.label) + '<tspan fill="' + th.muted + '" font-size="11" font-weight="400">  ' + it.count + '</tspan></text>');
      ix += 20 + it.label.length * 12.2 + 10 + String(it.count).length * 7 + 22;
    });
    out.push('<text x="' + (W - marginX) + '" y="' + (H - 20) + '" font-size="10.5" text-anchor="end" fill="' + th.muted + '">本地离线生成 · 数据不出本机</text>');
    out.push('</svg>');

    return { svg: out.join(''), width: W, height: H };
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function downloadSvg(built, filename) {
    downloadBlob(new Blob([built.svg], { type: 'image/svg+xml;charset=utf-8' }), filename);
  }

  function downloadPng(built, filename, scale, cb) {
    const img = new Image();
    const url = URL.createObjectURL(new Blob([built.svg], { type: 'image/svg+xml;charset=utf-8' }));
    img.onload = () => {
      try {
        const s = scale || 2;
        const c = document.createElement('canvas');
        c.width = Math.round(built.width * s);
        c.height = Math.round(built.height * s);
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob((blob) => {
          if (blob) { downloadBlob(blob, filename); cb(null); }
          else cb(new Error('PNG 生成失败'));
        }, 'image/png');
      } catch (e) {
        URL.revokeObjectURL(url);
        cb(e);
      }
    };
    img.onerror = () => { URL.revokeObjectURL(url); cb(new Error('SVG 预览渲染失败')); };
    img.src = url;
  }

  // ---------- 导出弹窗 ----------
  let active = null;

  function paintPreview() {
    if (!active) return;
    const host = document.getElementById('exp-preview');
    if (!host) return;
    const built = build(active.ctx.getState(), active.ctx.getRootId(), active.ctx.getTreeOpts(), { title: active.title, theme: active.theme });
    if (!built) { host.innerHTML = '<div class="empty">暂无可导出的图谱</div>'; return; }
    active.built = built;
    host.innerHTML = built.svg;
  }

  function currentBuilt() {
    const built = build(active.ctx.getState(), active.ctx.getRootId(), active.ctx.getTreeOpts(), { title: active.title, theme: active.theme });
    active.built = built;
    return built;
  }

  function openDialog(ctx) {
    const root = document.getElementById('modal-root');
    if (!root) return;
    if (!ctx.getState().persons.length) return ctx.toast('暂无可导出的成员');
    const savedTitle = (ctx.getState().settings && ctx.getState().settings.treeTitle) || '家族图谱';
    active = { ctx, title: savedTitle, theme: 'scroll', built: null };
    root.innerHTML =
      '<div class="modal-backdrop"><div class="modal modal-wide exp-modal" role="dialog" aria-modal="true" aria-label="导出图谱">' +
        '<div class="modal-head"><div><span class="modal-eyebrow">导出图谱</span><h2>导出家族图谱</h2><p class="modal-sub">生成清晰的全景图，可下载为矢量 SVG 或高清 PNG</p></div>' +
          '<button type="button" class="icon-btn" data-xact="close" aria-label="关闭">×</button></div>' +
        '<div class="modal-body exp-body">' +
          '<div class="exp-controls">' +
            '<div class="field"><label for="exp-title">家谱标题</label><input type="text" id="exp-title" maxlength="24" value="' + esc(savedTitle) + '" placeholder="如：张氏家谱"></div>' +
            '<div class="field"><label>主题配色</label><div class="theme-list" role="radiogroup" aria-label="主题配色">' +
              THEMES.map((t) => '<button type="button" class="theme-tile' + (t.id === active.theme ? ' is-active' : '') + '" data-xact="theme" data-theme="' + t.id + '" role="radio" aria-checked="' + (t.id === active.theme) + '">' +
                '<span class="theme-swatches">' + t.swatches.map((c) => '<i style="background:' + c + '"></i>').join('') + '</span>' +
                '<span class="theme-name">' + esc(t.label) + '</span><span class="theme-desc">' + esc(t.desc) + '</span></button>').join('') +
            '</div></div>' +
            '<div class="exp-note">导出图包含标题、分类图例、世代分层与全部当前可见成员；照片将以原始分辨率嵌入，不包含任何外部链接。</div>' +
          '</div>' +
          '<div class="exp-preview-wrap"><div class="exp-preview-label">实时预览</div><div class="exp-preview" id="exp-preview"></div></div>' +
        '</div>' +
        '<div class="modal-foot exp-foot">' +
          '<button type="button" class="btn btn-ghost" data-xact="close">关闭</button>' +
          '<span class="foot-spacer"></span>' +
          '<button type="button" class="btn" data-xact="download-svg">下载 SVG</button>' +
          '<button type="button" class="btn btn-primary" data-xact="download-png">下载 PNG</button>' +
        '</div>' +
      '</div></div>';
    paintPreview();
  }

  function closeDialog() {
    const root = document.getElementById('modal-root');
    if (root && root.querySelector('.exp-modal')) root.innerHTML = '';
    active = null;
  }

  document.addEventListener('click', (ev) => {
    const t = ev.target.closest('[data-xact]');
    if (!t) return;
    ev.preventDefault();
    const act = t.dataset.xact;
    if (!active) return;
    if (act === 'close') { closeDialog(); return; }
    if (act === 'theme') {
      active.theme = t.dataset.theme;
      document.querySelectorAll('.theme-tile').forEach((el) => {
        const on = el.dataset.theme === active.theme;
        el.classList.toggle('is-active', on);
        el.setAttribute('aria-checked', on ? 'true' : 'false');
      });
      paintPreview();
      return;
    }
    const built = currentBuilt();
    if (!built) return;
    const title = active.title || '家族图谱';
    const safe = title.replace(/[\\/:*?"<>|]/g, '_');
    if (act === 'download-svg') {
      downloadSvg(built, safe + '.svg');
      if (active.ctx.saveTitle) active.ctx.saveTitle(title);
      active.ctx.toast('已导出 SVG 图谱');
    } else if (act === 'download-png') {
      const btn = t;
      btn.disabled = true;
      btn.textContent = '生成中…';
      downloadPng(built, safe + '.png', 2, (err) => {
        btn.disabled = false;
        btn.textContent = '下载 PNG';
        if (err) active.ctx.toast('导出失败：' + err.message);
        else {
          if (active.ctx.saveTitle) active.ctx.saveTitle(title);
          active.ctx.toast('已导出高清 PNG 图谱');
        }
      });
    }
  });

  document.addEventListener('input', (ev) => {
    if (ev.target.id === 'exp-title' && active) {
      active.title = ev.target.value;
      paintPreview();
    }
  });

  global.FamilyTreeExport = { THEMES, build, openDialog, closeDialog, downloadSvg, downloadPng };
})(window);
