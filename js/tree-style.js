(function (global) {
  'use strict';

  // 世系图分类与布局：分类键 → 固定配色，保证「同分类同色」，图例由当前可见分类实时生成。
  const DIMENSIONS = [
    { id: 'generation', label: '世代辈分', desc: '按与中心成员的代数划分' },
    { id: 'role', label: '亲属角色', desc: '按直系、配偶与扩展亲属划分' },
    { id: 'gender', label: '性别', desc: '按男、女、未详分色；配偶另以金色旗标与金边标识' },
    { id: 'rank', label: '子女排行', desc: '按子女排行标识划分' },
    { id: 'tags', label: '成员标签', desc: '按成员自定义标签划分' }
  ];

  // 性别与身份固定色：不随分类维度变化，始终用于头像、性别徽标、配偶旗标与图例
  const GENDER = {
    M: { key: 'male', label: '男', glyph: '♂', color: '#245f9e', soft: '#e8f1fb', border: '#b3cdea', deep: '#1b4c82', grad: 'linear-gradient(150deg, #4a8acb 0%, #245f9e 100%)' },
    F: { key: 'female', label: '女', glyph: '♀', color: '#a8436a', soft: '#fbeef3', border: '#e8bfd0', deep: '#8c3357', grad: 'linear-gradient(150deg, #d2799b 0%, #a8436a 100%)' },
    U: { key: 'unknown', label: '未详', glyph: '·', color: '#6b7872', soft: '#eef1ee', border: '#d3dad5', deep: '#58645e', grad: 'linear-gradient(150deg, #9da9a2 0%, #738079 100%)' }
  };
  const SPOUSE = { key: 'spouse', label: '配偶', color: '#9a6a1f', soft: '#fbf1dc', border: '#e0c085', deep: '#7d5414', grad: 'linear-gradient(150deg, #c99945 0%, #a27529 100%)' };

  // 布局几何常量：加宽夫妻列距，为两人之间的「配偶」连接节点留出空间
  const COL = 232, ROW = 152, NODE_W = 176, NODE_H = 84, PAD_Y = 54, GUTTER_L = 96;
  const PILL_W = 42, PILL_H = 18;

  function genderOf(person) {
    const g = person && (person.gender === 'M' || person.gender === 'F') ? person.gender : 'U';
    return GENDER[g];
  }

  const PALETTE = [
    { color: '#1b6b6b', soft: '#e7f3f2', border: '#a9d2cf' }, // 0 青
    { color: '#2b6fb0', soft: '#e9f2fb', border: '#b9d4ee' }, // 1 蓝
    { color: '#4b5fa8', soft: '#edf0fa', border: '#c2cbe8' }, // 2 靛
    { color: '#8a4a7d', soft: '#f7edf5', border: '#dfbdd8' }, // 3 紫
    { color: '#b0533f', soft: '#fbece8', border: '#e8c1b7' }, // 4 赭
    { color: '#2f7d53', soft: '#e8f5ee', border: '#b6dbc5' }, // 5 绿
    { color: '#6d7a2f', soft: '#f2f5e6', border: '#d3dab0' }, // 6 橄榄
    { color: '#a36d24', soft: '#fbf3e6', border: '#e6cfa8' }, // 7 琥珀
    { color: '#54677a', soft: '#edf1f5', border: '#c7d1db' }, // 8 石板（配偶）
    { color: '#9b4f6b', soft: '#f9ebf0', border: '#e6c2d1' }, // 9 玫红
    { color: '#3a7a8c', soft: '#e8f4f7', border: '#b8d9e1' }, // 10 湖蓝
    { color: '#7a6329', soft: '#f6f2e6', border: '#ddd2b0' }  // 11 金褐
  ];

  const UP_LABELS = ['', '父辈', '祖辈', '曾祖辈', '高祖辈', '天祖辈'];
  const DOWN_LABELS = ['', '子辈', '孙辈', '曾孙辈', '玄孙辈', '来孙辈'];
  const GEN_SLOTS = {
    '-5': 10, '-4': 4, '-3': 3, '-2': 2, '-1': 1,
    '0': 0, '1': 5, '2': 6, '3': 7, '4': 9, '5': 11
  };
  const ROLE_META = {
    self: { label: '中心成员', slot: 0, order: 0 },
    ancestor: { label: '直系祖先', slot: 1, order: 1 },
    inlaw_ancestor: { label: '姻亲长辈', slot: 2, order: 2 },
    peer: { label: '同辈血亲', slot: 5, order: 3 },
    spouse: { label: '配偶', slot: 8, order: 4 },
    descendant: { label: '直系后代', slot: 6, order: 5 },
    inlaw_descendant: { label: '姻亲后辈', slot: 4, order: 6 }
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function hash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return Math.abs(h);
  }

  function palette(slot) {
    return PALETTE[((slot % PALETTE.length) + PALETTE.length) % PALETTE.length];
  }

  function genLabel(lv) {
    if (lv < 0) return UP_LABELS[-lv] || ('上溯第 ' + (-lv) + ' 代');
    if (lv > 0) return DOWN_LABELS[lv] || ('下延第 ' + lv + ' 代');
    return '本人 · 同辈';
  }

  function generationClass(lv, isSpouseOnly) {
    const key = isSpouseOnly ? 'spouse' : ('gen-' + lv);
    const label = isSpouseOnly ? '配偶' : genLabel(lv);
    const slot = isSpouseOnly ? 8 : (GEN_SLOTS[String(lv)] != null ? GEN_SLOTS[String(lv)] : hash(key) % PALETTE.length);
    const order = isSpouseOnly ? 100 : (lv + 20);
    return { key, label, order, palette: palette(slot) };
  }

  function roleClass(lv, isSpouseOnly, isRoot, isBloodUp, isBloodDown) {
    let key;
    if (isRoot) key = 'self';
    else if (isSpouseOnly) key = 'spouse';
    else if (lv < 0) key = isBloodUp ? 'ancestor' : 'inlaw_ancestor';
    else if (lv > 0) key = isBloodDown ? 'descendant' : 'inlaw_descendant';
    else key = 'peer';
    const meta = ROLE_META[key];
    return { key, label: meta.label, order: meta.order, palette: palette(meta.slot) };
  }

  function rankClass(person) {
    const BR = global.BirthRank;
    const hit = BR && BR.parse(person.birthRank);
    const code = hit ? hit.value : 'NONE';
    const label = hit ? hit.label : '未标注排行';
    const slot = code === 'NONE' ? 8 : (hit.gender === 'M' ? (hit.order * 5) % 12 : (hit.order * 5 + 3) % 12);
    return { key: 'rank-' + code, label, order: hit ? (hit.gender === 'M' ? hit.order : 10 + hit.order) : 99, palette: palette(slot) };
  }

  function tagClass(person) {
    const tags = Array.isArray(person.tags) ? person.tags.filter(Boolean) : [];
    const label = tags.length ? tags[0] : '未分类';
    const slot = label === '未分类' ? 8 : hash('tag:' + label) % PALETTE.length;
    return { key: 'tag-' + label, label, order: label === '未分类' ? 99 : 0, palette: palette(slot), sortLabel: label };
  }

  function genderClass(person) {
    const g = genderOf(person);
    const pal = { color: g.color, soft: g.soft, border: g.border };
    if (g === GENDER.M) return { key: 'id-male', label: '男', order: 0, palette: pal };
    if (g === GENDER.F) return { key: 'id-female', label: '女', order: 1, palette: pal };
    return { key: 'id-unknown', label: '未详', order: 2, palette: pal };
  }

  function classify(person, ctx, dimension) {
    const dim = dimension || 'generation';
    if (dim === 'role') return roleClass(ctx.lv, ctx.isSpouseOnly, ctx.isRoot, ctx.bloodUp.has(ctx.id), ctx.bloodDown.has(ctx.id));
    if (dim === 'gender') return genderClass(person, ctx.isSpouseOnly);
    if (dim === 'rank') return rankClass(person);
    if (dim === 'tags') return tagClass(person);
    return generationClass(ctx.lv, ctx.isSpouseOnly);
  }

  function reachable(index, start, direction) {
    const seen = new Set();
    const queue = [start];
    while (queue.length) {
      const cur = queue.shift();
      const getter = direction === 'UP' ? global.Kinship.parents : global.Kinship.children;
      getter(index, cur).forEach((next) => {
        if (!seen.has(next)) { seen.add(next); queue.push(next); }
      });
    }
    return seen;
  }

  // 连线几何：父母 → 子女统一由「配偶」中间节点（夫妻连接点）出发，经横向母线落到每个子女顶部；
  // 未登记配偶的共同父母同样渲染配偶连接（虚线）；每个子女只保留一条落入线，避免重复覆盖。
  function buildEdgePlan(info) {
    const { pos, stateRelations, familyEdges } = info;
    const out = { unions: [], connectors: [], stems: [], bars: [], buses: [], drops: [], joints: [], dots: [], edges: [] };
    const unionKeys = new Set();
    const unionList = [];
    (stateRelations || []).forEach((r) => {
      if (!r || r.type !== 'UNION') return;
      const a = pos.get(r.from), b = pos.get(r.to);
      if (!a || !b || Math.abs(a.y - b.y) >= 1) return;
      const key = [r.from, r.to].sort().join('|');
      if (unionKeys.has(key)) return;
      unionKeys.add(key);
      const left = a.x <= b.x ? a : b, right = a.x <= b.x ? b : a;
      unionList.push({ key, left, right });
    });

    // 1) 可见家庭组连线 + 子女归属去重（优先已登记夫妻家庭组，其次共同父母组，最后单亲组）
    const raw = (familyEdges || []).map((fe) => ({
      fe,
      ps: fe.parents.filter((p) => pos.has(p)),
      cs: fe.children.filter((c) => pos.has(c))
    })).filter((x) => x.ps.length && x.cs.length);
    const prio = (x) => x.ps.length >= 2 ? (x.fe.unit && x.fe.unit.kind === 'couple' ? 4 : 3) : 1;
    raw.sort((a, b) => prio(b) - prio(a));
    const owned = new Set();
    const edges = [];
    raw.forEach((x) => {
      const cs = x.cs.filter((c) => !owned.has(c));
      if (!cs.length) return;
      cs.forEach((c) => owned.add(c));
      edges.push({ unit: x.fe.unit, parents: x.ps.slice(), children: cs, parentLv: x.fe.parentLv, childLv: x.fe.childLv });
    });

    // 2) 父母关系中间节点：相邻夫妻 / 共同父母位于两人之间的「配偶」节点；不相邻时置于本行下方由连接杆汇入
    const keyOfPair = (a, b) => [a, b].sort().join('|');
    const adjacentConn = new Map();
    const infos = edges.map((e) => {
      const pPos = e.parents.map((p) => pos.get(p));
      const pCenters = pPos.map((p) => p.x + NODE_W / 2);
      const cPos = e.children.map((c) => pos.get(c));
      const childY = Math.min.apply(null, cPos.map((p) => p.y));
      const xs = cPos.map((p) => p.x + NODE_W / 2);
      const srcY = Math.max.apply(null, pPos.map((p) => p.y + NODE_H));
      let type = 'single', conn = null;
      if (e.parents.length === 2) {
        const key = keyOfPair(e.parents[0], e.parents[1]);
        const adjacent = Math.abs(pPos[0].y - pPos[1].y) < 1 && Math.abs(pPos[0].x - pPos[1].x) <= COL + 0.5;
        const hasUnion = unionKeys.has(key);
        if (adjacent) {
          if (!adjacentConn.has(key)) {
            adjacentConn.set(key, {
              key, derived: !hasUnion, adjacent: true,
              x: (pPos[0].x + pPos[1].x) / 2 + NODE_W / 2,
              y: pPos[0].y + NODE_H / 2,
              parents: e.parents.slice()
            });
          }
          conn = adjacentConn.get(key);
          type = 'couple';
        } else {
          const minP = Math.min(pCenters[0], pCenters[1]);
          const maxP = Math.max(pCenters[0], pCenters[1]);
          conn = { key: key + '@' + e.parents.join('>'), derived: !hasUnion, adjacent: false, x: (minP + maxP) / 2, y: srcY + 18, parents: e.parents.slice(), minP, maxP };
          type = 'far';
        }
      }
      return { edge: e, pPos, pCenters, childY, xs, srcY, type, conn };
    });

    // 3) 登记连接节点（相邻的同一对父母只保留一个）
    const connectors = [];
    Array.from(adjacentConn.values()).forEach((c) => connectors.push(c));
    infos.forEach((ei) => { if (ei.type === 'far') connectors.push(ei.conn); });

    // 4) 配偶连线：已登记 UNION 实线；无 UNION 的共同父母补一条虚线（作为父母关系中间节点）
    unionList.forEach((u) => {
      const gap = u.right.x - (u.left.x + NODE_W);
      const adjacent = gap <= COL - NODE_W + 6;
      const hasConn = adjacentConn.has(u.key);
      if (adjacent) {
        out.unions.push({ kind: 'line', x1: u.left.x + NODE_W, x2: u.right.x, y: u.left.y + NODE_H / 2, derived: false, connector: hasConn });
      } else {
        out.unions.push({ kind: 'arc', cx1: u.left.x + NODE_W / 2, cx2: u.right.x + NODE_W / 2, topY: u.left.y, lift: Math.min(46, 26 + gap * 0.06), connector: false });
      }
    });
    connectors.forEach((c) => {
      if (c.derived && c.adjacent) {
        const a = pos.get(c.parents[0]), b = pos.get(c.parents[1]);
        const left = a.x <= b.x ? a : b, right = a.x <= b.x ? b : a;
        out.unions.push({ kind: 'line', x1: left.x + NODE_W, x2: right.x, y: c.y, derived: true, connector: true });
      }
    });

    // 5) 主干竖线、母线分道与子女落入线
    const groups = new Map();
    infos.forEach((ei) => {
      const sourceX = ei.type === 'single' ? ei.pCenters[0] : ei.conn.x;
      const startY = ei.type === 'single' ? ei.srcY : ei.conn.y + PILL_H / 2;
      const minX = Math.min(sourceX, Math.min.apply(null, ei.xs));
      const maxX = Math.max(sourceX, Math.max.apply(null, ei.xs));
      let baseY = Math.min(ei.childY - 26, ei.srcY + 30);
      baseY = Math.max(baseY, startY + 8);
      baseY = Math.min(baseY, ei.childY - 8);
      const gk = Math.round(ei.srcY) + '|' + Math.round(ei.childY);
      if (!groups.has(gk)) groups.set(gk, { baseY, lanes: [[], [], []] });
      const g = groups.get(gk);
      const limit = ei.childY - 8;
      let lane = 0;
      for (let li = 0; li < g.lanes.length; li++) {
        const clash = g.lanes[li].some((iv) => !(maxX + 8 < iv[0] || minX - 8 > iv[1]));
        if (!clash && g.baseY + li * 9 <= limit) { lane = li; break; }
        lane = Math.min(li, g.lanes.length - 1);
      }
      g.lanes[lane].push([minX, maxX]);
      ei.busY = Math.min(limit, g.baseY + lane * 9);
      ei.sourceX = sourceX;
      ei.startY = startY;
      ei.minX = minX;
      ei.maxX = maxX;
    });

    infos.forEach((ei) => {
      if (ei.type === 'single') {
        out.stems.push({ x: ei.pCenters[0], y1: ei.srcY, y2: ei.busY, joint: true });
      } else if (ei.type === 'couple') {
        out.stems.push({ x: ei.conn.x, y1: ei.conn.y + PILL_H / 2, y2: ei.busY, joint: false });
      } else {
        // 不相邻父母：父/母各自接到本行下方的连接杆，再由连接杆上的配偶节点引出，不直接连到子女
        const barY = ei.conn.y;
        out.bars.push({ x1: ei.conn.minP, x2: ei.conn.maxP, y: barY });
        ei.pCenters.forEach((px) => out.stems.push({ x: px, y1: ei.srcY, y2: barY, joint: false }));
        out.stems.push({ x: ei.conn.x, y1: ei.conn.y + PILL_H / 2, y2: ei.busY, joint: false });
      }
      if (ei.maxX - ei.minX > 0.5) out.buses.push({ x1: ei.minX, x2: ei.maxX, y: ei.busY });
      ei.xs.forEach((cx) => {
        out.drops.push({ x: cx, y1: ei.busY, y2: ei.childY });
        out.dots.push({ x: cx, y: ei.childY });
      });
      out.edges.push({ parents: ei.edge.parents, children: ei.edge.children, busY: ei.busY, sourceX: ei.sourceX, type: ei.type, connector: ei.conn ? { x: ei.conn.x, y: ei.conn.y, derived: ei.conn.derived } : null });
    });
    connectors.forEach((c) => out.connectors.push({ x: c.x, y: c.y, w: PILL_W, h: PILL_H, label: '配偶', derived: c.derived, adjacent: c.adjacent, parents: c.parents }));
    return out;
  }

  function computeTree(state, rootId, opts) {
    const o = Object.assign({ up: 3, down: 3, showSpouses: true, showExtended: false, classifyBy: 'generation' }, opts || {});
    const K = global.Kinship;
    const FU = global.FamilyUnits;
    const index = K.buildIndex(state);
    if (!rootId || !index.persons.has(rootId)) return null;

    const units = FU ? FU.buildUnits(state) : null;
    const familyList = units ? units.units : [];
    const childUnit = units ? units.childUnit : new Map();
    const unitsByParent = new Map();
    familyList.forEach((u) => {
      u.parents.forEach((p) => {
        if (!unitsByParent.has(p)) unitsByParent.set(p, []);
        unitsByParent.get(p).push(u);
      });
    });

    const levels = new Map([[rootId, 0]]);
    const bloodIds = new Set([rootId]);
    const queue = [rootId];
    while (queue.length) {
      const cur = queue.shift();
      const lv = levels.get(cur);
      // 上溯：按子女所属家庭组取得全部父母，同组父母置于同一层
      if (lv < o.up) {
        const uid = childUnit.get(cur);
        const u = uid && familyList.find((x) => x.id === uid);
        const ps = u ? u.parents : K.parents(index, cur);
        ps.forEach((p) => {
          if (!levels.has(p)) { levels.set(p, lv - 1); queue.push(p); }
          bloodIds.add(p);
        });
      }
      // 下延：按家庭组一次展开有序子女组，禁止父母双方分别展开造成重复支线
      if (lv < o.down) {
        const own = unitsByParent.get(cur) || [];
        if (own.length) {
          own.forEach((u) => {
            u.children.forEach((c) => {
              if (!levels.has(c)) { levels.set(c, lv + 1); queue.push(c); }
              bloodIds.add(c);
            });
          });
        } else {
          K.children(index, cur).forEach((c) => {
            if (!levels.has(c)) { levels.set(c, lv + 1); queue.push(c); }
            bloodIds.add(c);
          });
        }
      }
    }
    // 主线血亲：中心成员本人 + 直系祖先 + 直系后代（旁系兄弟姐妹、叔伯姑舅等不在此列）
    const lineage = new Set([rootId]);
    (function markUp(start, max) {
      let cur = [start];
      for (let d = 0; d < max; d++) {
        const next = [];
        cur.forEach((id) => K.parents(index, id).forEach((p) => {
          if (!lineage.has(p)) { lineage.add(p); next.push(p); }
        }));
        cur = next;
        if (!cur.length) break;
      }
    })(rootId, o.up);
    (function markDown(start, max) {
      let cur = [start];
      for (let d = 0; d < max; d++) {
        const next = [];
        cur.forEach((id) => K.children(index, id).forEach((c) => {
          if (!lineage.has(c)) { lineage.add(c); next.push(c); }
        }));
        cur = next;
        if (!cur.length) break;
      }
    })(rootId, o.down);

    const spouseIds = new Set();
    if (o.showSpouses) {
      Array.from(levels.keys()).forEach((id) => {
        K.spouses(index, id).forEach((s) => {
          if (!levels.has(s)) { levels.set(s, levels.get(id)); spouseIds.add(s); }
        });
      });
    }
    // 未通过血亲/亲子家庭组到达的成员视为姻亲配偶
    levels.forEach((_, id) => { if (!bloodIds.has(id)) spouseIds.add(id); });

    // 扩展亲属（姻亲）：配偶的父母与兄弟姐妹；仅对主线成员的配偶上溯一代，避免无限扩张
    const inlawIds = new Set();
    const inlawParents = new Set();
    const inlawSiblings = new Set();
    const inlawAnchor = new Map();
    const inlawKind = new Map();
    if (o.showSpouses) {
      Array.from(spouseIds).forEach((sid) => {
        if (!levels.has(sid)) return;
        const partners = K.spouses(index, sid);
        if (!partners.some((p) => lineage.has(p))) return;
        const slv = levels.get(sid);
        const pars = K.parents(index, sid);
        pars.forEach((pid) => {
          if (!levels.has(pid) && slv - 1 >= -o.up) {
            levels.set(pid, slv - 1);
            inlawIds.add(pid);
            inlawParents.add(pid);
            inlawAnchor.set(pid, sid);
            inlawKind.set(pid, 'parents');
          }
        });
        pars.forEach((pid) => {
          K.children(index, pid).forEach((sib) => {
            if (sib === sid || levels.has(sib)) return;
            levels.set(sib, slv);
            inlawIds.add(sib);
            inlawSiblings.add(sib);
            inlawAnchor.set(sib, sid);
            inlawKind.set(sib, 'siblings');
          });
        });
      });
    }

    // 主线成员 = 直系血亲 + 直系成员的配偶；其余可见成员（旁系、旁系后代、姻亲扩展）统一归为扩展亲属
    // 配偶可能经「父母」方向被遍历到（如中心成员之配偶、子女之配偶），统一校正为配偶身份
    if (o.showSpouses) {
      levels.forEach((lv, id) => {
        if (lineage.has(id) || spouseIds.has(id)) return;
        if (K.spouses(index, id).some((p) => lineage.has(p) && levels.has(p))) {
          spouseIds.add(id);
          bloodIds.delete(id);
        }
      });
    }
    const mainIds = new Set(lineage);
    if (o.showSpouses) {
      Array.from(spouseIds).forEach((sid) => {
        if (!levels.has(sid)) return;
        const partners = K.spouses(index, sid);
        if (partners.some((p) => lineage.has(p))) mainIds.add(sid);
      });
    }
    const extendedIds = new Set();
    levels.forEach((_, id) => { if (!mainIds.has(id)) extendedIds.add(id); });

    // ---- 扩展亲属分支：每个分支可单独显示/隐藏，互不影响 ----
    // 1) 旁支分支：以「某位主线成员的兄弟姐妹」为单位（含其配偶与后代）；
    // 2) 姻亲分支：以「某位配偶的父母 / 兄弟姐妹」为单位。
    const pname = (id) => String((index.persons.get(id) || {}).name || '未命名');
    const extBranchOf = new Map();
    const branchMap = new Map();
    const branchOrder = [];
    function ensureBranch(id, label, kind) {
      if (!branchMap.has(id)) {
        branchMap.set(id, { id, label, kind, nodes: [], minLv: 999, maxLv: -999 });
        branchOrder.push(id);
      }
      return branchMap.get(id);
    }
    function assignBranch(pid, bid, label, kind) {
      let b = branchMap.get(bid);
      if (!b) b = ensureBranch(bid, label, kind);
      if (extBranchOf.has(pid)) return b;
      extBranchOf.set(pid, bid);
      b.nodes.push(pid);
      const lv = levels.get(pid);
      if (lv != null) { b.minLv = Math.min(b.minLv, lv); b.maxLv = Math.max(b.maxLv, lv); }
      return b;
    }
    // 姻亲先归类
    extendedIds.forEach((id) => {
      const anchor = inlawAnchor.get(id);
      if (!anchor) return;
      const kind = inlawKind.get(id) === 'parents' ? 'parents' : 'siblings';
      const bid = 'inlaw:' + anchor + ':' + (kind === 'parents' ? 'p' : 's');
      assignBranch(id, bid, pname(anchor) + (kind === 'parents' ? '的父母' : '的兄弟姐妹'), 'inlaw');
    });
    // 旁支：向上追溯到最近的直系（主线）祖先，归入该祖先某一主线子女的兄弟姐妹分支
    function collateralAnchor(pid) {
      let cur = pid;
      const seen = new Set([cur]);
      for (let guard = 0; guard < 24; guard++) {
        const ps = K.parents(index, cur);
        if (!ps.length) return null;
        const mainP = ps.find((p) => lineage.has(p));
        if (mainP) {
          const unit = familyList.find((u) => u.children.indexOf(cur) >= 0 && u.parents.indexOf(mainP) >= 0) ||
            familyList.find((u) => u.children.indexOf(cur) >= 0);
          let mainChild = unit ? unit.children.find((c) => lineage.has(c) && c !== cur) : null;
          // 同父异母 / 再婚等情形：本家庭组内没有主线子女时，改从该主线父母的其他家庭组寻找主线子女
          if (!mainChild) {
            mainChild = familyList
              .filter((u) => u.parents.indexOf(mainP) >= 0)
              .map((u) => u.children.find((c) => lineage.has(c) && c !== cur))
              .find(Boolean) || null;
          }
          if (mainChild) return { id: 'col:' + mainChild, label: pname(mainChild) + '的兄弟姐妹', kind: 'collateral' };
          return { id: 'col:up:' + mainP, label: pname(mainP) + '的扩展晚辈', kind: 'collateral' };
        }
        const next = ps.find((p) => extendedIds.has(p) || mainIds.has(p) || levels.has(p));
        if (!next || seen.has(next)) return null;
        seen.add(next); cur = next;
      }
      return null;
    }
    extendedIds.forEach((id) => {
      if (extBranchOf.has(id)) return;
      const hit = collateralAnchor(id);
      if (hit) assignBranch(id, hit.id, hit.label, hit.kind);
    });
    // 扩展成员的配偶 / 后代 / 继亲父母若未单独定位，继承其配偶、父母或子女的已有分支
    let inheritChanged = true;
    while (inheritChanged) {
      inheritChanged = false;
      extendedIds.forEach((id) => {
        if (extBranchOf.has(id)) return;
        const partners = K.spouses(index, id).filter((p) => extBranchOf.has(p));
        const pars = K.parents(index, id).filter((p) => extBranchOf.has(p));
        const kids = K.children(index, id).filter((c) => extBranchOf.has(c));
        const srcId = partners[0] || pars[0] || kids[0];
        if (!srcId) return;
        const bid = extBranchOf.get(srcId);
        const b = branchMap.get(bid);
        assignBranch(id, bid, b.label, b.kind);
        inheritChanged = true;
      });
    }
    extendedIds.forEach((id) => {
      if (extBranchOf.has(id)) return;
      assignBranch(id, 'other', '其他扩展亲属', 'other');
    });
    const branchList = Array.from(branchMap.values()).sort((a, b) => {
      const weight = (x) => x.kind === 'collateral' ? 0 : x.kind === 'inlaw' ? 1 : 2;
      if (weight(a) !== weight(b)) return weight(a) - weight(b);
      if (a.minLv !== b.minLv) return b.minLv - a.minLv; // 同辈分支在前，父辈分支在后
      return a.label.localeCompare(b.label, 'zh-CN');
    });
    const allBranchIds = branchList.map((b) => b.id);
    // 打开分支：showExtended 为总开关；extOpen 指定具体打开的分支（未提供时兼容旧参数：全部展开）
    let openSet;
    if (!o.showExtended) openSet = new Set();
    else if (Array.isArray(o.extOpen)) openSet = new Set(o.extOpen);
    else if (o.extOpen && typeof o.extOpen[Symbol.iterator] === 'function') openSet = new Set(Array.from(o.extOpen));
    else openSet = new Set(allBranchIds);
    openSet = new Set(allBranchIds.filter((id) => openSet.has(id)));

    let extCollateral = 0, extInlawParents = 0, extInlawSiblings = 0;
    extendedIds.forEach((id) => {
      if (inlawParents.has(id)) extInlawParents++;
      else if (inlawSiblings.has(id)) extInlawSiblings++;
      else extCollateral++;
    });
    const extStats = {
      total: extendedIds.size,
      visible: 0,
      hidden: 0,
      collateral: extCollateral,
      inlawParents: extInlawParents,
      inlawSiblings: extInlawSiblings,
      branches: branchList.map((b) => ({
        id: b.id, label: b.label, kind: b.kind, count: b.nodes.length, visible: openSet.has(b.id)
      }))
    };
    extStats.visible = extStats.branches.reduce((n, b) => n + (b.visible ? b.count : 0), 0);
    extStats.hidden = extStats.total - extStats.visible;

    // 默认收起扩展亲属：仅保留主线参与布局、图例统计与连线；展开时只显示已打开的分支
    if (!o.showExtended || extStats.visible < extStats.total) {
      extendedIds.forEach((id) => {
        const bid = extBranchOf.get(id);
        if (bid && openSet.has(bid)) return;
        levels.delete(id);
        spouseIds.delete(id);
        bloodIds.delete(id);
      });
    }

    // 家庭组连线：同一夫妻与其子女组只生成一条共享支线
    const familyEdges = [];
    familyList.forEach((u) => {
      const visibleParents = u.parents.filter((p) => levels.has(p));
      const visibleChildren = u.children.filter((c) => levels.has(c));
      if (!visibleParents.length || !visibleChildren.length) return;
      const parentLv = Math.min.apply(null, visibleParents.map((p) => levels.get(p)));
      const childLv = levels.get(visibleChildren[0]);
      if (childLv !== parentLv + 1) return;
      familyEdges.push({ unit: u, parents: visibleParents, children: visibleChildren, parentLv, childLv });
    });

    const byLevel = new Map();
    levels.forEach((lv, id) => {
      if (!byLevel.has(lv)) byLevel.set(lv, []);
      byLevel.get(lv).push(id);
    });
    const sortedLevels = Array.from(byLevel.keys()).sort((a, b) => a - b);

    const nameOf = (id) => String((index.persons.get(id) || {}).name || '未命名');
    const BD = global.BirthDate;
    const birthOf = (id) => {
      const p = index.persons.get(id) || {};
      if (BD) { const k = BD.sortKey(p); return k == null ? 99999999 : k; }
      return p.birthYear == null ? 9999 : p.birthYear;
    };
    const byBirth = (a, b) => (birthOf(a) - birthOf(b)) || nameOf(a).localeCompare(nameOf(b), 'zh-CN');

    // 将同层配偶及共同父母聚合为块，避免夫妻 / 共同父母连线穿过其他节点。
    const coLinks = new Map();
    function linkPair(a, b) {
      if (!a || !b || a === b) return;
      if (!coLinks.has(a)) coLinks.set(a, []);
      if (!coLinks.has(b)) coLinks.set(b, []);
      coLinks.get(a).push(b);
      coLinks.get(b).push(a);
    }
    K.spouses && Array.from(index.persons.keys ? index.persons.keys() : []).forEach((id) => {
      K.spouses(index, id).forEach((s) => { if (id < s) linkPair(id, s); });
    });
    familyList.forEach((u) => {
      if (u.parents && u.parents.length >= 2) {
        for (let i = 0; i < u.parents.length; i++) {
          for (let j = i + 1; j < u.parents.length; j++) linkPair(u.parents[i], u.parents[j]);
        }
      }
    });
    // 同一连通块内尽量让配偶 / 共同父母相邻，避免夫妻连线跨过其他卡片
    function orderBlock(comp) {
      if (comp.length <= 2) return comp.slice().sort(byBirth);
      const set = new Set(comp);
      const nbrs = (id) => (coLinks.get(id) || []).filter((x) => set.has(x));
      const start = comp.slice().sort((a, b) => (nbrs(a).length - nbrs(b).length) || byBirth(a, b))[0];
      const out = [];
      const used = new Set();
      let cur = start;
      while (out.length < comp.length) {
        out.push(cur);
        used.add(cur);
        const cands = nbrs(cur).filter((x) => !used.has(x)).sort((a, b) =>
          (nbrs(a).filter((x) => !used.has(x)).length - nbrs(b).filter((x) => !used.has(x)).length) || byBirth(a, b));
        if (cands.length) cur = cands[0];
        else {
          const rest = comp.filter((x) => !used.has(x)).sort(byBirth);
          if (!rest.length) break;
          cur = rest[0];
        }
      }
      return out;
    }
    function makeBlocks(ids) {
      const set = new Set(ids);
      const seen = new Set();
      const blocks = [];
      ids.forEach((id) => {
        if (seen.has(id)) return;
        const comp = [id];
        seen.add(id);
        const q = [id];
        while (q.length) {
          const cur = q.shift();
          const linked = (coLinks.get(cur) || []).concat(K.spouses(index, cur));
          linked.forEach((s) => {
            if (set.has(s) && !seen.has(s)) { seen.add(s); comp.push(s); q.push(s); }
          });
        }
        blocks.push(orderBlock(comp));
      });
      return blocks;
    }

    const orderOf = new Map(sortedLevels.map((lv) => [lv, byLevel.get(lv).slice().sort(byBirth)]));
    function sortBlocks(lv, refIds, direction) {
      const posOf = new Map(refIds.map((id, i) => [id, i]));
      const curOrder = orderOf.get(lv);
      const curPos = new Map(curOrder.map((id, i) => [id, i]));
      const blocks = makeBlocks(curOrder);
      const getter = direction === 'DOWN' ? K.children : K.parents;
      const bary = (block) => {
        const xs = [];
        block.forEach((id) => {
          getter(index, id).forEach((n) => { if (posOf.has(n)) xs.push(posOf.get(n)); });
        });
        return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : curPos.get(block[0]) + 0.5;
      };
      blocks.sort((a, b) => (bary(a) - bary(b)) || byBirth(a[0], b[0]));
      orderOf.set(lv, blocks.reduce((acc, b) => acc.concat(b), []));
    }

    for (let pass = 0; pass < 5; pass++) {
      for (let li = sortedLevels.length - 2; li >= 0; li--) {
        sortBlocks(sortedLevels[li], orderOf.get(sortedLevels[li + 1]), 'DOWN');
      }
      for (let li = 1; li < sortedLevels.length; li++) {
        sortBlocks(sortedLevels[li], orderOf.get(sortedLevels[li - 1]), 'UP');
      }
    }

    const maxCount = Math.max.apply(null, sortedLevels.map((lv) => orderOf.get(lv).length));
    const AXIS = GUTTER_L + Math.ceil(maxCount / 2) * COL;
    const pos = new Map();
    const pathOf = new Map();
    sortedLevels.forEach((lv, li) => {
      const arr = orderOf.get(lv);
      arr.forEach((id, i) => {
        pos.set(id, { x: AXIS + (i - (arr.length - 1) / 2) * COL, y: PAD_Y + li * ROW });
        pathOf.set(id, li);
      });
    });
    let maxX = 0, maxY = 0;
    pos.forEach((p) => { maxX = Math.max(maxX, p.x + NODE_W); maxY = Math.max(maxY, p.y + NODE_H); });
    const W = Math.max(760, maxX + 56);
    const H = maxY + PAD_Y + 26;

    const bloodUp = reachable(index, rootId, 'UP');
    const bloodDown = reachable(index, rootId, 'DOWN');
    const cats = new Map();
    sortedLevels.forEach((lv) => {
      orderOf.get(lv).forEach((id) => {
        const person = index.persons.get(id);
        const c = classify(person, {
          id, lv, isRoot: id === rootId, isSpouseOnly: spouseIds.has(id), bloodUp, bloodDown
        }, o.classifyBy);
        if (!cats.has(c.key)) cats.set(c.key, Object.assign({}, c, { count: 0 }));
        cats.get(c.key).count++;
      });
    });

    const legend = Array.from(cats.values()).sort((a, b) => {
      if (o.classifyBy === 'generation' || o.classifyBy === 'role' || o.classifyBy === 'gender') return a.order - b.order;
      return String(a.sortLabel || a.label).localeCompare(String(b.sortLabel || b.label), 'zh-CN') || (a.order - b.order);
    });

    // 身份统计：固定用于性别 / 配偶图例（与分类维度无关）
    const identity = { M: 0, F: 0, U: 0, spouse: 0 };
    pos.forEach((_, id) => {
      const person = index.persons.get(id) || {};
      identity[genderOf(person) === GENDER.M ? 'M' : genderOf(person) === GENDER.F ? 'F' : 'U']++;
      if (spouseIds.has(id) && id !== rootId) identity.spouse++;
    });

    const result = {
      opts: o, index, levels, byLevel: orderOf, sortedLevels, pos, pathOf, rootId,
      stateRelations: state.relations || [],
      spouseIds, bloodUp, bloodDown, cats, legend, identity, W, H, units, familyEdges,
      mainIds, extendedIds, inlawIds, extStats, extBranchOf,
      geom: { COL, ROW, NODE_W, NODE_H, PAD_Y, GUTTER_L, AXIS, PILL_W, PILL_H }
    };
    result.edgePlan = buildEdgePlan(result);
    return result;
  }

  function renderLegend(info, opts) {
    if (!info) return '';
    const o = info.opts;
    const dim = DIMENSIONS.find((d) => d.id === o.classifyBy) || DIMENSIONS[0];
    const items = info.legend.map((c) =>
      '<span class="tree-legend-item" title="' + esc(c.label) + '：' + c.count + ' 人">' +
        '<i style="background:' + c.palette.soft + ';border-color:' + c.palette.color + '"></i>' +
        esc(c.label) + '<em>' + c.count + '</em></span>'
    ).join('');
    return '<div class="tree-legend" aria-label="世系图分类图例">' +
      '<div class="tree-legend-head"><span class="tree-legend-title">分类图例</span>' +
      '<span class="tree-legend-dim">依据：' + esc(dim.label) + ' · ' + esc(dim.desc) + '</span></div>' +
      '<div class="tree-legend-items">' + items + '</div>' +
      '<div class="tree-legend-note">实线箭头表示父母 → 子女，虚线表示配偶；每个节点颜色标签对应上方分类。点击节点可将其设为新的中心。</div>' +
      '</div>';
  }

  global.FamilyTreeStyle = {
    DIMENSIONS, PALETTE, GENDER, SPOUSE, genderOf, computeTree, classify, renderLegend, genLabel, esc
  };
})(window);
