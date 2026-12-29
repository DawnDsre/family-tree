(function (global) {
  'use strict';

  // 子女排行标识：以「性别代码 + 同性别出生序位」存储，避免仅存中文标签在性别修订后产生歧义。
  // M1..M10 → 长子..十子；F1..F10 → 长女..十女；空字符串表示未填写（兼容旧数据）。
  const CN = ['长', '次', '三', '四', '五', '六', '七', '八', '九', '十'];
  const GROUPS = [
    { code: 'M', gender: 'M', title: '子（男）', suffix: '子' },
    { code: 'F', gender: 'F', title: '女', suffix: '女' }
  ];
  const OPTIONS = [];
  GROUPS.forEach((g) => {
    CN.forEach((cn, i) => {
      OPTIONS.push({ value: g.code + (i + 1), label: cn + g.suffix, gender: g.gender, order: i + 1 });
    });
  });
  const BY_CODE = new Map(OPTIONS.map((o) => [o.value, o]));
  const BY_LABEL = new Map(OPTIONS.map((o) => [o.label, o.value]));

  function parse(code) {
    const s = String(code == null ? '' : code).trim();
    if (!s) return null;
    if (BY_CODE.has(s)) return BY_CODE.get(s);
    // 兼容直接保存中文标签或历史自定义写法
    if (BY_LABEL.has(s)) return BY_CODE.get(BY_LABEL.get(s));
    const m = s.match(/^([MF])(\d{1,2})$/);
    if (m) {
      const order = Number(m[2]);
      if (order >= 1 && order <= 10) return BY_CODE.get(m[1] + order);
    }
    return null;
  }

  function label(code) {
    const hit = parse(code);
    return hit ? hit.label : '';
  }

  function of(person) {
    return person ? label(person.birthRank) : '';
  }

  function codeFor(gender, order) {
    if ((gender !== 'M' && gender !== 'F') || !Number.isInteger(order) || order < 1 || order > 10) return '';
    return gender + order;
  }

  function switchGender(code, gender) {
    const hit = parse(code);
    if (!hit || (gender !== 'M' && gender !== 'F')) return String(code == null ? '' : code);
    return codeFor(gender, hit.order);
  }

  // 依据共同父母与出生年份推算同性别序位，仅用于表单提示，不自动写入数据。
  function suggestion(person, state) {
    if (!person || !state || !Array.isArray(state.persons) || !Array.isArray(state.relations)) return null;
    if (person.gender !== 'M' && person.gender !== 'F') return null;
    const parentIds = new Set();
    state.relations.forEach((r) => {
      if (r.type === 'PARENT_CHILD' && r.to === person.id) parentIds.add(r.from);
    });
    if (!parentIds.size) return null;
    const ids = new Set();
    state.relations.forEach((r) => {
      if (r.type === 'PARENT_CHILD' && parentIds.has(r.from)) ids.add(r.to);
    });
    const byId = new Map(state.persons.map((p) => [p.id, p]));
    const BD = global.BirthDate;
    const sk = (p) => BD ? BD.sortKey(p) : (p.birthYear == null ? null : p.birthYear * 10000);
    const siblings = Array.from(ids).map((id) => byId.get(id)).filter(Boolean)
      .sort((a, b) => (sk(a) == null ? 99999999 : sk(a)) - (sk(b) == null ? 99999999 : sk(b)) ||
        String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN'));
    const sameGender = siblings.filter((s) => s.gender === person.gender);
    const idx = sameGender.findIndex((s) => s.id === person.id);
    if (idx < 0 || idx >= 10) return null;
    return { code: codeFor(person.gender, idx + 1), order: idx + 1, count: sameGender.length, total: siblings.length };
  }

  function optionsHtml(selected, includeBlank) {
    const cur = parse(selected);
    const val = cur ? cur.value : '';
    return (includeBlank === false ? '' : '<option value="">不填写</option>') +
      GROUPS.map((g) => '<optgroup label="' + g.title + '">' +
        OPTIONS.filter((o) => o.gender === g.gender).map((o) =>
          '<option value="' + o.value + '"' + (val === o.value ? ' selected' : '') + '>' + o.label + '</option>').join('') +
        '</optgroup>').join('');
  }

  global.BirthRank = {
    CN, GROUPS, OPTIONS, parse, label, of, codeFor, switchGender, suggestion, optionsHtml
  };
})(window);
