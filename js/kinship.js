(function (global) {
  'use strict';

  function buildIndex(state) {
    const persons = new Map((state.persons || []).map((p) => [p.id, p]));
    const parentToChildren = new Map();
    const childToParents = new Map();
    const unions = new Map();
    const adj = new Map();

    function push(map, key, val) {
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(val);
    }
    persons.forEach((_, id) => adj.set(id, []));

    (state.relations || []).forEach((r) => {
      if (!persons.has(r.from) || !persons.has(r.to) || r.from === r.to) return;
      if (r.type === 'PARENT_CHILD') {
        push(parentToChildren, r.from, { id: r.to, rel: r });
        push(childToParents, r.to, { id: r.from, rel: r });
        push(adj, r.from, { to: r.to, kind: 'DOWN', edge: r });
        push(adj, r.to, { to: r.from, kind: 'UP', edge: r });
      } else if (r.type === 'UNION') {
        push(unions, r.from, { id: r.to, rel: r });
        push(unions, r.to, { id: r.from, rel: r });
        push(adj, r.from, { to: r.to, kind: 'SPOUSE', edge: r });
        push(adj, r.to, { to: r.from, kind: 'SPOUSE', edge: r });
      }
    });

    return { persons, parentToChildren, childToParents, unions, adj };
  }

  function neighbors(index, id) {
    return (index.adj.get(id) || []).map((e) => Object.assign({}, e, { from: id, to: e.to }));
  }

  function traverse(index, start, direction) {
    const dist = new Map([[start, 0]]);
    const queue = [start];
    while (queue.length) {
      const cur = queue.shift();
      const d = dist.get(cur);
      for (const e of neighbors(index, cur)) {
        if (e.kind !== direction) continue;
        if (!dist.has(e.to)) { dist.set(e.to, d + 1); queue.push(e.to); }
      }
    }
    dist.delete(start);
    return dist;
  }

  function parents(index, id) { return (index.childToParents.get(id) || []).map((x) => x.id); }
  function children(index, id) { return (index.parentToChildren.get(id) || []).map((x) => x.id); }
  function spouses(index, id) { return (index.unions.get(id) || []).map((x) => x.id); }
  function ancestors(index, id) { return traverse(index, id, 'UP'); }
  function descendants(index, id) { return traverse(index, id, 'DOWN'); }

  function siblings(index, id) {
    const ps = parents(index, id);
    const out = new Set();
    ps.forEach((p) => children(index, p).forEach((c) => { if (c !== id) out.add(c); }));
    return Array.from(out);
  }

  function commonAncestors(index, a, b) {
    const aa = ancestors(index, a);
    const bb = ancestors(index, b);
    const out = [];
    aa.forEach((da, id) => {
      if (bb.has(id)) out.push({ id, depthA: da, depthB: bb.get(id), total: da + bb.get(id) });
    });
    return out.sort((x, y) => x.total - y.total);
  }

  function shortestPath(index, a, b) {
    if (a === b) return [];
    const prev = new Map([[a, null]]);
    const queue = [a];
    while (queue.length) {
      const cur = queue.shift();
      if (cur === b) break;
      for (const e of neighbors(index, cur)) {
        if (!prev.has(e.to)) {
          prev.set(e.to, { from: cur, step: e });
          queue.push(e.to);
        }
      }
    }
    if (!prev.has(b)) return null;
    const steps = [];
    let cur = b;
    while (prev.get(cur)) {
      const item = prev.get(cur);
      steps.push(item.step);
      cur = item.from;
    }
    return steps.reverse();
  }

  function genderOf(index, id) {
    const p = index.persons.get(id);
    return p && p.gender ? p.gender : 'U';
  }

  function birthYearOf(index, id) {
    const p = index.persons.get(id);
    const y = p && p.birthYear;
    return typeof y === 'number' && !isNaN(y) ? y : null;
  }

  function elderSiblingTerm(index, subject, target, male, female, equal) {
    const ys = birthYearOf(index, subject);
    const yt = birthYearOf(index, target);
    if (ys !== null && yt !== null && ys !== yt) {
      const older = yt < ys;
      return older ? (male === 'M' ? '哥哥' : '姐姐') : (male === 'M' ? '弟弟' : '妹妹');
    }
    return male === 'M' ? '兄弟' : '姐妹';
  }

  function ancestorTerm(g, u, maternalLine) {
    if (u === 1) return g === 'M' ? '父亲' : g === 'F' ? '母亲' : '父母';
    const base = u === 2 ? (maternalLine ? '外祖父' : '祖父')
      : u === 3 ? (maternalLine ? '外曾祖父' : '曾祖父')
      : u === 4 ? (maternalLine ? '外高祖父' : '高祖父') : null;
    if (base) return base.replace(/父$/, g === 'F' ? '母' : '父');
    return '第' + u + '代' + (maternalLine ? '外' : '') + '祖辈（' + (g === 'M' ? '男' : g === 'F' ? '女' : '性别未详') + '）';
  }

  function descendantTerm(g, d, viaFemale) {
    const isFemale = g === 'F';
    const child = isFemale ? '女儿' : g === 'M' ? '儿子' : '孩子';
    if (d === 1) return child;
    const prefix = viaFemale ? '外' : '';
    if (d === 2) return prefix + (isFemale ? '孙女' : '孙子');
    if (d === 3) return prefix + '曾' + (isFemale ? '孙女' : '孙子');
    if (d === 4) return prefix + '玄' + (isFemale ? '孙女' : '孙子');
    return '第' + d + '代' + prefix + '后裔';
  }

  function bloodTerm(index, a, b, steps) {
    let up = 0;
    let best = 0;
    steps.forEach((s, i) => { if (s.kind === 'UP') up++; if (up > best) best = up; });
    const split = steps.map((s, i) => ({ s, i })).filter((x) => x.s.kind === 'UP').slice(-1)[0];
    const k = split ? split.i + 1 : 0;
    const upSteps = steps.slice(0, k);
    const downSteps = steps.slice(k);
    if (upSteps.some((s) => s.kind !== 'UP') || downSteps.some((s) => s.kind !== 'DOWN')) {
      return { term: 'complex', note: '关系路径非单一起源，需人工核对' };
    }
    const u = upSteps.length;
    const d = downSteps.length;
    const bg = genderOf(index, b);
    const firstParent = u > 0 ? upSteps[0].to : null;
    const firstParentGender = firstParent ? genderOf(index, firstParent) : 'U';
    const maternalLine = firstParentGender === 'F';

    if (u === 0 && d >= 1) {
      const viaFemale = d >= 2 && genderOf(index, steps[0].to) === 'F';
      return { term: descendantTerm(bg, d, viaFemale), note: '', confidence: 'inferred' };
    }
    if (u >= 1 && d === 0) {
      return { term: ancestorTerm(bg, u, maternalLine), note: '', confidence: 'inferred' };
    }
    if (u === 1 && d === 1) {
      const term = bg === 'M' ? elderSiblingTerm(index, a, b, 'M', 'F') : bg === 'F' ? elderSiblingTerm(index, a, b, 'F', 'M') : '兄弟姐妹';
      return { term, note: '同辈血亲', confidence: 'inferred' };
    }
    if (u === 2 && d === 1) {
      let term;
      if (maternalLine) term = bg === 'M' ? '舅父' : bg === 'F' ? '姨母' : '舅姨';
      else if (bg === 'F') term = '姑母';
      else {
        const pBirth = birthYearOf(index, firstParent);
        const bBirth = birthYearOf(index, b);
        term = (pBirth !== null && bBirth !== null && pBirth < bBirth) ? '叔叔' : '伯父';
      }
      return { term, note: '', confidence: 'inferred' };
    }
    if (u === 1 && d === 2) {
      const sibling = steps[1].to;
      const sibGender = genderOf(index, sibling);
      const term = sibGender === 'F' ? (bg === 'M' ? '外甥' : '外甥女') : (bg === 'M' ? '侄子' : '侄女');
      return { term, note: '', confidence: 'inferred' };
    }
    let branch = '表';
    if (u >= 2 && d >= 2) {
      const bParent = steps[u + d - 2].to;
      if (firstParentGender === 'M' && genderOf(index, bParent) === 'M') branch = '堂';
    }
    const diff = u - d;
    if (diff === 0) {
      const gen = u - 2;
      const prefix = gen > 0 ? gen + '代' : '';
      const base = bg === 'M' ? '兄弟' : bg === 'F' ? '姐妹' : '兄弟姐妹';
      return { term: prefix + branch + base, note: '旁系血亲，复杂分支建议核对路径', confidence: 'approx' };
    }
    if (diff > 0) {
      const base = bg === 'M' ? (branch === '堂' ? '伯叔' : '舅父') : bg === 'F' ? (branch === '堂' ? '姑母' : '姨母') : '长辈';
      return { term: branch + base, note: '辈分高于本人的旁系血亲，建议核对路径', confidence: 'approx' };
    }
    const base = bg === 'M' ? (branch === '堂' ? '侄子' : '外甥') : bg === 'F' ? (branch === '堂' ? '侄女' : '外甥女') : '晚辈';
    return { term: branch + base, note: '辈分低于本人的旁系血亲，建议核对路径', confidence: 'approx' };
  }

  const SPOUSE_OF_BLOOD = {
    '父亲': '母亲', '母亲': '父亲', '祖父': '祖母', '祖母': '祖父',
    '外祖父': '外祖母', '外祖母': '外祖父', '曾祖父': '曾祖母', '曾祖母': '曾祖父',
    '外曾祖父': '外曾祖母', '外曾祖母': '外曾祖父', '高祖父': '高祖母', '高祖母': '高祖父',
    '伯父': '伯母', '叔叔': '婶婶', '伯叔': '伯母/婶婶', '姑母': '姑父',
    '舅父': '舅母', '姨母': '姨父', '哥哥': '嫂子', '弟弟': '弟媳',
    '姐姐': '姐夫', '妹妹': '妹夫', '兄弟': '嫂子/弟媳', '姐妹': '姐夫/妹夫',
    '儿子': '儿媳', '女儿': '女婿', '孙子': '孙媳', '孙女': '孙女婿',
    '外孙': '外孙媳', '外孙女': '外孙女婿', '曾孙子': '曾孙媳', '曾孙女': '曾孙女婿',
    '外曾孙子': '外曾孙媳', '外曾孙女': '外曾孙女婿', '玄孙子': '玄孙媳', '玄孙女': '玄孙女婿',
    '侄子': '侄媳', '侄女': '侄女婿', '外甥': '外甥媳', '外甥女': '外甥女婿'
  };

  function termOfSpouse(index, a, bloodId) {
    const inner = term(index, a, bloodId);
    if (!inner || !inner.term) return null;
    const mapped = SPOUSE_OF_BLOOD[inner.term];
    if (mapped) return { term: mapped, note: '姻亲推算', confidence: 'approx' };
    if (inner.term === '兄弟' || inner.term === '哥哥' || inner.term === '弟弟') {
      const yb = birthYearOf(index, bloodId) < birthYearOf(index, a);
      return { term: yb ? '嫂子' : '弟媳', note: '兄弟之配偶', confidence: 'approx' };
    }
    if (inner.term === '姐妹' || inner.term === '姐姐' || inner.term === '妹妹') {
      const yb = birthYearOf(index, bloodId) < birthYearOf(index, a);
      return { term: yb ? '姐夫' : '妹夫', note: '姐妹之配偶', confidence: 'approx' };
    }
    return { term: inner.term + '的配偶', note: '姻亲推算，建议人工核对', confidence: 'approx' };
  }

  function termOfSpouseRelative(index, spouseId, b, spouseGender) {
    const inner = term(index, spouseId, b);
    if (!inner || !inner.term) return null;
    const map = spouseGender === 'M'
      ? { '父亲': '公公', '母亲': '婆婆', '祖父': '祖翁', '祖母': '祖婆', '曾祖父': '曾祖翁', '曾祖母': '曾祖婆',
          '哥哥': '大伯子', '弟弟': '小叔子', '姐姐': '大姑子', '妹妹': '小姑子', '伯父': '大伯', '叔叔': '叔叔', '姑母': '姑婆' }
      : { '父亲': '岳父', '母亲': '岳母', '祖父': '外祖翁', '祖母': '外祖婆', '曾祖父': '外曾祖翁', '曾祖母': '外曾祖婆',
          '哥哥': '大舅子', '弟弟': '小舅子', '姐姐': '大姨子', '妹妹': '小姨子', '舅父': '舅父', '姨母': '姨母' };
    if (map[inner.term]) return { term: map[inner.term], note: '姻亲推算', confidence: 'approx' };
    return { term: '配偶的' + inner.term, note: '姻亲推算，建议人工核对', confidence: 'approx' };
  }

  function term(index, a, b) {
    if (a === b) return { term: '本人', note: '', path: [], confidence: 'direct' };
    const steps = shortestPath(index, a, b);
    if (!steps) return { term: '无已知亲属路径', note: '两人之间尚无连通的关系记录', path: null, confidence: 'none' };
    let result;
    if (steps.length === 1 && steps[0].kind === 'SPOUSE') {
      const g = genderOf(index, b);
      result = { term: g === 'M' ? '丈夫' : g === 'F' ? '妻子' : '配偶', note: '配偶关系', confidence: 'direct' };
    } else if (steps[steps.length - 1].kind === 'SPOUSE') {
      const bloodId = steps[steps.length - 2].to;
      result = termOfSpouse(index, a, bloodId) || { term: '姻亲', note: '需人工核对', confidence: 'approx' };
    } else if (steps[0].kind === 'SPOUSE') {
      const spouseId = steps[0].to;
      const sg = genderOf(index, spouseId);
      result = termOfSpouseRelative(index, spouseId, b, sg) || { term: '姻亲', note: '需人工核对', confidence: 'approx' };
    } else if (steps.some((s) => s.kind === 'SPOUSE')) {
      result = { term: '姻亲（需人工确认）', note: '关系路径包含多处配偶连线', confidence: 'approx' };
    } else {
      result = bloodTerm(index, a, b, steps);
    }
    result.path = steps;
    return result;
  }

  function validateRelation(rel, state) {
    const index = buildIndex(state);
    if (!rel.from || !rel.to) return { ok: false, reason: '请选择关系的两端成员' };
    if (rel.from === rel.to) return { ok: false, reason: '关系两端不能是同一人' };
    if (!index.persons.has(rel.from) || !index.persons.has(rel.to)) return { ok: false, reason: '成员不存在' };
    const dup = (state.relations || []).some((r) => {
      if (r.type !== rel.type) return false;
      if (rel.type === 'UNION') return (r.from === rel.from && r.to === rel.to) || (r.from === rel.to && r.to === rel.from);
      return r.from === rel.from && r.to === rel.to;
    });
    if (dup) return { ok: false, reason: '该关系已存在，请勿重复录入' };
    if (rel.type === 'PARENT_CHILD') {
      const desc = descendants(index, rel.to);
      if (desc.has(rel.from)) return { ok: false, reason: '该亲子关系会形成辈分循环，请检查父母与子女方向' };
      const pa = birthYearOf(index, rel.from);
      const cb = birthYearOf(index, rel.to);
      if (pa !== null && cb !== null && pa > cb - 12) {
        return { ok: true, warning: '父母出生年份与子女相差不足 12 年，请核对' };
      }
    }
    return { ok: true };
  }

  function search(state, query, filters) {
    const q = (query || '').trim().toLowerCase();
    const f = filters || {};
    const BR = global.BirthRank;
    const rankOf = (p) => (BR && BR.parse(p.birthRank)) ? BR.parse(p.birthRank).value : '';
    return (state.persons || []).filter((p) => {
      if (f.gender && p.gender !== f.gender) return false;
      if (f.hasPhoto && !p.photo) return false;
      if (f.birthRank === 'NONE') {
        if (rankOf(p)) return false;
      } else if (f.birthRank) {
        const want = BR ? BR.parse(f.birthRank) : null;
        if (!want || rankOf(p) !== want.value) return false;
      }
      if (q) {
        const rankText = BR ? BR.of(p) : '';
        const hay = [p.name, p.courtesyName, p.birthPlace, p.occupation, p.note, p.bio, rankText, (p.tags || []).join(' ')]
          .filter(Boolean).join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).sort((a, b) => (a.birthYear || 9999) - (b.birthYear || 9999) || a.name.localeCompare(b.name, 'zh-CN'));
  }

  // 规范的世代称谓层级，用于关系图谱的信息层级说明
  const TERM_STANDARD = [
    { level: '父辈', up: 1, terms: '父亲 / 母亲；伯父 / 叔叔 / 姑母；舅父 / 姨母' },
    { level: '祖辈', up: 2, terms: '祖父 / 祖母；外祖父 / 外祖母' },
    { level: '曾祖辈', up: 3, terms: '曾祖父 / 曾祖母；外曾祖父 / 外曾祖母' },
    { level: '高祖辈', up: 4, terms: '高祖父 / 高祖母；外高祖父 / 外高祖母' },
    { level: '同辈', up: 0, terms: '本人；兄弟 / 姐妹；丈夫 / 妻子' },
    { level: '子辈', down: 1, terms: '儿子 / 女儿；儿媳 / 女婿；侄子 / 外甥' },
    { level: '孙辈', down: 2, terms: '孙子 / 孙女；外孙 / 外孙女' },
    { level: '曾孙辈', down: 3, terms: '曾孙子 / 曾孙女；外曾孙子 / 外曾孙女' }
  ];

  global.Kinship = {
    buildIndex, parents, children, spouses, siblings, ancestors, descendants,
    commonAncestors, shortestPath, term, validateRelation, search, genderOf, TERM_STANDARD
  };
})(window);
