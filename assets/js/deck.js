(function () {
  'use strict';

  function initDeckController() {
    const slides = Array.from(document.querySelectorAll('.slide'));
    const total = slides.length;
    let current = 0;

    const viewport = document.getElementById('slideViewport');
    const stageWrap = document.getElementById('stageWrap');
    const counterEl = document.getElementById('slideCounter');
    const progressEl = document.getElementById('progressFill');
    const notesDrawer = document.getElementById('notesDrawer');
    const notesBtn = document.getElementById('btnNotes');
    const nConclusion = document.getElementById('noteConclusion');
    const nDetail = document.getElementById('noteDetail');
    const nTransition = document.getElementById('noteTransition');
    const nPace = document.getElementById('notePace');

    const ovModal = document.getElementById('overviewModal');
    const ovGrid = document.getElementById('overviewGrid');
    const searchModal = document.getElementById('deckSearchModal');
    const searchInput = document.getElementById('deckSearchInput');
    const searchResults = document.getElementById('deckSearchResults');
    const deckMapModal = document.getElementById('deckMapModal');

    let deckMap = null;
    let deckHybrid = null;
    let deckStreet = null;
    let deckCadastre = null;
    let deckCadastreOn = true;

    async function openDeckGoogleMap() {
      if (!deckMapModal) return;
      deckMapModal.classList.add('open');
      if (deckMap) {
        setTimeout(() => deckMap.invalidateSize(), 80);
        return;
      }
      if (!window.L) return;
      try {
        const res = await fetch('../data/hub.json');
        const hub = await res.json();
        deckMap = L.map('deckLeafletCanvas').setView([23.1458, 120.1058], 16);
        deckHybrid = L.tileLayer('https://{s}.google.com/vt/lyrs=y&hl=zh-TW&x={x}&y={y}&z={z}', {
          maxZoom: 20,
          subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
          attribution: '&copy; Google Satellite Hybrid',
        }).addTo(deckMap);
        deckStreet = L.tileLayer('https://{s}.google.com/vt/lyrs=m&hl=zh-TW&x={x}&y={y}&z={z}', {
          maxZoom: 20,
          subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
          attribution: '&copy; Google Maps',
        });
        deckCadastre = L.tileLayer(
          'https://wmts.nlsc.gov.tw/wmts/DMAPS/default/GoogleMapsCompatible/{z}/{y}/{x}',
          { maxZoom: 20, opacity: 0.72, attribution: '&copy; NLSC 地籍圖' }
        ).addTo(deckMap);

        (hub.geoAudit?.lines || []).forEach((ln) => {
          L.polyline(ln.coords, { color: ln.color, weight: ln.weight, dashArray: ln.dashArray }).bindTooltip(ln.name, { sticky: true }).addTo(deckMap);
        });

        (hub.parcels || []).forEach((p) => {
          if (!p.lat) return;
          const bg = (p.has_soc1 || p.is_drainage) ? '#DC2626' : p.is_unused ? '#D97706' : '#0284C7';
          if (p.bbox) {
            L.rectangle(p.bbox, { color: bg, weight: 2, fillColor: bg, fillOpacity: 0.28 }).addTo(deckMap);
          }
          const icon = L.divIcon({
            className: '',
            html: `<div class="deck-lot-pin" style="background:${bg}">${p.lot}</div>`,
            iconSize: [50, 22],
            iconAnchor: [25, 11],
          });
          L.marker([p.lat, p.lng], { icon })
            .bindPopup(`<div style="padding:10px 12px;font-family:'Noto Sans TC',sans-serif;font-size:12px;">
              <div style="font-weight:900;color:#051C2C;font-size:13.5px;">下山子寮段 ${p.lot}（${p.area_m2.toLocaleString()} m²）</div>
              <div style="margin:4px 0;">現況：<strong>${p.nlsc_use}</strong> ｜ 議題：<strong style="color:#DC2626">${p.issues}</strong></div>
              <div style="color:#475569;margin-bottom:6px;">${p.warning}</div>
              <a href="https://www.google.com/maps/search/?api=1&query=${p.lat.toFixed(6)},${p.lng.toFixed(6)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;background:#051C2C;color:#38BDF8;padding:4px 8px;border-radius:5px;text-decoration:none;font-weight:800;font-size:11px;">📍 於 Google 地圖開啟導航 ↗</a>
            </div>`)
            .addTo(deckMap);
        });
        setTimeout(() => deckMap.invalidateSize(), 100);
      } catch (err) {
        console.error('載入簡報地圖資料失敗:', err);
      }
    }

    function fitViewport() {
      if (!viewport || !stageWrap) return;
      const rect = stageWrap.getBoundingClientRect();
      if (rect.width < 50 || rect.height < 50) return;
      const pad = 24;
      const scaleX = (rect.width - pad) / 1280;
      const scaleY = (rect.height - pad) / 720;
      const scale = Math.max(0.22, Math.min(scaleX, scaleY, 1.35));
      viewport.style.transform = `scale(${scale})`;
    }

    function showSlide(idx, updateHash = true) {
      current = Math.max(0, Math.min(total - 1, idx));
      slides.forEach((s, i) => s.classList.toggle('active', i === current));
      if (counterEl) counterEl.textContent = `${String(current + 1).padStart(2, '0')} / ${String(total).padStart(2, '0')}`;
      if (progressEl) progressEl.style.width = `${((current + 1) / total) * 100}%`;

      const activeSlide = slides[current];
      if (activeSlide && nConclusion) {
        nConclusion.textContent = activeSlide.dataset.conclusion || '';
        nDetail.textContent = activeSlide.dataset.detail || '';
        nTransition.textContent = activeSlide.dataset.transition || '';
        nPace.textContent = activeSlide.dataset.pace || '建議配速：35–40 秒';
      }

      if (updateHash) {
        history.replaceState(null, '', `#slide-${current + 1}`);
      }
      fitViewport();
    }

    function parseHash() {
      const m = window.location.hash.match(/slide-(\d+)/i);
      if (m) {
        const n = parseInt(m[1], 10) - 1;
        if (!isNaN(n) && n >= 0 && n < total) return n;
      }
      return 0;
    }

    function buildOverview() {
      if (!ovGrid) return;
      ovGrid.innerHTML = '';
      slides.forEach((s, i) => {
        const title = s.dataset.title || s.querySelector('.action-title')?.textContent?.trim() || `第 ${i + 1} 頁`;
        const section = s.dataset.section || '';
        const arch = s.dataset.archetype || '';
        const card = document.createElement('div');
        card.className = 'ov-card' + (i === current ? ' current' : '');
        card.innerHTML = `<div class="ov-num">SLIDE ${String(i + 1).padStart(2, '0')} · ${section}</div>
          <div class="ov-title">${title}</div>
          <div class="ov-meta">${arch}</div>`;
        card.addEventListener('click', () => {
          showSlide(i);
          ovModal.classList.remove('open');
        });
        ovGrid.appendChild(card);
      });
    }

    function runDeckSearch(query) {
      if (!searchResults) return;
      const q = query.trim().toLowerCase();
      const tokens = q.split(/\s+/).filter(Boolean);
      const hits = [];
      slides.forEach((s, i) => {
        const text = (
          s.textContent + ' ' +
          (s.dataset.conclusion || '') + ' ' +
          (s.dataset.detail || '') + ' ' +
          (s.dataset.transition || '')
        ).replace(/\s+/g, ' ');
        const lower = text.toLowerCase();
        if (!tokens.length || tokens.every((t) => lower.includes(t))) {
          hits.push({ idx: i, title: s.dataset.title || `第 ${i + 1} 頁`, section: s.dataset.section || '', text });
        }
      });

      if (!hits.length) {
        searchResults.innerHTML = '<p style="color:#64748B;font-size:13px;padding:12px;">查無符合關鍵字之投影片，請嘗試「六成排水」、「SUS316」、「模組」、「0.8316」或「星崴」。</p>';
        return;
      }

      searchResults.innerHTML = hits
        .map((h) => {
          let snippet = h.text.slice(0, 150);
          if (tokens.length) {
            const pos = h.text.toLowerCase().indexOf(tokens[0]);
            if (pos > 30) snippet = '…' + h.text.slice(pos - 30, pos + 120) + '…';
            tokens.forEach((t) => {
              const esc = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
              snippet = snippet.replace(new RegExp(`(${esc})`, 'gi'), '<mark>$1</mark>');
            });
          }
          return `<div class="search-hit" data-slide="${h.idx}">
            <div style="font-size:11px;font-weight:800;color:#1E3A8A;">第 ${String(h.idx + 1).padStart(2, '0')} 頁 · ${h.section}</div>
            <div style="font-size:13.5px;font-weight:800;color:#051C2C;margin:3px 0;">${h.title}</div>
            <div style="font-size:12px;color:#475569;line-height:1.45;">${snippet}</div>
          </div>`;
        })
        .join('');

      searchResults.querySelectorAll('.search-hit').forEach((el) => {
        el.addEventListener('click', () => {
          showSlide(parseInt(el.dataset.slide, 10));
          searchModal.classList.remove('open');
        });
      });
    }

    // Configurable Executive Briefing Timer (defaults to 600s, supports data-duration-sec e.g. 180s for 3-min Board brief)
    const defaultSec = Number(document.body.dataset.durationSec || 600);
    const defaultMinLabel = Math.round(defaultSec / 60);
    let secondsLeft = defaultSec;
    let timerHandle = null;
    const timerEl = document.getElementById('timerPill');
    function renderTimer() {
      if (!timerEl) return;
      const neg = secondsLeft < 0;
      const abs = Math.abs(secondsLeft);
      const m = String(Math.floor(abs / 60)).padStart(2, '0');
      const s = String(abs % 60).padStart(2, '0');
      timerEl.textContent = (timerHandle ? '⏱ ' : `▶ ${defaultMinLabel}分鐘計時 `) + (neg ? '-' : '') + `${m}:${s}`;
      timerEl.classList.toggle('warning', secondsLeft <= Math.min(120, Math.round(defaultSec * 0.3)) && secondsLeft >= 0);
      timerEl.classList.toggle('overtime', secondsLeft < 0);
    }
    function toggleTimer() {
      if (timerHandle) {
        clearInterval(timerHandle);
        timerHandle = null;
      } else {
        timerHandle = setInterval(() => {
          secondsLeft--;
          renderTimer();
        }, 1000);
      }
      renderTimer();
    }
    if (timerEl) {
      timerEl.addEventListener('click', toggleTimer);
      timerEl.addEventListener('dblclick', () => {
        clearInterval(timerHandle);
        timerHandle = null;
        secondsLeft = defaultSec;
        renderTimer();
      });
      renderTimer();
    }

    // Controls
    document.getElementById('btnPrev')?.addEventListener('click', () => showSlide(current - 1));
    document.getElementById('btnNext')?.addEventListener('click', () => showSlide(current + 1));
    notesBtn?.addEventListener('click', () => {
      notesDrawer.classList.toggle('open');
      notesBtn.classList.toggle('active');
      setTimeout(fitViewport, 220);
    });
    document.getElementById('btnOverview')?.addEventListener('click', () => {
      buildOverview();
      ovModal.classList.add('open');
    });
    document.getElementById('btnDeckMap')?.addEventListener('click', openDeckGoogleMap);
    document.querySelectorAll('[data-open-deck-map]').forEach((b) => b.addEventListener('click', openDeckGoogleMap));
    document.getElementById('deckMapBtnHybrid')?.addEventListener('click', () => {
      if (!deckMap) return;
      deckMap.removeLayer(deckStreet);
      deckHybrid.addTo(deckMap);
    });
    document.getElementById('deckMapBtnStreet')?.addEventListener('click', () => {
      if (!deckMap) return;
      deckMap.removeLayer(deckHybrid);
      deckStreet.addTo(deckMap);
    });
    document.getElementById('deckMapBtnCadastre')?.addEventListener('click', (e) => {
      if (!deckMap || !deckCadastre) return;
      deckCadastreOn = !deckCadastreOn;
      if (deckCadastreOn) deckCadastre.addTo(deckMap);
      else deckMap.removeLayer(deckCadastre);
      e.currentTarget.textContent = `📐 地籍紅線：${deckCadastreOn ? '開' : '關'}`;
    });
    document.getElementById('btnSearch')?.addEventListener('click', () => {
      searchModal.classList.add('open');
      searchInput.focus();
      runDeckSearch(searchInput.value);
    });
    document.getElementById('btnPrint')?.addEventListener('click', () => window.print());
    document.getElementById('btnFullscreen')?.addEventListener('click', () => {
      if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
      else document.exitFullscreen?.();
    });

    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => btn.closest('.modal-backdrop').classList.remove('open'));
    });
    [ovModal, searchModal, deckMapModal].forEach((m) => {
      m?.addEventListener('click', (e) => {
        if (e.target === m) m.classList.remove('open');
      });
    });
    searchInput?.addEventListener('input', (e) => runDeckSearch(e.target.value));

    document.addEventListener('keydown', (e) => {
      if (!window.LSDDAuth?.unlocked) return;
      if (e.target.matches('input, textarea, select')) {
        if (e.key === 'Escape') searchModal.classList.remove('open');
        return;
      }
      if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') {
        e.preventDefault();
        showSlide(current + 1);
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        showSlide(current - 1);
      } else if (e.key === 'n' || e.key === 'N') {
        notesBtn?.click();
      } else if (e.key === 'g' || e.key === 'G') {
        buildOverview();
        ovModal.classList.toggle('open');
      } else if (e.key === 'm' || e.key === 'M') {
        openDeckGoogleMap();
      } else if (e.key === '/' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) {
        e.preventDefault();
        searchModal.classList.add('open');
        searchInput.focus();
        runDeckSearch(searchInput.value);
      } else if (e.key === 'Escape') {
        ovModal.classList.remove('open');
        searchModal.classList.remove('open');
        deckMapModal?.classList.remove('open');
      } else if (e.key === 't' || e.key === 'T') {
        toggleTimer();
      } else if (e.key === 'Home') {
        showSlide(0);
      } else if (e.key === 'End') {
        showSlide(total - 1);
      }
    });

    window.addEventListener('resize', fitViewport);
    window.addEventListener('hashchange', () => showSlide(parseHash(), false));

    showSlide(parseHash(), false);
    setTimeout(fitViewport, 60);
  }

  if (window.LSDDAuth) {
    window.LSDDAuth.onReady(() => initDeckController());
    window.LSDDAuth.boot();
  } else {
    initDeckController();
  }
})();
