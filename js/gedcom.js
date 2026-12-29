(function (global) {
  'use strict';

  function b64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
  }
  function unb64(str) {
    const s = atob(str);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }

  function toJsonBackup(state) {
    return JSON.stringify({
      format: 'family-tree-local',
      version: 1,
      exportedAt: new Date().toISOString(),
      persons: state.persons || [],
      relations: state.relations || [],
      sources: state.sources || []
    }, null, 2);
  }

  function fromJsonBackup(text) {
    const data = JSON.parse(text);
    if (!data || !Array.isArray(data.persons) || !Array.isArray(data.relations)) {
      throw new Error('不是有效的家谱 JSON 备份文件');
    }
    return { persons: data.persons, relations: data.relations, sources: data.sources || [] };
  }

  function esc(s) { return String(s == null ? '' : s).replace(/\r?\n/g, ' ').replace(/@/g, '@@'); }

  function toGedcom(state) {
    const persons = state.persons || [];
    const relations = state.relations || [];
    const lines = ['0 HEAD', '1 GEDC', '2 VERS 7.0', '1 CHAR UTF-8', '1 SOUR FAMILY-TREE-LOCAL', '1 NOTE 本地离线族谱导出'];
    const idMap = new Map();
    persons.forEach((p, i) => idMap.set(p.id, '@I' + (i + 1) + '@'));

    persons.forEach((p) => {
      const x = idMap.get(p.id);
      lines.push('0 ' + x + ' INDI');
      if (p.name) lines.push('1 NAME ' + esc(p.name));
      if (p.gender === 'M' || p.gender === 'F') lines.push('1 SEX ' + p.gender);
      const BD = global.BirthDate;
      const birthIso = BD ? BD.isoOf(p) : '';
      if (birthIso || p.birthYear) {
        lines.push('1 BIRT', '2 DATE ' + esc(birthIso || p.birthYear));
        if (p.birthPlace) lines.push('2 PLAC ' + esc(p.birthPlace));
      }
      if (p.deathYear) {
        lines.push('1 DEAT', '2 DATE ' + esc(p.deathYear));
        if (p.deathPlace) lines.push('2 PLAC ' + esc(p.deathPlace));
      }
      if (p.bio || p.note) lines.push('1 NOTE ' + esc([p.bio, p.note].filter(Boolean).join('；')));
    });

    // 以统一家庭组导出：夫妻共同子女仅列一次，单亲子女归入独立家庭记录，避免错误归属与重复支线
    const FU = global.FamilyUnits;
    const units = FU ? FU.buildUnits(state).units : [];
    units.forEach((u, i) => {
      lines.push('0 @F' + (i + 1) + '@ FAM');
      const ps = u.parents.map((id) => persons.find((p) => p.id === id)).filter(Boolean);
      const husband = ps.find((p) => p.gender === 'M');
      const wife = ps.find((p) => p.gender === 'F');
      if (husband) lines.push('1 HUSB ' + idMap.get(husband.id));
      else if (ps[0] && ps[0].gender !== 'F') lines.push('1 HUSB ' + idMap.get(ps[0].id));
      if (wife && wife.id !== (husband && husband.id)) lines.push('1 WIFE ' + idMap.get(wife.id));
      else if (!husband && ps[0] && ps[0].gender === 'F') lines.push('1 WIFE ' + idMap.get(ps[0].id));
      else if (ps.length > 1 && ps[1].id !== (husband && husband.id)) lines.push('1 WIFE ' + idMap.get(ps[1].id));
      u.children.forEach((kid) => { if (idMap.has(kid)) lines.push('1 CHIL ' + idMap.get(kid)); });
    });
    lines.push('0 TRLR');
    return lines.join('\n') + '\n';
  }

  function fromGedcom(text) {
    const lines = text.replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim());
    const records = [];
    let cur = null;
    lines.forEach((line) => {
      const m = /^(\d+)\s+(.*)$/.exec(line);
      if (!m) return;
      const level = Number(m[1]);
      const rest = m[2];
      if (level === 0) {
        cur = { head: rest, fields: [] };
        records.push(cur);
      } else if (cur) {
        cur.fields.push({ level, text: rest });
      }
    });
    const persons = [];
    const unions = [];
    const parentChild = [];
    const xrefToId = new Map();
    const pendingFam = [];

    records.forEach((rec) => {
      const parts = rec.head.split(' ');
      const xref = parts[0];
      const tag = parts[1];
      if (tag === 'INDI') {
        const id = FamilyDB.uid();
        xrefToId.set(xref, id);
        const p = {
          id, name: '', gender: 'U', birthYear: null, birthMonth: null, birthDay: null,
          birthDate: '', birthDateMode: '', deathYear: null,
          birthPlace: '', deathPlace: '', bio: '', note: '', photo: '',
          confidence: 'certain', tags: ['GEDCOM导入'], createdAt: FamilyDB.now(), updatedAt: FamilyDB.now()
        };
        let inTag = null;
        rec.fields.forEach((f) => {
          const sp = f.text.split(' ');
          const t = sp[0];
          const val = sp.slice(1).join(' ').replace(/@@/g, '@');
          if (f.level === 1) inTag = t;
          if (t === 'NAME' && f.level === 1) p.name = val;
          if (t === 'SEX' && f.level === 1) p.gender = (val === 'M' || val === 'F') ? val : 'U';
          if (t === 'DATE' && f.level === 2) {
            const BD = global.BirthDate;
            if (inTag === 'BIRT' && BD) {
              const parsed = BD.parseGedcomDate(val);
              if (parsed) Object.assign(p, BD.apply(p, parsed));
            } else {
              const y = parseInt(String(val).match(/\d{3,4}/), 10);
              if (!isNaN(y)) { if (inTag === 'BIRT') p.birthYear = y; if (inTag === 'DEAT') p.deathYear = y; }
            }
          }
          if (t === 'PLAC' && f.level === 2) {
            if (inTag === 'BIRT') p.birthPlace = val;
            if (inTag === 'DEAT') p.deathPlace = val;
          }
          if (t === 'NOTE' && f.level === 1) p.note = val;
        });
        persons.push(p);
      } else if (tag === 'FAM') {
        const fam = { husband: null, wife: null, children: [] };
        rec.fields.forEach((f) => {
          if (f.level !== 1) return;
          const sp = f.text.split(' ');
          if (sp[0] === 'HUSB') fam.husband = sp[1];
          if (sp[0] === 'WIFE') fam.wife = sp[1];
          if (sp[0] === 'CHIL' && sp[1]) fam.children.push(sp[1]);
        });
        pendingFam.push(fam);
      }
    });

    pendingFam.forEach((f) => {
      if (f.husband && f.wife && xrefToId.has(f.husband) && xrefToId.has(f.wife)) {
        unions.push({
          id: FamilyDB.uid(), type: 'UNION', from: xrefToId.get(f.husband), to: xrefToId.get(f.wife),
          subtype: 'married', startDate: '', endDate: '', place: '', note: '', confidence: 'certain',
          createdAt: FamilyDB.now(), updatedAt: FamilyDB.now()
        });
      }
      const parents = [f.husband, f.wife].filter((x) => x && xrefToId.has(x)).map((x) => xrefToId.get(x));
      f.children.forEach((c) => {
        if (!xrefToId.has(c)) return;
        parents.forEach((p) => parentChild.push({
          id: FamilyDB.uid(), type: 'PARENT_CHILD', from: p, to: xrefToId.get(c),
          subtype: 'biological', startDate: '', endDate: '', place: '', note: '', confidence: 'certain',
          createdAt: FamilyDB.now(), updatedAt: FamilyDB.now()
        }));
      });
    });

    if (!persons.length) throw new Error('未在 GEDCOM 文件中解析到成员记录');
    return { persons, relations: unions.concat(parentChild), sources: [] };
  }

  function desensitize(state, opts) {
    const o = Object.assign({ names: true, dates: true, places: true, notes: true, photos: true }, opts || {});
    const changes = [];
    const map = new Map();
    (state.persons || []).forEach((p, i) => {
      map.set(p.id, o.names ? '成员' + String(i + 1).padStart(3, '0') : p.name);
    });
    const persons = (state.persons || []).map((p) => {
      const q = Object.assign({}, p);
      if (o.names) { q.name = map.get(p.id); q.courtesyName = ''; changes.push('姓名'); }
      if (o.dates) {
        if (q.birthYear) { q.birthYear = Math.floor(q.birthYear / 10) * 10; q.birthDecade = '已归整至年代'; changes.push('出生年份'); }
        if (q.deathYear) { q.deathYear = Math.floor(q.deathYear / 10) * 10; changes.push('逝世年份'); }
        if (q.birthMonth != null || q.birthDay != null || q.birthDate) changes.push('精确出生日期');
        q.birthDate = ''; q.birthDateMode = ''; q.birthMonth = null; q.birthDay = null; q.deathDate = '';
      }
      if (o.places) { q.birthPlace = ''; q.deathPlace = ''; changes.push('地点'); }
      if (o.notes) { q.note = ''; q.bio = ''; q.occupation = ''; q.tags = []; changes.push('生平与备注'); }
      if (o.ranks !== false && q.birthRank) { q.birthRank = ''; changes.push('子女排行标识'); }
      if (o.photos) { q.photo = ''; changes.push('照片'); }
      return q;
    });
    const relations = (state.relations || []).map((r) => {
      const q = Object.assign({}, r);
      if (o.dates) { q.startDate = ''; q.endDate = ''; }
      if (o.places) q.place = '';
      if (o.notes) q.note = '';
      return q;
    });
    return {
      data: { format: 'family-tree-local-desensitized', version: 1, note: '脱敏副本，仅用于经确认后的共享或传输', persons, relations, sources: o.notes ? [] : (state.sources || []) },
      report: { fieldsChanged: Array.from(new Set(changes)), personCount: persons.length, relationCount: relations.length }
    };
  }

  async function encryptText(plaintext, passphrase) {
    if (!global.crypto || !global.crypto.subtle) throw new Error('当前浏览器不支持 Web Crypto 加密');
    const enc = new TextEncoder();
    const salt = global.crypto.getRandomValues(new Uint8Array(16));
    const iv = global.crypto.getRandomValues(new Uint8Array(12));
    const keyMaterial = await global.crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
    const key = await global.crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations: 150000, hash: 'SHA-256' },
      keyMaterial, { name: 'AES-GCM', length: 256 }, false, ['encrypt']
    );
    const cipher = await global.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(plaintext));
    return JSON.stringify({ v: 1, alg: 'PBKDF2-SHA256+AES-GCM', iterations: 150000, salt: b64(salt), iv: b64(iv), cipher: b64(new Uint8Array(cipher)) });
  }

  async function decryptText(payload, passphrase) {
    const env = JSON.parse(payload);
    if (env.alg !== 'PBKDF2-SHA256+AES-GCM') throw new Error('不支持的加密格式');
    const enc = new TextEncoder();
    const keyMaterial = await global.crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
    const key = await global.crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: unb64(env.salt), iterations: env.iterations || 150000, hash: 'SHA-256' },
      keyMaterial, { name: 'AES-GCM', length: 256 }, false, ['decrypt']
    );
    const plain = await global.crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(env.iv) }, key, unb64(env.cipher));
    return new TextDecoder().decode(plain);
  }

  global.FamilyIO = {
    toJsonBackup, fromJsonBackup, toGedcom, fromGedcom, desensitize, encryptText, decryptText
  };
})(window);
