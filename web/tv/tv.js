/* TV Hub — Liquid Glass 10-Foot UI & Spatial Navigation Engine */
(() => {
  'use strict';

  if (/(?:TV-Hub|Timoz-TV)-Kiosk\//.test(window.navigator?.userAgent || '')) {
    document.documentElement.classList.add('tv-kiosk');
  }

  const state = {
    config: null,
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
      seerrRequest: 0,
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
      category: 'all',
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
      category: 'trending',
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
    ccMarkup: null,
    ccReturnFocus: null,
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
      ambilightRaf: 0,
      ambilightSource: null,
      ambilightSmooth: {},
      seekReady: null,
    },
    screensaver: {
      active: false,
      request: 0,
      slides: [],
      slideIdx: 0,
      timer: null,
    },
    lastActivityAt: Date.now(),
    focusedEl: null,
    viewFocus: new Map(),
    ws: null,
  };

  const $ = (id) => document.getElementById(id);
  const { t, getLang } = window.TV_I18N;
  const ico = (name, className) => window.ico(
    name !== 'check' && Object.hasOwn(window.TimozIcons.PATHS, name) ? name : 'tv', className);

  const modules = () => state.config.modules;
  const haConfig = () => modules().home_assistant ? state.config.home_assistant : {};
  const audioLabel = () => state.tv.active_audio_label || state.config.app.audio_hdmi_label || t('hdmi');
  const appModules = {
    livetv: ['iptv'], cinema: ['jellyfin', 'seerr'], music: ['music'], photos: ['photos'],
    gaming: ['gaming'], maison: ['home_assistant'], camera: ['camera'], youtube: ['youtube'], airplay: ['airplay'],
  };
  const enabledTab = (tab) => tab === 'home' || (Object.hasOwn(appModules, tab) && appModules[tab].some((key) => modules()[key]));
  const navButtons = () => [...document.querySelectorAll('.nav-pill [data-tab], #nav-tabs [data-tab]')];

  function applyNavigation() {
    navButtons().forEach((btn) => {
      btn.hidden = !enabledTab(btn.dataset.tab);
      btn.style.display = btn.hidden ? 'none' : '';
    });
    if (!enabledTab(state.tab)) switchTab(navButtons().find((btn) => !btn.hidden)?.dataset.tab || 'home');
  }

  function blocked(value) {
    if (typeof value === 'string') {
      return (state.config.home_assistant.blocked_entities || []).some((id) => id.trim() && value.toLowerCase().includes(id.trim().toLowerCase()));
    }
    return value !== null && typeof value === 'object' && Object.values(value).some(blocked);
  }

  function allowedEntity(id) {
    return typeof id === 'string' && /^[a-z_]+\.[a-z0-9_]+$/.test(id) && !blocked(id);
  }

  function haAction(entityId, service, data = {}) {
    if (allowedEntity(entityId)) return callHA(entityId.split('.')[0], service, { ...data, entity_id: entityId });
  }

  function runScript(entityId, data = {}) {
    if (!entityId) return;
    const id = entityId.includes('.') ? entityId : `script.${entityId}`;
    return haAction(id, 'turn_on', Object.keys(data).length ? { variables: data } : {});
  }

  function setHaEntities(entities) {
    state.ha = Object.fromEntries(Object.entries(entities || {}).filter(([id]) => allowedEntity(id)));
  }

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
    const obj = allowedEntity(entityId) ? state.ha[entityId] : null;
    if (!obj || obj.state === 'unknown' || obj.state === 'unavailable') return fallback;
    return obj.state;
  }

  function haAttr(entityId, attr, fallback = null) {
    const obj = allowedEntity(entityId) ? state.ha[entityId] : null;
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
    if (!modules().home_assistant) return;
    if (blocked([`${domain}.${service}`, service_data])) {
      showToast(t('protectedEntity'), '', 'red', 4);
      return;
    }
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
      state.tv.ha_connected = false;
      setHaEntities({});
      updateTopbarStatus();
      if (state.tab === 'maison') renderMaison();
      if (state.tab === 'home') renderHomeScenesStrip();
      if (state.ccOpen) renderControlCenter();
      setTimeout(connectWS, 2500);
    };
  }

  function applyTvState(snapshot) {
    if (!snapshot || snapshot.updated_at < state.tv.updated_at) return;
    state.tv = snapshot;
    updateTopbarStatus();
    if (state.ccOpen) renderControlCenter();
    if (state.tab === 'airplay') renderAirPlay();
  }

  function handleWsMessage(msg) {
    const type = msg.type;
    if (type === 'init') {
      state.tv = msg.state || {};
      setHaEntities(msg.ha_entities);
      if (!enabledTab(state.tv.active_app)) pushTvState({ active_app: state.tab });
      if (state.tab === 'home') renderHomeScenesStrip();
      updateTopbarStatus();
      if (state.ccOpen) renderControlCenter();
      if (state.tab === 'maison') renderMaison();
      if (state.tab === 'camera') renderCamera();
      if (overlayVisible('pip-overlay') && cameraPrivacyOn()) togglePip(false);
      if (state.tab === 'airplay') renderAirPlay();
      return;
    }
    if (type === 'tv_state') {
      applyTvState(msg.state);
      return;
    }
    if (type === 'ha_entities') {
      setHaEntities(msg.entities);
      updateTopbarStatus();
      if (state.ccOpen) renderControlCenter();
      if (state.tab === 'maison') renderMaison();
      if (state.tab === 'camera') renderCamera();
      if (overlayVisible('pip-overlay') && cameraPrivacyOn()) togglePip(false);
      if (state.tab === 'home') renderHomeScenesStrip();
      return;
    }
    if (type === 'toast') {
      showToast(msg.title, msg.message, msg.color, msg.duration || 6);
      return;
    }
    if (type === 'camera_pip') {
      if (modules().camera) togglePip(msg.show !== false, msg.duration ?? 18);
      return;
    }
    if (type === 'osd_volume') {
      showVolumeHud(msg.volume, msg.muted);
      return;
    }
    if (type === 'ai_overlay') {
      if (modules().ai_assistant) showAiOverlay(msg.state, msg.query, msg.reply);
      return;
    }
    if (type === 'wake') {
      noteActivity();
      return;
    }
    if (type === 'launch_app') {
      noteActivity();
      if (msg.app === 'screensaver') {
        if (!state.player.open) startScreensaver(msg.data?.mode);
      } else if (enabledTab(msg.app || 'home')) {
        switchTab(msg.app || 'home');
      }
      return;
    }
    if (type === 'play_jellyfin' && modules().jellyfin && msg.item_id) {
      noteActivity();
      playJellyfinItem(msg.item_id);
      return;
    }
    if (type === 'syncplay_load' && modules().jellyfin && msg.session) {
      noteActivity();
      startPlayerWithSession(msg.session, Number(msg.position_sec || 0));
      const video = $('tv-video');
      const events = state.player.mediaEvents;
      if (events) {
        video.addEventListener('canplay', () => {
          if (msg.is_playing === false) video.pause();
          reportSyncPlayReady(video);
        }, { once: true, signal: events.signal });
      }
      return;
    }
    if (type === 'syncplay_command' && state.player.open && state.player.mediaEvents) {
      const v = $('tv-video');
      if (v) {
        const cmd = String(msg.command || '').toLowerCase();
        if (cmd === 'stop') {
          closePlayer(false);
          return;
        }
        const playing = cmd === 'play' || cmd === 'unpause';
        if (!playing && cmd !== 'seek' && cmd !== 'pause') return;
        const when = Date.parse(msg.when);
        const elapsed = playing && Number.isFinite(when) ? Math.max(0, (Date.now() - when) / 1000) : 0;
        const target = Number(msg.position_sec) + elapsed;
        if (cmd === 'seek' || cmd === 'pause') v.pause();
        if (Number.isFinite(target) && Math.abs(v.currentTime - target) > (cmd === 'seek' ? 0.05 : 0.8)) {
          v.currentTime = Math.max(0, target);
        }
        if (playing) v.play().catch(() => {});
        // Jellyfin answers Ready with another play/pause. Acknowledge only preparation.
        if (cmd === 'seek') {
          if (state.player.seekReady) v.removeEventListener('seeked', state.player.seekReady);
          state.player.seekReady = () => reportSyncPlayReady(v);
          if (v.seeking) v.addEventListener('seeked', state.player.seekReady, {
            once: true, signal: state.player.mediaEvents.signal,
          });
          else reportSyncPlayReady(v);
        }
        wakePlayerOsd();
      }
      return;
    }
    if (type === 'play_iptv' && modules().iptv && msg.channel_id) {
      noteActivity();
      playChannelById(msg.channel_id);
      return;
    }
    if (type === 'open_detail' && modules().jellyfin && msg.item_id) {
      noteActivity();
      closeAllModals();
      openDetail(msg.item_id);
      return;
    }
    if (type === 'play_web_video' && modules().youtube && msg.video) {
      noteActivity();
      playWebVideo(msg.video);
      return;
    }
    if (type === 'play_audio_stream' && modules().music) {
      noteActivity();
      playRadioStream({
        id: 'ha_stream',
        name: msg.title || t('music.stream'),
        subtitle: msg.subtitle || t('music.stream'),
        stream_url: msg.stream_url,
        accent: '#2dd4bf',
      });
      return;
    }
    if (type === 'text_input') {
      noteActivity();
      handleRemoteTextInput(msg.text || '');
      return;
    }
    if (type === 'command') {
      noteActivity();
      handleRemoteCommand(msg.command, msg.data || {});
    }
  }

  function handleRemoteTextInput(text) {
    if (state.keyboard) {
      updateKeyboardValue(text);
    } else if (state.tab === 'youtube') {
      submitYoutube(text);
    } else if (enabledTab('cinema')) {
      if (state.tab !== 'cinema') switchTab('cinema');
      submitCinemaSearch(text);
    } else if (enabledTab('youtube')) {
      switchTab('youtube');
      submitYoutube(text);
    }
  }

  function handleRemoteCommand(cmd, data) {
    const dirMap = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };
    if (dirMap[cmd]) {
      navigate(dirMap[cmd]);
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
      if (state.player.mediaEvents) {
        const v = $('tv-video');
        v.play().catch(() => {});
        relaySyncPlayAction('play', v.currentTime || 0);
      } else if (!state.player.open && state.music.activeRadio) {
        $('tv-audio').play().catch(() => {});
      }
      return;
    }
    if (cmd === 'pause') {
      if (state.player.mediaEvents) {
        const v = $('tv-video');
        v.pause();
        relaySyncPlayAction('pause', v.currentTime || 0);
      } else if (!state.player.open && state.music.activeRadio) {
        $('tv-audio').pause();
      }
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
        const target = Math.max(0, Math.min(v.duration || 99999, v.currentTime + d));
        v.currentTime = target;
        relaySyncPlayAction('seek', target);
        wakePlayerOsd();
      }
      return;
    }
    if (cmd === 'seek') {
      if (state.player.mediaEvents && !state.player.session.is_live) {
        const v = $('tv-video');
        const target = Math.max(0, Math.min(v.duration || 99999, Number(data.position || 0)));
        v.currentTime = target;
        relaySyncPlayAction('seek', target);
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
      if (el.disabled || el.closest('[hidden]')) return false;
      if (el.offsetParent === null && getComputedStyle(el).position !== 'fixed') return false;
      const r = el.getBoundingClientRect();
      return r.width > 2 && r.height > 2;
    });
  }

  function setFocus(el, scroll = true) {
    if (state.focusedEl && state.focusedEl !== el) {
      state.focusedEl.classList.remove('focused');
    }
    state.focusedEl = el || null;
    if (el) {
      if (document.activeElement?.tagName === 'INPUT' && document.activeElement !== el) document.activeElement.blur();
      el.classList.add('focused');
      if ($(`view-${state.tab}`)?.contains(el)) state.viewFocus.set(state.tab, focusKey(el));
      if (scroll) el.scrollIntoView({ behavior: 'instant', block: 'nearest', inline: 'nearest' });
    }
  }

  function focusKey(el) {
    if (!el) return null;
    if (el.id) return `#${el.id}`;
    const action = Object.entries(el.dataset).find(([key]) => key !== 'focus' && !key.startsWith('i18n'));
    return action ? JSON.stringify(action) : null;
  }

  function activeNav() {
    return navButtons().find((button) => button.dataset.tab === state.tab);
  }

  function ensureFocus() {
    const candidates = getFocusableList();
    if (candidates.includes(state.focusedEl)) return;
    const key = focusKey(state.focusedEl);
    const replacement = key && candidates.find((el) => focusKey(el) === key);
    setFocus(replacement || candidates.find((el) => el.classList.contains('active') || el.classList.contains('primary')) || candidates[0]);
  }

  function focusView(candidates) {
    const view = $(`view-${state.tab}`);
    const content = candidates.filter((el) => view.contains(el));
    const key = state.viewFocus.get(state.tab);
    const previous = key && content.find((el) => focusKey(el) === key);
    const entry = content.find((el) => el.id === 'hero-play-btn' ||
      (state.tab === 'livetv' && el.matches('[data-tvch]')) ||
      el.matches('#cinema-search-input, #yt-search-input'));
    setFocus(previous || entry || content[0] || activeNav());
  }

  function restoreViewFocus() {
    if (getFocusScope() === document) focusView(getFocusableList());
    else ensureFocus();
  }

  function moveFocus(key) {
    ensureFocus();
    const current = state.focusedEl;
    if (!current) return;
    const candidates = getFocusableList();
    const horizontal = key === 'ArrowLeft' || key === 'ArrowRight';
    const reverse = key === 'ArrowLeft' || key === 'ArrowUp';
    const topbar = $('topbar');
    const fromMenu = topbar.contains(current);
    const standardView = getFocusScope() === document;

    if (standardView && fromMenu) {
      if (horizontal) {
        const menu = candidates.filter((el) => topbar.contains(el));
        const next = menu[menu.indexOf(current) + (reverse ? -1 : 1)];
        if (next) setFocus(next);
      } else if (key === 'ArrowDown') {
        const tab = current.dataset.tab;
        if (tab && tab !== state.tab) switchTab(tab);
        focusView(getFocusableList());
      }
      return;
    }

    const cur = current.getBoundingClientRect();
    const origin = horizontal ? cur.left + cur.width / 2 : cur.top + cur.height / 2;
    const [start, end] = horizontal ? ['top', 'bottom'] : ['left', 'right'];
    let best;
    let bestScore = Infinity;
    for (const el of candidates) {
      if (el === current || (standardView && topbar.contains(el))) continue;
      const target = el.getBoundingClientRect();
      const center = horizontal ? target.left + target.width / 2 : target.top + target.height / 2;
      const distance = (center - origin) * (reverse ? -1 : 1);
      if (distance <= 8) continue;
      const overlap = Math.min(cur[end], target[end]) - Math.max(cur[start], target[start]);
      if (horizontal && overlap < Math.min(cur.height, target.height) * 0.4) continue;
      const offset = Math.abs((cur[start] + cur[end] - target[start] - target[end]) / 2);
      const score = distance + offset * (horizontal ? 2 : 0.3) + Math.max(0, -overlap) * 1.8;
      if (score < bestScore) {
        bestScore = score;
        best = el;
      }
    }

    if (best) setFocus(best);
    else if (standardView && key === 'ArrowUp') setFocus(activeNav());
  }

  function navigate(key) {
    if (state.player.open) {
      if (key === 'ArrowUp' && state.player.session?.is_live && getFocusScope() === $('player-osd')) {
        toggleZapDrawer(true);
        return;
      }
      wakePlayerOsd();
    }
    moveFocus(key);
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
    if ($('stage').contains(state.focusedEl)) { setFocus(activeNav()); return; }
    if (state.tab !== 'home') { switchTab('home'); }
  }

  document.addEventListener('keydown', (e) => {
    if (!state.config) return;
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
      navigate(e.key);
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
    $('ss-date').textContent = now.toLocaleDateString(getLang(), { weekday: 'long', month: 'long', day: 'numeric' });
  }

  function updateTopbarStatus() {
    const { modes } = haConfig();
    const connected = Boolean(state.tv.ha_connected && state.ws?.readyState === WebSocket.OPEN);
    const mode = haState(modes?.entity_id, modes?.label || t('ha.title'));
    $('status-ha-chip').style.display = modules().home_assistant ? '' : 'none';
    $('status-mode-label').textContent = mode;
    $('status-ha-dot').style.background = connected ? '#22c55e' : '#f59e0b';

    const readings = climateReadings(getClimate());
    $('status-weather-chip').style.display = readings.length ? '' : 'none';
    $('status-temp-label').textContent = readings.join(' · ');
    $('ss-meta').textContent = [...readings, ...(modules().home_assistant ? [mode] : [])].join(' · ');
    $('status-audio-label').textContent = `${audioLabel()} · ${state.tv.muted ? t('muted') : `${state.tv.volume ?? 60}%`}`;
  }

  // ---------------------------------------------------------------------------
  // Tabs & Views Router
  // ---------------------------------------------------------------------------
  function switchTab(tab) {
    if (typeof tab !== 'string' || !enabledTab(tab) || !$(`view-${tab}`)) return;
    if (state.keyboard && state.keyboard.target !== tab) closeTvKeyboard();
    if (state.tab !== tab) state.player.request += 1;
    state.tab = tab;
    navButtons().forEach((btn) => {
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

    setFocus(activeNav());
  }

  navButtons().forEach((btn) => {
    btn.addEventListener('click', () => { if (state.config) switchTab(btn.dataset.tab); });
  });
  $('btn-open-cc').addEventListener('click', () => { if (state.config) toggleControlCenter(); });

  // ---------------------------------------------------------------------------
  // View 1: Home
  // ---------------------------------------------------------------------------
  async function loadHome() {
    if (!modules().jellyfin) return;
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
          <span class="badge-glass accent">${item.type === 'Series' ? t('cinema.series').toLocaleUpperCase(getLang()) : t('cinema.movie').toLocaleUpperCase(getLang())}</span>
          ${item.year ? `<span class="badge-glass">${esc(item.year)}</span>` : ''}
          ${item.rating ? `<span class="badge-glass">${ico('star', 'ico-star')} ${esc(item.rating)}</span>` : ''}
          ${item.runtime_minutes ? `<span class="badge-glass">${esc(item.runtime_minutes)} min</span>` : ''}
          ${(item.genres || []).slice(0, 2).map((g) => `<span class="badge-glass">${esc(g)}</span>`).join('')}
        </div>
        <h1 class="hero-title">${esc(item.name)}</h1>
        <p class="hero-overview">${esc(item.overview || t('home.overview'))}</p>
        <div class="hero-actions">
          <button class="glass-btn primary" data-focus id="hero-play-btn">${ico('play', 'ico-sm')} ${isResume ? t('resume') : t('watch')}</button>
          <button class="glass-btn" data-focus id="hero-info-btn">Infos &amp; Pistes</button>
          ${modules().ai_recommender ? `<button class="glass-btn purple" data-focus id="hero-ai-btn">${ico('sparkles', 'ico-sm')} ${t('whatToWatch')}</button>` : ''}
        </div>
      `;
      $('hero-play-btn').onclick = () => playJellyfinItem(item.id);
      $('hero-info-btn').onclick = () => openDetail(item.id);
      if ($('hero-ai-btn')) $('hero-ai-btn').onclick = () => { switchTab('cinema'); triggerAiRecommend(); };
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
          ${item.played ? `<span class="poster-badge">${t('cinema.watched')}</span>` : (item.type === 'Series' ? `<span class="poster-badge">${t('cinema.series')}</span>` : '')}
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
      </div>` : `<div class="hero">
        <div class="hero-bg" style="background-image:radial-gradient(ellipse at 68% 32%, #283143, #11151e 44%, #050507 76%);"></div>
        <div class="hero-scrim"></div>
        <div class="hero-content">
          <h1 class="hero-title">${esc(state.config.app.name || 'TV Hub')}</h1>
          <div class="hero-actions">
            ${['livetv', 'youtube', 'cinema', 'music', 'photos'].filter(enabledTab).map((tab) =>
              `<button class="glass-btn" data-focus data-home-open="${tab}">${t(`nav.${tab}`)}</button>`).join('')}
          </div>
        </div>
      </div>`}

      ${resume.length ? `
        <div class="section-block">
          <div class="section-header">
            <h2 class="section-title">${t('home.continue')}</h2>
            <span class="section-sub">${t(resume.length > 1 ? 'home.titles' : 'home.oneTitle', { count: resume.length })}</span>
          </div>
          <div class="carousel">${resume.map(renderPosterCard).join('')}</div>
        </div>
      ` : ''}

      <div id="home-quick-channels" class="section-block hidden"></div>
      ${state.homeError ? `<div class="glass-card"><div class="glass-card-title">${t('home.libraryUnavailable')}</div><div class="glass-card-sub">${esc(state.homeError)}</div></div>` : ''}

      ${state.homeData ? `<div class="section-block">
        <div class="section-header">
          <h2 class="section-title">${t('home.recentMovies')}</h2>
          <span class="section-sub">${esc(state.config.cinema.transcode_label || 'Jellyfin')}</span>
        </div>
        <div class="carousel">${(h.recent_movies || []).map(renderPosterCard).join('')}</div>
      </div>

      <div class="section-block">
        <div class="section-header">
          <h2 class="section-title">${t('home.recentSeries')}</h2>
          <span class="section-sub">${t('home.episodesSeasons')}</span>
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

    $('view-home').querySelectorAll('[data-home-open]').forEach((button) => {
      button.onclick = () => switchTab(button.dataset.homeOpen);
    });
    $('view-home').querySelectorAll('[data-item-id]').forEach((card) => {
      card.onclick = () => openDetail(card.dataset.itemId);
    });
  }

  function renderHomeQuickChannels() {
    const host = $('home-quick-channels');
    const channels = state.livetv.channels.filter((ch) => ch.stream_url).slice(0, 8);
    if (!host || !modules().iptv || !channels.length) return;
    host.classList.remove('hidden');
    host.innerHTML = `
      <div class="section-header"><h2 class="section-title">${t('home.quickTv')}</h2></div>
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
    const scenes = configuredEntities('scenes', 'scene', 10, 'film');
    host.hidden = !scenes.length;
    if (!scenes.length) return;
    host.innerHTML = `
      <div class="section-header"><h2 class="section-title">${t('ha.scenes')}</h2></div>
      <div class="toolbar">
        ${scenes.map((scene, index) => `<button class="glass-btn" data-focus data-home-scene="${index}">${ico(scene.icon || 'film', 'ico-sm')} ${esc(entityLabel(scene))}</button>`).join('')}
      </div>
    `;
    host.querySelectorAll('[data-home-scene]').forEach((button) => {
      button.onclick = () => haAction(scenes[Number(button.dataset.homeScene)].entity_id, 'turn_on');
    });
  }

  // ---------------------------------------------------------------------------
  // View 1B: Live TV (IPTV HLS)
  // ---------------------------------------------------------------------------
  function loadLiveChannels() {
    if (!modules().iptv) return Promise.resolve([]);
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
    if (!modules().iptv) return;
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
    if (status?.online === false) return t('live.streamOffline');
    if (status?.online !== true) return '';
    return Number.isFinite(status.latency_ms) ? t('live.streamLatency', { latency: status.latency_ms }) : t('live.streamOnline');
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
    const cats = ['all', ...[...new Set(live.channels.map((ch) => ch.category).filter(Boolean))]
      .filter((cat) => cat !== 'Tout' && cat !== 'all').sort((a, b) => a.localeCompare(b, getLang()))];
    const filtered = live.category === 'all' ? live.channels : live.channels.filter((ch) => ch.category === live.category);
    const focusCategory = host.contains(state.focusedEl) && state.focusedEl.dataset.tvcat;

    host.innerHTML = `
      <div class="toolbar">
        ${cats.map((cat) => `
          <button class="glass-btn sm ${live.category === cat ? 'active' : ''}" data-focus data-tvcat="${esc(cat)}" aria-pressed="${live.category === cat}">${cat === 'all' ? t('all') : esc(cat)}</button>
        `).join('')}
      </div>
      <div class="grid-4" style="grid-template-columns: repeat(5, minmax(0, 1fr));">
        ${filtered.map((ch) => `
          <button class="radio-card" data-focus data-tvch="${esc(ch.id)}" style="--card-accent:${esc(accentColor(ch.accent))}; min-height:160px;">
            <span class="radio-badge">${t('live').toLocaleUpperCase(getLang())}${ch.quality ? ` · ${esc(ch.quality)}` : ''} ${channelStatusDot(ch.id)}</span>
            ${channelMonogram(ch)}
            <div>
              <div class="glass-card-title" style="font-size:21px;">${esc(ch.name)}</div>
              <div class="glass-card-sub">${esc(ch.category)}</div>
            </div>
          </button>
        `).join('') || `<div class="glass-card" style="grid-column:1/-1;" role="status">${live.error
          ? `${t('live.unavailable')} · ${esc(live.error)} <button id="live-reload" class="glass-btn sm" data-focus>${t('retry')}</button>`
          : live.loaded ? t('live.noChannels') : t('live.loading')}</div>`}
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
    if (!modules().iptv) return;
    const request = ++state.player.request;
    const live = state.livetv;
    const channels = live.loaded ? live.channels : await loadLiveChannels();
    if (request !== state.player.request) return;
    const ch = channels.find((entry) => String(entry.id) === String(channelId));
    if (!ch?.stream_url) {
      showToast(t('nav.livetv'), t('live.channelUnavailable'), 'amber', 4);
      return;
    }

    live.lastChannelId = String(ch.id);
    loadLiveHealth();
    stopAudioStream();
    startPlayerWithSession({
      item: {
        id: `iptv_${ch.id}`,
        name: ch.name,
        series_name: ch.category ? `${t('nav.livetv')} · ${ch.category}` : t('nav.livetv'),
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
    if (!modules().iptv) return;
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
    showToast(t('nav.livetv'), t('live.noOtherChannel'), 'amber', 4);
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
      <div class="section-header"><h2 class="section-title">${t('live.channels')}</h2>
        <button id="zap-close" class="glass-btn sm" data-focus>${ico('x', 'ico-sm')} ${t('close')}</button>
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
  // View 2: Cinema (Jellyfin Library + Search + AI Picker + Seerr Discover)
  // ---------------------------------------------------------------------------
  async function loadSeerrDiscover() {
    if (!modules().seerr) return;
    const cinema = state.cinema;
    const request = ++cinema.seerrRequest;
    cinema.seerrMode = true;
    cinema.seerrData = null;
    drawCinemaView();
    let result;
    try {
      result = await apiGet(`/api/seerr/discover?q=${encodeURIComponent(cinema.query)}`);
    } catch (err) {
      result = { online: false, error: err.message, items: [] };
    }
    if (request === cinema.seerrRequest && cinema.seerrMode) {
      cinema.seerrData = result;
      drawCinemaView();
    }
  }

  async function renderCinema() {
    if (!modules().jellyfin || state.cinema.seerrMode) return loadSeerrDiscover();
    drawCinemaView();
    if (!state.cinema.genres.length) {
      apiGet('/api/jellyfin/genres').then((r) => {
        state.cinema.genres = r.genres || [];
        drawCinemaView();
      }).catch(() => {});
    }
    if (!state.cinema.items.length && !state.cinema.query) {
      await loadCinemaLibrary();
    }
  }

  async function loadCinemaLibrary() {
    if (!modules().jellyfin) return;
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
      if (request === c.libraryRequest && state.tab === 'cinema') showToast(t('nav.cinema'), err.message, 'red', 4);
    }
  }

  function submitCinemaSearch(query) {
    state.cinema.query = query.trim();
    if ($('cinema-search-input')) $('cinema-search-input').value = state.cinema.query;
    if (state.cinema.seerrMode || !modules().jellyfin) loadSeerrDiscover();
    else loadCinemaLibrary();
  }

  async function triggerAiRecommend() {
    if (!modules().jellyfin || !modules().ai_recommender) return;
    state.cinema.seerrMode = false;
    state.cinema.aiLoading = true;
    drawCinemaView();
    try {
      state.cinema.aiPicks = await apiPost('/api/jellyfin/recommend', { mood: state.cinema.query || '' });
    } catch (err) {
      showToast(t('cinema.recommendation'), err.message, 'red', 4);
    } finally {
      state.cinema.aiLoading = false;
      drawCinemaView();
    }
  }

  function drawCinemaView() {
    const c = state.cinema;
    const view = $('view-cinema');
    const seerrUrl = state.config.cinema.seerr_url;
    const keyboardFocused = state.focusedEl?.id === 'cinema-kbd-btn';
    const filters = [
      { label: t('all'), type: 'All', mode: 'all' },
      { label: t('cinema.movies'), type: 'Movie', mode: 'all' },
      { label: t('cinema.shows'), type: 'Series', mode: 'all' },
      { label: t('resume'), type: 'All', mode: 'resume' },
      { label: t('cinema.topRated'), type: 'All', mode: 'top' },
      { label: t('cinema.unwatched'), type: 'All', mode: 'unwatched' },
    ];

    view.innerHTML = `
      <div class="toolbar">
        ${(modules().jellyfin ? filters : []).map((f, idx) => {
          const active = !c.seerrMode && c.mediaType === f.type && c.filterMode === f.mode && !c.genre;
          return `<button class="glass-btn sm ${active ? 'active' : ''}" data-focus data-cfilter="${idx}">${f.label}</button>`;
        }).join('')}
        ${modules().seerr ? `<button id="cinema-seerr-btn" class="glass-btn sm ${c.seerrMode ? 'teal' : ''}" data-focus>${ico('globe', 'ico-sm')} ${t('seerr.discover')}</button>` : ''}
        <input id="cinema-search-input" class="search-input" data-focus type="text" placeholder="${t('cinema.search')}" value="${esc(c.query)}" />
        <button id="cinema-kbd-btn" class="glass-btn sm" data-focus>${ico('keyboard', 'ico-sm')} ${t('keyboard.title')}</button>
        ${modules().jellyfin && modules().ai_recommender ? `<button id="cinema-ai-btn" class="glass-btn sm purple" data-focus>${c.aiLoading ? `${ico('loader', 'ico-sm ico-spin')} ${t('thinking')}` : `${ico('sparkles', 'ico-sm')} ${t('whatToWatch')}`}</button>` : ''}
      </div>

      ${!c.seerrMode && c.genres.length ? `
        <div class="carousel" style="padding-top:2px; padding-bottom:6px; gap:10px;">
          <button class="glass-btn sm ${!c.genre ? 'teal' : ''}" data-focus data-cgenre="">${t('cinema.allGenres')}</button>
          ${c.genres.slice(0, 16).map((g) => `
            <button class="glass-btn sm ${c.genre === g ? 'teal' : ''}" data-focus data-cgenre="${esc(g)}">${esc(g)}</button>
          `).join('')}
        </div>
      ` : ''}

      ${c.seerrMode ? `
        <div class="section-block">
          <div class="section-header">
            <h2 class="section-title">${ico('globe')} ${t('seerr.discoverRequest')}</h2>
            <span class="section-sub">${esc(seerrUrl || 'Seerr')}</span>
          </div>
          ${!c.seerrData ? `<div class="glass-card">${t('seerr.loading')}</div>` : (
            !c.seerrData.initialized ? `
              <div class="glass-card">
                <div class="glass-card-title">${t('seerr.setup')}</div>
                <div class="glass-card-sub">${esc(c.seerrData.error || t('seerr.instructions'))}</div>
              </div>
            ` : `
              <div class="grid-posters">
                ${(c.seerrData.items || []).map((s) => `
                  <button class="poster-card" data-focus data-seerr-id="${esc(s.id)}" data-seerr-type="${esc(s.media_type)}" data-seerr-title="${esc(s.title)}">
                    <div class="poster-thumb">
                      ${s.poster_url ? `<img src="${esc(s.poster_url)}" loading="lazy" alt="" />` : ''}
                      <span class="poster-badge">${s.status >= 4 ? t('seerr.available') : (s.status >= 2 ? t('seerr.requested') : t('seerr.request'))}</span>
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

      ${modules().ai_recommender && !c.seerrMode && c.aiPicks && c.aiPicks.picks?.length ? `
        <div class="section-block">
          <div class="section-header">
            <h2 class="section-title">${ico('sparkles')} ${t('cinema.suggestions')}</h2>
            <span class="section-sub">${t('cinema.selection')}</span>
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

      ${modules().jellyfin && !c.seerrMode ? `
        <div class="section-block">
          <div class="section-header"><h2 class="section-title">${t('library')}</h2>
            <span class="section-sub">${esc(state.config.cinema.transcode_label || 'Jellyfin')}</span>
          </div>
          <div class="grid-posters">${c.items.map(renderPosterCard).join('')}</div>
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
    if ($('cinema-seerr-btn')) $('cinema-seerr-btn').onclick = () => loadSeerrDiscover();
    $('view-cinema').querySelectorAll('[data-seerr-id]').forEach((b) => {
      b.onclick = async () => {
        try {
          await apiPost('/api/seerr/request', { media_type: b.dataset.seerrType, tmdb_id: Number(b.dataset.seerrId) });
          showToast('Seerr', t('seerr.sent', { title: b.dataset.seerrTitle }), 'teal', 5);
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
    if ($('cinema-ai-btn')) $('cinema-ai-btn').onclick = () => triggerAiRecommend();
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
    if (!modules().jellyfin) return;
    const request = ++state.detailRequest;
    state.detailOpen = true;
    const modal = $('detail-modal');
    modal.classList.remove('hidden');
    modal.innerHTML = `<div class="glass-card">${t('loading')}</div>`;
    try {
      const item = await apiGet(`/api/jellyfin/item/${encodeURIComponent(itemId)}`);
      if (request !== state.detailRequest) return;
      state.detailItem = item;
      renderDetailModal();
      ensureFocus();
    } catch (err) {
      if (request !== state.detailRequest) return;
      modal.innerHTML = `<div class="glass-card"><div class="glass-card-title">${t('error')}</div><div class="glass-card-sub">${esc(err.message)}</div><button class="glass-btn" data-focus id="detail-close-err">${t('close')}</button></div>`;
      $('detail-close-err').onclick = closeDetail;
      ensureFocus();
    }
  }

  function closeDetail() {
    state.detailRequest += 1;
    state.detailOpen = false;
    $('detail-modal').classList.add('hidden');
    restoreViewFocus();
  }

  function renderDetailModal() {
    const d = state.detailItem;
    if (!d) return;
    const playTarget = d.recommended_episode ? d.recommended_episode.id : d.id;
    const resumeHtml = d.recommended_episode
      ? `${ico('play', 'ico-sm')} ${esc(`S${String(d.recommended_episode.season_number || 1).padStart(2, '0')}E${String(d.recommended_episode.episode_number || 1).padStart(2, '0')} · ${d.recommended_episode.name}`)}`
      : (d.position_seconds > 20 ? `${ico('play', 'ico-sm')} ${esc(t('cinema.resumeAt', { time: fmtDur(d.position_seconds) }))}` : `${ico('play', 'ico-sm')} ${t('watch')}`);

    const seasonsHtml = (d.seasons || []).map((s) => `
      <div class="section-block">
        <div class="section-header"><h3 class="section-title">${esc(s.name)}</h3><span class="section-sub">${t('cinema.episodeCount', { count: s.episodes.length })}</span></div>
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
        <button class="glass-btn" data-focus id="detail-back">${ico('arrow-left', 'ico-sm')} ${t('back')}</button>
        <div style="display:flex; gap:10px;">
          ${(d.audio_tracks || []).slice(0, 2).map((a) => `<span class="badge-glass">${ico('volume-2', 'ico-sm')} ${esc(a.title)}</span>`).join('')}
          ${(d.subtitle_tracks || []).length ? `<span class="badge-glass">${ico('captions', 'ico-sm')} ${t('cinema.subCount', { count: d.subtitle_tracks.length })}</span>` : ''}
        </div>
      </div>

      <div class="detail-hero" style="background: linear-gradient(90deg, rgba(8,12,20,0.95) 0%, rgba(8,12,20,0.72) 55%, rgba(8,12,20,0.45) 100%), ${esc(cssUrl(d.backdrop_url))} center/cover;">
        <img class="detail-poster" src="${esc(d.poster_url || d.backdrop_url)}" alt="" />
        <div style="display:flex; flex-direction:column; gap:14px; position:relative; z-index:2;">
          <div class="hero-badges">
            <span class="badge-glass accent">${d.type === 'Series' ? t('cinema.series').toLocaleUpperCase(getLang()) : t('cinema.movie').toLocaleUpperCase(getLang())}</span>
            ${d.year ? `<span class="badge-glass">${esc(d.year)}</span>` : ''}
            ${d.rating ? `<span class="badge-glass">${ico('star', 'ico-star')} ${esc(d.rating)}</span>` : ''}
            ${d.runtime_minutes ? `<span class="badge-glass">${esc(d.runtime_minutes)} min</span>` : ''}
            ${(d.genres || []).slice(0, 3).map((g) => `<span class="badge-glass">${esc(g)}</span>`).join('')}
          </div>
          <h1 class="hero-title" style="font-size:44px;">${esc(d.name)}</h1>
          <p class="hero-overview" style="-webkit-line-clamp:5;">${esc(d.overview || '')}</p>
          ${d.people?.length ? `<div class="poster-meta" style="font-size:15px;">${t('cinema.cast')} · ${d.people.slice(0, 5).map((p) => esc(p.name)).join(' · ')}</div>` : ''}
          <div class="hero-actions">
            <button class="glass-btn primary" data-focus id="detail-play">${resumeHtml}</button>
          </div>
        </div>
      </div>

      ${seasonsHtml}

      ${d.similar?.length ? `
        <div class="section-block">
          <div class="section-header"><h3 class="section-title">${t('cinema.similar')}</h3></div>
          <div class="carousel">${d.similar.map(renderPosterCard).join('')}</div>
        </div>
      ` : ''}
    `;

    $('detail-back').onclick = closeDetail;
    $('detail-play').onclick = () => playJellyfinItem(playTarget);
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
    if (!modules().jellyfin) return;
    const request = ++state.player.request;
    stopAudioStream();
    try {
      const qs = new URLSearchParams();
      if (audioIndex !== null) qs.set('audio_index', String(audioIndex));
      if (subtitleIndex !== null) qs.set('subtitle_index', String(subtitleIndex));
      const session = await apiGet(`/api/jellyfin/play/${encodeURIComponent(itemId)}?${qs.toString()}`);
      if (request === state.player.request) {
        const group = state.tv?.syncplay;
        const sameGroupItem = group?.active && group.item_id === itemId;
        if (sameGroupItem && !state.player.open && state.tv.media_content_id === itemId) {
          resumeAt ??= state.tv.position;
        }
        startPlayerWithSession(session, resumeAt);
        if (group?.active && !sameGroupItem) {
          relaySyncPlayAction('queue', Number(resumeAt || 0), itemId);
        }
      }
    } catch (err) {
      if (request === state.player.request) showToast(t('player.failed'), err.message, 'red', 5);
    }
  }

  function playWebVideo(video) {
    stopAudioStream();
    const src = video.proxy_url || video.stream_url;
    const session = {
      item: {
        id: video.id || 'web',
        name: video.title || t('player.webVideo'),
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

  function setPlayerBuffering(show, label = t('player.buffering')) {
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
      showToast(t('player.failed'), message, 'red', 5);
      wakePlayerOsd();
      return;
    }
    card.innerHTML = `
      ${ico('alert-circle')}
      <h2>${t('player.failed')}</h2>
      <p role="status">${esc(message)}</p>
      <div class="error-actions">
        <button id="player-error-retry" class="glass-btn primary" data-focus>${ico('refresh', 'ico-sm')} ${t('retry')}</button>
        ${session.is_live ? `<button id="player-error-next" class="glass-btn" data-focus>${t('live.nextChannel')}</button>` : ''}
        ${session.embed_url ? `<button id="player-error-embed" class="glass-btn" data-focus>${t('player.embed')}</button>` : ''}
        <button id="player-error-back" class="glass-btn" data-focus>${t('back')}</button>
      </div>
    `;
    $('player-error-retry').onclick = () => startPlayerWithSession(session, position);
    $('player-error-back').onclick = () => closePlayer();
    if ($('player-error-next')) $('player-error-next').onclick = () => zapChannel(1);
    if ($('player-error-embed')) $('player-error-embed').onclick = () => {
      if (!enterEmbeddedPlayer(session)) showToast('YouTube', t('player.embedUnavailable'), 'amber', 4);
    };
    card.classList.remove('hidden');
    wakePlayerOsd();
    ensureFocus();
  }

  function selectSubtitleTrack(video, index) {
    const tracks = Array.from(video.querySelectorAll('track[data-subtitle-index]'));
    for (const track of tracks) {
      track.default = false;
      track.track.mode = 'disabled';
    }
    const selected = tracks.find((track) => Number(track.dataset.subtitleIndex) === index);
    if (selected) {
      selected.default = true;
      selected.track.mode = 'showing';
    }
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

    const subtitleTracks = session.subtitle_tracks || [];
    if (session.subtitle_index !== -1 && !subtitleTracks.some((track) => track.index === session.subtitle_index)) {
      const preferred = subtitleTracks.find((track) => track.default) || subtitleTracks.find((track) => track.forced);
      session.subtitle_index = preferred?.index ?? -1;
    }

    const item = session.item;
    $('osd-title').textContent = item.name || t('player.playback');
    $('osd-subtitle').textContent = item.series_name
      ? `${item.series_name}${item.season_number ? ` · S${String(item.season_number).padStart(2, '0')}E${String(item.episode_number || 1).padStart(2, '0')}` : ''}`
      : (item.year ? `${item.year}` : document.title);

    const video = $('tv-video');
    video.querySelectorAll('track').forEach((t) => t.remove());
    const startPos = resumeOverride ?? (item.position_seconds > 12 ? item.position_seconds : 0);
    $('osd-playpause').textContent = t('play');
    updatePlayerTimeline(session, startPos, item.runtime_seconds || 0);

    if (startPos > 15 && resumeOverride === null) {
      showToast(t('player.resumed'), t('player.at', { time: fmtDur(startPos) }), 'teal', 4);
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
      subtitle_tracks: subtitleTracks,
      subtitle_index: session.subtitle_index,
    });

    if (session.needs_embed && enterEmbeddedPlayer(session)) return;
    const srcUrl = String(session.stream_url || '');
    let source;
    try { source = new URL(srcUrl, window.location.href); } catch (_) {}
    if (!srcUrl || !source || !['http:', 'https:'].includes(source.protocol)) {
      showPlayerError(session, t('player.noStream'), startPos);
      return;
    }
    const isSameOrigin = (String(srcUrl).startsWith('/') || srcUrl.startsWith(window.location.origin))
      && source.origin === window.location.origin;
    if (isSameOrigin) video.crossOrigin = 'anonymous';
    else video.removeAttribute('crossorigin');

    const mediaEvents = new AbortController();
    p.mediaEvents = mediaEvents;
    const options = { signal: mediaEvents.signal };
    for (const subtitle of subtitleTracks) {
      const track = document.createElement('track');
      track.kind = 'subtitles';
      track.label = subtitle.title;
      track.srclang = subtitle.language || 'fr';
      track.dataset.subtitleIndex = String(subtitle.index);
      track.src = subtitle.url;
      track.addEventListener('error', () => {
        if (session.subtitle_index === subtitle.index) showToast(t('player.subtitlesUnavailable'), subtitle.title, 'amber');
      }, options);
      video.appendChild(track);
    }
    selectSubtitleTrack(video, session.subtitle_index);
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
        showPlayerError(session, t('player.interrupted'), startPos);
      }
    }, options);
    setPlayerBuffering(true);
    wakePlayerOsd();
    setFocus($('osd-playpause'));

    const Hls = window.Hls;
    if (session.mode === 'hls' && Hls?.isSupported()) {
      const hls = new Hls({
        startPosition: startPos > 0 ? startPos : -1,
        startLevel: -1,
        abrEwmaDefaultEstimate: 80000000,
        capLevelToPlayerSize: false,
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
            setPlayerBuffering(true, t('player.reconnecting'));
            // startLoad restarts the stream controllers after a manifest has been loaded.
            if (!manifestParsed) hls.loadSource(srcUrl);
            hls.startLoad();
          } else {
            showPlayerError(session, t('player.noResponse'), startPos);
          }
          return;
        }
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRetries < 2) {
          mediaRetries += 1;
          setPlayerBuffering(true, t('player.resuming'));
          hls.recoverMediaError();
        } else if (!enterEmbeddedPlayer(session)) {
          showPlayerError(session, t('player.decode'), startPos);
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
    stopAmbilightLoop(true);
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
      title: document.title,
      subtitle: t('ready'),
      position: 0,
      duration: 0,
    }, { ended_naturally: endedNaturally });

    restoreViewFocus();
  }

  function reportSyncPlayReady(video) {
    apiPost('/api/jellyfin/syncplay/action', {
      action: 'ready',
      position_sec: video.currentTime,
    }).catch(() => {});
  }

  function relaySyncPlayAction(action, positionSec, itemId = '') {
    if (!state.tv?.syncplay?.active) return;
    const sess = state.player.session;
    const isJellyfin = Boolean(sess && !sess.is_live && !sess.is_youtube);
    if (action !== 'queue' && !isJellyfin) return;
    const payload = {
      action,
      position_sec: Number(positionSec || 0),
    };
    if (itemId) payload.item_id = String(itemId);
    apiPost('/api/jellyfin/syncplay/action', payload).catch(() => {});
  }

  function togglePlayPause() {
    if (state.player.open) {
      if (!state.player.mediaEvents) return;
      const v = $('tv-video');
      if (v.paused) {
        v.play().catch(() => {});
        relaySyncPlayAction('play', v.currentTime || 0);
      } else {
        v.pause();
        relaySyncPlayAction('pause', v.currentTime || 0);
      }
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
    $('osd-end-time').textContent = duration > 0 ? t('player.endTime', { time: fmtEndTime(remaining) }) : '';
  }

  function initPlayerEvents() {
    const video = $('tv-video');
    $('player-buffering')?.setAttribute('role', 'status');
    $('player-back').onclick = () => closePlayer(false);
    $('osd-playpause').onclick = togglePlayPause;
    $('osd-rew').onclick = () => {
      const target = Math.max(0, video.currentTime - 10);
      video.currentTime = target;
      relaySyncPlayAction('seek', target);
      wakePlayerOsd();
    };
    $('osd-fwd').onclick = () => {
      const target = Math.min(video.duration || 99999, video.currentTime + 10);
      video.currentTime = target;
      relaySyncPlayAction('seek', target);
      wakePlayerOsd();
    };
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
        const target = ratio * dur;
        video.currentTime = target;
        relaySyncPlayAction('seek', target);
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
      $('osd-playpause').textContent = t('pause');
      pushTvState({ playback_state: 'playing', position: video.currentTime || 0 });
      if (state.tv.ambilight_hue) startAmbilightLoop(video);
    });
    video.addEventListener('pause', () => {
      if (!state.player.mediaEvents || !video.paused || video.readyState < 1) return;
      $('osd-playpause').textContent = t('play');
      stopAmbilightLoop(true);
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
          <div style="font-size:12px; color:var(--accent-teal); font-weight:700; text-transform:uppercase;">${t('player.nextEpisode')}</div>
          <div style="font-size:18px; font-weight:700; margin:6px 0;">${esc(nextEp.name)}</div>
          <div style="display:flex; gap:10px; margin-top:12px;">
            <button class="glass-btn primary sm" data-focus id="next-ep-go">${t('launchNow')}</button>
            <button class="glass-btn sm" data-focus id="next-ep-dismiss">${t('dismiss')}</button>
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
          showToast('SponsorBlock', t('player.sponsorSkipped', { category: hit.category }), 'purple', 3);
        }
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
        <div class="cc-section-title">${t('player.audioTracks')}</div>
        ${tracks.length ? tracks.map((t) => `
          <button class="glass-btn sm ${t.index === s.audio_index ? 'primary' : ''}" data-focus data-pick-audio="${esc(t.index)}">${esc(t.title)}</button>
        `).join('') : `<div class="glass-card-sub">${t('player.singleAudio')}</div>`}
        <button class="glass-btn sm" data-focus id="close-picker">${t('close')}</button>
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
        <div class="cc-section-title">${t('player.subtitles')}</div>
        <button class="glass-btn sm ${s.subtitle_index === -1 ? 'primary' : ''}" data-focus data-pick-sub="-1">${t('disabled')}</button>
        ${tracks.map((t) => `
          <button class="glass-btn sm ${t.index === s.subtitle_index ? 'primary' : ''}" data-focus data-pick-sub="${esc(t.index)}">${esc(t.title)}</button>
        `).join('')}
        <button class="glass-btn sm" data-focus id="close-picker">${t('close')}</button>
      `;
      picker.querySelectorAll('[data-pick-sub]').forEach((b) => {
        b.onclick = () => {
          const index = Number(b.dataset.pickSub);
          s.subtitle_index = index;
          selectSubtitleTrack(video, index);
          pushTvState({ subtitle_index: index });
          picker.classList.add('hidden');
          setFocus($('osd-subs-btn'));
          showToast(t('player.subtitles'), index === -1 ? t('disabled') : tracks.find((track) => track.index === index)?.title, 'teal', 3);
        };
      });
    }
    $('close-picker').onclick = () => picker.classList.add('hidden');
    picker.classList.remove('hidden');
    ensureFocus();
  }

  function ambilightZones() {
    const cfgZones = state.config?.ambilight?.zones;
    if (Array.isArray(cfgZones) && cfgZones.length) return cfgZones;
    const eid = ambilightEntity();
    if (!eid) return [];
    const cfg = state.config?.ambilight || {};
    return [{
      entity_id: eid,
      region: 'all',
      min_brightness_pct: cfg.min_brightness_pct || 8,
      max_brightness_pct: cfg.max_brightness_pct || 90,
    }];
  }

  function ambilightProfileParams() {
    const p = state.tv.ambilight_profile || state.config?.ambilight?.profile || 'vivid';
    const baseCfg = state.config?.ambilight || {};
    if (p === 'cinema') {
      return { intervalMs: 380, transition: 0.55, alpha: 0.36, satBoost: 1.2, maxBriScale: 0.72 };
    }
    if (p === 'gaming') {
      return { intervalMs: 160, transition: 0.14, alpha: 0.72, satBoost: 1.5, maxBriScale: 1.05 };
    }
    return {
      intervalMs: Math.max(120, Number(baseCfg.min_interval_ms) || 220),
      transition: Number(baseCfg.transition_s ?? 0.25),
      alpha: 0.54,
      satBoost: Number(baseCfg.saturation_boost ?? 1.35),
      maxBriScale: 1.0,
    };
  }

  function startAmbilightLoop(sourceEl) {
    stopAmbilightLoop(false);
    if (!state.tv.ambilight_hue || !sourceEl || !ambilightZones().length) return;
    state.player.ambilightSource = sourceEl;
    const tick = (now) => {
      if (!state.tv.ambilight_hue || !state.player.ambilightSource) {
        state.player.ambilightRaf = 0;
        return;
      }
      if (sourceEl.tagName === 'VIDEO' && (sourceEl.paused || sourceEl.ended || sourceEl.readyState < 2)) {
        state.player.ambilightRaf = requestAnimationFrame(tick);
        return;
      }
      const { intervalMs } = ambilightProfileParams();
      if (now - state.player.lastAmbilightAt >= intervalMs) {
        state.player.lastAmbilightAt = now;
        sampleCanvasAmbilight(sourceEl);
      }
      state.player.ambilightRaf = requestAnimationFrame(tick);
    };
    state.player.ambilightRaf = requestAnimationFrame(tick);
  }

  function stopAmbilightLoop(notifyStop = true) {
    if (state.player.ambilightRaf) {
      cancelAnimationFrame(state.player.ambilightRaf);
      state.player.ambilightRaf = 0;
    }
    state.player.ambilightSource = null;
    state.player.ambilightSmooth = {};
    if (notifyStop && state.ws && state.ws.readyState === WebSocket.OPEN) {
      state.ws.send(JSON.stringify({ type: 'ambilight_frame', active: false, zones: [] }));
    }
  }

  function sampleCanvasAmbilight(sourceEl) {
    const zones = ambilightZones();
    if (!zones.length || !state.ws || state.ws.readyState !== WebSocket.OPEN) return;
    const prof = ambilightProfileParams();
    try {
      const W = 32, H = 18;
      const canvas = $('ambilight-canvas');
      if (canvas.width !== W || canvas.height !== H) {
        canvas.width = W;
        canvas.height = H;
      }
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(sourceEl, 0, 0, W, H);
      const data = ctx.getImageData(0, 0, W, H).data;

      // Dynamic blackbar detection on top and bottom rows
      const rowLuma = new Float32Array(H);
      for (let y = 0; y < H; y++) {
        let sum = 0;
        for (let x = 0; x < W; x++) {
          const idx = (y * W + x) * 4;
          sum += 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
        }
        rowLuma[y] = sum / W;
      }
      let yMin = 0, yMax = H - 1;
      while (yMin < 4 && rowLuma[yMin] < 14) yMin++;
      while (yMax > H - 5 && rowLuma[yMax] < 14) yMax--;
      const yMidTop = yMin + Math.max(2, Math.floor((yMax - yMin + 1) * 0.38));
      const yMidBot = yMax - Math.max(2, Math.floor((yMax - yMin + 1) * 0.38));

      const outZones = [];
      for (const z of zones) {
        const reg = z.region || 'all';
        let rAcc = 0, gAcc = 0, bAcc = 0, wAcc = 0, lumAcc = 0, pxCount = 0;
        for (let y = yMin; y <= yMax; y++) {
          for (let x = 0; x < W; x++) {
            if (reg === 'top' && y > yMidTop) continue;
            if (reg === 'bottom' && y < yMidBot) continue;
            if (reg === 'left' && x >= 12) continue;
            if (reg === 'right' && x < W - 12) continue;
            if (reg === 'center' && (x < 8 || x >= W - 8 || y <= yMin + 2 || y >= yMax - 2)) continue;

            const idx = (y * W + x) * 4;
            const r = data[idx], g = data[idx + 1], b = data[idx + 2];
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            lumAcc += lum;
            pxCount++;
            if (lum < 14 || lum > 246) continue;

            const chroma = Math.max(r, g, b) - Math.min(r, g, b);
            const isBorder = x < 4 || x >= W - 4 || y <= yMin + 2 || y >= yMax - 2;
            const edgeW = (reg === 'all' && isBorder) ? 1.8 : 1.0;
            const weight = (Math.pow(chroma / 255, 1.35) + 0.08) * edgeW;
            rAcc += r * weight;
            gAcc += g * weight;
            bAcc += b * weight;
            wAcc += weight;
          }
        }
        if (!pxCount) continue;
        let r = wAcc > 0 ? rAcc / wAcc : 32;
        let g = wAcc > 0 ? gAcc / wAcc : 24;
        let b = wAcc > 0 ? bAcc / wAcc : 18;

        // Saturation boost relative to pixel luminance
        const luma = 0.299 * r + 0.587 * g + 0.114 * b;
        r = Math.max(0, Math.min(255, luma + (r - luma) * prof.satBoost));
        g = Math.max(0, Math.min(255, luma + (g - luma) * prof.satBoost));
        b = Math.max(0, Math.min(255, luma + (b - luma) * prof.satBoost));

        const meanSceneLuma = lumAcc / pxCount;
        const minBri = Number(z.min_brightness_pct ?? 8);
        const maxBri = Math.min(100, Math.round(Number(z.max_brightness_pct ?? 90) * prof.maxBriScale));
        const normLuma = Math.pow(Math.max(0, Math.min(1, meanSceneLuma / 195)), 0.82);
        const briPct = Math.max(minBri, Math.min(maxBri, Math.round(minBri + normLuma * (maxBri - minBri))));

        const prev = state.player.ambilightSmooth[z.entity_id];
        const a = prof.alpha;
        const sr = prev ? Math.round(prev[0] + (r - prev[0]) * a) : Math.round(r);
        const sg = prev ? Math.round(prev[1] + (g - prev[1]) * a) : Math.round(g);
        const sb = prev ? Math.round(prev[2] + (b - prev[2]) * a) : Math.round(b);
        const sbri = prev ? Math.round(prev[3] + (briPct - prev[3]) * a) : briPct;
        state.player.ambilightSmooth[z.entity_id] = [sr, sg, sb, sbri];

        outZones.push({
          entity_id: z.entity_id,
          rgb: [sr, sg, sb],
          brightness_pct: sbri,
          transition: prof.transition,
        });
      }
      if (outZones.length) {
        state.ws.send(JSON.stringify({ type: 'ambilight_frame', active: true, zones: outZones }));
      }
    } catch (_) {}
  }

  // ---------------------------------------------------------------------------
  // View 3: Music (Music Assistant + Hi-Fi Radio)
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
            <span>${esc(active.badge || t('live').toLocaleUpperCase(getLang()))}</span>
          </div>
          <div>
            <span class="badge-glass accent">${esc(t('music.playingOn', { output: audioLabel() }))}</span>
            <h1 class="hero-title" style="margin-top:12px;">${esc(active.name)}</h1>
            <p class="hero-overview" style="margin-top:8px;">${esc(active.subtitle)} · ${esc(active.genre || '')}</p>
            <div class="hero-actions" style="margin-top:20px;">
              <button class="glass-btn primary" data-focus id="music-toggle-btn">${$('tv-audio').paused ? `${ico('play', 'ico-sm')} ${t('resume')}` : `${ico('pause', 'ico-sm')} ${t('pause')}`}</button>
              <button class="glass-btn" data-focus id="music-stop-btn">${ico('stop', 'ico-sm')} ${t('stop')}</button>
              ${modules().photos ? `<button class="glass-btn teal" data-focus id="music-photos-btn">${ico('image', 'ico-sm')} ${t('music.backgroundPhotos')}</button>` : ''}
            </div>
          </div>
        </div>
      ` : ''}

      <div class="section-block">
        <div class="section-header">
          <h2 class="section-title">${t('music.radios')}</h2>
          <span class="section-sub">${esc(t('music.directOutput', { output: audioLabel() }))}</span>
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

      ${modules().music_assistant ? `<div class="section-block">
        <div class="section-header">
          <h2 class="section-title">${t('music.players')}</h2>
          <span class="section-sub">${t(ov.ma_online ? 'online' : 'offline')} ${esc(state.config.music.music_assistant_url || '')}</span>
        </div>
        <div class="grid-3">
          ${(ov.players || []).map((pl) => `
            <div class="glass-card">
              <div class="glass-card-title">${esc(pl.name)}</div>
              <div class="glass-card-sub">${pl.available ? (pl.title ? `${esc(pl.title)} — ${esc(pl.artist)}` : esc(t('music.playerReady', { state: pl.state }))) : t('music.playerOffline')}</div>
              ${pl.available ? `
                <div class="toolbar" style="margin-top:14px;">
                  <button class="glass-btn sm" data-focus data-ma-cmd="previous" data-ma-id="${esc(pl.player_id)}">${ico('skip-back', 'ico-sm')}</button>
                  <button class="glass-btn sm primary" data-focus data-ma-cmd="play_pause" data-ma-id="${esc(pl.player_id)}">${ico('play-pause', 'ico-sm')}</button>
                  <button class="glass-btn sm" data-focus data-ma-cmd="next" data-ma-id="${esc(pl.player_id)}">${ico('skip-forward', 'ico-sm')}</button>
                </div>
              ` : ''}
            </div>
          `).join('') || `<div class="glass-card"><div class="glass-card-sub">${t('music.noPlayers')}</div></div>`}
        </div>
      </div>` : ''}
    `;

    if (active) {
      $('music-toggle-btn').onclick = () => { togglePlayPause(); drawMusicView(); };
      $('music-stop-btn').onclick = () => { stopAudioStream(); drawMusicView(); };
      if ($('music-photos-btn')) $('music-photos-btn').onclick = () => startPhotoSlideshow();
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
          <div class="glass-card-title" style="font-size:26px;">${t('saver.memories')}</div>
          <div class="glass-card-sub">${t('photos.albumCount', { count: state.photos.albums.length })} · ${t('photos.kenBurns')}</div>
        </div>
        <div class="toolbar">
          <button class="glass-btn primary" data-focus id="photos-start-memories">${ico('sparkles', 'ico-sm')} ${t('photos.slideshow')}</button>
          ${modules().immich_kiosk ? `<button class="glass-btn teal" data-focus id="photos-open-kiosk">${ico('image', 'ico-sm')} Immich Kiosk</button>` : ''}
        </div>
      </div>

      <div class="section-block">
        <div class="section-header"><h2 class="section-title">${t('photos.albums')}</h2></div>
        <div class="grid-3">
          ${state.photos.albums.map((a) => `
            <button class="glass-card" data-focus data-album-id="${esc(a.id)}" style="display:flex; gap:18px; align-items:center;">
              <img src="${esc(a.cover_url)}" style="width:128px; height:90px; border-radius:14px; object-fit:contain; background:#0d111a;" alt="" />
              <div>
                <div class="glass-card-title">${esc(a.name)}</div>
                <div class="glass-card-sub">${esc(t('photos.photoCount', { count: a.asset_count }))}</div>
              </div>
            </button>
          `).join('')}
        </div>
      </div>

      <div class="section-block">
        <div class="section-header"><h2 class="section-title">${t('photos.random')}</h2></div>
        <div class="grid-4">
          ${state.photos.memories.slice(0, 12).map((m, idx) => `
            <button class="landscape-card" data-focus data-mem-idx="${idx}" style="width:100%;">
              <div class="photo-thumb">
                <div class="photo-thumb-bg" style="background-image:${esc(cssUrl(m.thumb_url))}"></div>
                <img src="${esc(m.thumb_url)}" loading="lazy" alt="" />
              </div>
              <div class="poster-meta">${esc(m.date)} ${m.location ? `· ${esc(m.location)}` : ''}</div>
            </button>
          `).join('')}
        </div>
      </div>
    `;

    $('photos-start-memories').onclick = () => startPhotoSlideshow(state.photos.memories, 0);
    if ($('photos-open-kiosk')) $('photos-open-kiosk').onclick = () => apiPost('/api/tv/command', { command: 'immich_kiosk_open' });
    $('view-photos').querySelectorAll('[data-mem-idx]').forEach((b) => {
      b.onclick = () => startPhotoSlideshow(state.photos.memories, Number(b.dataset.memIdx));
    });
    $('view-photos').querySelectorAll('[data-album-id]').forEach((b) => {
      b.onclick = async () => {
        const res = await apiGet(`/api/immich/albums/${b.dataset.albumId}`);
        if (res.assets?.length) startPhotoSlideshow(res.assets, 0);
        else showToast(t('photos.emptyAlbum'), t('photos.noPhotos'), 'amber', 3);
      };
    });
  }

  async function startPhotoSlideshow(items = null, startIndex = 0) {
    if (!modules().photos) return;
    let slides = items;
    if (!slides || !slides.length) {
      const res = await apiGet('/api/immich/memories?size=30');
      slides = res.assets || [];
    }
    if (!slides.length) return;
    state.photos.slideshowItems = slides;
    state.photos.slideshowIdx = startIndex;
    state.photos.slideshowPaused = false;
    $('slideshow-pause').textContent = t('pause');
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
      $('slideshow-pause').textContent = state.photos.slideshowPaused ? t('resume') : t('pause');
    };
    $('slideshow-close').onclick = closeSlideshow;
    ensureFocus();
  }

  function applyStageImage(backdropEl, imgEl, url) {
    const raw = String(url ?? '').trim();
    if (!raw || !(raw.startsWith('/') || /^https?:\/\//i.test(raw)) || !imgEl) return;
    if (backdropEl) {
      backdropEl.style.backgroundImage = cssUrl(raw);
      backdropEl.classList.remove('hidden');
    }
    imgEl.classList.remove('hidden');
    if (imgEl.dataset.src === raw) return;
    imgEl.dataset.src = raw;
    imgEl.style.opacity = '0';
    let done = false;
    const reveal = () => {
      if (done) return;
      done = true;
      imgEl.style.opacity = '1';
    };
    imgEl.onload = reveal;
    imgEl.onerror = reveal;
    imgEl.src = raw;
    if (imgEl.complete && imgEl.naturalWidth > 0) reveal();
    else setTimeout(reveal, 700);
  }

  function drawSlideshowFrame() {
    const item = state.photos.slideshowItems[state.photos.slideshowIdx];
    if (!item) return;
    applyStageImage($('slideshow-backdrop'), $('slideshow-img'), item.preview_url);
    $('slideshow-date').textContent = item.date || t('photos.memory');
    $('slideshow-location').textContent = item.location || item.description || `${state.photos.slideshowIdx + 1} / ${state.photos.slideshowItems.length}`;
  }

  function closeSlideshow() {
    if (state.photos.slideshowTimer) clearInterval(state.photos.slideshowTimer);
    $('slideshow-overlay').classList.add('hidden');
    restoreViewFocus();
  }

  // ---------------------------------------------------------------------------
  // View 4B: Game Streaming
  // ---------------------------------------------------------------------------
  async function renderGaming(refresh = true) {
    const cfg = state.config.gaming;
    if (refresh) {
      try {
        state.gaming.status = await apiGet('/api/gaming/status');
      } catch (error) {
        state.gaming.status = { error: error.message };
      }
    }
    const st = state.gaming.status || {};
    const title = cfg.title || t('gaming.title');
    const status = st.api_ready ? t('gaming.ready') : st.running ? t('gaming.starting') : t('gaming.standby');
    $('view-gaming').innerHTML = `
      <div class="glass-card" style="padding:40px; display:flex; flex-direction:column; gap:18px; align-items:flex-start;">
        <span class="badge-glass accent">${st.error ? t('gaming.unavailable') : status}</span>
        <h1 class="hero-title">${esc(title)}</h1>
        ${cfg.subtitle ? `<div class="glass-card-sub">${esc(cfg.subtitle)}</div>` : ''}
        ${cfg.description ? `<p class="hero-overview">${esc(cfg.description)}</p>` : ''}
        <div class="toolbar" style="margin-top:8px;">
          <button class="glass-btn primary" data-focus id="kyber-launch-btn" ${state.gaming.busy ? 'disabled' : ''}>
            ${state.gaming.busy ? ico('loader', 'ico-sm ico-spin') + ' ' + t('gaming.starting') : ico('gamepad', 'ico-sm') + ' ' + t('gaming.launch')}
          </button>
          ${cfg.has_container_control && st.running ? `<button class="glass-btn" data-focus id="kyber-stop-btn" ${state.gaming.busy ? 'disabled' : ''}>${ico('stop', 'ico-sm')} ${t('gaming.stop')}</button>` : ''}
          <button class="glass-btn teal" data-focus id="kyber-refresh-btn">${ico('refresh', 'ico-sm')} ${t('refresh')}</button>
        </div>
      </div>
      <div class="grid-3">
        ${(cfg.cards || []).map((card) => `<div class="glass-card">
          <div class="cc-section-title">${esc(card.kicker)}</div>
          <div class="glass-card-title" style="margin-top:8px;">${esc(card.title)}</div>
          <div class="glass-card-sub">${esc(card.text)}</div>
        </div>`).join('')}
      </div>
    `;
    const command = async (action, message) => {
      if (state.gaming.busy) return;
      state.gaming.busy = true;
      renderGaming(false);
      try {
        await apiPost(`/api/gaming/${action}`, {});
        showToast(title, message, 'teal', 4);
      } catch (error) {
        showToast(title, error.message, 'red', 5);
      } finally {
        state.gaming.busy = false;
        renderGaming();
      }
    };
    $('kyber-launch-btn').onclick = () => command('launch', t('gaming.opening'));
    if ($('kyber-stop-btn')) $('kyber-stop-btn').onclick = () => command('stop', t('gaming.stopped'));
    $('kyber-refresh-btn').onclick = () => renderGaming();
    if (state.tab === 'gaming') ensureFocus();
  }

  function discoverEntities(domain, predicate = () => true) {
    if (!modules().home_assistant) return [];
    return Object.keys(state.ha).filter((id) => id.startsWith(`${domain}.`) && allowedEntity(id) && predicate(id));
  }

  function configuredEntities(key, domain, limit, icon) {
    const configured = haConfig()[key] || [];
    if (configured.length) return configured.filter(({ entity_id }) => allowedEntity(entity_id));
    return discoverEntities(domain).slice(0, limit).map((entity_id) => ({ entity_id, icon }));
  }

  function entityLabel(item) {
    return item.label || haAttr(item.entity_id, 'friendly_name', item.entity_id);
  }

  function getClimate() {
    const cfg = haConfig().climate || {};
    const fields = ['temperature_entity', 'humidity_entity', 'weather_entity', 'comfort_entity'];
    if (fields.some((key) => cfg[key])) return cfg;
    return {
      label: cfg.label,
      weather_entity: discoverEntities('weather')[0],
      temperature_entity: discoverEntities('sensor', (id) => haAttr(id, 'device_class') === 'temperature')[0],
      humidity_entity: discoverEntities('sensor', (id) => haAttr(id, 'device_class') === 'humidity')[0],
    };
  }

  function climateReadings(climate) {
    const temp = haState(climate.temperature_entity, '');
    const humidity = haState(climate.humidity_entity, '');
    const weather = haAttr(climate.weather_entity, 'temperature');
    const condition = haState(climate.weather_entity, '');
    const conditionKey = `weather.${condition}`;
    const translatedCondition = t(conditionKey);
    return [
      temp && t('ha.indoor', { value: temp, unit: haAttr(climate.temperature_entity, 'unit_of_measurement', '°C') }),
      humidity && `${humidity}${haAttr(climate.humidity_entity, 'unit_of_measurement', '%')}`,
      weather != null && t('ha.outdoor', { value: weather, unit: haAttr(climate.weather_entity, 'temperature_unit', '°C') }),
      translatedCondition === conditionKey ? condition : translatedCondition,
    ].filter(Boolean);
  }

  function ambilightEntity() {
    const configured = haConfig().ambilight_entity;
    if (configured) return allowedEntity(configured) ? configured : '';
    return discoverEntities('light', (id) => {
      const modes = haAttr(id, 'supported_color_modes', []);
      return ['rgb', 'rgbw', 'rgbww', 'hs', 'xy'].some((mode) => modes.includes(mode)) || Array.isArray(haAttr(id, 'rgb_color'));
    })[0];
  }

  function actionButtons(root) {
    const callbacks = new Map();
    const previous = root.contains(state.focusedEl) ? state.focusedEl : null;
    return {
      button(key, label, icon, action, tone = '') {
        callbacks.set(key, action);
        const color = ['primary', 'teal', 'purple', 'active'].includes(tone) ? tone : '';
        return `<button class="glass-btn sm ${color}" data-focus data-action="${esc(key)}">${icon ? ico(icon, 'ico-sm') : ''} ${esc(label)}</button>`;
      },
      bind() {
        root.querySelectorAll('[data-action]').forEach((button) => {
          button.onclick = callbacks.get(button.dataset.action);
          if (previous?.dataset.action === button.dataset.action && (getFocusScope() === root || getFocusScope() === document)) setFocus(button);
        });
        if (previous?.id && root.contains($(previous.id)) && (getFocusScope() === root || getFocusScope() === document)) setFocus($(previous.id));
      },
    };
  }

  function lightButtons(button, compact = false) {
    return configuredEntities('lights', 'light', 6, 'lightbulb').map((light) => {
      const id = light.entity_id;
      const on = haState(id) === 'on';
      const brightness = haAttr(id, 'brightness');
      const status = on && brightness != null ? `${Math.round(brightness / 255 * 100)}%` : on ? t('on') : t('off');
      const label = compact ? entityLabel(light) : `${entityLabel(light)} · ${status}`;
      const toggle = button(`light:${id}`, label, light.icon || 'lightbulb', () => haAction(id, 'toggle'), on ? 'primary' : '');
      const presets = (light.presets || []).filter((pct) => Number.isFinite(pct) && pct > 0 && pct <= 100);
      return compact ? toggle : `${toggle}${presets.map((pct) => button(`${id}:${pct}`, `${pct}%`, '', () =>
        haAction(id, 'turn_on', { brightness_pct: pct, transition: 1 }))).join('')}`;
    }).join('');
  }

  function modeButtons(button) {
    const modes = haConfig().modes || {};
    const id = modes.entity_id;
    return (modes.options || []).map((mode, index) => {
      if (mode.script ? blocked(mode.script) : !allowedEntity(id) || !mode.option) return '';
      return button(`mode:${index}`, mode.label || mode.option || mode.script, '', () =>
        mode.script ? runScript(mode.script) : haAction(id, 'select_option', { option: mode.option }),
      mode.option && mode.option === haState(id) ? 'primary' : '');
    }).join('');
  }

  function renderMaison() {
    const cfg = haConfig();
    const root = $('view-maison');
    const { button, bind } = actionButtons(root);
    const toolbar = (buttons) => buttons ? `<div class="toolbar" style="margin-top:14px;">${buttons}</div>` : '';
    const card = (kicker, title = '', subtitle = '', content = '') => `<div class="glass-card">
      ${kicker ? `<div class="cc-section-title">${esc(kicker)}</div>` : ''}
      ${title ? `<div class="glass-card-title" style="margin-top:8px;">${esc(title)}</div>` : ''}
      ${subtitle ? `<div class="glass-card-sub" style="margin-top:8px;">${esc(subtitle)}</div>` : ''}
      ${content}
    </div>`;
    const lights = lightButtons(button);
    const modes = modeButtons(button);
    const mode = haState(cfg.modes?.entity_id, '');
    const climate = getClimate();
    const comfort = haState(climate.comfort_entity, '');
    const advice = haAttr(climate.comfort_entity, climate.comfort_advice_attr, '');
    const scenes = configuredEntities('scenes', 'scene', 10, 'film').map((scene) =>
      button(`scene:${scene.entity_id}`, entityLabel(scene), scene.icon || 'film', () => haAction(scene.entity_id, 'turn_on'))).join('');
    const toggles = (cfg.toggles || []).filter(({ entity_id }) => allowedEntity(entity_id)).map((toggle) => {
      const on = haState(toggle.entity_id) === 'on';
      const label = on ? toggle.on_label : toggle.off_label;
      return button(`toggle:${toggle.entity_id}`, label || `${entityLabel(toggle)} · ${on ? t('on') : t('off')}`, toggle.icon || 'shield',
        () => haAction(toggle.entity_id, 'toggle'), on ? 'teal' : '');
    }).join('');
    const scripts = (cfg.scripts || []).filter(({ entity_id, data }) => allowedEntity(entity_id) && !blocked(data)).map((script) =>
      button(`script:${script.entity_id}`, entityLabel(script), script.icon || 'sparkles', () => runScript(script.entity_id, script.data), script.tone)).join('');
    const statusCards = (cfg.status_cards || []).map((status) => {
      const expand = (value) => String(value || '').replace(/\{([\w.]+)\}/g, (_, key) => haState(status.entities?.[key] || key));
      return card(expand(status.kicker), expand(status.title_template), expand(status.subtitle_template),
        status.metric ? `<div class="glass-card-sub">${esc(expand(status.metric))}</div>` : '');
    });
    const br = cfg.briefing || {};
    const agenda = [
      ['calendar', haState(br.next_event_entity, '')],
      ['alarm', haState(br.next_alarm_entity, '')],
    ].filter(([, value]) => value).map(([icon, value]) => `<span class="inline-meta">${ico(icon, 'ico-sm')} ${esc(value)}</span>`).join(' · ');
    const refresh = br.refresh_script && !blocked(br.refresh_script)
      ? button('briefing', t('ha.refreshBriefing'), 'refresh', () => runScript(br.refresh_script), 'teal') : '';
    const assistant = cfg.assistant || {};
    const prompts = (assistant.quick_prompts || []).filter(({ prompt }) => prompt && !blocked(prompt)).map((prompt, index) =>
      button(`ask:${index}`, prompt.label || prompt.prompt, prompt.icon || 'bot', () =>
        apiPost('/api/ha/ask', { text: prompt.prompt }).catch((error) => showToast(t('ha.assistant'), error.message, 'red')))).join('');
    const climateText = [...climateReadings(climate), comfort].filter(Boolean).join(' · ');
    const cards = [
      lights && card(t('ha.lights'), '', '', toolbar(lights)),
      [climate.temperature_entity, climate.humidity_entity, climate.weather_entity, climate.comfort_entity].some(allowedEntity) &&
        card(climate.label || t('ha.climate'), climateText || '—', advice),
      (modes || allowedEntity(cfg.modes?.entity_id)) && card(cfg.modes.label || t('ha.modes'), mode, '', toolbar(modes)),
      scenes && card(t('ha.scenes'), '', '', toolbar(scenes)),
      toggles && card(t('ha.toggles'), '', '', toolbar(toggles)),
      scripts && card(t('ha.scripts'), '', '', toolbar(scripts)),
      ...statusCards,
      (refresh || [br.entity_id, br.next_event_entity, br.next_alarm_entity].some(allowedEntity)) &&
        card(t('ha.briefing'), haState(br.entity_id, ''), haAttr(br.entity_id, br.summary_attr, ''), toolbar(agenda) + toolbar(refresh)),
      modules().ai_assistant && card(assistant.title || t('ha.assistant'), '', assistant.subtitle, toolbar(prompts)),
    ].filter(Boolean);
    const connected = state.tv.ha_connected && state.ws?.readyState === WebSocket.OPEN;
    root.innerHTML = `<div class="grid-3">${cards.join('') || card(t('ha.title'),
      connected ? t('ha.connected') : t('ha.disconnected'), connected ? t('ha.empty') : t('ha.waiting'))}</div>`;
    bind();
    if (getFocusScope() === document && state.tab === 'maison') ensureFocus();
  }

  const cameraTitle = () => state.config.camera.title || t('nav.camera');
  const cameraStream = '/api/camera/stream';

  function cameraPrivacyEntity() {
    const id = state.config.camera.privacy_entity;
    return modules().camera && modules().home_assistant && allowedEntity(id) ? id : '';
  }

  function cameraPrivacyOn() {
    const id = state.config.camera.privacy_entity;
    return Boolean(id && (blocked(id) || haState(id) === 'on'));
  }

  function renderCamera() {
    const root = $('view-camera');
    const privacyOn = cameraPrivacyOn();
    const privacyEntity = cameraPrivacyEntity();
    const sensors = state.config.camera.sensors || {};
    const existing = root.querySelector('.camera-feed-box img');
    const metric = (key, label) => allowedEntity(sensors[key])
      ? `<div class="glass-card-sub">${t(label)} <strong>${esc(haState(sensors[key]))}</strong></div>` : '';
    root.innerHTML = `
      <div class="camera-view-grid">
        <div class="camera-feed-box">
          ${privacyOn ? `
            <div style="text-align:center; padding:40px;">
              <div>${ico('eye-off', 'ico-xl')}</div>
              <div class="glass-card-title" style="margin-top:12px;">${t('camera.privacyOn')}</div>
              <div class="glass-card-sub">${t('camera.privateFeed')}</div>
              ${privacyEntity ? `<button class="glass-btn primary" data-focus id="cam-disable-priv" style="margin-top:18px;">${t('camera.disablePrivacy')}</button>` : ''}
            </div>
          ` : ''}
        </div>
        <div class="glass-card" style="display:flex; flex-direction:column; gap:16px;">
          <div class="glass-card-title">${esc(cameraTitle())}</div>
          ${metric('person_count', 'camera.people')}
          ${metric('last_face', 'camera.face')}
          ${metric('acoustic', 'camera.sound')}
          ${allowedEntity(sensors.description) ? `<div class="glass-card-sub">${esc(haAttr(sensors.description, sensors.description_attr, haState(sensors.description)))}</div>` : ''}
          <div class="toolbar">
            ${!privacyOn ? `<button class="glass-btn primary" data-focus id="cam-open-pip">${ico('pip', 'ico-sm')} ${t('camera.openPip')}</button>` : ''}
            ${privacyEntity && !privacyOn ? `<button class="glass-btn" data-focus id="cam-toggle-priv">${ico('eye-off', 'ico-sm')} ${t('camera.privacy')}</button>` : ''}
          </div>
        </div>
      </div>
    `;
    if (!privacyOn) {
      const image = existing || document.createElement('img');
      image.alt = cameraTitle();
      if (!existing) image.src = cameraStream;
      root.querySelector('.camera-feed-box').appendChild(image);
    }
    if ($('cam-disable-priv')) $('cam-disable-priv').onclick = () => haAction(privacyEntity, 'turn_off');
    if ($('cam-open-pip')) $('cam-open-pip').onclick = () => togglePip(true, 25);
    if ($('cam-toggle-priv')) $('cam-toggle-priv').onclick = () => haAction(privacyEntity, 'toggle');
    if (state.tab === 'camera' && getFocusScope() === document) ensureFocus();
  }

  function youtubeCategories() {
    return [...(state.config.youtube.categories || []).filter(({ id }) => id && id !== 'history'),
      { id: 'history', label: t('history') }];
  }

  async function loadYoutubeItems() {
    const yt = state.youtube;
    const request = ++yt.request;
    const categories = youtubeCategories();
    if (!categories.some(({ id }) => id === yt.category)) yt.category = categories[0].id;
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
    showToast(t('youtube.loadingVideo'), t('youtube.preparing'), 'blue', 3);
    try {
      const video = await apiPost('/api/youtube/resolve', { url });
      if (request !== state.player.request) return;
      playWebVideo(video);
      if (state.tab === 'youtube' && state.youtube.category === 'history' && !state.youtube.searchTerm) {
        loadYoutubeItems();
      }
    } catch (err) {
      if (request === state.player.request) showToast(t('player.failed'), err.message, 'red', 5);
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
        <input id="yt-search-input" class="search-input" data-focus type="text" placeholder="${t('youtube.search')}" value="${esc(yt.query)}" />
        <button id="yt-go-btn" class="glass-btn primary" data-focus>${ico('search', 'ico-sm')} ${t('youtube.searchPlay')}</button>
        <button id="yt-kbd-btn" class="glass-btn" data-focus>${ico('keyboard', 'ico-sm')} ${t('keyboard.title')}</button>
      </div>
      <div class="yt-cat-bar" aria-label="${t('youtube.categories')}">
        ${youtubeCategories().map(({ id, label }) => {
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
            <div class="poster-title">${esc(it.title || t('youtube.video'))}</div>
            <div class="poster-meta">${esc(it.channel)}</div>
          </button>`;
        }).join('') || `<div class="glass-card" style="grid-column:1/-1;" role="status">${yt.loading
          ? `${ico('loader', 'ico-sm ico-spin')} ${t('youtube.loading')}`
          : yt.error ? `${t('youtube.unavailable')} · ${esc(yt.error)} <button id="yt-reload" class="glass-btn sm" data-focus>${t('retry')}</button>`
            : yt.category === 'history' && !yt.searchTerm ? t('youtube.emptyHistory') : t('youtube.noVideos')}</div>`}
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
    if (!enabledTab(target) || state.keyboard?.target === target) return;
    closeAllModals();
    if (state.tab !== target) switchTab(target);

    document.activeElement?.blur();
    state.keyboard = { target, value: state[target].query };
    const title = target === 'youtube' ? t('youtube.searchTitle') : t('cinema.searchTitle');
    const keys = (state.config.app.keyboard_layout || 'qwerty').toLowerCase() === 'azerty'
      ? '1234567890AZERTYUIOPQSDFGHJKLMWXCVBNÉÈÀÇ' : '1234567890QWERTYUIOPASDFGHJKLZXCVBNM';
    overlay.innerHTML = `
      <div class="kbd-panel" role="dialog" aria-modal="true" aria-labelledby="kbd-title">
        <div class="kbd-header"><h2 id="kbd-title" class="kbd-title">${esc(title)}</h2></div>
        <div id="kbd-preview" class="kbd-display" aria-live="polite" style="white-space:pre;"></div>
        <div class="kbd-grid">
          ${Array.from(keys, (key) => `<button class="kbd-key" data-focus data-kbd-key="${esc(key.toLowerCase())}">${esc(key)}</button>`).join('')}
        </div>
        <div class="kbd-row">
          <button id="kbd-space" class="kbd-key action" data-focus>${t('space')}</button>
          <button id="kbd-delete" class="kbd-key action" data-focus>${t('backspace')}</button>
          <button id="kbd-clear" class="kbd-key action" data-focus>${ico('trash', 'ico-sm')} ${t('clear')}</button>
          <button id="kbd-submit" class="kbd-key primary" data-focus>${ico('search', 'ico-sm')} ${t('search')}</button>
          <button id="kbd-close" class="kbd-key action" data-focus>${ico('x', 'ico-sm')} ${t('close')}</button>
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
    preview.textContent = value || t('keyboard.input');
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
    const service = state.config.airplay.service_name || document.title;
    $('view-airplay').innerHTML = `
      <div class="glass-card" style="padding:44px; display:flex; flex-direction:column; gap:20px; align-items:flex-start;">
        <span class="badge-glass accent">${esc(ap.connected ? t('airplay.connected', { name: ap.client_name || service }) : t('airplay.ready'))}</span>
        <h1 class="hero-title">${t('airplay.title')}</h1>
        <p class="hero-overview">${t('airplay.description')}</p>
        <div class="grid-3" style="width:100%; margin-top:12px;">
          <div class="cc-section">
            <div class="cc-section-title">${t('airplay.network')}</div>
            <div class="glass-card-sub">${t('airplay.sameNetwork')}</div>
          </div>
          <div class="cc-section">
            <div class="cc-section-title">${t('controlCenter')}</div>
            <div class="glass-card-sub">${t('airplay.mirroring')}</div>
          </div>
          <div class="cc-section">
            <div class="cc-section-title">${esc(service)}</div>
            <div class="glass-card-sub">${t('airplay.select')}</div>
          </div>
        </div>
      </div>
    `;
  }

  // ---------------------------------------------------------------------------
  // Control Center Right Drawer
  // ---------------------------------------------------------------------------
  let controlRequest = Promise.resolve();

  function queuePanelAction(action) {
    controlRequest = controlRequest.then(action).catch((err) => {
      showToast(t('controlCenter'), err.message, 'red', 4);
    });
    return controlRequest;
  }

  function postPanelAction(path, body) {
    return queuePanelAction(async () => {
      const result = await apiPost(path, body);
      if (result.ok === false) throw new Error(result.error || t('controlCenter'));
      if (path === '/api/tv/settings') applyTvState(result);
    });
  }

  function toggleControlCenter(force = null) {
    const open = force !== null ? force : !state.ccOpen;
    if (open === state.ccOpen) return;
    state.ccOpen = open;
    const cc = $('control-center');
    cc.classList.toggle('hidden', !open);
    if (open) {
      state.ccReturnFocus = state.focusedEl;
      renderControlCenter();
      cc.scrollTop = 0;
      setFocus($('cc-mute'));
    } else {
      const previous = state.ccReturnFocus;
      state.ccReturnFocus = null;
      if (getFocusableList().includes(previous)) setFocus(previous);
      else ensureFocus();
    }
  }

  $('control-center').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-focus]');
    if (button && !button.disabled) setFocus(button, false);
  }, { capture: true });

  function renderControlCenter() {
    const cc = $('control-center');
    const sinks = state.tv.audio_sinks || [];
    const { button, bind } = actionButtons(cc);
    const lights = lightButtons(button, true);
    const modes = modeButtons(button);
    const mode = haState(haConfig().modes?.entity_id, '');
    const ambilight = ambilightEntity();
    const privacyEntity = cameraPrivacyEntity();
    const privacyOn = cameraPrivacyOn();
    const saverModes = screensaverModes();

    const markup = `
      <div style="display:flex; justify-content:space-between; align-items:center;">
        <div style="font-size:22px; font-weight:800;">${t('controlCenter')}</div>
        <div style="display:flex; gap:8px;">
          <button class="glass-btn sm" data-focus id="cc-sleep-tv">${ico('power', 'ico-sm')} ${t('standby')}</button>
          <button class="glass-btn sm" data-focus id="cc-close" aria-label="${t('close')}">${ico('x', 'ico-sm')}</button>
        </div>
      </div>

      <div class="cc-section">
        <div class="cc-section-title">${t('audio')} · ${esc(audioLabel())} (${state.tv.muted ? t('muted') : `${esc(state.tv.volume ?? 60)}%`})</div>
        <div class="cc-chip-grid">
          <button class="glass-btn sm" data-focus id="cc-vol-down">${ico('volume-1', 'ico-sm')} -5%</button>
          <button class="glass-btn sm" data-focus id="cc-mute">${state.tv.muted ? `${ico('volume-2', 'ico-sm')} ${t('unmute')}` : `${ico('volume-x', 'ico-sm')} ${t('muted')}`}</button>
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

      ${mode || modes || lights || ambilight ? `<div class="cc-section">
        <div class="cc-section-title">${t('nav.maison')}${mode ? ` · ${esc(mode)}` : ''}</div>
        ${modes ? `<div class="cc-chip-grid">${modes}</div>` : ''}
        ${lights || ambilight ? `<div class="cc-chip-grid">
          ${lights}
          ${ambilight ? `<button class="glass-btn sm ${state.tv.ambilight_hue ? 'purple' : ''}" data-focus id="cc-ambilight">${ico('palette', 'ico-sm')} Ambilight · ${t(state.tv.ambilight_hue ? 'on' : 'off')}</button>` : ''}
        </div>` : ''}
        ${ambilight && state.tv.ambilight_hue ? `<div class="cc-chip-grid" style="margin-top:8px;">
          ${['cinema', 'vivid', 'gaming'].map((pr) => `
            <button class="glass-btn sm ${(state.tv.ambilight_profile || 'vivid') === pr ? 'purple' : ''}" data-focus data-amb-profile="${pr}">${t(`ambilight.${pr}`)}</button>
          `).join('')}
        </div>` : ''}
      </div>` : ''}

      ${modules().camera ? `<div class="cc-section">
        <div class="cc-section-title">${esc(cameraTitle())}</div>
        <div class="cc-chip-grid">
          <button class="glass-btn sm ${state.tv.pip_active ? 'primary' : ''}" data-focus id="cc-pip" ${privacyOn ? 'disabled' : ''}>${ico('pip', 'ico-sm')} ${t('camera.pip')}</button>
          ${privacyEntity ? `<button class="glass-btn sm ${privacyOn ? 'active' : ''}" data-focus id="cc-privacy">${ico(privacyOn ? 'eye-off' : 'eye', 'ico-sm')} ${t(privacyOn ? 'camera.privacyOn' : 'camera.privacyOff')}</button>` : ''}
        </div>
      </div>` : ''}

      ${modules().airplay ? `<div class="cc-section">
        <button class="glass-btn sm" data-focus id="cc-airplay">${ico('airplay', 'ico-sm')} AirPlay</button>
      </div>` : ''}
      ${modules().airplay || modules().gaming || modules().immich_kiosk ? `<div class="cc-section">
        <button class="glass-btn sm" data-focus id="cc-close-extra">${ico('layout', 'ico-sm')} ${t('backToHub', { name: esc(document.title) })}</button>
      </div>` : ''}

      <div class="cc-section">
        <div class="cc-section-title">${t('sleep.timer')} ${state.tv.sleep_timer_minutes ? `(${esc(state.tv.sleep_timer_minutes)}m)` : ''}</div>
        <div class="cc-chip-grid">
          ${[0, 15, 30, 45, 60].map((m) => `
            <button class="glass-btn sm ${state.tv.sleep_timer_minutes === m && !state.tv.sleep_at_end_of_episode ? 'primary' : ''}" data-focus data-sleep="${m}">${m === 0 ? t('off') : `${m} min`}</button>
          `).join('')}
          <button class="glass-btn sm ${state.tv.sleep_at_end_of_episode ? 'primary' : ''}" data-focus id="cc-sleep-ep">${t('sleep.endEpisode')}</button>
        </div>
      </div>

      <div class="cc-section">
        <div class="cc-section-title">${t('saver.title')} · ${t(`saver.${selectedSaverMode()}`)}</div>
        <div class="cc-chip-grid">
          ${saverModes.map((m) => `
            <button class="glass-btn sm ${selectedSaverMode() === m ? 'teal' : ''}" data-focus data-ss-mode="${m}">${t(`saver.${m}`)}</button>
          `).join('')}
          <button class="glass-btn sm primary" data-focus id="cc-launch-ss">${ico('sparkles', 'ico-sm')} ${t('launchNow')}</button>
        </div>
      </div>
    `;

    if (markup === state.ccMarkup) return;
    const previous = cc.contains(state.focusedEl) ? state.focusedEl : null;
    const key = focusKey(previous);
    const scrollTop = cc.scrollTop;
    cc.innerHTML = markup;
    state.ccMarkup = markup;
    cc.scrollTop = scrollTop;

    $('cc-close').onclick = () => toggleControlCenter(false);
    $('cc-sleep-tv').onclick = () => { toggleControlCenter(false); postPanelAction('/api/tv/power', { on: false }); };
    $('cc-vol-down').onclick = () => postPanelAction('/api/audio/volume', { delta: -5 });
    $('cc-vol-up').onclick = () => postPanelAction('/api/audio/volume', { delta: 5 });
    $('cc-mute').onclick = () => postPanelAction('/api/audio/mute', {});
    cc.querySelectorAll('[data-sink]').forEach((b) => {
      b.onclick = () => postPanelAction('/api/audio/sink', { sink: b.dataset.sink });
    });
    bind();
    if ($('cc-ambilight')) $('cc-ambilight').onclick = () => queuePanelAction(async () => {
      const next = !state.tv.ambilight_hue;
      applyTvState(await apiPost('/api/tv/settings', { ambilight_hue: next }));
      const enabled = state.tv.ambilight_hue;
      if (enabled && state.player.open && !$('tv-video').paused) startAmbilightLoop($('tv-video'));
      else if (enabled && state.screensaver.active && selectedSaverMode() === 'fireplace' && $('screensaver-canvas')) startAmbilightLoop($('screensaver-canvas'));
      else if (!enabled) stopAmbilightLoop(true);
    });
    cc.querySelectorAll('[data-amb-profile]').forEach((b) => {
      b.onclick = () => postPanelAction('/api/tv/settings', { ambilight_profile: b.dataset.ambProfile });
    });
    if ($('cc-pip')) $('cc-pip').onclick = () => togglePip(!overlayVisible('pip-overlay'), 20);
    if ($('cc-privacy')) $('cc-privacy').onclick = () => haAction(privacyEntity, 'toggle');
    if ($('cc-airplay')) $('cc-airplay').onclick = () => { toggleControlCenter(false); switchTab('airplay'); };
    if ($('cc-close-extra')) $('cc-close-extra').onclick = () => apiPost('/api/tv/command', { command: 'close_extra_window' });
    cc.querySelectorAll('[data-sleep]').forEach((b) => {
      b.onclick = () => postPanelAction('/api/tv/sleep_timer', { minutes: Number(b.dataset.sleep), end_of_episode: false });
    });
    $('cc-sleep-ep').onclick = () => postPanelAction('/api/tv/sleep_timer', { minutes: 0, end_of_episode: true });
    cc.querySelectorAll('[data-ss-mode]').forEach((b) => {
      b.onclick = () => postPanelAction('/api/tv/settings', { screensaver_mode: saverValues[b.dataset.ssMode] });
    });
    $('cc-launch-ss').onclick = () => queuePanelAction(() => {
      toggleControlCenter(false);
      startScreensaver();
    });

    if (previous && getFocusScope() === cc) {
      const candidates = getFocusableList();
      const replacement = key && candidates.find((el) => focusKey(el) === key);
      const related = previous.dataset.ambProfile ? $('cc-ambilight') : previous.id === 'cc-pip' ? $('cc-privacy') : null;
      if (replacement) setFocus(replacement, false);
      else setFocus(candidates.includes(related) ? related : $('cc-mute'));
    }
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

  function togglePip(show, duration = 18) {
    if (!modules().camera) return;
    if (show && cameraPrivacyOn()) {
      showToast(t('camera.privacyOn'), t('camera.privateFeed'), 'amber', 4);
      return;
    }
    const box = $('pip-overlay');
    if (state.pipTimer) clearTimeout(state.pipTimer);
    if (!show) {
      box.classList.add('hidden');
      $('pip-img').removeAttribute('src');
      pushTvState({ pip_active: false });
      return;
    }
    $('pip-title').textContent = cameraTitle();
    $('pip-img').alt = cameraTitle();
    $('pip-img').src = cameraStream;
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
    $('volume-hud-val').textContent = muted ? t('muted') : `${vol}%`;
    $('volume-hud').classList.remove('hidden');
    if (state.volTimer) clearTimeout(state.volTimer);
    state.volTimer = setTimeout(() => $('volume-hud').classList.add('hidden'), 2200);
  }

  function showAiOverlay(phase, query, reply) {
    const box = $('ai-overlay');
    $('ai-query').textContent = query ? `« ${query} »` : t('ha.assistant');
    $('ai-reply').textContent = phase === 'thinking' ? t('thinking') : (reply || '');
    box.classList.remove('hidden');
    if (state.aiTimer) clearTimeout(state.aiTimer);
    if (phase !== 'thinking') {
      state.aiTimer = setTimeout(() => box.classList.add('hidden'), 9500);
    }
  }

  const saverValues = {
    memories: 'Immich Memories',
    cinema: 'Cinema Posters',
    clock: 'Ambient Clock',
    fireplace: 'Fireplace',
  };
  const legacySaverValues = {
    memories: 'Souvenirs Immich',
    cinema: 'Affiches Cinéma',
    clock: 'Horloge Ambiante',
    fireplace: 'Cheminée',
  };

  function screensaverModes() {
    return [...(modules().photos ? ['memories'] : []), ...(modules().jellyfin ? ['cinema'] : []), 'clock', 'fireplace'];
  }

  function selectedSaverMode(value = state.tv.screensaver_mode) {
    const modes = screensaverModes();
    return modes.find((mode) => mode === value || saverValues[mode] === value || legacySaverValues[mode] === value) || modes[0];
  }

  function stopFireplaceRenderer() {
    if (state.screensaver.rafId) {
      cancelAnimationFrame(state.screensaver.rafId);
      state.screensaver.rafId = 0;
    }
    const canvas = $('screensaver-canvas');
    if (canvas) {
      canvas.classList.add('hidden');
      const ctx = canvas.getContext('2d');
      if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    const video = $('screensaver-video');
    if (video) {
      video.pause();
      video.removeAttribute('src');
      video.load();
      video.classList.add('hidden');
    }
  }

  function startFireplaceRenderer() {
    const videoUrl = state.config?.screensaver?.fireplace_video_url;
    const video = $('screensaver-video');
    if (videoUrl && video) {
      video.src = videoUrl;
      video.classList.remove('hidden');
      video.play().catch(() => {});
      return;
    }
    const canvas = $('screensaver-canvas');
    if (!canvas) return;
    canvas.classList.remove('hidden');
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = (canvas.width = Math.min(window.innerWidth || 1920, 1280));
    const h = (canvas.height = Math.min(window.innerHeight || 1080, 720));
    const cx = w * 0.52;
    const baseY = h * 0.88;

    const flames = Array.from({ length: 42 }, (_, i) => ({
      x: cx + ((i / 41) - 0.5) * (w * 0.38),
      baseW: 26 + (i % 5) * 9,
      height: 120 + (i % 7) * 28,
      speed: 1.8 + (i % 4) * 0.45,
      phase: i * 0.65,
      layer: i % 3,
    }));

    const sparks = Array.from({ length: 48 }, () => ({
      x: cx + (Math.random() - 0.5) * (w * 0.36),
      y: baseY - Math.random() * (h * 0.5),
      vx: (Math.random() - 0.5) * 0.7,
      vy: -(1.1 + Math.random() * 2.1),
      size: 1.2 + Math.random() * 2.2,
      life: Math.random(),
    }));

    const drawLogs = (pulse) => {
      ctx.save();
      ctx.lineCap = 'round';
      const logs = [
        [cx - w * 0.16, baseY + 18, cx + w * 0.12, baseY - 10, 26],
        [cx + w * 0.17, baseY + 20, cx - w * 0.10, baseY - 16, 24],
        [cx - w * 0.08, baseY + 28, cx + w * 0.08, baseY + 26, 22],
      ];
      for (const [x1, y1, x2, y2, lw] of logs) {
        ctx.strokeStyle = '#1d120c';
        ctx.lineWidth = lw;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        ctx.strokeStyle = `rgba(255, 98, 24, ${0.28 + pulse * 0.25})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(x1 + 12, y1 - lw * 0.35);
        ctx.lineTo(x2 - 12, y2 - lw * 0.35);
        ctx.stroke();
      }
      ctx.restore();
    };

    const renderFrame = (nowMs) => {
      if (!state.screensaver.active) return;
      const sec = nowMs * 0.001;
      const pulse = 0.5 + 0.5 * Math.sin(sec * 3.1);

      // Crisp dark hearth background
      ctx.fillStyle = '#070403';
      ctx.fillRect(0, 0, w, h);

      const hearthGlow = ctx.createRadialGradient(cx, baseY - 40, 20, cx, baseY - 40, w * 0.44);
      hearthGlow.addColorStop(0, `rgba(255, 118, 28, ${0.34 + pulse * 0.08})`);
      hearthGlow.addColorStop(0.45, 'rgba(154, 42, 10, 0.16)');
      hearthGlow.addColorStop(1, 'rgba(7, 4, 3, 0)');
      ctx.fillStyle = hearthGlow;
      ctx.fillRect(0, 0, w, h);

      // Ember bed
      const ember = ctx.createRadialGradient(cx, baseY + 12, 10, cx, baseY + 12, w * 0.24);
      ember.addColorStop(0, 'rgba(255, 184, 72, 0.92)');
      ember.addColorStop(0.5, 'rgba(234, 88, 12, 0.65)');
      ember.addColorStop(1, 'rgba(124, 24, 6, 0)');
      ctx.fillStyle = ember;
      ctx.beginPath();
      ctx.ellipse(cx, baseY + 16, w * 0.22, 34, 0, 0, Math.PI * 2);
      ctx.fill();

      drawLogs(pulse);

      // Sharp multi-layer flames
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const f of flames) {
        const sway = Math.sin(sec * f.speed + f.phase) * 14 + Math.cos(sec * 1.4 + f.phase) * 6;
        const fh = f.height * (0.82 + 0.24 * Math.sin(sec * (f.speed + 1.1) + f.phase));
        const fx = f.x + sway * 0.35;
        const fy = baseY + 8 + Math.sin(f.phase * 1.7) * 7;
        const hw = f.baseW * 0.56;

        const grad = ctx.createLinearGradient(fx, fy + 10, fx + sway, fy - fh);
        if (f.layer === 0) {
          grad.addColorStop(0, 'rgba(185, 28, 28, 0)');
          grad.addColorStop(0.18, 'rgba(220, 38, 38, 0.72)');
          grad.addColorStop(0.58, 'rgba(249, 115, 22, 0.52)');
          grad.addColorStop(1, 'rgba(249, 115, 22, 0)');
        } else if (f.layer === 1) {
          grad.addColorStop(0, 'rgba(234, 88, 12, 0)');
          grad.addColorStop(0.18, 'rgba(249, 115, 22, 0.78)');
          grad.addColorStop(0.6, 'rgba(251, 191, 36, 0.58)');
          grad.addColorStop(1, 'rgba(251, 191, 36, 0)');
        } else {
          grad.addColorStop(0, 'rgba(251, 191, 36, 0)');
          grad.addColorStop(0.16, 'rgba(254, 240, 138, 0.82)');
          grad.addColorStop(0.54, 'rgba(253, 186, 116, 0.5)');
          grad.addColorStop(1, 'rgba(251, 146, 60, 0)');
        }

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(fx, fy + 12);
        ctx.bezierCurveTo(fx - hw * 1.15, fy + 4, fx - hw * 0.6, fy - fh * 0.45, fx + sway, fy - fh);
        ctx.bezierCurveTo(fx + hw * 0.6, fy - fh * 0.45, fx + hw * 1.15, fy + 4, fx, fy + 12);
        ctx.closePath();
        ctx.fill();
      }

      // Crisp rising sparks
      for (const s of sparks) {
        s.x += s.vx + Math.sin(sec * 2.5 + s.y * 0.02) * 0.45;
        s.y += s.vy;
        s.life -= 0.008;
        if (s.life <= 0 || s.y < baseY - h * 0.62) {
          s.x = cx + (Math.random() - 0.5) * (w * 0.34);
          s.y = baseY - 10 - Math.random() * 24;
          s.life = 0.7 + Math.random() * 0.3;
        }
        ctx.fillStyle = `rgba(255, 214, 102, ${Math.max(0, s.life * 0.9)})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      state.screensaver.rafId = requestAnimationFrame(renderFrame);
    };

    state.screensaver.rafId = requestAnimationFrame(renderFrame);
  }

  async function startScreensaver(modeOverride = null) {
    const mode = selectedSaverMode(modeOverride || state.tv.screensaver_mode);
    const request = ++state.screensaver.request;
    const ss = $('screensaver-overlay');
    const bg = $('screensaver-bg');
    const ssBackdrop = $('screensaver-backdrop');
    const ssImg = $('screensaver-img');
    stopFireplaceRenderer();
    ss.classList.remove('is-fireplace');
    bg.classList.remove('screensaver-fireplace', 'hidden');
    bg.style.background = '';
    bg.style.backgroundImage = '';
    if (ssBackdrop) {
      ssBackdrop.classList.add('hidden');
      ssBackdrop.style.backgroundImage = '';
    }
    if (ssImg) {
      ssImg.classList.add('hidden');
      delete ssImg.dataset.src;
      ssImg.removeAttribute('src');
    }
    $('ss-caption').textContent = '';
    state.screensaver.active = true;
    ss.classList.remove('hidden');
    pushTvState({ screensaver_active: true });

    if (state.screensaver.timer) clearInterval(state.screensaver.timer);

    if (mode === 'fireplace') {
      ss.classList.add('is-fireplace');
      bg.classList.add('hidden');
      $('ss-caption').textContent = t('saver.fireplace');
      startFireplaceRenderer();
      if (state.tv.ambilight_hue && $('screensaver-canvas')) {
        startAmbilightLoop($('screensaver-canvas'));
      }
      return;
    }

    if (mode === 'clock') {
      bg.style.background = 'radial-gradient(ellipse at 70% 25%, rgba(45, 212, 191, 0.25), transparent 55%), radial-gradient(ellipse at 25% 80%, rgba(56, 189, 248, 0.2), transparent 55%), #060910';
      const br = haConfig().briefing || {};
      const evt = haState(br.next_event_entity, '');
      const alm = haState(br.next_alarm_entity, '');
      const parts = [];
      if (evt) parts.push(`<span class="inline-meta">${ico('calendar', 'ico-sm')} ${esc(evt)}</span>`);
      if (alm) parts.push(`<span class="inline-meta">${ico('alarm', 'ico-sm')} ${esc(alm)}</span>`);
      $('ss-caption').innerHTML = parts.join('<span>·</span>');
      return;
    }

    let slides = [];
    if (mode === 'cinema') {
      slides = (state.homeData?.hero || []).map((h) => ({
        url: h.backdrop_url,
        caption: `${h.name}${h.year ? ` (${h.year})` : ''}`,
      })).filter((s) => s.url);
    } else {
      try {
        const res = await apiGet('/api/immich/memories?size=24');
        slides = (res.assets || []).map((a) => ({
          url: a.preview_url,
          caption: [a.date, a.location].filter(Boolean).join(' · ') || t('photos.memory'),
        }));
      } catch (_) {}
    }
    if (!slides.length && state.homeData?.hero?.length) {
      slides = state.homeData.hero.map((h) => ({ url: h.backdrop_url, caption: h.name })).filter((s) => s.url);
    }

    if (!state.screensaver.active || request !== state.screensaver.request) return;
    bg.classList.add('hidden');
    state.screensaver.slides = slides;
    state.screensaver.slideIdx = 0;
    const drawSlide = () => {
      const s = state.screensaver.slides[state.screensaver.slideIdx];
      if (!s) return;
      applyStageImage(ssBackdrop, ssImg, s.url);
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
    state.screensaver.request += 1;
    state.screensaver.active = false;
    stopFireplaceRenderer();
    if (!state.player.open) stopAmbilightLoop(true);
    $('screensaver-overlay').classList.remove('is-fireplace');
    $('screensaver-bg').classList.remove('hidden');
    $('screensaver-backdrop')?.classList.add('hidden');
    $('screensaver-img')?.classList.add('hidden');
    if (state.screensaver.timer) clearInterval(state.screensaver.timer);
    $('screensaver-overlay').classList.add('hidden');
    pushTvState({ screensaver_active: false });
  }

  // Idle auto-screensaver watcher (5 minutes)
  setInterval(() => {
    if (
      state.config &&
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
  async function boot() {
    let cfg;
    try {
      cfg = await apiGet('/api/config');
    } catch (error) {
      cfg = {};
      showToast(t('configurationUnavailable'), error.message, 'red');
    }
    state.config = {
      ...cfg,
      app: cfg.app || {},
      modules: cfg.modules || {},
      cinema: cfg.cinema || {},
      youtube: cfg.youtube || {},
      gaming: cfg.gaming || {},
      camera: cfg.camera || {},
      airplay: cfg.airplay || {},
      music: cfg.music || {},
      home_assistant: cfg.home_assistant || {},
    };
    window.TV_I18N.setLang(cfg.app?.language);
    window.TV_I18N.applyDom(document);
    document.title = state.config.app.name || 'TV Hub';
    $('brand-name').textContent = document.title;
    applyNavigation();
    updateClock();
    updateTopbarStatus();
    setInterval(updateClock, 10000);
    initPlayerEvents();
    connectWS();
    renderHome();
    ensureFocus();
    loadHome();
    if (modules().iptv) {
      loadLiveChannels();
      loadLiveHealth();
    }
  }

  boot();
})();
