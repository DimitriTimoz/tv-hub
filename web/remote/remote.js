/* Timoz TV — Obsidian & Platinum iOS Siri Remote PWA */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);

  const state = {
    ws: null,
    wsConnected: false,
    wsReconnectTimer: null,
    wsPingTimer: null,
    tv: {},
    ha: {},
    activeTab: 'remote',
    activeMediaTab: 'livetv',
    seeking: false,
    draggingVol: false,
    draggingLights: {},
    catalogLoaded: false,
    catalogLoading: false,
    channels: [],
    tvCategory: 'Toutes',
    radios: [],
    resume: [],
    ytCategory: 'tendances',
    ytCache: {},
    ytItems: [],
    jfLoaded: false,
    jfItems: [],
    jfSearchTimer: null,
    toastTimer: null,
    aiLastQuery: '',
    speechRec: null,
  };

  const YT_FALLBACK_QUERIES = {
    tendances: 'documentaire sciences voyage 4k fr',
    documentaires: 'arte documentaire complet',
    tech: 'tech hardware homelab linux fr',
    musique: 'tiny desk concert live session',
    chill: 'ambient chill lofi 4k cinema',
  };

  function esc(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeUrl(url) {
    const clean = String(url || '').trim();
    if (!clean) return '';
    if (clean.startsWith('/') || clean.startsWith('https://') || clean.startsWith('http://')) {
      return clean;
    }
    return '';
  }

  function icon(name, cls = '') {
    if (typeof window.ico === 'function') {
      return window.ico(name, cls);
    }
    return '';
  }

  function haptic(pattern = 12) {
    if (navigator.vibrate) {
      try {
        navigator.vibrate(pattern);
      } catch (_) {}
    }
  }

  function fmtDur(seconds) {
    const s = Math.max(0, Math.floor(Number(seconds) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
    return `${m}:${String(sec).padStart(2, '0')}`;
  }

  function showToast(message, isError = false, iconName = '') {
    const el = $('r-toast');
    if (!el) return;
    const icoName = iconName || (isError ? 'alert-circle' : 'check');
    el.innerHTML = `${icon(icoName, 'ico-sm')}<span>${esc(message)}</span>`;
    el.classList.toggle('error', Boolean(isError));
    el.classList.add('show');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      el.classList.remove('show');
    }, 2400);
  }

  function isBlockedEntity(payload) {
    const serialized = JSON.stringify(payload || '').toLowerCase();
    return serialized.includes('switch.lit') || serialized.includes('lit_comportement') || serialized.includes('lit_identifier');
  }

  async function apiJson(url, opts = {}) {
    const res = await fetch(url, opts);
    if (!res.ok) {
      let detail = `Erreur ${res.status}`;
      try {
        const err = await res.json();
        if (err && err.detail) detail = String(err.detail);
      } catch (_) {}
      throw new Error(detail);
    }
    return res.json();
  }

  function sendCmd(command, data = {}, silent = false) {
    if (!silent) haptic(12);
    if (state.ws && state.ws.readyState === WebSocket.OPEN) {
      state.ws.send(JSON.stringify({ type: 'command', command, data }));
      return Promise.resolve({ ok: true });
    }
    return fetch('/api/tv/command', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ command, data }),
    })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .catch(() => ({ ok: false }));
  }

  async function callHA(domain, service, serviceData = {}, feedbackLabel = '') {
    if (isBlockedEntity(serviceData)) {
      showToast('Entité protégée bloquée', true);
      return;
    }
    haptic(12);
    try {
      await apiJson('/api/ha/service', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domain, service, service_data: serviceData }),
      });
      if (feedbackLabel) showToast(feedbackLabel);
    } catch (err) {
      showToast(err.message || 'Home Assistant indisponible', true);
    }
  }

  async function playYouTubeUrl(rawUrl, displayTitle = '') {
    const url = String(rawUrl || '').trim();
    if (!url) return false;
    haptic(14);
    showToast(displayTitle ? `Envoi : ${displayTitle}` : 'Envoi de la vidéo vers la TV…', false, 'youtube');
    try {
      await apiJson('/api/youtube/play', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      showToast(displayTitle ? `Lecture TV : ${displayTitle}` : 'Lecture lancée sur la TV', false, 'check');
      return true;
    } catch (err) {
      showToast(err.message || 'Impossible de lancer la vidéo', true);
      return false;
    }
  }

  // =========================================================================
  // WebSocket & Initial State Bootstrap
  // =========================================================================
  function updateConnVisual() {
    const dot = $('r-conn-dot');
    if (!dot) return;
    const isStandby = state.tv.power === 'standby';
    dot.classList.toggle('ok', state.wsConnected && !isStandby);
    dot.classList.toggle('standby', state.wsConnected && isStandby);
  }

  async function bootstrapState() {
    try {
      const data = await apiJson('/api/state');
      if (data && data.tv) state.tv = data.tv;
      if (data && (data.ha || data.ha_entities)) state.ha = data.ha || data.ha_entities;
      renderAll();
    } catch (_) {}
  }

  function connectWS() {
    clearTimeout(state.wsReconnectTimer);
    if (state.ws && (state.ws.readyState === WebSocket.OPEN || state.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}/ws/remote`);
    state.ws = ws;

    ws.onopen = () => {
      state.wsConnected = true;
      updateConnVisual();
      clearInterval(state.wsPingTimer);
      state.wsPingTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping' }));
        }
      }, 25000);
    };

    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        if (msg.type === 'init') {
          state.tv = msg.state || {};
          state.ha = msg.ha_entities || msg.ha || {};
          renderAll();
        } else if (msg.type === 'tv_state') {
          state.tv = msg.state || {};
          renderTV();
        } else if (msg.type === 'ha_entities') {
          state.ha = msg.entities || {};
          renderHome();
        } else if (msg.type === 'ai_overlay') {
          renderAIReply(msg.query || state.aiLastQuery, msg.state === 'thinking' ? 'Réflexion avec Ollama…' : (msg.reply || ''));
        }
      } catch (_) {}
    };

    ws.onclose = () => {
      state.wsConnected = false;
      clearInterval(state.wsPingTimer);
      updateConnVisual();
      if (!$('r-np-sub').textContent || state.tv.power !== 'standby') {
        $('r-np-sub').textContent = 'Reconnexion…';
      }
      state.wsReconnectTimer = setTimeout(connectWS, 2200);
    };

    ws.onerror = () => {
      try {
        ws.close();
      } catch (_) {}
    };
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (!state.ws || state.ws.readyState !== WebSocket.OPEN) {
        connectWS();
      }
      bootstrapState();
    }
  });

  // =========================================================================
  // Rendering: TV State (Tab 1 + Shared Indicators)
  // =========================================================================
  function renderAll() {
    renderTV();
    renderHome();
  }

  function renderTV() {
    const tv = state.tv || {};
    const isStandby = tv.power === 'standby';
    const isPlaying = tv.playback_state === 'playing';
    const isLive = tv.source_type === 'livetv' || Boolean(tv.is_live);
    const dur = Number(tv.duration || 0);
    const pos = Number(tv.position || 0);
    const vol = Math.max(0, Math.min(100, Math.round(Number(tv.volume ?? 60))));
    const muted = Boolean(tv.muted);

    updateConnVisual();

    // Compact Header Now Playing
    $('r-np-title').textContent = tv.title || 'Timoz TV';
    const defaultSub = isStandby
      ? 'TV en veille'
      : (tv.active_audio_label || 'HDMI');
    $('r-np-sub').textContent = state.wsConnected
      ? (tv.subtitle || defaultSub)
      : 'Reconnexion…';

    const art = $('r-np-art');
    const artUrl = safeUrl(tv.artwork_url);
    if (artUrl) {
      if (art.dataset.url !== artUrl) {
        art.dataset.url = artUrl;
        art.innerHTML = `<img src="${esc(artUrl)}" alt="" />`;
      }
    } else {
      delete art.dataset.url;
      const fallbackIco = tv.source_type === 'radio' || tv.source_type === 'music'
        ? 'music'
        : (tv.source_type === 'youtube' ? 'youtube' : (tv.source_type === 'jellyfin' ? 'film' : 'tv'));
      art.innerHTML = icon(fallbackIco);
    }

    $('r-power-btn').classList.toggle('standby', isStandby);

    // Contextual Bar: Live TV vs Scrubber vs Quick Shortcuts
    const seekEl = $('r-ctx-seek');
    const liveEl = $('r-ctx-live');
    const quickEl = $('r-ctx-quick');

    if (isLive) {
      liveEl.classList.remove('hidden');
      seekEl.classList.add('hidden');
      quickEl.classList.add('hidden');
      $('r-live-ch-name').textContent = tv.title || 'TV Direct';
    } else if (dur > 0) {
      seekEl.classList.remove('hidden');
      liveEl.classList.add('hidden');
      quickEl.classList.add('hidden');
      if (!state.seeking) {
        $('r-seek-slider').max = String(Math.floor(dur));
        $('r-seek-slider').value = String(Math.floor(pos));
        $('r-pos-txt').textContent = fmtDur(pos);
        $('r-dur-txt').textContent = fmtDur(dur);
      }
    } else {
      quickEl.classList.remove('hidden');
      seekEl.classList.add('hidden');
      liveEl.classList.add('hidden');
    }

    // Volume Rail & Chip
    if (!state.draggingVol) {
      updateVolumeVisuals(vol, muted);
    }

    // Physical Key States
    const pipActive = Boolean(tv.pip_active);
    $('r-pip-btn').classList.toggle('active', pipActive);
    $('r-quick-pip-btn').classList.toggle('active', pipActive);
    $('r-mute-btn').classList.toggle('muted', muted);

    const playBtn = $('r-play-btn');
    playBtn.innerHTML = `${icon(isPlaying ? 'pause' : 'play-pause')}<span>${isPlaying ? 'Pause' : 'Lecture'}</span>`;

    // Sync Maison TV toggles & Audio Sinks
    $('r-ambilight-btn').classList.toggle('active', Boolean(tv.ambilight_hue));
    $('r-home-pip-btn').classList.toggle('active', pipActive);
    $('r-audio-vol-label').textContent = muted ? 'Muet' : `${vol}%`;

    const haBadge = $('r-ha-badge');
    const haConnected = Boolean(tv.ha_connected);
    haBadge.classList.toggle('ok', haConnected);
    $('r-ha-badge-txt').textContent = haConnected ? 'HA connecté' : 'HA local';

    renderAudioSinks(tv.audio_sinks || []);
    if (state.activeTab === 'media') {
      highlightPlayingMedia();
    }
  }

  function updateVolumeVisuals(vol, muted) {
    const safeVol = Math.max(0, Math.min(100, Math.round(vol)));
    $('r-vol-rail-fill').style.height = `${muted ? 0 : safeVol}%`;
    const chip = $('r-pad-vol-chip');
    chip.classList.toggle('muted', Boolean(muted));
    chip.innerHTML = `${icon(muted ? 'volume-x' : 'volume-2')}<span>${muted ? 'Muet' : `${safeVol}%`}</span>`;
  }

  function renderAudioSinks(sinks) {
    const wrap = $('r-sink-chips');
    if (!wrap) return;
    if (!sinks.length) {
      wrap.innerHTML = `<div class="r-val" style="padding:4px 2px;">${esc(state.tv.active_audio_label || 'HDMI')}</div>`;
      return;
    }
    wrap.innerHTML = sinks.map((s) => `
      <button class="r-sink-btn ${s.is_default ? 'active' : ''}" type="button" data-sink="${esc(s.name)}">
        <span>${esc(s.label || s.name)}</span>
        ${s.is_default ? icon('check', 'ico-sm') : ''}
      </button>
    `).join('');
    wrap.querySelectorAll('[data-sink]').forEach((btn) => {
      btn.onclick = () => {
        sendCmd('set_audio_output', { sink: btn.dataset.sink });
        showToast(`Sortie audio : ${btn.textContent.trim()}`);
      };
    });
  }

  // =========================================================================
  // Rendering: Maison (Tab 3 — HA Entities)
  // =========================================================================
  function renderLightControl(entityId, sliderId, valId, toggleId, offText) {
    const ent = state.ha[entityId];
    const slider = $(sliderId);
    const valEl = $(valId);
    const toggleBtn = $(toggleId);
    if (!ent || !slider || !valEl) return;
    const isOn = ent.state === 'on';
    const rawBri = ent.attributes && ent.attributes.brightness;
    const pct = isOn ? Math.max(1, Math.round(((Number(rawBri ?? 255)) / 255) * 100)) : 0;
    if (!state.draggingLights[entityId]) {
      slider.value = String(pct);
      valEl.textContent = isOn ? `${pct}%` : offText;
    }
    if (toggleBtn) toggleBtn.classList.toggle('on', isOn);
  }

  function renderHome() {
    renderLightControl('light.lampe', 'r-salon-slider', 'r-salon-val', 'r-salon-toggle', 'Éteint');
    renderLightControl('light.plafond', 'r-chambre-slider', 'r-chambre-val', 'r-chambre-toggle', 'Éteinte');

    const privacy = state.ha['input_boolean.mode_vie_privee_salon'];
    const privacyOn = Boolean(privacy && privacy.state === 'on');
    $('r-privacy-btn').classList.toggle('active', privacyOn);
  }

  // =========================================================================
  // Tab 1 : Siri Remote Touchpad Gestures + Right Volume Rail
  // =========================================================================
  function initTouchpad() {
    const surface = $('r-touch-surface');
    const ring = $('r-touch-ring');
    const hint = $('r-touch-hint');
    const ripple = $('r-touch-ripple');
    const SWIPE_THRESHOLD = 32;
    const DOUBLE_TAP_MS = 230;

    let pointerId = null;
    let startX = 0;
    let startY = 0;
    let moved = false;
    let tapTimer = null;
    let hintTimer = null;
    const cueTimers = {};

    function flashCue(dir) {
      const cue = surface.querySelector(`.r-dir-cue[data-dir="${dir}"]`);
      if (!cue) return;
      cue.classList.add('lit');
      clearTimeout(cueTimers[dir]);
      cueTimers[dir] = setTimeout(() => cue.classList.remove('lit'), 220);
    }

    function flashHint(text) {
      hint.textContent = text;
      hint.classList.add('flash');
      ring.classList.add('pulse');
      clearTimeout(hintTimer);
      hintTimer = setTimeout(() => {
        ring.classList.remove('pulse');
        hint.classList.remove('flash');
        hint.textContent = 'Glisser · Tap OK · 2× Lecture';
      }, 360);
    }

    function triggerRipple(clientX, clientY) {
      const rect = surface.getBoundingClientRect();
      ripple.style.left = `${clientX - rect.left}px`;
      ripple.style.top = `${clientY - rect.top}px`;
      ripple.classList.remove('animate');
      void ripple.offsetWidth;
      ripple.classList.add('animate');
    }

    surface.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      pointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      moved = false;
      surface.setPointerCapture(e.pointerId);
    });

    surface.addEventListener('pointermove', (e) => {
      if (pointerId !== e.pointerId) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (Math.abs(dx) >= SWIPE_THRESHOLD || Math.abs(dy) >= SWIPE_THRESHOLD) {
        moved = true;
        clearTimeout(tapTimer);
        tapTimer = null;
        let dir;
        if (Math.abs(dx) >= Math.abs(dy)) {
          dir = dx > 0 ? 'right' : 'left';
        } else {
          dir = dy > 0 ? 'down' : 'up';
        }
        sendCmd(dir);
        flashCue(dir);
        startX = e.clientX;
        startY = e.clientY;
      }
    });

    function endTouch(e, cancelled) {
      if (pointerId !== e.pointerId) return;
      pointerId = null;
      if (cancelled || moved) return;

      triggerRipple(e.clientX, e.clientY);
      if (tapTimer) {
        clearTimeout(tapTimer);
        tapTimer = null;
        haptic([12, 35, 16]);
        sendCmd('play_pause', {}, true);
        flashHint('Lecture / Pause');
      } else {
        tapTimer = setTimeout(() => {
          tapTimer = null;
          sendCmd('select');
          flashHint('OK');
        }, DOUBLE_TAP_MS);
      }
    }

    surface.addEventListener('pointerup', (e) => endTouch(e, false));
    surface.addEventListener('pointercancel', (e) => endTouch(e, true));

    // Dedicated Right Edge Tactile Volume Rail
    const rail = $('r-vol-rail');
    const hud = $('r-vol-hud');
    const hudVal = $('r-vol-hud-val');
    let railPointer = null;
    let railStartY = 0;
    let railStartVol = 60;
    let railCurrentVol = 60;
    let railMoved = false;
    let lastSentTs = 0;
    let lastHapticBucket = -1;
    let hudHideTimer = null;

    function showVolHud(vol) {
      hudVal.textContent = `${vol}%`;
      hud.classList.remove('hidden');
      clearTimeout(hudHideTimer);
    }

    function hideVolHud() {
      clearTimeout(hudHideTimer);
      hudHideTimer = setTimeout(() => hud.classList.add('hidden'), 450);
    }

    rail.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      railPointer = e.pointerId;
      railStartY = e.clientY;
      railStartVol = Math.max(0, Math.min(100, Math.round(Number(state.tv.volume ?? 60))));
      railCurrentVol = railStartVol;
      railMoved = false;
      lastHapticBucket = Math.floor(railStartVol / 5);
      state.draggingVol = true;
      rail.classList.add('dragging');
      rail.setPointerCapture(e.pointerId);
    });

    rail.addEventListener('pointermove', (e) => {
      if (railPointer !== e.pointerId) return;
      const dy = e.clientY - railStartY;
      if (Math.abs(dy) > 6) railMoved = true;
      if (!railMoved) return;
      const h = Math.max(120, rail.clientHeight * 0.72);
      const delta = Math.round((-dy / h) * 100);
      const next = Math.max(0, Math.min(100, railStartVol + delta));
      if (next !== railCurrentVol) {
        railCurrentVol = next;
        updateVolumeVisuals(next, false);
        showVolHud(next);
        const bucket = Math.floor(next / 5);
        if (bucket !== lastHapticBucket) {
          lastHapticBucket = bucket;
          haptic(8);
        }
        const now = Date.now();
        if (now - lastSentTs >= 90) {
          lastSentTs = now;
          sendCmd('volume_set', { volume: next }, true);
        }
      }
    });

    function finishRail(e, cancelled) {
      if (railPointer !== e.pointerId) return;
      railPointer = null;
      rail.classList.remove('dragging');
      if (!cancelled) {
        if (railMoved) {
          sendCmd('volume_set', { volume: railCurrentVol }, true);
        } else {
          const rect = rail.getBoundingClientRect();
          const isUpper = (e.clientY - rect.top) < rect.height / 2;
          const next = Math.max(0, Math.min(100, railStartVol + (isUpper ? 5 : -5)));
          sendCmd(isUpper ? 'volume_up' : 'volume_down', { delta: isUpper ? 5 : -5 });
          updateVolumeVisuals(next, false);
          showVolHud(next);
        }
      }
      hideVolHud();
      setTimeout(() => {
        state.draggingVol = false;
      }, 220);
    }

    rail.addEventListener('pointerup', (e) => finishRail(e, false));
    rail.addEventListener('pointercancel', (e) => finishRail(e, true));

    // Mode Toggle (Tactile vs D-Pad)
    function setPadMode(mode) {
      const isDpad = mode === 'dpad';
      $('r-mode-touch').classList.toggle('active', !isDpad);
      $('r-mode-dpad').classList.toggle('active', isDpad);
      $('r-touchpad').classList.toggle('hidden', isDpad);
      $('r-dpad').classList.toggle('hidden', !isDpad);
      $('r-pad-stage').classList.toggle('dpad-mode', isDpad);
      try {
        localStorage.setItem('timoz_remote_pad_mode', isDpad ? 'dpad' : 'touch');
      } catch (_) {}
    }

    $('r-mode-touch').onclick = () => {
      haptic(8);
      setPadMode('touch');
    };
    $('r-mode-dpad').onclick = () => {
      haptic(8);
      setPadMode('dpad');
    };

    try {
      if (localStorage.getItem('timoz_remote_pad_mode') === 'dpad') {
        setPadMode('dpad');
      }
    } catch (_) {}
  }

  // =========================================================================
  // Tab 1 : Physical Keys, Home Long-Press, Seek & Zapping
  // =========================================================================
  function initRemoteKeys() {
    document.querySelectorAll('[data-cmd]').forEach((btn) => {
      btn.onclick = () => {
        const cmd = btn.dataset.cmd;
        const delta = btn.dataset.delta !== undefined ? Number(btn.dataset.delta) : undefined;
        sendCmd(cmd, delta !== undefined ? { delta } : {});
      };
    });

    document.querySelectorAll('[data-app]').forEach((btn) => {
      btn.onclick = () => {
        const app = btn.dataset.app;
        sendCmd('launch_app', { app });
        const label = btn.textContent.trim();
        if (label) showToast(`TV : ${label}`);
      };
    });

    $('r-cc-btn').onclick = () => sendCmd('control_center');
    $('r-power-btn').onclick = () => sendCmd('power_toggle');
    $('r-ch-down').onclick = () => sendCmd('channel_down');
    $('r-ch-up').onclick = () => sendCmd('channel_up');
    $('r-vol-down').onclick = () => sendCmd('volume_down', { delta: -5 });
    $('r-vol-up').onclick = () => sendCmd('volume_up', { delta: 5 });
    $('r-mute-btn').onclick = () => sendCmd('mute');

    const togglePip = () => sendCmd('show_camera_pip', { show: !state.tv.pip_active, duration: 22 });
    $('r-pip-btn').onclick = togglePip;
    $('r-quick-pip-btn').onclick = togglePip;
    $('r-home-pip-btn').onclick = togglePip;

    // Home Button: Short Tap = Home, Long Press = Control Center
    const homeBtn = $('r-home-btn');
    let homeTimer = null;
    let homeLongFired = false;

    homeBtn.addEventListener('pointerdown', (e) => {
      homeLongFired = false;
      homeBtn.setPointerCapture(e.pointerId);
      homeTimer = setTimeout(() => {
        homeTimer = null;
        homeLongFired = true;
        haptic([16, 30, 16]);
        sendCmd('control_center', {}, true);
        showToast('Centre de contrôle', false, 'sliders');
      }, 480);
    });

    homeBtn.addEventListener('pointerup', () => {
      if (homeTimer) {
        clearTimeout(homeTimer);
        homeTimer = null;
        if (!homeLongFired) sendCmd('home');
      }
    });

    homeBtn.addEventListener('pointercancel', () => {
      clearTimeout(homeTimer);
      homeTimer = null;
    });

    // Seek Scrubber
    const seekSlider = $('r-seek-slider');
    seekSlider.addEventListener('pointerdown', () => {
      state.seeking = true;
    });
    seekSlider.addEventListener('input', (e) => {
      $('r-pos-txt').textContent = fmtDur(Number(e.target.value));
    });
    seekSlider.addEventListener('change', (e) => {
      state.seeking = false;
      sendCmd('seek', { position: Number(e.target.value) });
    });
    seekSlider.addEventListener('pointercancel', () => {
      state.seeking = false;
    });
  }

  // =========================================================================
  // Tab 2 : Médias (TV Direct, YouTube, Cinéma, Radios)
  // =========================================================================
  function channelMonogram(ch) {
    const id = String(ch.id || '').toLowerCase();
    const map = {
      tf1: 'TF1',
      france2: 'F2',
      france3: 'F3',
      france4: 'F4',
      france5: 'F5',
      m6: 'M6',
      arte: 'ARTE',
      w9: 'W9',
      tmc: 'TMC',
      tf1series: 'TF1S',
      franceinfo: 'INFO',
      france24: 'F24',
      euronews: 'EURO',
      bfmtv: 'BFM',
      lequipe: 'EQP',
      rmcdecouverte: 'RMCD',
      rmcstory: 'RMCS',
      lcp: 'LCP',
      m6music: 'M6M',
      tv5monde: 'TV5',
    };
    if (map[id]) return map[id];
    const clean = String(ch.name || 'TV').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    return clean.slice(0, 4) || 'TV';
  }

  async function loadCatalog(force = false) {
    if (state.catalogLoading) return;
    if (state.catalogLoaded && !force) return;
    state.catalogLoading = true;

    const refreshBtn = $('r-media-refresh');
    if (refreshBtn) refreshBtn.innerHTML = icon('loader', 'ico-spin');

    let catalog = null;
    try {
      catalog = await apiJson('/api/remote/catalog');
    } catch (_) {
      catalog = null;
    }

    if (catalog) {
      if (Array.isArray(catalog.channels)) state.channels = catalog.channels;
      if (Array.isArray(catalog.radios)) state.radios = catalog.radios;
      if (Array.isArray(catalog.resume)) state.resume = catalog.resume;
      if (Array.isArray(catalog.youtube_trending) && catalog.youtube_trending.length) {
        state.ytCache.tendances = catalog.youtube_trending;
      }
    }

    // Graceful fallbacks if any section is missing
    const fallbacks = [];
    if (!state.channels.length) {
      fallbacks.push(
        apiJson('/api/iptv/channels')
          .then((d) => { if (Array.isArray(d.channels)) state.channels = d.channels; })
          .catch(() => {})
      );
    }
    if (!state.radios.length) {
      fallbacks.push(
        apiJson('/api/music/overview')
          .then((d) => { if (Array.isArray(d.radios)) state.radios = d.radios; })
          .catch(() => {})
      );
    }
    if (!state.resume.length) {
      fallbacks.push(
        apiJson('/api/jellyfin/library?filter_mode=resume&limit=12')
          .then((d) => { if (Array.isArray(d.items)) state.resume = d.items; })
          .catch(() => {})
      );
    }
    if (fallbacks.length) {
      await Promise.all(fallbacks);
    }

    state.catalogLoaded = true;
    state.catalogLoading = false;
    if (refreshBtn) refreshBtn.innerHTML = icon('refresh');

    renderChannels();
    renderRadios();
    renderResume();
    if (state.activeMediaTab === 'youtube') {
      loadYouTubeCategory(state.ytCategory, force);
    } else if (state.activeMediaTab === 'cinema' && (!state.jfLoaded || force)) {
      searchJellyfin($('r-jf-query').value.trim());
    }
  }

  function renderChannels() {
    const catsEl = $('r-tv-cats');
    const gridEl = $('r-tv-grid');
    if (!catsEl || !gridEl) return;

    const filter = ($('r-tv-filter').value || '').trim().toLowerCase();
    $('r-tv-filter-clear').classList.toggle('hidden', !filter);

    const catSet = new Set(['Toutes']);
    state.channels.forEach((c) => {
      if (c.category) catSet.add(c.category);
    });
    const cats = Array.from(catSet);
    if (!catSet.has(state.tvCategory)) state.tvCategory = 'Toutes';

    catsEl.innerHTML = cats.map((cat) => `
      <button class="r-chip ${cat === state.tvCategory ? 'active' : ''}" type="button" data-tv-cat="${esc(cat)}">${esc(cat)}</button>
    `).join('');
    catsEl.querySelectorAll('[data-tv-cat]').forEach((b) => {
      b.onclick = () => {
        haptic(8);
        state.tvCategory = b.dataset.tvCat;
        renderChannels();
      };
    });

    const filtered = state.channels.filter((ch) => {
      if (state.tvCategory !== 'Toutes' && ch.category !== state.tvCategory) return false;
      if (!filter) return true;
      const hay = `${ch.name || ''} ${ch.category || ''} ${ch.id || ''}`.toLowerCase();
      return hay.includes(filter);
    });

    if (!filtered.length) {
      gridEl.innerHTML = `<div class="r-empty" style="grid-column:1/-1;">${icon('tv')}<span>Aucune chaîne trouvée</span></div>`;
      return;
    }

    const curTitle = String(state.tv.title || '').toLowerCase();
    gridEl.innerHTML = filtered.map((ch) => {
      const mono = channelMonogram(ch);
      const isPlaying = state.tv.source_type === 'livetv' && curTitle === String(ch.name || '').toLowerCase();
      const accent = /^#[0-9a-fA-F]{3,8}$/.test(String(ch.accent || '')) ? ch.accent : '#ffffff';
      return `
        <button class="r-ch-card ${isPlaying ? 'playing' : ''}" type="button" data-ch-id="${esc(ch.id)}" data-ch-name="${esc(ch.name)}">
          <div class="r-ch-mono">
            <span>${esc(mono)}</span>
            <span class="r-ch-mono-bar" style="background:${esc(accent)};"></span>
          </div>
          <div class="r-ch-info">
            <div class="r-ch-name">${esc(ch.name)}</div>
            <div class="r-ch-meta">${esc(ch.category || 'Direct')}${ch.quality ? ` · ${esc(ch.quality)}` : ''}</div>
          </div>
        </button>
      `;
    }).join('');

    gridEl.querySelectorAll('[data-ch-id]').forEach((btn) => {
      btn.onclick = () => {
        const chId = btn.dataset.chId;
        const chName = btn.dataset.chName;
        sendCmd('play_iptv', { channel_id: chId });
        showToast(`TV Direct : ${chName}`, false, 'tv');
      };
    });
  }

  async function loadYouTubeCategory(cat, force = false) {
    state.ytCategory = cat;
    $('r-yt-cats').querySelectorAll('[data-yt-cat]').forEach((b) => {
      b.classList.toggle('active', b.dataset.ytCat === cat);
    });

    if (!force && Array.isArray(state.ytCache[cat]) && state.ytCache[cat].length) {
      state.ytItems = state.ytCache[cat];
      renderYouTubeGrid();
      return;
    }

    const grid = $('r-yt-grid');
    grid.innerHTML = `<div class="r-empty" style="grid-column:1/-1;">${icon('loader', 'ico-spin')}<span>Chargement YouTube…</span></div>`;

    let items = [];
    try {
      const data = await apiJson(`/api/youtube/feed?category=${encodeURIComponent(cat)}&limit=16`);
      items = data.items || data.videos || (Array.isArray(data) ? data : []);
    } catch (_) {
      items = [];
    }

    if (!items.length) {
      const fallbackQ = YT_FALLBACK_QUERIES[cat] || cat;
      try {
        const data = await apiJson(`/api/youtube/search?q=${encodeURIComponent(fallbackQ)}&limit=12`);
        items = data.items || data.videos || (Array.isArray(data) ? data : []);
      } catch (_) {
        items = [];
      }
    }

    state.ytCache[cat] = items;
    state.ytItems = items;
    renderYouTubeGrid();
  }

  async function searchYouTube(query) {
    const clean = query.trim();
    if (!clean) {
      loadYouTubeCategory(state.ytCategory);
      return;
    }
    const grid = $('r-yt-grid');
    grid.innerHTML = `<div class="r-empty" style="grid-column:1/-1;">${icon('loader', 'ico-spin')}<span>Recherche « ${esc(clean)} »…</span></div>`;
    $('r-yt-cats').querySelectorAll('[data-yt-cat]').forEach((b) => b.classList.remove('active'));

    try {
      const data = await apiJson(`/api/youtube/search?q=${encodeURIComponent(clean)}&limit=12`);
      state.ytItems = data.items || data.videos || (Array.isArray(data) ? data : []);
    } catch (err) {
      state.ytItems = [];
      showToast(err.message || 'Recherche YouTube indisponible', true);
    }
    renderYouTubeGrid();
  }

  function renderYouTubeGrid() {
    const grid = $('r-yt-grid');
    if (!grid) return;
    if (!state.ytItems.length) {
      grid.innerHTML = `<div class="r-empty" style="grid-column:1/-1;">${icon('youtube')}<span>Aucune vidéo trouvée</span></div>`;
      return;
    }

    grid.innerHTML = state.ytItems.map((v, idx) => {
      const thumb = safeUrl(v.thumbnail || (v.id ? `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg` : ''));
      const dur = Number(v.duration || 0);
      const url = v.webpage_url || v.url || (v.id ? `https://www.youtube.com/watch?v=${v.id}` : '');
      return `
        <button class="r-yt-card" type="button" data-yt-idx="${idx}" data-yt-url="${esc(url)}" data-yt-title="${esc(v.title || 'Vidéo')}">
          <div class="r-yt-thumb">
            ${thumb ? `<img src="${esc(thumb)}" loading="lazy" alt="" />` : ''}
            ${dur > 0 ? `<span class="r-yt-dur">${esc(fmtDur(dur))}</span>` : ''}
          </div>
          <div class="r-yt-meta">
            <div class="r-yt-title">${esc(v.title || 'Vidéo YouTube')}</div>
            <div class="r-yt-chan">${esc(v.channel || v.uploader || 'YouTube')}</div>
          </div>
        </button>
      `;
    }).join('');

    grid.querySelectorAll('[data-yt-url]').forEach((card) => {
      card.onclick = () => {
        playYouTubeUrl(card.dataset.ytUrl, card.dataset.ytTitle);
      };
    });
  }

  function renderResume() {
    const wrap = $('r-jf-resume-wrap');
    const row = $('r-jf-resume');
    if (!wrap || !row) return;
    if (!state.resume.length) {
      wrap.classList.add('hidden');
      return;
    }
    wrap.classList.remove('hidden');
    row.innerHTML = state.resume.map((item) => {
      const img = safeUrl(item.backdrop_url || item.poster_url || item.series_poster_url);
      const pct = Math.max(0, Math.min(100, Number(item.played_percentage || 0)));
      const sub = item.series_name
        ? `${item.series_name}${item.season_number ? ` · S${item.season_number}E${item.episode_number || 1}` : ''}`
        : (item.year ? String(item.year) : (item.runtime_minutes ? `${item.runtime_minutes} min` : 'Reprendre'));
      return `
        <button class="r-resume-card" type="button" data-jf-play="${esc(item.id)}" data-jf-title="${esc(item.name)}">
          <div class="r-resume-img">
            ${img ? `<img src="${esc(img)}" loading="lazy" alt="" />` : ''}
            ${pct > 1 ? `<div class="r-prog-bar"><span style="width:${pct}%"></span></div>` : ''}
          </div>
          <div class="r-resume-meta">
            <div class="r-resume-title">${esc(item.name || 'Sans titre')}</div>
            <div class="r-resume-sub">${esc(sub)}</div>
          </div>
        </button>
      `;
    }).join('');

    row.querySelectorAll('[data-jf-play]').forEach((btn) => {
      btn.onclick = () => {
        sendCmd('play_jellyfin', { item_id: btn.dataset.jfPlay });
        showToast(`Lecture : ${btn.dataset.jfTitle}`, false, 'film');
      };
    });
  }

  async function searchJellyfin(query) {
    const grid = $('r-jf-grid');
    const lbl = $('r-jf-list-lbl');
    if (!grid) return;

    const clean = (query || '').trim();
    $('r-jf-clear').classList.toggle('hidden', !clean);
    lbl.innerHTML = clean
      ? `${icon('search')} Résultats « ${esc(clean)} »`
      : `${icon('film')} Bibliothèque`;
    grid.innerHTML = `<div class="r-empty">${icon('loader', 'ico-spin')}<span>Chargement Jellyfin…</span></div>`;

    try {
      const qs = new URLSearchParams({ limit: '20' });
      if (clean) {
        qs.set('q', clean);
        qs.set('query', clean);
      }
      const data = await apiJson(`/api/jellyfin/library?${qs.toString()}`);
      state.jfItems = data.items || (Array.isArray(data) ? data : []);
      state.jfLoaded = true;
    } catch (err) {
      state.jfItems = [];
      showToast(err.message || 'Jellyfin indisponible', true);
    }
    renderJellyfinList();
  }

  function renderJellyfinList() {
    const grid = $('r-jf-grid');
    if (!grid) return;
    if (!state.jfItems.length) {
      grid.innerHTML = `<div class="r-empty">${icon('film')}<span>Aucun titre trouvé</span></div>`;
      return;
    }

    grid.innerHTML = state.jfItems.map((item) => {
      const img = safeUrl(item.poster_url || item.series_poster_url || item.backdrop_url);
      const typeLbl = item.type === 'Series' ? 'Série' : (item.type === 'Episode' ? 'Épisode' : 'Film');
      const metaParts = [typeLbl];
      if (item.year) metaParts.push(String(item.year));
      if (item.runtime_minutes) metaParts.push(`${item.runtime_minutes} min`);
      return `
        <div class="r-jf-item">
          <button class="r-jf-main" type="button" data-jf-play="${esc(item.id)}" data-jf-title="${esc(item.name)}">
            <div class="r-jf-poster">
              ${img ? `<img src="${esc(img)}" loading="lazy" alt="" />` : icon('film')}
            </div>
            <div class="r-jf-info">
              <div class="r-jf-title">${esc(item.name || 'Sans titre')}</div>
              <div class="r-jf-sub">
                <span>${esc(metaParts.join(' · '))}</span>
                ${item.rating ? `<span>·</span>${icon('star')}<span>${esc(item.rating)}</span>` : ''}
              </div>
            </div>
          </button>
          <div class="r-jf-actions">
            <button class="r-jf-detail-btn" type="button" title="Ouvrir la fiche sur la TV" aria-label="Fiche" data-jf-detail="${esc(item.id)}" data-jf-title="${esc(item.name)}">
              ${icon('list', 'ico-sm')}
            </button>
            <button class="r-jf-play-btn" type="button" title="Lancer sur la TV" aria-label="Lire" data-jf-play="${esc(item.id)}" data-jf-title="${esc(item.name)}">
              ${icon('play', 'ico-sm')}
            </button>
          </div>
        </div>
      `;
    }).join('');

    grid.querySelectorAll('[data-jf-play]').forEach((btn) => {
      btn.onclick = () => {
        sendCmd('play_jellyfin', { item_id: btn.dataset.jfPlay });
        showToast(`Lecture TV : ${btn.dataset.jfTitle}`, false, 'film');
      };
    });

    grid.querySelectorAll('[data-jf-detail]').forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        sendCmd('open_detail', { item_id: btn.dataset.jfDetail });
        showToast(`Fiche TV : ${btn.dataset.jfTitle}`, false, 'list');
      };
    });
  }

  function renderRadios() {
    const grid = $('r-radios-grid');
    if (!grid) return;
    if (!state.radios.length) {
      grid.innerHTML = `<div class="r-empty">${icon('music')}<span>Aucune radio disponible</span></div>`;
      return;
    }

    const curTitle = String(state.tv.title || '').toLowerCase();
    grid.innerHTML = state.radios.map((r, idx) => {
      const accent = /^#[0-9a-fA-F]{3,8}$/.test(String(r.accent || '')) ? r.accent : '#ffffff';
      const isPlaying = curTitle === String(r.name || '').toLowerCase();
      return `
        <button class="r-radio-card ${isPlaying ? 'playing' : ''}" type="button" data-radio-idx="${idx}">
          <div class="r-radio-ico">
            ${icon('music')}
            <span class="r-radio-dot" style="background:${esc(accent)};"></span>
          </div>
          <div class="r-radio-info">
            <div class="r-radio-name">${esc(r.name)}</div>
            <div class="r-radio-sub">${esc(r.subtitle || r.genre || 'Flux Hi-Fi')}</div>
          </div>
          ${r.badge ? `<span class="r-radio-badge">${esc(r.badge)}</span>` : ''}
        </button>
      `;
    }).join('');

    grid.querySelectorAll('[data-radio-idx]').forEach((btn) => {
      btn.onclick = () => {
        const r = state.radios[Number(btn.dataset.radioIdx)];
        if (!r) return;
        sendCmd('play_url', {
          url: r.stream_url || r.url,
          title: r.name,
          subtitle: r.subtitle || r.genre || 'Radio Hi-Fi',
        });
        showToast(`Radio : ${r.name}`, false, 'music');
      };
    });
  }

  function highlightPlayingMedia() {
    if (state.activeMediaTab === 'livetv' && state.channels.length) {
      const curTitle = String(state.tv.title || '').toLowerCase();
      $('r-tv-grid').querySelectorAll('[data-ch-name]').forEach((el) => {
        el.classList.toggle('playing', state.tv.source_type === 'livetv' && el.dataset.chName.toLowerCase() === curTitle);
      });
    } else if (state.activeMediaTab === 'radios' && state.radios.length) {
      const curTitle = String(state.tv.title || '').toLowerCase();
      $('r-radios-grid').querySelectorAll('.r-radio-card').forEach((el, i) => {
        const r = state.radios[i];
        el.classList.toggle('playing', Boolean(r && r.name.toLowerCase() === curTitle));
      });
    }
  }

  function initMediaTab() {
    document.querySelectorAll('[data-media-tab]').forEach((btn) => {
      btn.onclick = () => {
        haptic(8);
        const tab = btn.dataset.mediaTab;
        state.activeMediaTab = tab;
        document.querySelectorAll('[data-media-tab]').forEach((b) => b.classList.toggle('active', b === btn));
        ['livetv', 'youtube', 'cinema', 'radios'].forEach((id) => {
          $(`r-mtab-${id}`).classList.toggle('hidden', id !== tab);
        });
        if (tab === 'youtube' && !state.ytItems.length) {
          loadYouTubeCategory(state.ytCategory);
        } else if (tab === 'cinema' && !state.jfLoaded) {
          searchJellyfin($('r-jf-query').value.trim());
        }
      };
    });

    $('r-media-refresh').onclick = () => {
      haptic(10);
      loadCatalog(true);
    };

    // TV Direct Filter
    $('r-tv-filter').addEventListener('input', () => renderChannels());
    $('r-tv-filter-clear').onclick = () => {
      $('r-tv-filter').value = '';
      renderChannels();
    };

    // YouTube Search & URL & Categories
    $('r-yt-search-form').addEventListener('submit', (e) => {
      e.preventDefault();
      haptic(10);
      searchYouTube($('r-yt-query').value);
    });

    $('r-yt-url-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = $('r-yt-url');
      const ok = await playYouTubeUrl(input.value);
      if (ok) input.value = '';
    });

    $('r-yt-cats').querySelectorAll('[data-yt-cat]').forEach((btn) => {
      btn.onclick = () => {
        haptic(8);
        $('r-yt-query').value = '';
        loadYouTubeCategory(btn.dataset.ytCat);
      };
    });

    // Jellyfin Live Search
    $('r-jf-query').addEventListener('input', (e) => {
      clearTimeout(state.jfSearchTimer);
      const q = e.target.value;
      $('r-jf-clear').classList.toggle('hidden', !q.trim());
      state.jfSearchTimer = setTimeout(() => searchJellyfin(q), 280);
    });

    $('r-jf-clear').onclick = () => {
      $('r-jf-query').value = '';
      searchJellyfin('');
    };
  }

  // =========================================================================
  // Tab 3 : Maison (Lumières, Scènes Hue, Interrupteurs, Raccourcis)
  // =========================================================================
  function bindLightSlider(entityId, sliderId, valId, toggleId, label, offText) {
    const slider = $(sliderId);
    const valEl = $(valId);
    const toggleBtn = $(toggleId);

    slider.addEventListener('pointerdown', () => {
      state.draggingLights[entityId] = true;
    });
    slider.addEventListener('input', (e) => {
      state.draggingLights[entityId] = true;
      const pct = Number(e.target.value);
      valEl.textContent = pct === 0 ? offText : `${pct}%`;
      if (toggleBtn) toggleBtn.classList.toggle('on', pct > 0);
    });
    slider.addEventListener('change', (e) => {
      const pct = Number(e.target.value);
      if (pct === 0) {
        callHA('light', 'turn_off', { entity_id: entityId }, `${label} éteinte`);
      } else {
        callHA('light', 'turn_on', { entity_id: entityId, brightness_pct: pct, transition: 0.4 });
      }
      setTimeout(() => {
        state.draggingLights[entityId] = false;
      }, 600);
    });
    slider.addEventListener('pointercancel', () => {
      state.draggingLights[entityId] = false;
    });

    if (toggleBtn) {
      toggleBtn.onclick = () => {
        callHA('light', 'toggle', { entity_id: entityId });
      };
    }
  }

  function initHomeTab() {
    bindLightSlider('light.lampe', 'r-salon-slider', 'r-salon-val', 'r-salon-toggle', 'Lampe Salon', 'Éteint');
    bindLightSlider('light.plafond', 'r-chambre-slider', 'r-chambre-val', 'r-chambre-toggle', 'Chambre', 'Éteinte');

    $('r-lights-off-btn').onclick = () => {
      callHA('script', 'lumieres_tout_eteindre', {}, 'Toutes les lumières éteintes');
    };

    document.querySelectorAll('.r-scene-tile').forEach((btn) => {
      btn.onclick = () => {
        const domain = btn.dataset.haDomain;
        const service = btn.dataset.haService;
        const entity = btn.dataset.haEntity;
        const data = entity ? { entity_id: entity } : {};
        const name = btn.textContent.trim();
        callHA(domain, service, data, `Scène ${name}`);
      };
    });

    $('r-ambilight-btn').onclick = () => {
      const next = !state.tv.ambilight_hue;
      sendCmd('set_ambilight', { enabled: next });
      showToast(next ? 'Ambilight activé' : 'Ambilight désactivé', false, 'palette');
    };

    $('r-privacy-btn').onclick = () => {
      callHA('input_boolean', 'toggle', { entity_id: 'input_boolean.mode_vie_privee_salon' }, 'Mode Vie Privée basculé');
    };

    $('r-kiosk-btn').onclick = () => {
      sendCmd('immich_kiosk_open');
      showToast('Immich Kiosk ouvert', false, 'image');
    };

    $('r-kyber-exit-btn').onclick = () => {
      sendCmd('kyber_exit', { stop_container: true });
      showToast('Session Kyber arrêtée', false, 'stop');
    };
  }

  // =========================================================================
  // Tab 4 : Clavier Live TV + URL + Assistant IA Maison (Ollama Qwen3.5)
  // =========================================================================
  function renderAIReply(query, reply) {
    const box = $('r-ai-reply');
    if (!box) return;
    box.classList.remove('hidden');
    const qHtml = query ? `<div class="r-ai-reply-q">${esc(query)}</div>` : '';
    box.innerHTML = `${qHtml}<div>${esc(reply || '')}</div>`;
  }

  async function askAI(rawText) {
    const clean = String(rawText || '').trim();
    if (!clean) return;
    haptic(14);
    state.aiLastQuery = clean;
    renderAIReply(clean, 'Réflexion avec Ollama Qwen3.5…');

    const askBtn = $('r-ask-btn');
    askBtn.disabled = true;
    try {
      const res = await apiJson('/api/ha/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: clean }),
      });
      renderAIReply(clean, res.reply || 'Commande exécutée.');
    } catch (err) {
      renderAIReply(clean, `Erreur : ${err.message || 'Assistant indisponible'}`);
    } finally {
      askBtn.disabled = false;
    }
  }

  function sendLiveText(text) {
    if (state.ws && state.ws.readyState === WebSocket.OPEN) {
      state.ws.send(JSON.stringify({ type: 'text_input', text }));
    }
  }

  function initInputTab() {
    const kbdInput = $('r-text-input');
    kbdInput.addEventListener('input', (e) => {
      sendLiveText(e.target.value);
    });
    kbdInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        sendCmd('select');
      }
    });

    $('r-kbd-ok').onclick = () => {
      sendCmd('select');
      showToast('Validation envoyée', false, 'check');
    };

    $('r-kbd-clear').onclick = () => {
      haptic(10);
      kbdInput.value = '';
      sendLiveText('');
      kbdInput.focus();
    };

    $('r-url-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = $('r-url-input');
      const ok = await playYouTubeUrl(input.value);
      if (ok) input.value = '';
    });

    $('r-ai-form').addEventListener('submit', (e) => {
      e.preventDefault();
      askAI($('r-ai-input').value);
    });

    document.querySelectorAll('[data-ai-prompt]').forEach((btn) => {
      btn.onclick = () => {
        const prompt = btn.dataset.aiPrompt;
        $('r-ai-input').value = prompt;
        askAI(prompt);
      };
    });

    const micBtn = $('r-mic-btn');
    const micLbl = $('r-mic-label');

    micBtn.onclick = () => {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) {
        $('r-ai-input').focus();
        showToast('Dictée vocale non supportée sur ce navigateur', true, 'mic');
        return;
      }
      if (state.speechRec) {
        try {
          state.speechRec.stop();
        } catch (_) {}
        return;
      }
      haptic(14);
      const rec = new SR();
      rec.lang = 'fr-FR';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      state.speechRec = rec;
      micBtn.classList.add('listening');
      micLbl.textContent = 'Écoute…';

      rec.onresult = (ev) => {
        const transcript = ev.results && ev.results[0] && ev.results[0][0] ? ev.results[0][0].transcript : '';
        if (transcript) {
          $('r-ai-input').value = transcript;
          askAI(transcript);
        }
      };
      rec.onerror = () => {
        showToast('Micro interrompu', true, 'mic');
      };
      rec.onend = () => {
        state.speechRec = null;
        micBtn.classList.remove('listening');
        micLbl.textContent = 'Dicter';
      };
      try {
        rec.start();
      } catch (_) {
        state.speechRec = null;
        micBtn.classList.remove('listening');
        micLbl.textContent = 'Dicter';
      }
    };
  }

  // =========================================================================
  // Bottom Tab Bar Navigation
  // =========================================================================
  function initTabs() {
    document.querySelectorAll('.r-tab[data-tab]').forEach((btn) => {
      btn.onclick = () => {
        const target = btn.dataset.tab;
        if (target === state.activeTab) return;
        haptic(8);
        state.activeTab = target;

        document.querySelectorAll('.r-tab[data-tab]').forEach((b) => {
          const isAct = b === btn;
          b.classList.toggle('active', isAct);
          b.setAttribute('aria-selected', isAct ? 'true' : 'false');
        });

        document.querySelectorAll('.r-view[data-view]').forEach((view) => {
          view.classList.toggle('active', view.dataset.view === target);
        });

        if (target === 'media') {
          loadCatalog(false);
        }
      };
    });
  }

  // =========================================================================
  // Boot
  // =========================================================================
  function boot() {
    if (window.TimozIcons && typeof window.TimozIcons.hydrate === 'function') {
      window.TimozIcons.hydrate();
    }
    initTabs();
    initTouchpad();
    initRemoteKeys();
    initMediaTab();
    initHomeTab();
    initInputTab();
    bootstrapState();
    connectWS();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
