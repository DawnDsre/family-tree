(function (global) {
  'use strict';

  // 成员资料、快捷新增、补充资料、关系管理、删除确认、口令确认等弹窗与写入逻辑。
  const DB = global.FamilyDB;
  const K = global.Kinship;
  const BD = global.BirthDate;
  const BR = global.BirthRank;
  const TE = global.TreeEditor;
  const esc = global.FamilyRender.esc;

  let ctx = {
    getState: () => ({ persons: [], relations: [], sources: [], settings: {} }),
    refresh: () => Promise.resolve(),
    toast: () => {}
  };
  let modalRoot = null;
  let photoState = { current: '', pending: undefined, busy: false };
  let pendingConfirm = null;
  let pendingPass = null;

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const stateNow = () => ctx.getState();
  const nameOf = (id) => {
    const p = stateNow().persons.find((x) => x.id === id);
    return p ? (p.name || '未命名') : '（未知成员）';
  };
  const genderText = (g) => g === 'M' ? '男' : g === 'F' ? '女' : '未详';
  const lifeText = (p) => BD ? BD.formatLifespan(p) : ([p.birthYear, p.deathYear].filter((x) => x != null).join('–') || '年份未详');
  const firstChar = (name) => (String(name || '未命名').trim().slice(0, 1) || '?');

  function avatar(p, cls) {
    const g = p && p.gender === 'M' ? ' is-male' : p && p.gender === 'F' ? ' is-female' : '';
    if (p && p.photo) return '<span class="mini-avatar ' + (cls || '') + ' has-photo' + g + '"><img src="' + esc(p.photo) + '" alt=""></span>';
    return '<span class="mini-avatar ' + (cls || '') + g + '">' + esc(firstChar(p && p.name)) + '</span>';
  }

  function placeFieldHtml(id, value, tip) {
    if (global.FamilyPlace) return global.FamilyPlace.fieldHtml(id, value || '', tip ? { tip: tip } : undefined);
    return '<input type="text" id="' + id + '" value="' + esc(value || '') + '" autocomplete="off">';
  }

  function openModal(html, cls) {
    if (!modalRoot) modalRoot = document.getElementById('modal-root');
    modalRoot.innerHTML = '<div class="modal-backdrop"><div class="modal ' + (cls || '') + '" role="dialog" aria-modal="true">' + html + '</div></div>';
    if (global.FamilyPlace) global.FamilyPlace.init(modalRoot);
    const f = modalRoot.querySelector('.modal input:not([type="hidden"]):not([type="file"]):not([hidden]), .modal select:not([disabled]):not([hidden]), .modal textarea');
    if (f) setTimeout(() => { try { f.focus(); } catch (e) {} }, 30);
  }

  function closeModal() {
    if (!modalRoot) modalRoot = document.getElementById('modal-root');
    if (modalRoot) modalRoot.innerHTML = '';
    pendingConfirm = null;
    pendingPass = null;
    photoState = { current: '', pending: undefined, busy: false };
  }

  function modalHead(eyebrow, title, sub, closeAct) {
    return '<div class="modal-head"><div class="modal-head-text">' +
      (eyebrow ? '<span class="modal-eyebrow">' + esc(eyebrow) + '</span>' : '') +
      '<h2>' + esc(title) + '</h2>' +
      (sub ? '<p class="modal-sub">' + esc(sub) + '</p>' : '') +
      '</div><button type="button" class="icon-btn" data-eact="' + (closeAct || 'close') + '" aria-label="关闭">×</button></div>';
  }

  function segmented(id, value, opts) {
    return '<div class="segmented" role="group">' + opts.map((o) =>
      '<button type="button" class="seg-btn' + (o[0] === value ? ' is-active' : '') + '" data-eact="seg" data-target="' + id + '" data-val="' + esc(o[0]) + '" aria-pressed="' + (o[0] === value) + '">' + esc(o[1]) + '</button>'
    ).join('') + '</div><input type="hidden" id="' + id + '" value="' + esc(value) + '">';
  }

  function birthHint(modeSelId, inputId, hintId) {
    const modeSel = $('#' + modeSelId), input = $('#' + inputId), hint = $('#' + hintId);
    if (!modeSel || !input || !hint || !BD) return { ok: true, mode: '', year: null, month: null, day: null };
    const mode = modeSel.value;
    input.placeholder = BD.placeholderOf(mode);
    const r = BD.parse(input.value.trim(), mode);
    hint.textContent = r.ok ? BD.hintOf(mode) : r.error;
    hint.classList.toggle('is-error', !r.ok);
    input.classList.toggle('is-error', !r.ok);
    return r;
  }

  function compressPhoto(file, cb) {
    if (!file || !/^image\//.test(file.type || '')) return cb('');
    const fr = new FileReader();
    fr.onload = () => {
      const img = new Image();
      img.onload = () => {
        const max = 480;
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * scale));
        c.height = Math.max(1, Math.round(img.height * scale));
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0, c.width, c.height);
        let data = '';
        try { data = c.toDataURL('image/jpeg', 0.82); } catch (e) { data = fr.result; }
        cb(data);
      };
      img.onerror = () => cb('');
      img.src = fr.result;
    };
    fr.onerror = () => cb('');
    fr.readAsDataURL(file);
  }

  // ============================================================
  // 成员编辑 / 新增
  // ============================================================
  function paintPhoto() {
    const box = $('#pf-photo-box');
    if (!box) return;
    const src = photoState.pending !== undefined ? photoState.pending : photoState.current;
    const preview = $('#pf-photo-preview');
    if (preview) {
      preview.innerHTML = src ? '<img src="' + esc(src) + '" alt="成员照片">' : '<span class="pf-photo-empty">＋</span>';
    }
    box.classList.toggle('has-photo', !!src);
    box.classList.toggle('is-busy', photoState.busy);
    const rm = $('#pf-photo-remove');
    if (rm) rm.hidden = !src;
    const hint = $('#pf-photo-status');
    if (hint) hint.textContent = photoState.busy ? '正在压缩照片…' : (src ? '照片仅保存在本机浏览器' : '点击、拖拽或粘贴照片');
  }

  function handlePhotoFile(file) {
    if (!file || !/^image\//.test(file.type || '')) { ctx.toast('请选择图片文件（JPG / PNG / WebP）'); return; }
    photoState.busy = true;
    paintPhoto();
    compressPhoto(file, (dataUrl) => {
      photoState.busy = false;
      if (!dataUrl) { ctx.toast('照片处理失败，请重试'); paintPhoto(); return; }
      photoState.pending = dataUrl;
      paintPhoto();
    });
  }

  function paintRankHint() {
    const box = $('#pf-rank-hint');
    if (!box || !BR) return;
    const id = $('#pf-id') ? $('#pf-id').value : '';
    const cur = $('#pf-rank') ? $('#pf-rank').value : '';
    const st = stateNow();
    const rec = id ? st.persons.find((x) => x.id === id) : null;
    if (!rec) {
      box.innerHTML = '按性别与出生顺序标注（长子、次子、长女…），可留空。';
      return;
    }
    const sug = BR.suggestion(rec, st);
    if (!sug) {
      box.innerHTML = '按性别与出生顺序标注；当前暂无同父母兄弟姐妹可用于推算，可自行选择或留空。';
      return;
    }
    const sugLabel = BR.label(sug.code);
    const same = sug.code === cur;
    box.innerHTML = '按共同父母与出生日期推算：同性别第 ' + sug.order + ' 位（共 ' + sug.count + ' 位），建议「' + esc(sugLabel) + '」' +
      (same ? ' · 已与建议一致' : ' <button type="button" class="link-btn" data-eact="apply-rank-suggestion" data-code="' + esc(sug.code) + '">采用建议</button>');
  }

  // 新增成员时的亲属关系绑定（下一辈自动关联父母关系；不唯一时由用户选择）
  function personBindSectionHtml(st, defaultRel, anchorId) {
    if (!st.persons.length) return '';
    const opts = [['child', '作为下一辈（子女）'], ['spouse', '作为配偶'], ['parent', '作为上一辈（父母）'], ['none', '独立成员（暂不关联）']];
    const anchorOptions = st.persons.map((p) => '<option value="' + esc(p.id) + '"' + (p.id === anchorId ? ' selected' : '') + '>' + esc(p.name || '未命名') + '</option>').join('');
    return '<div class="form-section" id="pf-rel-section">' +
      '<div class="form-section-title"><span>亲属关系绑定</span></div>' +
      '<div class="field-row-2">' +
        '<div class="field"><label for="pf-rel">新成员与现有成员的关系</label><select id="pf-rel">' +
          opts.map((o) => '<option value="' + o[0] + '"' + (o[0] === defaultRel ? ' selected' : '') + '>' + o[1] + '</option>').join('') +
        '</select></div>' +
        '<div class="field" id="pf-anchor-field"><label for="pf-anchor">关联成员</label><select id="pf-anchor">' + anchorOptions + '</select></div>' +
      '</div>' +
      '<div class="field" id="pf-bind-wrap"></div>' +
      '<div class="plan-preview"><div class="plan-preview-title"><span class="plan-preview-dot"></span>将创建的亲属关系</div><div id="pf-rel-lines" class="plan-preview-body"></div></div>' +
    '</div>';
  }

  function paintPersonBind() {
    const relEl = $('#pf-rel');
    if (!relEl) return;
    const st = stateNow();
    const rel = relEl.value;
    const anchorSel = $('#pf-anchor');
    const anchorId = anchorSel ? anchorSel.value : '';
    const fieldWrap = $('#pf-anchor-field');
    if (fieldWrap) fieldWrap.style.display = rel === 'none' ? 'none' : '';
    const bindWrap = $('#pf-bind-wrap');
    const linesEl = $('#pf-rel-lines');
    if (bindWrap) {
      if (rel === 'none') {
        bindWrap.innerHTML = '<p class="rel-note">不建立亲属关系，新成员将作为独立成员保存，可稍后在关系管理中补充。</p>';
      } else if (rel === 'child') {
        const FU = global.FamilyUnits;
        const pb = (FU && FU.parentBindingPlan) ? FU.parentBindingPlan(st, anchorId) : null;
        if (pb) {
          const hint = pb.ambiguous
            ? '当前成员存在多位配偶或共同父母，请选择本次新增成员要绑定的父母关系；保存后连线将从所选关系的「配偶」节点引出。'
            : (pb.unique
              ? '已自动关联到当前成员的唯一父母关系（' + esc(pb.couples[0].short) + '）；保存后连线将从两人之间的「配偶」节点引出。'
              : '当前成员暂无配偶或共同父母记录，新成员将仅与当前成员建立亲子关系。');
          bindWrap.innerHTML = '<label for="pf-parentbind">父母关系绑定</label><select id="pf-parentbind">' +
            (pb.ambiguous ? '<option value="">请选择要绑定的父母关系…</option>' : '') +
            pb.options.map((o) => '<option value="' + esc(o.key) + '"' + (o.key === pb.autoKey ? ' selected' : '') + '>' + esc(o.label) + '</option>').join('') +
            '</select><div class="field-hint">' + hint + '</div>';
        } else {
          bindWrap.innerHTML = '';
        }
      } else if (rel === 'spouse') {
        bindWrap.innerHTML = '<div class="field-hint">将建立「' + esc(nameOf(anchorId)) + ' ↔ 新成员」的配偶关系。</div>';
      } else if (rel === 'parent') {
        bindWrap.innerHTML = '<div class="field-hint">新成员将作为「' + esc(nameOf(anchorId)) + '」的父母（上一辈），建立 新成员 → ' + esc(nameOf(anchorId)) + ' 的亲子关系。</div>';
      }
    }
    if (rel !== 'child' && linesEl) {
      if (rel === 'none') linesEl.innerHTML = '<div class="plan-line"><span>不创建亲属关系</span></div>';
      else if (rel === 'spouse') linesEl.innerHTML = '<div class="plan-line"><span class="plan-check">✓</span><span>新增配偶关系：' + esc(nameOf(anchorId)) + ' ↔ 新成员（婚姻）</span></div>';
      else if (rel === 'parent') linesEl.innerHTML = '<div class="plan-line"><span class="plan-check">✓</span><span>新增亲子关系：新成员 → ' + esc(nameOf(anchorId)) + '（亲生）</span></div>';
      return;
    }
    paintPersonBindLines();
  }

  function paintPersonBindLines() {
    const linesEl = $('#pf-rel-lines');
    if (!linesEl) return;
    const relEl = $('#pf-rel');
    if (!relEl) return;
    const st = stateNow();
    const rel = relEl.value;
    const anchorId = $('#pf-anchor') ? $('#pf-anchor').value : '';
    if (rel === 'none') { linesEl.innerHTML = '<div class="plan-line"><span>不创建亲属关系</span></div>'; return; }
    if (rel === 'spouse') { linesEl.innerHTML = '<div class="plan-line"><span class="plan-check">✓</span><span>新增配偶关系：' + esc(nameOf(anchorId)) + ' ↔ 新成员（婚姻）</span></div>'; return; }
    if (rel === 'parent') { linesEl.innerHTML = '<div class="plan-line"><span class="plan-check">✓</span><span>新增亲子关系：新成员 → ' + esc(nameOf(anchorId)) + '（亲生）</span></div>'; return; }
    const FU = global.FamilyUnits;
    const pb = (FU && FU.parentBindingPlan) ? FU.parentBindingPlan(st, anchorId) : null;
    const key = $('#pf-parentbind') ? $('#pf-parentbind').value : '';
    const pids = pb ? FU.resolveParentBinding(pb, key) : null;
    if (!pids) {
      linesEl.innerHTML = '<div class="plan-error">请选择新成员要绑定的父母关系</div>';
      return;
    }
    linesEl.innerHTML = pids.map((pid) =>
      '<div class="plan-line"><span class="plan-check">✓</span><span>父母 → 子女：' + esc(nameOf(pid)) + ' → 新成员（亲生）</span></div>'
    ).join('');
  }

  function openPersonForm(id) {
    const st = stateNow();
    const p = id ? st.persons.find((x) => x.id === id) : null;
    const v = p || { name: '', courtesyName: '', gender: 'U', birthYear: null, deathYear: null, birthRank: '', birthPlace: '', deathPlace: '', occupation: '', bio: '', note: '', confidence: 'certain', photo: '' };
    const birthMode = p && BD ? BD.modeOf(p) : (BD ? 'year_month' : '');
    const birthVal = BD ? BD.isoOf(p || { birthYear: null }) : (v.birthYear == null ? '' : v.birthYear);
    const moreOpen = !!(p && (v.birthPlace || v.deathPlace || v.occupation || v.bio || v.note));
    photoState = { current: v.photo || '', pending: undefined, busy: false };
    const isEdit = !!p;
    const curSel = (!isEdit && ctx.getSelectedId) ? ctx.getSelectedId() : '';
    const selId = (curSel && st.persons.some((x) => x.id === curSel)) ? curSel : (st.persons[0] ? st.persons[0].id : '');
    const defaultRel = (!isEdit && curSel && st.persons.some((x) => x.id === curSel)) ? 'child' : 'none';

    openModal(
      modalHead(isEdit ? '成员资料' : '新增成员', isEdit ? '编辑成员' : '添加成员', isEdit ? '修改后将立即同步到世系图与所有视图' : '仅填写姓名即可保存，其余资料可稍后补充') +
      '<input type="hidden" id="pf-id" value="' + esc(p ? p.id : '') + '">' +
      '<div class="modal-body">' +
        '<div class="pf-top">' +
          '<div class="pf-photo' + (v.photo ? ' has-photo' : '') + '" id="pf-photo-box" data-eact="pick-photo" role="button" tabindex="0" title="点击、拖拽或粘贴照片">' +
            '<div id="pf-photo-preview" class="pf-photo-preview">' + (v.photo ? '<img src="' + esc(v.photo) + '" alt="成员照片">' : '<span class="pf-photo-empty">＋</span>') + '</div>' +
            '<span class="pf-photo-badge">照片</span>' +
          '</div>' +
          '<div class="pf-photo-meta">' +
            '<div class="pf-photo-title">成员照片 <span class="label-opt">可选</span></div>' +
            '<p id="pf-photo-status" class="field-hint">' + (v.photo ? '照片仅保存在本机浏览器' : '点击、拖拽或粘贴照片') + '</p>' +
            '<div class="pf-photo-actions">' +
              '<button type="button" class="link-btn" data-eact="pick-photo">选择照片</button>' +
              '<button type="button" class="link-btn is-danger" id="pf-photo-remove" data-eact="remove-photo"' + (v.photo ? '' : ' hidden') + '>移除照片</button>' +
            '</div>' +
          '</div>' +
          '<input type="file" id="pf-photo-file" accept="image/*" hidden>' +
        '</div>' +

        '<div class="form-section">' +
          '<div class="form-section-title"><span>基本信息</span></div>' +
          '<div class="field-row-2">' +
            '<div class="field"><label for="pf-name">姓名 <em>*</em></label><input type="text" id="pf-name" value="' + esc(v.name) + '" placeholder="请输入姓名" autocomplete="off"></div>' +
            '<div class="field"><label for="pf-courtesy">字号 / 别名 <span class="label-opt">可选</span></label><input type="text" id="pf-courtesy" value="' + esc(v.courtesyName || '') + '" placeholder="如：号松溪" autocomplete="off"></div>' +
          '</div>' +
          '<div class="field-row-2">' +
            '<div class="field"><label>性别</label>' + segmented('pf-gender', v.gender || 'U', [['M', '男'], ['F', '女'], ['U', '未详']]) + '</div>' +
            '<div class="field"><label for="pf-rank">子女排行 <span class="label-opt">可选</span></label><select id="pf-rank">' + (BR ? BR.optionsHtml(v.birthRank || '', true) : '') + '</select></div>' +
          '</div>' +
          '<div id="pf-rank-hint" class="field-hint"></div>' +
        '</div>' +

        '<div class="form-section">' +
          '<div class="form-section-title"><span>出生与逝世</span></div>' +
          '<div class="field-row-2">' +
            '<div class="field"><label for="pf-birth">出生日期</label>' +
              '<div class="date-control">' +
                '<select id="pf-bdate-mode" class="date-mode-select" aria-label="出生日期形式">' + (BD ? BD.optionsHtml(birthMode, true) : '') + '</select>' +
                '<input type="text" id="pf-birth" class="date-input" value="' + esc(birthVal) + '" placeholder="' + esc(BD ? BD.placeholderOf(birthMode) : '如 1975-06') + '" inputmode="numeric" autocomplete="off">' +
              '</div>' +
              '<div id="pf-bdate-hint" class="field-hint"></div>' +
            '</div>' +
            '<div class="field"><label for="pf-death">逝世年份 <span class="label-opt">留空表示在世</span></label><input type="number" id="pf-death" value="' + esc(v.deathYear == null ? '' : v.deathYear) + '" placeholder="如 2019" inputmode="numeric"></div>' +
          '</div>' +
        '</div>' +

        (!isEdit ? personBindSectionHtml(st, defaultRel, selId) : '') +
        '<details class="form-more"' + (moreOpen ? ' open' : '') + '>' +
          '<summary><span>更多资料</span><span class="summary-hint">籍贯、职业、生平与出处</span></summary>' +
          '<div class="form-more-body">' +
            '<div class="field"><label>出生地 / 籍贯 <span class="label-opt">可按省市区选择，也可切换为手动输入</span></label>' +
              placeFieldHtml('pf-bplace', v.birthPlace, '出生地或祖籍地；可只选到省 / 市，其余手填') + '</div>' +
            '<div class="field"><label>逝世地 <span class="label-opt">可选</span></label>' +
              placeFieldHtml('pf-dplace', v.deathPlace, '可只选到省 / 市，其余手填') + '</div>' +
            '<div class="field-row-2">' +
              '<div class="field"><label for="pf-occ">职业 / 身份</label><input type="text" id="pf-occ" value="' + esc(v.occupation || '') + '" placeholder="如：教师、工程师"></div>' +
              '<div class="field"><label for="pf-conf">资料可信度</label><select id="pf-conf">' +
                [['certain', '确定'], ['probable', '较可能'], ['uncertain', '待考']].map((o) => '<option value="' + o[0] + '"' + (v.confidence === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') +
              '</select></div>' +
            '</div>' +
            '<div class="field"><label for="pf-bio">生平</label><textarea id="pf-bio" rows="3" placeholder="生平经历、主要事迹等">' + esc(v.bio || '') + '</textarea></div>' +
            '<div class="field"><label for="pf-note">备注（资料来源、考据等）</label><textarea id="pf-note" rows="2" placeholder="如：族谱卷三、口述记录">' + esc(v.note || '') + '</textarea></div>' +
          '</div>' +
        '</details>' +
      '</div>' +
      '<div class="modal-foot"><span class="foot-note">Ctrl / ⌘ + Enter 快速保存</span><span class="foot-spacer"></span>' +
        '<button type="button" class="btn btn-ghost" data-eact="close">取消</button>' +
        '<button type="button" class="btn btn-primary" data-eact="save-person">' + (isEdit ? '保存修改' : '添加成员') + '</button>' +
      '</div>'
    , 'modal-member');
    birthHint('pf-bdate-mode', 'pf-birth', 'pf-bdate-hint');
    paintRankHint();
    paintPhoto();
    paintPersonBind();
  }

  function savePersonForm() {
    const nameEl = $('#pf-name');
    if (!nameEl) return;
    const name = nameEl.value.trim();
    if (!name) {
      nameEl.classList.add('is-error');
      nameEl.focus();
      ctx.toast('请填写成员姓名');
      return;
    }
    nameEl.classList.remove('is-error');
    const id = $('#pf-id').value;
    const st = stateNow();
    const old = id ? st.persons.find((x) => x.id === id) : null;
    const bmode = $('#pf-bdate-mode') ? $('#pf-bdate-mode').value : '';
    const bres = BD ? BD.parse($('#pf-birth').value.trim(), bmode) : { ok: true, mode: '', year: null, month: null, day: null };
    if (!bres.ok) {
      const h = $('#pf-bdate-hint');
      if (h) { h.textContent = bres.error; h.classList.add('is-error'); }
      const bi = $('#pf-birth');
      if (bi) { bi.classList.add('is-error'); bi.focus(); }
      ctx.toast(bres.error);
      return;
    }
    const dRaw = $('#pf-death').value.trim();
    const deathYear = dRaw === '' ? null : Number(dRaw);
    if (deathYear != null && (!isFinite(deathYear) || Math.floor(deathYear) !== deathYear || deathYear < 1000 || deathYear > 2100)) {
      $('#pf-death').classList.add('is-error');
      $('#pf-death').focus();
      ctx.toast('逝世年份须为 1000–2100 之间的整数');
      return;
    }
    if (bres.year != null && deathYear != null && deathYear < bres.year) {
      $('#pf-death').classList.add('is-error');
      $('#pf-death').focus();
      ctx.toast('逝世年份不能早于出生年份');
      return;
    }
    const gender = $('#pf-gender').value;
    let birthRank = $('#pf-rank') ? $('#pf-rank').value : '';
    let rankNotice = '';
    if (birthRank && BR && (gender === 'M' || gender === 'F')) {
      const hit = BR.parse(birthRank);
      if (hit && hit.gender !== gender) {
        birthRank = BR.switchGender(birthRank, gender);
        rankNotice = '；排行已按性别调整为「' + BR.label(birthRank) + '」';
      }
    }
    const rec = old ? Object.assign({}, old) : {
      tags: [], photo: '', createdAt: DB.now()
    };
    Object.assign(rec, {
      name,
      courtesyName: $('#pf-courtesy').value.trim(),
      gender,
      deathYear,
      birthRank,
      birthPlace: $('#pf-bplace').value.trim(),
      deathPlace: $('#pf-dplace').value.trim(),
      occupation: $('#pf-occ').value.trim(),
      bio: $('#pf-bio').value.trim(),
      note: $('#pf-note').value.trim(),
      confidence: $('#pf-conf').value
    });
    if (BD) Object.assign(rec, BD.apply(rec, bres)); else rec.birthYear = bres.year;
    if (photoState.pending !== undefined) rec.photo = photoState.pending;
    else if (!old) rec.photo = '';
    // 新增成员：按「亲属关系绑定」自动创建关系；下一辈绑定到所选父母关系（含共同父母）
    let bind = null;
    if (!old) {
      const relEl = $('#pf-rel');
      const rel = relEl ? relEl.value : 'none';
      if (rel !== 'none') {
        const anchorId = $('#pf-anchor') ? $('#pf-anchor').value : '';
        if (!anchorId || !st.persons.some((x) => x.id === anchorId)) {
          ctx.toast('请选择要关联的成员');
          return;
        }
        if (rel === 'child') {
          const FU = global.FamilyUnits;
          const pb = (FU && FU.parentBindingPlan) ? FU.parentBindingPlan(st, anchorId) : null;
          const key = $('#pf-parentbind') ? $('#pf-parentbind').value : '';
          const pids = pb ? FU.resolveParentBinding(pb, key) : null;
          if (!pids) {
            ctx.toast('请选择新成员要绑定的父母关系');
            const el = $('#pf-parentbind');
            if (el) el.focus();
            return;
          }
          bind = { type: 'PARENT_CHILD', pids, down: true, subtype: 'biological' };
        } else if (rel === 'spouse') {
          bind = { type: 'UNION', pids: [anchorId], subtype: 'married' };
        } else if (rel === 'parent') {
          bind = { type: 'PARENT_CHILD', pids: [anchorId], down: false, subtype: 'biological' };
        }
      }
    }
    if (!old) {
      rec.id = DB.uid();
      rec.createdAt = DB.now();
      rec.updatedAt = DB.now();
      const relationsToPut = [];
      if (bind) {
        const mkRel = (from, to, type, subtype) => ({
          id: DB.uid(), type, from, to, subtype,
          startDate: '', endDate: '', place: '', note: '', confidence: 'certain',
          createdAt: DB.now(), updatedAt: DB.now()
        });
        if (bind.type === 'UNION') {
          relationsToPut.push(mkRel(rec.id, bind.pids[0], 'UNION', bind.subtype));
        } else if (bind.down) {
          bind.pids.forEach((pid) => relationsToPut.push(mkRel(pid, rec.id, 'PARENT_CHILD', bind.subtype)));
        } else {
          relationsToPut.push(mkRel(rec.id, bind.pids[0], 'PARENT_CHILD', bind.subtype));
        }
      }
      const btn0 = $('[data-eact="save-person"]');
      if (btn0) btn0.disabled = true;
      DB.commitBatch({
        personsToPut: [rec],
        relationsToPut: relationsToPut,
        revision: '新增成员：' + name + (bind ? '（已绑定 ' + relationsToPut.length + ' 条亲属关系）' : ''),
        revisionAction: '成员资料'
      }).then(() => {
        closeModal();
        ctx.refresh({ selectId: rec.id, revealId: rec.id, flashId: rec.id }).then(() => {
          ctx.toast('已添加成员' + rankNotice + (bind ? '，并关联 ' + relationsToPut.length + ' 条亲属关系' : ''));
        });
      }).catch((err) => {
        if (btn0) btn0.disabled = false;
        ctx.toast('保存失败：' + (err && err.message ? err.message : '未知错误'));
      });
      return;
    }
    const btn = $('[data-eact="save-person"]');
    if (btn) btn.disabled = true;
    DB.savePerson(rec)
      .then((saved) => DB.appendRevision(old ? '编辑成员' : '新增成员', name).then(() => saved))
      .then((saved) => {
        const sid = saved.id || id;
        closeModal();
        return ctx.refresh({ selectId: sid, revealId: sid, flashId: sid }).then(() => {
          ctx.toast((old ? '已保存修改' : '已添加成员') + rankNotice);
        });
      })
      .catch((err) => {
        if (btn) btn.disabled = false;
        ctx.toast('保存失败：' + (err && err.message ? err.message : '未知错误'));
      });
  }

  // ============================================================
  // 删除成员确认
  // ============================================================
  function openDeletePerson(id) {
    const st = stateNow();
    const p = st.persons.find((x) => x.id === id);
    if (!p) return;
    const idx = K.buildIndex(st);
    const parents = K.parents(idx, id).length;
    const spouses = K.spouses(idx, id).length;
    const children = K.children(idx, id).length;
    const total = (st.relations || []).filter((r) => r.from === id || r.to === id).length;
    const chips = [
      parents ? '父母 ' + parents : '', spouses ? '配偶 ' + spouses : '', children ? '子女 ' + children : ''
    ].filter(Boolean).join(' · ') || '无连带关系';
    openModal(
      modalHead('删除成员', '确认删除「' + (p.name || '未命名') + '」？', '此操作不可撤销，请谨慎确认') +
      '<div class="modal-body">' +
        '<div class="confirm-person">' + avatar(p, 'mini-avatar-lg') +
          '<div><strong>' + esc(p.name || '未命名') + '</strong><span>' + esc(genderText(p.gender)) + ' · ' + esc(lifeText(p)) + '</span></div>' +
        '</div>' +
        '<p class="confirm-text">将永久删除该成员的资料与照片，并同时解除 <b>' + total + '</b> 条亲属连线：</p>' +
        '<div class="confirm-chips"><span class="chip chip-warn">' + esc(chips) + '</span></div>' +
        '<p class="confirm-note">其他成员不会被删除，其资料完整保留，仅移除与本成员的连线。</p>' +
      '</div>' +
      '<div class="modal-foot"><button type="button" class="btn btn-ghost" data-eact="close">取消</button>' +
        '<button type="button" class="btn btn-danger-solid" data-eact="confirm-delete-person" data-id="' + esc(id) + '">确认删除</button></div>'
    , 'modal-sm');
  }

  function commitDeletePerson(id) {
    const p = stateNow().persons.find((x) => x.id === id);
    if (!p) return;
    closeModal();
    DB.deletePerson(id)
      .then(() => DB.appendRevision('删除成员', p.name || '未命名'))
      .then(() => ctx.refresh({ deletedId: id }))
      .then(() => ctx.toast('已删除「' + (p.name || '未命名') + '」'))
      .catch((err) => ctx.toast('删除失败：' + (err && err.message ? err.message : '未知错误')));
  }

  // ============================================================
  // 通用确认 / 口令弹窗
  // ============================================================
  function confirmDialog(opts) {
    pendingConfirm = opts.onConfirm || null;
    openModal(
      modalHead(opts.eyebrow || '操作确认', opts.title || '确认继续？', opts.message || '') +
      '<div class="modal-body">' + (opts.bodyHtml || '') + '</div>' +
      '<div class="modal-foot"><button type="button" class="btn btn-ghost" data-eact="close">取消</button>' +
        '<button type="button" class="btn ' + (opts.danger === false ? 'btn-primary' : 'btn-danger-solid') + '" data-eact="confirm-ok">' + esc(opts.confirmLabel || '确认') + '</button></div>'
    , 'modal-sm');
  }

  function openPassphrase(opts) {
    pendingPass = opts;
    openModal(
      modalHead(opts.eyebrow || '口令确认', opts.title || '输入口令', opts.desc || '') +
      '<div class="modal-body">' +
        '<div class="field"><label for="pp-1">' + esc(opts.inputLabel || '口令') + '</label><input type="password" id="pp-1" autocomplete="off" placeholder="' + esc(opts.placeholder || '请输入口令') + '"></div>' +
        (opts.needConfirm ? '<div class="field"><label for="pp-2">再次输入口令</label><input type="password" id="pp-2" autocomplete="off" placeholder="请再次输入以确认"></div>' : '') +
        '<div class="field-hint is-error" id="pp-error"></div>' +
      '</div>' +
      '<div class="modal-foot"><button type="button" class="btn btn-ghost" data-eact="close">取消</button>' +
        '<button type="button" class="btn btn-primary" data-eact="pass-ok">' + esc(opts.confirmLabel || '确定') + '</button></div>'
    , 'modal-sm');
  }

  function submitPassphrase() {
    if (!pendingPass) return;
    const o = pendingPass;
    const p1 = $('#pp-1') ? $('#pp-1').value : '';
    const p2 = $('#pp-2') ? $('#pp-2').value : '';
    const errEl = $('#pp-error');
    const fail = (msg) => { if (errEl) { errEl.textContent = msg; errEl.classList.add('is-error'); } ctx.toast(msg); };
    if (!p1) { fail('请输入口令'); $('#pp-1').focus(); return; }
    if (o.needConfirm) {
      if (p1.length < 4) { fail('口令至少需要 4 位'); $('#pp-1').focus(); return; }
      if (p1 !== p2) { fail('两次输入的口令不一致'); $('#pp-2').focus(); return; }
    }
    const btn = $('[data-eact="pass-ok"]');
    if (btn) btn.disabled = true;
    Promise.resolve(o.onSubmit(p1))
      .then(() => { if (o.closeOnSuccess !== false) closeModal(); })
      .catch((err) => {
        if (btn) btn.disabled = false;
        fail(err && err.message ? err.message : '操作失败，请检查口令');
      });
  }

  // ============================================================
  // 快捷新增关联人员
  // ============================================================
  const REL_CFG = {
    parent: { title: '父母', desc: '新增父亲或母亲，并直接与当前成员建立亲子关系' },
    spouse: { title: '配偶', desc: '新增配偶，并与当前成员建立婚姻关系' },
    child: { title: '子女', desc: '新增子女；若当前成员已有配偶，可同时关联双方为共同父母' },
    sibling: { title: '兄弟姐妹', desc: '新增兄弟姐妹，并与当前成员共享父母' }
  };

  function quickAddDefaults(rel, anchor) {
    let gender = 'U';
    if (rel === 'parent') gender = 'M';
    else if (rel === 'spouse') gender = anchor.gender === 'M' ? 'F' : anchor.gender === 'F' ? 'M' : 'U';
    return gender;
  }

  function openQuickAdd(rel, anchorId) {
    const cfg = REL_CFG[rel];
    if (!cfg) return;
    const st = stateNow();
    const anchor = st.persons.find((p) => p.id === anchorId);
    if (!anchor) return;
    const idx = K.buildIndex(st);
    const spouses = K.spouses(idx, anchorId).map((id) => st.persons.find((p) => p.id === id)).filter(Boolean);
    const parents = K.parents(idx, anchorId).map((id) => st.persons.find((p) => p.id === id)).filter(Boolean);
    const children = K.children(idx, anchorId).map((id) => st.persons.find((p) => p.id === id)).filter(Boolean);
    const gender = quickAddDefaults(rel, anchor);
    const anchorName = anchor.name || '未命名';

    let subOptions, extraHtml = '';
    if (rel === 'spouse') {
      subOptions = [['married', '婚姻'], ['partner', '伴侣'], ['divorced', '离异']];
      if (children.length) {
        extraHtml = '<label class="check-row"><input type="checkbox" id="qa-link-kids"><span>将当前成员已有的 ' + children.length + ' 位子女同时关联到新配偶（仅确定共同生育时勾选）</span></label>';
      } else {
        extraHtml = '<p class="rel-note">当前成员暂无子女记录；保存后可在关系管理中继续补充。</p>';
      }
    } else if (rel === 'child') {
      subOptions = [['biological', '亲生'], ['adoptive', '收养'], ['step', '继亲'], ['unknown', '未详']];
      const FU = global.FamilyUnits;
      const pb = (FU && FU.parentBindingPlan) ? FU.parentBindingPlan(st, anchorId) : null;
      if (pb) {
        const hint = pb.ambiguous
          ? '当前成员存在多位配偶或共同父母，请选择本次新增子女要绑定的父母关系；连线将从所选关系的「配偶」节点引出。'
          : (pb.unique
            ? '已自动关联到当前成员的唯一父母关系（' + esc(pb.couples[0].short) + '）；连线将从两人之间的「配偶」节点引出。'
            : '当前成员暂无配偶或共同父母记录，新子女将仅与当前成员建立亲子关系。');
        extraHtml = '<div class="field"><label for="qa-parentbind">父母关系绑定</label>' +
          '<select id="qa-parentbind" aria-label="父母关系绑定">' +
          (pb.ambiguous ? '<option value="">请选择要绑定的父母关系…</option>' : '') +
          pb.options.map((o) => '<option value="' + esc(o.key) + '"' + (o.key === pb.autoKey ? ' selected' : '') + '>' + esc(o.label) + '</option>').join('') +
          '</select><div class="field-hint">' + hint + '</div></div>';
      } else if (spouses.length) {
        extraHtml = '<label class="check-row"><input type="checkbox" id="qa-joint" checked><span>同时关联配偶为共同父母，父母双方共同指向同一子女</span></label>' +
          '<select id="qa-cospouse" aria-label="共同父母">' + spouses.map((s) => '<option value="' + esc(s.id) + '">' + esc(s.name || '未命名') + '（' + esc(lifeText(s)) + '）</option>').join('') + '</select>';
      } else {
        extraHtml = '<p class="rel-note">当前成员尚无配偶记录，新子女将仅与当前成员建立亲子关系；可稍后添加配偶并关联。</p>';
      }
    } else if (rel === 'sibling') {
      let sibOpts = [['full', '同父母（共享全部父母）']];
      if (parents.length) {
        const hasFather = parents.some((pp) => pp.gender !== 'F');
        const hasMother = parents.some((pp) => pp.gender !== 'M');
        if (hasFather) sibOpts.push(['paternal', '同父（仅共享父亲）']);
        if (hasMother) sibOpts.push(['maternal', '同母（仅共享母亲）']);
        subOptions = sibOpts;
        extraHtml = '<p class="rel-note">将与「' + esc(anchorName) + '」共享父母：' + esc(parents.map((pp) => pp.name || '未命名').join('、')) + '。</p>';
      } else {
        subOptions = [['full', '同父母（共享新建父母）']];
        extraHtml = '<label class="check-row"><input type="checkbox" id="qa-new-parent" checked><span>当前成员尚无父母记录，自动创建一位共同父母（待补录，可稍后完善资料）</span></label>' +
          '<select id="qa-pgender" aria-label="共同父母性别"><option value="M">父亲（男）</option><option value="F">母亲（女）</option></select>';
      }
    } else {
      subOptions = [['biological', '亲生'], ['adoptive', '收养'], ['step', '继亲'], ['unknown', '未详']];
    }

    openModal(
      modalHead('快捷添加 · 围绕「' + anchorName + '」', '添加' + cfg.title, cfg.desc) +
      '<div class="modal-body">' +
        '<div class="form-section">' +
          '<div class="form-section-title"><span>成员信息</span></div>' +
          '<div class="field-row-2">' +
            '<div class="field"><label for="qa-name">姓名 <em>*</em></label><input type="text" id="qa-name" placeholder="请输入姓名" autocomplete="off"></div>' +
            '<div class="field"><label>性别</label>' + segmented('qa-gender', gender, [['M', '男'], ['F', '女'], ['U', '未详']]) + '</div>' +
          '</div>' +
          '<div class="field"><label for="qa-bdate">出生日期 <span class="label-opt">可选</span></label>' +
            '<div class="date-control">' +
              '<select id="qa-bmode" class="date-mode-select" aria-label="出生日期形式">' + (BD ? BD.optionsHtml('year_month', true) : '') + '</select>' +
              '<input type="text" id="qa-bdate" class="date-input" placeholder="' + esc(BD ? BD.placeholderOf('year_month') : '如 1975-06') + '" inputmode="numeric" autocomplete="off">' +
            '</div>' +
            '<div id="qa-bhint" class="field-hint">' + esc(BD ? BD.hintOf('year_month') : '') + '</div>' +
          '</div>' +
          '<details class="form-more form-more-inline">' +
            '<summary><span>更多可选信息</span><span class="summary-hint">排行、出生地、备注</span></summary>' +
            '<div class="form-more-body">' +
              '<div class="field"><label for="qa-rank">子女排行</label><select id="qa-rank">' + (BR ? BR.optionsHtml('', true) : '') + '</select></div>' +
              '<div class="field"><label>出生地 / 籍贯 <span class="label-opt">可按省市区选择，也可手动输入</span></label>' +
                placeFieldHtml('qa-bplace', '', '出生地或祖籍地；可只选到省 / 市，其余手填') + '</div>' +
              '<div class="field"><label for="qa-note">备注</label><input type="text" id="qa-note" placeholder="资料出处、考据说明等" autocomplete="off"></div>' +
            '</div>' +
          '</details>' +
        '</div>' +
        '<div class="form-section">' +
          '<div class="form-section-title"><span>关系设置</span></div>' +
          '<div class="field"><label for="qa-sub">关系类型</label><select id="qa-sub">' + subOptions.map((o) => '<option value="' + o[0] + '">' + o[1] + '</option>').join('') + '</select></div>' +
          '<div class="rel-extra">' + extraHtml + '</div>' +
        '</div>' +
        '<div class="plan-preview"><div class="plan-preview-title"><span class="plan-preview-dot"></span>保存后将同步到族谱</div><div id="qa-preview" class="plan-preview-body"></div></div>' +
      '</div>' +
      '<div class="modal-foot"><button type="button" class="btn btn-ghost" data-eact="close">取消</button>' +
        '<button type="button" class="btn btn-primary" data-eact="commit-quick-add" data-rel="' + esc(rel) + '" data-id="' + esc(anchorId) + '">保存并关联</button></div>'
    , 'modal-member');
    paintQuickAdd(rel, anchorId);
  }

  function readQuickAdd(rel) {
    const val = (sel) => { const el = $(sel); return el ? el.value : ''; };
    const chk = (sel) => { const el = $(sel); return !!(el && el.checked); };
    return {
      name: val('#qa-name'),
      gender: val('#qa-gender') || 'U',
      rank: val('#qa-rank'),
      birthDateMode: val('#qa-bmode'),
      birthDate: val('#qa-bdate'),
      subtype: val('#qa-sub'),
      birthPlace: val('#qa-bplace').trim(),
      note: val('#qa-note').trim(),
      joint: chk('#qa-joint'),
      coSpouse: val('#qa-cospouse'),
      parentBind: $('#qa-parentbind') ? val('#qa-parentbind') : undefined,
      linkKids: chk('#qa-link-kids'),
      newParent: chk('#qa-new-parent'),
      parentGender: val('#qa-pgender') || 'M'
    };
  }

  function paintQuickAdd(rel, anchorId) {
    const box = $('#qa-preview');
    if (!box) return;
    birthHint('qa-bmode', 'qa-bdate', 'qa-bhint');
    const input = readQuickAdd(rel);
    if (!String(input.name || '').trim()) {
      box.innerHTML = '<div class="plan-hint">填写姓名后，将在此预览新增的成员与关系。</div>';
      return;
    }
    const plan = TE.planAdd(rel, anchorId, input);
    if (plan.error) {
      box.innerHTML = '<div class="plan-error">' + esc(plan.error) + '</div>';
      return;
    }
    box.innerHTML = plan.lines.map((l) =>
      '<div class="plan-line"><span class="plan-check">✓</span><span>' + esc(l) + '</span></div>'
    ).join('') + (plan.relationsToPut.length ? '' : '<div class="plan-error">未产生新关系，请检查关系类型或现有记录。</div>');
  }

  function commitQuickAdd(rel, anchorId) {
    const input = readQuickAdd(rel);
    const plan = TE.planAdd(rel, anchorId, input);
    if (plan.error) {
      ctx.toast(plan.error);
      if (!String(input.name || '').trim()) { const el = $('#qa-name'); if (el) el.focus(); }
      else if (String(plan.error).indexOf('父母关系') >= 0) { const el = $('#qa-parentbind'); if (el) el.focus(); }
      else if (String(plan.error).indexOf('日期') >= 0 || String(plan.error).indexOf('月') >= 0) { const el = $('#qa-bdate'); if (el) el.focus(); }
      return;
    }
    if (!plan.relationsToPut.length) { ctx.toast('未产生新关系，请检查关系设置'); return; }
    const btn = $('[data-eact="commit-quick-add"]');
    if (btn) btn.disabled = true;
    const cfg = REL_CFG[rel] || { title: '亲属' };
    const anchorName = nameOf(anchorId);
    DB.commitBatch({
      personsToPut: plan.personsToPut,
      relationsToPut: plan.relationsToPut,
      revision: '围绕「' + anchorName + '」新增' + cfg.title + '：' + plan.person.name,
      revisionAction: '世系图快捷新增'
    })
      .then(() => {
        const nid = plan.person.id;
        closeModal();
        return ctx.refresh({ selectId: nid, revealId: nid, flashId: nid })
          .then(() => ctx.toast('已添加「' + plan.person.name + '」并同步 ' + plan.relationsToPut.length + ' 条关系'));
      })
      .catch((err) => {
        if (btn) btn.disabled = false;
        ctx.toast('保存失败：' + (err && err.message ? err.message : '未知错误'));
      });
  }

  function openRelChooser(anchorId) {
    const p = stateNow().persons.find((x) => x.id === anchorId);
    if (!p) return;
    const items = [
      ['parent', '父母', '追溯上一代，添加父亲或母亲', 'up'],
      ['spouse', '配偶', '建立婚姻关系，可与子女组成家庭组', 'heart'],
      ['child', '子女', '延续下一代，自动关联夫妻双方', 'down'],
      ['sibling', '兄弟姐妹', '共享父母，自动维护家庭组一致', 'users']
    ];
    openModal(
      modalHead('添加亲属 · 围绕「' + (p.name || '未命名') + '」', '为 TA 添加亲属', '所有关系写入后自动同步世系图与家庭组') +
      '<div class="modal-body"><div class="rel-choice-grid">' +
        items.map((it) => '<button type="button" class="rel-choice" data-eact="choose-rel" data-rel="' + it[0] + '" data-id="' + esc(anchorId) + '">' +
          '<span class="rel-choice-icon">＋</span><span class="rel-choice-title">' + it[1] + '</span><span class="rel-choice-desc">' + it[2] + '</span></button>').join('') +
      '</div></div>'
    , 'modal-sm');
  }

  // ============================================================
  // 补充资料（增量追加，不覆盖原文）
  // ============================================================
  function openSupplement(personId) {
    const st = stateNow();
    const p = st.persons.find((x) => x.id === personId);
    if (!p) return;
    const mode = BD ? BD.modeOf(p) : '';
    const val = BD ? BD.isoOf(p) : (p.birthYear == null ? '' : p.birthYear);
    openModal(
      modalHead('补充资料 · ' + (p.name || '未命名'), '补充资料', '留空即保留原值；生平与备注为追加写入，不覆盖原文') +
      '<div class="modal-body">' +
        '<div class="current-snippet">' +
          '<div class="current-snippet-title">现有资料</div>' +
          '<div class="current-snippet-body">' + esc(genderText(p.gender)) + ' · 出生：' + esc(lifeText(p)) + (BR && BR.of(p) ? ' · ' + esc(BR.of(p)) : '') + '</div>' +
          (p.bio ? '<div class="current-snippet-text"><b>生平</b>' + esc(p.bio) + '</div>' : '') +
          (p.note ? '<div class="current-snippet-text"><b>备注</b>' + esc(p.note) + '</div>' : '') +
        '</div>' +
        '<div class="form-section">' +
          '<div class="form-section-title"><span>补充生卒与籍贯</span></div>' +
          '<div class="field-row-2">' +
            '<div class="field"><label for="ts-bdate">出生日期</label>' +
              '<div class="date-control">' +
                '<select id="ts-bmode" class="date-mode-select" aria-label="出生日期形式">' + (BD ? BD.optionsHtml(mode, true) : '') + '</select>' +
                '<input type="text" id="ts-bdate" class="date-input" value="' + esc(val) + '" inputmode="numeric" autocomplete="off">' +
              '</div>' +
              '<div id="ts-bhint" class="field-hint"></div>' +
            '</div>' +
            '<div class="field"><label for="ts-death">逝世年份</label><input type="number" id="ts-death" value="' + esc(p.deathYear == null ? '' : p.deathYear) + '" inputmode="numeric"></div>' +
          '</div>' +
          '<div class="field"><label>出生地 <span class="label-opt">可按省市区选择，也可切换为手动输入</span></label>' +
            placeFieldHtml('ts-bplace', p.birthPlace, '出生地或祖籍地；可只选到省 / 市，其余手填') + '</div>' +
          '<div class="field"><label>逝世地 <span class="label-opt">可选</span></label>' +
            placeFieldHtml('ts-dplace', p.deathPlace, '可只选到省 / 市，其余手填') + '</div>' +
          '<div class="field-row-2">' +
            '<div class="field"><label for="ts-occ">职业 / 身份</label><input type="text" id="ts-occ" value="' + esc(p.occupation || '') + '"></div>' +
            '<div class="field"><label for="ts-conf">资料可信度</label><select id="ts-conf">' +
              [['certain', '确定'], ['probable', '较可能'], ['uncertain', '待考']].map((o) => '<option value="' + o[0] + '"' + (p.confidence === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') +
            '</select></div>' +
          '</div>' +
        '</div>' +
        '<div class="form-section">' +
          '<div class="form-section-title"><span>追加内容</span></div>' +
          '<div class="field"><label for="ts-bio">追加生平</label><textarea id="ts-bio" rows="3" placeholder="填写后将带日期标记追加到现有生平之后"></textarea></div>' +
          '<div class="field"><label for="ts-note">追加资料出处 / 考据备注</label><textarea id="ts-note" rows="2" placeholder="如：族谱卷三、口述记录、考证依据"></textarea></div>' +
        '</div>' +
      '</div>' +
      '<div class="modal-foot"><button type="button" class="btn btn-ghost" data-eact="close">取消</button>' +
        '<button type="button" class="btn btn-primary" data-eact="save-supplement" data-id="' + esc(personId) + '">保存补充</button></div>'
    , 'modal-member');
    birthHint('ts-bmode', 'ts-bdate', 'ts-bhint');
  }

  function commitSupplement(personId) {
    const p = stateNow().persons.find((x) => x.id === personId);
    if (!p) return;
    const input = {
      birthDateMode: $('#ts-bmode').value,
      birthDate: $('#ts-bdate').value.trim(),
      deathYear: $('#ts-death').value.trim(),
      birthPlace: $('#ts-bplace').value.trim(),
      deathPlace: $('#ts-dplace').value.trim(),
      occupation: $('#ts-occ').value.trim(),
      confidence: $('#ts-conf').value,
      bio: $('#ts-bio').value.trim(),
      note: $('#ts-note').value.trim()
    };
    const res = TE.planSupplement(personId, input);
    if (res.error) {
      ctx.toast(res.error);
      if (String(res.error).indexOf('日期') >= 0 || String(res.error).indexOf('月') >= 0) {
        const h = $('#ts-bhint'); if (h) { h.textContent = res.error; h.classList.add('is-error'); }
        const b = $('#ts-bdate'); if (b) { b.classList.add('is-error'); b.focus(); }
      }
      return;
    }
    DB.commitBatch({ personsToPut: [res.person], revision: '补充「' + (p.name || '未命名') + '」资料', revisionAction: '资料补充' })
      .then(() => {
        closeModal();
        return ctx.refresh({ selectId: personId, flashId: personId }).then(() => ctx.toast('已补充「' + (p.name || '未命名') + '」的资料'));
      })
      .catch((err) => ctx.toast('保存失败：' + (err && err.message ? err.message : '未知错误')));
  }

  // ============================================================
  // 关系管理
  // ============================================================
  const SUB_CHOICES = {
    PARENT_CHILD: [['biological', '亲生'], ['adoptive', '收养'], ['step', '继亲'], ['unknown', '未详']],
    UNION: [['married', '婚姻'], ['partner', '伴侣'], ['divorced', '离异']]
  };
  const SUB_TEXT = {
    biological: '亲生', adoptive: '收养', step: '继亲', unknown: '未详',
    married: '婚姻', partner: '伴侣', divorced: '离异'
  };

  function makeRel(from, to, type, subtype) {
    return {
      id: DB.uid(), type, from, to, subtype: subtype || (type === 'UNION' ? 'married' : 'biological'),
      startDate: '', endDate: '', place: '', note: '', confidence: 'certain',
      createdAt: DB.now(), updatedAt: DB.now()
    };
  }
  function relKey(r) {
    return r.type === 'UNION' ? 'U:' + [r.from, r.to].sort().join('|') : 'P:' + r.from + '|' + r.to;
  }

  function openRelations(personId) {
    const st = stateNow();
    const p = st.persons.find((x) => x.id === personId);
    if (!p) return;
    const idx = K.buildIndex(st);
    const groups = [
      { title: '父母', ids: K.parents(idx, personId), dir: 'parent', type: 'PARENT_CHILD' },
      { title: '配偶', ids: K.spouses(idx, personId), dir: 'spouse', type: 'UNION' },
      { title: '子女', ids: K.children(idx, personId), dir: 'child', type: 'PARENT_CHILD' }
    ];
    const findRel = (otherId, type, dir) => (st.relations || []).find((r) => {
      if (r.type !== type) return false;
      if (type === 'UNION') return (r.from === personId && r.to === otherId) || (r.from === otherId && r.to === personId);
      return dir === 'parent' ? (r.from === otherId && r.to === personId) : (r.from === personId && r.to === otherId);
    });
    const blocks = groups.map((g) => {
      const rows = g.ids.map((otherId) => {
        const other = st.persons.find((x) => x.id === otherId);
        if (!other) return '';
        const rel = findRel(otherId, g.type, g.dir);
        if (!rel) return '';
        const arrow = g.dir === 'spouse' ? '↔' : g.dir === 'parent' ? '←' : '→';
        return '<div class="rel-row">' +
          '<span class="rel-row-who">' + avatar(other, 'mini-avatar-sm') + '<span class="rel-row-arrow">' + arrow + '</span><button type="button" class="rel-name-btn" data-eact="open-person" data-id="' + esc(otherId) + '">' + esc(other.name || '未命名') + '</button></span>' +
          '<div class="rel-row-ops">' +
            '<select data-rel-sub="' + esc(rel.id) + '" data-person="' + esc(personId) + '" aria-label="关系类型">' + SUB_CHOICES[g.type].map((s) =>
              '<option value="' + s[0] + '"' + (rel.subtype === s[0] ? ' selected' : '') + '>' + s[1] + '</option>').join('') + '</select>' +
            '<button type="button" class="icon-action icon-action-danger" data-eact="ask-remove-rel" data-rel-id="' + esc(rel.id) + '" data-id="' + esc(personId) + '" title="移除关系" aria-label="移除关系">×</button>' +
          '</div>' +
        '</div>';
      }).join('');
      return '<div class="rel-group"><div class="rel-group-title"><span>' + g.title + '</span><em>' + g.ids.length + '</em></div>' + (rows || '<div class="rel-empty">暂无记录</div>') + '</div>';
    }).join('');

    const others = st.persons.filter((x) => x.id !== personId)
      .slice().sort((a, b) => (a.birthYear || 9999) - (b.birthYear || 9999))
      .map((x) => '<option value="' + esc(x.id) + '">' + esc(x.name || '未命名') + '（' + esc(lifeText(x)) + '）</option>').join('');

    openModal(
      modalHead('关系管理 · ' + (p.name || '未命名'), '管理亲属关系', '可调整关系类型、移除单条连线，或连接已有成员') +
      '<div class="modal-body">' +
        '<div class="rel-groups">' + blocks + '</div>' +
        '<div class="form-section rel-link-section">' +
          '<div class="form-section-title"><span>连接已有成员</span><span class="form-section-note">不新增人员</span></div>' +
          '<div class="field-row-2">' +
            '<div class="field"><label for="tl-dir">对方是当前成员的</label><select id="tl-dir"><option value="child">子女</option><option value="parent">父母</option><option value="spouse">配偶</option></select></div>' +
            '<div class="field"><label for="tl-target">选择成员</label><select id="tl-target">' + (others || '<option value="">暂无其他成员</option>') + '</select></div>' +
          '</div>' +
          '<div class="field-row-2">' +
            '<div class="field"><label for="tl-sub">关系类型</label><select id="tl-sub"><option value="biological">亲生</option><option value="adoptive">收养</option><option value="step">继亲</option><option value="unknown">未详</option></select></div>' +
            '<div class="field field-end"><label class="check-row"><input type="checkbox" id="tl-joint" checked><span>新增子女时同时关联配偶为共同父母</span></label></div>' +
          '</div>' +
          '<div class="modal-inline-actions"><button type="button" class="btn btn-primary" data-eact="link-existing" data-id="' + esc(personId) + '">添加关系</button></div>' +
        '</div>' +
      '</div>' +
      '<div class="modal-foot"><button type="button" class="btn btn-ghost" data-eact="close">完成</button></div>'
    , 'modal-member modal-relations');
    updateTlSub();
  }

  function updateTlSub() {
    const dir = $('#tl-dir'), sub = $('#tl-sub');
    if (!dir || !sub) return;
    const opts = SUB_CHOICES[dir.value === 'spouse' ? 'UNION' : 'PARENT_CHILD'];
    sub.innerHTML = opts.map((o) => '<option value="' + o[0] + '">' + o[1] + '</option>').join('');
  }

  function commitLinkExisting(personId) {
    const st = stateNow();
    const target = $('#tl-target') ? $('#tl-target').value : '';
    if (!target) { ctx.toast('请选择要连接的成员'); return; }
    if (target === personId) { ctx.toast('不能与自身建立关系'); return; }
    const dir = $('#tl-dir').value;
    const sub = $('#tl-sub').value;
    const existing = new Set((st.relations || []).map(relKey));
    const relationsToPut = [];
    const add = (from, to, type, s) => {
      const r = makeRel(from, to, type, s);
      const k = relKey(r);
      if (existing.has(k)) return false;
      existing.add(k);
      relationsToPut.push(r);
      return true;
    };
    let ok = false;
    const idx = K.buildIndex(st);
    if (dir === 'parent') ok = add(target, personId, 'PARENT_CHILD', sub);
    else if (dir === 'spouse') ok = add(personId, target, 'UNION', sub);
    else {
      ok = add(personId, target, 'PARENT_CHILD', sub);
      if ($('#tl-joint') && $('#tl-joint').checked) {
        K.spouses(idx, personId).forEach((sp) => add(sp, target, 'PARENT_CHILD', sub));
      }
    }
    if (!ok) { ctx.toast('该关系已存在，无需重复添加'); return; }
    DB.commitBatch({
      relationsToPut,
      revision: '关系管理：连接「' + nameOf(personId) + '」与「' + nameOf(target) + '」',
      revisionAction: '关系维护'
    })
      .then(() => { closeModal(); return ctx.refresh({ selectId: personId, flashId: personId }); })
      .then(() => ctx.toast('已添加关系并同步 ' + relationsToPut.length + ' 条连线'))
      .catch((err) => ctx.toast('保存失败：' + (err && err.message ? err.message : '未知错误')));
  }

  function changeRelSubtype(relId, sel) {
    const st = stateNow();
    const old = (st.relations || []).find((r) => r.id === relId);
    if (!old || old.subtype === sel.value) return;
    const q = Object.assign({}, old, { subtype: sel.value, updatedAt: DB.now() });
    const personId = sel.dataset.person || null;
    DB.saveRelation(q)
      .then(() => DB.appendRevision('修改关系类型为「' + (SUB_TEXT[sel.value] || sel.value) + '」', nameOf(old.from) + ' → ' + nameOf(old.to)))
      .then(() => ctx.refresh({ selectId: personId }))
      .then(() => ctx.toast('关系类型已更新'))
      .catch((err) => ctx.toast('修改失败：' + (err && err.message ? err.message : '未知错误')));
  }

  function askRemoveRelation(relId, personId) {
    const st = stateNow();
    const rel = (st.relations || []).find((r) => r.id === relId);
    if (!rel) return;
    const title = rel.type === 'UNION'
      ? nameOf(rel.from) + ' 与 ' + nameOf(rel.to) + ' 的配偶关系'
      : nameOf(rel.from) + ' → ' + nameOf(rel.to) + ' 的亲子关系';
    confirmDialog({
      eyebrow: '移除关系',
      title: '移除这条关系记录？',
      message: '成员资料不会被删除，仅解除双方之间的这条连线。',
      bodyHtml: '<div class="confirm-route"><span class="chip chip-warn">' + esc(title) + ' · ' + esc(SUB_TEXT[rel.subtype] || rel.subtype) + '</span></div>',
      confirmLabel: '确认移除',
      onConfirm: () => {
        DB.deleteRelation(relId)
          .then(() => DB.appendRevision('移除关系记录', title))
          .then(() => ctx.refresh({ selectId: personId }))
          .then(() => { ctx.toast('关系已移除'); if (personId) openRelations(personId); })
          .catch((err) => ctx.toast('移除失败：' + (err && err.message ? err.message : '未知错误')));
      }
    });
  }

  // ============================================================
  // 添加亲属关系（通用）
  // ============================================================
  function personOptions(selected, includeEmpty) {
    const st = stateNow();
    const list = st.persons.slice().sort((a, b) => (a.birthYear || 9999) - (b.birthYear || 9999) || String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN'));
    return (includeEmpty ? '<option value="">请选择成员</option>' : '') + list.map((p) =>
      '<option value="' + esc(p.id) + '"' + (p.id === selected ? ' selected' : '') + '>' + esc(p.name || '未命名') + '（' + esc(lifeText(p)) + '）</option>').join('');
  }

  function updateRfSub() {
    const type = $('#rf-type'), sub = $('#rf-sub');
    if (!type || !sub) return;
    const opts = SUB_CHOICES[type.value === 'UNION' ? 'UNION' : 'PARENT_CHILD'];
    sub.innerHTML = opts.map((o) => '<option value="' + o[0] + '">' + o[1] + '</option>').join('');
  }

  function openAddRelation(fromDefault) {
    const st = stateNow();
    if (st.persons.length < 2) { ctx.toast('至少需要两位成员才能建立关系'); return; }
    const from = fromDefault || (st.persons[0] && st.persons[0].id);
    const to = (st.persons.find((p) => p.id !== from) || {}).id || '';
    openModal(
      modalHead('添加关系', '添加亲属关系', '建立父母子女或配偶连线，保存前自动校验重复与辈分循环') +
      '<div class="modal-body">' +
        '<div class="form-section">' +
          '<div class="form-section-title"><span>关系双方</span></div>' +
          '<div class="field"><label for="rf-type">关系类型</label><select id="rf-type"><option value="PARENT_CHILD">亲子关系（父母 → 子女）</option><option value="UNION">配偶关系（双方 ↔）</option></select></div>' +
          '<div class="field-row-2">' +
            '<div class="field"><label for="rf-from">成员 A（父母 / 配偶一方）</label><select id="rf-from">' + personOptions(from, false) + '</select></div>' +
            '<div class="field"><label for="rf-to">成员 B（子女 / 配偶另一方）</label><select id="rf-to">' + personOptions(to, false) + '</select></div>' +
          '</div>' +
          '<div class="field"><label for="rf-sub">关系类型细分</label><select id="rf-sub"></select></div>' +
        '</div>' +
        '<div class="form-section">' +
          '<div class="form-section-title"><span>补充信息 <span class="label-opt">可选</span></span></div>' +
          '<div class="field-row-2">' +
            '<div class="field"><label for="rf-start">起始日期</label><input type="text" id="rf-start" placeholder="如 1975 或 1975-06"></div>' +
            '<div class="field"><label for="rf-end">结束日期</label><input type="text" id="rf-end" placeholder="如离异日期"></div>' +
          '</div>' +
          '<div class="field"><label for="rf-place">地点</label><input type="text" id="rf-place" placeholder="如：登记地、居住地"></div>' +
          '<div class="field"><label for="rf-note">备注</label><textarea id="rf-note" rows="2"></textarea></div>' +
        '</div>' +
      '</div>' +
      '<div class="modal-foot"><button type="button" class="btn btn-ghost" data-eact="close">取消</button>' +
        '<button type="button" class="btn btn-primary" data-eact="save-relation">保存关系</button></div>'
    , 'modal-member');
    updateRfSub();
  }

  function saveRelationForm() {
    const st = stateNow();
    const rel = {
      type: $('#rf-type').value,
      from: $('#rf-from').value,
      to: $('#rf-to').value,
      subtype: $('#rf-sub').value,
      startDate: $('#rf-start').value.trim(),
      endDate: $('#rf-end').value.trim(),
      place: $('#rf-place').value.trim(),
      note: $('#rf-note').value.trim(),
      confidence: 'certain'
    };
    const check = K.validateRelation(rel, st);
    if (!check.ok) { ctx.toast(check.reason); return; }
    DB.saveRelation(rel)
      .then(() => DB.appendRevision('新增关系', nameOf(rel.from) + ' → ' + nameOf(rel.to)))
      .then(() => { closeModal(); return ctx.refresh({}); })
      .then(() => ctx.toast(check.warning ? '关系已保存；' + check.warning : '关系已保存到本机'))
      .catch((err) => ctx.toast('保存失败：' + (err && err.message ? err.message : '未知错误')));
  }

  // ============================================================
  // 事件绑定
  // ============================================================
  document.addEventListener('click', (ev) => {
    const seg = ev.target.closest('[data-eact="seg"]');
    if (seg) {
      ev.preventDefault();
      const target = document.getElementById(seg.dataset.target);
      if (target) {
        target.value = seg.dataset.val;
        seg.parentElement.querySelectorAll('.seg-btn').forEach((b) => {
          const on = b === seg;
          b.classList.toggle('is-active', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        target.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return;
    }
    const t = ev.target.closest('[data-eact]');
    if (!t) return;
    ev.preventDefault();
    const act = t.dataset.eact;
    switch (act) {
      case 'close': closeModal(); break;
      case 'pick-photo': {
        const inp = $('#pf-photo-file');
        if (inp) inp.click();
        break;
      }
      case 'remove-photo':
        photoState.pending = '';
        paintPhoto();
        break;
      case 'apply-rank-suggestion': {
        const sel = $('#pf-rank');
        if (sel && t.dataset.code) { sel.value = t.dataset.code; paintRankHint(); ctx.toast('已采用建议排行：' + BR.label(t.dataset.code)); }
        break;
      }
      case 'save-person': savePersonForm(); break;
      case 'confirm-delete-person': commitDeletePerson(t.dataset.id); break;
      case 'confirm-ok': {
        const fn = pendingConfirm;
        pendingConfirm = null;
        closeModal();
        if (typeof fn === 'function') fn();
        break;
      }
      case 'pass-ok': submitPassphrase(); break;
      case 'choose-rel':
        if (t.dataset.id && t.dataset.rel) openQuickAdd(t.dataset.rel, t.dataset.id);
        break;
      case 'commit-quick-add': commitQuickAdd(t.dataset.rel, t.dataset.id); break;
      case 'open-person':
        if (t.dataset.id) { closeModal(); openPersonForm(t.dataset.id); }
        break;
      case 'save-supplement': commitSupplement(t.dataset.id); break;
      case 'link-existing': commitLinkExisting(t.dataset.id); break;
      case 'ask-remove-rel': askRemoveRelation(t.dataset.relId, t.dataset.id); break;
      case 'save-relation': saveRelationForm(); break;
      default: break;
    }
  });

  document.addEventListener('input', (ev) => {
    const el = ev.target;
    const id = el.id || '';
    if (id === 'pf-birth') birthHint('pf-bdate-mode', 'pf-birth', 'pf-bdate-hint');
    else if (id === 'ts-bdate') birthHint('ts-bmode', 'ts-bdate', 'ts-bhint');
    else if (id && id.indexOf('qa-') === 0) { const btn = $('[data-eact="commit-quick-add"]'); paintQuickAdd(btn ? btn.dataset.rel : 'child', btn ? btn.dataset.id : ''); }
    if (id === 'pf-name' || id === 'pf-death' || id === 'pf-birth') el.classList.remove('is-error');
  });

  document.addEventListener('change', (ev) => {
    const el = ev.target;
    const id = el.id || '';
    if (id === 'pf-bdate-mode') birthHint('pf-bdate-mode', 'pf-birth', 'pf-bdate-hint');
    else if (id === 'ts-bmode') birthHint('ts-bmode', 'ts-bdate', 'ts-bhint');
    else if (id === 'pf-gender') {
      const rank = $('#pf-rank');
      if (rank && BR) {
        const prev = el.dataset.prev || 'U';
        if (prev !== el.value && (el.value === 'M' || el.value === 'F')) {
          const hit = BR.parse(rank.value);
          if (hit && hit.gender === prev) rank.value = BR.switchGender(rank.value, el.value);
        }
        el.dataset.prev = el.value;
      }
      paintRankHint();
    } else if (id === 'pf-rank') paintRankHint();
    else if (id === 'pf-rel' || id === 'pf-anchor') paintPersonBind();
    else if (id === 'pf-parentbind') paintPersonBindLines();
    else if (id === 'pf-photo-file') {
      const f = el.files && el.files[0];
      if (f) handlePhotoFile(f);
      el.value = '';
    } else if (id === 'tl-dir') updateTlSub();
    else if (id === 'rf-type') updateRfSub();
    else if (id && id.indexOf('qa-') === 0) {
      const btn = $('[data-eact="commit-quick-add"]');
      if (btn) paintQuickAdd(btn.dataset.rel, btn.dataset.id);
    }
    if (el.dataset && el.dataset.relSub) changeRelSubtype(el.dataset.relSub, el);
  });

  // 照片：拖拽与粘贴
  document.addEventListener('dragover', (ev) => {
    const box = ev.target.closest && ev.target.closest('#pf-photo-box');
    if (!box) return;
    ev.preventDefault();
    box.classList.add('is-dragover');
  });
  document.addEventListener('dragleave', (ev) => {
    const box = ev.target.closest && ev.target.closest('#pf-photo-box');
    if (box && !box.contains(ev.relatedTarget)) box.classList.remove('is-dragover');
  });
  document.addEventListener('drop', (ev) => {
    const box = ev.target.closest && ev.target.closest('#pf-photo-box');
    if (!box) return;
    ev.preventDefault();
    box.classList.remove('is-dragover');
    const f = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
    if (f) handlePhotoFile(f);
  });
  document.addEventListener('paste', (ev) => {
    if (!$('#pf-photo-box')) return;
    const items = (ev.clipboardData && ev.clipboardData.items) || [];
    for (let i = 0; i < items.length; i++) {
      if (items[i].type && items[i].type.indexOf('image') === 0) {
        const f = items[i].getAsFile();
        if (f) { ev.preventDefault(); handlePhotoFile(f); }
        break;
      }
    }
  });

  document.addEventListener('keydown', (ev) => {
    if (!$('#pf-photo-box')) return;
    if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); savePersonForm(); }
    else if (ev.key === 'Enter' && ev.target && ev.target.tagName === 'INPUT' && ev.target.type !== 'file' && !ev.isComposing) {
      ev.preventDefault();
      savePersonForm();
    } else if ((ev.key === ' ' || ev.key === 'Enter') && ev.target && ev.target.id === 'pf-photo-box') {
      ev.preventDefault();
      const inp = $('#pf-photo-file');
      if (inp) inp.click();
    }
  });

  global.FamilyEditors = {
    init(c) {
      ctx = Object.assign(ctx, c || {});
      modalRoot = document.getElementById('modal-root');
    },
    openPersonForm, openDeletePerson, openQuickAdd, openRelChooser, openSupplement,
    openRelations, openAddRelation, openConfirm: confirmDialog, openPassphrase, closeModal,
    compressPhoto
  };
})(window);
