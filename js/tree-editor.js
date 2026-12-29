(function (global) {
  'use strict';

  // 世系图内交互式节点操作：围绕现有节点新增关联人员、编辑资料、补充信息、维护关系。
  // 所有写入统一走 FamilyDB.commitBatch 单事务，并遵循家庭组「夫妻共同子女」规范。
  const DB = global.FamilyDB;
  const BD = global.BirthDate;
  const BR = global.BirthRank;
  const esc = global.FamilyRender.esc;
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const REL_TYPES = {
    parent: { title: '父母', arrow: '→', subtypes: [['biological', '亲生'], ['adoptive', '收养'], ['step', '继亲'], ['unknown', '未详']] },
    spouse: { title: '配偶', arrow: '↔', subtypes: [['married', '婚姻'], ['partner', '伴侣'], ['divorced', '离异']] },
    child: { title: '子女', arrow: '→', subtypes: [['biological', '亲生'], ['adoptive', '收养'], ['step', '继亲'], ['unknown', '未详']] },
    sibling: { title: '兄弟姐妹', arrow: '⇄', subtypes: [['full', '同父母'], ['paternal', '同父'], ['maternal', '同母'], ['step', '继兄妹']] }
  };
  const SUBTYPE_TEXT = {
    biological: '亲生', adoptive: '收养', step: '继亲', unknown: '未详',
    married: '婚姻', partner: '伴侣', divorced: '离异',
    full: '同父母', paternal: '同父', maternal: '同母'
  };

  let ctx = {
    getState: () => ({ persons: [], relations: [], sources: [] }),
    getSelectedId: () => null,
    refresh: () => Promise.resolve(),
    editPerson: () => {},
    detail: () => {},
    setRoot: () => {},
    toast: () => {}
  };

  const $ = (sel) => document.querySelector(sel);
  const nameOf = (state, id) => {
    const p = state.persons.find((x) => x.id === id);
    return p ? (p.name || '未命名') : '（未知成员）';
  };
  const genderText = (g) => g === 'M' ? '男' : g === 'F' ? '女' : '未详';
  const parentsOf = (state, id) => (state.relations || []).filter((r) => r.type === 'PARENT_CHILD' && r.to === id);
  const spousesOf = (state, id) => (state.relations || []).filter((r) => r.type === 'UNION' && (r.from === id || r.to === id));
  const childrenOf = (state, id) => (state.relations || []).filter((r) => r.type === 'PARENT_CHILD' && r.from === id);
  const relKey = (r) => r.type === 'UNION'
    ? 'U:' + [r.from, r.to].sort().join('|')
    : 'P:' + r.from + '|' + r.to;

  function makePerson(fields) {
    const o = fields || {};
    return Object.assign({
      id: DB.uid(), name: '', courtesyName: '', gender: 'U',
      birthDate: '', birthDateMode: '', birthMonth: null, birthDay: null,
      birthYear: null, deathYear: null, birthRank: '',
      birthPlace: '', deathPlace: '', occupation: '', bio: '', note: '',
      photo: '', confidence: 'certain', tags: [],
      createdAt: DB.now(), updatedAt: DB.now()
    }, o, { createdAt: DB.now(), updatedAt: DB.now() });
  }

  function makeRelation(from, to, type, subtype, note) {
    return {
      id: DB.uid(), type, from, to, subtype: subtype || (type === 'UNION' ? 'married' : 'biological'),
      startDate: '', endDate: '', place: '', note: note || '', confidence: 'certain',
      createdAt: DB.now(), updatedAt: DB.now()
    };
  }

  function commit(plan, msg) {
    return DB.commitBatch(Object.assign({ revisionAction: '世系图节点操作' }, plan || {}))
      .then(() => ctx.refresh())
      .then(() => { if (msg) ctx.toast(msg); })
      .catch((err) => ctx.toast('保存失败：' + (err && err.message ? err.message : '未知错误')));
  }

  function openModal(html) {
    $('#modal-root').innerHTML = '<div class="modal-backdrop"><div class="modal te-modal">' + html + '</div></div>';
  }
  function closeModal() { $('#modal-root').innerHTML = ''; }

  // ---------- 节点操作条（嵌入世系图工具栏下方，不改变原有图例与画布） ----------
  function renderBar() {
    const host = document.getElementById('tree-node-bar');
    if (!host) return;
    const state = ctx.getState();
    const id = ctx.getSelectedId();
    const p = state.persons.find((x) => x.id === id);
    if (!p) {
      host.innerHTML = '<div class="tree-node-bar is-empty"><span class="tnb-hint">点击世系图任意节点或下方方向按钮，即可围绕该成员新增关联人员、编辑资料与补充信息。</span></div>';
      return;
    }
    const bd = BD ? BD.format(p) : (p.birthYear == null ? '年份未详' : p.birthYear + '年');
    const rank = BR && BR.of(p) ? ' · ' + BR.of(p) : '';
    host.innerHTML =
      '<div class="tree-node-bar" data-id="' + esc(id) + '">' +
        '<div class="tnb-who"><span class="tnb-label">当前节点</span><strong>' + esc(p.name || '未命名') + '</strong>' +
          '<span class="tnb-meta">' + esc(genderText(p.gender)) + ' · ' + esc(bd) + esc(rank) + '</span></div>' +
        '<div class="tnb-ops">' +
          '<button class="btn btn-sm btn-primary" data-te="add" data-rel="parent" data-id="' + esc(id) + '">＋ 父母</button>' +
          '<button class="btn btn-sm btn-primary" data-te="add" data-rel="spouse" data-id="' + esc(id) + '">＋ 配偶</button>' +
          '<button class="btn btn-sm btn-primary" data-te="add" data-rel="child" data-id="' + esc(id) + '">＋ 子女</button>' +
          '<button class="btn btn-sm" data-te="add" data-rel="sibling" data-id="' + esc(id) + '">＋ 兄妹</button>' +
          '<span class="tnb-sep"></span>' +
          '<button class="btn btn-sm" data-te="supplement" data-id="' + esc(id) + '">补充信息</button>' +
          '<button class="btn btn-sm" data-te="relations" data-id="' + esc(id) + '">关系管理</button>' +
          '<button class="btn btn-sm" data-te="edit" data-id="' + esc(id) + '">编辑资料</button>' +
        '</div>' +
      '</div>';
  }

  // ---------- 围绕选中节点的四向「＋」句柄（SVG 坐标系，随缩放自适应） ----------
  function addHandle(group, rel, anchorId, x, y, w, h, label, tip) {
    const g = document.createElementNS(SVG_NS, 'g');
    g.setAttribute('class', 'tree-quick');
    g.setAttribute('data-te', 'add');
    g.setAttribute('data-rel', rel);
    g.setAttribute('data-id', anchorId);
    g.setAttribute('role', 'button');
    g.setAttribute('tabindex', '0');
    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('x', x); rect.setAttribute('y', y);
    rect.setAttribute('width', w); rect.setAttribute('height', h);
    rect.setAttribute('rx', h / 2);
    rect.setAttribute('fill', '#ffffff');
    rect.setAttribute('stroke', '#1b6b6b');
    rect.setAttribute('stroke-width', '1.1');
    const text = document.createElementNS(SVG_NS, 'text');
    text.setAttribute('x', x + w / 2);
    text.setAttribute('y', y + h / 2 + 3.8);
    text.setAttribute('font-size', '10.5');
    text.setAttribute('font-weight', '600');
    text.setAttribute('text-anchor', 'middle');
    text.setAttribute('fill', '#1b6b6b');
    text.textContent = label;
    const title = document.createElementNS(SVG_NS, 'title');
    title.textContent = tip;
    g.appendChild(title); g.appendChild(rect); g.appendChild(text);
    group.appendChild(g);
  }

  function refreshOverlay() {
    renderBar();
    const stage = document.getElementById('tree-stage');
    if (!stage) return;
    const svg = stage.querySelector('svg');
    if (!svg) return;
    const old = svg.querySelector('#tree-quick-ops');
    if (old) old.remove();
    const anchorId = ctx.getSelectedId();
    if (!anchorId) return;
    const node = Array.from(svg.querySelectorAll('.tree-node')).find((n) => n.dataset.id === anchorId);
    if (!node) return;
    const box = node.querySelector('rect');
    if (!box) return;
    const x = Number(box.getAttribute('x')), y = Number(box.getAttribute('y'));
    const w = Number(box.getAttribute('width')), h = Number(box.getAttribute('height'));
    const cx = x + w / 2, cy = y + h / 2;
    const bw = 58, bh = 22;
    const group = document.createElementNS(SVG_NS, 'g');
    group.setAttribute('id', 'tree-quick-ops');
    group.setAttribute('class', 'tree-quick-ops');
    addHandle(group, 'sibling', anchorId, x - 34 - bw / 2, y - bh - 6, bw, bh, '＋ 兄妹', '围绕该成员新增兄弟姐妹');
    addHandle(group, 'parent', anchorId, cx - bw / 2, y - bh - 6, bw, bh, '＋ 父母', '围绕该成员新增父亲或母亲');
    addHandle(group, 'spouse', anchorId, x + w + 10, cy - bh / 2, bw, bh, '＋ 配偶', '围绕该成员新增配偶');
    addHandle(group, 'child', anchorId, cx - bw / 2, y + h + 8, bw, bh, '＋ 子女', '围绕该成员新增子女');
    svg.appendChild(group);
  }

  // ---------- 节点「＋」关系类型选择 ----------
  function openPicker(anchorId) {
    const state = ctx.getState();
    const p = state.persons.find((x) => x.id === anchorId);
    if (!p) return;
    const desc = {
      parent: '新增父亲或母亲，并连接到当前节点',
      spouse: '新增配偶，建立婚姻关系',
      child: '新增子女，按家庭组同步父母双方指向',
      sibling: '新增兄弟姐妹，共享父母'
    };
    openModal(
      '<div class="modal-head"><h2>围绕「' + esc(p.name || '未命名') + '」新增关联人员</h2><button class="icon-btn" data-te="close" aria-label="关闭">×</button></div>' +
      '<p class="card-desc">选择关系方向，随后在节点表单中填写新成员资料并预览即将生成的连线。</p>' +
      '<div class="te-picker">' + Object.keys(REL_TYPES).map((k) =>
        '<button class="te-picker-item" data-te="add" data-rel="' + k + '" data-id="' + esc(anchorId) + '">' +
        '<strong>＋ ' + REL_TYPES[k].title + '</strong><span>' + desc[k] + '</span></button>').join('') + '</div>' +
      '<div class="modal-foot"><button class="btn" data-te="close">取消</button></div>'
    );
  }

  // ---------- 新增关联人员 ----------
  function openAdd(rel, anchorId) {
    const state = ctx.getState();
    const anchor = state.persons.find((p) => p.id === anchorId);
    const cfg = REL_TYPES[rel] || REL_TYPES.child;
    if (!anchor) return;
    const spouses = spousesOf(state, anchorId).map((r) => r.from === anchorId ? r.to : r.from);
    const parents = parentsOf(state, anchorId);
    const parentIds = parents.map((r) => r.from);
    const soleChildren = childrenOf(state, anchorId).filter((r) => childrenOf(state, r.to).length === 1);
    const parentLabel = rel === 'parent'
      ? '为「' + esc(anchor.name || '未命名') + '」新增一位父/母（关系方向：新成员 → 当前成员）'
      : rel === 'spouse'
        ? '为「' + esc(anchor.name || '未命名') + '」新增配偶（关系方向：当前成员 ↔ 新成员）'
        : rel === 'sibling'
          ? '为「' + esc(anchor.name || '未命名') + '」新增兄弟姐妹（共享父母）'
          : '为「' + esc(anchor.name || '未命名') + '」新增子女（关系方向：当前成员 → 新成员）';

    const subtypeHtml = '<div class="field"><label>关系类型</label><select id="te-sub">' +
      cfg.subtypes.map((s) => '<option value="' + s[0] + '">' + s[1] + '</option>').join('') + '</select></div>';

    let extraHtml = '';
    if (rel === 'child') {
      const FU = global.FamilyUnits;
      const pb = (FU && FU.parentBindingPlan) ? FU.parentBindingPlan(state, anchorId) : null;
      if (pb) {
        const hint = pb.ambiguous
          ? '当前成员存在多位配偶或共同父母，请选择本次新增子女要绑定的父母关系；连线将从所选关系的「配偶」节点引出。'
          : (pb.unique
            ? '已自动关联到当前成员的唯一父母关系（' + esc(pb.couples[0].short) + '）；连线将从两人之间的「配偶」节点引出。'
            : '当前成员暂无配偶或共同父母记录，新子女将仅与当前成员建立亲子关系。');
        extraHtml += '<div class="field"><label for="te-parentbind">父母关系绑定</label><select id="te-parentbind">' +
          (pb.ambiguous ? '<option value="">请选择要绑定的父母关系…</option>' : '') +
          pb.options.map((o) => '<option value="' + esc(o.key) + '"' + (o.key === pb.autoKey ? ' selected' : '') + '>' + esc(o.label) + '</option>').join('') +
          '</select><div class="field-hint">' + hint + '</div></div>';
      }
    }
    if (rel === 'spouse' && soleChildren.length) {
      extraHtml += '<div class="field"><label class="checkbox-line"><input type="checkbox" id="te-link-kids"> 将当前仅单方指向的 ' + soleChildren.length + ' 位子女同步关联至新配偶（仅确定共同生育时勾选）</label></div>';
    }
    if (rel === 'sibling' && !parentIds.length) {
      extraHtml += '<div class="field"><label>共同父母</label><label class="checkbox-line"><input type="checkbox" id="te-new-parent" checked> 当前成员尚无父母记录，将一并新增一位父/母作为共同父母</label>' +
        '<div id="te-parent-gender" style="margin-top:6px"><select id="te-pgender"><option value="M">父亲（男）</option><option value="F">母亲（女）</option></select></div></div>';
    }
    if (rel === 'parent' && parentIds.length >= 2) {
      extraHtml += '<div class="notice">当前成员已登记 ' + parentIds.length + ' 位父母，请核对新成员的关系类型（如继亲）。</div>';
    }

    openModal(
      '<div class="modal-head"><h2>围绕节点新增 · ' + cfg.title + '</h2><button class="icon-btn" data-te="close" aria-label="关闭">×</button></div>' +
      '<p class="card-desc">' + parentLabel + '</p>' +
      '<div class="field-row">' +
        '<div class="field"><label>姓名 *</label><input type="text" id="te-name" placeholder="真实姓名仅在本机填写"></div>' +
        '<div class="field"><label>性别</label><select id="te-gender"><option value="U">未详</option><option value="M">男</option><option value="F">女</option></select></div>' +
        '<div class="field"><label>子女排行（可选）</label><select id="te-rank">' + (BR ? BR.optionsHtml('', true) : '') + '</select></div>' +
      '</div>' +
      '<div class="field-row">' +
        '<div class="field"><label>出生日期形式</label><select id="te-bmode" class="date-mode-select" aria-label="出生日期形式">' +
          (BD ? BD.optionsHtml('year_month', true) : '') + '</select>' +
          '<input type="text" id="te-bdate" class="date-input" placeholder="' + (BD ? BD.placeholderOf('year_month') : '如 1975-06') + '">' +
          '<div id="te-bhint" class="field-hint">' + (BD ? BD.hintOf('year_month') : '') + '</div></div>' +
        subtypeHtml +
        '<div class="field"><label>出生地（可选）</label><input type="text" id="te-bplace"></div>' +
      '</div>' +
      '<div class="field"><label>补充备注（可选）</label><input type="text" id="te-note" placeholder="资料出处、考据说明等"></div>' +
      extraHtml +
      '<div class="card te-preview"><div class="fg-kids-title">变更预览（保存后同步至世系图与关系图谱）</div><div id="te-preview"></div></div>' +
      '<div class="modal-foot"><button class="btn" data-te="close">取消</button><button class="btn btn-primary" data-te="commit-add" data-rel="' + rel + '" data-id="' + esc(anchorId) + '">保存并关联</button></div>'
    );
    bindBirthHint();
    ['#te-name', '#te-gender', '#te-bmode', '#te-bdate', '#te-sub', '#te-rank', '#te-joint', '#te-cospouse', '#te-parentbind', '#te-link-kids', '#te-new-parent', '#te-pgender'].forEach((s) => {
      const el = $(s); if (el) el.addEventListener('input', updateAddPreview);
      if (el) el.addEventListener('change', updateAddPreview);
    });
    updateAddPreview();
    const nameInput = $('#te-name'); if (nameInput) nameInput.focus();
  }

  function bindBirthHint() {
    const modeSel = $('#te-bmode'), input = $('#te-bdate'), hint = $('#te-bhint');
    if (!modeSel || !input || !hint || !BD) return;
    const update = () => {
      const mode = modeSel.value;
      input.placeholder = BD.placeholderOf(mode);
      const r = BD.parse(input.value.trim(), mode);
      hint.textContent = r.ok ? BD.hintOf(mode) : r.error;
      hint.classList.toggle('is-error', !r.ok);
      input.classList.toggle('is-error', !r.ok);
    };
    modeSel.addEventListener('change', update);
    input.addEventListener('input', update);
    update();
  }

  // 纯计划构建：便于预览与自动化测试，不直接触碰 DOM
  function planAdd(rel, anchorId, v) {
    const state = ctx.getState();
    const anchor = state.persons.find((p) => p.id === anchorId);
    if (!anchor) return { error: '未找到关联的中心成员' };
    const input = v || {};
    const name = String(input.name || '').trim();
    if (!name) return { error: '请填写新成员姓名' };
    const mode = input.birthDateMode || '';
    const bres = BD ? BD.parse(String(input.birthDate || '').trim(), mode) : { ok: true, year: null, month: null, day: null, mode: '' };
    if (!bres.ok) return { error: bres.error };
    const subtype = input.subtype || (rel === 'spouse' ? 'married' : 'biological');
    const person = makePerson({
      name, gender: input.gender || 'U', birthRank: input.rank || '',
      birthPlace: input.birthPlace || '', note: input.note || ''
    });
    if (BD) Object.assign(person, BD.apply(person, bres));
    else person.birthYear = bres.year;

    const personsToPut = [person];
    const relationsToPut = [];
    const lines = ['新增成员：' + name + '（' + genderText(person.gender) + (bres.year ? ' · ' + BD.format(person) : '') + '）'];
    const existingKeys = new Set((state.relations || []).map(relKey));
    const labelOf = (id) => {
      const hit = personsToPut.find((p) => p.id === id);
      return hit ? (hit.name || '未命名') : nameOf(state, id);
    };
    const pushRel = (from, to, type, sub) => {
      const r = makeRelation(from, to, type, sub);
      if (existingKeys.has(relKey(r))) return false;
      existingKeys.add(relKey(r));
      relationsToPut.push(r);
      lines.push('新增关系：' + labelOf(from) + ' ' + (type === 'UNION' ? '↔' : '→') + ' ' + labelOf(to) + '（' + (SUBTYPE_TEXT[sub] || sub) + '）');
      return true;
    };

    if (rel === 'parent') {
      pushRel(person.id, anchorId, 'PARENT_CHILD', subtype);
    } else if (rel === 'spouse') {
      pushRel(anchorId, person.id, 'UNION', subtype);
      if (input.linkKids) {
        childrenOf(state, anchorId).forEach((r) => pushRel(person.id, r.to, 'PARENT_CHILD', r.subtype || 'biological'));
      }
    } else if (rel === 'child') {
      const FU = global.FamilyUnits;
      const pb = (FU && FU.parentBindingPlan) ? FU.parentBindingPlan(state, anchorId) : null;
      let pids = null;
      if (pb && input.parentBind != null) {
        pids = FU.resolveParentBinding(pb, input.parentBind);
        if (!pids) return { error: pb.ambiguous ? '请选择新成员要绑定的父母关系' : '未找到可用的父母关系绑定' };
      } else if (pb) {
        // 未传入显式选择（旧调用）：唯一父母关系自动绑定；不唯一时仍需选择
        if (pb.autoKey) pids = FU.resolveParentBinding(pb, pb.autoKey);
        if (!pids) return { error: '当前成员存在多位配偶或共同父母，请选择新成员要绑定的父母关系' };
      }
      if (!pids) pids = [anchorId];
      if (input.parentBind == null && input.joint && input.coSpouse && pids.indexOf(input.coSpouse) < 0) pids.push(input.coSpouse);
      pids.forEach((pid) => pushRel(pid, person.id, 'PARENT_CHILD', subtype));
    } else if (rel === 'sibling') {
      const sib = subtype;
      const pIds = parentsOf(state, anchorId).map((r) => r.from);
      let useIds = pIds.slice();
      if (!pIds.length && input.newParent) {
        const pg = input.parentGender || 'M';
        const parent = makePerson({ name: '待补录' + (pg === 'M' ? '父亲' : '母亲'), gender: pg, note: '由世系图新增兄弟姐妹时自动创建，请补充姓名与资料' });
        personsToPut.push(parent);
        lines.push('新增共同父母：' + parent.name + '（' + genderText(pg) + '，待补录）');
        useIds = [parent.id];
      }
      const selected = sib === 'paternal' ? useIds.filter((id) => {
        const p = personsToPut.find((x) => x.id === id) || state.persons.find((x) => x.id === id);
        return p && p.gender !== 'F';
      }) : sib === 'maternal' ? useIds.filter((id) => {
        const p = personsToPut.find((x) => x.id === id) || state.persons.find((x) => x.id === id);
        return p && p.gender !== 'M';
      }) : useIds;
      selected.forEach((pid) => {
        pushRel(pid, anchorId, 'PARENT_CHILD', 'biological');
        pushRel(pid, person.id, 'PARENT_CHILD', 'biological');
      });
      if (!selected.length) return { error: '当前成员无可用的父母记录，请勾选「新增共同父母」或先在关系管理中登记父母' };
    }
    return { personsToPut, relationsToPut, lines, person };
  }

  function readAddForm() {
    const val = (s) => $(s) ? $(s).value : '';
    const checked = (s) => !!( $(s) && $(s).checked );
    return {
      name: val('#te-name'), gender: val('#te-gender'), rank: val('#te-rank'),
      birthDateMode: val('#te-bmode'), birthDate: val('#te-bdate'),
      subtype: val('#te-sub'), birthPlace: val('#te-bplace'), note: val('#te-note'),
      coSpouse: val('#te-cospouse'), joint: checked('#te-joint'), parentBind: $('#te-parentbind') ? val('#te-parentbind') : undefined,
      linkKids: checked('#te-link-kids'), newParent: checked('#te-new-parent'),
      parentGender: val('#te-pgender')
    };
  }

  function buildAddPlan(rel, anchorId) {
    return planAdd(rel, anchorId, readAddForm());
  }

  function updateAddPreview() {
    const box = $('#te-preview');
    if (!box) return;
    const rel = $('.te-modal [data-te="commit-add"]').dataset.rel;
    const anchorId = $('.te-modal [data-te="commit-add"]').dataset.id;
    const plan = buildAddPlan(rel, anchorId);
    if (plan.error) {
      box.innerHTML = '<div class="notice notice-danger">' + esc(plan.error) + '</div>';
      return;
    }
    box.innerHTML = plan.lines.map((l) => '<div class="te-preview-line">' + esc(l) + '</div>').join('');
    if (!plan.relationsToPut.length) {
      box.innerHTML += '<div class="field-hint">未产生新关系（可能已存在相同关系），请核对。</div>';
    }
  }

  function commitAdd(rel, anchorId) {
    const plan = buildAddPlan(rel, anchorId);
    if (plan.error) return ctx.toast(plan.error);
    if (!plan.relationsToPut.length) return ctx.toast('未产生新关系，请核对关系类型或现有记录');
    commit({
      personsToPut: plan.personsToPut,
      relationsToPut: plan.relationsToPut,
      revision: '围绕「' + (nameOf(ctx.getState(), anchorId)) + '」新增' + REL_TYPES[rel].title + '：' + plan.person.name,
      revisionAction: '世系图节点新增'
    }, '已新增 ' + plan.person.name + ' 并同步 ' + plan.relationsToPut.length + ' 条关系');
    closeModal();
  }

  // ---------- 资料补充（增量，不覆盖既有内容） ----------
  function openSupplement(personId) {
    const state = ctx.getState();
    const p = state.persons.find((x) => x.id === personId);
    if (!p) return;
    const mode = BD ? BD.modeOf(p) : '';
    const val = BD ? BD.isoOf(p) : (p.birthYear == null ? '' : p.birthYear);
    openModal(
      '<div class="modal-head"><h2>补充资料 · ' + esc(p.name || '未命名') + '</h2><button class="icon-btn" data-te="close" aria-label="关闭">×</button></div>' +
      '<div class="card te-current"><div class="fg-kids-title">现有资料（留空即保留）</div>' +
        '<div>性别：' + esc(genderText(p.gender)) + ' · 出生：' + esc(BD ? BD.format(p) : '年份未详') +
        (BR && BR.of(p) ? ' · ' + esc(BR.of(p)) : '') + '</div>' +
        (p.bio ? '<div>生平：' + esc(p.bio) + '</div>' : '') +
        (p.note ? '<div>备注：' + esc(p.note) + '</div>' : '') +
      '</div>' +
      '<div class="field-row">' +
        '<div class="field"><label>出生日期形式</label><select id="ts-bmode" class="date-mode-select">' +
          (BD ? BD.optionsHtml(mode, true) : '') + '</select>' +
          '<input type="text" id="ts-bdate" class="date-input" value="' + esc(val) + '" placeholder="' + (BD ? BD.placeholderOf(mode) : '如 1975') + '">' +
          '<div id="ts-bhint" class="field-hint">' + (BD ? BD.hintOf(mode) : '') + '</div></div>' +
        '<div class="field"><label>逝世年份</label><input type="number" id="ts-death" value="' + esc(p.deathYear == null ? '' : p.deathYear) + '"></div>' +
        '<div class="field"><label>可信度</label><select id="ts-conf">' +
          [['certain', '确定'], ['probable', '较可能'], ['uncertain', '待考']].map((o) =>
            '<option value="' + o[0] + '"' + (p.confidence === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></div>' +
      '</div>' +
      '<div class="field-row-2">' +
        '<div class="field"><label>出生地</label><input type="text" id="ts-bplace" value="' + esc(p.birthPlace || '') + '"></div>' +
        '<div class="field"><label>逝世地</label><input type="text" id="ts-dplace" value="' + esc(p.deathPlace || '') + '"></div>' +
      '</div>' +
      '<div class="field"><label>职业 / 身份</label><input type="text" id="ts-occ" value="' + esc(p.occupation || '') + '"></div>' +
      '<div class="field"><label>追加生平（不覆盖原文）</label><textarea id="ts-bio" placeholder="填写后将追加到现有生平之后"></textarea></div>' +
      '<div class="field"><label>追加资料出处 / 考据备注（不覆盖原文）</label><textarea id="ts-note" placeholder="例如：族谱卷三、口述记录、考证依据等"></textarea></div>' +
      '<div class="modal-foot"><button class="btn" data-te="close">取消</button><button class="btn btn-primary" data-te="commit-supplement" data-id="' + esc(personId) + '">保存补充</button></div>'
    );
    const modeSel = $('#ts-bmode'), input = $('#ts-bdate'), hint = $('#ts-bhint');
    const updateHint = () => {
      if (!BD || !modeSel || !input || !hint) return;
      input.placeholder = BD.placeholderOf(modeSel.value);
      const r = BD.parse(input.value.trim(), modeSel.value);
      hint.textContent = r.ok ? BD.hintOf(modeSel.value) : r.error;
      hint.classList.toggle('is-error', !r.ok);
      input.classList.toggle('is-error', !r.ok);
    };
    if (modeSel) modeSel.addEventListener('change', updateHint);
    if (input) input.addEventListener('input', updateHint);
    updateHint();
  }

  function planSupplement(personId, input) {
    const state = ctx.getState();
    const p = state.persons.find((x) => x.id === personId);
    if (!p) return { error: '未找到该成员' };
    const v = input || {};
    const q = Object.assign({}, p);
    if (BD) {
      const r = BD.parse(String(v.birthDate || '').trim(), v.birthDateMode || '');
      if (!r.ok) return { error: r.error };
      Object.assign(q, BD.apply(q, r));
    } else {
      const s = String(v.birthDate || '').trim();
      q.birthYear = s === '' ? null : Number(s);
    }
    const d = String(v.deathYear || '').trim();
    q.deathYear = d === '' ? null : Number(d);
    if (q.birthYear != null && q.deathYear != null && q.deathYear < q.birthYear) return { error: '逝世年份不能早于出生年份' };
    q.birthPlace = v.birthPlace || '';
    q.deathPlace = v.deathPlace || '';
    q.occupation = v.occupation || '';
    q.confidence = v.confidence || p.confidence || 'certain';
    const stamp = '【补充 ' + new Date().toISOString().slice(0, 10) + '】';
    if (v.bio) q.bio = (q.bio ? q.bio.trim() + '\n' : '') + stamp + v.bio;
    if (v.note) q.note = (q.note ? q.note.trim() + '\n' : '') + stamp + v.note;
    q.updatedAt = DB.now();
    return { person: q };
  }

  function commitSupplement(personId) {
    const state = ctx.getState();
    const p = state.persons.find((x) => x.id === personId);
    if (!p) return;
    const val = (s) => $(s) ? $(s).value.trim() : '';
    const res = planSupplement(personId, {
      birthDate: val('#ts-bdate'), birthDateMode: $('#ts-bmode') ? $('#ts-bmode').value : '',
      deathYear: val('#ts-death'), birthPlace: val('#ts-bplace'),
      deathPlace: val('#ts-dplace'), occupation: val('#ts-occ'),
      confidence: $('#ts-conf') ? $('#ts-conf').value : 'certain',
      bio: val('#ts-bio'), note: val('#ts-note')
    });
    if (res.error) return ctx.toast(res.error);
    commit({ personsToPut: [res.person], revision: '补充「' + (p.name || '未命名') + '」资料', revisionAction: '世系图资料补充' }, '已补充「' + (p.name || '未命名') + '」的资料');
    closeModal();
  }

  // ---------- 关系管理（维护现有人员之间的连线） ----------
  function openRelations(personId) {
    const state = ctx.getState();
    const p = state.persons.find((x) => x.id === personId);
    if (!p) return;
    const grouped = [
      { title: '父母', list: parentsOf(state, personId), dir: 'parent' },
      { title: '配偶', list: spousesOf(state, personId), dir: 'spouse' },
      { title: '子女', list: childrenOf(state, personId), dir: 'child' }
    ];
    const blocks = grouped.map((g) => {
      const rows = g.list.length ? g.list.map((r) => {
        const other = r.type === 'UNION' ? (r.from === personId ? r.to : r.from) : (g.dir === 'parent' ? r.from : r.to);
        const sub = r.type === 'UNION'
          ? [['married', '婚姻'], ['partner', '伴侣'], ['divorced', '离异']]
          : [['biological', '亲生'], ['adoptive', '收养'], ['step', '继亲'], ['unknown', '未详']];
        const arrow = g.dir === 'spouse' ? '↔' : g.dir === 'parent' ? '←' : '→';
        return '<div class="te-rel-row"><span>' + arrow + ' ' + esc(nameOf(state, other)) + '</span>' +
          '<select data-te-rel-sub="' + esc(r.id) + '">' + sub.map((s) =>
            '<option value="' + s[0] + '"' + (r.subtype === s[0] ? ' selected' : '') + '>' + s[1] + '</option>').join('') + '</select>' +
          '<button class="btn btn-sm btn-danger" data-te="del-rel" data-id="' + esc(r.id) + '">移除</button></div>';
      }).join('') : '<div class="field-hint">暂无</div>';
      return '<div class="te-rel-group"><div class="fg-kids-title">' + g.title + '（' + g.list.length + '）</div>' + rows + '</div>';
    }).join('');
    const options = state.persons.filter((x) => x.id !== personId)
      .slice().sort((a, b) => (a.birthYear || 9999) - (b.birthYear || 9999))
      .map((x) => '<option value="' + esc(x.id) + '">' + esc(x.name || '未命名') + '（' + esc(BD ? BD.format(x) : (x.birthYear || '年份未详')) + '）</option>').join('');

    openModal(
      '<div class="modal-head"><h2>关系管理 · ' + esc(p.name || '未命名') + '</h2><button class="icon-btn" data-te="close" aria-label="关闭">×</button></div>' +
      blocks +
      '<div class="card te-link-card"><div class="fg-kids-title">连接现有成员（不新增人员）</div>' +
        '<div class="field-row">' +
          '<div class="field"><label>关系方向</label><select id="tl-dir"><option value="parent">对方是当前成员的父母</option><option value="spouse">对方是当前成员的配偶</option><option value="child">对方是当前成员的子女</option></select></div>' +
          '<div class="field"><label>选择成员</label><select id="tl-target">' + (options || '<option value="">暂无其他成员</option>') + '</select></div>' +
          '<div class="field"><label>关系类型</label><select id="tl-sub"><option value="biological">亲生</option><option value="adoptive">收养</option><option value="step">继亲</option><option value="unknown">未详</option></select></div>' +
        '</div>' +
        '<label class="checkbox-line" style="margin-bottom:8px"><input type="checkbox" id="tl-joint" checked> 新增子女时，同时关联当前成员的配偶为共同父母</label>' +
        '<button class="btn btn-sm btn-primary" data-te="link-existing" data-id="' + esc(personId) + '">添加关系</button>' +
      '</div>' +
      '<div class="modal-foot"><button class="btn" data-te="close">完成</button></div>'
    );
    const dirSel = $('#tl-dir'), subSel = $('#tl-sub');
    if (dirSel && subSel) {
      dirSel.addEventListener('change', () => {
        const subs = dirSel.value === 'spouse'
          ? [['married', '婚姻'], ['partner', '伴侣'], ['divorced', '离异']]
          : [['biological', '亲生'], ['adoptive', '收养'], ['step', '继亲'], ['unknown', '未详']];
        subSel.innerHTML = subs.map((s) => '<option value="' + s[0] + '">' + s[1] + '</option>').join('');
      });
    }
  }

  function commitLinkExisting(personId) {
    const state = ctx.getState();
    const target = $('#tl-target').value;
    if (!target) return ctx.toast('请选择要连接的成员');
    const dir = $('#tl-dir').value, sub = $('#tl-sub').value;
    const existing = new Set(state.relations.map(relKey));
    const relationsToPut = [];
    const add = (from, to, type, s) => {
      const r = makeRelation(from, to, type, s);
      if (existing.has(relKey(r))) return false;
      existing.add(relKey(r)); relationsToPut.push(r); return true;
    };
    let ok = false;
    if (dir === 'parent') ok = add(target, personId, 'PARENT_CHILD', sub);
    else if (dir === 'spouse') ok = add(personId, target, 'UNION', sub);
    else {
      ok = add(personId, target, 'PARENT_CHILD', sub);
      if ($('#tl-joint') && $('#tl-joint').checked) {
        spousesOf(state, personId).forEach((u) => add(u.from === personId ? u.to : u.from, target, 'PARENT_CHILD', sub));
      }
    }
    if (!ok) return ctx.toast('该关系已存在，无需重复添加');
    commit({ relationsToPut, revision: '关系管理：连接「' + nameOf(state, personId) + '」与「' + nameOf(state, target) + '」', revisionAction: '世系图关系维护' },
      '已添加关系并同步 ' + relationsToPut.length + ' 条连线');
    closeModal();
  }

  function commitRelSubtype(relId) {
    const state = ctx.getState();
    const old = state.relations.find((r) => r.id === relId);
    const sel = document.querySelector('[data-te-rel-sub="' + relId + '"]');
    if (!old || !sel || old.subtype === sel.value) return;
    const q = Object.assign({}, old, { subtype: sel.value, updatedAt: DB.now() });
    commit({ relationsToPut: [q], revision: '修改关系类型为「' + (SUBTYPE_TEXT[sel.value] || sel.value) + '」', revisionAction: '世系图关系维护' }, '关系类型已更新')
      .then(() => openRelations(ctx.getSelectedId()));
  }

  function commitDelRel(relId) {
    if (!window.confirm('移除这条关系记录？成员资料不会被删除。')) return;
    commit({ relationsToDelete: [relId], revision: '移除关系记录', revisionAction: '世系图关系维护' }, '关系已移除')
      .then(() => openRelations(ctx.getSelectedId()));
  }

  // ---------- 事件绑定 ----------
  document.addEventListener('click', (ev) => {
    const t = ev.target.closest('[data-te]');
    if (!t) return;
    ev.stopImmediatePropagation();
    ev.stopPropagation();
    const act = t.dataset.te;
    const id = t.dataset.id;
    switch (act) {
      case 'quick-add':
      case 'add': openAdd(t.dataset.rel || 'child', id); break;
      case 'picker': openPicker(id); break;
      case 'edit': ctx.editPerson(id); break;
      case 'detail': ctx.detail(id); break;
      case 'set-root': ctx.setRoot(id); break;
      case 'supplement': openSupplement(id); break;
      case 'relations': openRelations(id); break;
      case 'commit-add': commitAdd(t.dataset.rel, id); break;
      case 'commit-supplement': commitSupplement(id); break;
      case 'link-existing': commitLinkExisting(id); break;
      case 'del-rel': commitDelRel(id); break;
      case 'close': closeModal(); break;
      default: break;
    }
  });

  document.addEventListener('change', (ev) => {
    if (ev.target.dataset && ev.target.dataset.teRelSub) commitRelSubtype(ev.target.dataset.teRelSub);
  });

  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' || ev.key === ' ') {
      const t = ev.target.closest && ev.target.closest('.tree-quick');
      if (t) { ev.preventDefault(); t.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
    }
  });

  function bind(newCtx) { ctx = Object.assign(ctx, newCtx || {}); }

  global.TreeEditor = {
    bind, refreshOverlay, renderBar,
    openPicker, openAdd, openSupplement, openRelations,
    planAdd, planSupplement
  };
})(window);
