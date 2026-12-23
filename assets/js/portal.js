(function () {
  'use strict';

  const auth = window.LSDDAuth;
  const esc = auth.esc;
  const PROJECT_SLUG = 'tainan-leadsun-20mw';

  let hubData = null;
  let staticSearchIndex = [];
  let meetingsList = [];
  let gatesMap = {};
  let actionsList = [];
  let questionsList = [];
  let notesList = [];
  let activeStageFilter = 'all';

  // Google Maps Spatial Audit state
  let gmap = null;
  let gHybridLayer = null;
  let gStreetLayer = null;
  let nlscCadastreLayer = null;
  let cadastreOn = true;
  let mapOverlayGroup = null;
  let mapLineGroup = null;
  let lotMarkers = {};
  let lmMarkers = {};
  let activeMapFilter = 'all';

  // ==================== BOOT AFTER 60-DAY KEY UNLOCK ====================
  async function startPortal() {
    try {
      const [hRes, sRes] = await Promise.all([
        fetch('data/hub.json'),
        fetch('data/search-index.json'),
      ]);
      hubData = await hRes.json();
      staticSearchIndex = await sRes.json();
    } catch (e) {
      console.error('載入基礎資料失敗:', e);
      return;
    }

    meetingsList = [...(hubData.meetings || [])];
    renderKPIs();
    renderQuickSlides();
    initGoogleAuditMap();
    renderParcels('all');
    runSimulator();

    await syncAllFromSupabase();
    bindPortalEvents();

    if (auth.permissions.is_admin) {
      loadAdminUserConsole();
    }
  }

  // ==================== SUPABASE DATA SYNC ====================
  async function syncAllFromSupabase() {
    const sb = auth.sb;
    const syncBadge = document.getElementById('dbSyncBadge');
    if (!sb) return;

    try {
      const [gRes, aRes, qRes, nRes, mRes] = await Promise.all([
        sb.from('ls_dd_gates').select('*').eq('project_slug', PROJECT_SLUG),
        sb.from('ls_dd_actions').select('*').eq('project_slug', PROJECT_SLUG).order('sort_order', { ascending: true }),
        sb.from('ls_dd_questions').select('*').eq('project_slug', PROJECT_SLUG).order('q_no', { ascending: true }),
        sb.from('ls_dd_notes').select('*').eq('project_slug', PROJECT_SLUG).order('created_at', { ascending: false }),
        sb.from('ls_dd_meetings').select('*').order('sort_order', { ascending: true }),
      ]);

      if (!gRes.error && gRes.data) {
        gatesMap = {};
        gRes.data.forEach((r) => { gatesMap[r.gate_key] = r; });
      }
      if (!aRes.error && aRes.data) {
        actionsList = aRes.data;
      }
      if (!qRes.error && qRes.data) {
        questionsList = qRes.data;
      }
      if (!nRes.error && nRes.data) {
        notesList = nRes.data;
      }
      if (!mRes.error && mRes.data && mRes.data.length) {
        meetingsList = mRes.data;
      }

      if (syncBadge) {
        const roleTag = auth.permissions.is_admin ? '管理者' : '使用者';
        syncBadge.innerHTML = `<span class="w-2 h-2 rounded-full bg-emerald-500"></span><span>Supabase RLS 即時同步（${esc(auth.keyLabel)} · ${roleTag}）</span>`;
      }
    } catch (err) {
      console.warn('Supabase sync fallback:', err);
    }

    renderMeetings(activeStageFilter);
    renderGates();
    renderActions();
    renderQuestions();
    renderNotes();
  }

  // ==================== 1. KPI & MEETINGS HUB ====================
  function renderKPIs() {
    const el = document.getElementById('kpiStrip');
    if (!el || !hubData) return;
    const toneMap = {
      danger: 'border-red-400/50 bg-red-950/35 text-red-200',
      warning: 'border-amber-400/50 bg-amber-950/35 text-amber-200',
      success: 'border-emerald-400/50 bg-emerald-950/35 text-emerald-200',
      navy: 'border-white/15 bg-white/5 text-sky-200',
    };
    el.innerHTML = hubData.kpis
      .map((k) => {
        const cls = toneMap[k.tone] || toneMap.navy;
        return `<div class="rounded-xl border p-3.5 backdrop-blur-sm ${cls}">
          <div class="text-[11px] font-bold opacity-90">${esc(k.label)}</div>
          <div class="text-xl font-black text-white mt-0.5">${esc(k.value)}</div>
          <div class="text-[10.5px] opacity-85 mt-0.5 leading-snug">${esc(k.sub)}</div>
        </div>`;
      })
      .join('');
  }

  function renderMeetings(stage = 'all') {
    const grid = document.getElementById('meetingsGrid');
    if (!grid) return;
    const filtered = stage === 'all' ? meetingsList : meetingsList.filter((m) => m.stage === stage);

    grid.innerHTML = filtered
      .map((m) => {
        const isReady = m.status === 'ready' && Boolean(m.deck_url);
        const highlights = Array.isArray(m.highlights) ? m.highlights : [];
        const tags = Array.isArray(m.tags) ? m.tags : [];
        return `
        <article class="bg-white rounded-2xl border ${isReady ? 'border-royal/45 shadow-md ring-1 ring-electric/25' : 'border-slate-200 border-dashed'} p-5 flex flex-col justify-between gap-4 transition hover:shadow-lg">
          <div class="space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <span class="px-2.5 py-0.5 rounded-md text-xs font-black ${isReady ? 'bg-navy text-sky-300' : 'bg-slate-200 text-slate-700'}">${esc(m.id)}</span>
                <span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700">${esc(m.stage)}</span>
                <span class="text-xs text-slate-400 font-medium">${esc(m.meeting_date)}</span>
              </div>
              <span class="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${isReady ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-500'}">${esc(m.verdict)}</span>
            </div>
            <div>
              <h3 class="text-base sm:text-lg font-black text-navy leading-snug">${esc(m.title)}</h3>
              <p class="text-xs text-slate-500 mt-1 leading-relaxed">${esc(m.subtitle || '')}</p>
            </div>
            <ul class="space-y-1.5 text-xs text-slate-700">
              ${highlights.map((h) => `<li class="flex gap-2"><span class="text-electric font-black">▸</span><span>${esc(h)}</span></li>`).join('')}
            </ul>
            <div class="flex flex-wrap gap-1.5 pt-1">
              ${tags.map((t) => `<span class="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[11px] font-semibold">#${esc(t)}</span>`).join('')}
            </div>
          </div>

          <div class="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
            <div class="text-xs text-slate-500 font-bold">
              ${isReady ? `⏱ ${esc(m.duration)} · ${m.slide_count || 16} 頁 · ${m.svg_count || 13} 張重繪 SVG` : `📌 預留擴充槽位（可隨時掛載新會議簡報）`}
            </div>
            ${
              isReady
                ? `<a href="${esc(m.deck_url)}" class="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-navy hover:bg-royal text-white text-xs font-black transition shadow-sm">開啟簡報 →</a>`
                : `<a href="docs/EXPANSION.md" target="_blank" class="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition">擴充規範</a>`
            }
          </div>
        </article>`;
      })
      .join('');
  }

  function renderQuickSlides() {
    const renderList = (containerId, meetingId) => {
      const el = document.getElementById(containerId);
      if (!el) return;
      const slides = staticSearchIndex.filter((s) => s.type === 'slide' && s.meetingId === meetingId);
      el.innerHTML = slides
        .map(
          (s) => `
        <a href="${esc(s.url)}" class="group p-2.5 rounded-xl border border-slate-200 hover:border-electric hover:bg-sky-50/70 transition flex flex-col gap-1">
          <div class="flex items-center justify-between">
            <span class="text-[10px] font-black text-royal">第 ${String(s.slideNo).padStart(2, '0')} 頁</span>
            <span class="text-[10px] text-slate-400 truncate max-w-[115px]">${esc(s.section)}</span>
          </div>
          <div class="text-xs font-bold text-navy group-hover:text-royal line-clamp-2 leading-snug">${esc(s.title)}</div>
        </a>`
        )
        .join('');
    };
    renderList('m02QuickSlides', 'M02');
    renderList('m01QuickSlides', 'M01');
  }

  // ==================== 2. GLOBAL INSTANT KEYWORD SEARCH ====================
  function buildCombinedSearchCorpus() {
    const dynamicActions = actionsList.map((a) => ({
      type: 'action',
      meetingId: a.priority,
      slideNo: a.slide_no || 15,
      section: `行動追蹤 · ${a.category}`,
      archetype: `${a.action_key}｜${a.completed ? '已完成' : '追蹤中'}`,
      title: `[${a.action_key}] ${a.title}`,
      snippet: `${a.description || ''}｜條款：${a.clause_ref || '—'}｜敞口：${a.exposure_ntd || '—'}｜負責：${a.assignee || '待指派'}｜備註：${a.evidence_note || '無'}`,
      keywords: [a.action_key, a.priority, a.category, a.assignee || '', a.clause_ref || ''],
      url: `#action-row-${a.action_key}`,
    }));

    const dynamicNotes = notesList.map((n) => ({
      type: 'note',
      meetingId: n.meeting_id || '稽核',
      slideNo: n.slide_no || 1,
      section: `稽核日誌 · ${n.category}`,
      archetype: n.author_label || '團隊紀錄',
      title: n.title,
      snippet: n.content,
      keywords: [n.category, n.severity],
      url: `#note-card-${n.id}`,
    }));

    const dynamicQuestions = questionsList.map((q) => ({
      type: 'question',
      meetingId: `Q${q.q_no}`,
      slideNo: 10,
      section: `20 題文件查證 · 問${q.ask_target}`,
      archetype: `${q.status}`,
      title: `[Q${q.q_no}] ${q.question}`,
      snippet: `必附佐證：${q.required_evidence}｜進度回覆：${q.reply_note || '尚無'}`,
      keywords: [`Q${q.q_no}`, q.ask_target, q.status, '20題', '文件查證'],
      url: `#question-row-${q.q_no}`,
    }));

    const dynamicMeetings = meetingsList
      .filter((m) => m.id !== 'M01' && m.id !== 'M02')
      .map((m) => ({
        type: 'meeting',
        meetingId: m.id,
        slideNo: 1,
        section: m.stage,
        archetype: m.verdict,
        title: `${m.id}｜${m.title}`,
        snippet: `${m.subtitle} ${(m.highlights || []).join('；')}`,
        keywords: m.tags || [],
        url: m.deck_url || '#meetings-section',
      }));

    return [...staticSearchIndex, ...dynamicActions, ...dynamicQuestions, ...dynamicNotes, ...dynamicMeetings];
  }

  function highlightTokens(str, tokens) {
    let safe = esc(str);
    tokens.forEach((t) => {
      const re = new RegExp(`(${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
      safe = safe.replace(re, '<mark>$1</mark>');
    });
    return safe;
  }

  function executeSearch(rawQuery) {
    const q = rawQuery.trim().toLowerCase();
    if (!q) return [];
    const tokens = q.split(/\s+/).filter(Boolean);
    const corpus = buildCombinedSearchCorpus();
    return corpus.filter((item) => {
      const hay = [
        item.title,
        item.section,
        item.archetype,
        item.snippet,
        ...(item.keywords || []),
      ]
        .join(' ')
        .toLowerCase();
      return tokens.every((t) => hay.includes(t));
    });
  }

  function renderSearchHits(container, rawQuery, onChosen) {
    const tokens = rawQuery.trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) {
      container.innerHTML = '';
      return 0;
    }
    const hits = executeSearch(rawQuery);
    if (!hits.length) {
      container.innerHTML = `<div class="col-span-2 p-6 text-center text-xs text-slate-500">查無「${esc(rawQuery)}」相符項目，請嘗試「2027/01/08」、「六成排水」、「SUS316」、「模組」、「0.8316」或「星崴」。</div>`;
      return 0;
    }

    const badgeStyle = {
      slide: 'bg-sky-100 text-royal',
      parcel: 'bg-emerald-100 text-emerald-800',
      map: 'bg-emerald-100 text-emerald-800',
      action: 'bg-amber-100 text-amber-900',
      question: 'bg-orange-100 text-orange-900',
      note: 'bg-purple-100 text-purple-900',
      meeting: 'bg-slate-200 text-navy',
    };

    container.innerHTML = hits
      .map((h) => {
        const bCls = badgeStyle[h.type] || badgeStyle.slide;
        const label =
          h.type === 'slide'
            ? `📑 ${esc(h.meetingId)} 第 ${h.slideNo} 頁`
            : h.type === 'map' || h.type === 'parcel'
            ? `🗺️ Google 地圖定位`
            : h.type === 'action'
            ? `✅ ${esc(h.meetingId)} 行動方案`
            : h.type === 'question'
            ? `📋 ${esc(h.meetingId)} 文件查證`
            : h.type === 'note'
            ? `📝 稽核日誌`
            : `📂 會議簡報`;

        return `<div class="search-hit-card p-3.5 rounded-xl border border-slate-200 hover:border-electric hover:bg-sky-50/50 cursor-pointer transition bg-white" data-target-url="${esc(h.url)}">
          <div class="flex items-center justify-between gap-2 mb-1">
            <span class="px-2 py-0.5 rounded text-[10px] font-extrabold ${bCls}">${label}</span>
            <span class="text-[10px] text-slate-400 font-bold truncate">${esc(h.archetype)}</span>
          </div>
          <div class="text-xs sm:text-sm font-black text-navy leading-snug">${highlightTokens(h.title, tokens)}</div>
          <p class="text-xs text-slate-600 mt-1 line-clamp-2 leading-relaxed">${highlightTokens(h.snippet, tokens)}</p>
        </div>`;
      })
      .join('');

    container.querySelectorAll('.search-hit-card').forEach((card) => {
      card.addEventListener('click', () => {
        const url = card.dataset.targetUrl;
        if (onChosen) onChosen();
        if (url.startsWith('#map-section|')) {
          const target = url.split('|')[1];
          document.getElementById('map-section')?.scrollIntoView({ behavior: 'smooth' });
          setTimeout(() => focusGoogleMapTarget(target), 300);
        } else if (url.startsWith('#land-section|')) {
          const lot = url.split('|')[1];
          renderParcels('all');
          document.getElementById('land-section')?.scrollIntoView({ behavior: 'smooth' });
          setTimeout(() => {
            const row = document.querySelector(`[data-lot-row="${lot}"]`);
            if (row) {
              row.classList.add('ring-2', 'ring-electric', 'bg-sky-50');
              row.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
          }, 300);
        } else if (url.startsWith('#action-row-')) {
          switchTrackerTab('actions');
          document.getElementById('tracker-section')?.scrollIntoView({ behavior: 'smooth' });
          setTimeout(() => {
            const el = document.querySelector(url);
            if (el) {
              el.classList.add('ring-2', 'ring-electric');
              el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
          }, 250);
        } else if (url.startsWith('#question-row-')) {
          switchTrackerTab('questions');
          document.getElementById('tracker-section')?.scrollIntoView({ behavior: 'smooth' });
          setTimeout(() => {
            const el = document.querySelector(url);
            if (el) {
              el.classList.add('ring-2', 'ring-amber-500');
              el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
          }, 250);
        } else if (url.startsWith('#note-card-')) {
          switchTrackerTab('notes');
          document.getElementById('tracker-section')?.scrollIntoView({ behavior: 'smooth' });
        } else {
          window.location.href = url;
        }
      });
    });

    return hits.length;
  }

  // ==================== 3. GATES, ACTIONS & NOTES (SUPABASE CRUD) ====================
  function switchTrackerTab(tabId) {
    document.querySelectorAll('.tracker-tab').forEach((t) => {
      const active = t.dataset.tab === tabId;
      t.classList.toggle('border-navy', active);
      t.classList.toggle('text-navy', active);
      t.classList.toggle('font-black', active);
      t.classList.toggle('border-transparent', !active);
      t.classList.toggle('text-slate-500', !active && t.dataset.tab !== 'users');
    });
    document.querySelectorAll('.tracker-panel').forEach((p) => p.classList.add('hidden'));
    document.getElementById(`panel-${tabId}`)?.classList.remove('hidden');
    if (tabId === 'users' && auth.permissions.is_admin) {
      loadAdminUserConsole();
    }
  }

  function renderGates() {
    const el = document.getElementById('gatesContainer');
    if (!el || !hubData) return;

    const stColors = {
      pending: 'border-slate-300 bg-slate-50',
      go: 'border-emerald-500 bg-emerald-50/40',
      conditional: 'border-amber-400 bg-amber-50/40',
      hold: 'border-red-400 bg-red-50/40',
      stop_loss: 'border-red-700 bg-red-100/50',
    };

    el.innerHTML = hubData.gates
      .map((g) => {
        const rec = gatesMap[g.key] || {
          status: g.defaultStatus,
          owner_name: '',
          cut_off_verdict: '',
          evidence_note: '',
        };
        const canEdit = auth.permissions.is_admin;
        return `
        <div class="rounded-2xl border-2 p-4 flex flex-col justify-between gap-3 ${stColors[rec.status] || stColors.conditional}">
          <div class="space-y-2">
            <div class="flex items-center justify-between gap-2">
              <span class="text-sm font-black text-navy">${esc(g.number)}｜${esc(g.title)}</span>
              <span class="text-[10.5px] font-bold px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-600">${esc(g.citation)}</span>
            </div>
            <p class="text-xs text-slate-700 leading-relaxed">${esc(g.requirement)}</p>
            <div class="text-[11px] text-red-800 bg-red-50 border-l-3 border-red-500 p-2 rounded">
              <strong>失守後果：</strong>${esc(g.consequence)}
            </div>
          </div>

          <div class="space-y-2 pt-2.5 border-t border-slate-200/80 text-xs">
            <div class="grid grid-cols-2 gap-2">
              <select data-gate-st="${esc(g.key)}" ${canEdit ? '' : 'disabled'} class="px-2.5 py-1.5 rounded-lg border border-slate-300 font-extrabold bg-white">
                <option value="conditional" ${rec.status === 'conditional' ? 'selected' : ''}>⚠️ 附條件列管</option>
                <option value="hold" ${rec.status === 'hold' ? 'selected' : ''}>🛑 凍結暫緩</option>
                <option value="go" ${rec.status === 'go' ? 'selected' : ''}>✅ 通過放行 (Go)</option>
                <option value="stop_loss" ${rec.status === 'stop_loss' ? 'selected' : ''}>🚨 啟動第23/25條退場</option>
                <option value="pending" ${rec.status === 'pending' ? 'selected' : ''}>⏳ 待查核</option>
              </select>
              <input data-gate-own="${esc(g.key)}" ${canEdit ? '' : 'disabled'} type="text" value="${esc(rec.owner_name)}" placeholder="主責組別／人員" class="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white">
            </div>
            <input data-gate-verdict="${esc(g.key)}" ${canEdit ? '' : 'disabled'} type="text" value="${esc(rec.cut_off_verdict)}" placeholder="總監移交切點裁示..." class="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold">
            <textarea data-gate-note="${esc(g.key)}" ${canEdit ? '' : 'disabled'} rows="2" placeholder="查核進度與公文單據佐證..." class="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white">${esc(rec.evidence_note)}</textarea>
            ${
              canEdit
                ? `<button data-save-gate="${esc(g.key)}" class="w-full py-2 rounded-xl bg-navy hover:bg-royal text-white font-extrabold transition">儲存閘門裁示至雲端</button>`
                : ''
            }
          </div>
        </div>`;
      })
      .join('');

    el.querySelectorAll('[data-save-gate]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const key = btn.dataset.saveGate;
        const payload = {
          project_slug: PROJECT_SLUG,
          gate_key: key,
          status: el.querySelector(`[data-gate-st="${key}"]`).value,
          owner_name: el.querySelector(`[data-gate-own="${key}"]`).value.trim(),
          cut_off_verdict: el.querySelector(`[data-gate-verdict="${key}"]`).value.trim(),
          evidence_note: el.querySelector(`[data-gate-note="${key}"]`).value.trim(),
          updated_by_label: auth.keyLabel,
        };
        btn.disabled = true;
        const { error } = await auth.sb.from('ls_dd_gates').upsert(payload, { onConflict: 'project_slug,gate_key' });
        btn.disabled = false;
        if (error) {
          auth.showToast('儲存失敗：' + error.message, true);
        } else {
          gatesMap[key] = payload;
          renderGates();
          auth.showToast(`已同步更新 ${key} 閘門決議！`);
        }
      });
    });
  }

  function renderActions() {
    const container = document.getElementById('actionsContainer');
    if (!container) return;

    const total = actionsList.length || 1;
    const doneCount = actionsList.filter((a) => a.completed || a.status === 'done').length;
    const p0All = actionsList.filter((a) => a.priority === 'P0');
    const p0Done = p0All.filter((a) => a.completed || a.status === 'done').length;
    const pct = Math.round((doneCount / total) * 100);

    document.getElementById('actionCountChip').textContent = `${doneCount}/${actionsList.length}`;
    document.getElementById('actionProgressLabel').textContent = `${pct}%（已完成 ${doneCount} / ${actionsList.length} 項）`;
    document.getElementById('actionProgressBar').style.width = `${pct}%`;
    document.getElementById('p0AlertSummary').textContent =
      `🚨 P0 緊急止血進度：已完成 ${p0Done} / ${p0All.length} 項（12/28 第二次展延函 ➔ 1/15 分包曝險 ➔ 1/29 停損日）`;

    const priFilter = document.getElementById('filterActionPriority')?.value || 'all';
    const stFilter = document.getElementById('filterActionStatus')?.value || 'all';

    const visible = actionsList.filter((a) => {
      if (priFilter !== 'all' && a.priority !== priFilter) return false;
      const isDone = a.completed || a.status === 'done';
      if (stFilter === 'open' && isDone) return false;
      if (stFilter === 'done' && !isDone) return false;
      if (stFilter === 'blocked' && a.status !== 'blocked') return false;
      return true;
    });

    if (!visible.length) {
      container.innerHTML = '<div class="p-6 text-center text-xs text-slate-400 border border-dashed rounded-xl">目前篩選條件下無符合之行動方案。</div>';
      return;
    }

    const pBadge = {
      P0: 'bg-red-600 text-white',
      P1: 'bg-amber-500 text-navy',
      P2: 'bg-navy text-sky-300',
    };

    const canEdit = auth.permissions.can_edit;

    container.innerHTML = visible
      .map((a) => {
        const isDone = a.completed || a.status === 'done';
        return `
        <div id="action-row-${esc(a.action_key)}" class="rounded-xl border ${isDone ? 'bg-emerald-50/50 border-emerald-300' : a.priority === 'P0' ? 'bg-white border-red-200 shadow-sm' : 'bg-white border-slate-200'} p-4 space-y-2.5 transition">
          <div class="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
            <label class="flex items-start gap-3 cursor-pointer flex-1">
              <input type="checkbox" data-act-cb="${esc(a.action_key)}" ${isDone ? 'checked' : ''} ${canEdit ? '' : 'disabled'} class="mt-1 w-4 h-4 rounded accent-navy">
              <div class="space-y-1 flex-1">
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="px-2 py-0.5 rounded text-[10px] font-black ${pBadge[a.priority] || pBadge.P1}">${esc(a.priority)}</span>
                  <span class="font-mono text-xs font-extrabold text-royal">${esc(a.action_key)}</span>
                  <span class="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-bold">${esc(a.category)}</span>
                  ${a.clause_ref ? `<span class="text-[11px] text-slate-500 font-semibold">📜 ${esc(a.clause_ref)}</span>` : ''}
                  ${a.exposure_ntd ? `<span class="px-2 py-0.5 rounded bg-red-50 text-red-700 border border-red-200 text-[10.5px] font-extrabold">💰 ${esc(a.exposure_ntd)}</span>` : ''}
                </div>
                <div class="text-sm font-black ${isDone ? 'line-through text-slate-400' : 'text-navy'}">${esc(a.title)}</div>
                <p class="text-xs text-slate-600 leading-relaxed">${esc(a.description || '')}</p>
              </div>
            </label>

            <div class="flex flex-wrap sm:flex-nowrap items-center gap-2 pl-7 lg:pl-0 shrink-0">
              <select data-act-status="${esc(a.action_key)}" ${canEdit ? '' : 'disabled'} class="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-bold bg-white">
                <option value="todo" ${a.status === 'todo' ? 'selected' : ''}>⏳ 待辦</option>
                <option value="in_progress" ${a.status === 'in_progress' ? 'selected' : ''}>🔄 進行中</option>
                <option value="blocked" ${a.status === 'blocked' ? 'selected' : ''}>🛑 卡關</option>
                <option value="done" ${isDone ? 'selected' : ''}>✅ 已完成</option>
              </select>
              <input type="text" data-act-assignee="${esc(a.action_key)}" ${canEdit ? '' : 'disabled'} value="${esc(a.assignee || '')}" placeholder="負責人" class="w-28 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white font-semibold">
              <input type="date" data-act-due="${esc(a.action_key)}" ${canEdit ? '' : 'disabled'} value="${esc(a.due_date || '')}" class="px-2 py-1.5 rounded-lg border border-slate-300 text-xs bg-white">
              ${a.slide_no ? `<a href="decks/${a.action_key.startsWith('B') ? 'm02-20261223-handover-dd.html' : 'm01-leadsun-qigu-dd.html'}#slide-${a.slide_no}" class="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-navy hover:text-white text-slate-700 text-[11px] font-extrabold transition">${a.action_key.startsWith('B') ? 'M02' : 'M01'} 第 ${a.slide_no} 頁</a>` : ''}
            </div>
          </div>

          <div class="pl-7 flex items-center gap-2">
            <input type="text" data-act-note="${esc(a.action_key)}" ${canEdit ? '' : 'disabled'} value="${esc(a.evidence_note || '')}"
              placeholder="填寫辦理進度、發文字號或單據備註（按 Enter 或點擊儲存同步雲端）..."
              class="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-xs">
            ${canEdit ? `<button data-act-save="${esc(a.action_key)}" class="px-3 py-1.5 rounded-lg bg-navy hover:bg-royal text-white text-xs font-extrabold shrink-0">儲存更新</button>` : ''}
          </div>
        </div>`;
      })
      .join('');

    async function saveActionItem(actionKey, fromCheckbox = false) {
      const target = actionsList.find((x) => x.action_key === actionKey);
      if (!target) return;
      const cb = container.querySelector(`[data-act-cb="${actionKey}"]`);
      const stSel = container.querySelector(`[data-act-status="${actionKey}"]`);
      const assignee = container.querySelector(`[data-act-assignee="${actionKey}"]`).value.trim();
      const due = container.querySelector(`[data-act-due="${actionKey}"]`).value || null;
      const note = container.querySelector(`[data-act-note="${actionKey}"]`).value.trim();

      let nextCompleted = cb.checked;
      let nextStatus = stSel.value;
      if (fromCheckbox) {
        nextStatus = nextCompleted ? 'done' : 'in_progress';
      } else {
        nextCompleted = nextStatus === 'done';
      }

      const patch = {
        completed: nextCompleted,
        status: nextStatus,
        assignee,
        due_date: due,
        evidence_note: note,
        updated_by_label: auth.keyLabel,
      };

      const { error } = await auth.sb
        .from('ls_dd_actions')
        .update(patch)
        .eq('project_slug', PROJECT_SLUG)
        .eq('action_key', actionKey);

      if (error) {
        auth.showToast('行動更新失敗：' + error.message, true);
      } else {
        Object.assign(target, patch);
        renderActions();
        auth.showToast(`已同步更新行動方案 ${actionKey}`);
      }
    }

    container.querySelectorAll('[data-act-cb]').forEach((cb) => {
      cb.addEventListener('change', () => saveActionItem(cb.dataset.actCb, true));
    });
    container.querySelectorAll('[data-act-status]').forEach((sel) => {
      sel.addEventListener('change', () => saveActionItem(sel.dataset.actStatus, false));
    });
    container.querySelectorAll('[data-act-save]').forEach((btn) => {
      btn.addEventListener('click', () => saveActionItem(btn.dataset.actSave, false));
    });
    container.querySelectorAll('[data-act-note]').forEach((inp) => {
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          saveActionItem(inp.dataset.actNote, false);
        }
      });
    });
  }

  function renderNotes() {
    const el = document.getElementById('notesTimeline');
    const chip = document.getElementById('notesCountChip');
    const lbl = document.getElementById('notesTotalLabel');
    if (!el) return;

    if (chip) chip.textContent = String(notesList.length);
    if (lbl) lbl.textContent = `共 ${notesList.length} 筆稽核紀錄`;

    const sevBadge = {
      critical: 'bg-red-600 text-white',
      high: 'bg-amber-500 text-navy',
      medium: 'bg-sky-600 text-white',
      info: 'bg-slate-500 text-white',
    };
    const sevText = {
      critical: '重大紅旗',
      high: '高度風險',
      medium: '中度列管',
      info: '資訊備查',
    };

    if (!notesList.length) {
      el.innerHTML = '<div class="p-6 text-center text-xs text-slate-400 border border-dashed rounded-xl">尚無稽核紀錄。</div>';
      return;
    }

    el.innerHTML = notesList
      .map(
        (n) => `
      <div id="note-card-${esc(n.id)}" class="p-4 rounded-xl border border-slate-200 bg-white space-y-1.5 shadow-sm">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="px-2 py-0.5 rounded text-[10px] font-black ${sevBadge[n.severity] || sevBadge.high}">${sevText[n.severity] || '風險'}</span>
            <span class="px-2 py-0.5 rounded bg-navy text-sky-300 text-[10px] font-bold">${esc(n.category)}</span>
            ${n.slide_no ? `<a href="decks/${n.meeting_id === 'M02' ? 'm02-20261223-handover-dd.html' : 'm01-leadsun-qigu-dd.html'}#slide-${n.slide_no}" class="text-[11px] font-extrabold text-royal hover:underline">關聯 ${esc(n.meeting_id || 'M01')} 第 ${n.slide_no} 頁</a>` : ''}
            <span class="text-[11px] text-slate-400">${esc(n.author_label)} · ${auth.twDate(n.created_at)}</span>
          </div>
          ${auth.permissions.can_edit ? `<button data-del-note="${esc(n.id)}" class="text-[11px] text-slate-400 hover:text-red-600 font-bold">刪除</button>` : ''}
        </div>
        <div class="text-sm font-black text-navy">${esc(n.title)}</div>
        <p class="text-xs text-slate-700 leading-relaxed whitespace-pre-line">${esc(n.content)}</p>
      </div>`
      )
      .join('');

    el.querySelectorAll('[data-del-note]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('確定要刪除此筆稽核紀錄？')) return;
        const id = btn.dataset.delNote;
        const { error } = await auth.sb.from('ls_dd_notes').delete().eq('id', id);
        if (!error) {
          notesList = notesList.filter((x) => x.id !== id);
          renderNotes();
          auth.showToast('已刪除該筆紀錄');
        }
      });
    });
  }

  // ==================== 3B. 20-ITEM DOCUMENT VERIFICATION TRACKER ====================
  function renderQuestions() {
    const container = document.getElementById('questionsContainer');
    const chip = document.getElementById('questionsCountChip');
    const summary = document.getElementById('questionsProgressSummary');
    if (!container) return;

    const total = questionsList.length;
    const received = questionsList.filter((q) => q.status === '已收件').length;
    const missing = questionsList.filter((q) => q.status === '確認缺件').length;
    if (chip) chip.textContent = `${received}/${total}`;
    if (summary) {
      summary.textContent = `已收件 ${received} / ${total} 題｜確認缺件 ${missing} 題｜待詢問／已函索 ${total - received - missing} 題（原則：不接受口頭說明）`;
    }

    const targetFilter = document.getElementById('filterQuestionTarget')?.value || 'all';
    const stFilter = document.getElementById('filterQuestionStatus')?.value || 'all';

    const visible = questionsList.filter((q) => {
      if (targetFilter === '北區' && q.ask_target !== '北區') return false;
      if (targetFilter === '麗升' && q.ask_target !== '麗升') return false;
      if (targetFilter === '機關' && !['環保局', '農業局', '能源署'].includes(q.ask_target)) return false;
      if (targetFilter === '其他' && !['北區/麗升', '律師'].includes(q.ask_target)) return false;
      if (stFilter !== 'all' && q.status !== stFilter) return false;
      return true;
    });

    if (!visible.length) {
      container.innerHTML = '<div class="p-6 text-center text-xs text-slate-400 border border-dashed rounded-xl">目前篩選條件下無符合題目。</div>';
      return;
    }

    const stStyle = {
      '待詢問': 'border-slate-200 bg-white',
      '已函索': 'border-sky-300 bg-sky-50/40',
      '已收件': 'border-emerald-300 bg-emerald-50/50',
      '確認缺件': 'border-red-300 bg-red-50/50',
    };

    container.innerHTML = visible
      .map(
        (q) => `
      <div id="question-row-${q.q_no}" class="rounded-xl border ${stStyle[q.status] || stStyle['待詢問']} p-3.5 space-y-2 transition">
        <div class="flex flex-col lg:flex-row lg:items-start justify-between gap-2.5">
          <div class="space-y-1 flex-1">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="px-2 py-0.5 rounded bg-navy text-sky-300 font-mono text-[11px] font-black">Q${String(q.q_no).padStart(2, '0')}</span>
              <span class="px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[11px] font-extrabold">問：${esc(q.ask_target)}</span>
              <span class="text-[11px] text-slate-500 font-semibold">📎 必附文件：${esc(q.required_evidence)}</span>
            </div>
            <div class="text-xs sm:text-sm font-black text-navy leading-snug">${esc(q.question)}</div>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <select data-q-status="${q.q_no}" class="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-bold bg-white">
              <option value="待詢問" ${q.status === '待詢問' ? 'selected' : ''}>⏳ 待詢問</option>
              <option value="已函索" ${q.status === '已函索' ? 'selected' : ''}>📤 已函索</option>
              <option value="已收件" ${q.status === '已收件' ? 'selected' : ''}>✅ 已收件</option>
              <option value="確認缺件" ${q.status === '確認缺件' ? 'selected' : ''}>🚨 確認缺件</option>
            </select>
            <button data-q-save="${q.q_no}" class="px-3 py-1.5 rounded-lg bg-navy hover:bg-royal text-white text-xs font-extrabold">儲存</button>
          </div>
        </div>
        <div class="flex items-center gap-2">
          <input type="text" data-q-reply="${q.q_no}" value="${esc(q.reply_note || '')}"
            placeholder="填寫收件日期、公文字號、回覆摘要或雲端檔名（按 Enter 同步至 Supabase）..."
            class="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs">
          ${q.updated_by_label ? `<span class="text-[10.5px] text-slate-400 shrink-0 hidden sm:inline">更新：${esc(q.updated_by_label)}</span>` : ''}
        </div>
      </div>`
      )
      .join('');

    async function saveQuestion(qNo) {
      const target = questionsList.find((x) => x.q_no === qNo);
      if (!target) return;
      const status = container.querySelector(`[data-q-status="${qNo}"]`).value;
      const reply_note = container.querySelector(`[data-q-reply="${qNo}"]`).value.trim();
      const patch = {
        status,
        reply_note,
        updated_by_label: auth.keyLabel,
        updated_at: new Date().toISOString(),
      };
      const { error } = await auth.sb
        .from('ls_dd_questions')
        .update(patch)
        .eq('project_slug', PROJECT_SLUG)
        .eq('q_no', qNo);
      if (error) {
        auth.showToast('查證更新失敗：' + error.message, true);
      } else {
        Object.assign(target, patch);
        renderQuestions();
        auth.showToast(`已同步更新文件查證 Q${String(qNo).padStart(2, '0')}（${status}）`);
      }
    }

    container.querySelectorAll('[data-q-status]').forEach((sel) => {
      sel.addEventListener('change', () => saveQuestion(Number(sel.dataset.qStatus)));
    });
    container.querySelectorAll('[data-q-save]').forEach((btn) => {
      btn.addEventListener('click', () => saveQuestion(Number(btn.dataset.qSave)));
    });
    container.querySelectorAll('[data-q-reply]').forEach((inp) => {
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          saveQuestion(Number(inp.dataset.qReply));
        }
      });
    });
  }

  // ==================== 4. GOOGLE ACCOUNT & ROLE ADMIN CONSOLE ====================
  async function loadAdminUserConsole() {
    if (!auth.permissions.is_admin) return;
    const usersTbody = document.getElementById('admUsersTbody');
    const logsTbody = document.getElementById('admAuditLogsTbody');
    if (usersTbody) usersTbody.innerHTML = '<tr><td colspan="5" class="p-4 text-center text-slate-400">載入 Google 帳號清冊中…</td></tr>';

    try {
      const [uRes, lRes] = await Promise.all([
        auth.sb.from('ls_dd_users').select('*').order('role', { ascending: true }).order('last_login_at', { ascending: false }),
        auth.sb.from('ls_dd_audit_logs').select('*').order('created_at', { ascending: false }).limit(40),
      ]);
      if (uRes.error) throw uRes.error;
      const users = uRes.data || [];
      const logs = lRes.data || [];

      if (usersTbody) {
        const protectedAdmins = ['davidyeh51@gmail.com', 'davidyeh@acmepointes.com'];
        usersTbody.innerHTML = users
          .map((u) => {
            const isSelf = u.email.toLowerCase() === (auth.email || '').toLowerCase();
            const isProtected = protectedAdmins.includes(u.email.toLowerCase());
            const roleBadge =
              u.role === 'admin'
                ? '<span class="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-black">👑 管理者 (ADMIN)</span>'
                : '<span class="px-2 py-0.5 rounded bg-sky-100 text-royal font-extrabold">👤 使用者 (USER)</span>';
            const stBadge = u.enabled
              ? '<span class="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-extrabold">啟用中</span>'
              : '<span class="px-2 py-0.5 rounded bg-red-100 text-red-700 font-bold">已停用</span>';

            return `<tr class="${isSelf ? 'bg-sky-50/70' : ''}">
              <td class="p-2.5">
                <div class="font-extrabold text-navy">${esc(u.display_name || u.email.split('@')[0])} ${isSelf ? '<span class="px-1.5 py-0.5 rounded bg-navy text-sky-300 text-[10px]">目前登入</span>' : ''}</div>
                <div class="text-[11px] font-mono text-slate-500">${esc(u.email)}</div>
              </td>
              <td class="p-2.5">${roleBadge}</td>
              <td class="p-2.5 text-[11px] text-slate-600">${u.last_login_at ? esc(auth.twFull(u.last_login_at)) : '尚未登入（預先建立）'}</td>
              <td class="p-2.5">${stBadge}</td>
              <td class="p-2.5 space-x-1.5 whitespace-nowrap">
                ${
                  isProtected
                    ? '<span class="text-[11px] text-slate-400 font-bold">系統主管理者（受保護）</span>'
                    : `<button data-usr-role="${esc(u.email)}" data-next-role="${u.role === 'admin' ? 'user' : 'admin'}" class="px-2 py-1 rounded bg-amber-100 hover:bg-amber-200 text-amber-900 font-extrabold">${u.role === 'admin' ? '降為使用者' : '升為管理者'}</button>
                       <button data-usr-toggle="${esc(u.email)}" data-next-en="${!u.enabled}" class="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold">${u.enabled ? '停用' : '啟用'}</button>`
                }
              </td>
            </tr>`;
          })
          .join('');

        usersTbody.querySelectorAll('[data-usr-role]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const email = btn.dataset.usrRole;
            const nextRole = btn.dataset.nextRole;
            const { error } = await auth.sb
              .from('ls_dd_users')
              .update({ role: nextRole, updated_at: new Date().toISOString() })
              .eq('email', email);
            if (error) auth.showToast('更新角色失敗：' + error.message, true);
            else {
              auth.showToast(`已將 ${email} 權限調整為 ${nextRole === 'admin' ? '管理者' : '一般使用者'}`);
              loadAdminUserConsole();
            }
          });
        });

        usersTbody.querySelectorAll('[data-usr-toggle]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const email = btn.dataset.usrToggle;
            const nextEn = btn.dataset.nextEn === 'true';
            const { error } = await auth.sb
              .from('ls_dd_users')
              .update({ enabled: nextEn, updated_at: new Date().toISOString() })
              .eq('email', email);
            if (error) auth.showToast('更新狀態失敗：' + error.message, true);
            else {
              auth.showToast(`已${nextEn ? '啟用' : '停用'} ${email}`);
              loadAdminUserConsole();
            }
          });
        });
      }

      if (logsTbody) {
        logsTbody.innerHTML = logs
          .map(
            (l) => `<tr>
            <td class="p-2 font-mono text-slate-500 whitespace-nowrap">${esc(auth.twFull(l.created_at))}</td>
            <td class="p-2 font-bold text-navy">${esc(l.actor_label)}</td>
            <td class="p-2"><span class="px-1.5 py-0.5 rounded bg-slate-100 font-mono font-bold text-royal">${esc(l.action)}</span></td>
            <td class="p-2 text-slate-600">${esc(l.target || '—')}</td>
          </tr>`
          )
          .join('');
      }
    } catch (err) {
      if (usersTbody) usersTbody.innerHTML = `<tr><td colspan="5" class="p-4 text-red-600 font-bold">載入失敗：${esc(err.message)}</td></tr>`;
    }
  }

  // ==================== 5. 10-20MW FINANCIAL SIMULATOR ====================
  function runSimulator() {
    const cap = Number(document.getElementById('simCap')?.value || 15000);
    const fitPct = Number(document.getElementById('simFit')?.value || 3);
    const extraWan = Number(document.getElementById('simExtra')?.value || 4000);
    const modWan = Number(document.getElementById('simMod')?.value || 0);
    const delayDays = Number(document.getElementById('simDelay')?.value || 0);

    document.getElementById('simCapVal').textContent = `${cap.toLocaleString()} kW`;
    document.getElementById('simFitVal').textContent = `${fitPct.toFixed(1)}%`;
    document.getElementById('simExtraVal').textContent = `${extraWan.toLocaleString()} 萬元`;
    document.getElementById('simModVal').textContent = `${modWan.toLocaleString()} 萬元`;
    document.getElementById('simDelayVal').textContent = `${delayDays} 天`;

    const baseRevWan = 79000; // 7.9 億 = 79,000 萬
    const rawScaledRevWan = (cap * 3.95); // 39,500 元/kW = 3.95 萬/kW
    const fitLossWan = Math.round(rawScaledRevWan * (fitPct / 100));
    const adjRevWan = rawScaledRevWan - fitLossWan;

    // 7,400 萬剛性固定成本（外線4000+申設1500+睦鄰1900）不隨容量縮水之超額攤提
    const fixedPoolWan = 7400;
    const unabsorbedFixedWan = Math.round(fixedPoolWan * (1 - cap / 20000));

    // 逾期違約金：每日千分之一，上限 10%
    const delayPenaltyWan = Math.round(adjRevWan * Math.min(0.10, delayDays * 0.001));

    const totalErosionWan = unabsorbedFixedWan + fitLossWan + extraWan + modWan + delayPenaltyWan;
    const erosionRatio = adjRevWan > 0 ? ((totalErosionWan / adjRevWan) * 100).toFixed(1) : '0.0';

    // 為抵銷固定成本失衡與追加成本，第 14 條需調升之保本單價
    const neededUnitPrice = Math.round(39500 + ((unabsorbedFixedWan + extraWan) * 10000) / cap);

    document.getElementById('outRev').textContent = `${(adjRevWan / 10000).toFixed(2)} 億`;
    document.getElementById('outRevSub').textContent = `未扣 FIT 前 ${(rawScaledRevWan / 10000).toFixed(2)} 億`;
    document.getElementById('outErosion').textContent = `-${totalErosionWan.toLocaleString()} 萬`;
    document.getElementById('outErosionPct').textContent = `佔調整後營收 ${erosionRatio}%`;
    document.getElementById('outFixedLoss').textContent = `-${unabsorbedFixedWan.toLocaleString()} 萬`;
    document.getElementById('outTargetPrice').textContent = `${neededUnitPrice.toLocaleString()} 元`;

    const alertBox = document.getElementById('simAlertBox');
    if (totalErosionWan >= 5000) {
      alertBox.className = 'p-3.5 rounded-xl bg-red-50 border-l-4 border-red-600 text-xs text-red-900 font-semibold leading-relaxed';
      alertBox.innerHTML = `🚨 <strong>總監紅色虧損警報：</strong>於 ${cap.toLocaleString()} kW 規模下，直接毛利侵蝕高達 <strong>${totalErosionWan.toLocaleString()} 萬元（佔營收 ${erosionRatio}%）</strong>！原 39,500 元/kW 單價已嚴重失衡，必須依第 14 條將單價重議至 <strong>${neededUnitPrice.toLocaleString()} 元/kW</strong>（或將 5,500 萬外線＋申設改為實支另計），否則應評估啟動第 23/25 條止損退場！`;
    } else {
      alertBox.className = 'p-3.5 rounded-xl bg-amber-50 border-l-4 border-amber-500 text-xs text-amber-900 font-semibold leading-relaxed';
      alertBox.innerHTML = `⚠️ <strong>總監黃色列管提示：</strong>直接毛利受影響約 <strong>${totalErosionWan.toLocaleString()} 萬元（${erosionRatio}%）</strong>，務必完成本週展延存證鎖死 FIT 免扣與 0 逾期罰款，並排除 SUS316 升級以守住專案目標毛利。`;
    }

    const rows = [
      { name: '縮容導致之合約總營收減少（相對 7.9 億基準）', val: Math.round(rawScaledRevWan - baseRevWan), note: cap < 20000 ? '須同步改為 4 案分期請款' : '維持原規模' },
      { name: '7,400 萬剛性固定成本未隨容量縮減之超額攤提', val: -unabsorbedFixedWan, note: unabsorbedFixedWan > 0 ? '🚨 須依第 14 條重議單價或外線另計' : '✅ 無超額攤提' },
      { name: `FIT 跨年調降連動扣減（假設調降 ${fitPct.toFixed(1)}%）`, val: -fitLossWan, note: fitLossWan > 0 ? '⚠️ 本週發函主張第 2.1(1) 條不可歸責免扣' : '✅ 已鎖定免扣價' },
      { name: '改圖／二階評選／基樁 D400／候鳥停工調度追加', val: -extraWan, note: extraWan > 2000 ? '⚠️ 趁農容聯審鎖定 D300、42.5m/s 與排除 SUS316' : '✅ 風險受控' },
      { name: '模組／逆變器採購歸屬爭議敞口', val: -modWan, note: modWan > 0 ? '🚨 致命敞口！須立刻調閱 V6 底稿鎖定甲供' : '✅ 確認甲供無敞口' },
      { name: `遲延完工違約金（${delayDays} 天，每日 1/1000 上限 10%）`, val: -delayPenaltyWan, note: delayPenaltyWan > 0 ? '🚨 立即發函封鎖第 24.3/24.4 條罰則' : '✅ 不可歸責展延免罰' },
    ];

    document.getElementById('simBreakdownTbody').innerHTML = rows
      .map(
        (r) => `<tr>
        <td class="p-2.5 font-semibold text-slate-800">${esc(r.name)}</td>
        <td class="p-2.5 text-right font-mono font-black ${r.val < 0 ? 'text-red-700' : 'text-emerald-700'}">${r.val.toLocaleString()} 萬</td>
        <td class="p-2.5 text-slate-600 font-medium">${esc(r.note)}</td>
      </tr>`
      )
      .join('');
  }

  // ==================== 5B. GOOGLE MAPS SPATIAL AUDIT ENGINE ====================
  function lotThemeColor(p) {
    if (p.is_drainage || p.has_soc1) return { bg: '#DC2626', fill: '#EF4444', tag: '社1／排水退縮' };
    if (p.is_unused) return { bg: '#D97706', fill: '#F59E0B', tag: '未使用地風險' };
    return { bg: '#0284C7', fill: '#38BDF8', tag: '養殖／蓄水池' };
  }

  function updateNativeGoogleEmbed(lat, lng, label, zoom = 17) {
    const iframe = document.getElementById('googleNativeIframe');
    const lbl = document.getElementById('nativeFocusLabel');
    const sv = document.getElementById('nativeStreetViewLink');
    const ext = document.getElementById('btnOpenGoogleMapsExt');
    if (iframe && !document.getElementById('googleNativeEmbedWrap')?.classList.contains('hidden')) {
      iframe.src = `https://maps.google.com/maps?q=${lat.toFixed(6)},${lng.toFixed(6)}&t=k&z=${zoom}&hl=zh-TW&output=embed`;
    }
    if (iframe) {
      iframe.dataset.pendingSrc = `https://maps.google.com/maps?q=${lat.toFixed(6)},${lng.toFixed(6)}&t=k&z=${zoom}&hl=zh-TW&output=embed`;
    }
    if (lbl) lbl.textContent = `${label} (${lat.toFixed(6)}, ${lng.toFixed(6)})`;
    if (sv) sv.href = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat.toFixed(6)},${lng.toFixed(6)}`;
    if (ext) ext.href = `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lng.toFixed(6)}`;
  }

  function initGoogleAuditMap() {
    const mapEl = document.getElementById('leadsunGoogleMap');
    if (!mapEl || !window.L || !hubData?.geoAudit) return;

    gmap = L.map('leadsunGoogleMap', { zoomControl: true }).setView(hubData.geoAudit.center, 16);

    gHybridLayer = L.tileLayer('https://{s}.google.com/vt/lyrs=y&hl=zh-TW&x={x}&y={y}&z={z}', {
      maxZoom: 20,
      subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
      attribution: 'Map data &copy; Google Satellite Hybrid',
    });

    gStreetLayer = L.tileLayer('https://{s}.google.com/vt/lyrs=m&hl=zh-TW&x={x}&y={y}&z={z}', {
      maxZoom: 20,
      subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
      attribution: 'Map data &copy; Google Maps',
    });

    nlscCadastreLayer = L.tileLayer(
      'https://wmts.nlsc.gov.tw/wmts/DMAPS/default/GoogleMapsCompatible/{z}/{y}/{x}',
      {
        maxZoom: 20,
        opacity: 0.72,
        attribution: '地籍圖 &copy; 內政部國土測繪中心 NLSC',
      }
    );

    gHybridLayer.addTo(gmap);
    nlscCadastreLayer.addTo(gmap);
    mapLineGroup = L.layerGroup().addTo(gmap);
    mapOverlayGroup = L.layerGroup().addTo(gmap);

    renderGoogleMapLayers('all');
  }

  function renderGoogleMapLayers(filter = 'all') {
    if (!gmap || !hubData?.geoAudit) return;
    activeMapFilter = filter;
    mapOverlayGroup.clearLayers();
    mapLineGroup.clearLayers();
    lotMarkers = {};
    lmMarkers = {};

    // Draw drainage, coastal proof, and Starwei feeder lines
    (hubData.geoAudit.lines || []).forEach((ln) => {
      const poly = L.polyline(ln.coords, {
        color: ln.color,
        weight: ln.weight,
        opacity: 0.92,
        dashArray: ln.dashArray || undefined,
      }).bindTooltip(ln.name, { sticky: true });
      poly.addTo(mapLineGroup);
    });

    const showParcels = filter !== 'landmarks';
    const showLandmarks = filter === 'all' || filter === 'landmarks';

    const filteredParcels = showParcels
      ? hubData.parcels.filter((p) => {
          if (!p.lat || !p.lng) return false;
          if (filter === 'soc1') return p.has_soc1 || p.is_drainage;
          if (filter === 'unused') return p.is_unused;
          if (filter === 'normal') return !p.has_soc1 && !p.is_unused;
          return true;
        })
      : [];

    filteredParcels.forEach((p) => {
      const theme = lotThemeColor(p);

      // Draw cadastral bounding box polygon
      if (p.bbox) {
        const rect = L.rectangle(p.bbox, {
          color: theme.bg,
          weight: p.is_drainage ? 3 : 2,
          fillColor: theme.fill,
          fillOpacity: p.lot === '76-1' ? 0.22 : 0.30,
          dashArray: p.is_drainage ? '6, 4' : undefined,
        });
        rect.on('click', () => focusGoogleMapTarget(`LOT:${p.lot}`));
        rect.addTo(mapOverlayGroup);
      }

      const icon = L.divIcon({
        className: '',
        html: `<div class="gmap-lot-pin" style="background:${theme.bg}">${esc(p.lot)}</div>`,
        iconSize: [52, 22],
        iconAnchor: [26, 11],
        popupAnchor: [0, -12],
      });

      const gNavUrl = `https://www.google.com/maps/search/?api=1&query=${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;
      const gSvUrl = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;

      const popupHtml = `
        <div style="font-family:'Noto Sans TC',sans-serif;">
          <div style="background:${theme.bg};color:#fff;padding:10px 12px;">
            <div style="font-size:10px;font-weight:800;opacity:0.92;">台南市七股區下山子寮段 · 序號 #${esc(p.seq)}</div>
            <div style="font-size:14px;font-weight:900;margin-top:2px;">${esc(p.lot)} 地號（${p.area_m2.toLocaleString()} m²）</div>
          </div>
          <div style="padding:10px 12px;font-size:11.5px;color:#1E293B;line-height:1.5;background:#fff;">
            <div><strong>使用分區：</strong>${esc(p.zone)}</div>
            <div><strong>國土現況：</strong>${esc(p.nlsc_use)}</div>
            <div><strong>SFEA 檢核：</strong>${esc(p.sfea)}｜<span style="color:#B91C1C;font-weight:700;">${esc(p.issues)}</span></div>
            <div style="margin:7px 0;padding:6px 8px;background:#FEF2F2;border-left:3px solid #DC2626;border-radius:0 4px 4px 0;color:#7F1D1D;font-size:11px;">
              <strong>盡調警示：</strong>${esc(p.warning)}
            </div>
            <div style="font-size:10px;color:#64748B;margin-bottom:7px;font-family:monospace;">WGS84：${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}</div>
            <div style="display:flex;gap:6px;">
              <a href="${gNavUrl}" target="_blank" rel="noopener noreferrer" style="flex:1;text-align:center;background:#051C2C;color:#38BDF8;padding:5px 6px;border-radius:6px;text-decoration:none;font-weight:800;font-size:11px;">📍 Google地圖導航</a>
              <a href="${gSvUrl}" target="_blank" rel="noopener noreferrer" style="flex:1;text-align:center;background:#059669;color:#fff;padding:5px 6px;border-radius:6px;text-decoration:none;font-weight:800;font-size:11px;">🛣️ Google街景</a>
            </div>
          </div>
        </div>`;

      const m = L.marker([p.lat, p.lng], { icon }).bindPopup(popupHtml);
      m.addTo(mapOverlayGroup);
      lotMarkers[p.lot] = { marker: m, data: p };
    });

    const landmarks = showLandmarks ? hubData.geoAudit.landmarks || [] : [];
    const lmBg = { site: '#051C2C', risk: '#991B1B', proof: '#047857', grid: '#B45309' };

    landmarks.forEach((lm) => {
      if (lm.id === 'LM_SITE_HUB' && filter === 'all') return; // 76-1 pin already marks center
      const bg = lmBg[lm.category] || '#051C2C';
      const icon = L.divIcon({
        className: '',
        html: `<div class="gmap-lm-pin" style="background:${bg}">★ ${esc(lm.code)}</div>`,
        iconSize: [74, 24],
        iconAnchor: [37, 12],
        popupAnchor: [0, -12],
      });
      const gNavUrl = `https://www.google.com/maps/search/?api=1&query=${lm.lat.toFixed(6)},${lm.lng.toFixed(6)}`;
      const popupHtml = `
        <div style="font-family:'Noto Sans TC',sans-serif;">
          <div style="background:${bg};color:#fff;padding:10px 12px;">
            <div style="font-size:10px;font-weight:800;color:#FDE047;">${esc(lm.badge)}</div>
            <div style="font-size:13px;font-weight:900;margin-top:2px;">${esc(lm.name)}</div>
          </div>
          <div style="padding:10px 12px;font-size:11.5px;color:#1E293B;line-height:1.5;background:#fff;">
            <p style="margin:0 0 8px;">${esc(lm.desc)}</p>
            <div style="display:flex;gap:6px;">
              <a href="${gNavUrl}" target="_blank" rel="noopener noreferrer" style="flex:1;text-align:center;background:#059669;color:#fff;padding:5px 8px;border-radius:6px;text-decoration:none;font-weight:800;font-size:11px;">📍 Google地圖開啟</a>
              <a href="decks/m01-leadsun-qigu-dd.html#slide-${lm.slide}" style="flex:1;text-align:center;background:#051C2C;color:#38BDF8;padding:5px 8px;border-radius:6px;text-decoration:none;font-weight:800;font-size:11px;">詳見簡報第 ${lm.slide} 頁</a>
            </div>
          </div>
        </div>`;
      const m = L.marker([lm.lat, lm.lng], { icon }).bindPopup(popupHtml);
      m.addTo(mapOverlayGroup);
      lmMarkers[lm.id] = { marker: m, data: lm };
    });

    renderGoogleMapSidebar(filteredParcels, landmarks);
  }

  function renderGoogleMapSidebar(parcels, landmarks) {
    const listEl = document.getElementById('gmapSidebarList');
    const titleEl = document.getElementById('gmapSidebarTitle');
    if (!listEl) return;
    if (titleEl) {
      titleEl.textContent = `Google 地圖標示清單（地號 ${parcels.length} 筆 ＋ 周邊介面 ${landmarks.length} 處）`;
    }

    const lmHtml = landmarks
      .map(
        (lm) => `
      <button type="button" data-gmap-target="LM:${esc(lm.id)}" class="w-full text-left p-3 hover:bg-emerald-50/70 transition flex items-start gap-2.5 bg-slate-50/60">
        <span class="shrink-0 px-2 py-0.5 rounded bg-emerald-700 text-white text-[10px] font-black mt-0.5">${esc(lm.code)}</span>
        <div class="min-w-0 flex-1">
          <div class="text-xs font-extrabold text-navy leading-snug">${esc(lm.name)}</div>
          <div class="text-[11px] text-emerald-800 font-bold mt-0.5">${esc(lm.badge)}</div>
        </div>
      </button>`
      )
      .join('');

    const lotHtml = parcels
      .map((p) => {
        const theme = lotThemeColor(p);
        return `
        <button type="button" data-gmap-target="LOT:${esc(p.lot)}" class="w-full text-left p-3 hover:bg-sky-50/80 transition flex items-start gap-2.5">
          <span class="shrink-0 px-2 py-0.5 rounded-full text-white text-[10.5px] font-black mt-0.5 font-mono" style="background:${theme.bg}">${esc(p.lot)}</span>
          <div class="min-w-0 flex-1">
            <div class="flex items-center justify-between gap-1">
              <span class="text-xs font-extrabold text-navy">下山子寮段 ${esc(p.lot)}</span>
              <span class="text-[11px] font-mono font-bold text-slate-500">${p.area_m2.toLocaleString()} m²</span>
            </div>
            <div class="text-[11px] text-slate-600 truncate mt-0.5">${esc(p.nlsc_use)} · ${esc(p.issues)}</div>
          </div>
        </button>`;
      })
      .join('');

    listEl.innerHTML = lmHtml + lotHtml;
    listEl.querySelectorAll('[data-gmap-target]').forEach((btn) => {
      btn.addEventListener('click', () => focusGoogleMapTarget(btn.dataset.gmapTarget));
    });
  }

  function focusGoogleMapTarget(targetSpec) {
    if (!gmap || !hubData) return;
    if (activeMapFilter !== 'all') {
      renderGoogleMapLayers('all');
    }

    if (targetSpec.startsWith('LOT:')) {
      const lot = targetSpec.slice(4);
      const p = hubData.parcels.find((x) => x.lot === lot);
      if (!p || !p.lat) return;
      updateNativeGoogleEmbed(p.lat, p.lng, `下山子寮段 ${p.lot} 地號 (${p.area_m2.toLocaleString()} m²)`, 18);
      gmap.flyTo([p.lat, p.lng], 18, { duration: 0.65 });
      setTimeout(() => lotMarkers[lot]?.marker?.openPopup(), 450);
    } else if (targetSpec.startsWith('LM:')) {
      const id = targetSpec.slice(3);
      const lm = (hubData.geoAudit?.landmarks || []).find((x) => x.id === id);
      if (!lm) return;
      const z = id === 'LM_SITE_HUB' || id === 'LM_DRAINAGE' ? 17 : 14;
      updateNativeGoogleEmbed(lm.lat, lm.lng, lm.name, z);
      gmap.flyTo([lm.lat, lm.lng], z, { duration: 0.7 });
      setTimeout(() => {
        if (id === 'LM_SITE_HUB') lotMarkers['76-1']?.marker?.openPopup();
        else lmMarkers[id]?.marker?.openPopup();
      }, 500);
    }
  }

  // ==================== 6. 18 LAND PARCELS EXPLORER ====================
  function renderParcels(filterMode = 'all') {
    const tbody = document.getElementById('parcelsTbody');
    const stats = document.getElementById('parcelStatsBar');
    if (!tbody || !hubData) return;

    const list = hubData.parcels.filter((p) => {
      if (filterMode === 'soc1') return p.issues.includes('社1');
      if (filterMode === 'unused') return p.nlsc_use.includes('未使用地');
      if (filterMode === 'clean13') return !p.issues.includes('社1');
      return true;
    });

    const sumM2 = list.reduce((acc, p) => acc + p.area_m2, 0);
    if (stats) {
      stats.textContent = `目前顯示：${list.length} 筆地號 ｜ 合計面積：${sumM2.toLocaleString()} m²（${(sumM2 / 10000).toFixed(4)} 公頃，佔全案 ${((sumM2 / 155110) * 100).toFixed(1)}%）`;
    }

    tbody.innerHTML = list
      .map((p) => {
        const rowBg = p.status === 'danger' ? 'bg-red-50/50' : p.status === 'warning' ? 'bg-amber-50/40' : 'bg-white';
        const navHref = p.lat ? `https://www.google.com/maps/search/?api=1&query=${p.lat.toFixed(6)},${p.lng.toFixed(6)}` : '#map-section';
        return `<tr data-lot-row="${esc(p.lot)}" class="${rowBg} hover:bg-sky-50/60 transition">
          <td class="p-2.5 font-mono text-slate-500">${esc(p.seq)}</td>
          <td class="p-2.5 font-mono font-black text-navy">${esc(p.lot)}</td>
          <td class="p-2.5 text-right font-mono font-bold">${p.area_m2.toLocaleString()}</td>
          <td class="p-2.5 font-bold ${p.nlsc_use.includes('未使用地') ? 'text-amber-800' : 'text-slate-700'}">${esc(p.nlsc_use)}</td>
          <td class="p-2.5 text-slate-700">${esc(p.sfea)}</td>
          <td class="p-2.5 font-bold ${p.issues.includes('社1') ? 'text-red-700' : 'text-royal'}">${esc(p.issues)}</td>
          <td class="p-2.5 font-medium text-slate-800">${esc(p.warning)}</td>
          <td class="p-2.5 text-center whitespace-nowrap space-x-1">
            <button type="button" data-jump-lot="${esc(p.lot)}" class="px-2 py-1 rounded bg-navy hover:bg-royal text-sky-300 font-extrabold text-[11px]">🎯 圖台定位</button>
            <a href="${navHref}" target="_blank" rel="noopener noreferrer" class="inline-block px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px]">📍 Google ↗</a>
          </td>
        </tr>`;
      })
      .join('');

    tbody.querySelectorAll('[data-jump-lot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.getElementById('map-section')?.scrollIntoView({ behavior: 'smooth' });
        setTimeout(() => focusGoogleMapTarget(`LOT:${btn.dataset.jumpLot}`), 280);
      });
    });
  }

  // ==================== EVENT BINDINGS ====================
  function bindPortalEvents() {
    // Stage filters
    document.querySelectorAll('.stage-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeStageFilter = btn.dataset.stage;
        document.querySelectorAll('.stage-btn').forEach((b) => {
          b.className = 'stage-btn px-3 py-1.5 rounded-lg text-xs font-bold bg-white border border-slate-300 text-slate-700 hover:bg-slate-100';
        });
        btn.className = 'stage-btn px-3 py-1.5 rounded-lg text-xs font-extrabold bg-navy text-white';
        renderMeetings(activeStageFilter);
      });
    });

    // Tracker tabs
    document.querySelectorAll('.tracker-tab').forEach((tab) => {
      tab.addEventListener('click', () => switchTrackerTab(tab.dataset.tab));
    });

    // Action filters & CSV export
    document.getElementById('filterActionPriority')?.addEventListener('change', renderActions);
    document.getElementById('filterActionStatus')?.addEventListener('change', renderActions);

    document.getElementById('btnToggleNewActionForm')?.addEventListener('click', () => {
      document.getElementById('newActionForm')?.classList.toggle('hidden');
    });
    document.getElementById('btnCancelNewAction')?.addEventListener('click', () => {
      document.getElementById('newActionForm')?.classList.add('hidden');
    });

    document.getElementById('newActionForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const nextNum = actionsList.length + 1;
      const actionKey = `A${String(nextNum).padStart(2, '0')}`;
      const payload = {
        project_slug: PROJECT_SLUG,
        action_key: actionKey,
        priority: document.getElementById('newActPriority').value,
        category: document.getElementById('newActCategory').value.trim(),
        assignee: document.getElementById('newActAssignee').value.trim(),
        due_date: document.getElementById('newActDue').value || null,
        title: document.getElementById('newActTitle').value.trim(),
        exposure_ntd: document.getElementById('newActExposure').value.trim(),
        description: document.getElementById('newActDesc').value.trim(),
        status: 'todo',
        completed: false,
        sort_order: nextNum * 10,
        updated_by_label: auth.keyLabel,
      };
      const { data, error } = await auth.sb.from('ls_dd_actions').insert(payload).select().single();
      if (error) {
        auth.showToast('新增失敗：' + error.message, true);
      } else {
        actionsList.push(data);
        e.target.reset();
        document.getElementById('newActionForm')?.classList.add('hidden');
        renderActions();
        auth.showToast(`已新增行動方案 ${actionKey}！`);
      }
    });

    document.getElementById('btnExportActionsCsv')?.addEventListener('click', () => {
      const headers = ['代號', '優先級', '組別', '標題', '狀態', '負責人', '期限', '條款依據', '風險敞口', '進度備註'];
      const lines = [headers.join(',')];
      actionsList.forEach((a) => {
        const cols = [
          a.action_key,
          a.priority,
          a.category,
          a.title,
          a.completed ? '已完成' : a.status,
          a.assignee || '',
          a.due_date || '',
          a.clause_ref || '',
          a.exposure_ntd || '',
          a.evidence_note || '',
        ].map((v) => `"${String(v).replace(/"/g, '""')}"`);
        lines.push(cols.join(','));
      });
      const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `台南麗升20MW_決策行動方案追蹤_${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
    });

    // Audit Note form
    document.getElementById('auditNoteForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const slideVal = document.getElementById('noteSlide').value;
      const payload = {
        project_slug: PROJECT_SLUG,
        meeting_id: 'M01',
        category: document.getElementById('noteCat').value,
        severity: document.getElementById('noteSev').value,
        slide_no: slideVal ? parseInt(slideVal, 10) : null,
        title: document.getElementById('noteTitle').value.trim(),
        content: document.getElementById('noteContent').value.trim(),
        author_label: auth.keyLabel,
      };
      const { data, error } = await auth.sb.from('ls_dd_notes').insert(payload).select().single();
      if (error) {
        auth.showToast('儲存失敗：' + error.message, true);
      } else {
        notesList.unshift(data);
        e.target.reset();
        renderNotes();
        auth.showToast('已寫入雲端稽核日誌！');
      }
    });

    // Question filters & CSV export
    document.getElementById('filterQuestionTarget')?.addEventListener('change', renderQuestions);
    document.getElementById('filterQuestionStatus')?.addEventListener('change', renderQuestions);
    document.getElementById('btnExportQuestionsCsv')?.addEventListener('click', () => {
      const headers = ['題號', '詢問對象', '查證問題', '必附文件佐證', '狀態', '回覆與收件備註'];
      const lines = [headers.join(',')];
      questionsList.forEach((q) => {
        const cols = [`Q${q.q_no}`, q.ask_target, q.question, q.required_evidence, q.status, q.reply_note || '']
          .map((v) => `"${String(v).replace(/"/g, '""')}"`);
        lines.push(cols.join(','));
      });
      const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `麗升七股_20題文件查證清單_${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
    });

    // Upsert Google user role form (Admin only)
    document.getElementById('upsertUserForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('admUserSubmitBtn');
      btn.disabled = true;
      try {
        const email = document.getElementById('admUserEmail').value.trim().toLowerCase();
        const display_name = document.getElementById('admUserName').value.trim() || email.split('@')[0];
        const role = document.getElementById('admUserRole').value;
        const { error } = await auth.sb
          .from('ls_dd_users')
          .upsert({ email, display_name, role, enabled: true, updated_at: new Date().toISOString() }, { onConflict: 'email' });
        if (error) throw error;
        e.target.reset();
        loadAdminUserConsole();
        auth.showToast(`已設定 ${email} 為${role === 'admin' ? '管理者' : '一般使用者'}！`);
      } catch (err) {
        auth.showToast('儲存失敗：' + err.message, true);
      } finally {
        btn.disabled = false;
      }
    });
    document.getElementById('btnRefreshAdminUsers')?.addEventListener('click', loadAdminUserConsole);

    // Add Meeting Modal
    const mtgModal = document.getElementById('addMeetingModal');
    document.getElementById('openAddMeetingBtn')?.addEventListener('click', () => mtgModal?.classList.remove('hidden'));
    document.getElementById('closeAddMeetingBtn')?.addEventListener('click', () => mtgModal?.classList.add('hidden'));
    document.getElementById('addMeetingForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = document.getElementById('mtgId').value.trim().toUpperCase();
      const url = document.getElementById('mtgUrl').value.trim();
      const hl = document
        .getElementById('mtgHighlights')
        .value.split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      const payload = {
        id,
        project_slug: PROJECT_SLUG,
        stage: document.getElementById('mtgStage').value,
        meeting_date: document.getElementById('mtgDate').value.trim(),
        title: document.getElementById('mtgTitle').value.trim(),
        subtitle: document.getElementById('mtgSubtitle').value.trim(),
        verdict: document.getElementById('mtgVerdict').value.trim(),
        status: url ? 'ready' : 'in_prep',
        deck_url: url,
        highlights: hl.length ? hl : ['已登錄於決策追蹤平台'],
        tags: [id, '複合光伏'],
        sort_order: meetingsList.length + 1,
      };
      const { error } = await auth.sb.from('ls_dd_meetings').upsert(payload, { onConflict: 'id' });
      if (error) {
        auth.showToast('登錄會議失敗：' + error.message, true);
      } else {
        await syncAllFromSupabase();
        mtgModal?.classList.add('hidden');
        e.target.reset();
        auth.showToast(`已成功掛載／更新會議 ${id}！`);
      }
    });

    // Inline & Modal Search
    const inlineInput = document.getElementById('inlineSearchInput');
    const inlineRes = document.getElementById('inlineSearchResults');
    const clearBtn = document.getElementById('clearSearchBtn');
    const countBadge = document.getElementById('searchCountBadge');

    function triggerInlineSearch(v) {
      const q = v.trim();
      clearBtn?.classList.toggle('hidden', !q);
      if (!q) {
        inlineRes?.classList.add('hidden');
        if (countBadge) countBadge.textContent = '';
        return;
      }
      inlineRes?.classList.remove('hidden');
      const n = renderSearchHits(inlineRes, q);
      if (countBadge) countBadge.textContent = `找到 ${n} 筆精準結果`;
    }

    inlineInput?.addEventListener('input', (e) => triggerInlineSearch(e.target.value));
    clearBtn?.addEventListener('click', () => {
      inlineInput.value = '';
      triggerInlineSearch('');
      inlineInput.focus();
    });
    document.querySelectorAll('.hot-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        inlineInput.value = chip.textContent;
        triggerInlineSearch(chip.textContent);
      });
    });

    const searchModal = document.getElementById('searchModal');
    const modalInput = document.getElementById('modalSearchInput');
    const modalResults = document.getElementById('modalSearchResults');
    const closeSearch = () => searchModal?.classList.add('hidden');

    document.getElementById('openSearchModalBtn')?.addEventListener('click', () => {
      searchModal?.classList.remove('hidden');
      modalInput?.focus();
    });
    document.getElementById('closeSearchModalBtn')?.addEventListener('click', closeSearch);
    searchModal?.addEventListener('click', (e) => {
      if (e.target === searchModal) closeSearch();
    });
    modalInput?.addEventListener('input', (e) => renderSearchHits(modalResults, e.target.value, closeSearch));

    document.addEventListener('keydown', (e) => {
      if (!auth.unlocked) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchModal?.classList.remove('hidden');
        modalInput?.focus();
      } else if (e.key === 'Escape') {
        closeSearch();
        mtgModal?.classList.add('hidden');
      }
    });

    // Simulator sliders & presets
    ['simCap', 'simFit', 'simExtra', 'simMod', 'simDelay'].forEach((id) => {
      document.getElementById(id)?.addEventListener('input', runSimulator);
    });
    document.querySelectorAll('.sim-preset').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [c, f, ex, m, d] = btn.dataset.simPreset.split(',').map(Number);
        document.getElementById('simCap').value = c;
        document.getElementById('simFit').value = f;
        document.getElementById('simExtra').value = ex;
        document.getElementById('simMod').value = m;
        document.getElementById('simDelay').value = d;
        runSimulator();
      });
    });

    // Parcel filters
    document.querySelectorAll('.pf-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.pf-btn').forEach((b) => {
          b.className = 'pf-btn px-3 py-1.5 rounded-lg text-xs font-bold bg-white border border-slate-300 text-slate-700 hover:bg-slate-100';
        });
        btn.className = 'pf-btn px-3 py-1.5 rounded-lg text-xs font-extrabold bg-navy text-white';
        renderParcels(btn.dataset.pf);
      });
    });

    // Google Maps controls
    const setGmapBtnMode = (mode) => {
      const bHyb = document.getElementById('btnGmapHybrid');
      const bStr = document.getElementById('btnGmapStreets');
      const bNat = document.getElementById('btnGmapNative');
      const leafEl = document.getElementById('leadsunGoogleMap');
      const natWrap = document.getElementById('googleNativeEmbedWrap');
      const activeCls = 'px-3 py-1.5 rounded-lg text-xs font-extrabold bg-navy text-white shadow-sm';
      const idleCls = 'px-3 py-1.5 rounded-lg text-xs font-bold bg-white border border-slate-300 text-slate-700 hover:bg-slate-100';
      if (bHyb) bHyb.className = mode === 'hybrid' ? activeCls : idleCls;
      if (bStr) bStr.className = mode === 'streets' ? activeCls : idleCls;
      if (bNat) bNat.className = mode === 'native' ? activeCls : idleCls;

      if (mode === 'native') {
        leafEl?.classList.add('hidden');
        natWrap?.classList.remove('hidden');
        const ifr = document.getElementById('googleNativeIframe');
        if (ifr && ifr.dataset.pendingSrc && ifr.src !== ifr.dataset.pendingSrc) {
          ifr.src = ifr.dataset.pendingSrc;
        }
      } else {
        natWrap?.classList.add('hidden');
        leafEl?.classList.remove('hidden');
        if (gmap) {
          if (mode === 'hybrid') {
            gmap.removeLayer(gStreetLayer);
            gHybridLayer.addTo(gmap);
          } else {
            gmap.removeLayer(gHybridLayer);
            gStreetLayer.addTo(gmap);
          }
          setTimeout(() => gmap.invalidateSize(), 60);
        }
      }
    };

    document.getElementById('btnGmapHybrid')?.addEventListener('click', () => setGmapBtnMode('hybrid'));
    document.getElementById('btnGmapStreets')?.addEventListener('click', () => setGmapBtnMode('streets'));
    document.getElementById('btnGmapNative')?.addEventListener('click', () => setGmapBtnMode('native'));
    document.getElementById('btnBackToInteractiveMap')?.addEventListener('click', () => setGmapBtnMode('hybrid'));

    document.getElementById('btnToggleNlscCadastre')?.addEventListener('click', (e) => {
      if (!gmap || !nlscCadastreLayer) return;
      cadastreOn = !cadastreOn;
      if (cadastreOn) nlscCadastreLayer.addTo(gmap);
      else gmap.removeLayer(nlscCadastreLayer);
      e.currentTarget.textContent = `📐 地籍紅線疊圖：${cadastreOn ? '開' : '關'}`;
    });

    document.querySelectorAll('.gf-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.gf-btn').forEach((b) => {
          b.className = 'gf-btn px-3 py-1 rounded-full text-xs font-bold bg-white border border-slate-300 text-slate-700 hover:bg-slate-100';
        });
        btn.className = 'gf-btn px-3 py-1 rounded-full text-xs font-extrabold bg-navy text-white';
        setGmapBtnMode('hybrid');
        renderGoogleMapLayers(btn.dataset.gf);
      });
    });

    document.getElementById('btnZoomSite')?.addEventListener('click', () => {
      setGmapBtnMode('hybrid');
      gmap?.flyTo([23.1458, 120.1058], 16, { duration: 0.65 });
    });
    document.getElementById('btnZoomSea')?.addEventListener('click', () => {
      setGmapBtnMode('hybrid');
      gmap?.flyTo([23.1455, 120.0865], 14, { duration: 0.7 });
    });
    document.getElementById('btnZoomStarwei')?.addEventListener('click', () => {
      setGmapBtnMode('hybrid');
      gmap?.flyTo([23.1595, 120.1058], 14, { duration: 0.7 });
    });
  }

  auth.onReady(() => startPortal());
  auth.boot();
})();
