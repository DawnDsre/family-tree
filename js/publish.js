(function (global) {
  'use strict';

  // ============================================================
  // 发布模块
  // 保存并发布 → 同时写入：
  //   1) data/secure.json    完整真实家谱（AES-GCM-256 密文，需访问账号 + 密码登录后解锁）
  //   2) data/published.json 最强脱敏副本（公开只读页 published.html 使用）
  // 令牌与访问密码仅保存在本机浏览器 localStorage，仅用于调用 api.github.com。
  // ============================================================
  const CFG_KEY = 'ft.publish.config';
  const META_KEY = 'ft.publish.meta';
  const SAVED_KEY = 'ft.publish.savedAt';
  const PREVIEW_KEY = 'ft.publish.preview';
  const API = 'https://api.github.com';
  const DATA_PATH = 'data/published.json';
  const SECURE_PATH = 'data/secure.json';
  const PUBLIC_PAGE = 'published.html';
  const PUBLISH_FORMAT = 'family-tree-published';
  // 公开副本一律按最强脱敏处理，不提供“关闭某项”的选项
  const DESENS_OPTS = { names: true, dates: true, places: true, notes: true, ranks: true, photos: true };
  const PREVIEW_CHARS = 1600;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // ------------------------------------------------------------
  // 本机存储（localStorage：不随 replaceAll 清空，也不进入备份文件）
  // ------------------------------------------------------------
  function readJson(key) {
    try { const raw = global.localStorage.getItem(key); return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
  }
  function writeJson(key, value) {
    try { global.localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
  }
  function removeKey(key) {
    try { global.localStorage.removeItem(key); } catch (e) { /* ignore */ }
  }

  function normalizeConfig(input) {
    const c = input || {};
    let owner = String(c.owner == null ? '' : c.owner).trim();
    let repo = String(c.repo == null ? '' : c.repo).trim();
    let branch = String(c.branch == null ? '' : c.branch).trim().replace(/^refs\/heads\//, '');
    if (owner.indexOf('@') === 0) owner = owner.slice(1);
    // 允许直接粘贴仓库地址或 owner/repo
    const raw = [repo, owner].join(' ');
    const hit = /github\.com[\/:]([^\/\s]+)\/([^\/\s#?]+)/i.exec(raw);
    if (hit) { owner = owner && owner.indexOf('/') < 0 && !/github\.com/i.test(owner) ? owner : hit[1]; repo = hit[2]; }
    if (owner.indexOf('/') > 0 && !repo) { const parts = owner.split('/'); owner = parts[0]; repo = parts[1]; }
    if (repo.indexOf('/') > 0 && /github\.com/i.test(repo) === false) { const parts = repo.split('/'); if (!owner) owner = parts[0]; repo = parts[1]; }
    if (repo) repo = repo.replace(/\.git$/i, '').replace(/[\/#?].*$/, '');
    const token = String(c.token == null ? '' : c.token).trim();
    const accessAccount = String(c.accessAccount == null ? '' : c.accessAccount).trim();
    const accessPassword = String(c.accessPassword == null ? '' : c.accessPassword).trim();
    return {
      owner: owner, repo: repo, branch: branch || 'main', token: token,
      accessAccount: accessAccount, accessPassword: accessPassword
    };
  }

  function isGitHubPagesHost() {
    return /(^|\.)github\.io$/i.test(global.location.hostname || '');
  }
  // 在线固定链接下，仓库所有者 / 仓库名可直接从地址推导，默认预填
  function onlineDefaults() {
    if (!isGitHubPagesHost()) return {};
    const host = (global.location.hostname || '').toLowerCase();
    const owner = host.split('.')[0];
    const parts = (global.location.pathname || '/').split('/').filter(Boolean);
    const repo = parts.length && !/\.html?$/i.test(parts[0]) ? parts[0] : host;
    return { owner: owner, repo: repo, branch: 'main' };
  }
  function onlineMode() {
    return !!(global.FamilyOnline && global.FamilyOnline.isOnlineMode && global.FamilyOnline.isOnlineMode());
  }

  function readConfig() {
    const stored = readJson(CFG_KEY);
    const merged = Object.assign({}, onlineDefaults(), stored && typeof stored === 'object' ? stored : {});
    return normalizeConfig(merged);
  }
  function writeConfig(cfg) {
    const c = normalizeConfig(cfg);
    if (!c.owner && !c.repo && !c.token && !c.accessAccount && !c.accessPassword) { removeKey(CFG_KEY); return true; }
    return writeJson(CFG_KEY, c);
  }
  function readMeta() {
    const m = readJson(META_KEY);
    return m && typeof m === 'object' ? m : null;
  }
  function writeMeta(meta) { return writeJson(META_KEY, meta); }
  function readSaved() {
    const s = readJson(SAVED_KEY);
    return s && s.at ? s : null;
  }

  function validateConfig(cfg, needToken) {
    const c = normalizeConfig(cfg);
    const errs = [];
    if (!c.owner) errs.push('请填写仓库所有者（GitHub 用户名）');
    else if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(c.owner)) errs.push('仓库所有者格式不正确（仅字母、数字与连字符）');
    if (!c.repo) errs.push('请填写仓库名称');
    else if (!/^[A-Za-z0-9._-]{1,100}$/.test(c.repo)) errs.push('仓库名称只能包含字母、数字、点、下划线与连字符');
    else if (c.repo === '.' || c.repo === '..') errs.push('仓库名称不合法');
    if (!c.branch) errs.push('请填写分支名称');
    else if (/[\s~^:?*\[\\]/.test(c.branch)) errs.push('分支名称包含非法字符');
    if (needToken) {
      if (!c.token) errs.push('请填写 GitHub 访问令牌（Fine-grained PAT，需该仓库 Contents 读写权限）');
      else if (!/^(github_pat_|ghp_|gho_|ghu_|ghs_|ghr_)/.test(c.token)) errs.push('令牌格式看起来不正确（应以 github_pat_ 或 ghp_ 开头）');
    }
    return errs;
  }

  function validateAccess(cfg, creds) {
    const c = creds || normalizeConfig(cfg);
    const account = c && c.account != null ? String(c.account).trim()
      : (c && c.accessAccount != null ? String(c.accessAccount).trim() : '');
    const password = c && c.password != null ? String(c.password)
      : (c && c.accessPassword != null ? String(c.accessPassword) : '');
    const errs = [];
    if (!account) errs.push('请填写在线访问账号（用于固定链接登录）');
    else if (/\s/.test(account)) errs.push('在线访问账号不能包含空格');
    else if (account.length > 40) errs.push('在线访问账号不能超过 40 个字符');
    if (!password) errs.push('请填写在线访问密码（用于加密线上家谱）');
    else if (password.length < 6) errs.push('在线访问密码至少需要 6 位');
    else if (password.length > 128) errs.push('在线访问密码不能超过 128 位');
    return errs;
  }

  function pagesBase(cfg) {
    const c = normalizeConfig(cfg);
    if (!c.owner || !c.repo) return '';
    const host = c.owner.toLowerCase() + '.github.io';
    if (c.repo.toLowerCase() === host) return 'https://' + host + '/';
    return 'https://' + host + '/' + c.repo + '/';
  }
  // 固定链接：站点根入口（打开后显示登录门，登录后进入编辑）
  function fixedUrl(cfg) {
    return pagesBase(cfg);
  }
  // 公开只读脱敏页（访客无需登录，只含化名与年代）
  function publishedUrl(cfg) {
    const base = pagesBase(cfg);
    return base ? base + PUBLIC_PAGE : '';
  }

  function fmtTime(value) {
    if (!value) return '';
    const d = value instanceof Date ? value : new Date(value);
    if (isNaN(d.getTime())) return String(value);
    const p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  // ------------------------------------------------------------
  // 脱敏投影：白名单字段输出，确保公开副本不含真实姓名、照片、备注、生平、地点与精确日期
  // ------------------------------------------------------------
  function projectPerson(p) {
    return {
      id: p.id,
      name: p.name,
      gender: p.gender || 'U',
      birthYear: p.birthYear == null ? null : p.birthYear,
      deathYear: p.deathYear == null ? null : p.deathYear,
      birthDecade: p.birthDecade || '',
      birthRank: '',
      courtesyName: '',
      photo: '',
      note: '',
      bio: ''
    };
  }
  function projectRelation(r) {
    return {
      id: r.id,
      type: r.type,
      from: r.from,
      to: r.to,
      subtype: r.subtype || '',
      confidence: r.confidence || 'certain'
    };
  }
  function projectPublic(state) {
    const res = global.FamilyIO.desensitize(state || {}, DESENS_OPTS);
    const persons = (res.data.persons || []).map(projectPerson);
    const relations = (res.data.relations || []).map(projectRelation);
    return {
      persons: persons,
      relations: relations,
      report: {
        fieldsChanged: (res.report && res.report.fieldsChanged) || [],
        personCount: persons.length,
        relationCount: relations.length
      }
    };
  }
  function fnv1a(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    }
    return ('00000000' + h.toString(16)).slice(-8);
  }
  function hashPersons(persons, relations) {
    return fnv1a(JSON.stringify({ persons: persons, relations: relations }));
  }
  // 以完整状态（含真实姓名等）计算哈希，任何编辑都会标记为「有未发布修改」
  function computeStateHash(state) {
    const s = state || {};
    return fnv1a(JSON.stringify({
      persons: s.persons || [],
      relations: s.relations || [],
      sources: s.sources || [],
      title: (s.settings && s.settings.treeTitle) || ''
    }));
  }

  function buildPayload(state, opts) {
    const o = opts || {};
    const proj = projectPublic(state);
    const payload = {
      format: PUBLISH_FORMAT,
      version: 1,
      publishedAt: new Date().toISOString(),
      title: String(o.title || '家谱').slice(0, 60),
      generator: '家谱 · 本地离线族谱',
      rootId: o.rootId || '',
      stateHash: hashPersons(proj.persons, proj.relations),
      desensitize: Object.assign({}, DESENS_OPTS),
      report: proj.report,
      data: {
        format: 'family-tree-local-desensitized',
        version: 1,
        note: '公开只读脱敏副本：姓名以编号替代，年份归整至十年，不含照片、生平、备注、地点与排行。',
        persons: proj.persons,
        relations: proj.relations,
        sources: []
      }
    };
    return { payload: payload, text: JSON.stringify(payload, null, 2), report: proj.report };
  }

  function hasUnpublishedChanges(state) {
    if (!state || !(state.persons || []).length) return false;
    const meta = readMeta();
    if (!meta || !meta.stateHash) return true;
    return meta.stateHash !== computeStateHash(state);
  }

  // ------------------------------------------------------------
  // 本机保存
  // ------------------------------------------------------------
  function saveLocal() {
    const at = new Date().toISOString();
    writeJson(SAVED_KEY, { at: at });
    const DB = global.FamilyDB;
    if (DB && DB.appendRevision) {
      try { Promise.resolve(DB.appendRevision('保存到本机', '手动保存；数据已写入本机 IndexedDB')).catch(function () {}); } catch (e) { /* ignore */ }
    }
    return at;
  }

  // ------------------------------------------------------------
  // GitHub API
  // ------------------------------------------------------------
  function publishError(code, message) {
    const e = new Error(message);
    e.code = code;
    return e;
  }
  function b64utf8(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    const CHUNK = 0x8000;
    for (let i = 0; i < bytes.length; i += CHUNK) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
    }
    return btoa(bin);
  }
  function encodePath(path) {
    return String(path || '').split('/').filter(Boolean).map(encodeURIComponent).join('/');
  }

  async function request(cfg, method, path, body) {
    const url = API + '/repos/' + encodeURIComponent(cfg.owner) + '/' + encodeURIComponent(cfg.repo) + path;
    const headers = { 'Accept': 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
    if (cfg.token) headers.Authorization = 'Bearer ' + cfg.token;
    if (body) headers['Content-Type'] = 'application/json';
    const ctl = typeof global.AbortController === 'function' ? new global.AbortController() : null;
    const timer = ctl ? setTimeout(function () { ctl.abort(); }, 30000) : null;
    let res = null;
    try {
      res = await global.fetch(url, {
        method: method,
        headers: headers,
        body: body ? JSON.stringify(body) : undefined,
        signal: ctl ? ctl.signal : undefined,
        cache: 'no-store',
        credentials: 'omit'
      });
    } catch (e) {
      if (timer) clearTimeout(timer);
      const aborted = e && e.name === 'AbortError';
      throw publishError(aborted ? 'timeout' : 'network',
        aborted ? '请求 GitHub 超时（30 秒），请检查网络后重试' : '无法连接 api.github.com，请检查网络或代理设置');
    }
    if (timer) clearTimeout(timer);
    let text = '';
    let json = null;
    try { text = await res.text(); } catch (e) { /* ignore */ }
    try { json = text ? JSON.parse(text) : null; } catch (e) { /* ignore */ }
    return { ok: res.ok, status: res.status, json: json, text: text };
  }

  function explainFailure(res, cfg, action) {
    const msg = (res.json && res.json.message) || '';
    const s = res.status;
    if (s === 401) return publishError('auth', 'GitHub 令牌无效或已过期（401）。请在「发布设置」中更新令牌');
    if (s === 403) {
      if (/rate limit/i.test(msg)) return publishError('rate', 'GitHub API 触发限流（403），请稍后再试');
      return publishError('forbidden', '令牌缺少权限（403）。请为该仓库授予 Contents 的 Read and write 权限' + (msg ? '（' + msg + '）' : ''));
    }
    if (s === 404) return publishError('notfound', '未找到仓库 ' + cfg.owner + '/' + cfg.repo + ' 或分支 ' + cfg.branch + '（404）。请确认仓库已创建并至少有一个提交，且令牌可访问该仓库');
    if (s === 409) return publishError('conflict', '远端数据刚被其他操作更新（409），请重试');
    if (s === 422) return publishError('invalid', 'GitHub 拒绝了请求（422）：' + (msg || '分支不存在或内容校验失败'));
    return publishError('http', (action === 'write' ? '发布失败' : '读取失败') + '（HTTP ' + s + '）：' + (msg || '未知错误'));
  }

  async function getRepoInfo(cfg) {
    const res = await request(cfg, 'GET', '');
    if (!res.ok) throw explainFailure(res, cfg, 'read');
    return res.json || {};
  }
  async function getBranchInfo(cfg) {
    const res = await request(cfg, 'GET', '/branches/' + encodeURIComponent(cfg.branch));
    if (res.status === 404) {
      throw publishError('branch', '仓库 ' + cfg.owner + '/' + cfg.repo + ' 中不存在分支 ' + cfg.branch + '（404）。若仓库还是空的，请先在 GitHub 上为它创建一个初始提交（例如添加 README）');
    }
    if (!res.ok) throw explainFailure(res, cfg, 'read');
    return res.json || {};
  }
  async function getFileMeta(cfg, path) {
    const res = await request(cfg, 'GET', '/contents/' + encodePath(path) + '?ref=' + encodeURIComponent(cfg.branch));
    if (res.status === 404) return null;
    if (!res.ok) throw explainFailure(res, cfg, 'read');
    return res.json || null;
  }

  async function putFile(cfg, path, text, message) {
    const content = b64utf8(text);
    let putRes = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      const meta = await getFileMeta(cfg, path);
      const body = { message: message, content: content, branch: cfg.branch };
      if (meta && meta.sha) body.sha = meta.sha;
      putRes = await request(cfg, 'PUT', '/contents/' + encodePath(path), body);
      if (putRes.ok) break;
      if (putRes.status === 409 && attempt === 0) continue;
      throw explainFailure(putRes, cfg, 'write');
    }
    const j = putRes.json || {};
    return { sha: (j.content && j.content.sha) || '', commit: (j.commit && j.commit.sha) || '' };
  }

  // 测试连接：仓库是否存在、分支、现有数据文件、令牌是否可写
  async function probe(cfg) {
    const c = normalizeConfig(cfg || {});
    const errs = validateConfig(c, false);
    if (errs.length) throw publishError('config', errs.join('；'));
    const repo = await getRepoInfo(c);
    await getBranchInfo(c);
    const file = await getFileMeta(c, DATA_PATH);
    const secureFile = await getFileMeta(c, SECURE_PATH);
    const perm = repo.permissions || {};
    const hasPermInfo = Object.prototype.hasOwnProperty.call(perm, 'push');
    return {
      ok: true,
      repoFull: repo.full_name || (c.owner + '/' + c.repo),
      isPrivate: !!repo.private,
      defaultBranch: repo.default_branch || '',
      canPush: hasPermInfo ? !!perm.push : null,
      fileSha: file && file.sha ? file.sha : '',
      fileSize: file && typeof file.size === 'number' ? file.size : 0,
      secureFileSha: secureFile && secureFile.sha ? secureFile.sha : '',
      secureFileSize: secureFile && typeof secureFile.size === 'number' ? secureFile.size : 0
    };
  }

  // 首次发布前启用 GitHub Pages（分支根目录部署）；需要令牌具备 Pages 写权限
  async function enablePages(cfg) {
    const c = normalizeConfig(cfg || {});
    const errs = validateConfig(c, true);
    if (errs.length) throw publishError('config', errs.join('；'));
    const res = await request(c, 'POST', '/pages', { source: { branch: c.branch, path: '/' } });
    if (res.ok) return { created: true, exists: false, url: pagesBase(c), json: res.json || {} };
    if (res.status === 409) return { created: false, exists: true, url: pagesBase(c), json: res.json || {} };
    if (res.status === 403) throw publishError('forbidden', '令牌缺少启用 Pages 的权限（403）。可在 GitHub 仓库 Settings → Pages 中手动开启，或给令牌加上 Pages 的 Read and write 权限');
    if (res.status === 404) throw publishError('notfound', '未找到仓库或分支（404）。请确认仓库已推送代码，且分支 ' + c.branch + ' 存在');
    if (res.status === 422) throw publishError('invalid', 'GitHub 拒绝启用 Pages（422）：' + ((res.json && res.json.message) || '请确认仓库为公开仓库且所选分支存在'));
    throw explainFailure(res, c, 'write');
  }

  function currentSecureCreds(cfg) {
    if (onlineMode()) {
      const c = global.FamilyOnline ? global.FamilyOnline.getCreds() : null;
      return c && c.account && c.password ? { account: c.account, password: c.password } : null;
    }
    const c = normalizeConfig(cfg || readConfig());
    if (c.accessAccount && c.accessPassword) return { account: c.accessAccount, password: c.accessPassword };
    return null;
  }

  // 生成加密后的完整家谱文件对象
  async function buildSecure(state, creds, opts) {
    if (!global.FamilySecure) throw publishError('secure', '加密模块未加载，请刷新页面后重试');
    return global.FamilySecure.encryptState(creds.account, creds.password, state, opts || {});
  }

  // 保存并发布：写入 data/secure.json（密文）与 data/published.json（脱敏副本）
  async function publish(state, cfg, opts) {
    const o = opts || {};
    const c = normalizeConfig(cfg || readConfig());
    const errs = validateConfig(c, true);
    if (errs.length) throw publishError('config', errs.join('；'));
    if (!state || !(state.persons || []).length) throw publishError('empty', '本机还没有可发布的成员数据');
    const creds = o.secure && o.secure.account && o.secure.password
      ? { account: String(o.secure.account).trim(), password: String(o.secure.password) }
      : currentSecureCreds(c);
    if (!creds) throw publishError('access', '缺少在线访问账号与密码：请先在「发布设置」中填写，用于登录固定链接与加密保存真实家谱');
    const accErrs = validateAccess(c, creds);
    if (accErrs.length) throw publishError('access', accErrs.join('；'));

    const title = String(o.title || '家谱');
    const rootId = o.rootId || '';
    const built = buildPayload(state, { title: title, rootId: rootId });
    const enc = await buildSecure(state, creds, { title: title, rootId: rootId });
    writeJson(PREVIEW_KEY, built.payload);
    if (o.onPayload) { try { o.onPayload(built); } catch (e) { /* ignore */ } }

    const stamp = fmtTime(new Date());
    // 1) 先写加密完整家谱：即使随后脱敏副本写入失败，真实数据也已安全保存
    const secRes = await putFile(c, SECURE_PATH, enc.text, 'chore(publish): 更新加密家谱数据 ' + stamp);
    // 2) 再写公开脱敏副本
    const pubRes = await putFile(c, DATA_PATH, built.text, 'chore(publish): 更新脱敏家谱数据 ' + stamp);

    const meta = {
      at: new Date().toISOString(),
      savedAt: enc.payload.savedAt,
      sha: pubRes.sha,
      commit: pubRes.commit,
      secureSha: secRes.sha,
      secureCommit: secRes.commit,
      url: fixedUrl(c),
      publicUrl: publishedUrl(c),
      stateHash: computeStateHash(state),
      title: built.payload.title,
      owner: c.owner,
      repo: c.repo,
      branch: c.branch,
      personCount: built.report.personCount,
      relationCount: built.report.relationCount,
      secure: true,
      account: creds.account
    };
    writeMeta(meta);
    writeJson(PREVIEW_KEY, built.payload);
    return {
      ok: true, meta: meta, payload: built.payload, report: built.report,
      url: meta.url, publicUrl: meta.publicUrl
    };
  }

  // 在线登录解锁后：同步发布元信息，清除「未发布」标记
  function recordSynced(state, payload) {
    const cfg = readConfig();
    const meta = {
      at: (payload && (payload.updatedAt || payload.savedAt)) || new Date().toISOString(),
      savedAt: (payload && payload.savedAt) || '',
      url: fixedUrl(cfg),
      publicUrl: (cfg.owner && cfg.repo) ? publishedUrl(cfg) : '',
      stateHash: computeStateHash(state),
      title: (payload && payload.title) || (state && state.settings && state.settings.treeTitle) || '家谱',
      owner: cfg.owner,
      repo: cfg.repo,
      branch: cfg.branch,
      personCount: state && state.persons ? state.persons.length : 0,
      relationCount: state && state.relations ? state.relations.length : 0,
      secure: true,
      account: (global.FamilyOnline && global.FamilyOnline.getCreds() ? global.FamilyOnline.getCreds().account : '')
    };
    writeMeta(meta);
    return meta;
  }

  global.FamilyPublish = {
    CFG_KEY: CFG_KEY, META_KEY: META_KEY, SAVED_KEY: SAVED_KEY, PREVIEW_KEY: PREVIEW_KEY,
    DATA_PATH: DATA_PATH, SECURE_PATH: SECURE_PATH, PUBLIC_PAGE: PUBLIC_PAGE, API: API,
    DESENS_OPTS: DESENS_OPTS,
    esc: esc, fmtTime: fmtTime,
    normalizeConfig: normalizeConfig, readConfig: readConfig, writeConfig: writeConfig,
    readMeta: readMeta, readSaved: readSaved,
    validateConfig: validateConfig, validateAccess: validateAccess,
    pagesBase: pagesBase, fixedUrl: fixedUrl, publishedUrl: publishedUrl,
    projectPublic: projectPublic, computeStateHash: computeStateHash, buildPayload: buildPayload,
    hasUnpublishedChanges: hasUnpublishedChanges, saveLocal: saveLocal,
    probe: probe, enablePages: enablePages, publish: publish, b64utf8: b64utf8,
    buildSecure: buildSecure, currentSecureCreds: currentSecureCreds, recordSynced: recordSynced
  };

  // ============================================================
  // 界面层：数据视图面板、设置弹窗、发布确认与结果弹窗、顶栏状态
  // ============================================================
  const IC = {
    save: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3h11l3 3v15H5z"/><path d="M8 3v5h7V3"/><path d="M8 21v-6h8v6"/></svg>',
    cloud: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/><path d="M12 16V4"/><path d="M7 9l5-5 5 5"/></svg>',
    gear: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M4 12h3M17 12h3M12 4v3M12 17v3M6.3 6.3l2.1 2.1M15.6 15.6l2.1 2.1M17.7 6.3l-2.1 2.1M8.4 15.6l-2.1 2.1"/></svg>',
    link: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg>',
    copy: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>',
    eye: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    close: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    check: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7"/></svg>',
    lock: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/><circle cx="12" cy="15.5" r="1.3"/></svg>'
  };

  let ctx = null;

  function init(c) { ctx = c; }
  function stateNow() { return ctx && ctx.getState ? ctx.getState() : null; }

  function panelHtml(state) {
    const cfg = readConfig();
    const meta = readMeta();
    const saved = readSaved();
    const hasRepo = !!(cfg.owner && cfg.repo);
    const url = hasRepo ? fixedUrl(cfg) : '';
    const pubUrl = hasRepo ? publishedUrl(cfg) : '';
    const changed = hasUnpublishedChanges(state);
    const creds = currentSecureCreds(cfg);
    const accountName = creds ? creds.account : '';
    const docName = ctx && ctx.getDocName ? ctx.getDocName() : '';

    const savedText = saved && saved.at
      ? '已保存到本机 · ' + fmtTime(saved.at) + '（编辑内容已实时写入本机 IndexedDB）'
      : '编辑内容已实时写入本机 IndexedDB；点击「保存」可记录一次手动保存';

    let publishHtml;
    if (meta && meta.at) {
      publishHtml = (changed
        ? '<span class="pub-tag pub-tag-warn">有未发布的本地修改</span>'
        : '<span class="pub-tag pub-tag-ok">已是最新</span>') +
        '<span>已发布 · ' + esc(fmtTime(meta.at)) + (meta.sha ? ' · 版本 ' + esc(String(meta.sha).slice(0, 7)) : '') +
        (meta.personCount != null ? ' · ' + meta.personCount + ' 位成员 / ' + meta.relationCount + ' 条关系' : '') +
        (meta.secure !== false ? ' · 密文 + 脱敏副本' : '') + '</span>';
    } else {
      publishHtml = '<span class="pub-tag pub-tag-idle">尚未发布</span><span>完成「发布设置」后点击「保存并发布」，即可生成需登录查看的固定链接</span>';
    }

    const linkHtml = url
      ? '<a class="pub-link" href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(url) + '</a>' +
        '<button type="button" class="link-btn" data-act="pub-copy-link" data-url="' + esc(url) + '">' + IC.copy + '复制链接</button>'
      : '<span class="pub-muted">尚未配置发布仓库</span>';

    const publicHtml = pubUrl
      ? '<a class="pub-link pub-link-soft" href="' + esc(pubUrl) + '" target="_blank" rel="noopener">' + esc(pubUrl) + '</a><span class="pub-muted">访客无需登录，仅含化名与年代</span>'
      : '<span class="pub-muted">发布后生成</span>';

    const repoHtml = hasRepo
      ? esc(cfg.owner + '/' + cfg.repo) + ' · 分支 ' + esc(cfg.branch) + ' · ' + DATA_PATH + ' + ' + SECURE_PATH + (cfg.token ? '' : ' · <span class="pub-muted">未保存令牌</span>') +
        (accountName ? ' · 访问账号 <strong>' + esc(accountName) + '</strong>' : ' · <span class="pub-muted">未设置访问账号</span>')
      : '<span class="pub-muted">未配置</span>';

    return '<div class="panel pub-panel" id="panel-publish">' +
      '<div class="panel-head"><div>' +
        '<h2 class="panel-title">保存与发布</h2>' +
        '<p class="panel-sub"><strong>保存</strong>只写入本机浏览器；<strong>保存并发布</strong>先保存本机，再把完整家谱以 <strong>AES-GCM 密文</strong>写入 GitHub 仓库 <code>' + SECURE_PATH + '</code>，同时更新公开脱敏副本 <code>' + DATA_PATH + '</code>。固定链接打开后需用访问账号与密码登录，登录后才能看到真实内容并继续编辑。</p>' +
      '</div><span class="pill pill-pine">' + IC.lock + '登录保护</span></div>' +
      '<div class="pub-status">' +
        (docName ? '<div class="pub-row"><span class="pub-key">当前文档</span><span class="pub-val">「' + esc(docName) + '」 · 保存与发布均针对这份打开的文档；其他家谱文档独立保存在本机文档列表</span></div>' : '') +
        '<div class="pub-row"><span class="pub-key">本机保存</span><span class="pub-val">' + esc(savedText) + '</span></div>' +
        '<div class="pub-row"><span class="pub-key">云端发布</span><span class="pub-val">' + publishHtml + '</span></div>' +
        '<div class="pub-row"><span class="pub-key">固定链接</span><span class="pub-val">' + linkHtml + '</span></div>' +
        '<div class="pub-row"><span class="pub-key">公开脱敏页</span><span class="pub-val">' + publicHtml + '</span></div>' +
        '<div class="pub-row"><span class="pub-key">发布仓库</span><span class="pub-val">' + repoHtml + '</span></div>' +
      '</div>' +
      '<div class="panel-actions pub-panel-actions">' +
        '<button type="button" class="btn" data-act="save-local">' + IC.save + '<span>保存（本机）</span></button>' +
        '<button type="button" class="btn btn-primary" data-act="save-and-publish">' + IC.cloud + '<span>保存并发布</span></button>' +
        '<button type="button" class="btn btn-ghost" data-act="pub-open-settings">' + IC.gear + '<span>发布设置</span></button>' +
        '<button type="button" class="btn btn-ghost" data-act="pub-open-page">' + IC.eye + '<span>公开脱敏页预览</span></button>' +
      '</div>' +
      '<p class="pub-footnote"><strong>固定链接</strong>指向 GitHub Pages 站点根入口：未登录访客只会看到登录界面，输入访问账号与密码后才会解密并显示真实家谱，登录成功后可直接在本页编辑并再次发布。真实数据在仓库中以 PBKDF2-SHA256（21 万次迭代）+ AES-GCM-256 密文保存，账号或密码错误均无法解密；仓库中不保存账号与密码明文。另同步生成的 <code>' + DATA_PATH + '</code> 仅供公开只读页展示脱敏结构（化名编号、性别、十年段年份，不含照片、生平、备注、地点与精确日期）。</p>' +
    '</div>';
  }

  function syncChrome() {
    const btn = global.document.getElementById('btn-publish');
    const saveBtn = global.document.getElementById('btn-save');
    const state = stateNow();
    const changed = hasUnpublishedChanges(state);
    const cfg = readConfig();
    if (btn) {
      const dot = btn.querySelector('.pub-dot');
      if (dot) dot.hidden = !changed;
      const url = fixedUrl(cfg);
      const base = '保存到本机并发布到固定链接（需登录查看）' + (url ? '：' + url : '');
      btn.title = changed ? base + '（有未发布的修改）' : base;
    }
    if (saveBtn) {
      const saved = readSaved();
      saveBtn.title = saved && saved.at ? '保存到本机（上次保存 ' + fmtTime(saved.at) + '）' : '保存到本机';
    }
  }

  // ------------------------------------------------------------
  // 复制与打开链接
  // ------------------------------------------------------------
  async function copyLink(url) {
    if (!url) { if (ctx) ctx.toast('尚未配置发布仓库'); return; }
    try {
      if (global.navigator.clipboard && global.isSecureContext) {
        await global.navigator.clipboard.writeText(url);
        if (ctx) ctx.toast('链接已复制');
        return;
      }
    } catch (e) { /* fall through */ }
    try {
      const ta = global.document.createElement('textarea');
      ta.value = url;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      ta.style.opacity = '0';
      global.document.body.appendChild(ta);
      ta.select();
      const ok = global.document.execCommand('copy');
      ta.remove();
      if (ctx) ctx.toast(ok ? '链接已复制' : '复制失败，请手动复制：' + url);
    } catch (e) {
      if (ctx) ctx.toast('复制失败，请手动复制：' + url);
    }
  }
  function openExternal(url) {
    if (!url) { if (ctx) ctx.toast('尚未配置发布仓库'); return; }
    const w = global.open(url, '_blank');
    if (w) { try { w.opener = null; } catch (e) { /* ignore */ } }
    else if (ctx) ctx.toast('浏览器阻止了新窗口，请手动访问：' + url);
  }

  // ------------------------------------------------------------
  // 发布设置弹窗
  // ------------------------------------------------------------
  function openSettingsModal(notice) {
    if (!ctx) return;
    const cfg = readConfig();
    const url = fixedUrl(cfg);
    const online = onlineMode();
    const creds = currentSecureCreds(cfg);
    const accessSection = online
      ? '<div class="pub-access-box">' +
          '<div class="pub-access-row"><span class="pub-url-key">在线访问账号</span><strong>' + esc(creds ? creds.account : '未登录') + '</strong>' +
            '<button type="button" class="link-btn" data-act="pub-change-creds">' + IC.lock + '修改账号 / 密码</button></div>' +
          '<p class="field-hint">固定链接使用这组账号密码登录；修改后会立即用新密钥重新加密并发布 <code>' + SECURE_PATH + '</code>，下次登录请使用新账号与密码。</p>' +
        '</div>'
      : '<div class="pub-access-box">' +
          '<div class="form-section-title">在线访问账号（固定链接登录用）</div>' +
          '<div class="field-row-2">' +
            '<div class="field"><label for="pub-acc">访问账号</label><input type="text" id="pub-acc" value="' + esc(cfg.accessAccount) + '" placeholder="如 admin" autocomplete="off" spellcheck="false"></div>' +
            '<div class="field"><label for="pub-pass">访问密码</label><input type="password" id="pub-pass" value="' + esc(cfg.accessPassword) + '" placeholder="至少 6 位" autocomplete="new-password" spellcheck="false"></div>' +
          '</div>' +
          '<p class="field-hint">打开固定链接时需要输入这组账号与密码才能看到真实家谱；发布时也用它派生密钥加密 <code>' + SECURE_PATH + '</code>（仓库中只存密文）。仅保存在本机浏览器，修改后请重新点击「保存并发布」以重新加密线上数据。</p>' +
        '</div>';

    ctx.openModal(
      '<div class="modal-head"><div class="modal-head-text"><span class="modal-eyebrow">发布设置</span><h2>连接到你的 GitHub 仓库</h2>' +
        '<p class="modal-sub">令牌与访问密码仅保存在本机浏览器（localStorage），只用于调用 api.github.com 写入 <code>' + SECURE_PATH + '</code> 与 <code>' + DATA_PATH + '</code>。</p></div>' +
        '<button type="button" class="icon-btn" data-act="close-modal" aria-label="关闭">' + IC.close + '</button></div>' +
      '<div class="modal-body">' +
        (notice ? '<div class="pub-notice">' + esc(notice) + '</div>' : '') +
        '<div class="field-row-2">' +
          '<div class="field"><label for="pub-owner">仓库所有者（GitHub 用户名）</label><input type="text" id="pub-owner" value="' + esc(cfg.owner) + '" placeholder="如 zhangsan" autocomplete="off" spellcheck="false"></div>' +
          '<div class="field"><label for="pub-repo">仓库名称</label><input type="text" id="pub-repo" value="' + esc(cfg.repo || 'family-tree') + '" placeholder="family-tree" autocomplete="off" spellcheck="false"></div>' +
        '</div>' +
        '<div class="field-row-2">' +
          '<div class="field"><label for="pub-branch">分支</label><input type="text" id="pub-branch" value="' + esc(cfg.branch || 'main') + '" placeholder="main" autocomplete="off" spellcheck="false"></div>' +
          '<div class="field"><label for="pub-file">数据文件（固定）</label><input type="text" id="pub-file" value="' + SECURE_PATH + '  +  ' + DATA_PATH + '" readonly></div>' +
        '</div>' +
        '<div class="field"><label for="pub-token">GitHub 访问令牌（Fine-grained PAT）</label>' +
          '<input type="password" id="pub-token" value="' + esc(cfg.token) + '" placeholder="github_pat_…" autocomplete="off" spellcheck="false">' +
          '<p class="field-hint">创建路径：GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens。Repository access 仅选择该仓库；Permissions → Contents 设为 <strong>Read and write</strong>。令牌只保存在本机浏览器，不会写入仓库，也不会发送给 GitHub 以外的任何服务。公共电脑上使用后请点击「清除令牌」。</p>' +
        '</div>' +
        accessSection +
        '<div class="pub-url-box"><span class="pub-url-key">固定链接（需登录）</span>' +
          '<a id="pub-url-preview" class="pub-link" href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(url || '填写所有者与仓库后自动生成') + '</a>' +
        '</div>' +
        '<div class="pub-actions-inline"><button type="button" class="btn btn-sm" data-act="pub-test-conn">测试连接</button>' +
          '<button type="button" class="btn btn-sm" data-act="pub-enable-pages">启用 GitHub Pages</button>' +
          '<span class="pub-conn" id="pub-conn-result"></span></div>' +
        '<p class="field-hint">首次使用请先「测试连接」确认仓库与令牌可写，再点「启用 GitHub Pages」（需令牌含 Pages 写权限，或在仓库 Settings → Pages 中手动开启）。</p>' +
      '</div>' +
      '<div class="modal-foot">' +
        (cfg.token ? '<button type="button" class="btn btn-danger-soft" data-act="pub-clear-token">清除令牌</button>' : '') +
        '<span class="foot-spacer"></span>' +
        '<button type="button" class="btn btn-ghost" data-act="close-modal">取消</button>' +
        '<button type="button" class="btn btn-primary" data-act="pub-save-settings">保存设置</button>' +
      '</div>'
    , 'modal-publish-settings');
  }

  function readSettingsForm() {
    const g = function (id) { const el = global.document.getElementById(id); return el ? el.value : ''; };
    const prev = readConfig();
    const accEl = global.document.getElementById('pub-acc');
    const passEl = global.document.getElementById('pub-pass');
    return normalizeConfig({
      owner: g('pub-owner'), repo: g('pub-repo'), branch: g('pub-branch'), token: g('pub-token'),
      accessAccount: accEl ? accEl.value : prev.accessAccount,
      accessPassword: passEl ? passEl.value : prev.accessPassword
    });
  }

  function updateUrlPreview() {
    const link = global.document.getElementById('pub-url-preview');
    if (!link) return;
    const cfg = readSettingsForm();
    const url = fixedUrl(cfg);
    link.textContent = url || '填写所有者与仓库后自动生成';
    if (url) link.setAttribute('href', url); else link.removeAttribute('href');
  }

  function saveSettings() {
    if (!ctx) return;
    const cfg = readSettingsForm();
    const errs = validateConfig(cfg, true);
    if (!onlineMode()) errs.push.apply(errs, validateAccess(cfg, { account: cfg.accessAccount, password: cfg.accessPassword }));
    if (errs.length) {
      ctx.toast(errs[0]);
      const focusMap = [
        [/令牌/, 'pub-token'], [/所有者/, 'pub-owner'], [/访问账号/, 'pub-acc'], [/访问密码/, 'pub-pass'], [/仓库名称/, 'pub-repo'], [/分支/, 'pub-branch']
      ];
      for (let i = 0; i < focusMap.length; i++) {
        if (focusMap[i][0].test(errs[0])) {
          const el = global.document.getElementById(focusMap[i][1]);
          if (el) { try { el.focus(); } catch (e) {} }
          break;
        }
      }
      return;
    }
    writeConfig(cfg);
    ctx.closeModal();
    ctx.toast('发布设置已保存到本机');
    Promise.resolve(ctx.refresh()).catch(function () {});
  }

  async function testConnection(el) {
    const out = global.document.getElementById('pub-conn-result');
    const setOut = function (cls, msg) { if (out) { out.className = 'pub-conn ' + cls; out.textContent = msg; } };
    if (!el) return;
    el.disabled = true;
    setOut('', '正在连接 GitHub…');
    try {
      const cfg = readSettingsForm();
      const r = await probe(cfg);
      let msg = '连接成功：' + r.repoFull + (r.isPrivate ? '（私有仓库，Pages 需公开仓库或付费计划）' : '（公开仓库）');
      msg += r.secureFileSha ? ' · 已存在加密数据 ' + SECURE_PATH + '（' + r.secureFileSize + ' 字节）' : ' · 尚未生成 ' + SECURE_PATH;
      msg += r.fileSha ? ' · 已存在 ' + DATA_PATH : ' · 尚未生成 ' + DATA_PATH;
      if (cfg.token && r.canPush === false) msg += ' · 但令牌似乎没有写入权限，请检查 Contents 权限';
      setOut('is-ok', msg);
    } catch (e) {
      setOut('is-error', e && e.message ? e.message : String(e));
    }
    el.disabled = false;
  }

  async function activatePages(el) {
    const out = global.document.getElementById('pub-conn-result');
    const setOut = function (cls, msg) { if (out) { out.className = 'pub-conn ' + cls; out.textContent = msg; } };
    if (el) el.disabled = true;
    setOut('', '正在启用 GitHub Pages…');
    try {
      const cfg = readSettingsForm();
      const r = await enablePages(cfg);
      setOut('is-ok', (r.exists ? 'GitHub Pages 已处于启用状态：' : '已启用 GitHub Pages（分支 ' + cfg.branch + '，目录 /）：') + r.url + (r.exists ? '' : ' · 首次部署约需 1–2 分钟'));
    } catch (e) {
      setOut('is-error', e && e.message ? e.message : String(e));
    }
    if (el) el.disabled = false;
  }

  // ------------------------------------------------------------
  // 保存并发布：确认弹窗
  // ------------------------------------------------------------
  function openPublishFlow() {
    if (!ctx) return;
    const cfg = readConfig();
    const errs = validateConfig(cfg, true);
    if (errs.length) { openSettingsModal(errs.join('；')); return; }
    const creds = currentSecureCreds(cfg);
    if (!creds) {
      openSettingsModal('请先填写在线访问账号与密码（用于登录固定链接与加密保存真实家谱），再点击「保存并发布」。');
      return;
    }
    const accErrs = validateAccess(cfg, creds);
    if (accErrs.length) { openSettingsModal(accErrs.join('；')); return; }

    const state = stateNow();
    if (!state || !(state.persons || []).length) { ctx.toast('本机还没有可发布的成员数据'); return; }
    const built = buildPayload(state, { title: ctx.getTreeTitle ? ctx.getTreeTitle() : '家谱', rootId: ctx.getRootId ? ctx.getRootId() : '' });
    writeJson(PREVIEW_KEY, built.payload);

    const url = fixedUrl(cfg);
    const pubUrl = publishedUrl(cfg);
    const previewText = built.text.length > PREVIEW_CHARS
      ? built.text.slice(0, PREVIEW_CHARS) + '\n…（共 ' + built.text.length + ' 字符，发布时写入完整内容）'
      : built.text;
    const report = built.report;
    const fields = (report.fieldsChanged || []).join('、') || '无';
    const total = state.persons.length + ' 位成员、' + (state.relations || []).length + ' 条关系';

    ctx.openModal(
      '<div class="modal-head"><div class="modal-head-text"><span class="modal-eyebrow">保存并发布</span><h2>加密保存并发布到固定链接？</h2>' +
        '<p class="modal-sub">将先保存本机，再把加密后的完整家谱与脱敏副本写入 GitHub 仓库；固定链接随即更新。</p></div>' +
        '<button type="button" class="icon-btn" data-act="close-modal" aria-label="关闭">' + IC.close + '</button></div>' +
      '<div class="modal-body">' +
        '<div class="pub-status pub-status-compact">' +
          '<div class="pub-row"><span class="pub-key">发布文档</span><span class="pub-val">' + esc(ctx.getTreeTitle ? ctx.getTreeTitle() : '家谱') + ' · 仅发布当前打开的文档；固定链接登录后载入该文档（' + esc(total) + '）</span></div>' +
        '<div class="pub-row"><span class="pub-key">目标仓库</span><span class="pub-val">' + esc(cfg.owner + '/' + cfg.repo) + ' · 分支 ' + esc(cfg.branch) + '</span></div>' +
          '<div class="pub-row"><span class="pub-key">固定链接</span><span class="pub-val"><a class="pub-link" href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(url) + '</a></span></div>' +
          '<div class="pub-row"><span class="pub-key">加密文件</span><span class="pub-val"><code>' + SECURE_PATH + '</code> · 完整家谱 ' + esc(total) + ' · 使用访问账号 <strong>' + esc(creds.account) + '</strong> 派生密钥（AES-GCM-256）</span></div>' +
          '<div class="pub-row"><span class="pub-key">脱敏副本</span><span class="pub-val"><code>' + DATA_PATH + '</code> · ' + esc(fields) + ' · ' + report.personCount + ' 位成员、' + report.relationCount + ' 条关系（公开只读页用）</span></div>' +
        '</div>' +
        '<pre class="code pub-preview-code">' + esc(previewText) + '</pre>' +
        '<div class="pub-warning"><strong>发布后：</strong>真实家谱以 <strong>AES-GCM 密文</strong>保存在 <code>' + SECURE_PATH + '</code>，仓库与公开网站中都看不到明文；任何人打开固定链接只会看到登录界面，必须输入访问账号与密码才能解锁查看并编辑。同时会更新脱敏只读页 <code>' + DATA_PATH + '</code>（仅化名编号、性别与十年段年份，不含照片、生平、备注、地点与精确日期）。</div>' +
        '<div class="pub-error" id="pub-error" hidden></div>' +
        '<label class="check-row confirm-check"><input type="checkbox" id="pub-confirm"><span>我已核对脱敏结果与加密发布说明，确认保存并发布</span></label>' +
      '</div>' +
      '<div class="modal-foot">' +
        '<span class="foot-note">令牌与访问密码仅本机保存 · 仅写入 api.github.com</span>' +
        '<span class="foot-spacer"></span>' +
        '<button type="button" class="btn btn-ghost" data-act="close-modal">取消</button>' +
        '<button type="button" class="btn btn-primary" data-act="pub-do" id="pub-do">' + IC.cloud + '<span>保存并发布</span></button>' +
      '</div>'
    , 'modal-publish-confirm');
  }

  async function doPublish(el) {
    if (!ctx) return;
    const chk = global.document.getElementById('pub-confirm');
    if (!chk || !chk.checked) { ctx.toast('请先勾选确认已完成脱敏核对'); return; }
    if (el.dataset.busy === '1') return;
    const errBox = global.document.getElementById('pub-error');
    const setBusy = function (busy) {
      el.dataset.busy = busy ? '1' : '0';
      el.disabled = busy;
      const label = el.querySelector('span');
      if (label) label.textContent = busy ? '正在加密并发布…' : '保存并发布';
    };
    setBusy(true);
    if (errBox) errBox.hidden = true;
    try {
      saveLocal();
      const cfg = readConfig();
      const creds = currentSecureCreds(cfg);
      const res = await publish(stateNow(), cfg, {
        title: ctx.getTreeTitle ? ctx.getTreeTitle() : '家谱',
        rootId: ctx.getRootId ? ctx.getRootId() : '',
        secure: creds
      });
      await Promise.resolve(ctx.refresh()).catch(function () {});
      openResultModal(res);
    } catch (e) {
      setBusy(false);
      const msg = e && e.message ? e.message : String(e);
      if (errBox) { errBox.hidden = false; errBox.textContent = msg; }
      ctx.toast('发布失败：' + msg);
    }
  }

  function openResultModal(res, extra) {
    if (!ctx) return;
    const o = extra || {};
    const meta = res.meta || {};
    const url = res.url || meta.url || '';
    const pubUrl = res.publicUrl || meta.publicUrl || '';
    const report = res.report || {};
    ctx.openModal(
      '<div class="modal-head"><div class="modal-head-text"><span class="modal-eyebrow">发布成功</span><h2>固定链接已更新</h2>' +
        '<p class="modal-sub">已保存到本机，并上传加密家谱 <code>' + SECURE_PATH + '</code> 与脱敏副本 <code>' + DATA_PATH + '</code> 到 ' + esc((meta.owner || '') + '/' + (meta.repo || '')) + '</p></div>' +
        '<button type="button" class="icon-btn" data-act="close-modal" aria-label="关闭">' + IC.close + '</button></div>' +
      '<div class="modal-body">' +
        (o.credsChanged ? '<div class="pub-notice">访问账号与密码已修改为「<strong>' + esc(o.account || '') + '</strong>」，下次登录固定链接请使用新账号与密码。</div>' : '') +
        '<div class="pub-success"><span class="pub-ok-mark">' + IC.check + '</span>' +
          '<p>加密家谱与脱敏副本已提交到 GitHub' + (meta.commit ? '（提交 <code>' + esc(String(meta.commit).slice(0, 7)) + '</code>）' : '') +
          '。打开固定链接输入访问账号与密码登录，即可看到最新家谱并继续编辑；GitHub Pages 通常在 1–2 分钟内生效。</p></div>' +
        '<div class="pub-url-box"><span class="pub-url-key">固定链接（需登录）</span><a class="pub-link" href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(url) + '</a></div>' +
        (pubUrl ? '<div class="pub-url-box"><span class="pub-url-key">公开脱敏页</span><a class="pub-link pub-link-soft" href="' + esc(pubUrl) + '" target="_blank" rel="noopener">' + esc(pubUrl) + '</a></div>' : '') +
        '<div class="pub-report-line">本次发布：' + (report.personCount != null ? report.personCount : '—') + ' 位成员 · ' + (report.relationCount != null ? report.relationCount : '—') + ' 条关系 · 脱敏字段：' + esc((report.fieldsChanged || []).join('、') || '无') + ' · 访问账号：' + esc(meta.account || '') + ' · ' + esc(fmtTime(meta.at)) + '</div>' +
      '</div>' +
      '<div class="modal-foot">' +
        '<button type="button" class="btn btn-ghost" data-act="pub-copy-result" data-url="' + esc(url) + '">' + IC.copy + '<span>复制链接</span></button>' +
        '<span class="foot-spacer"></span>' +
        '<button type="button" class="btn btn-ghost" data-act="close-modal">完成</button>' +
        '<button type="button" class="btn btn-primary" data-act="pub-open-result" data-url="' + esc(url) + '">' + IC.link + '<span>打开固定链接</span></button>' +
      '</div>'
    , 'modal-publish-result');
  }

  // ------------------------------------------------------------
  // 修改访问账号 / 密码（立即重新加密并发布）
  // ------------------------------------------------------------
  function openChangeCredsModal() {
    if (!ctx) return;
    const creds = currentSecureCreds(readConfig());
    if (!creds) { ctx.toast('当前未处于登录状态，请刷新页面重新登录'); return; }
    const cfg = readConfig();
    const errs = validateConfig(cfg, true);
    if (errs.length) { openSettingsModal('修改访问账号与密码需要先配置 GitHub 令牌，因为会立即重新加密并发布数据。'); return; }
    const state = stateNow();
    if (!state || !(state.persons || []).length) { ctx.toast('还没有可发布的成员数据'); return; }

    ctx.openModal(
      '<div class="modal-head"><div class="modal-head-text"><span class="modal-eyebrow">访问凭据</span><h2>修改访问账号与密码</h2>' +
        '<p class="modal-sub">确认后会立即用新账号与密码重新加密完整家谱，并覆盖仓库中的 <code>' + SECURE_PATH + '</code>（同时更新脱敏副本）。下次登录请使用新账号与密码。</p></div>' +
        '<button type="button" class="icon-btn" data-act="close-modal" aria-label="关闭">' + IC.close + '</button></div>' +
      '<div class="modal-body">' +
        '<div class="field"><label for="pub-new-acc">新访问账号</label><input type="text" id="pub-new-acc" value="' + esc(creds.account) + '" maxlength="40" autocomplete="off" spellcheck="false" placeholder="账号（不含空格）"></div>' +
        '<div class="field-row-2">' +
          '<div class="field"><label for="pub-new-pass">新访问密码</label><input type="password" id="pub-new-pass" autocomplete="new-password" spellcheck="false" placeholder="至少 6 位"></div>' +
          '<div class="field"><label for="pub-new-pass2">确认新密码</label><input type="password" id="pub-new-pass2" autocomplete="new-password" spellcheck="false" placeholder="再次输入新密码"></div>' +
        '</div>' +
        '<p class="field-hint">密码只保存在你的浏览器与记忆中，不会写入仓库；遗忘后无法找回，只能清空仓库中的加密数据后重新发布。</p>' +
        '<div class="pub-error" id="pub-change-error" hidden></div>' +
        '<label class="check-row confirm-check"><input type="checkbox" id="pub-change-confirm"><span>我已牢记新账号与密码，确认立即重新加密并发布</span></label>' +
      '</div>' +
      '<div class="modal-foot">' +
        '<span class="foot-note">当前账号：' + esc(creds.account) + '</span>' +
        '<span class="foot-spacer"></span>' +
        '<button type="button" class="btn btn-ghost" data-act="close-modal">取消</button>' +
        '<button type="button" class="btn btn-primary" data-act="pub-do-change" id="pub-do-change">' + IC.lock + '<span>修改并重新发布</span></button>' +
      '</div>'
    , 'modal-publish-settings');
  }

  async function doChangeCreds(el) {
    if (!ctx) return;
    const errBox = global.document.getElementById('pub-change-error');
    const setErr = function (msg) {
      if (errBox) { errBox.hidden = !msg; errBox.textContent = msg || ''; }
      if (msg) ctx.toast(msg);
    };
    const chk = global.document.getElementById('pub-change-confirm');
    if (!chk || !chk.checked) { setErr('请先勾选确认已牢记新账号与密码'); return; }
    const g = function (id) { const x = global.document.getElementById(id); return x ? x.value : ''; };
    const account = g('pub-new-acc').trim();
    const pwd = g('pub-new-pass');
    const pwd2 = g('pub-new-pass2');
    const errs = validateAccess({}, { account: account, password: pwd });
    if (errs.length) { setErr(errs[0]); return; }
    if (pwd !== pwd2) { setErr('两次输入的新密码不一致'); return; }
    if (el.dataset.busy === '1') return;
    const setBusy = function (busy) {
      el.dataset.busy = busy ? '1' : '0';
      el.disabled = busy;
      const label = el.querySelector('span');
      if (label) label.textContent = busy ? '正在重新加密并发布…' : '修改并重新发布';
    };
    setBusy(true);
    setErr('');
    try {
      saveLocal();
      const seed = stateNow();
      const res = await publish(seed, readConfig(), {
        title: ctx.getTreeTitle ? ctx.getTreeTitle() : '家谱',
        rootId: ctx.getRootId ? ctx.getRootId() : '',
        secure: { account: account, password: pwd }
      });
      if (global.FamilyOnline && global.FamilyOnline.replaceCreds) global.FamilyOnline.replaceCreds(account, pwd);
      await Promise.resolve(ctx.refresh()).catch(function () {});
      openResultModal(res, { credsChanged: true, account: account });
    } catch (e) {
      setBusy(false);
      const msg = e && e.message ? e.message : String(e);
      setErr(msg);
    }
  }

  // ------------------------------------------------------------
  // 动作分发
  // ------------------------------------------------------------
  async function handleAction(act, el) {
    if (!ctx) return;
    switch (act) {
      case 'save-local': {
        const at = saveLocal();
        const docName = ctx.getDocName ? ctx.getDocName() : '';
        await Promise.resolve(ctx.refresh()).catch(function () {});
        ctx.toast('已保存到本机 · ' + fmtTime(at) + (docName ? ' · 文档「' + docName + '」' : ''));
        break;
      }
      case 'save-and-publish':
        openPublishFlow();
        break;
      case 'pub-open-settings':
        openSettingsModal();
        break;
      case 'pub-save-settings':
        saveSettings();
        break;
      case 'pub-test-conn':
        await testConnection(el);
        break;
      case 'pub-enable-pages':
        await activatePages(el);
        break;
      case 'pub-clear-token': {
        const cfg = readConfig();
        cfg.token = '';
        writeConfig(cfg);
        ctx.toast('已清除本机保存的 GitHub 令牌');
        openSettingsModal('令牌已从本机清除，需要发布时请重新填入。');
        break;
      }
      case 'pub-copy-link':
        await copyLink((el && el.dataset.url) || fixedUrl(readConfig()));
        break;
      case 'pub-copy-result':
        await copyLink((el && el.dataset.url) || fixedUrl(readConfig()));
        break;
      case 'pub-open-result':
        openExternal((el && el.dataset.url) || fixedUrl(readConfig()));
        break;
      case 'pub-open-page':
        openExternal('./' + PUBLIC_PAGE);
        break;
      case 'pub-do':
        await doPublish(el);
        break;
      case 'pub-change-creds':
        openChangeCredsModal();
        break;
      case 'pub-do-change':
        await doChangeCreds(el);
        break;
      default:
        break;
    }
  }

  function bindInputListeners() {
    const doc = global.document;
    doc.addEventListener('input', function (ev) {
      const id = ev.target && ev.target.id;
      if (id === 'pub-owner' || id === 'pub-repo' || id === 'pub-branch') updateUrlPreview();
    });
  }

  let listenersBound = false;
  function initUI(c) {
    init(c);
    if (!listenersBound) { listenersBound = true; bindInputListeners(); }
    syncChrome();
  }

  global.FamilyPublishUI = {
    init: initUI,
    panelHtml: panelHtml,
    syncChrome: syncChrome,
    handleAction: handleAction,
    openSettingsModal: openSettingsModal,
    openPublishFlow: openPublishFlow,
    copyLink: copyLink
  };
})(window);
