/* Timoz TV — Liquid Glass 10-Foot UI & Spatial Navigation Engine */
(() => {
  'use strict';

  const state = {
    tab: 'home',
    tv: {},
    ha: {},
    homeData: null,
    homeError: '',
    heroIndex: 0,
    heroTimer: null,
    cinema: {
      mediaType: 'All',
      filterMode: 'all',
      genre: '',
      query: '',
      items: [],
      genres: [],
      aiPicks: null,
      aiLoading: false,
      seerrMode: false,
      seerrData: null,
      libraryRequest: 0,
    },
    livetv: {
      channels: [],
      health: new Map(),
      catalogRequest: null,
      healthRequest: null,
      healthCheckedAt: 0,
      loaded: false,
      error: '',
      lastChannelId: null,
      category: 'Tout',
    },
    gaming: {
      status: null,
      busy: false,
    },
    music: {
      overview: null,
      activeRadio: null,
      lyrics: null,
      playing: false,
    },
    photos: {
      albums: [],
      memories: [],
      slideshowItems: [],
      slideshowIdx: 0,
      slideshowPaused: false,
      slideshowTimer: null,
    },
    youtube: {
      category: 'tendances',
      query: '',
      searchTerm: '',
      items: [],
      loading: false,
      error: '',
      request: 0,
    },
    keyboard: null,
    detailItem: null,
    detailOpen: false,
    detailRequest: 0,
    ccOpen: false,
    pipTimer: null,
    osdTimer: null,
    volTimer: null,
    aiTimer: null,
    player: {
      open: false,
      hls: null,
      session: null,
      request: 0,
      mediaEvents: null,
      embedded: false,
      lastProgressSent: 0,
      nextCardShown: false,
      lastAmbilightAt: 0,
      lastAmbilightRgb: [0, 0, 0],
    },
    screensaver: {
      active: false,
      modes: ['Souvenirs Immich', 'Affiches Cinéma', 'Horloge Ambiante', 'Cheminée'],
      slides: [],
      slideIdx: 0,
      timer: null,
    },
    lastActivityAt: Date.now(),
    focusedEl: null,
    ws: null,
  };

  const $ = (id) => document.getElementById(id);

  function esc(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function cssUrl(value) {
    const quoted = String(value ?? '').replace(/["\\\n\r\f]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `);
    return `url("${quoted}")`;
  }

  function accentColor(value, fallback = '#38bdf8') {
    return /^#[\da-f]{6}$/i.test(value) ? value : fallback;
  }

  function overlayVisible(id) {
    const el = $(id);
    return Boolean(el && !el.classList.contains('hidden'));
  }

  function fmtDur(seconds) {
    const s = Math.max(0, Math.floor(seconds || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
    return `${m}:${String(sec).padStart(2, '0')}`;
  }

  function fmtEndTime(remSeconds) {
    const end = new Date(Date.now() + Math.max(0, remSeconds) * 1000);
    return `${String(end.getHours()).padStart(2, '0')}:${String(end.getMinutes()).padStart(2, '0')}`;
  }

  function haState(entityId, fallback = '—') {
    const obj = state.ha[entityId];
    if (!obj || obj.state === 'unknown' || obj.state === 'unavailable') return fallback;
    return obj.state;
  }

  function haAttr(entityId, attr, fallback = null) {
    const obj = state.ha[entityId];
    if (!obj || !obj.attributes) return fallback;
    return obj.attributes[attr] ?? fallback;
  }

  async function apiGet(path) {
    const res = await fetch(path);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  async function apiPost(path, body) {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
    });
    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try { const j = await res.json(); msg = j.detail || msg; } catch (_) {}
      throw new Error(msg);
    }
    return res.json();
  }

  async function callHA(domain, service, service_data) {
    try {
      await apiPost('/api/ha/service', { domain, service, service_data });
    } catch (err) {
      showToast('Home Assistant', err.message, 'red', 4);
    }
  }

  function sendWs(payload) {
    if (state.ws && state.ws.readyState === WebSocket.OPEN) {
      state.ws.send(JSON.stringify(payload));
    }
  }

  function pushTvState(patch, extra = {}) {
    Object.assign(state.tv, patch);
    sendWs({ type: 'tv_state_update', patch, ...extra });
  }

  function noteActivity() {
    state.lastActivityAt = Date.now();
    if (state.screensaver.active) {
      stopScreensaver();
    }
  }

  // ---------------------------------------------------------------------------
  // WebSocket Connection to Backend
  // ---------------------------------------------------------------------------
  function connectWS() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}/ws/tv`);
    state.ws = ws;

    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        handleWsMessage(msg);
      } catch (_) {}
    };

    ws.onclose = () => {
      setTimeout(connectWS, 2500);
    };
  }

  function handleWsMessage(msg) {
    const t = msg.type;
    if (t === 'init') {
      state.tv = msg.state || {};
      state.ha = msg.ha_entities || {};
      updateTopbarStatus();
      if (state.ccOpen) renderControlCenter();
      if (state.tab === 'maison') renderMaison();
      if (state.tab === 'camera') renderCamera();
      if (state.tab === 'airplay') renderAirPlay();
      return;
    }
    if (t === 'tv_state') {
      state.tv = msg.state || {};
      updateTopbarStatus();
      if (state.ccOpen) renderControlCenter();
      if (state.tab === 'airplay') renderAirPlay();
      return;
    }
    if (t === 'ha_entities') {
      state.ha = msg.entities || {};
      updateTopbarStatus();
      if (state.ccOpen) renderControlCenter();
      if (state.tab === 'maison') renderMaison();
      if (state.tab === 'camera') renderCamera();
      if (state.tab === 'home') renderHomeScenesStrip();
      return;
    }
    if (t === 'toast') {
      showToast(msg.title, msg.message, msg.color, msg.duration || 6);
      return;
    }
    if (t === 'camera_pip') {
      togglePip(msg.show !== false, msg.duration || 18, msg.title || 'Caméra Salon');
      return;
    }
    if (t === 'osd_volume') {
      showVolumeHud(msg.volume, msg.muted);
      return;
    }
    if (t === 'ai_overlay') {
      showAiOverlay(msg.state, msg.query, msg.reply);
      return;
    }
    if (t === 'wake') {
      noteActivity();
      return;
    }
    if (t === 'launch_app') {
      noteActivity();
      if (msg.app === 'screensaver') {
        if (!state.player.open) startScreensaver(msg.data?.mode);
      } else {
        switchTab(msg.app || 'home');
      }
      return;
    }
    if (t === 'play_jellyfin' && msg.item_id) {
      noteActivity();
      playJellyfinItem(msg.item_id);
      return;
    }
    if (t === 'play_iptv' && msg.channel_id) {
      noteActivity();
      playChannelById(msg.channel_id);
      return;
    }
    if (t === 'open_detail' && msg.item_id) {
      noteActivity();
      closeAllModals();
      openDetail(msg.item_id);
      return;
    }
    if (t === 'play_web_video' && msg.video) {
      noteActivity();
      playWebVideo(msg.video);
      return;
    }
    if (t === 'play_audio_stream') {
      noteActivity();
      playRadioStream({
        id: 'ha_stream',
        name: msg.title || 'Flux Audio',
        subtitle: msg.subtitle || 'Music Assistant',
        stream_url: msg.stream_url,
        accent: '#2dd4bf',
      });
      return;
    }
    if (t === 'text_input') {
      noteActivity();
      handleRemoteTextInput(msg.text || '');
      return;
    }
    if (t === 'command') {
      noteActivity();
      handleRemoteCommand(msg.command, msg.data || {});
    }
  }

  function handleRemoteTextInput(text) {
    if (state.keyboard) {
      updateKeyboardValue(text);
    } else if (state.tab === 'youtube') {
      submitYoutube(text);
    } else {
      if (state.tab !== 'cinema') switchTab('cinema');
      submitCinemaSearch(text);
    }
  }

  function handleRemoteCommand(cmd, data) {
    const dirMap = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };
    if (dirMap[cmd]) {
      if (state.player.open) {
        wakePlayerOsd();
      }
      moveFocus(dirMap[cmd]);
      return;
    }
    if (cmd === 'select') {
      selectFocused();
      return;
    }
    if (cmd === 'back') {
      goBack();
      return;
    }
    if (cmd === 'home') {
      closeAllModals();
      switchTab('home');
      return;
    }
    if (cmd === 'control_center') {
      toggleControlCenter();
      return;
    }
    if (cmd === 'channel_up' || cmd === 'channel_down') {
      zapChannel(cmd === 'channel_up' ? 1 : -1);
      return;
    }
    if (cmd === 'open_keyboard') {
      openTvKeyboard(data.target || data.tab || data.app || data);
      return;
    }
    if (cmd === 'screensaver') {
      if (!state.player.open) startScreensaver();
      return;
    }
    if (cmd === 'play_pause') {
      togglePlayPause();
      return;
    }
    if (cmd === 'play') {
      if (state.player.mediaEvents) $('tv-video').play().catch(() => {});
      else if (!state.player.open && state.music.activeRadio) $('tv-audio').play().catch(() => {});
      return;
    }
    if (cmd === 'pause') {
      if (state.player.mediaEvents) $('tv-video').pause();
      else if (!state.player.open && state.music.activeRadio) $('tv-audio').pause();
      return;
    }
    if (cmd === 'stop') {
      if (state.player.open) closePlayer();
      stopAudioStream();
      return;
    }
    if (cmd === 'seek_relative') {
      const d = Number(data.delta || 0);
      if (state.player.mediaEvents && !state.player.session.is_live) {
        const v = $('tv-video');
        v.currentTime = Math.max(0, Math.min(v.duration || 99999, v.currentTime + d));
        wakePlayerOsd();
      }
      return;
    }
    if (cmd === 'seek') {
      if (state.player.mediaEvents && !state.player.session.is_live) {
        const v = $('tv-video');
        v.currentTime = Math.max(0, Math.min(v.duration || 99999, Number(data.position || 0)));
        wakePlayerOsd();
      }
      return;
    }
    if (cmd === 'next' && state.player.open && state.player.session?.next_episode) {
      playJellyfinItem(state.player.session.next_episode.id);
    }
  }

  // ---------------------------------------------------------------------------
  // Spatial D-Pad Navigation Engine
  // ---------------------------------------------------------------------------
  function getFocusScope() {
    if (state.keyboard) return $('tv-keyboard-overlay');
    if (state.ccOpen) return $('control-center');
    if (state.player.open) {
      if (overlayVisible('zap-drawer')) return $('zap-drawer');
      if (overlayVisible('player-error-card')) return $('player-error-card');
      if (!$('track-picker').classList.contains('hidden')) return $('track-picker');
      if (!$('next-ep-card').classList.contains('hidden') && !isOsdVisible()) return $('next-ep-card');
      return $('player-osd');
    }
    if (!$('slideshow-overlay').classList.contains('hidden')) return $('slideshow-overlay');
    if (state.detailOpen) return $('detail-modal');
    return document;
  }

  function getFocusableList() {
    const scope = getFocusScope();
    const list = [];
    if (scope === document) {
      const topEls = $('topbar').querySelectorAll('[data-focus]');
      const activeView = $(`view-${state.tab}`);
      const viewEls = activeView ? activeView.querySelectorAll('[data-focus]') : [];
      const miniEls = !$('mini-audio-bar').classList.contains('hidden')
        ? $('mini-audio-bar').querySelectorAll('[data-focus]')
        : [];
      topEls.forEach((e) => list.push(e));
      viewEls.forEach((e) => list.push(e));
      miniEls.forEach((e) => list.push(e));
    } else {
      scope.querySelectorAll('[data-focus]').forEach((e) => list.push(e));
    }
    return list.filter((el) => {
      if (el.disabled) return false;
      if (el.offsetParent === null && getComputedStyle(el).position !== 'fixed') return false;
      const r = el.getBoundingClientRect();
      return r.width > 2 && r.height > 2;
    });
  }

  function setFocus(el) {
    if (state.focusedEl && state.focusedEl !== el) {
      state.focusedEl.classList.remove('focused');
    }
    state.focusedEl = el || null;
    if (el) {
      if (document.activeElement?.tagName === 'INPUT' && document.activeElement !== el) document.activeElement.blur();
      el.classList.add('focused');
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    }
  }

  function ensureFocus() {
    const candidates = getFocusableList();
    if (!candidates.length) return;
    if (state.focusedEl && candidates.includes(state.focusedEl)) return;
    const activeTab = candidates.find((e) => e.classList.contains('active') || e.classList.contains('primary'));
    setFocus(activeTab || candidates[0]);
  }

  function moveFocus(key) {
    const candidates = getFocusableList();
    if (!candidates.length) return;
    if (!state.focusedEl || !candidates.includes(state.focusedEl)) {
      ensureFocus();
      return;
    }

    const cur = state.focusedEl.getBoundingClientRect();
    const cx = cur.left + cur.width / 2;
    const cy = cur.top + cur.height / 2;

    let best = null;
    let bestScore = Infinity;

    for (const el of candidates) {
      if (el === state.focusedEl) continue;
      const r = el.getBoundingClientRect();
      const ex = r.left + r.width / 2;
      const ey = r.top + r.height / 2;
      const dx = ex - cx;
      const dy = ey - cy;

      let valid = false;
      let primary = 0;
      let secondary = 0;
      if (key === 'ArrowRight' && dx > 10) {
        valid = true; primary = dx; secondary = Math.abs(dy);
      } else if (key === 'ArrowLeft' && dx < -10) {
        valid = true; primary = -dx; secondary = Math.abs(dy);
      } else if (key === 'ArrowDown' && dy > 10) {
        valid = true; primary = dy; secondary = Math.abs(dx);
      } else if (key === 'ArrowUp' && dy < -10) {
        valid = true; primary = -dy; secondary = Math.abs(dx);
      }

      if (!valid) continue;
      // Penalize orthogonal drift heavily so horizontal rows stay on row and vertical jumps pick closest column
      const score = primary + secondary * 2.4;
      if (score < bestScore) {
        bestScore = score;
        best = el;
      }
    }

    if (best) {
      setFocus(best);
    }
  }

  function activateFocused() {
    ensureFocus();
    if (state.focusedEl) {
      if (state.focusedEl.tagName === 'INPUT') {
        state.focusedEl.focus();
      } else {
        state.focusedEl.click();
      }
    }
  }

  function selectFocused() {
    if (state.player.open && !isOsdVisible() && getFocusScope() === $('player-osd')) {
      togglePlayPause();
      return;
    }
    activateFocused();
  }

  function closeAllModals() {
    state.player.request += 1;
    if (state.keyboard) closeTvKeyboard();
    if (state.ccOpen) toggleControlCenter(false);
    if (!$('track-picker').classList.contains('hidden')) $('track-picker').classList.add('hidden');
    if (state.player.open) closePlayer();
    if (!$('slideshow-overlay').classList.contains('hidden')) closeSlideshow();
    if (state.detailOpen) closeDetail();
  }

  function goBack() {
    if (state.keyboard) { closeTvKeyboard(); return; }
    if (state.ccOpen) { toggleControlCenter(false); return; }
    if (overlayVisible('zap-drawer')) { toggleZapDrawer(false); return; }
    if (!$('track-picker').classList.contains('hidden')) { $('track-picker').classList.add('hidden'); ensureFocus(); return; }
    if (state.player.open) { closePlayer(); return; }
    if (!$('slideshow-overlay').classList.contains('hidden')) { closeSlideshow(); return; }
    if (state.detailOpen) { closeDetail(); return; }
    if (state.tab !== 'home') { switchTab('home'); }
  }

  document.addEventListener('keydown', (e) => {
    noteActivity();
    const activeTag = document.activeElement?.tagName;
    if (state.keyboard && !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', ' ', 'Escape', 'Backspace'].includes(e.key)) return;
    if (['PageUp', 'PageDown', 'ChannelUp', 'ChannelDown'].includes(e.key)) {
      e.preventDefault();
      zapChannel(e.key.endsWith('Up') ? 1 : -1);
      return;
    }
    if (activeTag === 'INPUT' && !['Escape', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
      return;
    }

    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
      e.preventDefault();
      if (state.player.open) wakePlayerOsd();
      moveFocus(e.key);
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      if (activeTag !== 'INPUT') {
        e.preventDefault();
        selectFocused();
      }
      return;
    }
    if (e.key === 'Escape' || e.key === 'Backspace') {
      e.preventDefault();
      goBack();
      return;
    }
    if (e.key.toLowerCase() === 'c') {
      toggleControlCenter();
    } else if (e.key.toLowerCase() === 'h' || e.key === 'Home') {
      closeAllModals();
      switchTab('home');
    } else if (e.key.toLowerCase() === 'p' || e.key === 'MediaPlayPause') {
      togglePlayPause();
    } else if (e.key.toLowerCase() === 'm') {
      apiPost('/api/audio/mute', {});
    } else if (e.key.toLowerCase() === 's' && !state.player.open) {
      startScreensaver();
    }
  });

  document.addEventListener('mousemove', () => {
    noteActivity();
    if (state.player.open) wakePlayerOsd();
  });

  // ---------------------------------------------------------------------------
  // Topbar Status & Clock
  // ---------------------------------------------------------------------------
  function updateClock() {
    const now = new Date();
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    $('status-clock').textContent = hhmm;
    $('ss-clock').textContent = hhmm;
    const days = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
    const months = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
    $('ss-date').textContent = `${days[now.getDay()]} ${now.getDate()} ${months[now.getMonth()]}`;
  }

  function updateTopbarStatus() {
    const mode = haState('input_select.mode_maison', 'Maison');
    $('status-mode-label').textContent = mode;
    const dot = $('status-ha-dot');
    dot.style.background = state.tv.ha_connected ? '#22c55e' : '#f59e0b';

    const tSalon = haState('sensor.thermometre_living_room_temperature', '');
    const tExt = haAttr('weather.forecast_home', 'temperature', '');
    const salonTxt = tSalon && tSalon !== '—' ? `Salon ${Number(tSalon).toFixed(1).replace('.', ',')}°` : '';
    const extTxt = tExt !== '' && tExt !== null ? `Ext ${Math.round(Number(tExt))}°` : '';
    $('status-temp-label').textContent = [salonTxt, extTxt].filter(Boolean).join(' · ') || 'Climat —';
    $('ss-meta').textContent = [salonTxt, extTxt, `Mode ${mode}`].filter(Boolean).join(' · ');

    const sink = (state.tv.active_audio_label || 'HDMI').replace('TV Toshiba (HDMI)', 'HDMI').replace('Bluetooth · ', 'BT · ');
    const vol = state.tv.muted ? 'Muet' : `${state.tv.volume ?? 60}%`;
    $('status-audio-label').textContent = `${sink} · ${vol}`;
  }

  // ---------------------------------------------------------------------------
  // Tabs & Views Router
  // ---------------------------------------------------------------------------
  function switchTab(tab) {
    if (typeof tab !== 'string' || !$(`view-${tab}`)) return;
    if (state.keyboard && state.keyboard.target !== tab) closeTvKeyboard();
    if (state.tab !== tab) state.player.request += 1;
    state.tab = tab;
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tab);
    });
    document.querySelectorAll('.view').forEach((v) => {
      v.classList.toggle('active', v.id === `view-${tab}`);
    });
    $('stage').scrollTo({ top: 0, behavior: 'instant' });
    pushTvState({ active_app: tab });

    if (tab === 'home') renderHome();
    else if (tab === 'livetv') {
      renderLiveTv();
      loadLiveChannels();
      loadLiveHealth();
    }
    else if (tab === 'cinema') renderCinema();
    else if (tab === 'music') renderMusic();
    else if (tab === 'photos') renderPhotos();
    else if (tab === 'gaming') renderGaming();
    else if (tab === 'maison') renderMaison();
    else if (tab === 'camera') renderCamera();
    else if (tab === 'youtube') {
      if (state.youtube.items.length || state.youtube.loading) renderYoutube();
      else loadYoutubeItems();
    }
    else if (tab === 'airplay') renderAirPlay();

    const activeNav = Array.from(document.querySelectorAll('.nav-tab')).find((btn) => btn.dataset.tab === tab);
    if (activeNav) setFocus(activeNav);
  }

  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
  $('btn-open-cc').addEventListener('click', () => toggleControlCenter());

  // ---------------------------------------------------------------------------
  // View 1: Home ("À la une")
  // ---------------------------------------------------------------------------
  async function loadHome() {
    try {
      state.homeData = await apiGet('/api/jellyfin/home');
      startHeroRotation();
    } catch (err) {
      state.homeError = err.message;
    }
    renderHome();
    ensureFocus();
  }

  function startHeroRotation() {
    if (state.heroTimer) clearInterval(state.heroTimer);
    state.heroTimer = setInterval(() => {
      if (state.tab === 'home' && !state.detailOpen && !state.player.open && !state.screensaver.active) {
        const heroes = state.homeData?.hero || [];
        if (heroes.length > 1) {
          state.heroIndex = (state.heroIndex + 1) % heroes.length;
          updateHeroSlide();
        }
      }
    }, 11000);
  }

  function updateHeroSlide() {
    const heroes = state.homeData?.hero || [];
    const item = heroes[state.heroIndex];
    if (!item) return;
    const bgEl = $('home-hero-bg');
    if (bgEl) {
      const backdrop = item.backdrop_url ? cssUrl(item.backdrop_url) : '';
      bgEl.style.backgroundImage = backdrop;
      $('ambient-bg').style.backgroundImage = backdrop;
    }
    const content = $('home-hero-content');
    if (content) {
      const focusedId = content.contains(state.focusedEl) ? state.focusedEl.id : '';
      const isResume = item.position_seconds > 20;
      content.innerHTML = `
        <div class="hero-badges">
          <span class="badge-glass accent">${item.type === 'Series' ? 'SÉRIE' : 'FILM'}</span>
          ${item.year ? `<span class="badge-glass">${esc(item.year)}</span>` : ''}
          ${item.rating ? `<span class="badge-glass">${ico('star', 'ico-star')} ${esc(item.rating)}</span>` : ''}
          ${item.runtime_minutes ? `<span class="badge-glass">${esc(item.runtime_minutes)} min</span>` : ''}
          ${(item.genres || []).slice(0, 2).map((g) => `<span class="badge-glass">${esc(g)}</span>`).join('')}
        </div>
        <h1 class="hero-title">${esc(item.name)}</h1>
        <p class="hero-overview">${esc(item.overview || 'Disponible dans votre bibliothèque Jellyfin 1080p.')}</p>
        <div class="hero-actions">
          <button class="glass-btn primary" data-focus id="hero-play-btn">${ico('play', 'ico-sm')} ${isResume ? 'Reprendre' : 'Regarder'}</button>
          <button class="glass-btn" data-focus id="hero-info-btn">Infos &amp; Pistes</button>
          <button class="glass-btn purple" data-focus id="hero-ai-btn">${ico('sparkles', 'ico-sm')} Que regarder ?</button>
        </div>
      `;
      $('hero-play-btn').onclick = () => playJellyfinItem(item.id);
      $('hero-info-btn').onclick = () => openDetail(item.id);
      $('hero-ai-btn').onclick = () => { switchTab('cinema'); triggerAiRecommend(); };
      if (focusedId) setFocus($(focusedId));
    }
    document.querySelectorAll('.hero-dot').forEach((d, idx) => d.classList.toggle('active', idx === state.heroIndex));
  }

  function renderPosterCard(item) {
    const img = item.poster_url || item.series_poster_url || item.backdrop_url || '';
    let subHtml = '';
    if (item.type === 'Episode') {
      subHtml = esc(`${item.series_name || ''} · S${String(item.season_number || 1).padStart(2, '0')}E${String(item.episode_number || 1).padStart(2, '0')}`);
    } else {
      const parts = [];
      if (item.year) parts.push(`<span>${esc(item.year)}</span>`);
      if (item.rating) parts.push(`<span class="meta-rating">${ico('star', 'ico-star')} ${esc(item.rating)}</span>`);
      subHtml = parts.join('<span>·</span>') || '<span>Jellyfin</span>';
    }
    const pct = Number(item.played_percentage) || 0;
    return `
      <button class="poster-card" data-focus data-item-id="${esc(item.id)}">
        <div class="poster-thumb">
          ${img ? `<img src="${esc(img)}" loading="lazy" alt="" onerror="this.style.display='none'; if(this.nextElementSibling) this.nextElementSibling.style.display='flex';" />` : ''}
          <div class="poster-thumb-fallback" style="display:${img ? 'none' : 'flex'}">${esc(item.name)}</div>
          ${item.played ? '<span class="poster-badge">Vu</span>' : (item.type === 'Series' ? '<span class="poster-badge">Série</span>' : '')}
          ${pct > 1 && pct < 96 ? `<div class="poster-progress"><span style="width:${pct}%"></span></div>` : ''}
        </div>
        <div class="poster-title">${esc(item.name)}</div>
        <div class="poster-meta">${subHtml}</div>
      </button>
    `;
  }

  function renderHome() {
    const h = state.homeData || {};
    const heroes = h.hero || [];
    const resume = [...(h.resume || []), ...(h.next_up || [])].slice(0, 12);
    const quickFocus = $('home-quick-channels')?.contains(state.focusedEl) ? state.focusedEl.dataset.tvch : null;

    $('view-home').innerHTML = `
      ${heroes.length ? `<div class="hero">
        <div id="home-hero-bg" class="hero-bg"></div>
        <div class="hero-scrim"></div>
        <div id="home-hero-content" class="hero-content"></div>
        <div class="hero-dots">
          ${heroes.map((_, i) => `<span class="hero-dot ${i === state.heroIndex ? 'active' : ''}"></span>`).join('')}
        </div>
      </div>` : ''}

      ${resume.length ? `
        <div class="section-block">
          <div class="section-header">
            <h2 class="section-title">Reprendre &amp; À suivre</h2>
            <span class="section-sub">${resume.length} ${resume.length > 1 ? 'titres' : 'titre'}</span>
          </div>
          <div class="carousel">${resume.map(renderPosterCard).join('')}</div>
        </div>
      ` : ''}

      <div id="home-quick-channels" class="section-block hidden"></div>
      ${state.homeError ? `<div class="glass-card"><div class="glass-card-title">Bibliothèque Jellyfin indisponible</div><div class="glass-card-sub">${esc(state.homeError)}</div></div>` : ''}

      ${state.homeData ? `<div class="section-block">
        <div class="section-header">
          <h2 class="section-title">Films récents</h2>
          <span class="section-sub">Jellyfin 1080p NVENC</span>
        </div>
        <div class="carousel">${(h.recent_movies || []).map(renderPosterCard).join('')}</div>
      </div>

      <div class="section-block">
        <div class="section-header">
          <h2 class="section-title">Séries récentes</h2>
          <span class="section-sub">Épisodes &amp; saisons</span>
        </div>
        <div class="carousel">${(h.recent_series || []).map(renderPosterCard).join('')}</div>
      </div>` : ''}

      <div id="home-scenes-strip" class="section-block"></div>
    `;

    updateHeroSlide();
    renderHomeQuickChannels();
    renderHomeScenesStrip();
    if (quickFocus && state.tab === 'home' && getFocusScope() === document) {
      const channel = [...$('home-quick-channels').querySelectorAll('[data-tvch]')].find((b) => b.dataset.tvch === quickFocus);
      if (channel) setFocus(channel);
    }

    $('view-home').querySelectorAll('[data-item-id]').forEach((card) => {
      card.onclick = () => openDetail(card.dataset.itemId);
    });
  }

  function renderHomeQuickChannels() {
    const host = $('home-quick-channels');
    const channels = state.livetv.channels.filter((ch) => ch.stream_url).slice(0, 8);
    if (!host || !channels.length) return;
    host.classList.remove('hidden');
    host.innerHTML = `
      <div class="section-header"><h2 class="section-title">TV Direct · Accès rapide</h2></div>
      <div class="quick-channels-row">
        ${channels.map((ch) => `
          <button class="home-channel-pill" data-focus data-tvch="${esc(ch.id)}" style="--card-accent:${esc(accentColor(ch.accent))}">
            ${channelMonogram(ch)} <span>${esc(ch.name)}</span> ${channelStatusDot(ch.id)}
          </button>
        `).join('')}
      </div>
    `;
    bindChannelButtons(host);
  }

  function renderHomeScenesStrip() {
    const host = $('home-scenes-strip');
    if (!host) return;
    const scenes = [
      { id: 'scene.cinema', label: `${ico('film', 'ico-sm')} Cinéma`, act: () => callHA('script', 'routine_cinema', {}) },
      { id: 'scene.detente_du_soir', label: `${ico('sofa', 'ico-sm')} Détente`, act: () => callHA('script', 'routine_detente', {}) },
      { id: 'scene.apero_chaleureux', label: `${ico('wine', 'ico-sm')} Apéro`, act: () => callHA('scene', 'turn_on', { entity_id: 'scene.apero_chaleureux' }) },
      { id: 'scene.aurore_boreale', label: `${ico('sparkles', 'ico-sm')} Aurore`, act: () => callHA('scene', 'turn_on', { entity_id: 'scene.aurore_boreale' }) },
      { id: 'scene.neon', label: `${ico('zap', 'ico-sm')} Néon`, act: () => callHA('scene', 'turn_on', { entity_id: 'scene.neon' }) },
      { id: 'scene.lecture', label: `${ico('book', 'ico-sm')} Lecture`, act: () => callHA('scene', 'turn_on', { entity_id: 'scene.lecture' }) },
    ];
    const salonOn = haState('light.lampe', 'off') === 'on';
    host.innerHTML = `
      <div class="section-header">
        <h2 class="section-title">Ambiances Salon · Home Assistant</h2>
        <span class="section-sub">Lampe Salon : ${salonOn ? 'Allumée' : 'Éteinte'} · Mode ${esc(haState('input_select.mode_maison', 'Maison'))}</span>
      </div>
      <div class="toolbar">
        ${scenes.map((s, idx) => `<button class="glass-btn" data-focus data-home-scene="${idx}">${s.label}</button>`).join('')}
      </div>
    `;
    host.querySelectorAll('[data-home-scene]').forEach((b) => {
      b.onclick = () => scenes[Number(b.dataset.homeScene)].act();
    });
  }

  // ---------------------------------------------------------------------------
  // View 1B: TV Direct (IPTV FR HLS)
  // ---------------------------------------------------------------------------
  function loadLiveChannels() {
    const live = state.livetv;
    if (live.loaded) return Promise.resolve(live.channels);
    if (!live.catalogRequest) {
      live.error = '';
      live.catalogRequest = apiGet('/api/iptv/channels').then((res) => {
        live.channels = res.channels || [];
        live.loaded = true;
        renderHomeQuickChannels();
      }).catch((err) => {
        live.error = err.message;
      }).then(() => {
        live.catalogRequest = null;
        if (state.tab === 'livetv') renderLiveTv();
        return live.channels;
      });
    }
    return live.catalogRequest;
  }

  function loadLiveHealth() {
    const live = state.livetv;
    if (live.healthRequest || Date.now() - live.healthCheckedAt < 60000) return;
    live.healthRequest = apiGet('/api/iptv/health').then((res) => {
      live.health = new Map((res.channels || []).map((ch) => [String(ch.id), ch]));
      live.healthCheckedAt = Date.now();
      document.querySelectorAll('[data-tvch] .channel-status-dot').forEach((dot) => {
        const status = live.health.get(dot.closest('[data-tvch]').dataset.tvch);
        const label = channelStatusLabel(status);
        dot.classList.toggle('online', status?.online === true);
        dot.classList.toggle('offline', status?.online === false);
        dot.classList.toggle('hidden', !label);
        dot.title = label;
        dot.setAttribute('aria-label', label);
      });
    }).catch(() => {}).finally(() => { live.healthRequest = null; });
  }

  function channelStatusLabel(status) {
    if (status?.online === false) return 'Flux indisponible au dernier contrôle';
    if (status?.online !== true) return '';
    return Number.isFinite(status.latency_ms) ? `Flux disponible · ${status.latency_ms} ms` : 'Flux disponible';
  }

  function channelStatusDot(id) {
    const status = state.livetv.health.get(String(id));
    const label = channelStatusLabel(status);
    const className = status?.online === true ? 'online' : status?.online === false ? 'offline' : 'hidden';
    return `<span class="channel-status-dot ${className}" role="img" aria-label="${esc(label)}" title="${esc(label)}"></span>`;
  }

  function channelMonogram(ch) {
    return `<span class="channel-monogram" aria-hidden="true">${esc(ch.short || (ch.name || '').slice(0, 3))}</span>`;
  }

  function bindChannelButtons(host) {
    host.querySelectorAll('[data-tvch]').forEach((b) => {
      b.onclick = () => {
        setFocus(b);
        playChannelById(b.dataset.tvch);
      };
    });
  }

  function renderLiveTv() {
    const live = state.livetv;
    const host = $('view-livetv');
    const cats = ['Tout', ...[...new Set(live.channels.map((ch) => ch.category).filter(Boolean))]
      .filter((cat) => cat !== 'Tout').sort((a, b) => a.localeCompare(b, 'fr'))];
    const filtered = live.category === 'Tout' ? live.channels : live.channels.filter((ch) => ch.category === live.category);
    const focusCategory = host.contains(state.focusedEl) && state.focusedEl.dataset.tvcat;

    host.innerHTML = `
      <div class="toolbar">
        ${cats.map((cat) => `
          <button class="glass-btn sm ${live.category === cat ? 'active' : ''}" data-focus data-tvcat="${esc(cat)}" aria-pressed="${live.category === cat}">${esc(cat)}</button>
        `).join('')}
      </div>
      <div class="grid-4" style="grid-template-columns: repeat(5, minmax(0, 1fr));">
        ${filtered.map((ch) => `
          <button class="radio-card" data-focus data-tvch="${esc(ch.id)}" style="--card-accent:${esc(accentColor(ch.accent))}; min-height:160px;">
            <span class="radio-badge">DIRECT${ch.quality ? ` · ${esc(ch.quality)}` : ''} ${channelStatusDot(ch.id)}</span>
            ${channelMonogram(ch)}
            <div>
              <div class="glass-card-title" style="font-size:21px;">${esc(ch.name)}</div>
              <div class="glass-card-sub">${esc(ch.category)}</div>
            </div>
          </button>
        `).join('') || `<div class="glass-card" style="grid-column:1/-1;" role="status">${live.error
          ? `Chaînes indisponibles · ${esc(live.error)} <button id="live-reload" class="glass-btn sm" data-focus>Réessayer</button>`
          : live.loaded ? 'Aucune chaîne disponible.' : 'Chargement des chaînes…'}</div>`}
      </div>
    `;
    host.querySelectorAll('[data-tvcat]').forEach((b) => {
      b.onclick = () => {
        setFocus(b);
        live.category = b.dataset.tvcat;
        renderLiveTv();
      };
      if (b.dataset.tvcat === focusCategory) setFocus(b);
    });
    if ($('live-reload')) $('live-reload').onclick = () => {
      loadLiveChannels();
      loadLiveHealth();
      renderLiveTv();
    };
    bindChannelButtons(host);
    if (state.tab === 'livetv') ensureFocus();
  }

  async function playChannelById(channelId) {
    const request = ++state.player.request;
    const live = state.livetv;
    const channels = live.loaded ? live.channels : await loadLiveChannels();
    if (request !== state.player.request) return;
    const ch = channels.find((entry) => String(entry.id) === String(channelId));
    if (!ch?.stream_url) {
      showToast('TV Direct', 'Chaîne indisponible', 'amber', 4);
      return;
    }

    live.lastChannelId = String(ch.id);
    loadLiveHealth();
    stopAudioStream();
    startPlayerWithSession({
      item: {
        id: `iptv_${ch.id}`,
        name: ch.name,
        series_name: ch.category ? `TV Direct · ${ch.category}` : 'TV Direct',
        poster_url: '',
        backdrop_url: '',
        runtime_seconds: 0,
        position_seconds: 0,
      },
      mode: 'hls',
      stream_url: ch.stream_url,
      audio_tracks: [],
      subtitle_tracks: [],
      trickplay: null,
      next_episode: null,
      is_live: true,
      channel_id: String(ch.id),
      quality: ch.quality,
    }, 0);
  }

  async function zapChannel(delta) {
    const live = state.livetv;
    const request = ++state.player.request;
    loadLiveHealth();
    const channels = live.loaded ? live.channels : await loadLiveChannels();
    if (request !== state.player.request) return;
    if (channels.length) {
      const current = state.player.session?.channel_id || live.lastChannelId;
      let index = channels.findIndex((ch) => String(ch.id) === current);
      if (index < 0 && delta < 0) index = 0;
      for (let step = 0; step < channels.length; step += 1) {
        index = (index + delta + channels.length) % channels.length;
        const ch = channels[index];
        if (String(ch.id) === current || !ch.stream_url || live.health.get(String(ch.id))?.online === false) continue;
        return playChannelById(ch.id);
      }
    }
    showToast('TV Direct', 'Aucune autre chaîne disponible', 'amber', 4);
  }

  function toggleZapDrawer(force) {
    const drawer = $('zap-drawer');
    if (!drawer) return;
    const open = state.player.session?.is_live && (force ?? !overlayVisible('zap-drawer'));
    drawer.classList.toggle('hidden', !open);
    $('osd-zap-btn')?.setAttribute('aria-expanded', String(Boolean(open)));
    if (!open) {
      if (state.player.open) {
        wakePlayerOsd();
        if (getFocusScope() === $('player-osd') && $('osd-zap-btn')) setFocus($('osd-zap-btn'));
        else ensureFocus();
      }
      return;
    }
    const current = state.player.session.channel_id;
    drawer.innerHTML = `
      <div class="section-header"><h2 class="section-title">Chaînes en direct</h2>
        <button id="zap-close" class="glass-btn sm" data-focus>${ico('x', 'ico-sm')} Fermer</button>
      </div>
      <div class="zap-list">
        ${state.livetv.channels.map((ch) => `
          <button class="zap-item ${String(ch.id) === current ? 'active' : ''}" data-focus data-tvch="${esc(ch.id)}" style="--card-accent:${esc(accentColor(ch.accent))}" ${String(ch.id) === current ? 'aria-current="true"' : ''}>
            ${channelMonogram(ch)} <span>${esc(ch.name)}</span> ${channelStatusDot(ch.id)}
          </button>
        `).join('')}
      </div>
    `;
    $('zap-close').onclick = () => toggleZapDrawer(false);
    bindChannelButtons(drawer);
    wakePlayerOsd();
    setFocus(drawer.querySelector('[aria-current]') || $('zap-close'));
  }

  // ---------------------------------------------------------------------------
  // View 2: Cinéma (Jellyfin Library + Search + AI Picker + Seerr Discover)
  // ---------------------------------------------------------------------------
  async function loadSeerrDiscover() {
    state.cinema.seerrMode = true;
    drawCinemaView();
    try {
      state.cinema.seerrData = await apiGet(`/api/seerr/discover?q=${encodeURIComponent(state.cinema.query || '')}`);
    } catch (err) {
      state.cinema.seerrData = { online: false, error: err.message, items: [] };
    }
    drawCinemaView();
  }

  async function renderCinema() {
    if (!state.cinema.genres.length) {
      apiGet('/api/jellyfin/genres').then((r) => {
        state.cinema.genres = r.genres || [];
        drawCinemaView();
      }).catch(() => {});
    }
    if (!state.cinema.items.length && !state.cinema.query) {
      await loadCinemaLibrary();
    } else {
      drawCinemaView();
    }
  }

  async function loadCinemaLibrary() {
    const c = state.cinema;
    const request = ++c.libraryRequest;
    const qs = new URLSearchParams({
      media_type: c.mediaType,
      filter_mode: c.filterMode,
      genre: c.genre,
      query: c.query,
      limit: '70',
    });
    try {
      const res = await apiGet(`/api/jellyfin/library?${qs.toString()}`);
      if (request !== c.libraryRequest) return;
      c.items = res.items || [];
      drawCinemaView();
    } catch (err) {
      if (request === c.libraryRequest && state.tab === 'cinema') showToast('Cinéma', err.message, 'red', 4);
    }
  }

  function submitCinemaSearch(query) {
    state.cinema.query = query.trim();
    if ($('cinema-search-input')) $('cinema-search-input').value = state.cinema.query;
    if (state.cinema.seerrMode) loadSeerrDiscover();
    else loadCinemaLibrary();
  }

  async function triggerAiRecommend() {
    state.cinema.aiLoading = true;
    drawCinemaView();
    try {
      state.cinema.aiPicks = await apiPost('/api/jellyfin/recommend', { mood: state.cinema.query || '' });
    } catch (err) {
      showToast('Recommandation IA', err.message, 'red', 4);
    } finally {
      state.cinema.aiLoading = false;
      drawCinemaView();
    }
  }

  function drawCinemaView() {
    const c = state.cinema;
    const view = $('view-cinema');
    const keyboardFocused = state.focusedEl?.id === 'cinema-kbd-btn';
    const filters = [
      { label: 'Tout', type: 'All', mode: 'all' },
      { label: 'Films', type: 'Movie', mode: 'all' },
      { label: 'Séries', type: 'Series', mode: 'all' },
      { label: 'Reprendre', type: 'All', mode: 'resume' },
      { label: 'Mieux notés', type: 'All', mode: 'top' },
      { label: 'Non vus', type: 'All', mode: 'unwatched' },
    ];

    view.innerHTML = `
      <div class="toolbar">
        ${filters.map((f, idx) => {
          const active = !c.seerrMode && c.mediaType === f.type && c.filterMode === f.mode && !c.genre;
          return `<button class="glass-btn sm ${active ? 'active' : ''}" data-focus data-cfilter="${idx}">${f.label}</button>`;
        }).join('')}
        <button id="cinema-seerr-btn" class="glass-btn sm ${c.seerrMode ? 'teal' : ''}" data-focus>${ico('globe', 'ico-sm')} Découvrir (Seerr)</button>
        <input id="cinema-search-input" class="search-input" data-focus type="text" placeholder="Rechercher un film ou une série…" value="${esc(c.query)}" />
        <button id="cinema-kbd-btn" class="glass-btn sm" data-focus>${ico('keyboard', 'ico-sm')} Clavier TV</button>
        <button id="cinema-ai-btn" class="glass-btn sm purple" data-focus>${c.aiLoading ? `${ico('loader', 'ico-sm ico-spin')} Qwen3.5 réfléchit…` : `${ico('sparkles', 'ico-sm')} Que regarder ? (IA)`}</button>
      </div>

      ${!c.seerrMode && c.genres.length ? `
        <div class="carousel" style="padding-top:2px; padding-bottom:6px; gap:10px;">
          <button class="glass-btn sm ${!c.genre ? 'teal' : ''}" data-focus data-cgenre="">Tous genres</button>
          ${c.genres.slice(0, 16).map((g) => `
            <button class="glass-btn sm ${c.genre === g ? 'teal' : ''}" data-focus data-cgenre="${esc(g)}">${esc(g)}</button>
          `).join('')}
        </div>
      ` : ''}

      ${c.seerrMode ? `
        <div class="section-block">
          <div class="section-header">
            <h2 class="section-title">${ico('globe')} Découvrir &amp; Demander · Seerr</h2>
            <span class="section-sub">${c.seerrData?.initialized ? 'Connecté à seerr.timoz.fr' : 'Configurer sur https://seerr.timoz.fr'}</span>
          </div>
          ${!c.seerrData ? '<div class="glass-card">Chargement Seerr…</div>' : (
            !c.seerrData.initialized ? `
              <div class="glass-card">
                <div class="glass-card-title">Seerr est en ligne sur https://seerr.timoz.fr</div>
                <div class="glass-card-sub">Connectez-vous une première fois avec votre compte Jellyfin sur https://seerr.timoz.fr pour activer les demandes automatiques vers Radarr &amp; Sonarr.</div>
              </div>
            ` : `
              <div class="grid-posters">
                ${(c.seerrData.items || []).map((s) => `
                  <button class="poster-card" data-focus data-seerr-id="${esc(s.id)}" data-seerr-type="${esc(s.media_type)}" data-seerr-title="${esc(s.title)}">
                    <div class="poster-thumb">
                      ${s.poster_url ? `<img src="${esc(s.poster_url)}" loading="lazy" alt="" />` : ''}
                      <span class="poster-badge">${s.status >= 4 ? 'Dispo' : (s.status >= 2 ? 'Demandé' : 'Demander')}</span>
                    </div>
                    <div class="poster-title">${esc(s.title)}</div>
                    <div class="poster-meta"><span>${esc(s.year)}</span> ${s.rating ? `<span>·</span><span class="meta-rating">${ico('star', 'ico-star')} ${esc(s.rating)}</span>` : ''}</div>
                  </button>
                `).join('')}
              </div>
            `
          )}
        </div>
      ` : ''}

      ${!c.seerrMode && c.aiPicks && c.aiPicks.picks?.length ? `
        <div class="section-block">
          <div class="section-header">
            <h2 class="section-title">${ico('sparkles')} Suggestions Qwen3.5 pour ce soir</h2>
            <span class="section-sub">Sélection locale dans votre catalogue Jellyfin</span>
          </div>
          <div class="grid-3">
            ${c.aiPicks.picks.map((p) => `
              <button class="glass-card" data-focus data-item-id="${esc(p.item.id)}" style="display:flex; gap:16px; align-items:center;">
                <img src="${esc(p.item.poster_url)}" style="width:92px; aspect-ratio:2/3; border-radius:12px; object-fit:cover;" alt="" />
                <div style="flex:1;">
                  <span class="badge-glass accent">${esc(p.badge)}</span>
                  <div class="glass-card-title" style="margin-top:8px;">${esc(p.item.name)}</div>
                  <div class="glass-card-sub" style="line-height:1.45;">${esc(p.reason)}</div>
                </div>
              </button>
            `).join('')}
          </div>
        </div>
      ` : ''}

      ${!c.seerrMode ? `
        <div class="grid-posters">
          ${c.items.map(renderPosterCard).join('')}
        </div>
      ` : ''}
    `;

    $('view-cinema').querySelectorAll('[data-cfilter]').forEach((b) => {
      b.onclick = () => {
        const f = filters[Number(b.dataset.cfilter)];
        c.seerrMode = false;
        c.mediaType = f.type;
        c.filterMode = f.mode;
        c.genre = '';
        loadCinemaLibrary();
      };
    });
    $('cinema-seerr-btn').onclick = () => loadSeerrDiscover();
    $('view-cinema').querySelectorAll('[data-seerr-id]').forEach((b) => {
      b.onclick = async () => {
        try {
          await apiPost('/api/seerr/request', { media_type: b.dataset.seerrType, tmdb_id: Number(b.dataset.seerrId) });
          showToast('Seerr', `Demande envoyée : ${b.dataset.seerrTitle}`, 'teal', 5);
          loadSeerrDiscover();
        } catch (err) {
          showToast('Seerr', err.message, 'amber', 4);
        }
      };
    });
    $('view-cinema').querySelectorAll('[data-cgenre]').forEach((b) => {
      b.onclick = () => {
        c.genre = b.dataset.cgenre;
        loadCinemaLibrary();
      };
    });
    $('cinema-ai-btn').onclick = () => triggerAiRecommend();
    $('cinema-kbd-btn').onclick = () => openTvKeyboard('cinema');
    if (keyboardFocused && getFocusScope() === document && state.tab === 'cinema') setFocus($('cinema-kbd-btn'));
    const inp = $('cinema-search-input');
    inp.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') submitCinemaSearch(inp.value);
    });
    inp.addEventListener('input', () => {
      c.query = inp.value;
    });
    $('view-cinema').querySelectorAll('[data-item-id]').forEach((card) => {
      card.onclick = () => openDetail(card.dataset.itemId);
    });
  }

  // ---------------------------------------------------------------------------
  // Item Detail Modal + Seasons/Episodes
  // ---------------------------------------------------------------------------
  async function openDetail(itemId) {
    const request = ++state.detailRequest;
    state.detailOpen = true;
    const modal = $('detail-modal');
    modal.classList.remove('hidden');
    modal.innerHTML = `<div class="glass-card">Chargement…</div>`;
    try {
      const item = await apiGet(`/api/jellyfin/item/${encodeURIComponent(itemId)}`);
      if (request !== state.detailRequest) return;
      state.detailItem = item;
      renderDetailModal();
      ensureFocus();
    } catch (err) {
      if (request !== state.detailRequest) return;
      modal.innerHTML = `<div class="glass-card"><div class="glass-card-title">Erreur</div><div class="glass-card-sub">${esc(err.message)}</div><button class="glass-btn" data-focus id="detail-close-err">Fermer</button></div>`;
      $('detail-close-err').onclick = closeDetail;
      ensureFocus();
    }
  }

  function closeDetail() {
    state.detailRequest += 1;
    state.detailOpen = false;
    $('detail-modal').classList.add('hidden');
    ensureFocus();
  }

  function renderDetailModal() {
    const d = state.detailItem;
    if (!d) return;
    const playTarget = d.recommended_episode ? d.recommended_episode.id : d.id;
    const resumeHtml = d.recommended_episode
      ? `${ico('play', 'ico-sm')} ${esc(`S${String(d.recommended_episode.season_number || 1).padStart(2, '0')}E${String(d.recommended_episode.episode_number || 1).padStart(2, '0')} · ${d.recommended_episode.name}`)}`
      : (d.position_seconds > 20 ? `${ico('play', 'ico-sm')} ${esc(`Reprendre (${fmtDur(d.position_seconds)})`)}` : `${ico('play', 'ico-sm')} Regarder`);

    const seasonsHtml = (d.seasons || []).map((s) => `
      <div class="section-block">
        <div class="section-header"><h3 class="section-title">${esc(s.name)}</h3><span class="section-sub">${s.episodes.length} épisodes</span></div>
        <div class="carousel">
          ${s.episodes.map((ep) => `
            <button class="landscape-card" data-focus data-ep-play="${esc(ep.id)}">
              <div class="landscape-thumb">
                <img src="${esc(ep.poster_url || d.backdrop_url)}" loading="lazy" alt="" />
                ${ep.played_percentage > 1 ? `<div class="poster-progress"><span style="width:${Math.min(100, Number(ep.played_percentage))}%"></span></div>` : ''}
                <span class="poster-badge">E${esc(String(ep.episode_number || 1).padStart(2, '0'))}</span>
              </div>
              <div class="poster-title">${esc(ep.name)}</div>
              <div class="poster-meta">${ep.runtime_minutes ? `${esc(ep.runtime_minutes)} min` : ''}</div>
            </button>
          `).join('')}
        </div>
      </div>
    `).join('');

    $('detail-modal').innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center;">
        <button class="glass-btn" data-focus id="detail-back">${ico('arrow-left', 'ico-sm')} Retour</button>
        <div style="display:flex; gap:10px;">
          ${(d.audio_tracks || []).slice(0, 2).map((a) => `<span class="badge-glass">${ico('volume-2', 'ico-sm')} ${esc(a.title)}</span>`).join('')}
          ${(d.subtitle_tracks || []).length ? `<span class="badge-glass">${ico('captions', 'ico-sm')} ${d.subtitle_tracks.length} sous-titres</span>` : ''}
        </div>
      </div>

      <div class="detail-hero" style="background: linear-gradient(90deg, rgba(8,12,20,0.95) 0%, rgba(8,12,20,0.72) 55%, rgba(8,12,20,0.45) 100%), ${esc(cssUrl(d.backdrop_url))} center/cover;">
        <img class="detail-poster" src="${esc(d.poster_url || d.backdrop_url)}" alt="" />
        <div style="display:flex; flex-direction:column; gap:14px; position:relative; z-index:2;">
          <div class="hero-badges">
            <span class="badge-glass accent">${d.type === 'Series' ? 'SÉRIE' : 'FILM'}</span>
            ${d.year ? `<span class="badge-glass">${esc(d.year)}</span>` : ''}
            ${d.rating ? `<span class="badge-glass">${ico('star', 'ico-star')} ${esc(d.rating)}</span>` : ''}
            ${d.runtime_minutes ? `<span class="badge-glass">${esc(d.runtime_minutes)} min</span>` : ''}
            ${(d.genres || []).slice(0, 3).map((g) => `<span class="badge-glass">${esc(g)}</span>`).join('')}
          </div>
          <h1 class="hero-title" style="font-size:44px;">${esc(d.name)}</h1>
          <p class="hero-overview" style="-webkit-line-clamp:5;">${esc(d.overview || '')}</p>
          ${d.people?.length ? `<div class="poster-meta" style="font-size:15px;">Avec : ${d.people.slice(0, 5).map((p) => esc(p.name)).join(' · ')}</div>` : ''}
          <div class="hero-actions">
            <button class="glass-btn primary" data-focus id="detail-play">${resumeHtml}</button>
            <button class="glass-btn teal" data-focus id="detail-play-cinema">${ico('film', 'ico-sm')} Soirée Cinéma (Lumières + Film)</button>
          </div>
        </div>
      </div>

      ${seasonsHtml}

      ${d.similar?.length ? `
        <div class="section-block">
          <div class="section-header"><h3 class="section-title">Titres similaires</h3></div>
          <div class="carousel">${d.similar.map(renderPosterCard).join('')}</div>
        </div>
      ` : ''}
    `;

    $('detail-back').onclick = closeDetail;
    $('detail-play').onclick = () => playJellyfinItem(playTarget);
    $('detail-play-cinema').onclick = () => {
      callHA('script', 'routine_cinema', {});
      playJellyfinItem(playTarget);
    };
    $('detail-modal').querySelectorAll('[data-ep-play]').forEach((b) => {
      b.onclick = () => playJellyfinItem(b.dataset.epPlay);
    });
    $('detail-modal').querySelectorAll('[data-item-id]').forEach((b) => {
      b.onclick = () => openDetail(b.dataset.itemId);
    });
  }

  // ---------------------------------------------------------------------------
  // Fullscreen Liquid Glass Video Player (Jellyfin + YouTube)
  // ---------------------------------------------------------------------------
  function isOsdVisible() {
    return !$('player-osd').classList.contains('osd-hidden');
  }

  function wakePlayerOsd() {
    $('player-osd').classList.remove('osd-hidden');
    clearTimeout(state.osdTimer);
    if (state.player.embedded || overlayVisible('zap-drawer') || overlayVisible('player-error-card')) return;
    state.osdTimer = setTimeout(() => {
      if (state.player.open && !$('tv-video').paused && $('track-picker').classList.contains('hidden')) {
        $('player-osd').classList.add('osd-hidden');
      }
    }, 4200);
  }

  function stopAudioStream() {
    const a = $('tv-audio');
    if (!a.paused) a.pause();
    a.removeAttribute('src');
    a.load();
    state.music.activeRadio = null;
    state.music.playing = false;
    $('mini-audio-bar').classList.add('hidden');
  }

  async function playJellyfinItem(itemId, audioIndex = null, subtitleIndex = null, resumeAt = null) {
    const request = ++state.player.request;
    stopAudioStream();
    try {
      const qs = new URLSearchParams();
      if (audioIndex !== null) qs.set('audio_index', String(audioIndex));
      if (subtitleIndex !== null) qs.set('subtitle_index', String(subtitleIndex));
      const session = await apiGet(`/api/jellyfin/play/${encodeURIComponent(itemId)}?${qs.toString()}`);
      if (request === state.player.request) startPlayerWithSession(session, resumeAt);
    } catch (err) {
      if (request === state.player.request) showToast('Lecture impossible', err.message, 'red', 5);
    }
  }

  function playWebVideo(video) {
    stopAudioStream();
    const src = video.proxy_url || video.stream_url;
    const session = {
      item: {
        id: video.id || 'web',
        name: video.title || 'Vidéo Web',
        series_name: video.channel || 'YouTube',
        poster_url: video.thumbnail || '',
        backdrop_url: video.thumbnail || '',
        runtime_seconds: video.duration || 0,
        position_seconds: 0,
      },
      mode: video.is_hls ? 'hls' : 'direct',
      stream_url: src,
      embed_url: video.embed_url,
      needs_embed: video.needs_embed || !src,
      audio_tracks: [],
      subtitle_tracks: [],
      trickplay: null,
      next_episode: null,
      is_youtube: true,
      sponsorblock: video.sponsorblock || [],
    };
    startPlayerWithSession(session, 0);
  }

  function reportJellyfinProgress(session, position, paused, event) {
    if (!session || session.is_youtube || session.is_live) return;
    apiPost('/api/jellyfin/progress', {
      item_id: session.item.id,
      media_source_id: session.media_source_id,
      play_session_id: session.play_session_id,
      position_seconds: position,
      is_paused: paused,
      event,
    }).catch(() => {});
  }

  function setPlayerBuffering(show, label = 'Chargement du flux…') {
    $('player-buffering')?.classList.toggle('hidden', !show);
    if (show && $('player-buffering-label')) $('player-buffering-label').textContent = label;
  }

  function stopPlayerMedia() {
    const p = state.player;
    p.mediaEvents?.abort();
    p.mediaEvents = null;
    if (p.hls) {
      const hls = p.hls;
      p.hls = null;
      hls.destroy();
    }
    const video = $('tv-video');
    video.pause();
    video.removeAttribute('src');
    video.load();
  }

  function setEmbedMode(embedUrl = '') {
    const p = state.player;
    const frame = $('yt-embed-frame');
    p.embedded = Boolean(embedUrl);
    if (frame) {
      frame.classList.toggle('hidden', !p.embedded);
      if (p.embedded) frame.title = p.session.item.name || 'Lecteur YouTube';
      frame.src = embedUrl || 'about:blank';
    }
    $('tv-video').classList.toggle('hidden', p.embedded);
    const osd = $('player-osd');
    osd.querySelector('.osd-bottom').classList.toggle('hidden', p.embedded);
    osd.querySelector('.osd-top').style.pointerEvents = p.embedded ? 'none' : '';
    $('player-back').style.pointerEvents = p.embedded ? 'auto' : '';
  }

  function enterEmbeddedPlayer(session) {
    if (!session.embed_url || !$('yt-embed-frame')) return false;
    let url;
    try { url = new URL(session.embed_url); } catch (_) { return false; }
    if (url.origin !== 'https://www.youtube-nocookie.com' || !url.pathname.startsWith('/embed/')) return false;

    stopPlayerMedia();
    setPlayerBuffering(false);
    $('player-error-card')?.classList.add('hidden');
    setEmbedMode(url.href);
    $('osd-end-time').textContent = '';
    pushTvState({ playback_state: 'playing' });
    wakePlayerOsd();
    setFocus($('player-back'));
    return true;
  }

  function showPlayerError(session, message, resumeAt) {
    if (state.player.session !== session) return;
    const position = $('tv-video').currentTime || resumeAt;
    stopPlayerMedia();
    setPlayerBuffering(false);
    toggleZapDrawer(false);
    $('track-picker').classList.add('hidden');
    $('player-trickplay').classList.add('hidden');
    $('next-ep-card').classList.add('hidden');
    pushTvState({ playback_state: 'paused', position });

    const card = $('player-error-card');
    if (!card) {
      showToast('Lecture impossible', message, 'red', 5);
      wakePlayerOsd();
      return;
    }
    card.innerHTML = `
      ${ico('alert-circle')}
      <h2>Lecture impossible</h2>
      <p role="status">${esc(message)}</p>
      <div class="error-actions">
        <button id="player-error-retry" class="glass-btn primary" data-focus>${ico('refresh', 'ico-sm')} Réessayer</button>
        ${session.is_live ? '<button id="player-error-next" class="glass-btn" data-focus>Chaîne suivante</button>' : ''}
        ${session.embed_url ? '<button id="player-error-embed" class="glass-btn" data-focus>Lecteur intégré</button>' : ''}
        <button id="player-error-back" class="glass-btn" data-focus>Retour</button>
      </div>
    `;
    $('player-error-retry').onclick = () => startPlayerWithSession(session, position);
    $('player-error-back').onclick = () => closePlayer();
    if ($('player-error-next')) $('player-error-next').onclick = () => zapChannel(1);
    if ($('player-error-embed')) $('player-error-embed').onclick = () => {
      if (!enterEmbeddedPlayer(session)) showToast('YouTube', 'Lecteur intégré indisponible', 'amber', 4);
    };
    card.classList.remove('hidden');
    wakePlayerOsd();
    ensureFocus();
  }

  function startPlayerWithSession(session, resumeOverride = null) {
    const p = state.player;
    const previous = p.session;
    if (previous !== session) reportJellyfinProgress(previous, $('tv-video').currentTime || state.tv.position || 0, true, 'stop');
    p.request += 1;
    stopPlayerMedia();
    setEmbedMode();

    p.open = true;
    p.session = session;
    p.nextCardShown = false;
    p.lastProgressSent = 0;

    $('player-overlay').classList.remove('hidden');
    $('zap-drawer')?.classList.add('hidden');
    $('player-error-card')?.classList.add('hidden');
    $('next-ep-card').classList.add('hidden');
    $('track-picker').classList.add('hidden');
    $('player-trickplay').classList.add('hidden');
    const zap = $('osd-zap-btn');
    zap?.classList.toggle('hidden', !session.is_live);
    zap?.setAttribute('aria-expanded', 'false');
    for (const id of ['osd-rew', 'osd-fwd', 'osd-audio-btn', 'osd-subs-btn']) {
      $(id).classList.toggle('hidden', Boolean(session.is_live));
    }

    const item = session.item;
    $('osd-title').textContent = item.name || 'Lecture';
    $('osd-subtitle').textContent = item.series_name
      ? `${item.series_name}${item.season_number ? ` · S${String(item.season_number).padStart(2, '0')}E${String(item.episode_number || 1).padStart(2, '0')}` : ''}`
      : (item.year ? `${item.year}` : 'Timoz TV');

    const video = $('tv-video');
    video.querySelectorAll('track').forEach((t) => t.remove());
    const startPos = resumeOverride ?? (item.position_seconds > 12 ? item.position_seconds : 0);
    $('osd-playpause').textContent = 'Lire';
    updatePlayerTimeline(session, startPos, item.runtime_seconds || 0);

    if (startPos > 15 && resumeOverride === null) {
      showToast('Reprise de lecture', `À ${fmtDur(startPos)}`, 'teal', 4);
    }
    if (previous !== session) reportJellyfinProgress(session, startPos, false, 'start');
    pushTvState({
      playback_state: 'playing',
      source_type: session.is_live ? 'livetv' : session.is_youtube ? 'youtube' : 'jellyfin',
      title: item.name,
      subtitle: $('osd-subtitle').textContent,
      series_name: item.series_name || '',
      season_number: item.season_number || null,
      episode_number: item.episode_number || null,
      media_content_id: item.id,
      artwork_url: item.poster_url || item.backdrop_url || '',
      duration: item.runtime_seconds || 0,
      position: startPos,
      audio_tracks: session.audio_tracks || [],
      subtitle_tracks: session.subtitle_tracks || [],
    });

    if (session.needs_embed && enterEmbeddedPlayer(session)) return;
    const srcUrl = String(session.stream_url || '');
    let source;
    try { source = new URL(srcUrl, window.location.href); } catch (_) {}
    if (!srcUrl || !source || !['http:', 'https:'].includes(source.protocol)) {
      showPlayerError(session, 'Aucun flux vidéo disponible.', startPos);
      return;
    }
    const isSameOrigin = (String(srcUrl).startsWith('/') || srcUrl.startsWith(window.location.origin))
      && source.origin === window.location.origin;
    if (isSameOrigin) video.crossOrigin = 'anonymous';
    else video.removeAttribute('crossorigin');

    (session.subtitle_tracks || []).forEach((st) => {
      const tr = document.createElement('track');
      tr.kind = 'subtitles';
      tr.label = st.title;
      tr.srclang = st.language || 'fr';
      tr.src = st.url;
      video.appendChild(tr);
    });

    const mediaEvents = new AbortController();
    p.mediaEvents = mediaEvents;
    const options = { signal: mediaEvents.signal };
    const tryPlay = () => {
      if (p.mediaEvents !== mediaEvents) return;
      video.play().catch((err) => {
        if (p.mediaEvents === mediaEvents && err.name === 'NotAllowedError') {
          setPlayerBuffering(false);
          wakePlayerOsd();
        }
      });
    };
    for (const event of ['waiting', 'stalled', 'loadstart']) {
      video.addEventListener(event, () => setPlayerBuffering(true), options);
    }
    for (const event of ['playing', 'canplay', 'loadeddata']) {
      video.addEventListener(event, () => setPlayerBuffering(false), options);
    }
    video.addEventListener('error', () => {
      if (video.error && !enterEmbeddedPlayer(session)) {
        showPlayerError(session, 'Le flux vidéo a été interrompu ou ne peut pas être décodé.', startPos);
      }
    }, options);
    setPlayerBuffering(true);
    wakePlayerOsd();
    setFocus($('osd-playpause'));

    const Hls = window.Hls;
    if (session.mode === 'hls' && Hls?.isSupported()) {
      const hls = new Hls({
        startPosition: startPos > 0 ? startPos : -1,
        maxBufferLength: 35,
        liveSyncDurationCount: 3,
        liveMaxLatencyDurationCount: 10,
        maxBufferHole: 1.5,
        manifestLoadingTimeOut: 15000,
        fragLoadingTimeOut: 25000,
        fragLoadingMaxRetry: 4,
        levelLoadingMaxRetry: 4,
      });
      p.hls = hls;
      let networkRetries = 0;
      let mediaRetries = 0;
      let manifestParsed = false;
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        manifestParsed = true;
        tryPlay();
      });
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (p.hls !== hls || !data.fatal) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
          if (networkRetries < 3) {
            networkRetries += 1;
            setPlayerBuffering(true, 'Reconnexion au flux…');
            // startLoad restarts the stream controllers after a manifest has been loaded.
            if (!manifestParsed) hls.loadSource(srcUrl);
            hls.startLoad();
          } else {
            showPlayerError(session, 'Le flux ne répond plus.', startPos);
          }
          return;
        }
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRetries < 2) {
          mediaRetries += 1;
          setPlayerBuffering(true, 'Reprise de la lecture…');
          hls.recoverMediaError();
        } else if (!enterEmbeddedPlayer(session)) {
          showPlayerError(session, 'Le flux vidéo ne peut pas être décodé.', startPos);
        }
      });
      hls.loadSource(srcUrl);
      hls.attachMedia(video);
    } else {
      video.addEventListener('loadedmetadata', () => {
        if (startPos > 0 && startPos < (video.duration || Infinity)) {
          video.currentTime = startPos;
        }
        tryPlay();
      }, { ...options, once: true });
      video.src = srcUrl;
    }
  }

  function closePlayer(endedNaturally = false) {
    const p = state.player;
    if (!p.open) return;
    reportJellyfinProgress(p.session, $('tv-video').currentTime || state.tv.position || 0, true, 'stop');
    p.request += 1;
    p.open = false;
    p.session = null;
    stopPlayerMedia();
    setEmbedMode();
    clearTimeout(state.osdTimer);
    $('player-overlay').classList.add('hidden');
    $('next-ep-card').classList.add('hidden');
    $('track-picker').classList.add('hidden');
    $('player-trickplay').classList.add('hidden');
    $('zap-drawer')?.classList.add('hidden');
    $('osd-zap-btn')?.setAttribute('aria-expanded', 'false');
    $('player-error-card')?.classList.add('hidden');
    setPlayerBuffering(false);

    pushTvState({
      playback_state: 'idle',
      source_type: state.tab,
      title: 'Timoz TV',
      subtitle: 'Prêt',
      position: 0,
      duration: 0,
    }, { ended_naturally: endedNaturally });

    ensureFocus();
  }

  function togglePlayPause() {
    if (state.player.open) {
      if (!state.player.mediaEvents) return;
      const v = $('tv-video');
      if (v.paused) v.play().catch(() => {});
      else v.pause();
      wakePlayerOsd();
      return;
    }
    if (state.music.activeRadio) {
      const a = $('tv-audio');
      if (a.paused) a.play();
      else a.pause();
    }
  }

  function updatePlayerTimeline(session, current, duration) {
    if (session.is_live) {
      $('osd-progress-fill').style.width = '100%';
      $('osd-time-cur').textContent = session.quality ? `DIRECT · ${session.quality}` : 'DIRECT';
      $('osd-time-rem').textContent = current > 0 ? fmtDur(current) : '';
      $('osd-end-time').textContent = 'En direct';
      return;
    }
    const remaining = Math.max(0, duration - current);
    $('osd-progress-fill').style.width = `${duration > 0 ? Math.min(100, (current / duration) * 100) : 0}%`;
    $('osd-time-cur').textContent = fmtDur(current);
    $('osd-time-rem').textContent = duration > 0 ? `-${fmtDur(remaining)}` : '';
    $('osd-end-time').textContent = duration > 0 ? `Se termine à ${fmtEndTime(remaining)}` : '';
  }

  function initPlayerEvents() {
    const video = $('tv-video');
    $('player-buffering')?.setAttribute('role', 'status');
    $('player-back').onclick = () => closePlayer(false);
    $('osd-playpause').onclick = togglePlayPause;
    $('osd-rew').onclick = () => { video.currentTime = Math.max(0, video.currentTime - 10); wakePlayerOsd(); };
    $('osd-fwd').onclick = () => { video.currentTime = Math.min(video.duration || 99999, video.currentTime + 10); wakePlayerOsd(); };
    $('osd-cinema-btn').onclick = () => callHA('script', 'routine_cinema', {});
    $('osd-audio-btn').onclick = () => openTrackPicker('audio');
    $('osd-subs-btn').onclick = () => openTrackPicker('subs');
    const zap = $('osd-zap-btn');
    if (zap) {
      zap.setAttribute('aria-controls', 'zap-drawer');
      zap.onclick = () => toggleZapDrawer();
    }

    $('osd-progress-wrap').addEventListener('click', (ev) => {
      if (!state.player.mediaEvents || state.player.session.is_live) return;
      const rect = ev.currentTarget.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
      const dur = video.duration || state.player.session?.item?.runtime_seconds || 0;
      if (dur > 0) {
        video.currentTime = ratio * dur;
        wakePlayerOsd();
      }
    });

    $('osd-progress-wrap').addEventListener('mousemove', (ev) => {
      const tp = state.player.session?.trickplay;
      const dur = video.duration || state.player.session?.item?.runtime_seconds || 0;
      if (!tp || dur <= 0) return;
      const rect = ev.currentTarget.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
      const sec = ratio * dur;
      const idxTotal = Math.floor((sec * 1000) / tp.interval_ms);
      const perTile = tp.tile_width * tp.tile_height;
      const tileIdx = Math.floor(idxTotal / perTile);
      const localIdx = idxTotal % perTile;
      const col = localIdx % tp.tile_width;
      const row = Math.floor(localIdx / tp.tile_width);
      const scale = 240 / tp.width;
      const thumb = $('trickplay-thumb');
      thumb.style.backgroundImage = cssUrl(tp.url_template.replace('{index}', String(tileIdx)));
      thumb.style.backgroundSize = `${tp.tile_width * 240}px ${tp.tile_height * tp.height * scale}px`;
      thumb.style.backgroundPosition = `-${col * 240}px -${row * tp.height * scale}px`;
      $('trickplay-time').textContent = fmtDur(sec);
      $('player-trickplay').classList.remove('hidden');
    });
    $('osd-progress-wrap').addEventListener('mouseleave', () => $('player-trickplay').classList.add('hidden'));

    video.addEventListener('play', () => {
      if (!state.player.mediaEvents || video.paused) return;
      $('osd-playpause').textContent = 'Pause';
      pushTvState({ playback_state: 'playing', position: video.currentTime || 0 });
    });
    video.addEventListener('pause', () => {
      if (!state.player.mediaEvents || !video.paused || video.readyState < 1) return;
      $('osd-playpause').textContent = 'Lire';
      pushTvState({ playback_state: 'paused', position: video.currentTime || 0 });
      reportJellyfinProgress(state.player.session, video.currentTime || 0, true, 'progress');
    });

    video.addEventListener('timeupdate', () => {
      if (!state.player.mediaEvents || video.readyState < 1) return;
      const session = state.player.session;
      const cur = video.currentTime || 0;
      const dur = session.is_live ? 0 : (Number.isFinite(video.duration) ? video.duration : session.item.runtime_seconds || 0);
      updatePlayerTimeline(session, cur, dur);

      const now = Date.now();
      if (now - state.player.lastProgressSent > 10000) {
        state.player.lastProgressSent = now;
        pushTvState({ position: cur, duration: dur });
        reportJellyfinProgress(session, cur, video.paused, 'progress');
      }

      // Next episode prompt in last 25 seconds
      const nextEp = state.player.session?.next_episode;
      if (nextEp && dur > 60 && dur - cur <= 25 && !state.player.nextCardShown) {
        state.player.nextCardShown = true;
        const card = $('next-ep-card');
        card.classList.remove('hidden');
        card.innerHTML = `
          <div style="font-size:12px; color:var(--accent-teal); font-weight:700; text-transform:uppercase;">Épisode suivant</div>
          <div style="font-size:18px; font-weight:700; margin:6px 0;">${esc(nextEp.name)}</div>
          <div style="display:flex; gap:10px; margin-top:12px;">
            <button class="glass-btn primary sm" data-focus id="next-ep-go">Lancer maintenant</button>
            <button class="glass-btn sm" data-focus id="next-ep-dismiss">Masquer</button>
          </div>
        `;
        $('next-ep-go').onclick = () => playJellyfinItem(nextEp.id);
        $('next-ep-dismiss').onclick = () => card.classList.add('hidden');
      }

      // SponsorBlock auto-skip on YouTube videos
      const sb = state.player.session?.sponsorblock;
      if (sb && sb.length && !video.paused) {
        const hit = sb.find((seg) => cur >= seg.start && cur < seg.end - 0.6);
        if (hit) {
          video.currentTime = hit.end;
          showToast('SponsorBlock', `Segment sauté (${hit.category})`, 'purple', 3);
        }
      }

      // Ambilight Hue sampler
      if (state.tv.ambilight_hue && !video.paused && now - state.player.lastAmbilightAt > 3500) {
        state.player.lastAmbilightAt = now;
        sampleAmbilight(video);
      }
    });

    video.addEventListener('ended', () => {
      if (!state.player.mediaEvents || !video.ended) return;
      const nextEp = state.player.session?.next_episode;
      if (nextEp && !state.tv.sleep_at_end_of_episode) {
        playJellyfinItem(nextEp.id);
      } else {
        closePlayer(true);
      }
    });
  }

  function openTrackPicker(kind) {
    const picker = $('track-picker');
    if (!picker.classList.contains('hidden')) {
      picker.classList.add('hidden');
      return;
    }
    const s = state.player.session;
    if (!s) return;
    if (kind === 'audio') {
      const tracks = s.audio_tracks || [];
      picker.innerHTML = `
        <div class="cc-section-title">Pistes Audio</div>
        ${tracks.length ? tracks.map((t) => `
          <button class="glass-btn sm ${t.index === s.audio_index ? 'primary' : ''}" data-focus data-pick-audio="${esc(t.index)}">${esc(t.title)}</button>
        `).join('') : '<div class="glass-card-sub">Une seule piste audio disponible.</div>'}
        <button class="glass-btn sm" data-focus id="close-picker">Fermer</button>
      `;
      picker.querySelectorAll('[data-pick-audio]').forEach((b) => {
        b.onclick = () => {
          const curTime = $('tv-video').currentTime || 0;
          picker.classList.add('hidden');
          playJellyfinItem(s.item.id, Number(b.dataset.pickAudio), s.subtitle_index, curTime);
        };
      });
    } else {
      const tracks = s.subtitle_tracks || [];
      const video = $('tv-video');
      picker.innerHTML = `
        <div class="cc-section-title">Sous-titres</div>
        <button class="glass-btn sm" data-focus data-pick-sub="-1">Désactivés</button>
        ${tracks.map((t, idx) => `
          <button class="glass-btn sm" data-focus data-pick-sub="${idx}">${esc(t.title)}</button>
        `).join('')}
        <button class="glass-btn sm" data-focus id="close-picker">Fermer</button>
      `;
      picker.querySelectorAll('[data-pick-sub]').forEach((b) => {
        b.onclick = () => {
          const targetIdx = Number(b.dataset.pickSub);
          Array.from(video.textTracks || []).forEach((tt, i) => {
            tt.mode = i === targetIdx ? 'showing' : 'disabled';
          });
          picker.classList.add('hidden');
          showToast('Sous-titres', targetIdx < 0 ? 'Désactivés' : tracks[targetIdx]?.title, 'teal', 3);
        };
      });
    }
    $('close-picker').onclick = () => picker.classList.add('hidden');
    picker.classList.remove('hidden');
    ensureFocus();
  }

  function sampleAmbilight(video) {
    try {
      const canvas = $('ambilight-canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(video, 0, 0, 16, 9);
      const data = ctx.getImageData(0, 0, 16, 9).data;
      let r = 0, g = 0, b = 0, n = 0;
      for (let i = 0; i < data.length; i += 4) {
        const lum = data[i] + data[i + 1] + data[i + 2];
        if (lum < 60 || lum > 720) continue;
        r += data[i]; g += data[i + 1]; b += data[i + 2]; n++;
      }
      if (!n) return;
      r = Math.round(r / n); g = Math.round(g / n); b = Math.round(b / n);
      const [pr, pg, pb] = state.player.lastAmbilightRgb;
      if (Math.abs(r - pr) + Math.abs(g - pg) + Math.abs(b - pb) < 42) return;
      state.player.lastAmbilightRgb = [r, g, b];
      callHA('light', 'turn_on', { entity_id: 'light.lampe', rgb_color: [r, g, b], transition: 2 });
    } catch (_) {}
  }

  // ---------------------------------------------------------------------------
  // View 3: Musique (Music Assistant + Radios Hi-Fi + LRCLIB Lyrics)
  // ---------------------------------------------------------------------------
  async function renderMusic() {
    try {
      state.music.overview = await apiGet('/api/music/overview');
    } catch (_) {}
    drawMusicView();
  }

  async function playRadioStream(radio) {
    if (state.player.open) closePlayer();
    const a = $('tv-audio');
    a.src = radio.stream_url;
    a.play().catch((err) => showToast('Audio', err.message, 'red', 4));
    state.music.activeRadio = radio;
    state.music.playing = true;
    state.music.lyrics = null;

    $('mini-audio-bar').classList.remove('hidden');
    $('mini-audio-title').textContent = radio.name;
    $('mini-audio-sub').textContent = radio.subtitle;
    $('mini-audio-open').onclick = () => switchTab('music');
    $('mini-audio-stop').onclick = stopAudioStream;

    pushTvState({
      playback_state: 'playing',
      source_type: 'radio',
      title: radio.name,
      subtitle: radio.subtitle,
      artwork_url: '',
      duration: 0,
      position: 0,
    });
    if (state.tab === 'music') drawMusicView();
  }

  function drawMusicView() {
    const ov = state.music.overview || { players: [], playlists: [], tracks: [], radios: [] };
    const active = state.music.activeRadio;

    $('view-music').innerHTML = `
      ${active ? `
        <div class="music-now-playing" style="border-color:${esc(accentColor(active.accent))};">
          <div class="music-cover-big" style="background:linear-gradient(135deg, ${esc(accentColor(active.accent))}, #111827);">
            <span>${esc(active.badge || 'LIVE')}</span>
          </div>
          <div>
            <span class="badge-glass accent">EN LECTURE SUR ${esc(state.tv.active_audio_label || 'HDMI')}</span>
            <h1 class="hero-title" style="margin-top:12px;">${esc(active.name)}</h1>
            <p class="hero-overview" style="margin-top:8px;">${esc(active.subtitle)} · ${esc(active.genre || '')}</p>
            <div class="hero-actions" style="margin-top:20px;">
              <button class="glass-btn primary" data-focus id="music-toggle-btn">${$('tv-audio').paused ? `${ico('play', 'ico-sm')} Reprendre` : `${ico('pause', 'ico-sm')} Pause`}</button>
              <button class="glass-btn" data-focus id="music-stop-btn">${ico('stop', 'ico-sm')} Arrêter</button>
              <button class="glass-btn teal" data-focus id="music-photos-btn">${ico('image', 'ico-sm')} Lancer Souvenirs en fond</button>
            </div>
          </div>
        </div>
      ` : ''}

      <div class="section-block">
        <div class="section-header">
          <h2 class="section-title">Radios Hi-Fi &amp; Ambiances</h2>
          <span class="section-sub">Diffusion directe sur ${esc(state.tv.active_audio_label || 'TV Toshiba (HDMI)')}</span>
        </div>
        <div class="grid-4" style="grid-template-columns: repeat(5, minmax(0, 1fr));">
          ${(ov.radios || []).map((r, idx) => `
            <button class="radio-card" data-focus data-radio="${idx}" style="--card-accent:${esc(accentColor(r.accent))}">
              <span class="radio-badge">${esc(r.badge)}</span>
              <div>
                <div class="glass-card-title">${esc(r.name)}</div>
                <div class="glass-card-sub">${esc(r.subtitle)}</div>
              </div>
            </button>
          `).join('')}
        </div>
      </div>

      <div class="section-block">
        <div class="section-header">
          <h2 class="section-title">Lecteurs Music Assistant</h2>
          <span class="section-sub">${ov.ma_online ? 'Connecté à music.timoz.fr' : 'Serveur hors ligne'}</span>
        </div>
        <div class="grid-3">
          ${(ov.players || []).map((pl) => `
            <div class="glass-card">
              <div class="glass-card-title">${esc(pl.name)}</div>
              <div class="glass-card-sub">${pl.available ? (pl.title ? `${esc(pl.title)} — ${esc(pl.artist)}` : `Prêt (${esc(pl.state)})`) : 'Actuellement hors ligne'}</div>
              ${pl.available ? `
                <div class="toolbar" style="margin-top:14px;">
                  <button class="glass-btn sm" data-focus data-ma-cmd="previous" data-ma-id="${esc(pl.player_id)}">${ico('skip-back', 'ico-sm')}</button>
                  <button class="glass-btn sm primary" data-focus data-ma-cmd="play_pause" data-ma-id="${esc(pl.player_id)}">${ico('play-pause', 'ico-sm')}</button>
                  <button class="glass-btn sm" data-focus data-ma-cmd="next" data-ma-id="${esc(pl.player_id)}">${ico('skip-forward', 'ico-sm')}</button>
                </div>
              ` : ''}
            </div>
          `).join('') || '<div class="glass-card"><div class="glass-card-sub">Aucun lecteur réseau détecté pour le moment.</div></div>'}
        </div>
      </div>
    `;

    if (active) {
      $('music-toggle-btn').onclick = () => { togglePlayPause(); drawMusicView(); };
      $('music-stop-btn').onclick = () => { stopAudioStream(); drawMusicView(); };
      $('music-photos-btn').onclick = () => startPhotoSlideshow();
    }
    $('view-music').querySelectorAll('[data-radio]').forEach((b) => {
      b.onclick = () => playRadioStream(ov.radios[Number(b.dataset.radio)]);
    });
    $('view-music').querySelectorAll('[data-ma-cmd]').forEach((b) => {
      b.onclick = () => apiPost('/api/music/command', { player_id: b.dataset.maId, action: b.dataset.maCmd }).then(renderMusic);
    });
  }

  // ---------------------------------------------------------------------------
  // View 4: Photos (Immich + Ken Burns Slideshow)
  // ---------------------------------------------------------------------------
  async function renderPhotos() {
    try {
      const [al, mem] = await Promise.all([apiGet('/api/immich/albums'), apiGet('/api/immich/memories?size=24')]);
      state.photos.albums = al.albums || [];
      state.photos.memories = mem.assets || [];
    } catch (_) {}

    $('view-photos').innerHTML = `
      <div class="glass-card" style="display:flex; justify-content:space-between; align-items:center;">
        <div>
          <div class="glass-card-title" style="font-size:26px;">Souvenirs Immich</div>
          <div class="glass-card-sub">${state.photos.albums.length} albums · Diaporama plein écran Ken Burns &amp; Immich Kiosk</div>
        </div>
        <div class="toolbar">
          <button class="glass-btn primary" data-focus id="photos-start-memories">${ico('sparkles', 'ico-sm')} Diaporama Souvenirs</button>
          <button class="glass-btn teal" data-focus id="photos-open-kiosk">${ico('image', 'ico-sm')} Immich Kiosk</button>
        </div>
      </div>

      <div class="section-block">
        <div class="section-header"><h2 class="section-title">Vos Albums</h2></div>
        <div class="grid-3">
          ${state.photos.albums.map((a) => `
            <button class="glass-card" data-focus data-album-id="${esc(a.id)}" style="display:flex; gap:18px; align-items:center;">
              <img src="${esc(a.cover_url)}" style="width:128px; height:90px; border-radius:14px; object-fit:cover; background:#141c2b;" alt="" />
              <div>
                <div class="glass-card-title">${esc(a.name)}</div>
                <div class="glass-card-sub">${esc(a.asset_count)} photos</div>
              </div>
            </button>
          `).join('')}
        </div>
      </div>

      <div class="section-block">
        <div class="section-header"><h2 class="section-title">Aperçu aléatoire</h2></div>
        <div class="grid-4">
          ${state.photos.memories.slice(0, 12).map((m, idx) => `
            <button class="landscape-card" data-focus data-mem-idx="${idx}" style="width:100%;">
              <div class="landscape-thumb"><img src="${esc(m.thumb_url)}" loading="lazy" alt="" /></div>
              <div class="poster-meta">${esc(m.date)} ${m.location ? `· ${esc(m.location)}` : ''}</div>
            </button>
          `).join('')}
        </div>
      </div>
    `;

    $('photos-start-memories').onclick = () => startPhotoSlideshow(state.photos.memories, 0);
    $('photos-open-kiosk').onclick = () => apiPost('/api/tv/command', { command: 'immich_kiosk_open' });
    $('view-photos').querySelectorAll('[data-mem-idx]').forEach((b) => {
      b.onclick = () => startPhotoSlideshow(state.photos.memories, Number(b.dataset.memIdx));
    });
    $('view-photos').querySelectorAll('[data-album-id]').forEach((b) => {
      b.onclick = async () => {
        const res = await apiGet(`/api/immich/albums/${b.dataset.albumId}`);
        if (res.assets?.length) startPhotoSlideshow(res.assets, 0);
        else showToast('Album vide', 'Aucune photo compatible trouvée', 'amber', 3);
      };
    });
  }

  async function startPhotoSlideshow(items = null, startIndex = 0) {
    let slides = items;
    if (!slides || !slides.length) {
      const res = await apiGet('/api/immich/memories?size=30');
      slides = res.assets || [];
    }
    if (!slides.length) return;
    state.photos.slideshowItems = slides;
    state.photos.slideshowIdx = startIndex;
    state.photos.slideshowPaused = false;
    $('slideshow-overlay').classList.remove('hidden');
    drawSlideshowFrame();
    if (state.photos.slideshowTimer) clearInterval(state.photos.slideshowTimer);
    state.photos.slideshowTimer = setInterval(() => {
      if (!state.photos.slideshowPaused) {
        state.photos.slideshowIdx = (state.photos.slideshowIdx + 1) % state.photos.slideshowItems.length;
        drawSlideshowFrame();
      }
    }, 8500);
    $('slideshow-prev').onclick = () => {
      state.photos.slideshowIdx = (state.photos.slideshowIdx - 1 + state.photos.slideshowItems.length) % state.photos.slideshowItems.length;
      drawSlideshowFrame();
    };
    $('slideshow-next').onclick = () => {
      state.photos.slideshowIdx = (state.photos.slideshowIdx + 1) % state.photos.slideshowItems.length;
      drawSlideshowFrame();
    };
    $('slideshow-pause').onclick = () => {
      state.photos.slideshowPaused = !state.photos.slideshowPaused;
      $('slideshow-pause').textContent = state.photos.slideshowPaused ? 'Reprendre' : 'Pause';
    };
    $('slideshow-close').onclick = closeSlideshow;
    ensureFocus();
  }

  function drawSlideshowFrame() {
    const item = state.photos.slideshowItems[state.photos.slideshowIdx];
    if (!item) return;
    $('slideshow-stage').style.backgroundImage = cssUrl(item.preview_url);
    $('slideshow-date').textContent = item.date || 'Souvenir Immich';
    $('slideshow-location').textContent = item.location || item.description || `${state.photos.slideshowIdx + 1} / ${state.photos.slideshowItems.length}`;
  }

  function closeSlideshow() {
    if (state.photos.slideshowTimer) clearInterval(state.photos.slideshowTimer);
    $('slideshow-overlay').classList.add('hidden');
    ensureFocus();
  }

  // ---------------------------------------------------------------------------
  // View 4B: Jeux (Kyber Gaming RTX 4060 sur Ryzen)
  // ---------------------------------------------------------------------------
  async function renderGaming() {
    try {
      state.gaming.status = await apiGet('/api/kyber/status');
    } catch (_) {}
    const st = state.gaming.status || { running: false, api_ready: false, stream_url: 'https://192.168.1.14:8080' };

    $('view-gaming').innerHTML = `
      <div class="glass-card" style="padding:40px; display:flex; flex-direction:column; gap:18px; align-items:flex-start;">
        <span class="badge-glass accent">${st.api_ready ? 'RTX 4060 PRÊTE · EN LIGNE' : (st.running ? 'DÉMARRAGE EN COURS…' : 'EN VEILLE · GPU LIBRE')}</span>
        <h1 class="hero-title">Kyber Gaming · Console Salon RTX 4060</h1>
        <p class="hero-overview">Jouez en 1080p60 ultra-faible latence depuis votre PC Ryzen (Steam Big Picture, Heroic, Émulateurs) directement sur la TV Toshiba avec vos manettes Bluetooth ou depuis la télécommande.</p>
        <div class="toolbar" style="margin-top:8px;">
          <button class="glass-btn primary" data-focus id="kyber-launch-btn">${state.gaming.busy ? `${ico('loader', 'ico-sm ico-spin')} Démarrage de Kyber Gaming…` : `${ico('gamepad', 'ico-sm')} Démarrer &amp; Jouer plein écran`}</button>
          ${st.running ? `<button class="glass-btn" data-focus id="kyber-stop-btn">${ico('stop', 'ico-sm')} Éteindre Kyber (libérer GPU)</button>` : ''}
          <button class="glass-btn teal" data-focus id="kyber-refresh-btn">${ico('refresh', 'ico-sm')} Actualiser l’état</button>
        </div>
      </div>

      <div class="grid-3">
        <div class="glass-card">
          <div class="cc-section-title">Flux WebTransport &amp; VA-API</div>
          <div class="glass-card-title" style="margin-top:8px;">Ryzen vers NUC · LAN 1 Gbps</div>
          <div class="glass-card-sub">Latence réseau &lt; 1 ms, décodage matériel Intel JasperLake sur la TV.</div>
        </div>
        <div class="glass-card">
          <div class="cc-section-title">Manettes Bluetooth</div>
          <div class="glass-card-title" style="margin-top:8px;">Xbox · PS5 DualSense · Switch Pro</div>
          <div class="glass-card-sub">Appairées sur le NUC ou via le navigateur Chromium Wayland en plein écran.</div>
        </div>
        <div class="glass-card">
          <div class="cc-section-title">Gestion Énergie &amp; GPU</div>
          <div class="glass-card-title" style="margin-top:8px;">Démarrage à la demande</div>
          <div class="glass-card-sub">Le conteneur <code>kyber-gaming</code> reste éteint quand vous ne jouez pas afin de préserver la RTX 4060 pour Ollama, Immich et Frigate.</div>
        </div>
      </div>
    `;

    $('kyber-launch-btn').onclick = async () => {
      state.gaming.busy = true;
      renderGaming();
      showToast('Kyber Gaming', 'Démarrage sur le Ryzen RTX 4060…', 'teal', 6);
      try {
        await apiPost('/api/kyber/launch', {});
        showToast('Kyber Gaming', 'Ouverture plein écran…', 'green', 4);
      } catch (err) {
        showToast('Kyber Gaming', err.message, 'red', 5);
      } finally {
        state.gaming.busy = false;
        renderGaming();
      }
    };
    if ($('kyber-stop-btn')) {
      $('kyber-stop-btn').onclick = async () => {
        await apiPost('/api/kyber/stop', {});
        showToast('Kyber Gaming', 'Conteneur arrêté · RTX 4060 libérée', 'blue', 4);
        renderGaming();
      };
    }
    $('kyber-refresh-btn').onclick = () => renderGaming();
  }

  // ---------------------------------------------------------------------------
  // View 5: Maison Hub (Full Home Assistant Integration)
  // ---------------------------------------------------------------------------
  function renderMaison() {
    const salonOn = haState('light.lampe', 'off') === 'on';
    const salonBri = Math.round(((haAttr('light.lampe', 'brightness', 0) || 0) / 255) * 100);
    const chambreOn = haState('light.plafond', 'off') === 'on';
    const chambreBri = Math.round(((haAttr('light.plafond', 'brightness', 0) || 0) / 255) * 100);
    const mode = haState('input_select.mode_maison', 'Maison');
    const privacyOn = haState('input_boolean.mode_vie_privee_salon', 'off') === 'on';
    const survOn = haState('input_boolean.mode_surveillance', 'off') === 'on';

    const tSalon = haState('sensor.thermometre_living_room_temperature', '—');
    const hSalon = haState('sensor.thermometre_living_room_humidite', '—');
    const confort = haState('sensor.salon_confort_thermique', 'Optimal');
    const advice = haAttr('sensor.salon_confort_thermique', 'conseil', '') || '';

    const briefing = haState('sensor.ia_briefing_quotidien', 'En attente');
    const briefingRes = haAttr('sensor.ia_briefing_quotidien', 'resume', 'Appuyez pour générer le briefing IA du jour.');
    const nextEvent = haState('sensor.maison_prochain_evenement', 'Aucun événement à venir');
    const nextAlarm = haState('sensor.maison_prochain_reveil_lisible', 'Aucun réveil');

    const scoreForme = haState('sensor.dimitri_score_forme', '—');
    const bodyBat = haState('sensor.dimitri_garmin_connect_body_battery', '—');
    const homelabHealth = haState('sensor.homelab_sante_globale', '—');
    const homelabOnline = haState('sensor.homelab_services_en_ligne', '—');
    const powerW = haState('sensor.energie_puissance_totale', '—');

    const scenes = [
      { id: 'scene.cinema', label: `${ico('film', 'ico-sm')} Cinéma` },
      { id: 'scene.detente_du_soir', label: `${ico('sofa', 'ico-sm')} Détente` },
      { id: 'scene.apero_chaleureux', label: `${ico('wine', 'ico-sm')} Apéro` },
      { id: 'scene.aurore_boreale', label: `${ico('sparkles', 'ico-sm')} Aurore` },
      { id: 'scene.neon', label: `${ico('zap', 'ico-sm')} Néon` },
      { id: 'scene.lagon', label: `${ico('waves', 'ico-sm')} Lagon` },
      { id: 'scene.bougie', label: `${ico('flame', 'ico-sm')} Bougie` },
      { id: 'scene.lecture', label: `${ico('book', 'ico-sm')} Lecture` },
    ];

    $('view-maison').innerHTML = `
      <div class="grid-3">
        <div class="glass-card">
          <div class="cc-section-title">Lumières · Salon &amp; Chambre</div>
          <div class="glass-card-title" style="margin-top:8px;">Salon : ${salonOn ? `${salonBri}%` : 'Éteint'} · Chambre : ${chambreOn ? `${chambreBri}%` : 'Éteinte'}</div>
          <div class="toolbar" style="margin-top:14px;">
            <button class="glass-btn sm ${salonOn ? 'primary' : ''}" data-focus id="ha-toggle-salon">${ico('lightbulb', 'ico-sm')} Salon</button>
            <button class="glass-btn sm" data-focus id="ha-salon-25">25%</button>
            <button class="glass-btn sm" data-focus id="ha-salon-65">65%</button>
            <button class="glass-btn sm ${chambreOn ? 'primary' : ''}" data-focus id="ha-toggle-chambre">${ico('bed', 'ico-sm')} Chambre</button>
          </div>
        </div>

        <div class="glass-card">
          <div class="cc-section-title">Climat &amp; Confort</div>
          <div class="glass-card-title" style="margin-top:8px;">${esc(tSalon)} °C · ${esc(hSalon)} % (${esc(confort)})</div>
          <div class="glass-card-sub" style="margin-top:6px;">${esc(advice || 'Qualité thermique intérieure surveillée en temps réel.')}</div>
          <div class="toolbar" style="margin-top:12px;">
            <span class="badge-glass accent">Mode : ${esc(mode)}</span>
            <button class="glass-btn sm" data-focus id="ha-mode-detente">Mode Détente</button>
            <button class="glass-btn sm" data-focus id="ha-mode-nuit">Bonne Nuit</button>
          </div>
        </div>

        <div class="glass-card">
          <div class="cc-section-title">Santé, Énergie &amp; Homelab</div>
          <div class="glass-card-title" style="margin-top:8px;">Forme ${esc(scoreForme)}/100 · Battery ${esc(bodyBat)}%</div>
          <div class="glass-card-sub" style="margin-top:6px;">Homelab : ${esc(homelabHealth)} (${esc(homelabOnline)}/10) · Puissance : ${esc(powerW)} W</div>
          <div class="toolbar" style="margin-top:12px;">
            <button class="glass-btn sm ${privacyOn ? 'active' : ''}" data-focus id="ha-privacy-btn">${privacyOn ? `${ico('eye-off', 'ico-sm')} Vie Privée ON` : `${ico('eye', 'ico-sm')} Vie Privée OFF`}</button>
            <button class="glass-btn sm ${survOn ? 'teal' : ''}" data-focus id="ha-surv-btn">${ico('shield', 'ico-sm')} ${survOn ? 'Surveillance ON' : 'Surveillance OFF'}</button>
          </div>
        </div>
      </div>

      <div class="glass-card">
        <div class="cc-section-title">Ambiances &amp; Animations Hue</div>
        <div class="toolbar" style="margin-top:12px;">
          ${scenes.map((s) => `<button class="glass-btn sm" data-focus data-scene="${esc(s.id)}">${s.label}</button>`).join('')}
          <button class="glass-btn sm purple" data-focus id="ha-anim-aurora">${ico('sparkles', 'ico-sm')} Animation Aurore</button>
          <button class="glass-btn sm" data-focus id="ha-lights-off">${ico('moon', 'ico-sm')} Tout éteindre</button>
        </div>
      </div>

      <div class="grid-2">
        <div class="glass-card">
          <div class="cc-section-title">Briefing IA Quotidien &amp; Agenda</div>
          <div class="glass-card-title" style="margin-top:8px;">${esc(briefing)}</div>
          <div class="glass-card-sub" style="margin-top:8px; line-height:1.5;">${esc(briefingRes)}</div>
          <div class="glass-card-sub inline-meta" style="margin-top:12px; color:#99f6e4;">${ico('calendar', 'ico-sm')} <span>${esc(nextEvent)}</span> <span>·</span> ${ico('alarm', 'ico-sm')} <span>${esc(nextAlarm)}</span></div>
          <div class="toolbar" style="margin-top:14px;">
            <button class="glass-btn sm teal" data-focus id="ha-gen-briefing">${ico('bot', 'ico-sm')} Régénérer le briefing</button>
          </div>
        </div>

        <div class="glass-card">
          <div class="cc-section-title">Assistant IA Maison (Ollama Qwen3.5)</div>
          <div class="glass-card-title" style="margin-top:8px;">Demander à la maison</div>
          <div class="glass-card-sub">Exécute vos demandes en langage naturel ou dictez depuis la télécommande mobile.</div>
          <div class="toolbar" style="margin-top:14px;">
            <button class="glass-btn sm" data-focus data-ask="Fais-moi un résumé rapide de la maison, météo et énergie.">${ico('bar-chart', 'ico-sm')} État maison</button>
            <button class="glass-btn sm" data-focus data-ask="Quel est l'état du homelab et des services ?">${ico('server', 'ico-sm')} État Homelab</button>
            <button class="glass-btn sm" data-focus data-ask="Mets une ambiance lumineuse chaleureuse pour la soirée.">${ico('lightbulb', 'ico-sm')} Ambiance soirée</button>
          </div>
        </div>
      </div>
    `;

    $('ha-toggle-salon').onclick = () => callHA('light', 'toggle', { entity_id: 'light.lampe' });
    $('ha-salon-25').onclick = () => callHA('light', 'turn_on', { entity_id: 'light.lampe', brightness_pct: 25, transition: 1 });
    $('ha-salon-65').onclick = () => callHA('light', 'turn_on', { entity_id: 'light.lampe', brightness_pct: 65, transition: 1 });
    $('ha-toggle-chambre').onclick = () => callHA('light', 'toggle', { entity_id: 'light.plafond' });
    $('ha-mode-detente').onclick = () => callHA('script', 'routine_detente', {});
    $('ha-mode-nuit').onclick = () => callHA('script', 'routine_bonne_nuit', {});
    $('ha-privacy-btn').onclick = () => callHA('input_boolean', 'toggle', { entity_id: 'input_boolean.mode_vie_privee_salon' });
    $('ha-surv-btn').onclick = () => callHA('input_boolean', 'toggle', { entity_id: 'input_boolean.mode_surveillance' });
    $('ha-anim-aurora').onclick = () => callHA('script', 'lumieres_animation', { palette: 'Aurore boréale' });
    $('ha-lights-off').onclick = () => callHA('script', 'lumieres_tout_eteindre', {});
    $('ha-gen-briefing').onclick = () => callHA('script', 'ia_generer_briefing_matin', {});

    $('view-maison').querySelectorAll('[data-scene]').forEach((b) => {
      b.onclick = () => callHA('scene', 'turn_on', { entity_id: b.dataset.scene });
    });
    $('view-maison').querySelectorAll('[data-ask]').forEach((b) => {
      b.onclick = () => apiPost('/api/ha/ask', { text: b.dataset.ask });
    });
  }

  // ---------------------------------------------------------------------------
  // View 6: Caméra Salon (Frigate Live)
  // ---------------------------------------------------------------------------
  function renderCamera() {
    const privacyOn = haState('input_boolean.mode_vie_privee_salon', 'off') === 'on';
    const persons = haState('sensor.salon_person_count', '0');
    const face = haState('sensor.salon_last_recognized_face', 'Aucun');
    const desc = haAttr('sensor.ia_camera_derniere_description', 'description_complete', haState('sensor.ia_camera_derniere_description', 'En attente'));
    const acoustic = haState('sensor.ia_securite_acoustique', 'Calme');

    $('view-camera').innerHTML = `
      <div class="camera-view-grid">
        <div class="camera-feed-box">
          ${privacyOn ? `
            <div style="text-align:center; padding:40px;">
              <div>${ico('eye-off', 'ico-xl')}</div>
              <div class="glass-card-title" style="margin-top:12px;">Mode Vie Privée actif</div>
              <div class="glass-card-sub">La caméra Frigate du salon est volontairement masquée.</div>
              <button class="glass-btn primary" data-focus id="cam-disable-priv" style="margin-top:18px;">Désactiver le mode vie privée</button>
            </div>
          ` : `<img src="/api/frigate/stream?t=${Date.now()}" alt="Flux Caméra Salon" />`}
        </div>

        <div class="glass-card" style="display:flex; flex-direction:column; gap:16px;">
          <div class="cc-section-title">Intelligence Frigate &amp; Qwen3.5</div>
          <div class="glass-card-title">Personnes détectées : ${esc(persons)}</div>
          <div class="glass-card-sub">Dernier visage reconnu : <strong>${esc(face)}</strong></div>
          <div class="glass-card-sub">Veille acoustique : <strong>${esc(acoustic)}</strong></div>
          <div style="padding:14px; border-radius:16px; background:rgba(255,255,255,0.06); font-size:14px; line-height:1.5;">
            ${esc(desc)}
          </div>
          <div class="toolbar">
            <button class="glass-btn primary" data-focus id="cam-open-pip">${ico('pip', 'ico-sm')} Ouvrir en PiP flottant</button>
            <button class="glass-btn" data-focus id="cam-toggle-priv">${privacyOn ? `${ico('eye', 'ico-sm')} Réactiver` : `${ico('eye-off', 'ico-sm')} Vie Privée`}</button>
          </div>
        </div>
      </div>
    `;

    if (privacyOn && $('cam-disable-priv')) {
      $('cam-disable-priv').onclick = () => callHA('input_boolean', 'turn_off', { entity_id: 'input_boolean.mode_vie_privee_salon' });
    }
    $('cam-open-pip').onclick = () => togglePip(true, 25, 'Caméra Salon');
    $('cam-toggle-priv').onclick = () => callHA('input_boolean', 'toggle', { entity_id: 'input_boolean.mode_vie_privee_salon' });
  }

  // ---------------------------------------------------------------------------
  // View 7: YouTube / Vidéo Web
  // ---------------------------------------------------------------------------
  const YOUTUBE_CATEGORIES = [
    ['tendances', 'Tendances'], ['documentaires', 'Documentaires'], ['tech', 'Tech'],
    ['musique', 'Musique'], ['cinema', 'Cinéma'], ['gaming', 'Gaming'], ['chill', 'Chill'],
    ['history', 'Historique'],
  ];

  async function loadYoutubeItems() {
    const yt = state.youtube;
    const request = ++yt.request;
    const { category, searchTerm } = yt;
    const endpoint = searchTerm ? `/api/youtube/search?q=${encodeURIComponent(searchTerm)}&limit=16`
      : category === 'history' ? '/api/youtube/history'
        : `/api/youtube/feed?category=${encodeURIComponent(category)}&limit=16`;

    yt.loading = true;
    yt.error = '';
    yt.items = [];
    renderYoutube();
    try {
      const res = await apiGet(endpoint);
      if (request === yt.request) yt.items = res.items || [];
    } catch (err) {
      if (request === yt.request) yt.error = err.message;
    } finally {
      if (request === yt.request) {
        yt.loading = false;
        if (state.tab === 'youtube') renderYoutube();
      }
    }
  }

  function submitYoutube(query) {
    const text = query.trim();
    if (/^https?:\/\//i.test(text)) {
      state.youtube.query = text;
      if ($('yt-search-input')) $('yt-search-input').value = text;
      resolveYoutubeVideo(text);
      return;
    }

    state.youtube.query = text;
    state.youtube.searchTerm = text;
    loadYoutubeItems();
  }

  async function resolveYoutubeVideo(url) {
    const request = ++state.player.request;
    showToast('Chargement vidéo', 'Préparation du flux YouTube…', 'blue', 3);
    try {
      const video = await apiPost('/api/youtube/resolve', { url });
      if (request !== state.player.request) return;
      playWebVideo(video);
      if (state.tab === 'youtube' && state.youtube.category === 'history' && !state.youtube.searchTerm) {
        loadYoutubeItems();
      }
    } catch (err) {
      if (request === state.player.request) showToast('Erreur lecture', err.message, 'red', 5);
    }
  }

  function renderYoutube() {
    const yt = state.youtube;
    const view = $('view-youtube');
    const focus = view.contains(state.focusedEl) ? state.focusedEl : null;
    const focusedInput = document.activeElement?.id === 'yt-search-input' && state.tab === 'youtube';
    const caret = focusedInput ? [document.activeElement.selectionStart, document.activeElement.selectionEnd] : null;
    view.innerHTML = `
      <div class="toolbar">
        <input id="yt-search-input" class="search-input" data-focus type="text" placeholder="Rechercher sur YouTube ou coller une URL…" value="${esc(yt.query)}" />
        <button id="yt-go-btn" class="glass-btn primary" data-focus>${ico('search', 'ico-sm')} Rechercher / Lire</button>
        <button id="yt-kbd-btn" class="glass-btn" data-focus>${ico('keyboard', 'ico-sm')} Clavier TV</button>
      </div>
      <div class="yt-cat-bar" aria-label="Catégories YouTube">
        ${YOUTUBE_CATEGORIES.map(([id, label]) => {
          const active = yt.category === id && !yt.searchTerm;
          return `<button class="glass-btn sm ${active ? 'active' : ''}" data-focus data-yt-category="${esc(id)}" aria-pressed="${active}">
            ${id === 'history' ? ico('history', 'ico-sm') : ''} ${esc(label)}
          </button>`;
        }).join('')}
      </div>
      <div class="yt-grid" aria-busy="${yt.loading}">
        ${yt.items.map((it) => {
          const url = it.webpage_url || it.url || (/^[\w-]{11}$/.test(it.id || '') ? `https://www.youtube.com/watch?v=${it.id}` : '');
          if (!url) return '';
          return `
          <button class="landscape-card" data-focus data-yt-play="${esc(url)}">
            <div class="landscape-thumb">
              ${it.thumbnail ? `<img src="${esc(it.thumbnail)}" loading="lazy" alt="" />` : ico('youtube', 'ico-xl')}
              ${it.duration ? `<span class="poster-badge">${esc(fmtDur(it.duration))}</span>` : ''}
            </div>
            <div class="poster-title">${esc(it.title || 'Vidéo YouTube')}</div>
            <div class="poster-meta">${esc(it.channel)}</div>
          </button>`;
        }).join('') || `<div class="glass-card" style="grid-column:1/-1;" role="status">${yt.loading
          ? `${ico('loader', 'ico-sm ico-spin')} Chargement des vidéos…`
          : yt.error ? `Vidéos indisponibles · ${esc(yt.error)} <button id="yt-reload" class="glass-btn sm" data-focus>Réessayer</button>`
            : yt.category === 'history' && !yt.searchTerm ? 'Aucune vidéo dans l’historique.' : 'Aucune vidéo disponible.'}</div>`}
      </div>
    `;

    const inp = $('yt-search-input');
    const go = () => submitYoutube(inp.value);
    $('yt-go-btn').onclick = go;
    $('yt-kbd-btn').onclick = () => openTvKeyboard('youtube');
    if ($('yt-reload')) $('yt-reload').onclick = loadYoutubeItems;
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    inp.addEventListener('input', () => { yt.query = inp.value; });
    view.querySelectorAll('[data-yt-category]').forEach((b) => {
      b.onclick = () => {
        setFocus(b);
        yt.category = b.dataset.ytCategory;
        yt.searchTerm = '';
        yt.query = '';
        loadYoutubeItems();
      };
    });
    view.querySelectorAll('[data-yt-play]').forEach((b) => {
      b.onclick = () => {
        setFocus(b);
        resolveYoutubeVideo(b.dataset.ytPlay);
      };
    });

    if (getFocusScope() === document && state.tab === 'youtube') {
      if (focus?.id && $(focus.id)) setFocus($(focus.id));
      else if (focus?.dataset.ytCategory) setFocus(view.querySelector('[aria-pressed="true"]'));
      else ensureFocus();
      if (caret) {
        inp.focus({ preventScroll: true });
        inp.setSelectionRange(...caret);
      }
    }
  }

  function openTvKeyboard(target) {
    const overlay = $('tv-keyboard-overlay');
    if (!overlay) return;
    if (!['cinema', 'youtube'].includes(target)) target = state.tab === 'youtube' ? 'youtube' : 'cinema';
    if (state.keyboard?.target === target) return;
    closeAllModals();
    if (state.tab !== target) switchTab(target);

    document.activeElement?.blur();
    state.keyboard = { target, value: state[target].query };
    const title = target === 'youtube' ? 'Rechercher sur YouTube' : 'Rechercher dans Cinéma';
    const keys = '1234567890AZERTYUIOPQSDFGHJKLMWXCVBNÉÈÀÇ';
    overlay.innerHTML = `
      <div class="kbd-panel" role="dialog" aria-modal="true" aria-labelledby="kbd-title">
        <div class="kbd-header"><h2 id="kbd-title" class="kbd-title">${esc(title)}</h2></div>
        <div id="kbd-preview" class="kbd-display" aria-live="polite" style="white-space:pre;"></div>
        <div class="kbd-grid">
          ${Array.from(keys, (key) => `<button class="kbd-key" data-focus data-kbd-key="${esc(key.toLowerCase())}">${esc(key)}</button>`).join('')}
        </div>
        <div class="kbd-row">
          <button id="kbd-space" class="kbd-key action" data-focus>Espace</button>
          <button id="kbd-delete" class="kbd-key action" data-focus>Effacer</button>
          <button id="kbd-clear" class="kbd-key action" data-focus>${ico('trash', 'ico-sm')} Vider</button>
          <button id="kbd-submit" class="kbd-key primary" data-focus>${ico('search', 'ico-sm')} Rechercher</button>
          <button id="kbd-close" class="kbd-key action" data-focus>${ico('x', 'ico-sm')} Fermer</button>
        </div>
      </div>
    `;
    overlay.querySelectorAll('[data-kbd-key]').forEach((b) => {
      b.onclick = () => updateKeyboardValue(state.keyboard.value + b.dataset.kbdKey);
    });
    $('kbd-space').onclick = () => updateKeyboardValue(state.keyboard.value + ' ');
    $('kbd-delete').onclick = () => updateKeyboardValue(Array.from(state.keyboard.value).slice(0, -1).join(''));
    $('kbd-clear').onclick = () => updateKeyboardValue('');
    $('kbd-submit').onclick = () => {
      const query = state.keyboard.value;
      closeTvKeyboard();
      if (target === 'youtube') submitYoutube(query);
      else submitCinemaSearch(query);
    };
    $('kbd-close').onclick = closeTvKeyboard;
    overlay.addEventListener('click', onKeyboardClick);
    overlay.classList.remove('hidden');
    updateKeyboardValue(state.keyboard.value);
    setFocus(overlay.querySelector('[data-kbd-key="a"]'));
  }

  function onKeyboardClick(event) {
    if (event.target === event.currentTarget) closeTvKeyboard();
    else {
      const key = event.target.closest('[data-focus]');
      if (state.keyboard && key) setFocus(key);
    }
  }

  function updateKeyboardValue(value) {
    state.keyboard.value = value;
    const preview = $('kbd-preview');
    preview.textContent = value || 'Saisir une recherche';
    preview.scrollLeft = preview.scrollWidth;
  }

  function closeTvKeyboard() {
    const { target } = state.keyboard;
    state.keyboard = null;
    $('tv-keyboard-overlay').classList.add('hidden');
    $('tv-keyboard-overlay').removeEventListener('click', onKeyboardClick);
    const trigger = $(target === 'youtube' ? 'yt-kbd-btn' : 'cinema-kbd-btn');
    if (trigger && getFocusScope() === document && state.tab === target) setFocus(trigger);
    else ensureFocus();
  }

  // ---------------------------------------------------------------------------
  // View 8: AirPlay
  // ---------------------------------------------------------------------------
  function renderAirPlay() {
    const ap = state.tv.airplay || {};
    $('view-airplay').innerHTML = `
      <div class="glass-card" style="padding:44px; display:flex; flex-direction:column; gap:20px; align-items:flex-start;">
        <span class="badge-glass accent">${ap.connected ? `CONNECTÉ · ${esc(ap.client_name)}` : 'PRÊT SUR LE RÉSEAU LOCAL'}</span>
        <h1 class="hero-title">AirPlay &amp; Recopie d'écran</h1>
        <p class="hero-overview">Diffusez l'écran ou l'audio de votre MacBook Pro, iPhone ou iPad directement sur le téléviseur du salon.</p>
        <div class="grid-3" style="width:100%; margin-top:12px;">
          <div class="cc-section">
            <div class="cc-section-title">1. Wi-Fi / LAN</div>
            <div class="glass-card-sub" style="font-size:16px; color:#fff;">Assurez-vous d'être sur le même réseau local que le NUC.</div>
          </div>
          <div class="cc-section">
            <div class="cc-section-title">2. Centre de contrôle Apple</div>
            <div class="glass-card-sub" style="font-size:16px; color:#fff;">Ouvrez <strong>Recopie de l'écran</strong> ou cliquez sur l'icône AirPlay.</div>
          </div>
          <div class="cc-section">
            <div class="cc-section-title">3. Choisir « Timoz TV »</div>
            <div class="glass-card-sub" style="font-size:16px; color:#fff;">La fenêtre AirPlay s'affiche instantanément en plein écran avec le son HDMI.</div>
          </div>
        </div>
      </div>
    `;
  }

  // ---------------------------------------------------------------------------
  // Control Center Right Drawer
  // ---------------------------------------------------------------------------
  function toggleControlCenter(force = null) {
    state.ccOpen = force !== null ? force : !state.ccOpen;
    const cc = $('control-center');
    cc.classList.toggle('hidden', !state.ccOpen);
    if (state.ccOpen) {
      renderControlCenter();
      ensureFocus();
    } else {
      ensureFocus();
    }
  }

  function renderControlCenter() {
    const cc = $('control-center');
    const sinks = state.tv.audio_sinks || [];
    const modes = ['Soirée', 'Cinéma', 'Détente', 'Travail', 'Nuit'];
    const curMode = haState('input_select.mode_maison', 'Maison');
    const salonOn = haState('light.lampe', 'off') === 'on';
    const chambreOn = haState('light.plafond', 'off') === 'on';
    const privacyOn = haState('input_boolean.mode_vie_privee_salon', 'off') === 'on';

    cc.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center;">
        <div style="font-size:22px; font-weight:800;">Centre de contrôle</div>
        <div style="display:flex; gap:8px;">
          <button class="glass-btn sm" data-focus id="cc-sleep-tv">${ico('power', 'ico-sm')} Veille</button>
          <button class="glass-btn sm" data-focus id="cc-close">${ico('x', 'ico-sm')}</button>
        </div>
      </div>

      <div class="cc-section">
        <div class="cc-section-title">Audio · ${esc(state.tv.active_audio_label || 'HDMI')} (${state.tv.muted ? 'Muet' : `${esc(state.tv.volume ?? 60)}%`})</div>
        <div class="cc-chip-grid">
          <button class="glass-btn sm" data-focus id="cc-vol-down">${ico('volume-1', 'ico-sm')} -5%</button>
          <button class="glass-btn sm" data-focus id="cc-mute">${state.tv.muted ? `${ico('volume-2', 'ico-sm')} Rétablir` : `${ico('volume-x', 'ico-sm')} Muet`}</button>
          <button class="glass-btn sm" data-focus id="cc-vol-up">${ico('volume-2', 'ico-sm')} +5%</button>
        </div>
        ${sinks.length ? `
          <div class="cc-chip-grid">
            ${sinks.map((s) => `
              <button class="glass-btn sm ${s.is_default ? 'primary' : ''}" data-focus data-sink="${esc(s.name)}">${esc(s.label)}</button>
            `).join('')}
          </div>
        ` : ''}
      </div>

      <div class="cc-section">
        <div class="cc-section-title">Mode Maison &amp; Lumières</div>
        <div class="cc-chip-grid">
          ${modes.map((m) => `<button class="glass-btn sm ${curMode === m ? 'primary' : ''}" data-focus data-cc-mode="${esc(m)}">${esc(m)}</button>`).join('')}
        </div>
        <div class="cc-chip-grid">
          <button class="glass-btn sm ${salonOn ? 'teal' : ''}" data-focus id="cc-salon-toggle">${ico('lightbulb', 'ico-sm')} Salon</button>
          <button class="glass-btn sm ${chambreOn ? 'teal' : ''}" data-focus id="cc-chambre-toggle">${ico('bed', 'ico-sm')} Chambre</button>
          <button class="glass-btn sm ${state.tv.ambilight_hue ? 'purple' : ''}" data-focus id="cc-ambilight">${ico('palette', 'ico-sm')} Ambilight ${state.tv.ambilight_hue ? 'ON' : 'OFF'}</button>
        </div>
      </div>

      <div class="cc-section">
        <div class="cc-section-title">Caméra &amp; Sécurité</div>
        <div class="cc-chip-grid">
          <button class="glass-btn sm ${state.tv.pip_active ? 'primary' : ''}" data-focus id="cc-pip">${ico('pip', 'ico-sm')} Caméra PiP</button>
          <button class="glass-btn sm ${privacyOn ? 'active' : ''}" data-focus id="cc-privacy">${privacyOn ? `${ico('eye-off', 'ico-sm')} Vie Privée ON` : `${ico('eye', 'ico-sm')} Vie Privée OFF`}</button>
          <button class="glass-btn sm" data-focus id="cc-airplay">${ico('airplay', 'ico-sm')} AirPlay</button>
          <button class="glass-btn sm" data-focus id="cc-close-extra">${ico('layout', 'ico-sm')} Retour Timoz TV</button>
        </div>
      </div>

      <div class="cc-section">
        <div class="cc-section-title">Minuterie de veille ${state.tv.sleep_timer_minutes ? `(${esc(state.tv.sleep_timer_minutes)}m)` : ''}</div>
        <div class="cc-chip-grid">
          ${[0, 15, 30, 45, 60].map((m) => `
            <button class="glass-btn sm ${state.tv.sleep_timer_minutes === m && !state.tv.sleep_at_end_of_episode ? 'primary' : ''}" data-focus data-sleep="${m}">${m === 0 ? 'Off' : `${m} min`}</button>
          `).join('')}
          <button class="glass-btn sm ${state.tv.sleep_at_end_of_episode ? 'primary' : ''}" data-focus id="cc-sleep-ep">Fin épisode</button>
        </div>
      </div>

      <div class="cc-section">
        <div class="cc-section-title">Économiseur d'écran · ${esc(state.tv.screensaver_mode || 'Souvenirs Immich')}</div>
        <div class="cc-chip-grid">
          ${state.screensaver.modes.map((m) => `
            <button class="glass-btn sm ${state.tv.screensaver_mode === m ? 'teal' : ''}" data-focus data-ss-mode="${esc(m)}">${esc(m)}</button>
          `).join('')}
          <button class="glass-btn sm primary" data-focus id="cc-launch-ss">${ico('sparkles', 'ico-sm')} Lancer maintenant</button>
        </div>
      </div>
    `;

    $('cc-close').onclick = () => toggleControlCenter(false);
    $('cc-sleep-tv').onclick = () => { toggleControlCenter(false); apiPost('/api/tv/power', { on: false }); };
    $('cc-vol-down').onclick = () => apiPost('/api/audio/volume', { delta: -5 });
    $('cc-vol-up').onclick = () => apiPost('/api/audio/volume', { delta: 5 });
    $('cc-mute').onclick = () => apiPost('/api/audio/mute', {});
    cc.querySelectorAll('[data-sink]').forEach((b) => {
      b.onclick = () => apiPost('/api/audio/sink', { sink: b.dataset.sink });
    });
    cc.querySelectorAll('[data-cc-mode]').forEach((b) => {
      b.onclick = () => callHA('input_select', 'select_option', { entity_id: 'input_select.mode_maison', option: b.dataset.ccMode });
    });
    $('cc-salon-toggle').onclick = () => callHA('light', 'toggle', { entity_id: 'light.lampe' });
    $('cc-chambre-toggle').onclick = () => callHA('light', 'toggle', { entity_id: 'light.plafond' });
    $('cc-ambilight').onclick = () => apiPost('/api/tv/settings', { ambilight_hue: !state.tv.ambilight_hue });
    $('cc-pip').onclick = () => togglePip(!state.tv.pip_active, 20, 'Caméra Salon');
    $('cc-privacy').onclick = () => callHA('input_boolean', 'toggle', { entity_id: 'input_boolean.mode_vie_privee_salon' });
    $('cc-airplay').onclick = () => { toggleControlCenter(false); switchTab('airplay'); };
    $('cc-close-extra').onclick = () => apiPost('/api/tv/command', { command: 'close_extra_window' });
    cc.querySelectorAll('[data-sleep]').forEach((b) => {
      b.onclick = () => apiPost('/api/tv/sleep_timer', { minutes: Number(b.dataset.sleep), end_of_episode: false });
    });
    $('cc-sleep-ep').onclick = () => apiPost('/api/tv/sleep_timer', { minutes: 0, end_of_episode: true });
    cc.querySelectorAll('[data-ss-mode]').forEach((b) => {
      b.onclick = () => apiPost('/api/tv/settings', { screensaver_mode: b.dataset.ssMode });
    });
    $('cc-launch-ss').onclick = () => { toggleControlCenter(false); startScreensaver(); };
  }

  // ---------------------------------------------------------------------------
  // Global Overlays: Toast, PiP, Volume HUD, AI Assistant, Screensaver
  // ---------------------------------------------------------------------------
  function showToast(title, message = '', color = 'teal', duration = 6) {
    const colorMap = {
      teal: '#2dd4bf',
      blue: '#38bdf8',
      purple: '#a855f7',
      amber: '#f59e0b',
      red: '#ef4444',
      green: '#22c55e',
    };
    const toast = document.createElement('div');
    toast.className = 'tv-toast';
    toast.innerHTML = `
      <span class="tv-toast-badge" style="background:${esc(accentColor(colorMap[color], colorMap.teal))}; box-shadow:0 0 12px ${esc(accentColor(colorMap[color], colorMap.teal))};"></span>
      <div>
        <div style="font-size:15px; font-weight:700;">${esc(title)}</div>
        ${message ? `<div style="font-size:13px; color:var(--text-dim); margin-top:2px;">${esc(message)}</div>` : ''}
      </div>
    `;
    $('toast-container').appendChild(toast);
    setTimeout(() => toast.remove(), Math.max(2, duration) * 1000);
  }

  function togglePip(show, duration = 18, title = 'Caméra Salon') {
    const box = $('pip-overlay');
    if (state.pipTimer) clearTimeout(state.pipTimer);
    if (!show) {
      box.classList.add('hidden');
      $('pip-img').removeAttribute('src');
      pushTvState({ pip_active: false });
      return;
    }
    if (haState('input_boolean.mode_vie_privee_salon', 'off') === 'on') {
      showToast('Mode Vie Privée actif', 'Caméra salon masquée', 'amber', 4);
      return;
    }
    $('pip-title').textContent = title;
    $('pip-img').src = `/api/frigate/stream?t=${Date.now()}`;
    box.classList.remove('hidden');
    pushTvState({ pip_active: true });
    $('pip-close').onclick = () => togglePip(false);
    if (duration > 0) {
      state.pipTimer = setTimeout(() => togglePip(false), duration * 1000);
    }
  }

  function showVolumeHud(vol, muted) {
    const iconName = muted || vol === 0 ? 'volume-x' : (vol < 40 ? 'volume-1' : 'volume-2');
    $('volume-hud-icon').innerHTML = ico(iconName, 'ico-lg');
    $('volume-hud-fill').style.width = `${muted ? 0 : vol}%`;
    $('volume-hud-val').textContent = muted ? 'Muet' : `${vol}%`;
    $('volume-hud').classList.remove('hidden');
    if (state.volTimer) clearTimeout(state.volTimer);
    state.volTimer = setTimeout(() => $('volume-hud').classList.add('hidden'), 2200);
  }

  function showAiOverlay(phase, query, reply) {
    const box = $('ai-overlay');
    $('ai-query').textContent = query ? `« ${query} »` : 'Assistant Maison IA';
    $('ai-reply').textContent = phase === 'thinking' ? 'Réflexion avec Ollama Maison…' : (reply || '');
    box.classList.remove('hidden');
    if (state.aiTimer) clearTimeout(state.aiTimer);
    if (phase !== 'thinking') {
      state.aiTimer = setTimeout(() => box.classList.add('hidden'), 9500);
    }
  }

  async function startScreensaver(modeOverride = null) {
    const mode = modeOverride || state.tv.screensaver_mode || 'Souvenirs Immich';
    const ss = $('screensaver-overlay');
    const bg = $('screensaver-bg');
    bg.classList.remove('screensaver-fireplace');
    bg.style.backgroundImage = '';
    $('ss-caption').textContent = '';
    state.screensaver.active = true;
    ss.classList.remove('hidden');
    pushTvState({ screensaver_active: true });

    if (state.screensaver.timer) clearInterval(state.screensaver.timer);

    if (mode === 'Cheminée') {
      bg.classList.add('screensaver-fireplace');
      $('ss-caption').textContent = 'Ambiance Cheminée';
      return;
    }

    if (mode === 'Horloge Ambiante') {
      bg.style.background = 'radial-gradient(ellipse at 70% 25%, rgba(45, 212, 191, 0.25), transparent 55%), radial-gradient(ellipse at 25% 80%, rgba(56, 189, 248, 0.2), transparent 55%), #060910';
      const evt = haState('sensor.maison_prochain_evenement', '');
      const alm = haState('sensor.maison_prochain_reveil_lisible', '');
      const parts = [];
      if (evt && evt !== 'Aucun événement à venir') parts.push(`<span class="inline-meta">${ico('calendar', 'ico-sm')} ${esc(evt)}</span>`);
      if (alm && alm !== 'Aucun réveil') parts.push(`<span class="inline-meta">${ico('alarm', 'ico-sm')} ${esc(alm)}</span>`);
      $('ss-caption').innerHTML = parts.join('<span>·</span>');
      return;
    }

    let slides = [];
    if (mode === 'Affiches Cinéma' && state.homeData) {
      slides = (state.homeData.hero || []).map((h) => ({
        url: h.backdrop_url,
        caption: `${h.name}${h.year ? ` (${h.year})` : ''}`,
      })).filter((s) => s.url);
    } else {
      try {
        const res = await apiGet('/api/immich/memories?size=24');
        slides = (res.assets || []).map((a) => ({
          url: a.preview_url,
          caption: [a.date, a.location].filter(Boolean).join(' · ') || 'Souvenir Immich',
        }));
      } catch (_) {}
    }
    if (!slides.length && state.homeData?.hero?.length) {
      slides = state.homeData.hero.map((h) => ({ url: h.backdrop_url, caption: h.name })).filter((s) => s.url);
    }

    state.screensaver.slides = slides;
    state.screensaver.slideIdx = 0;
    const drawSlide = () => {
      const s = state.screensaver.slides[state.screensaver.slideIdx];
      if (!s) return;
      bg.style.backgroundImage = cssUrl(s.url);
      $('ss-caption').textContent = s.caption || '';
    };
    drawSlide();
    state.screensaver.timer = setInterval(() => {
      if (state.screensaver.slides.length > 1) {
        state.screensaver.slideIdx = (state.screensaver.slideIdx + 1) % state.screensaver.slides.length;
        drawSlide();
      }
    }, 10000);
  }

  function stopScreensaver() {
    if (!state.screensaver.active) return;
    state.screensaver.active = false;
    if (state.screensaver.timer) clearInterval(state.screensaver.timer);
    $('screensaver-overlay').classList.add('hidden');
    pushTvState({ screensaver_active: false });
  }

  // Idle auto-screensaver watcher (5 minutes)
  setInterval(() => {
    if (
      !state.screensaver.active &&
      !state.player.open &&
      !state.keyboard &&
      $('slideshow-overlay').classList.contains('hidden') &&
      state.tv.power !== 'standby' &&
      Date.now() - state.lastActivityAt > 300000
    ) {
      startScreensaver();
    }
  }, 10000);

  // ---------------------------------------------------------------------------
  // Boot
  // ---------------------------------------------------------------------------
  updateClock();
  setInterval(updateClock, 10000);
  initPlayerEvents();
  connectWS();
  renderHome();
  ensureFocus();
  loadHome();
  loadLiveChannels();
  loadLiveHealth();
})();
