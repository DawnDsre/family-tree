(function (global) {
  'use strict';

  // ============================================================
  // 地点选择组件（出生地 / 籍贯 / 逝世地）
  // 两种输入方式：① 省 → 市 → 区县 三级下拉 + 可选详细地址；② 手动输入完整地点。
  // 对外仍以隐藏 input 的字符串值（如「浙江省 绍兴市 柯桥区」）作为唯一数据源，
  // 兼容既有 birthPlace / deathPlace 字段与所有旧数据。
  // ============================================================
  const RAW = global.FamilyPlaceData || [];
  const SKIP_CITY = { '市辖区': 1, '县': 1, '省直辖县级行政区划': 1, '自治区直辖县级行政区划': 1 };
  const ETHNIC = [
    '维吾尔', '柯尔克孜', '乌孜别克', '哈萨克', '塔吉克', '塔塔尔', '俄罗斯', '鄂温克', '鄂伦春', '达斡尔',
    '锡伯', '土家', '哈尼', '傈僳', '景颇', '拉祜', '纳西', '仡佬', '仫佬', '毛南', '普米', '独龙', '德昂',
    '阿昌', '基诺', '门巴', '珞巴', '赫哲', '撒拉', '东乡', '保安', '裕固', '布朗', '布依', '朝鲜', '高山',
    '蒙古', '京', '水', '羌', '彝', '藏', '回', '壮', '侗', '苗', '瑶', '畲', '黎', '白', '傣', '佤', '怒',
    '满', '土'
  ].sort((a, b) => b.length - a.length);

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function shortProvince(name) {
    return name.replace(/(特别行政区|维吾尔自治区|壮族自治区|回族自治区|自治区|省|市)$/g, '');
  }

  function districtAliases(name) {
    const set = new Set([name]);
    let s = name.replace(/(自治县|自治旗|区|县|市|旗)$/g, '');
    if (!s) s = name;
    if (/自治[县旗]$/.test(name)) {
      let changed = true;
      while (changed) {
        changed = false;
        for (let i = 0; i < ETHNIC.length; i++) {
          const e = ETHNIC[i];
          if (s.length > e.length + 1 && s.endsWith(e + '族')) { s = s.slice(0, -(e.length + 1)); changed = true; break; }
          if (s.length > e.length + 1 && s.endsWith(e)) { s = s.slice(0, -e.length); changed = true; break; }
        }
      }
    }
    if (s.length >= 2) set.add(s);
    return Array.from(set).filter(Boolean);
  }

  function cityAliases(name) {
    const set = new Set([name]);
    if (/市$/.test(name)) {
      const s = name.slice(0, -1);
      if (s.length >= 2) set.add(s);
      return Array.from(set);
    }
    let s = name.replace(/(自治州|地区|盟)$/g, '');
    if (s.length >= 2) set.add(s);
    if (/自治州$/.test(name)) {
      let changed = true;
      while (changed) {
        changed = false;
        for (let i = 0; i < ETHNIC.length; i++) {
          const e = ETHNIC[i];
          if (s.length > e.length + 1 && s.endsWith(e + '族')) { s = s.slice(0, -(e.length + 1)); changed = true; break; }
          if (s.length > e.length + 1 && s.endsWith(e)) { s = s.slice(0, -e.length); changed = true; break; }
        }
      }
      if (s.length >= 2) set.add(s);
    }
    return Array.from(set).filter(Boolean);
  }

  // 构建内存索引：只保留名称与别名，体积小、查询快
  const PROVINCES = RAW.map((row) => {
    const pname = row[0];
    const cities = (row[1] || []).map((crow) => ({
      name: crow[0],
      aliases: cityAliases(crow[0]),
      districts: (crow[1] || []).map((dname) => ({ name: dname, aliases: districtAliases(dname) }))
    }));
    const aliases = [pname];
    const sp = shortProvince(pname);
    if (sp && sp !== pname) aliases.push(sp);
    return { name: pname, aliases, cities };
  });
  const PROV_BY_NAME = new Map(PROVINCES.map((p) => [p.name, p]));

  function compactOf(value) {
    return String(value == null ? '' : value).replace(/[\s,，、\/·\-—_.]+/g, '');
  }

  // 解析既有地点字符串 → {province, city, district, detail}；无法识别省份时返回 null
  function parse(value) {
    const compact = compactOf(value);
    if (!compact) return null;
    let prov = null, plen = 0;
    PROVINCES.forEach((p) => {
      p.aliases.forEach((a) => {
        if (a && compact.indexOf(a) === 0 && a.length > plen) { prov = p; plen = a.length; }
      });
    });
    if (!prov) return null;
    const rest = compact.slice(plen);

    // ① 先匹配地级（市 / 州 / 盟 / 地区）
    let city = null, clen = 0;
    prov.cities.forEach((c) => {
      c.aliases.forEach((a) => {
        if (a && rest.indexOf(a) === 0 && a.length > clen) { city = c; clen = a.length; }
      });
    });
    if (city) {
      const afterCity = rest.slice(clen);
      let dist = null, dlen = 0;
      city.districts.forEach((d) => {
        d.aliases.forEach((a) => {
          if (a && afterCity.indexOf(a) === 0 && a.length > dlen) { dist = d; dlen = a.length; }
        });
      });
      if (dist) return { province: prov.name, city: city.name, district: dist.name, detail: afterCity.slice(dlen) };
    }
    // ② 再尝试直接匹配区县（直辖市、省直辖县级行政区划，或省略了地级市）
    let best = null, blen = 0;
    prov.cities.forEach((c) => {
      c.districts.forEach((d) => {
        d.aliases.forEach((a) => {
          if (a && rest.indexOf(a) === 0 && a.length > blen) { best = { city: c, dist: d }; blen = a.length; }
        });
      });
    });
    if (best) return { province: prov.name, city: best.city.name, district: best.dist.name, detail: rest.slice(blen) };
    if (city) return { province: prov.name, city: city.name, district: '', detail: rest.slice(clen) };
    return { province: prov.name, city: '', district: '', detail: rest };
  }

  function fieldHtml(id, value, opts) {
    const o = opts || {};
    const tip = o.tip || '可只选到省 / 市，其余可手填';
    return '<div class="place-field" data-place data-target="' + esc(id) + '" data-mode="pick">' +
      '<div class="place-head">' +
        '<div class="place-modes" role="group" aria-label="地点输入方式">' +
          '<button type="button" class="place-mode is-active" data-pmode="pick" aria-pressed="true">省市区选择</button>' +
          '<button type="button" class="place-mode" data-pmode="manual" aria-pressed="false">手动输入</button>' +
        '</div>' +
        '<span class="place-tip" data-ptip>' + esc(tip) + '</span>' +
      '</div>' +
      '<input type="hidden" id="' + esc(id) + '" value="' + esc(value || '') + '">' +
      '<div class="place-pick" data-ppick>' +
        '<div class="place-selects">' +
          '<select data-plevel="province" aria-label="省 / 直辖市"><option value="">省 / 直辖市</option>' +
            PROVINCES.map((p) => '<option value="' + esc(p.name) + '">' + esc(p.name) + '</option>').join('') +
          '</select>' +
          '<select data-plevel="city" aria-label="市 / 州 / 盟" disabled><option value="">市 / 州</option></select>' +
          '<select data-plevel="district" aria-label="区 / 县" disabled><option value="">区 / 县</option></select>' +
        '</div>' +
        '<input type="text" class="place-detail" data-pdetail placeholder="详细地址（可选）：街道、乡镇、村" autocomplete="off">' +
      '</div>' +
      '<input type="text" class="place-manual" data-pmanual placeholder="' + esc(o.placeholder || '如：浙江省 绍兴市 柯桥区') + '" autocomplete="off" hidden>' +
    '</div>';
  }

  function parts(field) {
    return {
      hidden: field.querySelector('input[type="hidden"]'),
      prov: field.querySelector('[data-plevel="province"]'),
      city: field.querySelector('[data-plevel="city"]'),
      dist: field.querySelector('[data-plevel="district"]'),
      detail: field.querySelector('[data-pdetail]'),
      manual: field.querySelector('[data-pmanual]'),
      pick: field.querySelector('[data-ppick]'),
      tip: field.querySelector('[data-ptip]')
    };
  }

  function fillSelect(sel, placeholder, items, selected) {
    sel.innerHTML = '';
    const first = document.createElement('option');
    first.value = '';
    first.textContent = placeholder;
    sel.appendChild(first);
    items.forEach((name) => {
      const opt = document.createElement('option');
      opt.value = name;
      opt.textContent = name;
      sel.appendChild(opt);
    });
    sel.value = items.indexOf(selected) >= 0 ? selected : '';
  }

  function populateCities(field, provName, selectedCity) {
    const p = parts(field);
    const prov = PROV_BY_NAME.get(provName);
    if (!prov) {
      fillSelect(p.city, '市 / 州', [], '');
      p.city.disabled = true;
      return;
    }
    if (!prov.cities.length) {
      fillSelect(p.city, '无需选择（直接填详细地址）', [], '');
      p.city.disabled = true;
      return;
    }
    fillSelect(p.city, '市 / 州', prov.cities.map((c) => c.name), selectedCity || '');
    p.city.disabled = false;
  }

  function populateDistricts(field, provName, cityName, selectedDistrict) {
    const p = parts(field);
    const prov = PROV_BY_NAME.get(provName);
    const city = prov && prov.cities.find((c) => c.name === cityName);
    if (!city || !city.districts.length) {
      const placeholder = city ? '暂无区县（直接填详细地址）' : '区 / 县';
      fillSelect(p.dist, placeholder, [], '');
      p.dist.disabled = true;
      return;
    }
    fillSelect(p.dist, '区 / 县', city.districts.map((d) => d.name), selectedDistrict || '');
    p.dist.disabled = false;
  }

  function applyParsed(field, p) {
    const el = parts(field);
    const province = p && p.province ? p.province : '';
    const city = p && p.city ? p.city : '';
    const district = p && p.district ? p.district : '';
    el.prov.value = province;
    populateCities(field, province, city);
    populateDistricts(field, province, el.city.value, district);
    if (el.detail) el.detail.value = (p && p.detail) || '';
  }

  function compose(field) {
    const p = parts(field);
    const out = [];
    const province = p.prov ? p.prov.value : '';
    const city = p.city ? p.city.value : '';
    const dist = p.dist ? p.dist.value : '';
    if (province) out.push(province);
    if (city && !SKIP_CITY[city]) out.push(city);
    if (dist) out.push(dist);
    const detail = p.detail ? p.detail.value.trim() : '';
    if (detail) out.push(detail);
    return out.join(' ');
  }

  function updateTip(field) {
    const p = parts(field);
    if (!p.tip) return;
    const mode = field.dataset.mode || 'pick';
    if (mode === 'manual') { p.tip.textContent = '直接输入完整地点，如：浙江省 绍兴市 柯桥区'; return; }
    if (!p.prov.value) { p.tip.textContent = '可只选到省 / 市，其余可手填'; return; }
    p.tip.textContent = p.dist.value ? '已选省 / 市 / 区县，可补充详细地址' : '可继续选择市、区县，或直接保存';
  }

  function setMode(field, mode, opts) {
    const o = opts || {};
    const p = parts(field);
    const next = mode === 'manual' ? 'manual' : 'pick';
    field.dataset.mode = next;
    field.querySelectorAll('[data-pmode]').forEach((b) => {
      const on = b.dataset.pmode === next;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    if (next === 'manual') {
      if (p.manual) {
        p.manual.hidden = false;
        if (!o.silent) p.manual.value = p.hidden ? p.hidden.value : '';
      }
      if (p.pick) p.pick.hidden = true;
      updateTip(field);
      return;
    }
    if (p.manual) p.manual.hidden = true;
    if (p.pick) p.pick.hidden = false;
    if (!o.silent) {
      const raw = p.hidden ? p.hidden.value.trim() : '';
      if (raw) {
        const parsed = parse(raw);
        if (parsed) applyParsed(field, parsed);
        else {
          applyParsed(field, { province: '', city: '', district: '', detail: '' });
          if (p.detail) p.detail.value = raw;
        }
      } else {
        applyParsed(field, { province: '', city: '', district: '', detail: '' });
      }
    }
    updateTip(field);
  }

  function sync(field) {
    const p = parts(field);
    if (!p.hidden) return;
    const mode = field.dataset.mode || 'pick';
    const val = mode === 'manual'
      ? (p.manual ? p.manual.value.trim() : '')
      : compose(field);
    if (p.hidden.value === val) { updateTip(field); return; }
    p.hidden.value = val;
    updateTip(field);
    try { p.hidden.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {}
    try { p.hidden.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) {}
  }

  function setup(field) {
    if (!field || field.dataset.ready === '1') return;
    field.dataset.ready = '1';
    const p = parts(field);
    const raw = p.hidden ? p.hidden.value.trim() : '';
    const parsed = raw ? parse(raw) : null;
    if (raw && !parsed) {
      setMode(field, 'manual', { silent: true });
      if (p.manual) p.manual.value = raw;
    } else {
      setMode(field, 'pick', { silent: true });
      applyParsed(field, parsed || { province: '', city: '', district: '', detail: '' });
    }
    updateTip(field);
  }

  function init(root) {
    const scope = root || document;
    if (!scope.querySelectorAll) return;
    scope.querySelectorAll('[data-place]').forEach(setup);
  }

  function read(id) {
    const el = document.getElementById(id);
    return el ? el.value.trim() : '';
  }

  // 事件委托：切换输入方式、省市区联动、同步隐藏值
  document.addEventListener('click', (ev) => {
    const btn = ev.target.closest && ev.target.closest('[data-pmode]');
    if (!btn) return;
    const field = btn.closest('[data-place]');
    if (!field) return;
    ev.preventDefault();
    setMode(field, btn.dataset.pmode);
    try {
      const p = parts(field);
      const target = field.dataset.mode === 'manual' ? p.manual : p.prov;
      if (target && !target.disabled) target.focus();
    } catch (e) {}
  });

  document.addEventListener('change', (ev) => {
    const el = ev.target;
    if (!el || !el.matches || !el.matches('[data-plevel]')) return;
    const field = el.closest('[data-place]');
    if (!field) return;
    const p = parts(field);
    const level = el.dataset.plevel;
    if (level === 'province') {
      // 直辖市等只有一个地级占位时自动选中，用户可直接选择区县
      const prov = PROV_BY_NAME.get(el.value);
      const autoCity = prov && prov.cities.length === 1 ? prov.cities[0].name : '';
      populateCities(field, el.value, autoCity);
      populateDistricts(field, el.value, p.city.value, '');
    } else if (level === 'city') {
      populateDistricts(field, p.prov.value, el.value, '');
    }
    sync(field);
  });

  document.addEventListener('input', (ev) => {
    const el = ev.target;
    if (!el || !el.matches) return;
    if (el.matches('[data-pdetail], [data-pmanual]')) {
      const field = el.closest('[data-place]');
      if (field) sync(field);
    }
  });

  global.FamilyPlace = {
    fieldHtml, init, parse, compose, read, PROVINCES,
    _setMode: setMode, _sync: sync
  };
})(window);
