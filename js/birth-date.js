(function (global) {
  'use strict';

  // 出生日期统一模型：
  // - year_month     : 出生年月（YYYY-MM），仅要求填写到月份
  // - year_month_day : 出生年月日（YYYY-MM-DD），要求填写完整日期
  // - ''             : 仅年份（旧数据兼容，YYYY）
  // 同时保留既有 birthYear 数字字段，确保排序、世代、排行、关系核查等既有逻辑零迁移可用。
  const MODES = [
    {
      value: 'year_month', label: '出生年月',
      placeholder: '如 1975-06', hint: '仅填写到月份，格式 YYYY-MM（例如 1975-06）'
    },
    {
      value: 'year_month_day', label: '出生年月日',
      placeholder: '如 1975-06-15', hint: '填写完整日期，格式 YYYY-MM-DD（例如 1975-06-15）'
    },
    {
      value: '', label: '仅年份（兼容旧数据）',
      placeholder: '如 1975', hint: '旧数据仅记录年份，格式 YYYY；如需精确到月或日请切换日期形式'
    }
  ];
  const MODE_MAP = new Map(MODES.map((m) => [m.value, m]));
  const GEDCOM_MONTHS = {
    JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6,
    JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12
  };
  const MIN_YEAR = 1000;
  const MAX_YEAR = 2100;
  const pad = (n) => String(n).padStart(2, '0');
  const pad4 = (n) => String(n).padStart(4, '0');

  function leapYear(y) {
    return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  }

  function daysInMonth(y, m) {
    if (m === 2) return leapYear(y) ? 29 : 28;
    return [4, 6, 9, 11].indexOf(m) >= 0 ? 30 : 31;
  }

  function modeOf(p) {
    if (!p) return '';
    if (MODE_MAP.has(p.birthDateMode)) return p.birthDateMode;
    if (p.birthYear != null && p.birthMonth != null && p.birthDay != null) return 'year_month_day';
    if (p.birthYear != null && p.birthMonth != null) return 'year_month';
    const s = String(p.birthDate || '').trim();
    if (/^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}$/.test(s)) return 'year_month_day';
    if (/^\d{4}[-/.]\d{1,2}$/.test(s)) return 'year_month';
    return '';
  }

  function modeLabel(mode) {
    return (MODE_MAP.get(mode || '') || MODE_MAP.get('')).label;
  }

  function placeholderOf(mode) {
    return (MODE_MAP.get(mode || '') || MODE_MAP.get('')).placeholder;
  }

  function hintOf(mode) {
    return (MODE_MAP.get(mode || '') || MODE_MAP.get('')).hint;
  }

  function optionsHtml(selected, includeLegacy) {
    return MODES.filter((m) => m.value || includeLegacy !== false).map((m) =>
      '<option value="' + m.value + '"' + (selected === m.value ? ' selected' : '') + '>' + m.label + '</option>'
    ).join('');
  }

  function yearError() {
    return { ok: false, error: '出生年份须为 ' + MIN_YEAR + '–' + MAX_YEAR + ' 之间的整数' };
  }

  function parse(value, mode) {
    const s = String(value == null ? '' : value).trim().replace(/\s+/g, '');
    const m = MODE_MAP.has(mode) ? mode : '';
    if (s === '') return { ok: true, mode: m, year: null, month: null, day: null, error: '' };

    if (m === 'year_month') {
      if (/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/.test(s)) {
        return { ok: false, error: '选择「出生年月」时仅需填写到月份，例如 1975-06；如需具体日期请切换为「出生年月日」' };
      }
      const hit = /^(\d{4})[-/.年](\d{1,2})月?$/.exec(s);
      if (!hit) {
        return {
          ok: false,
          error: /^\d{4}$/.test(s)
            ? '选择「出生年月」时请填写到月份，例如 1975-06'
            : '出生年月格式应为 YYYY-MM（例如 1975-06），月份为 1–12'
        };
      }
      const y = Number(hit[1]), mo = Number(hit[2]);
      if (y < MIN_YEAR || y > MAX_YEAR) return yearError();
      if (mo < 1 || mo > 12) return { ok: false, error: '出生年月的月份须为 1–12' };
      return { ok: true, mode: m, year: y, month: mo, day: null, error: '' };
    }

    if (m === 'year_month_day') {
      if (/^\d{4}$/.test(s) || /^(\d{4})[-/.年](\d{1,2})月?$/.test(s)) {
        return { ok: false, error: '选择「出生年月日」时请填写完整日期，例如 1975-06-15' };
      }
      const hit = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/.exec(s);
      if (!hit) return { ok: false, error: '出生年月日格式应为 YYYY-MM-DD（例如 1975-06-15）' };
      const y = Number(hit[1]), mo = Number(hit[2]), d = Number(hit[3]);
      if (y < MIN_YEAR || y > MAX_YEAR) return yearError();
      if (mo < 1 || mo > 12) return { ok: false, error: '出生年月日的月份须为 1–12' };
      const max = daysInMonth(y, mo);
      if (d < 1 || d > max) {
        return { ok: false, error: '出生日期无效：' + y + '年' + mo + '月只有 ' + max + ' 天' };
      }
      return { ok: true, mode: m, year: y, month: mo, day: d, error: '' };
    }

    // 仅年份（兼容旧数据）
    const hit = /^(\d{4})年?$/.exec(s);
    if (!hit) {
      return { ok: false, error: '仅年份形式请填写 4 位年份（例如 1975）；如需精确到月或日请先选择对应日期形式' };
    }
    const y = Number(hit[1]);
    if (y < MIN_YEAR || y > MAX_YEAR) return yearError();
    return { ok: true, mode: '', year: y, month: null, day: null, error: '' };
  }

  function isoOf(p) {
    if (!p || p.birthYear == null) return '';
    const m = modeOf(p);
    const y = pad4(p.birthYear);
    if (m === 'year_month' && p.birthMonth != null) return y + '-' + pad(p.birthMonth);
    if (m === 'year_month_day' && p.birthMonth != null && p.birthDay != null) {
      return y + '-' + pad(p.birthMonth) + '-' + pad(p.birthDay);
    }
    return y;
  }

  function format(p) {
    if (!p || p.birthYear == null) return '年份未详';
    const m = modeOf(p);
    const y = p.birthYear + '年';
    if (m === 'year_month' && p.birthMonth != null) return y + p.birthMonth + '月';
    if (m === 'year_month_day' && p.birthMonth != null && p.birthDay != null) {
      return y + p.birthMonth + '月' + p.birthDay + '日';
    }
    return y;
  }

  function formatLifespan(p) {
    const b = format(p);
    const d = p && p.deathYear != null ? p.deathYear + '年' : '';
    if (b === '年份未详') return d || '年份未详';
    return d ? b + '–' + d : b;
  }

  function sortKey(p) {
    if (!p || p.birthYear == null) return null;
    const mo = p.birthMonth == null ? 0 : p.birthMonth;
    const d = p.birthDay == null ? 0 : p.birthDay;
    return p.birthYear * 10000 + mo * 100 + d;
  }

  function apply(person, parsed) {
    const out = Object.assign({}, person);
    const m = parsed.mode || '';
    out.birthDateMode = m;
    out.birthYear = parsed.year == null ? null : parsed.year;
    out.birthMonth = (m === 'year_month' || m === 'year_month_day') ? parsed.month : null;
    out.birthDay = m === 'year_month_day' ? parsed.day : null;
    out.birthDate = isoOf(out);
    return out;
  }

  // 将 GEDCOM 日期（如 1975、1975 Jun、15 Jun 1975、1975-06-15、ABT 1975）解析为本应用日期结构
  function parseGedcomDate(value) {
    const cleaned = String(value || '').trim().replace(/^(ABT|EST|CAL|BEF|AFT|FROM|TO)\s+/i, '').trim();
    if (!cleaned) return null;
    const parts = cleaned.replace(/,/g, ' ').split(/\s+/);
    let y = null, mo = null, d = null;
    parts.forEach((t) => {
      const up = t.toUpperCase().replace(/\.$/, '');
      if (GEDCOM_MONTHS[up]) mo = GEDCOM_MONTHS[up];
      else if (/^\d{4}$/.test(up)) y = Number(up);
      else if (/^\d{1,2}$/.test(up)) {
        const n = Number(up);
        if (mo != null && d == null) d = n;
        else if (d == null && mo == null && y == null) d = n;
      }
      const ymd = /^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/.exec(t);
      if (ymd) { y = Number(ymd[1]); mo = Number(ymd[2]); d = ymd[3] ? Number(ymd[3]) : null; }
    });
    if (y == null || y < MIN_YEAR || y > MAX_YEAR) return null;
    if (mo != null && (mo < 1 || mo > 12)) mo = null;
    if (d != null && mo != null && d > daysInMonth(y, mo)) d = null;
    if (d != null && mo == null) d = null;
    const mode = d != null ? 'year_month_day' : mo != null ? 'year_month' : '';
    return { ok: true, mode, year: y, month: mo, day: d, error: '' };
  }

  global.BirthDate = {
    MODES, MIN_YEAR, MAX_YEAR,
    modeOf, modeLabel, placeholderOf, hintOf, optionsHtml,
    parse, apply, isoOf, format, formatLifespan, sortKey, parseGedcomDate, daysInMonth
  };
})(window);
