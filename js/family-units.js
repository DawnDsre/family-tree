(function (global) {
  'use strict';

  // 统一家庭组模型：同一对夫妻婚后生育的子女归并为一个有序子女组，
  // 父母双方共同指向该组，图谱只从家庭组引出一条支线，杜绝重复子女与两条下行支线。
  function keyOf(r) {
    return r.type === 'UNION'
      ? 'U:' + [r.from, r.to].sort().join('|')
      : 'P:' + r.from + '|' + r.to;
  }

  function pushSet(map, key, val) {
    if (!map.has(key)) map.set(key, new Set());
    map.get(key).add(val);
  }

  function rankOrder(person) {
    const BR = global.BirthRank;
    const hit = BR && BR.parse(person && person.birthRank);
    return hit ? hit.order : 99;
  }

  function sortChildren(ids, index) {
    return Array.from(new Set(ids)).sort((a, b) => {
      const pa = index.persons.get(a), pb = index.persons.get(b);
      const ya = pa && pa.birthYear != null ? pa.birthYear : 9999;
      const yb = pb && pb.birthYear != null ? pb.birthYear : 9999;
      return (ya - yb) || (rankOrder(pa) - rankOrder(pb)) ||
        String(pa && pa.name || '').localeCompare(String(pb && pb.name || ''), 'zh-CN');
    });
  }

  function cleanRelations(state) {
    const K = global.Kinship;
    const index = K.buildIndex(state);
    const seen = new Set();
    const clean = [];
    const duplicates = [];
    const dangling = [];
    (state.relations || []).forEach((r) => {
      if (!r || !index.persons.has(r.from) || !index.persons.has(r.to) || r.from === r.to) {
        if (r) dangling.push(r);
        return;
      }
      const k = keyOf(r);
      if (seen.has(k)) { duplicates.push(r); return; }
      seen.add(k);
      clean.push(r);
    });
    return { clean, duplicates, dangling, index };
  }

  function buildUnits(state) {
    const cleaned = cleanRelations(state);
    const index = cleaned.index;
    const clean = cleaned.clean;
    const unions = clean.filter((r) => r.type === 'UNION');
    const pc = clean.filter((r) => r.type === 'PARENT_CHILD');

    const childrenOf = new Map();
    const parentsOf = new Map();
    pc.forEach((r) => {
      pushSet(childrenOf, r.from, r.to);
      pushSet(parentsOf, r.to, r.from);
    });
    const unionByPair = new Map();
    unions.forEach((u) => unionByPair.set([u.from, u.to].sort().join('|'), u));

    const units = [];
    const childUnit = new Map();
    const coveredPairs = new Set();

    function addUnit(kind, parents, children, union, note) {
      const ordered = sortChildren(children, index);
      const unit = {
        id: 'F' + (units.length + 1),
        kind,
        parents: parents.slice(),
        union: union || null,
        children: ordered,
        note: note || ''
      };
      units.push(unit);
      ordered.forEach((c) => {
        if (!childUnit.has(c)) childUnit.set(c, unit.id);
      });
      return unit;
    }

    // 1) 已登记夫妻：子女为双方共同指向的交集，按同一顺序排列
    unions.forEach((u) => {
      const ca = childrenOf.get(u.from) || new Set();
      const cb = childrenOf.get(u.to) || new Set();
      const joint = Array.from(ca).filter((c) => cb.has(c));
      coveredPairs.add([u.from, u.to].sort().join('|'));
      addUnit('couple', [u.from, u.to], joint, u);
    });

    // 2) 子女有双亲但两位父母未登记配偶关系：合并为一个家庭组，保留归属并标注待核
    const pairChildren = new Map();
    parentsOf.forEach((ps, child) => {
      const arr = Array.from(ps).sort();
      if (arr.length >= 2) {
        const key = arr.join('|');
        if (!unionByPair.has(key)) pushSet(pairChildren, key, child);
      }
    });
    pairChildren.forEach((kids, key) => {
      const pair = key.split('|');
      addUnit('unregistered', pair, Array.from(kids), null, '双亲共同指向，配偶关系未登记');
    });

    // 3) 其余单亲子女：按父或母单列一组，避免与夫妻组混同
    const singleByParent = new Map();
    parentsOf.forEach((ps, child) => {
      if (ps.size > 1) return;
      const parent = Array.from(ps)[0];
      pushSet(singleByParent, parent, child);
    });
    singleByParent.forEach((kids, parent) => {
      addUnit('single', [parent], Array.from(kids), null, '单亲归属（可能为前婚或资料未全）');
    });

    // 4) 无配偶、无子女的成员不生成家庭组
    return {
      units,
      childUnit,
      parentsOf,
      childrenOf,
      unionByPair,
      cleanRelations: clean,
      duplicates: cleaned.duplicates,
      dangling: cleaned.dangling,
      index
    };
  }

  function unitOf(units, childId) {
    return units.find((u) => u.children.indexOf(childId) >= 0) || null;
  }

  function relationSummary(u, index) {
    const name = (id) => {
      const p = index.persons.get(id);
      return p ? (p.name || '未命名') : '（未知成员）';
    };
    const BR = global.BirthRank;
    const childText = u.children.map((id, i) => {
      const p = index.persons.get(id);
      const rank = BR && BR.of(p);
      const BD = global.BirthDate;
      const y = p && BD ? BD.format(p) : (p && p.birthYear != null ? p.birthYear : '年份未详');
      return (i + 1) + '. ' + name(id) + '（' + y + (rank ? ' · ' + rank : '') + '）';
    });
    const sub = u.union ? ({ married: '婚姻', divorced: '离异', partner: '伴侣' }[u.union.subtype] || '配偶') : '未登记配偶';
    return {
      id: u.id,
      parents: u.parents.map(name),
      unionText: u.parents.length === 2 ? u.parents.map(name).join(' ↔ ') + '（' + sub + '）' : name(u.parents[0]) + '（单亲）',
      childText,
      childCount: u.children.length,
      note: u.note
    };
  }

  function audit(state) {
    const model = buildUnits(state);
    const index = model.index;
    const persons = Array.from(index.persons.values());
    const issues = [];
    const name = (id) => {
      const p = index.persons.get(id);
      return p ? (p.name || '未命名') : id;
    };

    // 重复成员（同姓名 + 同性别 + 同出生年）
    const personKey = new Map();
    persons.forEach((p) => {
      const k = [String(p.name || '').trim(), p.gender || 'U', p.birthYear == null ? '' : p.birthYear].join('|');
      if (personKey.has(k)) issues.push({ level: 'warn', type: '重复成员', detail: name(p.id) + ' 与 ' + name(personKey.get(k)) + ' 姓名、性别、出生年一致' });
      else personKey.set(k, p.id);
    });

    model.duplicates.forEach((r) => issues.push({ level: 'error', type: '重复关系', detail: name(r.from) + (r.type === 'UNION' ? ' ↔ ' : ' → ') + name(r.to) }));
    model.dangling.forEach((r) => issues.push({ level: 'error', type: '悬空关系', detail: name(r.from) + (r.type === 'UNION' ? ' ↔ ' : ' → ') + name(r.to) }));

    // 辈分循环与父母年龄
    model.cleanRelations.forEach((r) => {
      if (r.type !== 'PARENT_CHILD') return;
      const desc = global.Kinship.descendants(index, r.to);
      if (desc.has(r.from)) issues.push({ level: 'error', type: '辈分循环', detail: name(r.from) + ' → ' + name(r.to) });
      const pf = index.persons.get(r.from), cf = index.persons.get(r.to);
      if (pf && cf && pf.birthYear != null && cf.birthYear != null && pf.birthYear > cf.birthYear - 12) {
        issues.push({ level: 'warn', type: '年龄存疑', detail: name(r.from) + '（' + pf.birthYear + '）与子女 ' + name(r.to) + '（' + cf.birthYear + '）相差不足 12 年' });
      }
    });

    // 双亲未登记配偶 / 单亲归属 / 夫妻组内子女归属不一致
    model.units.forEach((u) => {
      if (u.kind === 'unregistered') {
        issues.push({ level: 'warn', type: '配偶关系未登记', detail: u.parents.map(name).join(' 与 ') + ' 共同指向 ' + u.children.map(name).join('、') });
      }
      if (u.kind === 'couple') {
        const ca = model.childrenOf.get(u.parents[0]) || new Set();
        const cb = model.childrenOf.get(u.parents[1]) || new Set();
        const onlyA = Array.from(ca).filter((c) => !cb.has(c));
        const onlyB = Array.from(cb).filter((c) => !ca.has(c));
        if (onlyA.length || onlyB.length) {
          issues.push({ level: 'info', type: '夫妻单方子女', detail: u.parents.map(name).join('、') + ' 另有仅单方指向的子女：' + onlyA.concat(onlyB).map(name).join('、') + '（可能为前婚或继亲，已按单亲组单独展示）' });
        }
      }
    });

    // 排行与出生顺序核对（按家庭组内同性别出生先后）
    model.units.forEach((u) => {
      const byGender = { M: [], F: [] };
      u.children.forEach((id) => {
        const p = index.persons.get(id);
        if (p && (p.gender === 'M' || p.gender === 'F')) byGender[p.gender].push(p);
      });
      ['M', 'F'].forEach((g) => {
        const BD = global.BirthDate;
        const sk = (p) => BD ? BD.sortKey(p) : (p.birthYear == null ? null : p.birthYear * 10000);
        const arr = byGender[g].sort((a, b) => (sk(a) == null ? 99999999 : sk(a)) - (sk(b) == null ? 99999999 : sk(b)) || String(a.name).localeCompare(String(b.name), 'zh-CN'));
        const BR = global.BirthRank;
        arr.forEach((p, i) => {
          const hit = BR && BR.parse(p.birthRank);
          if (hit && hit.order !== i + 1) {
            issues.push({ level: 'warn', type: '排行与出生序不符', detail: name(p.id) + ' 标注「' + BR.label(p.birthRank) + '」，按组内同性别出生顺序应为「' + BR.label(g + (i + 1)) + '」' });
          }
        });
      });
    });

    // 世代层级：夫妻同代、父母 → 子女下一代；由无父母者向下传播，避免配偶因无父母记录被误列为起始代
    const same = new Map();
    const down = new Map();
    const allChildren = new Set();
    function addSame(a, b) {
      if (a === b) return;
      pushSet(same, a, b);
      pushSet(same, b, a);
    }
    function addDown(p, c) {
      if (p === c) return;
      pushSet(down, p, c);
      allChildren.add(c);
    }
    model.units.forEach((u) => {
      u.parents.forEach((p) => {
        u.parents.forEach((q) => addSame(p, q));
        u.children.forEach((c) => addDown(p, c));
      });
    });
    (state.relations || []).filter((r) => r.type === 'UNION' && index.persons.has(r.from) && index.persons.has(r.to))
      .forEach((r) => addSame(r.from, r.to));

    // 同代连通块：夫妻及同组父母共享世代；若块内无人是子女，则为起始代
    const compOf = new Map();
    const comps = [];
    persons.forEach((p) => {
      if (compOf.has(p.id)) return;
      const comp = [], q = [p.id];
      compOf.set(p.id, comps.length);
      while (q.length) {
        const cur = q.shift();
        comp.push(cur);
        (same.get(cur) || new Set()).forEach((s) => {
          if (!compOf.has(s)) { compOf.set(s, comps.length); q.push(s); }
        });
      }
      comps.push(comp);
    });
    const depth = new Map();
    const conflictSeen = new Set();
    comps.forEach((comp) => {
      if (!comp.some((id) => allChildren.has(id))) comp.forEach((id) => depth.set(id, 0));
    });
    for (let pass = 0; pass <= persons.length + 2; pass++) {
      let changed = false;
      persons.forEach((p) => {
        const cur = depth.get(p.id);
        if (cur == null) return;
        (same.get(p.id) || new Set()).forEach((s) => {
          if (depth.get(s) == null) { depth.set(s, cur); changed = true; }
          else if (depth.get(s) !== cur) {
            const ck = [p.id, s].sort().join('|');
            if (!conflictSeen.has(ck)) { conflictSeen.add(ck); issues.push({ level: 'error', type: '辈分冲突', detail: name(p.id) + ' 与 ' + name(s) + ' 被不同路径判为不同世代' }); }
          }
        });
        (down.get(p.id) || new Set()).forEach((c) => {
          const want = cur + 1;
          if (depth.get(c) == null || depth.get(c) < want) { depth.set(c, want); changed = true; }
        });
      });
      if (!changed) break;
    }
    // 若存在孤立的循环连通块，统一归入起始代以保证每人都有明确层级
    persons.forEach((p) => { if (depth.get(p.id) == null) depth.set(p.id, 0); });
    const generations = new Map();
    depth.forEach((d, id) => {
      if (!generations.has(d)) generations.set(d, []);
      generations.get(d).push(id);
    });
    Array.from(generations.keys()).sort((a, b) => a - b).forEach((d) => {
      const BD = global.BirthDate;
      const bKey = (id) => {
        const p = index.persons.get(id) || {};
        if (BD) { const k = BD.sortKey(p); return k == null ? 99999999 : k; }
        return p.birthYear || 9999;
      };
      generations.set(d, generations.get(d).sort((a, b) => bKey(a) - bKey(b)));
    });

    return {
      model,
      issues,
      generations,
      summary: {
        persons: persons.length,
        families: model.units.length,
        couples: model.units.filter((u) => u.kind === 'couple').length,
        relations: model.cleanRelations.length,
        removedDuplicates: model.duplicates.length,
        removedDangling: model.dangling.length,
        errors: issues.filter((x) => x.level === 'error').length,
        warnings: issues.filter((x) => x.level === 'warn').length
      }
    };
  }

  function normalize(state, opts) {
    const o = Object.assign({ repairJoint: true }, opts || {});
    const cleaned = cleanRelations(state);
    const relations = cleaned.clean.slice();
    const log = [];
    if (cleaned.duplicates.length) log.push('删除重复关系 ' + cleaned.duplicates.length + ' 条');
    if (cleaned.dangling.length) log.push('删除悬空关系 ' + cleaned.dangling.length + ' 条');
    const existing = new Set(relations.map(keyOf));

    if (o.repairJoint) {
      const unions = relations.filter((r) => r.type === 'UNION');
      const pc = relations.filter((r) => r.type === 'PARENT_CHILD');
      const childrenOf = new Map();
      pc.forEach((r) => pushSet(childrenOf, r.from, r.to));
      unions.forEach((u) => {
        const ca = childrenOf.get(u.from) || new Set();
        const cb = childrenOf.get(u.to) || new Set();
        const pa = cleaned.index.persons.get(u.from), pb = cleaned.index.persons.get(u.to);
        // 对仅单方指向的子女，仅在出生年份均合理且无其他夫妻归属时补齐另一方指向
        ca.forEach((c) => {
          if (cb.has(c)) return;
          const child = cleaned.index.persons.get(c);
          if (!child || child.birthYear == null || !pa || !pb || pa.birthYear == null || pb.birthYear == null) return;
          if (child.birthYear < Math.max(pa.birthYear, pb.birthYear) + 12) return;
          const otherParents = (pc.filter((r) => r.to === c).map((r) => r.from)).filter((id) => id !== u.from && id !== u.to);
          if (otherParents.length) return;
          const src = pc.find((r) => r.from === u.from && r.to === c);
          const add = { id: global.FamilyDB.uid(), type: 'PARENT_CHILD', from: u.to, to: c, subtype: src ? src.subtype : 'biological', startDate: '', endDate: '', place: '', note: '', confidence: 'certain', createdAt: global.FamilyDB.now(), updatedAt: global.FamilyDB.now() };
          if (!existing.has(keyOf(add))) { relations.push(add); existing.add(keyOf(add)); pushSet(childrenOf, u.to, c); log.push('补齐共同指向：' + (pa.name || '未命名') + '、' + (pb.name || '未命名') + ' → ' + (child.name || '未命名')); }
        });
        cb.forEach((c) => {
          if (ca.has(c)) return;
          const child = cleaned.index.persons.get(c);
          if (!child || child.birthYear == null || !pa || !pb || pa.birthYear == null || pb.birthYear == null) return;
          if (child.birthYear < Math.max(pa.birthYear, pb.birthYear) + 12) return;
          const otherParents = (pc.filter((r) => r.to === c).map((r) => r.from)).filter((id) => id !== u.from && id !== u.to);
          if (otherParents.length) return;
          const src = pc.find((r) => r.from === u.to && r.to === c);
          const add = { id: global.FamilyDB.uid(), type: 'PARENT_CHILD', from: u.from, to: c, subtype: src ? src.subtype : 'biological', startDate: '', endDate: '', place: '', note: '', confidence: 'certain', createdAt: global.FamilyDB.now(), updatedAt: global.FamilyDB.now() };
          if (!existing.has(keyOf(add))) { relations.push(add); existing.add(keyOf(add)); pushSet(childrenOf, u.from, c); log.push('补齐共同指向：' + (pa.name || '未命名') + '、' + (pb.name || '未命名') + ' → ' + (child.name || '未命名')); }
        });
      });
    }
    return { state: Object.assign({}, state, { relations }), log };
  }

  function describe(state) {
    const a = audit(state);
    const index = a.model.index;
    const label = (d) => '第 ' + (d + 1) + ' 代';
    const sorted = Array.from(a.generations.keys()).sort((x, y) => x - y);
    return sorted.map((d) => ({
      generation: d,
      label: label(d),
      members: a.generations.get(d).map((id) => index.persons.get(id).name || '未命名'),
      families: a.model.units.filter((u) => a.generations.get(d).indexOf(u.parents[0]) >= 0)
        .map((u) => relationSummary(u, index))
    }));
  }

  // 新增下一辈时的「父母关系绑定」候选：已登记配偶优先，其次现有子女的共同父母；最后提供单亲选项
  function parentBindingPlan(state, anchorId) {
    const K = global.Kinship;
    const index = (K && K.buildIndex) ? K.buildIndex(state) : cleanRelations(state).index;
    const person = index.persons.get(anchorId);
    const pname = (id) => {
      const p = index.persons.get(id);
      return p ? (p.name || '未命名') : '未知成员';
    };
    if (!person) {
      const opts = [{ key: 'single', otherId: null, kind: 'single', short: '', label: '仅以当前成员为父/母（单亲）' }];
      return { anchorId, anchorName: '', couples: [], options: opts, unique: false, ambiguous: false, autoKey: 'single' };
    }
    const pairs = new Map();
    (state.relations || []).forEach((r) => {
      if (!r || r.type !== 'UNION') return;
      const other = r.from === anchorId ? r.to : (r.to === anchorId ? r.from : '');
      if (!other || other === anchorId || !index.persons.has(other)) return;
      if (!pairs.has(other)) pairs.set(other, { kind: 'spouse', subtype: r.subtype || 'married' });
    });
    const kids = (K && K.children) ? K.children(index, anchorId) : [];
    kids.forEach((cid) => {
      (K && K.parents ? K.parents(index, cid) : []).forEach((pid) => {
        if (pid === anchorId || !index.persons.has(pid) || pairs.has(pid)) return;
        pairs.set(pid, { kind: 'coParent' });
      });
    });
    const couples = [];
    pairs.forEach((meta, otherId) => {
      const sub = meta.kind === 'spouse'
        ? (meta.subtype === 'divorced' ? '离异配偶' : (meta.subtype === 'partner' ? '伴侣' : '配偶'))
        : '已有共同子女，配偶关系未登记';
      couples.push({
        key: 'with:' + otherId,
        otherId,
        kind: meta.kind,
        short: pname(otherId),
        label: '与「' + pname(otherId) + '」共同为父母（' + sub + '）'
      });
    });
    const anchorName = pname(anchorId);
    const single = { key: 'single', otherId: null, kind: 'single', short: '', label: '仅以「' + anchorName + '」为父/母（单亲）' };
    return {
      anchorId,
      anchorName,
      couples,
      options: couples.concat([single]),
      unique: couples.length === 1,
      ambiguous: couples.length > 1,
      autoKey: couples.length === 1 ? couples[0].key : (couples.length === 0 ? 'single' : '')
    };
  }

  function resolveParentBinding(plan, key) {
    if (!plan || !key) return null;
    if (key === 'single') return [plan.anchorId];
    if (String(key).indexOf('with:') === 0) {
      const other = String(key).slice(5);
      if (!plan.couples || !plan.couples.some((c) => c.otherId === other)) return null;
      return [plan.anchorId, other];
    }
    return null;
  }

  global.FamilyUnits = {
    buildUnits, unitOf, relationSummary, audit, normalize, describe, sortChildren, keyOf,
    parentBindingPlan, resolveParentBinding
  };
})(window);
