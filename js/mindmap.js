(function (global) {
  'use strict';

  const DB = global.FamilyDB;
  const K = global.Kinship;
  const BR = global.BirthRank;
  const BD = global.BirthDate;
  const esc = global.FamilyRender.esc;

  const ALLOWED = {
    family: ['person'],
    person: ['spouse', 'child', 'note'],
    spouse: ['child', 'note'],
    child: ['spouse', 'child', 'note'],
    note: []
  };
  const TYPE_LABEL = { family: '支系', person: '成员', spouse: '配偶', child: '子女', note: '备注' };
  const ENTITY_TYPES = ['person', 'spouse', 'child'];
  const FIELDS = ['name', 'courtesyName', 'gender', 'birthDate', 'birthDateMode', 'deathYear', 'birthRank', 'birthPlace', 'deathPlace', 'occupation', 'bio', 'note', 'confidence'];
  const NOTE_MARK = (id) => '【导图节点 ' + id + '】';
  const isPlaceholderName = (s) => /^成员\d{3}$/.test(String(s || ''));

  let draft = null;
  let stateRef = null;
  let onSavedRef = null;
  let lastPlan = null;

  function uid() { return DB.uid(); }
  function getNode(nodes, id) { return nodes.find((n) => n.nodeId === id) || null; }
  function childrenOf(nodes, id) { return nodes.filter((n) => n.parentId === id); }
  function parentOf(nodes, id) { const n = getNode(nodes, id); return n ? getNode(nodes, n.parentId) : null; }
  function subtreeIds(nodes, id) {
    const out = [id];
    childrenOf(nodes, id).forEach((c) => subtreeIds(nodes, c.nodeId).forEach((x) => out.push(x)));
    return out;
  }
  function isDescendant(nodes, ancestorId, targetId) {
    return subtreeIds(nodes, ancestorId).includes(targetId);
  }
  function flatPreorder(nodes) {
    const out = [];
    function walk(id) {
      out.push(id);
      childrenOf(nodes, id).forEach((c) => walk(c.nodeId));
    }
    nodes.filter((n) => !n.parentId || !getNode(nodes, n.parentId)).forEach((r) => walk(r.nodeId));
    return out;
  }
  function depthOf(nodes, id) {
    let d = 0, cur = getNode(nodes, id);
    while (cur && cur.parentId && getNode(nodes, cur.parentId)) { d++; cur = getNode(nodes, cur.parentId); }
    return d;
  }
  function isPlaceholderNode(n) {
    return !!(n.templatePlaceholder && !n.explicit.name && isPlaceholderName(n.label));
  }

  function makeNode(type, parentId, label, opts) {
    const o = opts || {};
    return {
      nodeId: o.nodeId || uid(),
      type, parentId: parentId || null,
      label: label || '',
      fields: Object.assign({
        name: label || '', courtesyName: '', gender: 'U', birthDate: '', birthDateMode: BD ? 'year_month' : '', birthYear: null, deathYear: null, birthRank: '',
        birthPlace: '', deathPlace: '', occupation: '', bio: '', note: '', confidence: 'certain'
      }, o.fields || {}),
      explicit: Object.assign({}, o.explicit || {}),
      bind: o.bind || { personId: null },
      coParentRef: o.coParentRef || null,
      unionSubtype: o.unionSubtype || 'married',
      childSubtype: o.childSubtype || 'biological',
      templatePlaceholder: !!o.templatePlaceholder
    };
  }

  function buildTemplate(id) {
    const nodes = [];
    function add(type, parentId, label, opts) {
      const n = makeNode(type, parentId, label, Object.assign({ templatePlaceholder: true }, opts || {}));
      nodes.push(n);
      return n.nodeId;
    }
    const root = add('family', null, '家族世系');
    if (id === 'blank') return nodes;
    if (id === 't1') {
      const p1 = add('person', root, '成员001', { fields: { gender: 'M' }, explicit: { gender: true } });
      const s1 = add('spouse', p1, '成员002', { fields: { gender: 'F' }, explicit: { gender: true } });
      const c1 = add('child', p1, '成员003', { coParentRef: s1, fields: { gender: 'M' }, explicit: { gender: true } });
      const s2 = add('spouse', c1, '成员004', { fields: { gender: 'F' }, explicit: { gender: true } });
      add('child', c1, '成员005', { coParentRef: s2 });
    } else if (id === 't2') {
      const p1 = add('person', root, '成员001', { fields: { gender: 'M' }, explicit: { gender: true } });
      const s1 = add('spouse', p1, '成员002', { fields: { gender: 'F' }, explicit: { gender: true } });
      const c1 = add('child', p1, '成员003', { coParentRef: s1, fields: { gender: 'M' }, explicit: { gender: true } });
      const s2 = add('spouse', c1, '成员004', { fields: { gender: 'F' }, explicit: { gender: true } });
      add('child', c1, '成员005', { coParentRef: s2, fields: { gender: 'M' }, explicit: { gender: true } });
      const c2 = add('child', p1, '成员006', { coParentRef: s1, fields: { gender: 'F' }, explicit: { gender: true } });
      const s3 = add('spouse', c2, '成员007', { fields: { gender: 'M' }, explicit: { gender: true } });
      add('child', c2, '成员008', { coParentRef: s3, fields: { gender: 'F' }, explicit: { gender: true } });
    } else if (id === 't3') {
      const p1 = add('person', root, '成员001', { fields: { gender: 'M' }, explicit: { gender: true } });
      const s1 = add('spouse', p1, '成员002', { fields: { gender: 'F' }, explicit: { gender: true } });
      add('child', p1, '成员003', { coParentRef: s1, fields: { gender: 'M' }, explicit: { gender: true } });
      const s2 = add('spouse', p1, '成员004', { unionSubtype: 'divorced', fields: { gender: 'F' }, explicit: { gender: true } });
      add('child', s2, '成员006', { childSubtype: 'step' });
      add('child', p1, '成员005', { fields: { gender: 'F' }, explicit: { gender: true } });
      add('note', p1, '第二父母与继亲关系待考，不含真实信息');
    } else if (id === 't4') {
      const p1 = add('person', root, '成员001', { fields: { gender: 'M' }, explicit: { gender: true } });
      const s1 = add('spouse', p1, '成员002', { fields: { gender: 'F' }, explicit: { gender: true } });
      add('child', s1, '成员003');
      add('note', s1, '成员003 与成员001 的关系待考');
      const c2 = add('child', p1, '成员004', { fields: { gender: 'M' }, explicit: { gender: true } });
      const s2 = add('spouse', c2, '成员005', { fields: { gender: 'F' }, explicit: { gender: true } });
      add('child', c2, '成员006', { coParentRef: s2 });
      add('note', p1, '仅示意结构，不含真实信息');
      const p2 = add('person', root, '成员007', { fields: { gender: 'F' }, explicit: { gender: true } });
      add('child', p2, '成员008');
    }
    return nodes;
  }

  const TEMPLATES = [
    { id: 't1', name: '三代直系主干', desc: '祖辈夫妇 → 父辈夫妇 → 子辈，双亲齐全' },
    { id: 't2', name: '多子女与旁系分支', desc: '同胞、配偶与堂表结构，适合扩展支系' },
    { id: 't3', name: '再婚、继亲与单亲', desc: '多配偶、继子女与单亲并存的非血亲场景' },
    { id: 't4', name: '双支系起点与姻亲扩展', desc: '父系、母系双起点，含配偶侧亲属' },
    { id: 'blank', name: '空白支系', desc: '仅保留根节点，从零逐层搭建' }
  ];

  function loadFromExisting(state, rootPersonId, bindings, relationKeys) {
    const root = makeNode('family', null, '现有成员结构');
    const nodes = [root];
    const map = new Map();
    const owned = {};
    const b = bindings || {};

    function relKey(r) {
      return r.type === 'UNION'
        ? 'U:' + [r.from, r.to].sort().join('|')
        : 'P:' + r.from + '|' + r.to;
    }

    function attach(personId, parentId, type, depth, visited) {
      if (visited.has(personId)) return null;
      visited.add(personId);
      const p = state.persons.find((x) => x.id === personId);
      if (!p) return null;
      const fields = {};
      const explicit = {};
      FIELDS.forEach((f) => {
        fields[f] = p[f] == null ? (f === 'gender' ? 'U' : f === 'confidence' ? 'certain' : '') : p[f];
        if (fields[f] !== '' && fields[f] !== null) explicit[f] = true;
      });
      if (BD) {
        fields.birthDate = BD.isoOf(p);
        fields.birthDateMode = BD.modeOf(p);
        if (fields.birthDate) explicit.birthDate = true;
        if (fields.birthDateMode) explicit.birthDateMode = true;
      }
      const node = makeNode(type, parentId, p.name || '未命名', {
        fields, explicit, bind: { personId }, templatePlaceholder: false
      });
      nodes.push(node);
      map.set(personId, node.nodeId);

      (state.relations || []).filter((r) => r.type === 'UNION' && (r.from === personId || r.to === personId))
        .forEach((r) => {
          const sid = r.from === personId ? r.to : r.from;
          const sn = attach(sid, node.nodeId, 'spouse', depth + 1, visited);
          if (sn) {
            const snode = getNode(nodes, sn);
            snode.unionSubtype = r.subtype || 'married';
            owned[sn] = (owned[sn] || []).concat([relKey(r)]);
          }
        });

      (state.relations || []).filter((r) => r.type === 'PARENT_CHILD' && r.from === personId)
        .forEach((r) => {
          const cn = attach(r.to, node.nodeId, 'child', depth + 1, visited);
          if (cn) {
            const cnode = getNode(nodes, cn);
            cnode.childSubtype = r.subtype || 'biological';
            const spouseNodes = childrenOf(nodes, node.nodeId).filter((x) => x.type === 'spouse');
            const co = spouseNodes.find((s) => s.bind.personId === r.to || (state.relations || []).some((u) =>
              u.type === 'UNION' && ((u.from === s.bind.personId && u.to === r.to) || (u.to === s.bind.personId && u.from === r.to))));
            if (co) cnode.coParentRef = co.nodeId;
            owned[cn] = (owned[cn] || []).concat([relKey(r)]);
          }
        });
      return node.nodeId;
    }

    attach(rootPersonId, root.nodeId, 'person', 1, new Set());
    const mergedOwned = Object.assign({}, relationKeys || {});
    Object.keys(owned).forEach((k) => {
      mergedOwned[k] = Array.from(new Set((mergedOwned[k] || []).concat(owned[k])));
    });
    return { nodes, bindings: b, relationKeys: mergedOwned };
  }

  function relKey(r) {
    return r.type === 'UNION'
      ? 'U:' + [r.from, r.to].sort().join('|')
      : 'P:' + r.from + '|' + r.to;
  }

  function defaultPerson(id) {
    return {
      id, name: '', courtesyName: '', gender: 'U', birthDate: '', birthDateMode: '', birthMonth: null, birthDay: null,
      birthYear: null, deathYear: null, birthRank: '',
      birthPlace: '', deathPlace: '', occupation: '', bio: '', note: '', photo: '',
      confidence: 'certain', tags: [], createdAt: DB.now(), updatedAt: DB.now()
    };
  }

  function mergeNoteBlocks(original, blocks) {
    let text = String(original || '');
    const ownedMarks = blocks.map((b) => b.mark);
    text = text.split('\n').filter((line) => !ownedMarks.some((m) => line.startsWith(m))).join('\n').replace(/\n+$/, '');
    const add = blocks.filter((b) => b.text.trim()).map((b) => b.mark + b.text.trim());
    if (!add.length) return text;
    return (text ? text + '\n' : '') + add.join('\n');
  }

  function validateYear(val, label, errors) {
    if (val === null || val === '' || val === undefined) return null;
    const n = Number(val);
    if (!Number.isInteger(n) || n < 1000 || n > 2100) {
      errors.push(label + '必须为 1000–2100 之间的整数年份');
      return null;
    }
    return n;
  }

  function computePlan(nodes, state, bindings, relationKeys, ignorePlaceholders) {
    const byId = new Map(nodes.map((n) => [n.nodeId, n]));
    const errors = [];
    nodes.forEach((n) => {
      if (n.parentId && !byId.has(n.parentId)) {
        errors.push('节点「' + n.label + '」的父节点不存在');
        return;
      }
      const seen = new Set([n.nodeId]);
      let cur = n;
      while (cur && cur.parentId && byId.has(cur.parentId)) {
        if (seen.has(cur.parentId)) { errors.push('节点「' + n.label + '」的层级形成循环'); break; }
        seen.add(cur.parentId);
        cur = byId.get(cur.parentId);
      }
    });
    const existingPersons = new Map(state.persons.map((p) => [p.id, p]));
    const existingRelations = new Map((state.relations || []).map((r) => [relKey(r), r]));
    const order = flatPreorder(nodes);
    const pidOf = new Map();
    const personsToPut = [];
    const detailsPersons = [];
    const detailsRelations = [];
    const warnings = [];
    const newBindings = {};
    const newOwnedKeys = {};
    let ignoredCount = 0;

    order.forEach((nid) => {
      const n = byId.get(nid);
      if (!ENTITY_TYPES.includes(n.type)) return;
      if (ignorePlaceholders && isPlaceholderNode(n)) {
        ignoredCount++;
        return;
      }
      const boundId = n.bind && n.bind.personId && existingPersons.has(n.bind.personId) ? n.bind.personId : null;
      const pid = boundId || uid();
      pidOf.set(nid, pid);
      newBindings[nid] = pid;

      const existing = existingPersons.get(pid);
      const rec = existing ? Object.assign({}, existing) : defaultPerson(pid);
      const before = existing ? Object.assign({}, existing) : null;
      FIELDS.forEach((f) => {
        if (n.explicit[f] === true) rec[f] = n.fields[f];
      });
      if (!boundId && !n.explicit.name) rec.name = '';

      const noteChildren = childrenOf(nodes, nid).filter((c) => c.type === 'note');
      const blocks = noteChildren.map((c) => ({ mark: NOTE_MARK(c.nodeId), text: String(c.label || '') }));
      rec.note = mergeNoteBlocks(rec.note, blocks);

      const nodeTitle = '节点「' + (rec.name || n.label) + '」';
      let bdParsed = null;
      if (BD) {
        bdParsed = BD.parse(rec.birthDate, rec.birthDateMode);
        if (!bdParsed.ok) errors.push(nodeTitle + bdParsed.error);
        else Object.assign(rec, BD.apply(rec, bdParsed));
      }
      const by = BD ? (bdParsed ? bdParsed.year : null) : validateYear(rec.birthYear, nodeTitle + '出生年份', errors);
      const dy = validateYear(rec.deathYear, nodeTitle + '逝世年份', errors);
      rec.birthYear = by;
      rec.deathYear = dy;
      if (by !== null && dy !== null && dy < by) errors.push(nodeTitle + '逝世年份早于出生年份');
      if (!String(rec.name || '').trim()) errors.push('节点「' + n.label + '」缺少姓名，请填写后再同步或勾选忽略占位节点');

      const diffFields = FIELDS.concat(['note', 'birthMonth', 'birthDay']);
      const changed = !before || diffFields.some((f) => rec[f] !== before[f]);
      if (changed) {
        rec.updatedAt = DB.now();
        personsToPut.push(rec);
        const fmtVal = (f, v) => f === 'birthRank' ? (BR ? BR.of({ birthRank: v }) || '空' : (v || '空')) : (v || '空');
        detailsPersons.push({
          nodeId: nid, personId: pid, name: rec.name,
          status: before ? '更新' : '新增',
          changes: before ? diffFields.filter((f) => rec[f] !== before[f]).map((f) => f + '：' + fmtVal(f, before[f]) + ' → ' + fmtVal(f, rec[f])) : ['新建成员记录']
        });
      }
    });

    const desired = [];
    order.forEach((nid) => {
      const n = byId.get(nid);
      const parent = parentOf(nodes, nid);
      if (!parent) return;
      if (ignorePlaceholders && (isPlaceholderNode(n) || isPlaceholderNode(parent))) return;
      const pid = pidOf.get(nid);
      const ppid = pidOf.get(parent.nodeId);
      if (!pid || !ppid) return;

      if (n.type === 'spouse') {
        if (!ENTITY_TYPES.includes(parent.type)) { errors.push('配偶节点「' + n.label + '」的父节点不是成员'); return; }
        desired.push({ type: 'UNION', from: ppid, to: pid, subtype: n.unionSubtype, nodeId: nid });
        newOwnedKeys[nid] = (newOwnedKeys[nid] || []).concat(['U:' + [ppid, pid].sort().join('|')]);
      } else if (n.type === 'child') {
        if (!ENTITY_TYPES.includes(parent.type)) { errors.push('子女节点「' + n.label + '」的父节点不是成员'); return; }
        desired.push({ type: 'PARENT_CHILD', from: ppid, to: pid, subtype: n.childSubtype, nodeId: nid });
        newOwnedKeys[nid] = (newOwnedKeys[nid] || []).concat(['P:' + ppid + '|' + pid]);
        if (n.coParentRef && byId.has(n.coParentRef)) {
          const co = byId.get(n.coParentRef);
          const copid = pidOf.get(n.coParentRef);
          if (copid && copid !== ppid) {
            const valid = (parent.type === 'spouse' && co.nodeId === parent.nodeId) ||
              childrenOf(nodes, parent.nodeId).some((s) => s.nodeId === n.coParentRef && s.type === 'spouse');
            if (!valid) errors.push('子女节点「' + n.label + '」的第二父母引用不合法');
            else {
              desired.push({ type: 'PARENT_CHILD', from: copid, to: pid, subtype: n.childSubtype, nodeId: nid });
              newOwnedKeys[nid] = (newOwnedKeys[nid] || []).concat(['P:' + copid + '|' + pid]);
            }
          }
        }
      }
    });

    const desiredKeys = new Set();
    const relationsToPut = [];
    desired.forEach((d) => {
      const key = relKey(d);
      if (desiredKeys.has(key)) { errors.push('存在重复关系：' + d.from + ' → ' + d.to); return; }
      desiredKeys.add(key);
      const existing = existingRelations.get(key);
      if (existing) {
        if (existing.subtype !== d.subtype) {
          const upd = Object.assign({}, existing, { subtype: d.subtype, updatedAt: DB.now() });
          relationsToPut.push(upd);
          detailsRelations.push({ status: '更新', type: d.type, from: d.from, to: d.to, subtype: d.subtype, key });
        }
      } else {
        const rec = {
          id: uid(), type: d.type, from: d.from, to: d.to, subtype: d.subtype,
          startDate: '', endDate: '', place: '', note: '', confidence: 'certain',
          createdAt: DB.now(), updatedAt: DB.now()
        };
        relationsToPut.push(rec);
        detailsRelations.push({ status: '新增', type: d.type, from: d.from, to: d.to, subtype: d.subtype, key });
      }
    });

    const oldOwned = new Set();
    Object.keys(relationKeys || {}).forEach((nid) => (relationKeys[nid] || []).forEach((k) => oldOwned.add(k)));
    const relationsToDelete = [];
    oldOwned.forEach((key) => {
      if (!desiredKeys.has(key) && existingRelations.has(key)) {
        relationsToDelete.push(existingRelations.get(key).id);
        detailsRelations.push({ status: '删除', type: existingRelations.get(key).type, key });
      }
    });

    // 清理不再出现且无窗口外关系引用的已绑定成员
    const liveBindings = {};
    Object.keys(bindings || {}).forEach((nid) => {
      if (byId.has(nid) && pidOf.has(nid)) liveBindings[nid] = bindings[nid];
    });
    const desiredPids = new Set(pidOf.values());
    const deleteRelIds = new Set(relationsToDelete);
    const personsToDelete = [];
    Object.keys(liveBindings).forEach((nid) => {
      const pid = liveBindings[nid];
      if (desiredPids.has(pid) || !existingPersons.has(pid)) return;
      const external = (state.relations || []).filter((r) =>
        (r.from === pid || r.to === pid) && !deleteRelIds.has(r.id));
      if (!external.length) personsToDelete.push(pid);
    });

    const simPersons = new Map(existingPersons);
    personsToPut.forEach((p) => simPersons.set(p.id, p));
    personsToDelete.forEach((id) => simPersons.delete(id));
    const deletedRelSet = new Set(relationsToDelete);
    const simRelations = (state.relations || []).filter((r) => !deletedRelSet.has(r.id)).concat(relationsToPut);
    const simIndex = K.buildIndex({ persons: Array.from(simPersons.values()), relations: simRelations });

    simRelations.forEach((r) => {
      if (r.from === r.to) errors.push('关系两端为同一成员');
      if (!simIndex.persons.has(r.from) || !simIndex.persons.has(r.to)) errors.push('关系存在悬空端点');
      const desc = K.descendants(simIndex, r.to);
      if (r.type === 'PARENT_CHILD' && desc.has(r.from)) errors.push('该亲子关系会形成辈分循环，请检查父母与子女方向');
      const pf = simIndex.persons.get(r.from), cf = simIndex.persons.get(r.to);
      if (r.type === 'PARENT_CHILD' && pf && cf && pf.birthYear != null && cf.birthYear != null && pf.birthYear > cf.birthYear - 12) {
        warnings.push('「' + (pf.name || '未命名') + '」与「' + (cf.name || '未命名') + '」出生年份相差不足 12 年，请核对');
      }
    });
    const seen = new Set();
    simRelations.forEach((r) => {
      const k = relKey(r);
      if (seen.has(k)) errors.push('同步后存在重复关系：' + k);
      seen.add(k);
    });

    Object.keys(newOwnedKeys).forEach((nid) => {
      if (newBindings[nid]) {
        const keys = newOwnedKeys[nid].filter((k) => desiredKeys.has(k));
        if (keys.length) newOwnedKeys[nid] = Array.from(new Set(keys));
        else delete newOwnedKeys[nid];
      }
    });

    const finalBindings = {};
    Object.assign(finalBindings, liveBindings, newBindings);
    personsToDelete.forEach((pid) => {
      Object.keys(finalBindings).forEach((nid) => { if (finalBindings[nid] === pid) delete finalBindings[nid]; });
    });
    const finalOwned = {};
    Object.assign(finalOwned, relationKeys || {});
    Object.keys(finalOwned).forEach((nid) => {
      finalOwned[nid] = (finalOwned[nid] || []).filter((k) => !relationsToDelete.includes(k) && desiredKeys.has(k));
      if (!finalOwned[nid].length) delete finalOwned[nid];
    });
    Object.keys(newOwnedKeys).forEach((nid) => {
      finalOwned[nid] = Array.from(new Set((finalOwned[nid] || []).concat(newOwnedKeys[nid])));
    });

    const report = {
      addedPersons: detailsPersons.filter((d) => d.status === '新增').length,
      updatedPersons: detailsPersons.filter((d) => d.status === '更新').length,
      ignoredPlaceholders: ignoredCount,
      addedRelations: detailsRelations.filter((d) => d.status === '新增').length,
      updatedRelations: detailsRelations.filter((d) => d.status === '更新').length,
      deletedRelations: detailsRelations.filter((d) => d.status === '删除').length,
      deletedPersons: personsToDelete.length,
      errors, warnings
    };
    return {
      personsToPut, relationsToPut, relationsToDelete, personsToDelete,
      bindings: finalBindings, relationKeys: finalOwned,
      detailsPersons, detailsRelations, report,
      revision: '新增成员 ' + report.addedPersons + '、更新成员 ' + report.updatedPersons +
        '、新增关系 ' + report.addedRelations + '、删除关系 ' + report.deletedRelations
    };
  }

  function renderCanvas() {
    const nodes = draft.nodes;
    const order = flatPreorder(nodes);
    const byId = new Map(nodes.map((n) => [n.nodeId, n]));
    return order.map((id, i) => {
      const n = byId.get(id);
      const depth = depthOf(nodes, id);
      const siblings = childrenOf(nodes, n.parentId);
      const last = siblings.length ? siblings[siblings.length - 1].nodeId === id : true;
      const glyph = depth === 0 ? '◆' : (last ? '└─' : '├─');
      const badge = TYPE_LABEL[n.type] || n.type;
      const bound = ENTITY_TYPES.includes(n.type)
        ? (n.bind && n.bind.personId ? '<span class="mm-flag">已同步</span>' : '<span class="mm-flag mm-flag-new">待创建</span>')
        : '';
      const ph = isPlaceholderNode(n) ? '<span class="mm-flag mm-flag-ph">占位</span>' : '';
      const co = n.coParentRef && byId.has(n.coParentRef) ? '<span class="mm-flag">双亲：' + esc(byId.get(n.coParentRef).label) + '</span>' : '';
      return '<div class="mm-row' + (draft.selectedId === id ? ' selected' : '') + '" data-mm="select" data-id="' + esc(id) + '"' +
        ' style="padding-left:' + (10 + depth * 22) + 'px">' +
        '<span class="mm-glyph">' + glyph + '</span>' +
        '<span class="mm-badge mm-' + n.type + '">' + badge + '</span>' +
        '<span class="mm-label">' + esc(n.label || '未命名') + '</span>' + bound + ph + co + '</div>';
    }).join('');
  }

  function optionsForCoParent(n) {
    const parent = parentOf(draft.nodes, n.nodeId);
    if (!parent) return '<option value="">（无）</option>';
    const byId = new Map(draft.nodes.map((x) => [x.nodeId, x]));
    const candidates = parent.type === 'spouse'
      ? [parent]
      : childrenOf(draft.nodes, parent.nodeId).filter((c) => c.type === 'spouse');
    if (!candidates.length) return '<option value="">（父节点下暂无配偶节点）</option>';
    return '<option value="">（不关联第二父母）</option>' + candidates.map((c) =>
      '<option value="' + esc(c.nodeId) + '"' + (n.coParentRef === c.nodeId ? ' selected' : '') + '>' + esc(c.label) + '</option>').join('');
  }

  function renderEditor() {
    const n = getNode(draft.nodes, draft.selectedId);
    if (!n) return '<div class="empty">请选择一个节点进行编辑</div>';
    if (n.type === 'family') {
      return '<div class="mm-editor-title">支系根节点</div>' +
        '<div class="field"><label>支系名称（仅作窗口内分组，不写入成员表）</label><input type="text" data-mm-field="label" value="' + esc(n.label) + '"></div>' +
        '<p class="card-desc">在根节点下添加「成员」节点，再为成员添加配偶、子女或备注。</p>';
    }
    if (n.type === 'note') {
      return '<div class="mm-editor-title">备注节点（叶子）</div>' +
        '<div class="field"><label>备注内容（同步时按节点标记追加到所属成员，不覆盖原有文本）</label><textarea data-mm-field="label">' + esc(n.label) + '</textarea></div>';
    }
    const birthMode = BD ? BD.modeOf(n.fields) : '';
    const birthDate = BD ? (n.fields.birthDate || BD.isoOf(n.fields)) : (n.fields.birthYear == null ? '' : n.fields.birthYear);
    const death = n.fields.deathYear == null ? '' : n.fields.deathYear;
    const subtypeHtml = n.type === 'spouse'
      ? '<div class="field"><label>婚姻关系</label><select data-mm-field="unionSubtype">' +
        [['married', '婚姻'], ['divorced', '离异'], ['partner', '伴侣']].map((o) =>
          '<option value="' + o[0] + '"' + (n.unionSubtype === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></div>'
      : n.type === 'child'
        ? '<div class="field"><label>亲子关系</label><select data-mm-field="childSubtype">' +
          [['biological', '亲生'], ['adoptive', '收养'], ['step', '继亲'], ['unknown', '未详']].map((o) =>
            '<option value="' + o[0] + '"' + (n.childSubtype === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></div>' +
          '<div class="field"><label>第二父母（可选，生成第二条亲子边）</label><select data-mm-field="coParentRef">' + optionsForCoParent(n) + '</select></div>'
        : '';
    return '<div class="mm-editor-title">节点属性 · ' + esc(TYPE_LABEL[n.type]) +
      (n.bind && n.bind.personId ? ' <span class="tag tag-accent">已关联现有成员</span>' : ' <span class="tag">新节点</span>') + '</div>' +
      '<div class="field"><label>姓名 *</label><input type="text" data-mm-field="name" value="' + esc(n.fields.name || '') + '" placeholder="真实姓名仅在本机填写"></div>' +
      '<div class="field-row"><div class="field"><label>性别</label><select data-mm-field="gender">' +
        ['U', 'M', 'F'].map((g) => '<option value="' + g + '"' + (n.fields.gender === g ? ' selected' : '') + '>' + (g === 'M' ? '男' : g === 'F' ? '女' : '未详') + '</option>').join('') + '</select></div>' +
        '<div class="field"><label>出生日期</label>' +
          '<select class="date-mode-select" data-mm-field="birthDateMode" aria-label="出生日期形式">' + (BD ? BD.optionsHtml(birthMode, true) : '') + '</select>' +
          '<input type="text" class="date-input" data-mm-field="birthDate" value="' + esc(birthDate) + '" placeholder="' + esc(BD ? BD.placeholderOf(birthMode) : '如 1975-06') + '" inputmode="numeric">' +
          '<div class="field-hint" id="mm-bdate-hint">' + esc(BD ? BD.hintOf(birthMode) : '') + '</div></div>' +
        '<div class="field"><label>逝世年份</label><input type="number" data-mm-field="deathYear" value="' + esc(death) + '"></div></div>' +
      '<div class="field-row-2"><div class="field"><label>出生地</label><input type="text" data-mm-field="birthPlace" value="' + esc(n.fields.birthPlace || '') + '"></div>' +
        '<div class="field"><label>职业 / 身份</label><input type="text" data-mm-field="occupation" value="' + esc(n.fields.occupation || '') + '"></div></div>' +
      '<div class="field"><label>子女排行标识（可选，按性别与出生顺序）</label><select data-mm-field="birthRank">' + BR.optionsHtml(n.fields.birthRank, true) + '</select></div>' +
      subtypeHtml +
      '<div class="field"><label>可信度</label><select data-mm-field="confidence">' +
        [['certain', '确定'], ['probable', '较可能'], ['uncertain', '待考']].map((o) =>
          '<option value="' + o[0] + '"' + (n.fields.confidence === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></div>' +
      '<div class="field"><label>成员备注</label><textarea data-mm-field="note">' + esc(n.fields.note || '') + '</textarea></div>' +
      '<p class="card-desc">未修改的字段保持原有值，不会被模板占位或空白覆盖。</p>';
  }

  function renderWindow() {
    const n = getNode(draft.nodes, draft.selectedId);
    const allowed = n ? (ALLOWED[n.type] || []) : [];
    const tplOptions = '<option value="">选择模板快速初始化结构…</option>' + TEMPLATES.map((t) =>
      '<option value="' + t.id + '">' + esc(t.name) + ' — ' + esc(t.desc) + '</option>').join('');
    const personOptions = stateRef.persons.slice().sort((a, b) => (a.birthYear || 9999) - (b.birthYear || 9999))
      .map((p) => '<option value="' + esc(p.id) + '">' + esc(p.name || '未命名') + '（' + esc(BD ? BD.formatLifespan(p) : ([p.birthYear, p.deathYear].filter((x) => x != null).join('–') || '年份未详')) + '）</option>').join('');
    const plan = computePlan(draft.nodes, stateRef, draft.bindings, draft.relationKeys, draft.ignorePlaceholders);
    lastPlan = plan;
    const errHtml = plan.report.errors.length
      ? '<div class="notice notice-danger">' + plan.report.errors.slice(0, 4).map(esc).join('；') + (plan.report.errors.length > 4 ? '（另有 ' + (plan.report.errors.length - 4) + ' 项）' : '') + '</div>'
      : '';

    const host = document.getElementById('modal-root');
    host.innerHTML = '<div class="mm-overlay"><div class="mm-window" id="mm-window">' +
      '<div class="mm-head"><div><h2>层级结构录入</h2><p class="card-desc">类思维导图节点编辑 · 模板初始化 · 保存后增量同步到本机数据</p></div>' +
        '<button class="icon-btn" data-mm="cancel" aria-label="关闭">×</button></div>' +
      '<div class="mm-topbar">' +
        '<select id="mm-template" style="max-width:320px">' + tplOptions + '</select>' +
        '<button class="btn btn-sm" data-mm="apply-template">应用模板</button>' +
        '<select id="mm-load" style="max-width:220px"><option value="">从现有成员载入…</option>' + personOptions + '</select>' +
        '<button class="btn btn-sm" data-mm="load-existing">载入结构</button>' +
        '<button class="btn btn-sm" data-mm="clear">清空草稿</button>' +
        '<label class="checkbox-line" style="font-size:12px"><input type="checkbox" data-mm-toggle="ignorePlaceholders"' + (draft.ignorePlaceholders ? ' checked' : '') + '>忽略未填写占位节点</label>' +
      '</div>' +
      '<div class="mm-ops">' +
        (allowed.includes('person') ? '<button class="btn btn-sm" data-mm="add-person">＋ 成员</button>' : '') +
        (allowed.includes('child') ? '<button class="btn btn-sm" data-mm="add-child">＋ 子女</button>' : '') +
        (allowed.includes('spouse') ? '<button class="btn btn-sm" data-mm="add-spouse">＋ 配偶</button>' : '') +
        (allowed.includes('note') ? '<button class="btn btn-sm" data-mm="add-note">＋ 备注</button>' : '') +
        '<button class="btn btn-sm" data-mm="add-sibling"' + (n && n.type === 'family' ? ' disabled' : '') + '>＋ 同级</button>' +
        '<button class="btn btn-sm" data-mm="outdent">↑ 提升层级</button>' +
        '<button class="btn btn-sm" data-mm="indent">↓ 降低层级</button>' +
        '<button class="btn btn-sm btn-danger" data-mm="remove"' + (n && n.type === 'family' ? ' disabled' : '') + '>删除节点及子树</button>' +
      '</div>' +
      '<div class="mm-body">' +
        '<div class="mm-canvas" id="mm-canvas">' + renderCanvas() + '</div>' +
        '<div class="mm-editor" id="mm-editor">' + renderEditor() + '</div>' +
      '</div>' +
      '<div class="mm-foot">' +
        '<div class="mm-status"><span>节点 ' + draft.nodes.length + ' · 新增成员 ' + plan.report.addedPersons + ' · 更新成员 ' + plan.report.updatedPersons +
          ' · 新增关系 ' + plan.report.addedRelations + (plan.report.deletedRelations ? ' · 删除关系 ' + plan.report.deletedRelations : '') +
          (plan.report.ignoredPlaceholders ? ' · 忽略占位 ' + plan.report.ignoredPlaceholders : '') + '</span>' + errHtml + '</div>' +
        '<div class="mm-foot-actions"><button class="btn" data-mm="cancel">取消（不落盘）</button>' +
          '<button class="btn btn-primary" data-mm="preview">保存并同步…</button></div>' +
      '</div>' +
      '<div id="mm-preview-root"></div>' +
    '</div></div>';
  }

  function refreshStatus() {
    const plan = computePlan(draft.nodes, stateRef, draft.bindings, draft.relationKeys, draft.ignorePlaceholders);
    lastPlan = plan;
    const status = document.querySelector('.mm-status > span');
    if (status) status.textContent = '节点 ' + draft.nodes.length + ' · 新增成员 ' + plan.report.addedPersons +
      ' · 更新成员 ' + plan.report.updatedPersons + ' · 新增关系 ' + plan.report.addedRelations +
      (plan.report.deletedRelations ? ' · 删除关系 ' + plan.report.deletedRelations : '') +
      (plan.report.ignoredPlaceholders ? ' · 忽略占位 ' + plan.report.ignoredPlaceholders : '');
    const old = document.querySelector('.mm-status .notice');
    if (old) old.remove();
    if (plan.report.errors.length) {
      const div = document.createElement('div');
      div.className = 'notice notice-danger';
      div.textContent = plan.report.errors.slice(0, 3).join('；');
      document.querySelector('.mm-status').appendChild(div);
    }
  }

  function nameOfPerson(pid) {
    const p = stateRef.persons.find((x) => x.id === pid);
    if (p) return p.name || '未命名';
    const rec = lastPlan && lastPlan.personsToPut.find((x) => x.id === pid);
    return rec ? rec.name : pid;
  }

  function showPreview() {
    const plan = computePlan(draft.nodes, stateRef, draft.bindings, draft.relationKeys, draft.ignorePlaceholders);
    lastPlan = plan;
    if (plan.report.errors.length) {
      refreshStatus();
      return alert('同步前校验未通过：\n• ' + plan.report.errors.slice(0, 8).join('\n• ') + '\n\n请修正后再保存。');
    }
    const r = plan.report;
    const hasChanges = plan.personsToPut.length || plan.relationsToPut.length || plan.relationsToDelete.length || plan.personsToDelete.length;
    if (!hasChanges) return alert('当前草稿与本机数据一致，没有需要同步的变更。');
    const personRows = plan.detailsPersons.map((d) =>
      '<div class="list-row"><div><strong>' + esc(d.name) + '</strong> <span class="tag">' + d.status + '</span>' +
      '<div class="list-meta">' + esc(d.changes.slice(0, 3).join('；')) + '</div></div></div>').join('') || '<div class="empty">成员无变更</div>';
    const relRows = plan.detailsRelations.map((d) =>
      '<div class="list-row"><span><span class="tag">' + d.status + '</span> ' + esc(d.type === 'UNION' ? '配偶' : '亲子') + ' · ' +
      esc(d.from ? nameOfPerson(d.from) : '') + (d.type === 'UNION' ? ' ↔ ' : ' → ') + esc(d.to ? nameOfPerson(d.to) : '') +
      (d.subtype ? '（' + esc(d.subtype) + '）' : '') + '</span></div>').join('') || '<div class="empty">关系无变更</div>';
    const warnHtml = plan.report.warnings.length
      ? '<div class="notice notice-warn">' + plan.report.warnings.slice(0, 5).map(esc).join('；') + '</div>' +
        '<label class="checkbox-line" style="margin-top:8px"><input type="checkbox" id="mm-ack-warn">我已核对上述警告</label>'
      : '';
    document.getElementById('mm-preview-root').innerHTML =
      '<div class="mm-preview-backdrop"><div class="mm-preview">' +
        '<div class="card-head"><h3>同步差异预览</h3><button class="icon-btn" data-mm="close-preview" aria-label="返回编辑">×</button></div>' +
        '<div class="grid grid-4" style="margin-bottom:12px">' +
          '<div class="metric"><div class="metric-label">新增成员</div><div class="metric-value">' + r.addedPersons + '</div></div>' +
          '<div class="metric"><div class="metric-label">更新成员</div><div class="metric-value">' + r.updatedPersons + '</div></div>' +
          '<div class="metric"><div class="metric-label">新增关系</div><div class="metric-value">' + r.addedRelations + '</div></div>' +
          '<div class="metric"><div class="metric-label">删除关系</div><div class="metric-value">' + r.deletedRelations + '</div></div>' +
        '</div>' +
        (plan.report.warnings.length ? warnHtml : '') +
        '<h3 style="margin:12px 0 6px">成员变更</h3><div class="list mm-diff-list">' + personRows + '</div>' +
        '<h3 style="margin:12px 0 6px">关系变更</h3><div class="list mm-diff-list">' + relRows + '</div>' +
        '<p class="card-desc" style="margin-top:10px">同步在单个本地事务内完成；取消不产生任何数据库写入。</p>' +
        '<div class="modal-foot"><button class="btn" data-mm="close-preview">返回编辑</button>' +
          '<button class="btn btn-primary" data-mm="commit">确认同步</button></div>' +
      '</div></div>';
  }

  function commit() {
    const ack = document.getElementById('mm-ack-warn');
    if (ack && !ack.checked) return alert('请先勾选「我已核对上述警告」');
    const plan = lastPlan;
    if (!plan) return;
    const btn = document.querySelector('[data-mm="commit"]');
    if (btn) { btn.disabled = true; btn.textContent = '正在同步…'; }
    DB.commitBatch(plan).then(() => {
      draft.bindings = Object.assign({}, plan.bindings);
      draft.relationKeys = Object.assign({}, plan.relationKeys);
      const report = plan.report;
      close();
      if (onSavedRef) onSavedRef(report);
    }).catch((e) => {
      if (btn) { btn.disabled = false; btn.textContent = '确认同步'; }
      alert('同步失败，未写入任何数据：' + (e && e.message ? e.message : String(e)));
    });
  }

  function close() {
    draft = null;
    onSavedRef = null;
    const host = document.getElementById('modal-root');
    if (host) host.innerHTML = '';
  }

  function addNode(type) {
    const sel = getNode(draft.nodes, draft.selectedId);
    if (!sel) return;
    if (!(ALLOWED[sel.type] || []).includes(type)) return alert('当前节点下不能添加「' + TYPE_LABEL[type] + '」节点');
    const label = type === 'note' ? '填写备注内容' : '填写姓名';
    const n = makeNode(type, sel.nodeId, label, { templatePlaceholder: type !== 'note' });
    if (type === 'note') n.explicit.label = true;
    draft.nodes.push(n);
    draft.selectedId = n.nodeId;
    if (type !== 'note') {
      const p = document.getElementById('mm-window');
      if (p) setTimeout(() => { const inp = p.querySelector('[data-mm-field="name"]'); if (inp) inp.focus(); }, 0);
    }
    renderWindow();
  }

  function addSibling() {
    const sel = getNode(draft.nodes, draft.selectedId);
    if (!sel || !sel.parentId || sel.type === 'family') return alert('根节点不能添加同级');
    const parent = parentOf(draft.nodes, sel.nodeId);
    if (!parent || !(ALLOWED[parent.type] || []).includes(sel.type)) return alert('父节点下不允许添加同类型节点');
    const n = makeNode(sel.type, sel.parentId, sel.type === 'note' ? '填写备注内容' : '填写姓名', {
      unionSubtype: sel.unionSubtype, childSubtype: sel.childSubtype,
      templatePlaceholder: sel.type !== 'note'
    });
    draft.nodes.push(n);
    draft.selectedId = n.nodeId;
    renderWindow();
  }

  function outdent() {
    const sel = getNode(draft.nodes, draft.selectedId);
    if (!sel || sel.type === 'family') return alert('根节点不能提升层级');
    const parent = parentOf(draft.nodes, sel.nodeId);
    if (!parent) return;
    const grand = parentOf(draft.nodes, parent.nodeId);
    if (!grand || !(ALLOWED[grand.type] || []).includes(sel.type)) {
      return alert('提升后「' + TYPE_LABEL[sel.type] + '」不能挂在「' + TYPE_LABEL[grand ? grand.type : '?'] + '」下，请先调整节点类型或位置');
    }
    if (isDescendant(draft.nodes, sel.nodeId, grand.nodeId)) return alert('不能将节点提升到自己的后代之下');
    sel.parentId = grand.nodeId;
    if (sel.coParentRef && !validCoParent(sel)) sel.coParentRef = null;
    renderWindow();
  }

  function indent() {
    const sel = getNode(draft.nodes, draft.selectedId);
    if (!sel || sel.type === 'family') return alert('根节点不能降低层级');
    const siblings = childrenOf(draft.nodes, sel.parentId);
    const idx = siblings.findIndex((x) => x.nodeId === sel.nodeId);
    if (idx <= 0) return alert('没有可挂载的前一同级节点');
    const prev = siblings[idx - 1];
    if (isDescendant(draft.nodes, sel.nodeId, prev.nodeId)) return alert('不能降低到自己的后代之下');
    if (!(ALLOWED[prev.type] || []).includes(sel.type)) {
      return alert('不能将「' + TYPE_LABEL[sel.type] + '」挂到「' + TYPE_LABEL[prev.type] + '」下；如需亲子关系请使用「＋ 子女」');
    }
    sel.parentId = prev.nodeId;
    if (sel.coParentRef && !validCoParent(sel)) sel.coParentRef = null;
    renderWindow();
  }

  function validCoParent(n) {
    const parent = parentOf(draft.nodes, n.nodeId);
    if (!parent) return false;
    return parent.type === 'spouse'
      ? n.coParentRef === parent.nodeId
      : childrenOf(draft.nodes, parent.nodeId).some((s) => s.nodeId === n.coParentRef && s.type === 'spouse');
  }

  function removeSelected() {
    const sel = getNode(draft.nodes, draft.selectedId);
    if (!sel || sel.type === 'family') return alert('根节点不可删除');
    const descendants = subtreeIds(draft.nodes, sel.nodeId).length - 1;
    if (!window.confirm('确定删除「' + (sel.label || '未命名') + '」' + (descendants ? '及其下 ' + descendants + ' 个子节点' : '') + '？此操作仅影响窗口草稿，取消窗口不会落盘。')) return;
    const ids = new Set(subtreeIds(draft.nodes, sel.nodeId));
    draft.nodes = draft.nodes.filter((n) => !ids.has(n.nodeId));
    draft.nodes.forEach((n) => { if (n.coParentRef && ids.has(n.coParentRef)) n.coParentRef = null; });
    draft.selectedId = draft.nodes[0] ? draft.nodes[0].nodeId : null;
    renderWindow();
  }

  function applyTemplate(id) {
    const tpl = TEMPLATES.find((t) => t.id === id);
    if (!tpl) return;
    if (draft.nodes.length > 1 && !window.confirm('应用模板将重置当前草稿（不改动已保存数据），继续？')) return;
    draft.nodes = buildTemplate(id);
    draft.selectedId = draft.nodes.length > 1 ? draft.nodes[1].nodeId : draft.nodes[0].nodeId;
    draft.bindings = {};
    draft.relationKeys = {};
    renderWindow();
  }

  function onFieldInput(el) {
    const f = el.dataset.mmField;
    const n = getNode(draft.nodes, draft.selectedId);
    if (!n) return;
    if (f === 'label') {
      n.label = el.value;
      if (n.type === 'note') n.explicit.label = true;
      const row = document.querySelector('.mm-row[data-id="' + n.nodeId + '"] .mm-label');
      if (row) row.textContent = n.label || '未命名';
    } else if (f === 'name') {
      n.fields.name = el.value;
      n.label = el.value;
      n.explicit.name = true;
      n.templatePlaceholder = false;
      const row = document.querySelector('.mm-row[data-id="' + n.nodeId + '"] .mm-label');
      if (row) row.textContent = n.label || '未命名';
      const flags = document.querySelector('.mm-row[data-id="' + n.nodeId + '"] .mm-flag-ph');
      if (flags) flags.remove();
    } else if (f === 'coParentRef') {
      n.coParentRef = el.value || null;
    } else if (f === 'unionSubtype' || f === 'childSubtype') {
      n[f] = el.value;
    } else if (f === 'birthYear' || f === 'deathYear') {
      const v = el.value.trim();
      n.fields[f] = v === '' ? null : v;
      n.explicit[f] = v !== '';
    } else if (f === 'birthDateMode' || f === 'birthDate') {
      n.fields[f] = el.value;
      n.explicit[f] = true;
      if (BD) {
        const input = document.querySelector('[data-mm-field="birthDate"]');
        const hint = document.getElementById('mm-bdate-hint');
        const mode = n.fields.birthDateMode || '';
        const res = BD.parse(String(n.fields.birthDate || '').trim(), mode);
        if (input) {
          input.placeholder = BD.placeholderOf(mode);
          input.classList.toggle('is-error', !res.ok);
        }
        if (hint) {
          hint.textContent = res.ok ? BD.hintOf(mode) : res.error;
          hint.classList.toggle('is-error', !res.ok);
        }
      }
    } else {
      n.fields[f] = el.value;
      // 排行标识允许显式清空，其余文本字段留空表示沿用原值
      n.explicit[f] = f === 'birthRank' ? true : el.value !== '';
    }
    refreshStatus();
  }

  document.addEventListener('click', (ev) => {
    const t = ev.target.closest('[data-mm]');
    if (!t || !draft) return;
    ev.stopPropagation();
    const act = t.dataset.mm;
    switch (act) {
      case 'cancel': close(); break;
      case 'select': draft.selectedId = t.dataset.id; renderWindow(); break;
      case 'apply-template': applyTemplate(document.getElementById('mm-template').value); break;
      case 'load-existing': {
        const pid = document.getElementById('mm-load').value;
        if (!pid) return alert('请先选择一位现有成员');
        const loaded = loadFromExisting(stateRef, pid, draft.bindings, draft.relationKeys);
        draft.nodes = loaded.nodes;
        draft.bindings = loaded.bindings;
        draft.relationKeys = loaded.relationKeys;
        draft.selectedId = loaded.nodes[1] ? loaded.nodes[1].nodeId : loaded.nodes[0].nodeId;
        renderWindow();
        break;
      }
      case 'clear':
        if (window.confirm('清空窗口草稿？不会改动已保存数据。')) {
          draft.nodes = buildTemplate('blank');
          draft.selectedId = draft.nodes[0].nodeId;
          draft.bindings = {};
          draft.relationKeys = {};
          renderWindow();
        }
        break;
      case 'add-person': addNode('person'); break;
      case 'add-child': addNode('child'); break;
      case 'add-spouse': addNode('spouse'); break;
      case 'add-note': addNode('note'); break;
      case 'add-sibling': addSibling(); break;
      case 'outdent': outdent(); break;
      case 'indent': indent(); break;
      case 'remove': removeSelected(); break;
      case 'preview': showPreview(); break;
      case 'close-preview': document.getElementById('mm-preview-root').innerHTML = ''; break;
      case 'commit': commit(); break;
      default: break;
    }
  });

  document.addEventListener('input', (ev) => {
    if (!draft || !ev.target.dataset || !ev.target.dataset.mmField) return;
    ev.stopPropagation();
    onFieldInput(ev.target);
  });

  document.addEventListener('change', (ev) => {
    if (!draft) return;
    if (ev.target.dataset && ev.target.dataset.mmToggle === 'ignorePlaceholders') {
      draft.ignorePlaceholders = ev.target.checked;
      renderWindow();
      return;
    }
    if (ev.target.dataset && ev.target.dataset.mmField) {
      onFieldInput(ev.target);
      if (['gender', 'confidence', 'birthRank', 'unionSubtype', 'childSubtype', 'coParentRef'].includes(ev.target.dataset.mmField)) renderWindow();
    }
  });

  function open(state, onSaved) {
    stateRef = state;
    onSavedRef = onSaved;
    return Promise.all([DB.getMeta('mindmapBindings'), DB.getMeta('mindmapRelationKeys')])
      .then(([bindings, relationKeys]) => {
        draft = {
          nodes: buildTemplate('t1'),
          selectedId: null,
          bindings: bindings || {},
          relationKeys: relationKeys || {},
          ignorePlaceholders: true
        };
        draft.selectedId = draft.nodes[1] ? draft.nodes[1].nodeId : draft.nodes[0].nodeId;
        renderWindow();
      });
  }

  global.MindMap = { open, close, TEMPLATES, computePlan, buildTemplate, loadFromExisting };
})(window);
