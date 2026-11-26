/**
 * 進金生能源 6692｜複合光伏專案移交盡職調查・決策暨行動方案追蹤平台
 * 60 天強制輪替網路金鑰門禁與管理核心 (LSDDAuth)
 * 對接 Supabase Edge Function: leadsun-dd-admin
 * 安全原則：前端僅含公開 SUPABASE_URL 與 Publishable Key，絕無私鑰或明文密碼
 */
(function (root) {
  'use strict';

  const SB_URL = 'https://cowljafosekwvxithwjd.supabase.co';
  const SB_PUB_KEY = 'sb_publishable_YP57cbbDJSP7-PvBgtKivA_25uDcp5n';
  const GATE_STORAGE_KEY = 'ACME_LSDD_GATE_TOKEN_V1';

  const ROLE_LABELS = {
    owner: 'OWNER｜事業部總監',
    admin: 'ADMIN｜專案管理主管',
    member: 'MEMBER｜接管盡調團隊',
    viewer: 'VIEWER｜唯讀稽核',
  };

  const esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[c]));

  const twDate = (v) => {
    if (!v) return '—';
    try {
      return new Date(v).toLocaleDateString('zh-TW', {
        timeZone: 'Asia/Taipei',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
    } catch {
      return String(v);
    }
  };

  const twFull = (v) => {
    if (!v) return '—';
    try {
      return new Date(v).toLocaleString('zh-TW', {
        timeZone: 'Asia/Taipei',
        hour12: false,
      });
    } catch {
      return String(v);
    }
  };

  function showToast(msg, isError = false) {
    let el = document.getElementById('lsToast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'lsToast';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.className = 'ls-toast ' + (isError ? 'ls-toast--err' : 'ls-toast--ok');
    el.hidden = false;
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => {
      el.hidden = true;
    }, 4200);
  }

  const sbClient = window.supabase
    ? window.supabase.createClient(SB_URL, SB_PUB_KEY, {
        auth: {
          storageKey: 'ACME_LSDD_SB_AUTH_V1',
          persistSession: true,
          autoRefreshToken: true,
        },
      })
    : null;

  const LSDDAuth = {
    sb: sbClient,
    url: SB_URL,
    pubKey: SB_PUB_KEY,
    esc,
    twDate,
    twFull,
    showToast,
    unlocked: false,
    keyLabel: '',
    department: '',
    permissions: {
      role: 'viewer',
      is_owner: false,
      is_admin: false,
      can_manage_keys: false,
      can_rotate: false,
      can_export: false,
      can_edit: false,
      can_approve: false,
    },
    rotation: null,
    config: {},
    onReadyCallbacks: [],

    onReady(fn) {
      if (this.unlocked) fn(this);
      else this.onReadyCallbacks.push(fn);
    },

    getGateToken() {
      return sessionStorage.getItem(GATE_STORAGE_KEY) || localStorage.getItem(GATE_STORAGE_KEY) || '';
    },

    setGateToken(tok) {
      if (tok) {
        sessionStorage.setItem(GATE_STORAGE_KEY, tok);
        localStorage.setItem(GATE_STORAGE_KEY, tok);
      } else {
        sessionStorage.removeItem(GATE_STORAGE_KEY);
        localStorage.removeItem(GATE_STORAGE_KEY);
      }
    },

    async apiCall(body) {
      const gt = this.getGateToken();
      const headers = {
        'Content-Type': 'application/json',
        apikey: SB_PUB_KEY,
      };
      if (gt) headers['x-ls-gate'] = gt;

      const resp = await fetch(`${SB_URL}/functions/v1/leadsun-dd-admin`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ ...body, gate_token: gt }),
      });
      const data = await resp.json().catch(() => ({ error: '伺服器回應格式異常' }));
      if (!resp.ok) throw new Error(data.error || `驗證錯誤 (HTTP ${resp.status})`);
      return data;
    },

    generateStrongKey(prefix = 'LSDD') {
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      const seg = (n) => {
        const arr = new Uint8Array(n);
        crypto.getRandomValues(arr);
        return Array.from(arr, (x) => chars[x % chars.length]).join('');
      };
      return `${prefix}-${seg(4)}-${seg(4)}`;
    },

    showGate(errMsg = '') {
      this.unlocked = false;
      document.documentElement.classList.remove('ls-unlocked');
      const gateEl = document.getElementById('authGateOverlay');
      const appEl = document.getElementById('protectedAppRoot');
      if (gateEl) gateEl.classList.remove('hidden');
      if (appEl) appEl.classList.add('hidden');

      const errBox = document.getElementById('gateErrorMsg');
      if (errBox) {
        errBox.textContent = errMsg || '';
        errBox.classList.toggle('hidden', !errMsg);
      }
      const inp = document.getElementById('gateAccessKeyInput');
      if (inp) {
        inp.value = '';
        setTimeout(() => inp.focus(), 60);
      }
    },

    updateRotationUI() {
      const rot = this.rotation;
      if (!rot) return;
      const dueStr = twDate(rot.due_at);
      const rotStr = twDate(rot.rotated_at);
      const rem = Number(rot.days_remaining ?? 60);

      const roleBadge = document.getElementById('navRoleBadge');
      if (roleBadge) {
        roleBadge.textContent = `${ROLE_LABELS[this.permissions.role] || this.permissions.role} · ${this.keyLabel}`;
      }

      const cycleText = document.getElementById('navKeyCountdown');
      const cycleBtn = document.getElementById('openRotateKeyModalBtn');
      if (cycleText) {
        cycleText.textContent = rot.is_overdue
          ? `⚠️ 金鑰已逾期`
          : `🔑 60天週期：餘 ${rem} 天（${dueStr} 到期）`;
      }
      if (cycleBtn && rot.should_remind) {
        cycleBtn.classList.add('ring-2', 'ring-amber-400');
      }

      const banner = document.getElementById('rotationRemindBanner');
      const bannerText = document.getElementById('rotationRemindText');
      if (banner && bannerText) {
        if (rot.is_overdue || rot.should_remind) {
          banner.classList.remove('hidden');
          bannerText.innerHTML = rot.is_overdue
            ? `<strong>🚨 60 天金鑰已屆期：</strong>本金鑰自 ${esc(rotStr)} 啟用已滿 60 天，請立即更換新金鑰以維持存取權限。`
            : `<strong>🔔 60 天定期更換金鑰提醒：</strong>目前登入金鑰（<code class="px-1 bg-amber-950/30 rounded">${esc(rot.key_hint)}</code>）將於 <strong>${esc(dueStr)}</strong> 屆滿自動鎖定（剩餘 <strong>${rem} 天</strong>），請提前完成輪替。`;
        } else {
          banner.classList.add('hidden');
        }
      }

      const metaBox = document.getElementById('rotateCurrentKeyMeta');
      if (metaBox) {
        metaBox.innerHTML = `
          <div class="flex justify-between"><span>目前金鑰標籤：</span><strong class="text-slate-900">${esc(rot.label)}（${esc(rot.key_hint)}）</strong></div>
          <div class="flex justify-between"><span>啟用／上次更換日：</span><span>${esc(rotStr)}（已使用 ${rot.days_elapsed} 天）</span></div>
          <div class="flex justify-between"><span>60 天強制到期日：</span><strong class="text-amber-700">${esc(dueStr)}（尚餘 ${rem} 天）</strong></div>
        `;
      }

      document.querySelectorAll('[data-admin-only]').forEach((el) => {
        el.classList.toggle('hidden', !this.permissions.is_admin);
      });
      document.querySelectorAll('[data-edit-only]').forEach((el) => {
        el.classList.toggle('hidden', !this.permissions.can_edit);
      });

      const noticeEl = document.getElementById('portalTopNotice');
      if (noticeEl && this.config?.portal_notice) {
        noticeEl.textContent = this.config.portal_notice;
      }
    },

    async applyUnlockPayload(res) {
      if (this.sb && res.session?.access_token && res.session?.refresh_token) {
        const { error } = await this.sb.auth.setSession({
          access_token: res.session.access_token,
          refresh_token: res.session.refresh_token,
        });
        if (error) console.warn('Supabase RLS session attach warning:', error.message);
      }

      this.unlocked = true;
      this.keyLabel = res.key_label || '授權團隊成員';
      this.department = res.department || '複合光伏事業部';
      this.permissions = { ...this.permissions, ...(res.permissions || {}) };
      this.rotation = res.rotation || null;
      this.config = res.config || {};

      document.documentElement.classList.add('ls-unlocked');
      const gateEl = document.getElementById('authGateOverlay');
      const appEl = document.getElementById('protectedAppRoot');
      if (gateEl) gateEl.classList.add('hidden');
      if (appEl) appEl.classList.remove('hidden');

      this.updateRotationUI();

      while (this.onReadyCallbacks.length) {
        const cb = this.onReadyCallbacks.shift();
        try { await cb(this); } catch (e) { console.error(e); }
      }
    },

    async boot() {
      this.bindCommonEvents();
      const tok = this.getGateToken();
      if (!tok) {
        this.showGate('');
        return false;
      }
      const statusHint = document.getElementById('gateCheckingHint');
      if (statusHint) statusHint.classList.remove('hidden');
      try {
        const res = await this.apiCall({ action: 'gate_status' });
        if (!res.valid) {
          this.setGateToken('');
          this.showGate('存取憑證已逾時或金鑰已換發，請輸入最新 60 天存取金鑰。');
          return false;
        }
        await this.applyUnlockPayload(res);
        return true;
      } catch (err) {
        this.setGateToken('');
        this.showGate('無法驗證既有通行狀態，請重新輸入存取金鑰。');
        return false;
      } finally {
        if (statusHint) statusHint.classList.add('hidden');
      }
    },

    async submitUnlock(e) {
      if (e) e.preventDefault();
      const inp = document.getElementById('gateAccessKeyInput');
      const btn = document.getElementById('gateSubmitBtn');
      const errBox = document.getElementById('gateErrorMsg');
      const rawKey = String(inp?.value || '').trim();
      if (!rawKey) return;

      if (btn) {
        btn.disabled = true;
        btn.textContent = '驗證 60 天金鑰與簽發 RLS 憑證中…';
      }
      if (errBox) errBox.classList.add('hidden');

      try {
        const res = await this.apiCall({ action: 'verify_key', access_key: rawKey });
        this.setGateToken(res.gate_token);
        await this.applyUnlockPayload(res);
        showToast(`解鎖成功：${res.key_label}（60 天效期尚餘 ${res.rotation?.days_remaining ?? 60} 天）`);
      } catch (err) {
        if (errBox) {
          errBox.textContent = err.message || '存取金鑰驗證失敗';
          errBox.classList.remove('hidden');
        }
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = '驗證金鑰並進入平台 →';
        }
      }
    },

    async lockAndLogout() {
      this.setGateToken('');
      try {
        if (this.sb) await this.sb.auth.signOut({ scope: 'local' });
      } catch {}
      this.showGate('已安全鎖定並登出平台。');
    },

    openRotateModal() {
      const m = document.getElementById('rotateKeyModal');
      if (!m) return;
      document.getElementById('rotateKeyForm')?.reset();
      const msg = document.getElementById('rotateKeyFeedback');
      if (msg) { msg.textContent = ''; msg.classList.add('hidden'); }
      this.updateRotationUI();
      m.classList.remove('hidden');
      setTimeout(() => document.getElementById('rotCurrentKey')?.focus(), 50);
    },

    closeRotateModal() {
      document.getElementById('rotateKeyModal')?.classList.add('hidden');
    },

    fillGeneratedRotateKey() {
      const prefix = this.permissions.is_owner ? 'LSDD' : this.permissions.is_admin ? 'ADMN' : 'TEAM';
      const k = this.generateStrongKey(prefix);
      const n1 = document.getElementById('rotNewKey1');
      const n2 = document.getElementById('rotNewKey2');
      if (n1) { n1.type = 'text'; n1.value = k; }
      if (n2) { n2.type = 'text'; n2.value = k; }
    },

    async submitRotateSelf(e) {
      if (e) e.preventDefault();
      const cur = String(document.getElementById('rotCurrentKey')?.value || '').trim();
      const n1 = String(document.getElementById('rotNewKey1')?.value || '').trim();
      const n2 = String(document.getElementById('rotNewKey2')?.value || '').trim();
      const msg = document.getElementById('rotateKeyFeedback');
      const btn = document.getElementById('rotSubmitBtn');

      if (n1 !== n2) {
        if (msg) {
          msg.className = 'p-3 rounded-lg text-xs font-bold bg-red-50 text-red-700 border border-red-200';
          msg.textContent = '兩次輸入的新金鑰不一致，請確認後重試。';
          msg.classList.remove('hidden');
        }
        return;
      }

      if (btn) btn.disabled = true;
      try {
        const res = await this.apiCall({
          action: 'rotate_key',
          current_key: cur,
          new_key: n1,
        });
        this.setGateToken(res.gate_token);
        this.permissions = { ...this.permissions, ...(res.permissions || {}) };
        this.rotation = res.rotation;
        this.updateRotationUI();

        if (msg) {
          msg.className = 'p-3 rounded-lg text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-300 space-y-1';
          msg.innerHTML = `
            <div>✅ 60 天金鑰輪替成功！舊金鑰已立即作廢，新效期至 <strong>${esc(twDate(res.rotation?.due_at))}</strong>。</div>
            <div>請立即複製保存您的新金鑰：<code class="px-2 py-0.5 bg-white border border-emerald-400 rounded text-sm font-mono select-all">${esc(n1)}</code></div>
          `;
          msg.classList.remove('hidden');
        }
        showToast('已完成 60 天金鑰更換並重設計時週期！');
        if (typeof root.__refreshAdminKeyConsole === 'function') root.__refreshAdminKeyConsole();
      } catch (err) {
        if (msg) {
          msg.className = 'p-3 rounded-lg text-xs font-bold bg-red-50 text-red-700 border border-red-200';
          msg.textContent = err.message || '更換金鑰失敗';
          msg.classList.remove('hidden');
        }
      } finally {
        if (btn) btn.disabled = false;
      }
    },

    bindCommonEvents() {
      if (this._bound) return;
      this._bound = true;
      document.getElementById('gateUnlockForm')?.addEventListener('submit', (e) => this.submitUnlock(e));
      document.getElementById('btnLockLogout')?.addEventListener('click', () => this.lockAndLogout());
      document.getElementById('openRotateKeyModalBtn')?.addEventListener('click', () => this.openRotateModal());
      document.getElementById('bannerRotateBtn')?.addEventListener('click', () => this.openRotateModal());
      document.getElementById('closeRotateKeyModalBtn')?.addEventListener('click', () => this.closeRotateModal());
      document.getElementById('btnGenRandomKey')?.addEventListener('click', () => this.fillGeneratedRotateKey());
      document.getElementById('rotateKeyForm')?.addEventListener('submit', (e) => this.submitRotateSelf(e));
    },
  };

  root.LSDDAuth = LSDDAuth;
})(window);
