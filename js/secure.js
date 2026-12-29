(function (global) {
  'use strict';

  // ============================================================
  // 家谱 · 在线加密与登录门
  // 1) FamilySecure：PBKDF2-SHA256 → AES-GCM-256 加解密完整家谱数据
  // 2) FamilyOnline：GitHub Pages 固定链接的登录门（账号 + 密码，记住后可自动登录）
  // 仓库中只保存密文 data/secure.json；未登录无法解码真实内容。
  // ============================================================
  const SECURE_FORMAT = 'family-tree-secure';
  const PAYLOAD_FORMAT = 'family-tree-secure-payload';
  const ITERATIONS = 210000;
  const CRED_KEY = 'ft.online.cred';
  const FILE_CACHE_KEY = 'ft.online.file';
  const REMOTE_URL = './data/secure.json';

  function noop() {}

  function b64(bytes) {
    let bin = '';
    const CHUNK = 0x8000;
    for (let i = 0; i < bytes.length; i += CHUNK) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
    }
    return btoa(bin);
  }
  function unb64(str) {
    const bin = atob(String(str || ''));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function err(code, message) {
    const e = new Error(message);
    e.code = code;
    return e;
  }
  function requireCrypto() {
    if (!global.crypto || !global.crypto.subtle) {
      throw err('unsupported', '当前环境不支持 Web Crypto，无法加密或解密（请使用 https 或 localhost 打开）');
    }
  }

  async function deriveKey(account, password, salt, iterations) {
    const enc = new TextEncoder();
    // 账号参与密钥派生：账号或密码任一错误都会导致解密失败，不需要在仓库中保存账号明文
    const secret = enc.encode(String(account == null ? '' : account).trim() + '\n' + String(password == null ? '' : password));
    const base = await global.crypto.subtle.importKey('raw', secret, 'PBKDF2', false, ['deriveKey']);
    return global.crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: salt, iterations: iterations, hash: 'SHA-256' },
      base,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  function makeStatePayload(state, opts) {
    const o = opts || {};
    const s = state || {};
    return {
      format: PAYLOAD_FORMAT,
      version: 1,
      savedAt: new Date().toISOString(),
      title: String(o.title || '家谱').slice(0, 60),
      rootId: o.rootId || '',
      state: {
        persons: Array.isArray(s.persons) ? s.persons : [],
        relations: Array.isArray(s.relations) ? s.relations : [],
        sources: Array.isArray(s.sources) ? s.sources : [],
        settings: Object.assign({}, s.settings || {})
      }
    };
  }

  async function encryptObject(account, password, payload) {
    requireCrypto();
    const acc = String(account == null ? '' : account).trim();
    const pwd = String(password == null ? '' : password);
    if (!acc) throw err('input', '访问账号不能为空');
    if (pwd.length < 6) throw err('input', '访问密码至少需要 6 位');
    const salt = global.crypto.getRandomValues(new Uint8Array(16));
    const iv = global.crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(acc, pwd, salt, ITERATIONS);
    const plain = new TextEncoder().encode(JSON.stringify(payload));
    const ct = await global.crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, plain);
    return {
      format: SECURE_FORMAT,
      version: 1,
      kdf: { name: 'PBKDF2-SHA256', iterations: ITERATIONS, salt: b64(salt) },
      cipher: { name: 'AES-GCM-256', iv: b64(iv) },
      ciphertext: b64(new Uint8Array(ct)),
      updatedAt: new Date().toISOString()
    };
  }

  async function decryptFile(account, password, file) {
    requireCrypto();
    if (!file || file.format !== SECURE_FORMAT || !file.ciphertext) {
      throw err('bad-format', '加密数据结构不正确');
    }
    let salt, iv, ct;
    try {
      salt = unb64(file.kdf && file.kdf.salt);
      iv = unb64(file.cipher && file.cipher.iv);
      ct = unb64(file.ciphertext);
    } catch (e) {
      throw err('bad-format', '加密数据已损坏');
    }
    const iterations = Math.max(100000, Math.min(1000000, Number(file.kdf && file.kdf.iterations) || ITERATIONS));
    const key = await deriveKey(account, password, salt, iterations);
    let plainBuf;
    try {
      plainBuf = await global.crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv }, key, ct);
    } catch (e) {
      throw err('bad-creds', '账号或密码不正确');
    }
    let obj = null;
    try {
      obj = JSON.parse(new TextDecoder().decode(plainBuf));
    } catch (e) {
      throw err('bad-format', '解密后的数据格式不正确');
    }
    if (!obj || obj.format !== PAYLOAD_FORMAT || !obj.state) {
      throw err('bad-format', '解密后的内容不完整');
    }
    return obj;
  }

  // 将完整家谱状态（含真实姓名、照片、备注等）加密为可直接写入 data/secure.json 的文本
  async function encryptState(account, password, state, opts) {
    const payload = makeStatePayload(state, opts);
    const file = await encryptObject(account, password, payload);
    return { file: file, text: JSON.stringify(file, null, 2), payload: payload };
  }

  const FamilySecure = {
    SECURE_FORMAT: SECURE_FORMAT,
    PAYLOAD_FORMAT: PAYLOAD_FORMAT,
    ITERATIONS: ITERATIONS,
    makeStatePayload: makeStatePayload,
    encryptObject: encryptObject,
    decryptFile: decryptFile,
    encryptState: encryptState,
    b64: b64,
    unb64: unb64
  };
  global.FamilySecure = FamilySecure;

  // ============================================================
  // 登录门（仅在线托管模式启用）
  // ============================================================
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function readJsonRaw(storage, key) {
    try {
      const raw = storage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  function writeJsonRaw(storage, key, val) {
    try { storage.setItem(key, JSON.stringify(val)); } catch (e) { /* ignore */ }
  }
  function removeRaw(storage, key) {
    try { storage.removeItem(key); } catch (e) { /* ignore */ }
  }

  const LOGO_SVG =
    '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<circle cx="16" cy="6" r="3"/><circle cx="7" cy="26" r="3"/><circle cx="25" cy="26" r="3"/>' +
      '<path d="M16 9v6M7 23v-3.5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2V23"/>' +
    '</svg>';

  function brandHtml() {
    return '<div class="gate-brand">' +
      '<span class="gate-mark">' + LOGO_SVG + '</span>' +
      '<span class="gate-brand-text"><strong>家谱</strong><small>家族档案 · 成员专用</small></span>' +
    '</div>';
  }

  function isOnlineMode() {
    const host = global.location.hostname || '';
    if (/(^|\.)github\.io$/i.test(host)) return true;
    try {
      if (new URLSearchParams(global.location.search || '').get('online') === '1') return true;
    } catch (e) { /* ignore */ }
    return /[?&]online=1(&|$)/.test(global.location.search || '');
  }

  let gateEl = null;
  let remoteFile = null;
  let session = null;          // { account, password, remember }
  let bootCtx = null;          // { onUnlocked }
  let busy = false;
  let lastAutoFail = false;

  function $(id) { return global.document.getElementById(id); }

  function setGateError(msg) {
    const box = $('gate-error');
    if (!box) return;
    box.textContent = msg || '';
    box.hidden = !msg;
  }

  function mount(html) {
    const gate = ensureGate();
    gate.innerHTML = html;
    gate.hidden = false;
  }

  function ensureGate() {
    if (gateEl) return gateEl;
    gateEl = global.document.createElement('div');
    gateEl.id = 'online-gate';
    gateEl.className = 'online-gate';
    gateEl.setAttribute('role', 'dialog');
    gateEl.setAttribute('aria-modal', 'true');
    gateEl.setAttribute('aria-label', '成员登录');
    global.document.body.appendChild(gateEl);
    gateEl.addEventListener('submit', onSubmit);
    gateEl.addEventListener('click', onClick);
    gateEl.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' && ev.target && ev.target.id === 'gate-account') {
        ev.preventDefault();
        const p = $('gate-password');
        if (p) p.focus();
      }
    });
    return gateEl;
  }

  function showLoading(text) {
    mount(
      '<div class="gate-card gate-card-center" role="status" aria-live="polite">' + brandHtml() +
        '<div class="gate-loading"><span class="gate-spin" aria-hidden="true"></span><p>' + esc(text || '正在验证访问权限…') + '</p></div>' +
      '</div>'
    );
  }

  function loginHtml(state) {
    const account = state.account || '';
    const remember = state.remember !== false;
    const busyNow = !!state.busy;
    return '<div class="gate-card">' + brandHtml() +
      '<h1 class="gate-title">' + esc(state.title || '成员登录') + '</h1>' +
      '<p class="gate-sub">' + esc(state.sub || '输入访问账号与密码，登录后查看并编辑已发布的家族世系。') + '</p>' +
      '<form id="gate-form" novalidate autocomplete="on">' +
        '<div class="field">' +
          '<label for="gate-account">访问账号</label>' +
          '<input type="text" id="gate-account" name="username" value="' + esc(account) + '" autocomplete="username" autocapitalize="off" spellcheck="false" placeholder="请输入访问账号"' + (busyNow ? ' disabled' : '') + '>' +
        '</div>' +
        '<div class="field">' +
          '<label for="gate-password">访问密码</label>' +
          '<div class="gate-pass">' +
            '<input type="password" id="gate-password" name="password" autocomplete="current-password" placeholder="请输入访问密码"' + (busyNow ? ' disabled' : '') + '>' +
            '<button type="button" class="gate-eye" id="gate-eye" aria-label="显示或隐藏密码" tabindex="-1">显示</button>' +
          '</div>' +
        '</div>' +
        '<label class="check-row gate-remember" for="gate-remember">' +
          '<input type="checkbox" id="gate-remember"' + (remember ? ' checked' : '') + '>' +
          '<span>记住账号与密码，下次自动登录</span>' +
        '</label>' +
        '<div class="gate-error" id="gate-error" role="alert"' + (state.error ? '' : ' hidden') + '>' + esc(state.error || '') + '</div>' +
        '<button type="submit" class="btn btn-primary btn-lg gate-submit" id="gate-submit"' + (busyNow ? ' disabled' : '') + '>' + (busyNow ? '正在验证…' : '登录') + '</button>' +
      '</form>' +
      '<div class="gate-foot">' +
        '<span class="gate-note">家谱内容以密文保存，仅持有访问账号与密码者可解锁查看与编辑。</span>' +
        '<a class="gate-link" href="./published.html">访客只读脱敏页</a>' +
      '</div>' +
    '</div>';
  }

  function showLogin(opts) {
    const o = opts || {};
    mount(loginHtml({ account: o.account || '', error: o.error || '', remember: o.remember !== false }));
    const f = $('gate-account');
    const p = $('gate-password');
    if (f && !f.value) { try { f.focus(); } catch (e) {} }
    else if (p) { try { p.focus(); } catch (e) {} }
  }

  function showMissing() {
    mount(
      '<div class="gate-card gate-card-center">' + brandHtml() +
        '<div class="gate-empty-art">' + LOGO_SVG + '</div>' +
        '<h1 class="gate-title">尚未发布受保护数据</h1>' +
        '<p class="gate-sub">该站点还没有上传加密家谱。请先在家谱应用中登录并点击「保存并发布」，稍候几分钟再打开此页。</p>' +
        '<div class="gate-actions">' +
          '<button type="button" class="btn" id="gate-retry">重新检测</button>' +
          '<a class="btn btn-primary" href="./published.html">查看访客脱敏页</a>' +
        '</div>' +
      '</div>'
    );
  }

  function showLoadError(message) {
    mount(
      '<div class="gate-card gate-card-center">' + brandHtml() +
        '<h1 class="gate-title">暂时无法载入</h1>' +
        '<p class="gate-sub">' + esc(message || '读取加密家谱失败，请检查网络后重试。') + '</p>' +
        '<div class="gate-actions">' +
          '<button type="button" class="btn btn-primary" id="gate-retry">重试</button>' +
          '<a class="gate-link" href="./published.html">访客只读脱敏页</a>' +
        '</div>' +
      '</div>'
    );
  }

  function readStoredCred() {
    let stored = readJsonRaw(global.localStorage, CRED_KEY);
    if (!stored) stored = readJsonRaw(global.sessionStorage, CRED_KEY);
    if (stored && stored.account && stored.password) {
      return { account: String(stored.account), password: String(stored.password), remember: stored.remember !== false };
    }
    return null;
  }
  function persistCred(account, password, remember) {
    removeRaw(global.localStorage, CRED_KEY);
    removeRaw(global.sessionStorage, CRED_KEY);
    const target = remember ? global.localStorage : global.sessionStorage;
    writeJsonRaw(target, CRED_KEY, { account: account, password: password, remember: !!remember });
  }
  function clearStoredCred() {
    removeRaw(global.localStorage, CRED_KEY);
    removeRaw(global.sessionStorage, CRED_KEY);
  }

  async function loadRemote() {
    try {
      const res = await global.fetch(REMOTE_URL + '?t=' + Date.now(), { cache: 'no-store', credentials: 'omit' });
      if (res.status === 404) { remoteFile = null; return 'missing'; }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      if (!data || data.format !== SECURE_FORMAT || !data.ciphertext) throw new Error('加密数据格式不正确');
      remoteFile = data;
      writeJsonRaw(global.localStorage, FILE_CACHE_KEY, data);
      return 'ok';
    } catch (e) {
      // 离线回退：使用上一次成功读取并缓存的密文
      const cached = readJsonRaw(global.localStorage, FILE_CACHE_KEY);
      if (cached && cached.format === SECURE_FORMAT && cached.ciphertext) {
        remoteFile = cached;
        return 'ok';
      }
      throw e;
    }
  }

  async function attempt(account, password, remember, auto) {
    const submit = $('gate-submit');
    const accEl = $('gate-account');
    const pwdEl = $('gate-password');
    setGateError('');
    if (submit) { submit.disabled = true; submit.textContent = auto ? '正在自动登录…' : '正在验证…'; }
    if (accEl) accEl.disabled = true;
    if (pwdEl) pwdEl.disabled = true;
    try {
      if (!remoteFile) {
        const st = await loadRemote();
        if (st === 'missing') { showMissing(); return false; }
      }
      const payload = await decryptFile(account, password, remoteFile);
      persistCred(account, password, remember);
      session = { account: account, password: password, remember: !!remember };
      if (bootCtx && typeof bootCtx.onUnlocked === 'function') {
        await bootCtx.onUnlocked(payload, session);
      }
      if (gateEl) gateEl.hidden = true;
      global.document.body.classList.remove('is-gated');
      decorateOnUnlock(account);
      try { global.dispatchEvent(new global.CustomEvent('family:unlocked', { detail: { account: account } })); } catch (e) { /* ignore */ }
      return true;
    } catch (e) {
      if (auto) clearStoredCred();
      if (auto) return false;
      if (submit) { submit.disabled = false; submit.textContent = '登录'; }
      if (accEl) accEl.disabled = false;
      if (pwdEl) pwdEl.disabled = false;
      const code = e && e.code;
      let msg;
      if (code === 'bad-creds') msg = '账号或密码不正确，请重新输入';
      else if (code === 'unsupported') msg = e.message;
      else if (code === 'bad-format') msg = '线上加密数据格式不正确，请重新发布';
      else msg = '登录失败：' + (e && e.message ? e.message : '未知错误');
      setGateError(msg);
      return false;
    }
  }

  async function onSubmit(ev) {
    if (!ev.target || ev.target.id !== 'gate-form') return;
    ev.preventDefault();
    if (busy) return;
    const accEl = $('gate-account');
    const pwdEl = $('gate-password');
    const remEl = $('gate-remember');
    const account = accEl ? accEl.value.trim() : '';
    const password = pwdEl ? pwdEl.value : '';
    const remember = remEl ? remEl.checked : true;
    if (!account || !password) {
      setGateError('请输入访问账号与密码');
      if (!account && accEl) { try { accEl.focus(); } catch (e) {} }
      else if (pwdEl) { try { pwdEl.focus(); } catch (e) {} }
      return;
    }
    busy = true;
    try { await attempt(account, password, remember, false); } finally { busy = false; }
  }

  function onClick(ev) {
    const t = ev.target;
    if (!t || !t.closest) return;
    if (t.closest('#gate-eye')) {
      const pwd = $('gate-password');
      const eye = $('gate-eye');
      if (!pwd) return;
      const show = pwd.type === 'password';
      pwd.type = show ? 'text' : 'password';
      if (eye) { eye.textContent = show ? '隐藏' : '显示'; eye.setAttribute('aria-label', show ? '隐藏密码' : '显示密码'); }
      try { pwd.focus(); } catch (e) {}
      return;
    }
    if (t.closest('#gate-retry')) {
      remoteFile = null;
      recheck();
    }
  }

  async function recheck() {
    showLoading('正在重新读取加密家谱…');
    let status;
    try { status = await loadRemote(); }
    catch (e) { showLoadError('读取加密家谱失败：' + (e && e.message ? e.message : '网络不可用')); return; }
    if (status === 'missing') { showMissing(); return; }
    const stored = readStoredCred();
    if (stored) {
      showLoading('正在自动登录…');
      const ok = await attempt(stored.account, stored.password, stored.remember, true);
      if (ok) return;
      showLogin({ account: stored.account, remember: true, error: '已保存的登录信息无法解锁，请重新输入账号与密码' });
      return;
    }
    showLogin({ account: '', remember: true });
  }

  function decorateOnUnlock(account) {
    const doc = global.document;
    const card = doc.querySelector('.privacy-card');
    if (card) {
      card.innerHTML =
        '<div class="privacy-head"><span class="privacy-dot"></span>在线已解锁 · 密文同步</div>' +
        '<p>当前显示的是已发布的真实家谱。修改后点击「保存并发布」上传；发布内容以 <strong>AES-GCM 密文</strong>保存在仓库中。</p>' +
        '<button type="button" class="btn btn-sm privacy-logout" data-act="online-logout">退出登录</button>';
    }
    const foot = doc.querySelector('.side-foot');
    if (foot) foot.textContent = '已登录：' + account + ' · 令牌仅存本机';
    doc.title = '家谱 · 在线编辑';
  }

  async function boot(ctx) {
    bootCtx = ctx || {};
    if (!isOnlineMode()) return false;
    global.document.body.classList.add('is-gated');
    showLoading('正在载入加密家谱…');
    await recheck();
    return true;
  }

  function getCreds() {
    if (!session) return null;
    return { account: session.account, password: session.password, remember: !!session.remember };
  }

  function replaceCreds(account, password, remember) {
    const acc = String(account == null ? '' : account).trim();
    const pwd = String(password == null ? '' : password);
    const rem = remember == null ? (session ? !!session.remember : true) : !!remember;
    session = { account: acc, password: pwd, remember: rem };
    persistCred(acc, pwd, rem);
    decorateOnUnlock(acc);
    return { account: acc, password: pwd, remember: rem };
  }

  function logout() {
    clearStoredCred();
    session = null;
    try { global.location.reload(); } catch (e) { /* ignore */ }
  }

  global.FamilyOnline = {
    CRED_KEY: CRED_KEY,
    REMOTE_URL: REMOTE_URL,
    isOnlineMode: isOnlineMode,
    boot: boot,
    getCreds: getCreds,
    replaceCreds: replaceCreds,
    logout: logout
  };
})(window);
