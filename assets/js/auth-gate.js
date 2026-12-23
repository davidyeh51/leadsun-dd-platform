/**
 * 進金生能源 6692｜決策暨行動方案追蹤平台
 * Google 帳號登入與角色權限核心 (LSDDAuth)
 * 認證方式：Google Identity Services (GIS) ID Token + Supabase signInWithIdToken（免 OAuth Secret）
 * 身分分級：管理者 (admin — David) vs 團隊使用者 (user)
 * 安全原則：前端僅含公開 SUPABASE_URL、Publishable Key 與公開 GOOGLE_CLIENT_ID，全由 Supabase Auth + PostgreSQL RLS 控管
 */
(function (root) {
  'use strict';

  const SB_URL = 'https://cowljafosekwvxithwjd.supabase.co';
  const SB_PUB_KEY = 'sb_publishable_YP57cbbDJSP7-PvBgtKivA_25uDcp5n';
  const GOOGLE_CLIENT_ID = '383996846126-nnif0oek12u5iat0j61tst9hfsulv2t4.apps.googleusercontent.com';

  const ROLE_LABELS = {
    admin: '👑 管理者 (ADMIN)',
    user: '👤 團隊使用者 (USER)',
  };

  let currentRawNonce = '';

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

  async function generateNoncePair() {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    const rawNonce = btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    const encoded = new TextEncoder().encode(rawNonce);
    const hashBuffer = await crypto.subtle.digest('SHA-256', encoded);
    const hashedNonce = Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return { rawNonce, hashedNonce };
  }

  function ensureGisScript() {
    if (document.querySelector('script[src*="accounts.google.com/gsi/client"]')) return;
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.defer = true;
    document.head.appendChild(s);
  }

  const sbClient = window.supabase
    ? window.supabase.createClient(SB_URL, SB_PUB_KEY, {
        auth: {
          storageKey: 'ACME_LSDD_GOOGLE_AUTH_V2',
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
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
    user: null,
    keyLabel: '',
    email: '',
    avatarUrl: '',
    permissions: {
      role: 'user',
      is_owner: false,
      is_admin: false,
      can_edit: true,
      can_approve: false,
    },
    onReadyCallbacks: [],

    onReady(fn) {
      if (this.unlocked) fn(this);
      else this.onReadyCallbacks.push(fn);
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
      this.initGoogleIdentityButton(0);
    },

    async initGoogleIdentityButton(attempt = 0) {
      ensureGisScript();
      const container = document.getElementById('googleSignInContainer');
      const fallbackBtn = document.getElementById('btnGoogleSignIn');
      if (!container) return;

      if (!window.google?.accounts?.id) {
        if (attempt < 40) {
          setTimeout(() => this.initGoogleIdentityButton(attempt + 1), 200);
        } else if (fallbackBtn) {
          fallbackBtn.classList.remove('hidden');
          fallbackBtn.disabled = false;
        }
        return;
      }

      if (fallbackBtn) fallbackBtn.classList.add('hidden');

      try {
        const { rawNonce, hashedNonce } = await generateNoncePair();
        currentRawNonce = rawNonce;

        window.google.accounts.id.initialize({
          client_id: GOOGLE_CLIENT_ID,
          callback: (resp) => this.handleGoogleCredentialResponse(resp),
          nonce: hashedNonce,
          use_fedcm_for_prompt: true,
        });

        container.innerHTML = '';
        window.google.accounts.id.renderButton(container, {
          theme: 'outline',
          size: 'large',
          type: 'standard',
          shape: 'rectangular',
          text: 'signin_with',
          width: 340,
          locale: 'zh_TW',
        });
      } catch (err) {
        console.error('GIS init failed:', err);
        if (fallbackBtn) {
          fallbackBtn.classList.remove('hidden');
          fallbackBtn.disabled = false;
        }
      }
    },

    async handleGoogleCredentialResponse(response) {
      const errBox = document.getElementById('gateErrorMsg');
      const statusHint = document.getElementById('gateCheckingHint');
      if (errBox) errBox.classList.add('hidden');

      if (!response?.credential) {
        this.showGate('未取得 Google 登入憑證，請再試一次。');
        return;
      }

      if (statusHint) {
        statusHint.textContent = '⏳ 正在驗證 Google 身分憑證與角色權限…';
        statusHint.classList.remove('hidden');
      }

      try {
        const { data, error } = await this.sb.auth.signInWithIdToken({
          provider: 'google',
          token: response.credential,
          nonce: currentRawNonce,
        });
        if (error) {
          this.showGate('Google 登入驗證失敗：' + error.message);
          return;
        }
        if (data?.session) {
          await this.completeGoogleUnlock(data.session);
        } else {
          this.showGate('登入後未取得有效工作階段，請再試一次。');
        }
      } catch (err) {
        this.showGate('Google 登入發生錯誤：' + (err.message || '請稍後再試'));
      } finally {
        if (statusHint) statusHint.classList.add('hidden');
      }
    },

    updateUserUI() {
      const roleText = ROLE_LABELS[this.permissions.role] || ROLE_LABELS.user;
      const roleBadge = document.getElementById('navRoleBadge');
      if (roleBadge) {
        roleBadge.textContent = `${roleText} · ${this.keyLabel}`;
      }

      const navProfile = document.getElementById('navUserProfile');
      if (navProfile) {
        const avatarImg = this.avatarUrl
          ? `<img src="${esc(this.avatarUrl)}" alt="" class="w-6 h-6 rounded-full border border-white/30 object-cover">`
          : `<span class="w-6 h-6 rounded-full bg-sky-500 text-navy font-black text-[11px] flex items-center justify-center">${esc((this.keyLabel || 'U').slice(0, 1).toUpperCase())}</span>`;
        const pillCls = this.permissions.is_admin
          ? 'bg-amber-400/20 text-amber-200 border-amber-400/40'
          : 'bg-sky-400/15 text-sky-200 border-sky-400/30';
        navProfile.innerHTML = `
          ${avatarImg}
          <span class="hidden md:inline text-xs font-bold text-white max-w-[140px] truncate">${esc(this.keyLabel)}</span>
          <span class="px-2 py-0.5 rounded-full border text-[10px] font-black ${pillCls}">${this.permissions.is_admin ? '管理者' : '使用者'}</span>
        `;
      }

      document.querySelectorAll('[data-admin-only]').forEach((el) => {
        el.classList.toggle('hidden', !this.permissions.is_admin);
      });
      document.querySelectorAll('[data-edit-only]').forEach((el) => {
        el.classList.toggle('hidden', !this.permissions.can_edit);
      });
    },

    async completeGoogleUnlock(session) {
      if (!this.sb || !session?.user) {
        this.showGate('');
        return false;
      }

      const statusHint = document.getElementById('gateCheckingHint');
      if (statusHint) statusHint.classList.remove('hidden');

      try {
        const { data: profile, error } = await this.sb.rpc('ls_dd_sync_google_user');
        if (error) throw error;
        if (!profile || profile.enabled === false) {
          await this.sb.auth.signOut({ scope: 'local' });
          this.showGate('此 Google 帳號目前已被管理者停用存取權限，請聯繫 David（管理者）協助開通。');
          return false;
        }

        const isAdmin = Boolean(profile.is_admin || profile.role === 'admin');
        this.user = profile;
        this.email = profile.email || session.user.email || '';
        this.keyLabel = profile.display_name || this.email.split('@')[0] || '團隊成員';
        this.avatarUrl = profile.avatar_url || session.user.user_metadata?.avatar_url || '';
        this.permissions = {
          role: isAdmin ? 'admin' : 'user',
          is_owner: isAdmin,
          is_admin: isAdmin,
          can_edit: true,
          can_approve: isAdmin,
        };

        this.unlocked = true;
        document.documentElement.classList.add('ls-unlocked');
        document.getElementById('authGateOverlay')?.classList.add('hidden');
        document.getElementById('protectedAppRoot')?.classList.remove('hidden');

        this.updateUserUI();

        try {
          const { data: cfg } = await this.sb
            .from('ls_dd_portal_config')
            .select('portal_notice')
            .limit(1)
            .maybeSingle();
          const noticeEl = document.getElementById('portalTopNotice');
          if (noticeEl && cfg?.portal_notice) {
            noticeEl.textContent = cfg.portal_notice;
          }
        } catch {}

        while (this.onReadyCallbacks.length) {
          const cb = this.onReadyCallbacks.shift();
          try { await cb(this); } catch (e) { console.error(e); }
        }
        return true;
      } catch (err) {
        console.error('Google auth sync failed:', err);
        this.showGate('驗證 Google 帳號權限失敗：' + (err.message || '請重新登入'));
        return false;
      } finally {
        if (statusHint) statusHint.classList.add('hidden');
      }
    },

    async lockAndLogout() {
      try {
        if (this.sb) await this.sb.auth.signOut({ scope: 'local' });
      } catch {}
      this.unlocked = false;
      this.user = null;
      this.showGate('已安全登出 Google 帳號。');
    },

    async boot() {
      this.bindCommonEvents();
      ensureGisScript();
      if (!this.sb) {
        this.showGate('無法初始化 Supabase 驗證模組。');
        return false;
      }

      const statusHint = document.getElementById('gateCheckingHint');
      if (statusHint) statusHint.classList.remove('hidden');

      try {
        const { data, error } = await this.sb.auth.getSession();
        if (error) throw error;
        if (data?.session) {
          return await this.completeGoogleUnlock(data.session);
        }
        this.showGate('');
        return false;
      } catch (err) {
        this.showGate('讀取登入狀態失敗，請重新使用 Google 帳號登入。');
        return false;
      } finally {
        if (statusHint) statusHint.classList.add('hidden');
      }
    },

    bindCommonEvents() {
      if (this._bound) return;
      this._bound = true;
      document.getElementById('btnGoogleSignIn')?.addEventListener('click', () => {
        const errBox = document.getElementById('gateErrorMsg');
        if (errBox) errBox.classList.add('hidden');
        this.initGoogleIdentityButton(0);
      });
      document.getElementById('btnLockLogout')?.addEventListener('click', () => this.lockAndLogout());

      if (this.sb) {
        this.sb.auth.onAuthStateChange((event, session) => {
          if (event === 'SIGNED_IN' && session && !this.unlocked) {
            this.completeGoogleUnlock(session);
          } else if (event === 'SIGNED_OUT' && this.unlocked) {
            this.unlocked = false;
            this.showGate('登入工作階段已結束，請重新使用 Google 帳號登入。');
          }
        });
      }
    },
  };

  root.LSDDAuth = LSDDAuth;
})(window);
