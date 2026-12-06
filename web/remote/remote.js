/* TV Hub — Obsidian & Platinum iOS Siri Remote PWA */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);

  const DEFAULT_CONFIG = {
    app: {
      name: 'TV Hub',
      language: 'en',
      keyboard_layout: 'qwerty',
      audio_hdmi_label: 'TV (HDMI)',
    },
    modules: {
      jellyfin: true,
      iptv: true,
      youtube: true,
      seerr: false,
      music: true,
      music_assistant: false,
      photos: false,
      immich_kiosk: false,
      gaming: false,
      camera: false,
      airplay: false,
      home_assistant: true,
      ai_recommender: false,
      ai_assistant: false,
    },
    cinema: {
      transcode_label: 'Jellyfin',
      seerr_url: '',
    },
    youtube: {
      categories: [],
    },
    gaming: {
      title: 'Game Streaming',
      has_container_control: false,
    },
    camera: {
      title: 'Camera',
      privacy_entity: '',
    },
    airplay: {
      service_name: 'TV Hub',
    },
    music: {
      music_assistant_url: '',
    },
    home_assistant: {
      blocked_entities: [],
      ambilight_entity: '',
      modes: {
        entity_id: '',
        label: 'Home Mode',
        options: [],
      },
      lights: [],
      scenes: [],
      toggles: [],
      scripts: [],
      assistant: {
        title: 'Home Assistant AI',
        subtitle: '',
        quick_prompts: [],
      },
    },
  };

  const LOCAL_I18N = {
    en: {
      'remote.title': 'Remote',
      'remote.tab_remote': 'Remote',
      'remote.tab_media': 'Media',
      'remote.tab_home': 'Home',
      'remote.tab_input': 'Keyboard & AI',
      'remote.keyboard': 'Keyboard',
      'remote.keyboard_ai': 'Keyboard & AI',
      'remote.connecting': 'Connecting…',
      'remote.reconnecting': 'Reconnecting…',
      'remote.standby': 'TV in standby',
      'remote.control_center': 'Control Center',
      'remote.power': 'Power',
      'remote.playback_position': 'Playback position',
      'remote.prev_channel': 'Previous channel',
      'remote.next_channel': 'Next channel',
      'remote.live_tv': 'Live TV',
      'remote.live': 'Live',
      'remote.home': 'Home',
      'remote.touch': 'Touch',
      'remote.touch_hint': 'Swipe · Tap OK · 2× Play/Pause',
      'remote.vol_rail_aria': 'Drag vertically to adjust volume',
      'remote.up': 'Up',
      'remote.down': 'Down',
      'remote.left': 'Left',
      'remote.right': 'Right',
      'remote.back': 'Back',
      'remote.home_hint': 'Tap: Home · Hold: Control Center',
      'remote.play': 'Play',
      'remote.pause': 'Pause',
      'remote.play_pause': 'Play / Pause',
      'remote.rewind_10': 'Rewind 10 seconds',
      'remote.forward_10': 'Forward 10 seconds',
      'remote.vol_down': 'Volume down',
      'remote.vol_up': 'Volume up',
      'remote.mute': 'Mute',
      'remote.muted': 'Muted',
      'remote.media': 'Media',
      'remote.refresh': 'Refresh',
      'remote.cinema': 'Cinema',
      'remote.radios': 'Radios',
      'remote.all': 'All',
      'remote.filter_channels': 'Filter channels…',
      'remote.clear': 'Clear',
      'remote.no_channels': 'No channels found',
      'remote.search_youtube': 'Search YouTube…',
      'remote.search': 'Search',
      'remote.paste_video_url': 'Paste YouTube or direct video URL…',
      'remote.loading_youtube': 'Loading YouTube…',
      'remote.searching': 'Searching "{q}"…',
      'remote.no_videos': 'No videos found',
      'remote.youtube_error': 'YouTube search unavailable',
      'remote.sending_video': 'Sending video to TV…',
      'remote.sending_named': 'Sending: {title}',
      'remote.playing_on_tv': 'Playing on TV',
      'remote.playing_named': 'Playing on TV: {title}',
      'remote.video_failed': 'Unable to play video',
      'remote.history': 'History',
      'remote.yt_trending': 'Trending',
      'remote.yt_docs': 'Docs',
      'remote.yt_tech': 'Tech',
      'remote.yt_music': 'Music',
      'remote.yt_chill': 'Chill',
      'remote.search_cinema': 'Search movies or TV shows…',
      'remote.continue_watching': 'Continue Watching',
      'remote.library': 'Library',
      'remote.results_for': 'Results "{q}"',
      'remote.loading_library': 'Loading library…',
      'remote.library_unavailable': 'Media library unavailable',
      'remote.no_titles': 'No titles found',
      'remote.movie': 'Movie',
      'remote.series': 'Series',
      'remote.episode': 'Episode',
      'remote.untitled': 'Untitled',
      'remote.open_details_tv': 'Open details on TV',
      'remote.play_on_tv': 'Play on TV',
      'remote.details_toast': 'TV Details: {title}',
      'remote.live_radios': 'Live Hi-Fi Radios',
      'remote.no_radios': 'No stations available',
      'remote.hifi_stream': 'Hi-Fi Stream',
      'remote.no_media_modules': 'No media modules enabled',
      'remote.ha_connected': 'HA Connected',
      'remote.ha_local': 'HA Local',
      'remote.ha_unavailable': 'Home Assistant unavailable',
      'remote.blocked_entity': 'Protected entity blocked',
      'remote.lights': 'Lights',
      'remote.all_off': 'All Off',
      'remote.all_lights_off': 'All lights turned off',
      'remote.off': 'Off',
      'remote.light_turned_off': '{name} turned off',
      'remote.home_mode': 'Home Mode',
      'remote.scenes': 'Scenes',
      'remote.scene_toast': 'Scene: {name}',
      'remote.controls': 'Controls',
      'remote.ambilight': 'Ambilight',
      'remote.ambilight_sub': 'Ambient TV lighting sync',
      'remote.ambilight_on': 'Ambilight enabled',
      'remote.ambilight_off': 'Ambilight disabled',
      'remote.privacy_mode': 'Privacy Mode',
      'remote.privacy_sub': 'Hide camera feed',
      'remote.privacy_toggled': 'Privacy mode toggled',
      'remote.camera_pip': 'Camera PiP',
      'remote.camera_pip_sub': 'Show picture-in-picture on TV',
      'remote.tv_shortcuts': 'TV Shortcuts',
      'remote.gaming': 'Game Streaming',
      'remote.exit_gaming': 'Exit Gaming',
      'remote.gaming_stopped': 'Gaming session stopped',
      'remote.photo_kiosk': 'Photo Kiosk',
      'remote.photo_kiosk_opened': 'Photo Kiosk opened',
      'remote.photos': 'Photos',
      'remote.camera': 'Camera',
      'remote.sleep_timer': 'Sleep Timer',
      'remote.sleep_off': 'Sleep timer off',
      'remote.sleep_set': 'Sleep in {mins} min',
      'remote.end_of_episode': 'End of Episode',
      'remote.screensaver': 'Screensaver',
      'remote.start': 'Start',
      'remote.screensaver_started': 'Screensaver started',
      'remote.screensaver_immich': 'Immich Memories',
      'remote.screensaver_posters': 'Cinema Posters',
      'remote.screensaver_clock': 'Ambient Clock',
      'remote.screensaver_fireplace': 'Fireplace',
      'remote.audio_output': 'Audio Output',
      'remote.audio_output_toast': 'Audio output: {label}',
      'remote.listen_here': 'Listen on this device (LAN)',
      'remote.watch_party': 'Watch Party (SyncPlay)',
      'remote.watch_party_create': 'Create Watch Party',
      'remote.watch_party_refresh': 'Refresh',
      'remote.watch_party_leave': 'Leave Party',
      'remote.watch_party_join': 'Join',
      'remote.watch_party_empty': 'No active Jellyfin group',
      'remote.watch_party_created': 'Watch Party created',
      'remote.watch_party_joined': 'Joined Watch Party',
      'remote.watch_party_left': 'Left Watch Party',
      'remote.watch_party_refreshed': '{count} active group(s)',
      'remote.watch_party_error': 'Watch Party error: {error}',
      'remote.tv_keyboard': 'TV Keyboard',
      'remote.type_on_tv': 'Type directly on TV…',
      'remote.confirm_sent': 'Confirm sent',
      'remote.cinema_search': 'Cinema Search',
      'remote.launch_video_url': 'Launch Video / URL',
      'remote.ai_title': 'Home Assistant AI',
      'remote.ask_home_placeholder': 'Ask your home…',
      'remote.dictate': 'Dictate',
      'remote.listening': 'Listening…',
      'remote.ask': 'Ask',
      'remote.ai_thinking': 'Thinking…',
      'remote.ai_done': 'Command executed.',
      'remote.ai_unavailable': 'Assistant unavailable',
      'remote.voice_unsupported': 'Voice dictation is not supported in this browser',
      'remote.mic_interrupted': 'Microphone interrupted',
      'remote.error_status': 'Error {status}',
      'remote.prompt_summary_label': 'Home summary',
      'remote.prompt_summary_text': 'Give me a quick summary of the home, weather, and energy.',
      'remote.prompt_evening_label': 'Evening ambiance',
      'remote.prompt_evening_text': 'Set a warm evening lighting ambiance.',
      'remote.prompt_night_label': 'Good night',
      'remote.prompt_night_text': 'Prepare the home for night and turn off the lights.',
    },
    fr: {
      'remote.title': 'Télécommande',
      'remote.tab_remote': 'Télécommande',
      'remote.tab_media': 'Médias',
      'remote.tab_home': 'Maison',
      'remote.tab_input': 'Clavier & IA',
      'remote.keyboard': 'Clavier',
      'remote.keyboard_ai': 'Clavier & IA',
      'remote.connecting': 'Connexion…',
      'remote.reconnecting': 'Reconnexion…',
      'remote.standby': 'TV en veille',
      'remote.control_center': 'Centre de contrôle',
      'remote.power': 'Veille / Allumer',
      'remote.playback_position': 'Position de lecture',
      'remote.prev_channel': 'Chaîne précédente',
      'remote.next_channel': 'Chaîne suivante',
      'remote.live_tv': 'TV Direct',
      'remote.live': 'Direct',
      'remote.home': 'Accueil',
      'remote.touch': 'Tactile',
      'remote.touch_hint': 'Glisser · Tap OK · 2× Lecture/Pause',
      'remote.vol_rail_aria': 'Glisser verticalement pour régler le volume',
      'remote.up': 'Haut',
      'remote.down': 'Bas',
      'remote.left': 'Gauche',
      'remote.right': 'Droite',
      'remote.back': 'Retour',
      'remote.home_hint': 'Appui court : Accueil · Appui long : Centre de contrôle',
      'remote.play': 'Lecture',
      'remote.pause': 'Pause',
      'remote.play_pause': 'Lecture / Pause',
      'remote.rewind_10': 'Reculer 10 secondes',
      'remote.forward_10': 'Avancer 10 secondes',
      'remote.vol_down': 'Baisser le volume',
      'remote.vol_up': 'Monter le volume',
      'remote.mute': 'Muet',
      'remote.muted': 'Muet',
      'remote.media': 'Médias',
      'remote.refresh': 'Actualiser',
      'remote.cinema': 'Cinéma',
      'remote.radios': 'Radios',
      'remote.all': 'Toutes',
      'remote.filter_channels': 'Filtrer une chaîne…',
      'remote.clear': 'Effacer',
      'remote.no_channels': 'Aucune chaîne trouvée',
      'remote.search_youtube': 'Rechercher sur YouTube…',
      'remote.search': 'Chercher',
      'remote.paste_video_url': 'Coller une URL YouTube ou vidéo directe…',
      'remote.loading_youtube': 'Chargement YouTube…',
      'remote.searching': 'Recherche « {q} »…',
      'remote.no_videos': 'Aucune vidéo trouvée',
      'remote.youtube_error': 'Recherche YouTube indisponible',
      'remote.sending_video': 'Envoi de la vidéo vers la TV…',
      'remote.sending_named': 'Envoi : {title}',
      'remote.playing_on_tv': 'Lecture lancée sur la TV',
      'remote.playing_named': 'Lecture TV : {title}',
      'remote.video_failed': 'Impossible de lancer la vidéo',
      'remote.history': 'Historique',
      'remote.yt_trending': 'Tendances',
      'remote.yt_docs': 'Docu',
      'remote.yt_tech': 'Tech',
      'remote.yt_music': 'Musique',
      'remote.yt_chill': 'Chill',
      'remote.search_cinema': 'Rechercher un film ou une série…',
      'remote.continue_watching': 'Reprendre',
      'remote.library': 'Bibliothèque',
      'remote.results_for': 'Résultats « {q} »',
      'remote.loading_library': 'Chargement de la bibliothèque…',
      'remote.library_unavailable': 'Bibliothèque indisponible',
      'remote.no_titles': 'Aucun titre trouvé',
      'remote.movie': 'Film',
      'remote.series': 'Série',
      'remote.episode': 'Épisode',
      'remote.untitled': 'Sans titre',
      'remote.open_details_tv': 'Ouvrir la fiche sur la TV',
      'remote.play_on_tv': 'Lancer sur la TV',
      'remote.details_toast': 'Fiche TV : {title}',
      'remote.live_radios': 'Radios Hi-Fi en direct',
      'remote.no_radios': 'Aucune radio disponible',
      'remote.hifi_stream': 'Flux Hi-Fi',
      'remote.no_media_modules': 'Aucun module média activé',
      'remote.ha_connected': 'HA connecté',
      'remote.ha_local': 'HA local',
      'remote.ha_unavailable': 'Home Assistant indisponible',
      'remote.blocked_entity': 'Entité protégée bloquée',
      'remote.lights': 'Éclairages',
      'remote.all_off': 'Tout éteindre',
      'remote.all_lights_off': 'Toutes les lumières éteintes',
      'remote.off': 'Éteint',
      'remote.light_turned_off': '{name} éteinte',
      'remote.home_mode': 'Mode Maison',
      'remote.scenes': 'Scènes',
      'remote.scene_toast': 'Scène : {name}',
      'remote.controls': 'Interrupteurs',
      'remote.ambilight': 'Ambilight',
      'remote.ambilight_sub': 'Synchronisation lumineuse TV',
      'remote.ambilight_on': 'Ambilight activé',
      'remote.ambilight_off': 'Ambilight désactivé',
      'remote.privacy_mode': 'Mode Vie Privée',
      'remote.privacy_sub': 'Masquer la caméra',
      'remote.privacy_toggled': 'Mode Vie Privée basculé',
      'remote.camera_pip': 'PiP Caméra',
      'remote.camera_pip_sub': 'Afficher en incrustation TV',
      'remote.tv_shortcuts': 'Raccourcis TV',
      'remote.gaming': 'Jeux Streaming',
      'remote.exit_gaming': 'Quitter le jeu',
      'remote.gaming_stopped': 'Session jeu arrêtée',
      'remote.photo_kiosk': 'Kiosque Photo',
      'remote.photo_kiosk_opened': 'Kiosque Photo ouvert',
      'remote.photos': 'Photos',
      'remote.camera': 'Caméra',
      'remote.sleep_timer': 'Minuterie de veille',
      'remote.sleep_off': 'Minuterie désactivée',
      'remote.sleep_set': 'Veille dans {mins} min',
      'remote.end_of_episode': 'Fin d\'épisode',
      'remote.screensaver': 'Économiseur d\'écran',
      'remote.start': 'Lancer',
      'remote.screensaver_started': 'Économiseur lancé',
      'remote.screensaver_immich': 'Souvenirs Immich',
      'remote.screensaver_posters': 'Affiches Cinéma',
      'remote.screensaver_clock': 'Horloge Ambiante',
      'remote.screensaver_fireplace': 'Cheminée',
      'remote.audio_output': 'Sortie audio',
      'remote.audio_output_toast': 'Sortie audio : {label}',
      'remote.listen_here': 'Écouter sur cet appareil (Casque/Mac)',
      'remote.watch_party': 'Watch Party (SyncPlay)',
      'remote.watch_party_create': 'Créer une Watch Party',
      'remote.watch_party_refresh': 'Actualiser',
      'remote.watch_party_leave': 'Quitter la party',
      'remote.watch_party_join': 'Rejoindre',
      'remote.watch_party_empty': 'Aucun salon Jellyfin actif',
      'remote.watch_party_created': 'Watch Party créée',
      'remote.watch_party_joined': 'Watch Party rejointe',
      'remote.watch_party_left': 'Watch Party quittée',
      'remote.watch_party_refreshed': '{count} salon(s) actif(s)',
      'remote.watch_party_error': 'Erreur Watch Party : {error}',
      'remote.tv_keyboard': 'Clavier TV',
      'remote.type_on_tv': 'Saisir en direct sur la TV…',
      'remote.confirm_sent': 'Validation envoyée',
      'remote.cinema_search': 'Recherche Cinéma',
      'remote.launch_video_url': 'Envoyer une URL vidéo',
      'remote.ai_title': 'Assistant IA Maison',
      'remote.ask_home_placeholder': 'Demander à la maison…',
      'remote.dictate': 'Dicter',
      'remote.listening': 'Écoute…',
      'remote.ask': 'Demander',
      'remote.ai_thinking': 'Réflexion…',
      'remote.ai_done': 'Commande exécutée.',
      'remote.ai_unavailable': 'Assistant indisponible',
      'remote.voice_unsupported': 'Dictée vocale non supportée sur ce navigateur',
      'remote.mic_interrupted': 'Micro interrompu',
      'remote.error_status': 'Erreur {status}',
      'remote.prompt_summary_label': 'Résumé maison',
      'remote.prompt_summary_text': 'Fais-moi un résumé rapide de la maison, météo et énergie.',
      'remote.prompt_evening_label': 'Ambiance soirée',
      'remote.prompt_evening_text': 'Mets une ambiance lumineuse chaleureuse pour la soirée.',
      'remote.prompt_night_label': 'Bonne nuit',
      'remote.prompt_night_text': 'Prépare la maison pour la nuit et éteins les lumières.',
    },
  };

  const VALID_ICONS = new Set([
    'tv', 'film', 'music', 'image', 'gamepad', 'home', 'camera', 'youtube', 'airplay',
    'globe', 'sparkles', 'layout', 'pip', 'captions', 'star', 'play', 'pause', 'play-pause',
    'stop', 'skip-back', 'skip-forward', 'rewind', 'forward', 'arrow-left', 'chevron-left',
    'chevron-right', 'chevron-up', 'chevron-down', 'chevrons-up', 'chevrons-down',
    'volume-1', 'volume-2', 'volume-x', 'lightbulb', 'bed', 'moon', 'flame', 'waves',
    'palette', 'eye', 'eye-off', 'shield', 'search', 'keyboard', 'refresh', 'bot',
    'bar-chart', 'server', 'calendar', 'alarm', 'power', 'x', 'list', 'mic', 'send',
    'wifi', 'sliders', 'loader', 'corner-down-left', 'trash', 'alert-circle', 'history',
    'wine', 'sofa', 'zap', 'book', 'check',
  ]);

  const ALL_CAT = '__all__';

  const state = {
    config: JSON.parse(JSON.stringify(DEFAULT_CONFIG)),
    lang: 'en',
    ws: null,
    wsConnected: false,
    wsReconnectTimer: null,
    wsPingTimer: null,
    tv: {},
    ha: {},
    screensaverModes: [],
    activeTab: 'remote',
    activeMediaTab: 'livetv',
    enabledMediaTabs: ['livetv', 'youtube', 'cinema', 'radios'],
    seeking: false,
    draggingVol: false,
    draggingLights: {},
    renderedLightsKey: '',
    renderedLightIds: [],
    catalogLoaded: false,
    catalogLoading: false,
    channels: [],
    tvCategory: ALL_CAT,
    radios: [],
    resume: [],
    ytCategories: [],
    ytCategory: '',
    ytCache: {},
    ytItems: [],
    jfLoaded: false,
    jfItems: [],
    jfSearchTimer: null,
    toastTimer: null,
    aiLastQuery: '',
    speechRec: null,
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
    const safeName = VALID_ICONS.has(name) ? name : 'tv';
    if (typeof window.ico === 'function') {
      return window.ico(safeName, cls);
    }
    return '';
  }

  function hydrateIcons(root = document) {
    if (typeof window.ico !== 'function') return;
    root.querySelectorAll('i[data-ico]').forEach((el) => {
      const name = el.getAttribute('data-ico') || 'tv';
      const extra = el.getAttribute('class') || '';
      const wrap = document.createElement('span');
      wrap.innerHTML = icon(name, extra);
      if (wrap.firstElementChild) {
        el.replaceWith(wrap.firstElementChild);
      }
    });
  }

  function interpolate(text, vars) {
    if (!vars || typeof text !== 'string') return text;
    return text.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : `{${k}}`));
  }

  function tr(key, fallback = '', vars = null) {
    let resolved = '';
    if (window.TV_I18N && typeof window.TV_I18N.t === 'function') {
      try {
        const external = window.TV_I18N.t(key, vars || undefined);
        if (typeof external === 'string' && external && external !== key) {
          resolved = external;
        }
      } catch (_) {}
    }
    if (!resolved) {
      const dict = LOCAL_I18N[state.lang] || LOCAL_I18N.en;
      resolved = dict[key] || LOCAL_I18N.en[key] || fallback || key;
    }
    return interpolate(resolved, vars);
  }

  function applyLocalDomI18n(root = document) {
    root.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n');
      if (key) el.textContent = tr(key, el.textContent);
    });
    root.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
      const key = el.getAttribute('data-i18n-placeholder');
      if (key) el.setAttribute('placeholder', tr(key, el.getAttribute('placeholder') || ''));
    });
    root.querySelectorAll('[data-i18n-title]').forEach((el) => {
      const key = el.getAttribute('data-i18n-title');
      if (key) el.setAttribute('title', tr(key, el.getAttribute('title') || ''));
    });
    root.querySelectorAll('[data-i18n-aria]').forEach((el) => {
      const key = el.getAttribute('data-i18n-aria');
      if (key) el.setAttribute('aria-label', tr(key, el.getAttribute('aria-label') || ''));
    });
  }

  function setLanguage(rawLang) {
    const lang = String(rawLang || 'en').toLowerCase().startsWith('fr') ? 'fr' : 'en';
    state.lang = lang;
    document.documentElement.lang = lang;
    if (window.TV_I18N) {
      if (typeof window.TV_I18N.setLang === 'function') {
        try {
          window.TV_I18N.setLang(lang);
        } catch (_) {}
      }
      if (typeof window.TV_I18N.applyDom === 'function') {
        try {
          window.TV_I18N.applyDom(document);
        } catch (_) {}
      }
    }
    applyLocalDomI18n(document);
  }

  function mergeConfig(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const haSrc = src.home_assistant && typeof src.home_assistant === 'object' ? src.home_assistant : {};
    return {
      app: { ...DEFAULT_CONFIG.app, ...(src.app || {}) },
      modules: { ...DEFAULT_CONFIG.modules, ...(src.modules || {}) },
      cinema: { ...DEFAULT_CONFIG.cinema, ...(src.cinema || {}) },
      youtube: {
        ...DEFAULT_CONFIG.youtube,
        ...(src.youtube || {}),
        categories: Array.isArray(src.youtube?.categories) ? src.youtube.categories : [],
      },
      gaming: { ...DEFAULT_CONFIG.gaming, ...(src.gaming || {}) },
      camera: { ...DEFAULT_CONFIG.camera, ...(src.camera || {}) },
      airplay: { ...DEFAULT_CONFIG.airplay, ...(src.airplay || {}) },
      music: { ...DEFAULT_CONFIG.music, ...(src.music || {}) },
      home_assistant: {
        ...DEFAULT_CONFIG.home_assistant,
        ...haSrc,
        blocked_entities: Array.isArray(haSrc.blocked_entities) ? haSrc.blocked_entities : [],
        modes: {
          ...DEFAULT_CONFIG.home_assistant.modes,
          ...(haSrc.modes || {}),
          options: Array.isArray(haSrc.modes?.options) ? haSrc.modes.options : [],
        },
        lights: Array.isArray(haSrc.lights) ? haSrc.lights : [],
        scenes: Array.isArray(haSrc.scenes) ? haSrc.scenes : [],
        toggles: Array.isArray(haSrc.toggles) ? haSrc.toggles : [],
        scripts: Array.isArray(haSrc.scripts) ? haSrc.scripts : [],
        assistant: {
          ...DEFAULT_CONFIG.home_assistant.assistant,
          ...(haSrc.assistant || {}),
          quick_prompts: Array.isArray(haSrc.assistant?.quick_prompts) ? haSrc.assistant.quick_prompts : [],
        },
      },
    };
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

  function getBlockedEntities() {
    const list = state.config?.home_assistant?.blocked_entities || [];
    if (!Array.isArray(list)) return [];
    return list.map((x) => String(x || '').trim().toLowerCase()).filter(Boolean);
  }

  function isEntityIdBlocked(entityId) {
    const norm = String(entityId || '').trim().toLowerCase();
    if (!norm) return false;
    const blocked = getBlockedEntities();
    return blocked.some((b) => norm === b || norm.includes(b));
  }

  function isBlockedEntityCall(payload) {
    const blocked = getBlockedEntities();
    if (!blocked.length) return false;
    const inspect = (val) => {
      if (typeof val === 'string') {
        const norm = val.trim().toLowerCase();
        return blocked.some((b) => norm === b || norm.includes(b));
      }
      if (Array.isArray(val)) return val.some(inspect);
      if (val && typeof val === 'object') return Object.values(val).some(inspect);
      return false;
    };
    return inspect(payload);
  }

  function friendlyEntityName(entityId, entObj) {
    const fn = entObj && entObj.attributes && entObj.attributes.friendly_name;
    if (fn) return String(fn);
    const raw = String(entityId || '').split('.').slice(1).join(' ') || String(entityId || '');
    return raw.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  }

  async function apiJson(url, opts = {}) {
    const res = await fetch(url, opts);
    if (!res.ok) {
      let detail = tr('remote.error_status', `Error ${res.status}`, { status: res.status });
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
    if (isBlockedEntityCall({ domain, service, serviceData })) {
      showToast(tr('remote.blocked_entity', 'Protected entity blocked'), true);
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
      showToast(err.message || tr('remote.ha_unavailable', 'Home Assistant unavailable'), true);
    }
  }

  async function playYouTubeUrl(rawUrl, displayTitle = '') {
    const url = String(rawUrl || '').trim();
    if (!url) return false;
    haptic(14);
    showToast(
      displayTitle
        ? tr('remote.sending_named', `Sending: ${displayTitle}`, { title: displayTitle })
        : tr('remote.sending_video', 'Sending video to TV…'),
      false,
      'youtube'
    );
    try {
      await apiJson('/api/youtube/play', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      showToast(
        displayTitle
          ? tr('remote.playing_named', `Playing on TV: ${displayTitle}`, { title: displayTitle })
          : tr('remote.playing_on_tv', 'Playing on TV'),
        false,
        'check'
      );
      return true;
    } catch (err) {
      showToast(err.message || tr('remote.video_failed', 'Unable to play video'), true);
      return false;
    }
  }

  function toggleCameraPip() {
    const camTitle = state.config.camera?.title || tr('remote.camera', 'Camera');
    sendCmd('show_camera_pip', { show: !state.tv.pip_active, duration: 22, title: camTitle });
  }

  // =========================================================================
  // Modular Layout Configuration from /api/config
  // =========================================================================
  function getYouTubeCategories() {
    const rawCats = state.config.youtube?.categories || [];
    const list = [];
    if (Array.isArray(rawCats) && rawCats.length) {
      rawCats.forEach((c) => {
        if (typeof c === 'string' && c.trim()) {
          const id = c.trim().toLowerCase();
          list.push({ id, label: c.trim(), query: c.trim() });
        } else if (c && typeof c === 'object') {
          const id = String(c.id || c.key || c.slug || c.label || '').trim().toLowerCase();
          if (id && id !== 'history') {
            list.push({
              id,
              label: String(c.label || c.name || c.id || id),
              query: String(c.query || c.search || c.label || id),
            });
          }
        }
      });
    }
    if (!list.length) {
      list.push(
        { id: 'trending', label: tr('remote.yt_trending', 'Trending'), query: '4k documentary science travel' },
        { id: 'documentaries', label: tr('remote.yt_docs', 'Docs'), query: 'full documentary 4k' },
        { id: 'tech', label: tr('remote.yt_tech', 'Tech'), query: 'tech hardware homelab linux' },
        { id: 'music', label: tr('remote.yt_music', 'Music'), query: 'tiny desk concert live session' },
        { id: 'chill', label: tr('remote.yt_chill', 'Chill'), query: 'ambient chill lofi 4k cinema' }
      );
    }
    list.push({ id: 'history', label: tr('remote.history', 'History'), isHistory: true });
    return list;
  }

  function renderYouTubeCategoryChips() {
    const wrap = $('r-yt-cats');
    if (!wrap) return;
    state.ytCategories = getYouTubeCategories();
    if (!state.ytCategory || !state.ytCategories.some((c) => c.id === state.ytCategory)) {
      state.ytCategory = state.ytCategories[0].id;
    }
    wrap.innerHTML = state.ytCategories.map((c) => `
      <button class="r-chip ${c.id === state.ytCategory ? 'active' : ''}" type="button" data-yt-cat="${esc(c.id)}">
        ${c.isHistory ? icon('history') : ''}
        <span>${esc(c.label)}</span>
      </button>
    `).join('');

    wrap.querySelectorAll('[data-yt-cat]').forEach((btn) => {
      btn.onclick = () => {
        haptic(8);
        const qInput = $('r-yt-query');
        if (qInput) qInput.value = '';
        loadYouTubeCategory(btn.dataset.ytCat);
      };
    });
  }

  function renderAIQuickPrompts() {
    const wrap = $('r-ai-prompts');
    if (!wrap) return;
    const raw = state.config.home_assistant?.assistant?.quick_prompts || [];
    const prompts = [];
    if (Array.isArray(raw) && raw.length) {
      raw.forEach((p) => {
        if (typeof p === 'string' && p.trim()) {
          prompts.push({ label: p.trim(), prompt: p.trim(), icon: 'sparkles' });
        } else if (p && typeof p === 'object') {
          const text = String(p.prompt || p.text || p.query || p.label || '').trim();
          const label = String(p.label || p.title || text).trim();
          if (text) {
            prompts.push({ label, prompt: text, icon: p.icon || 'sparkles' });
          }
        }
      });
    } else {
      prompts.push(
        {
          label: tr('remote.prompt_summary_label', 'Home summary'),
          prompt: tr('remote.prompt_summary_text', 'Give me a quick summary of the home, weather, and energy.'),
          icon: 'bar-chart',
        },
        {
          label: tr('remote.prompt_evening_label', 'Evening ambiance'),
          prompt: tr('remote.prompt_evening_text', 'Set a warm evening lighting ambiance.'),
          icon: 'lightbulb',
        },
        {
          label: tr('remote.prompt_night_label', 'Good night'),
          prompt: tr('remote.prompt_night_text', 'Prepare the home for night and turn off the lights.'),
          icon: 'moon',
        }
      );
    }

    wrap.innerHTML = prompts.map((item) => `
      <button class="r-chip" type="button" data-ai-prompt="${esc(item.prompt)}">
        ${icon(item.icon)}
        <span>${esc(item.label)}</span>
      </button>
    `).join('');

    wrap.querySelectorAll('[data-ai-prompt]').forEach((btn) => {
      btn.onclick = () => {
        const prompt = btn.dataset.aiPrompt;
        const input = $('r-ai-input');
        if (input) input.value = prompt;
        askAI(prompt);
      };
    });
  }

  function switchTab(target) {
    state.activeTab = target;
    document.querySelectorAll('.r-tab[data-tab]').forEach((b) => {
      const isAct = b.dataset.tab === target;
      b.classList.toggle('active', isAct);
      b.setAttribute('aria-selected', isAct ? 'true' : 'false');
    });
    document.querySelectorAll('.r-view[data-view]').forEach((view) => {
      view.classList.toggle('active', view.dataset.view === target);
    });
    if (target === 'media') {
      loadCatalog(false);
    } else if (target === 'home') {
      refreshSyncPlayGroups(false);
    }
  }

  function switchMediaTab(tab, autoLoad = true) {
    if (!state.enabledMediaTabs.includes(tab)) {
      tab = state.enabledMediaTabs[0] || '';
    }
    state.activeMediaTab = tab;
    document.querySelectorAll('[data-media-tab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.mediaTab === tab);
    });
    ['livetv', 'youtube', 'cinema', 'radios'].forEach((id) => {
      const panel = $(`r-mtab-${id}`);
      if (panel) panel.classList.toggle('hidden', id !== tab);
    });
    if (autoLoad) {
      if (tab === 'youtube' && !state.ytItems.length) {
        loadYouTubeCategory(state.ytCategory);
      } else if (tab === 'cinema' && !state.jfLoaded) {
        const qEl = $('r-jf-query');
        searchJellyfin(qEl ? qEl.value.trim() : '');
      }
    }
  }

  function applyConfigLayout() {
    const cfg = state.config;
    const mods = cfg.modules || {};
    const appName = cfg.app?.name || 'TV Hub';

    // Document title & PWA meta
    document.title = `${appName} · ${tr('remote.title', 'Remote')}`;
    const appleTitle = document.querySelector('meta[name="apple-mobile-web-app-title"]');
    if (appleTitle) appleTitle.setAttribute('content', appName);

    // Tab 1: Quick shortcuts bar
    const quickBar = $('r-ctx-quick');
    if (quickBar) {
      const qIptv = quickBar.querySelector('[data-module="iptv"]');
      const qYt = quickBar.querySelector('[data-module="youtube"]');
      const qCam = quickBar.querySelector('[data-module="camera"]');
      if (qIptv) qIptv.classList.toggle('hidden', !mods.iptv);
      if (qYt) qYt.classList.toggle('hidden', !mods.youtube);
      if (qCam) qCam.classList.toggle('hidden', !mods.camera);
      const visibleQuick = quickBar.querySelectorAll('.r-qpill:not(.hidden)').length || 1;
      quickBar.style.gridTemplateColumns = `repeat(${visibleQuick}, minmax(0, 1fr))`;
    }

    // Tab 1: Physical keys row 1 (PiP hidden if !modules.camera)
    const row1 = $('r-keys-row1');
    const pipKey = $('r-pip-btn');
    if (pipKey) pipKey.classList.toggle('hidden', !mods.camera);
    if (row1) {
      const visibleRow1 = row1.querySelectorAll('.r-key:not(.hidden)').length || 3;
      row1.style.gridTemplateColumns = `repeat(${visibleRow1}, minmax(0, 1fr))`;
    }

    // Tab 2: Media subtabs
    const mediaSpec = [
      { id: 'livetv', enabled: Boolean(mods.iptv) },
      { id: 'youtube', enabled: Boolean(mods.youtube) },
      { id: 'cinema', enabled: Boolean(mods.jellyfin) },
      { id: 'radios', enabled: Boolean(mods.music) },
    ];
    state.enabledMediaTabs = mediaSpec.filter((m) => m.enabled).map((m) => m.id);

    const subtabsEl = $('r-subtabs');
    mediaSpec.forEach((m) => {
      const btn = document.querySelector(`[data-media-tab="${m.id}"]`);
      if (btn) btn.classList.toggle('hidden', !m.enabled);
    });
    if (subtabsEl) {
      subtabsEl.classList.toggle('hidden', state.enabledMediaTabs.length === 0);
      if (state.enabledMediaTabs.length > 0) {
        subtabsEl.style.gridTemplateColumns = `repeat(${state.enabledMediaTabs.length}, minmax(0, 1fr))`;
      }
    }
    const mediaEmpty = $('r-media-empty');
    if (mediaEmpty) mediaEmpty.classList.toggle('hidden', state.enabledMediaTabs.length > 0);
    switchMediaTab(state.activeMediaTab, false);

    if (mods.youtube) {
      renderYouTubeCategoryChips();
    }

    // Tab 4: Keyboard & AI cards
    const hasAI = Boolean(mods.ai_assistant);
    const inputTitle = hasAI ? tr('remote.keyboard_ai', 'Keyboard & AI') : tr('remote.keyboard', 'Keyboard');
    const inputTitleEl = $('r-input-view-title');
    if (inputTitleEl) inputTitleEl.textContent = inputTitle;
    const tabInputLbl = $('r-tab-input-label');
    if (tabInputLbl) tabInputLbl.textContent = inputTitle;

    const inputCinemaCard = $('r-input-cinema-card');
    if (inputCinemaCard) inputCinemaCard.classList.toggle('hidden', !mods.jellyfin);

    const urlCard = $('r-url-card');
    if (urlCard) urlCard.classList.toggle('hidden', !mods.youtube);

    const aiCard = $('r-ai-card');
    if (aiCard) {
      aiCard.classList.toggle('hidden', !hasAI);
      if (hasAI) {
        const aiCfg = cfg.home_assistant?.assistant || {};
        const aiTitleEl = $('r-ai-title');
        if (aiTitleEl) aiTitleEl.textContent = aiCfg.title || tr('remote.ai_title', 'Home Assistant AI');
        const aiSubEl = $('r-ai-subtitle');
        if (aiSubEl) {
          const sub = String(aiCfg.subtitle || '').trim();
          aiSubEl.textContent = sub;
          aiSubEl.classList.toggle('hidden', !sub);
        }
        renderAIQuickPrompts();
      }
    }

    // Bottom Tab Bar: hide Home if !modules.home_assistant, hide Media if 0 media modules
    const tabbar = $('r-tabbar');
    const homeTabBtn = document.querySelector('.r-tab[data-tab="home"]');
    const mediaTabBtn = document.querySelector('.r-tab[data-tab="media"]');
    if (homeTabBtn) homeTabBtn.classList.toggle('hidden', !mods.home_assistant);
    if (mediaTabBtn) mediaTabBtn.classList.toggle('hidden', state.enabledMediaTabs.length === 0);
    if (tabbar) {
      const visibleTabs = tabbar.querySelectorAll('.r-tab:not(.hidden)').length || 1;
      tabbar.style.gridTemplateColumns = `repeat(${visibleTabs}, minmax(0, 1fr))`;
    }

    if (state.activeTab === 'home' && !mods.home_assistant) {
      switchTab('remote');
    } else if (state.activeTab === 'media' && state.enabledMediaTabs.length === 0) {
      switchTab('remote');
    }

    // Rebuild Home dynamic sections
    state.renderedLightsKey = '';
    renderHome();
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
      if (data && Array.isArray(data.screensaver_modes)) state.screensaverModes = data.screensaver_modes;
      renderAll();
    } catch (_) {}
  }

  async function loadInitialBootData() {
    const [cfgRes, healthRes, haRes, stateRes] = await Promise.allSettled([
      apiJson('/api/config'),
      apiJson('/api/health'),
      apiJson('/api/ha/entities'),
      apiJson('/api/state'),
    ]);

    if (cfgRes.status === 'fulfilled' && cfgRes.value) {
      state.config = mergeConfig(cfgRes.value);
    }

    if (stateRes.status === 'fulfilled' && stateRes.value) {
      const sData = stateRes.value;
      if (sData.tv) state.tv = sData.tv;
      if (sData.ha || sData.ha_entities) state.ha = sData.ha || sData.ha_entities;
      if (Array.isArray(sData.screensaver_modes)) state.screensaverModes = sData.screensaver_modes;
    }

    if (haRes.status === 'fulfilled' && haRes.value) {
      const rawHa = haRes.value;
      const entities = rawHa.entities && typeof rawHa.entities === 'object' ? rawHa.entities : rawHa;
      if (entities && typeof entities === 'object' && Object.keys(entities).length) {
        state.ha = entities;
      }
    }

    if (healthRes.status === 'fulfilled' && healthRes.value) {
      const h = healthRes.value;
      if (state.tv.ha_connected === undefined && h.ha_connected !== undefined) {
        state.tv.ha_connected = Boolean(h.ha_connected);
      }
      if (!state.tv.power && h.power) state.tv.power = h.power;
      if (!state.tv.playback_state && h.playback_state) state.tv.playback_state = h.playback_state;
      if (!state.tv.active_app && h.active_app) state.tv.active_app = h.active_app;
      if (!state.tv.active_audio_label && h.audio_output) state.tv.active_audio_label = h.audio_output;
    }

    setLanguage(state.config.app?.language || 'en');
    applyConfigLayout();
    renderAll();
    refreshSyncPlayGroups(false);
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
          renderAIReply(
            msg.query || state.aiLastQuery,
            msg.state === 'thinking' ? tr('remote.ai_thinking', 'Thinking…') : (msg.reply || '')
          );
        }
      } catch (_) {}
    };

    ws.onclose = () => {
      state.wsConnected = false;
      clearInterval(state.wsPingTimer);
      updateConnVisual();
      const subEl = $('r-np-sub');
      if (subEl && (!subEl.textContent || state.tv.power !== 'standby')) {
        subEl.textContent = tr('remote.reconnecting', 'Reconnecting…');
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
    const cfg = state.config;
    const appName = cfg.app?.name || 'TV Hub';
    const hdmiLabel = cfg.app?.audio_hdmi_label || 'TV (HDMI)';
    const isStandby = tv.power === 'standby';
    const isPlaying = tv.playback_state === 'playing';
    const isLive = tv.source_type === 'livetv' || Boolean(tv.is_live);
    const dur = Number(tv.duration || 0);
    const pos = Number(tv.position || 0);
    const vol = Math.max(0, Math.min(100, Math.round(Number(tv.volume ?? 60))));
    const muted = Boolean(tv.muted);

    updateConnVisual();

    // Compact Header Now Playing
    const npTitle = $('r-np-title');
    if (npTitle) npTitle.textContent = tv.title || appName;
    const defaultSub = isStandby
      ? tr('remote.standby', 'TV in standby')
      : (tv.active_audio_label || hdmiLabel);
    const npSub = $('r-np-sub');
    if (npSub) {
      npSub.textContent = state.wsConnected
        ? (tv.subtitle || defaultSub)
        : tr('remote.reconnecting', 'Reconnecting…');
    }

    const art = $('r-np-art');
    if (art) {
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
    }

    const powerBtn = $('r-power-btn');
    if (powerBtn) powerBtn.classList.toggle('standby', isStandby);

    // Contextual Bar: Live TV vs Scrubber vs Quick Shortcuts
    const seekEl = $('r-ctx-seek');
    const liveEl = $('r-ctx-live');
    const quickEl = $('r-ctx-quick');

    if (isLive) {
      if (liveEl) liveEl.classList.remove('hidden');
      if (seekEl) seekEl.classList.add('hidden');
      if (quickEl) quickEl.classList.add('hidden');
      const liveCh = $('r-live-ch-name');
      if (liveCh) liveCh.textContent = tv.title || tr('remote.live_tv', 'Live TV');
    } else if (dur > 0) {
      if (seekEl) seekEl.classList.remove('hidden');
      if (liveEl) liveEl.classList.add('hidden');
      if (quickEl) quickEl.classList.add('hidden');
      if (!state.seeking) {
        const slider = $('r-seek-slider');
        if (slider) {
          slider.max = String(Math.floor(dur));
          slider.value = String(Math.floor(pos));
        }
        const posTxt = $('r-pos-txt');
        const durTxt = $('r-dur-txt');
        if (posTxt) posTxt.textContent = fmtDur(pos);
        if (durTxt) durTxt.textContent = fmtDur(dur);
      }
    } else {
      if (quickEl) quickEl.classList.remove('hidden');
      if (seekEl) seekEl.classList.add('hidden');
      if (liveEl) liveEl.classList.add('hidden');
    }

    // Volume Rail & Chip
    if (!state.draggingVol) {
      updateVolumeVisuals(vol, muted);
    }

    // Physical Key States
    const pipActive = Boolean(tv.pip_active);
    const pipBtn = $('r-pip-btn');
    const quickPipBtn = $('r-quick-pip-btn');
    const muteBtn = $('r-mute-btn');
    if (pipBtn) pipBtn.classList.toggle('active', pipActive);
    if (quickPipBtn) quickPipBtn.classList.toggle('active', pipActive);
    if (muteBtn) muteBtn.classList.toggle('muted', muted);

    const playBtn = $('r-play-btn');
    if (playBtn) {
      playBtn.innerHTML = `${icon(isPlaying ? 'pause' : 'play-pause')}<span>${esc(isPlaying ? tr('remote.pause', 'Pause') : tr('remote.play', 'Play'))}</span>`;
    }

    // Sync Home toggles, Sleep Timer, Screensaver & Audio Sinks
    const ambBtn = $('r-ambilight-btn');
    if (ambBtn) ambBtn.classList.toggle('active', Boolean(tv.ambilight_hue));
    const homePipBtn = $('r-home-pip-btn');
    if (homePipBtn) homePipBtn.classList.toggle('active', pipActive);

    const audioVolLbl = $('r-audio-vol-label');
    if (audioVolLbl) audioVolLbl.textContent = muted ? tr('remote.muted', 'Muted') : `${vol}%`;

    const haBadge = $('r-ha-badge');
    const haBadgeTxt = $('r-ha-badge-txt');
    const haConnected = Boolean(tv.ha_connected);
    if (haBadge) haBadge.classList.toggle('ok', haConnected);
    if (haBadgeTxt) {
      haBadgeTxt.textContent = haConnected
        ? tr('remote.ha_connected', 'HA Connected')
        : tr('remote.ha_local', 'HA Local');
    }

    renderSleepTimer();
    renderScreensaver();
    renderAudioSinks(tv.audio_sinks || []);
    renderSyncPlay();
    if (state.activeTab === 'media') {
      highlightPlayingMedia();
    }
  }

  function updateVolumeVisuals(vol, muted) {
    const safeVol = Math.max(0, Math.min(100, Math.round(vol)));
    const fill = $('r-vol-rail-fill');
    if (fill) fill.style.height = `${muted ? 0 : safeVol}%`;
    const chip = $('r-pad-vol-chip');
    if (chip) {
      chip.classList.toggle('muted', Boolean(muted));
      chip.innerHTML = `${icon(muted ? 'volume-x' : 'volume-2')}<span>${esc(muted ? tr('remote.muted', 'Muted') : `${safeVol}%`)}</span>`;
    }
  }

  function renderAudioSinks(sinks) {
    const wrap = $('r-sink-chips');
    if (!wrap) return;
    const hdmiLabel = state.config.app?.audio_hdmi_label || 'TV (HDMI)';
    if (!sinks.length) {
      wrap.innerHTML = `<div class="r-val" style="padding:4px 2px;">${esc(state.tv.active_audio_label || hdmiLabel)}</div>`;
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
        const label = btn.textContent.trim();
        sendCmd('set_audio_output', { sink: btn.dataset.sink });
        showToast(tr('remote.audio_output_toast', `Audio output: ${label}`, { label }));
      };
    });
  }

  let _syncplayGroupsCache = [];
  let _syncplayBusy = false;
  let _lastSyncplaySig = '';

  async function refreshSyncPlayGroups(notify = false) {
    if (!state.config.modules?.jellyfin) return;
    if (notify) {
      _syncplayBusy = true;
      renderSyncPlay();
    }
    try {
      const res = await fetch('/api/jellyfin/syncplay/groups');
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data.detail || data.error || `HTTP ${res.status}`;
        if (notify) showToast(tr('remote.watch_party_error', `Watch Party error: ${msg}`, { error: msg }), true);
        return;
      }
      _syncplayGroupsCache = Array.isArray(data.groups) ? data.groups : [];
      if (data.state) state.tv.syncplay = data.state;
      if (notify) {
        const count = _syncplayGroupsCache.length;
        showToast(
          count > 0
            ? tr('remote.watch_party_refreshed', `${count} active group(s)`, { count })
            : tr('remote.watch_party_empty', 'No active Jellyfin group'),
        );
      }
    } catch (err) {
      if (notify) {
        const msg = err?.message || 'network';
        showToast(tr('remote.watch_party_error', `Watch Party error: ${msg}`, { error: msg }), true);
      }
    } finally {
      if (notify) _syncplayBusy = false;
      renderSyncPlay();
    }
  }

  async function runSyncPlayAction(url, payload, successKey, fallbackSuccess) {
    if (_syncplayBusy) return;
    _syncplayBusy = true;
    renderSyncPlay();
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: payload ? { 'Content-Type': 'application/json' } : {},
        body: payload ? JSON.stringify(payload) : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data.detail || data.error || `HTTP ${res.status}`;
        showToast(tr('remote.watch_party_error', `Watch Party error: ${msg}`, { error: msg }), true);
        return;
      }
      if (data.state) state.tv.syncplay = data.state;
      showToast(tr(successKey, fallbackSuccess));
    } catch (err) {
      const msg = err?.message || 'network';
      showToast(tr('remote.watch_party_error', `Watch Party error: ${msg}`, { error: msg }), true);
    } finally {
      _syncplayBusy = false;
      await refreshSyncPlayGroups(false);
    }
  }

  function renderSyncPlay() {
    const card = $('r-syncplay-card');
    const body = $('r-syncplay-body');
    const badge = $('r-syncplay-badge');
    if (!card || !body) return;
    if (!state.config.modules?.jellyfin) {
      card.classList.add('hidden');
      return;
    }
    card.classList.remove('hidden');

    if (!body.dataset.spBound) {
      body.dataset.spBound = '1';
      body.addEventListener('click', (ev) => {
        const btn = ev.target instanceof Element ? ev.target.closest('button') : null;
        if (!btn || btn.disabled) return;
        if (btn.id === 'r-sp-create') {
          runSyncPlayAction(
            '/api/jellyfin/syncplay/new',
            { group_name: `${state.config.app?.name || 'TV Hub'} Party` },
            'remote.watch_party_created',
            'Watch Party created',
          );
        } else if (btn.id === 'r-sp-refresh') {
          refreshSyncPlayGroups(true);
        } else if (btn.id === 'r-sp-leave') {
          runSyncPlayAction(
            '/api/jellyfin/syncplay/leave',
            null,
            'remote.watch_party_left',
            'Left Watch Party',
          );
        } else if (btn.dataset.spJoin) {
          runSyncPlayAction(
            '/api/jellyfin/syncplay/join',
            { group_id: btn.dataset.spJoin },
            'remote.watch_party_joined',
            'Joined Watch Party',
          );
        }
      });
    }

    const sp = state.tv.syncplay || {};
    if (badge) {
      badge.textContent = sp.active
        ? `${sp.group_name || 'SyncPlay'} (${(sp.participants || []).length})`
        : 'Off';
    }

    const sig = JSON.stringify({
      active: Boolean(sp.active),
      group_id: sp.group_id || '',
      group_name: sp.group_name || '',
      participants: sp.participants || [],
      last_error: sp.last_error || '',
      busy: _syncplayBusy,
      groups: _syncplayGroupsCache.map((g) => [g.group_id, g.group_name, (g.participants || []).length, g.state]),
    });
    if (sig === _lastSyncplaySig) return;
    _lastSyncplaySig = sig;

    const dis = _syncplayBusy ? 'disabled' : '';
    if (sp.active) {
      const users = (sp.participants || []).join(', ') || '—';
      body.innerHTML = `
        <div class="r-val" style="padding:4px 2px;font-size:12px;">${esc(users)}</div>
        <button id="r-sp-leave" class="r-sink-btn" type="button" ${dis}>
          <span>${esc(tr('remote.watch_party_leave', 'Leave Party'))}</span>
        </button>
      `;
      return;
    }

    const groupsHtml = _syncplayGroupsCache.length
      ? _syncplayGroupsCache.map((g) => `
          <button class="r-sink-btn" type="button" data-sp-join="${esc(g.group_id)}" ${dis}>
            <span>${esc(g.group_name)} (${(g.participants || []).length})</span>
            <span>${esc(tr('remote.watch_party_join', 'Join'))}</span>
          </button>
        `).join('')
      : `<div class="r-val" style="padding:4px 2px;font-size:12px;">${esc(tr('remote.watch_party_empty', 'No active Jellyfin group'))}</div>`;

    const errHtml = sp.last_error
      ? `<div class="r-val" style="padding:2px;font-size:11px;color:#fca5a5;">${esc(sp.last_error)}</div>`
      : '';

    body.innerHTML = `
      ${groupsHtml}
      ${errHtml}
      <div class="r-sp-actions">
        <button id="r-sp-create" class="r-sink-btn primary" type="button" ${dis}>
          <span>${esc(tr('remote.watch_party_create', 'Create Watch Party'))}</span>
        </button>
        <button id="r-sp-refresh" class="r-sink-btn" type="button" ${dis}>
          <span>${esc(tr('remote.watch_party_refresh', 'Refresh'))}</span>
        </button>
      </div>
    `;
  }

  // =========================================================================
  // Rendering: Home (Tab 3 — Dynamic Config + HA Entities)
  // =========================================================================
  function getConfiguredOrDiscoveredLights() {
    const cfgLights = state.config.home_assistant?.lights || [];
    const results = [];

    if (Array.isArray(cfgLights) && cfgLights.length) {
      cfgLights.forEach((item) => {
        if (!item) return;
        const entityId = typeof item === 'string' ? item.trim() : String(item.entity_id || '').trim();
        if (!entityId || isEntityIdBlocked(entityId)) return;
        const ent = state.ha[entityId];
        results.push({
          entity_id: entityId,
          label: (typeof item === 'object' && item.label) ? String(item.label) : friendlyEntityName(entityId, ent),
          icon: (typeof item === 'object' && item.icon) ? String(item.icon) : 'lightbulb',
        });
      });
      return results;
    }

    // Auto-discover up to 6 light.* entities from state.ha
    const discovered = Object.entries(state.ha || {})
      .filter(([eid]) => eid.startsWith('light.') && !isEntityIdBlocked(eid))
      .map(([eid, ent]) => ({
        entity_id: eid,
        label: friendlyEntityName(eid, ent),
        icon: 'lightbulb',
      }))
      .sort((a, b) => a.label.localeCompare(b.label))
      .slice(0, 6);

    return discovered;
  }

  function renderLights() {
    const card = $('r-lights-card');
    const listEl = $('r-lights-list');
    if (!card || !listEl) return;

    const lights = getConfiguredOrDiscoveredLights();
    state.renderedLightIds = lights.map((l) => l.entity_id);

    if (!lights.length) {
      card.classList.add('hidden');
      state.renderedLightsKey = '';
      return;
    }
    card.classList.remove('hidden');

    const key = lights.map((l) => `${l.entity_id}|${l.label}|${l.icon}`).join(';;');
    if (key !== state.renderedLightsKey) {
      state.renderedLightsKey = key;
      listEl.innerHTML = lights.map((l, idx) => `
        ${idx > 0 ? '<div class="r-divider"></div>' : ''}
        <div class="r-light-item" data-light-entity="${esc(l.entity_id)}">
          <div class="r-light-top">
            <button class="r-light-name" type="button" data-light-toggle="${esc(l.entity_id)}">
              <span class="r-light-ico">${icon(l.icon)}</span>
              <span>${esc(l.label)}</span>
            </button>
            <span class="r-val" data-light-val="${esc(l.entity_id)}">${esc(tr('remote.off', 'Off'))}</span>
          </div>
          <input class="r-range" type="range" min="0" max="100" value="0" data-light-slider="${esc(l.entity_id)}" data-light-label="${esc(l.label)}" aria-label="${esc(l.label)}" />
        </div>
      `).join('');

      listEl.querySelectorAll('[data-light-slider]').forEach((slider) => {
        const entityId = slider.dataset.lightSlider;
        const label = slider.dataset.lightLabel || entityId;
        const item = slider.closest('.r-light-item');
        const valEl = item ? item.querySelector('[data-light-val]') : null;
        const toggleBtn = item ? item.querySelector('[data-light-toggle]') : null;

        slider.addEventListener('pointerdown', () => {
          state.draggingLights[entityId] = true;
        });
        slider.addEventListener('input', (e) => {
          state.draggingLights[entityId] = true;
          const pct = Number(e.target.value);
          if (valEl) valEl.textContent = pct === 0 ? tr('remote.off', 'Off') : `${pct}%`;
          if (toggleBtn) toggleBtn.classList.toggle('on', pct > 0);
        });
        slider.addEventListener('change', (e) => {
          const pct = Number(e.target.value);
          if (pct === 0) {
            callHA('light', 'turn_off', { entity_id: entityId }, tr('remote.light_turned_off', `${label} turned off`, { name: label }));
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
      });

      listEl.querySelectorAll('[data-light-toggle]').forEach((btn) => {
        const entityId = btn.dataset.lightToggle;
        btn.onclick = () => {
          callHA('light', 'toggle', { entity_id: entityId });
        };
      });
    }

    // Update live state values without tearing down DOM
    const lightEls = Array.from(listEl.querySelectorAll('.r-light-item'));
    lights.forEach((l) => {
      const ent = state.ha[l.entity_id];
      const item = lightEls.find((el) => el.dataset.lightEntity === l.entity_id);
      if (!item) return;
      const slider = item.querySelector('[data-light-slider]');
      const valEl = item.querySelector('[data-light-val]');
      const toggleBtn = item.querySelector('[data-light-toggle]');
      const isOn = Boolean(ent && ent.state === 'on');
      const rawBri = ent && ent.attributes && ent.attributes.brightness;
      const pct = isOn ? Math.max(1, Math.round(((Number(rawBri ?? 255)) / 255) * 100)) : 0;

      if (!state.draggingLights[l.entity_id]) {
        if (slider) slider.value = String(pct);
        if (valEl) valEl.textContent = isOn ? `${pct}%` : tr('remote.off', 'Off');
      }
      if (toggleBtn) toggleBtn.classList.toggle('on', isOn);
    });
  }

  function renderModes() {
    const card = $('r-modes-card');
    const lblEl = $('r-modes-lbl');
    const listEl = $('r-modes-list');
    if (!card || !listEl) return;

    const modesCfg = state.config.home_assistant?.modes || {};
    const entityId = String(modesCfg.entity_id || '').trim();
    if (entityId && isEntityIdBlocked(entityId)) {
      card.classList.add('hidden');
      return;
    }

    let options = Array.isArray(modesCfg.options) ? modesCfg.options.slice() : [];
    if (!options.length && entityId && state.ha[entityId]?.attributes?.options) {
      options = state.ha[entityId].attributes.options.map((opt) => ({
        label: String(opt),
        option: String(opt),
      }));
    }

    options = options.filter((o) => {
      if (!o) return false;
      if (o.script && isEntityIdBlocked(o.script)) return false;
      return Boolean(o.label || o.option || o.script);
    });

    if (!options.length) {
      card.classList.add('hidden');
      return;
    }

    card.classList.remove('hidden');
    if (lblEl) {
      lblEl.innerHTML = `${icon('home')} <span>${esc(modesCfg.label || tr('remote.home_mode', 'Home Mode'))}</span>`;
    }

    const currentOpt = entityId && state.ha[entityId] ? String(state.ha[entityId].state || '') : '';
    listEl.innerHTML = options.map((opt, idx) => {
      const label = String(opt.label || opt.option || opt.script || '');
      const isActive = Boolean(currentOpt && opt.option && currentOpt === String(opt.option));
      return `
        <button class="r-chip ${isActive ? 'active' : ''}" type="button" data-mode-idx="${idx}">
          ${opt.icon ? icon(opt.icon) : ''}
          <span>${esc(label)}</span>
        </button>
      `;
    }).join('');

    listEl.querySelectorAll('[data-mode-idx]').forEach((btn) => {
      btn.onclick = () => {
        const opt = options[Number(btn.dataset.modeIdx)];
        if (!opt) return;
        const label = String(opt.label || opt.option || '');
        if (opt.script) {
          const svc = String(opt.script).replace(/^script\./, '');
          callHA('script', svc, {}, label);
        } else if (entityId && opt.option) {
          const domain = entityId.includes('.') ? entityId.split('.')[0] : 'input_select';
          callHA(domain, 'select_option', { entity_id: entityId, option: opt.option }, label);
        }
      };
    });
  }

  function renderScenes() {
    const card = $('r-scenes-card');
    const grid = $('r-scenes-grid');
    if (!card || !grid) return;

    const cfgScenes = state.config.home_assistant?.scenes || [];
    const cfgScripts = state.config.home_assistant?.scripts || [];
    const items = [];

    if (Array.isArray(cfgScenes) && cfgScenes.length) {
      cfgScenes.forEach((s) => {
        if (!s) return;
        if (typeof s === 'string') {
          if (!isEntityIdBlocked(s)) {
            items.push({ entity_id: s, label: friendlyEntityName(s, state.ha[s]), icon: 'sparkles', kind: 'scene' });
          }
          return;
        }
        if (isBlockedEntityCall(s)) return;
        const eid = String(s.entity_id || '').trim();
        items.push({
          entity_id: eid,
          domain: s.domain || '',
          service: s.service || '',
          service_data: s.service_data || null,
          label: String(s.label || friendlyEntityName(eid || s.service, state.ha[eid])),
          icon: s.icon || 'sparkles',
          kind: 'scene',
        });
      });
    }

    if (Array.isArray(cfgScripts) && cfgScripts.length) {
      cfgScripts.forEach((s) => {
        if (!s) return;
        if (typeof s === 'string') {
          if (!isEntityIdBlocked(s)) {
            items.push({ entity_id: s.startsWith('script.') ? s : `script.${s}`, label: friendlyEntityName(s, state.ha[s]), icon: 'zap', kind: 'script' });
          }
          return;
        }
        if (isBlockedEntityCall(s)) return;
        const eid = String(s.entity_id || '').trim();
        const svc = String(s.service || s.script || '').trim();
        items.push({
          entity_id: eid,
          domain: s.domain || 'script',
          service: svc,
          service_data: s.service_data || null,
          label: String(s.label || friendlyEntityName(eid || svc, state.ha[eid])),
          icon: s.icon || 'zap',
          kind: 'script',
        });
      });
    }

    // Auto-discover up to 10 scene.* entities if neither scenes nor scripts are configured
    if (!items.length) {
      Object.entries(state.ha || {})
        .filter(([eid]) => eid.startsWith('scene.') && !isEntityIdBlocked(eid))
        .map(([eid, ent]) => ({
          entity_id: eid,
          label: friendlyEntityName(eid, ent),
          icon: 'sparkles',
          kind: 'scene',
        }))
        .sort((a, b) => a.label.localeCompare(b.label))
        .slice(0, 10)
        .forEach((s) => items.push(s));
    }

    if (!items.length) {
      card.classList.add('hidden');
      return;
    }

    card.classList.remove('hidden');
    const cols = items.length < 3 ? items.length : 3;
    grid.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;

    grid.innerHTML = items.map((item, idx) => `
      <button class="r-scene-tile" type="button" data-scene-idx="${idx}">
        ${icon(item.icon)}
        <span>${esc(item.label)}</span>
      </button>
    `).join('');

    grid.querySelectorAll('[data-scene-idx]').forEach((btn) => {
      btn.onclick = () => {
        const item = items[Number(btn.dataset.sceneIdx)];
        if (!item) return;
        const toast = tr('remote.scene_toast', `Scene: ${item.label}`, { name: item.label });
        if (item.domain && item.service) {
          const svc = item.service.replace(/^script\./, '');
          const data = item.service_data || (item.entity_id ? { entity_id: item.entity_id } : {});
          callHA(item.domain, svc, data, toast);
        } else if (item.entity_id) {
          const dom = item.entity_id.includes('.') ? item.entity_id.split('.')[0] : 'scene';
          callHA(dom, 'turn_on', { entity_id: item.entity_id }, toast);
        } else if (item.service) {
          callHA('script', item.service.replace(/^script\./, ''), {}, toast);
        }
      };
    });
  }

  function hasRgbLightAvailable() {
    const ambEnt = String(state.config.home_assistant?.ambilight_entity || '').trim();
    if (ambEnt && !isEntityIdBlocked(ambEnt)) return true;
    return Object.entries(state.ha || {}).some(([eid, ent]) => {
      if (!eid.startsWith('light.') || isEntityIdBlocked(eid)) return false;
      const attrs = (ent && ent.attributes) || {};
      const modes = Array.isArray(attrs.supported_color_modes) ? attrs.supported_color_modes : [];
      return Boolean(
        attrs.rgb_color ||
        modes.some((m) => ['rgb', 'rgbw', 'rgbww', 'hs', 'xy'].includes(String(m).toLowerCase()))
      );
    });
  }

  function renderToggles() {
    const card = $('r-toggles-card');
    const listEl = $('r-toggle-list');
    if (!card || !listEl) return;

    const cfg = state.config;
    const mods = cfg.modules || {};
    const rows = [];

    // Ambilight toggle (only if ambilight_entity/zones configured or RGB light detected)
    const ambZones = state.config.ambilight?.zones;
    if ((Array.isArray(ambZones) && ambZones.length) || hasRgbLightAvailable()) {
      const prof = state.tv.ambilight_profile || state.config.ambilight?.profile || 'vivid';
      const profLabel = prof === 'cinema' ? tr('ambilight.cinema', 'Cinema') : (prof === 'gaming' ? tr('ambilight.gaming', 'Reactive') : tr('ambilight.vivid', 'HyperHDR Vivid'));
      rows.push({
        id: 'r-ambilight-btn',
        icon: 'palette',
        title: tr('remote.ambilight', 'Ambilight'),
        sub: state.tv.ambilight_hue ? profLabel : tr('remote.ambilight_sub', 'Ambient TV lighting sync'),
        active: Boolean(state.tv.ambilight_hue),
        onClick: () => {
          const next = !state.tv.ambilight_hue;
          sendCmd('set_ambilight', { enabled: next });
          showToast(next ? tr('remote.ambilight_on', 'Ambilight enabled') : tr('remote.ambilight_off', 'Ambilight disabled'), false, 'palette');
        },
      });
    }

    // Camera Privacy toggle (only if modules.camera and privacy_entity defined)
    const privacyEntity = String(cfg.camera?.privacy_entity || '').trim();
    if (mods.camera && privacyEntity && !isEntityIdBlocked(privacyEntity)) {
      const ent = state.ha[privacyEntity];
      const domain = privacyEntity.includes('.') ? privacyEntity.split('.')[0] : 'input_boolean';
      rows.push({
        id: 'r-privacy-btn',
        icon: 'eye-off',
        title: tr('remote.privacy_mode', 'Privacy Mode'),
        sub: tr('remote.privacy_sub', 'Hide camera feed'),
        active: Boolean(ent && ent.state === 'on'),
        onClick: () => {
          callHA(domain, 'toggle', { entity_id: privacyEntity }, tr('remote.privacy_toggled', 'Privacy mode toggled'));
        },
      });
    }

    // Camera PiP toggle (only if modules.camera)
    if (mods.camera) {
      rows.push({
        id: 'r-home-pip-btn',
        icon: 'camera',
        title: tr('remote.camera_pip', 'Camera PiP'),
        sub: tr('remote.camera_pip_sub', 'Show picture-in-picture on TV'),
        active: Boolean(state.tv.pip_active),
        onClick: () => toggleCameraPip(),
      });
    }

    // Custom HA toggles from config
    const cfgToggles = cfg.home_assistant?.toggles || [];
    if (Array.isArray(cfgToggles)) {
      cfgToggles.forEach((t) => {
        if (!t) return;
        const eid = typeof t === 'string' ? t.trim() : String(t.entity_id || '').trim();
        if (!eid || isEntityIdBlocked(eid)) return;
        const ent = state.ha[eid];
        const domain = eid.includes('.') ? eid.split('.')[0] : 'switch';
        const title = (typeof t === 'object' && t.label) ? String(t.label) : friendlyEntityName(eid, ent);
        const sub = (typeof t === 'object' && t.subtitle) ? String(t.subtitle) : '';
        rows.push({
          id: '',
          icon: (typeof t === 'object' && t.icon) ? String(t.icon) : 'sliders',
          title,
          sub,
          active: Boolean(ent && ent.state === 'on'),
          onClick: () => {
            callHA(domain, 'toggle', { entity_id: eid }, title);
          },
        });
      });
    }

    if (!rows.length) {
      card.classList.add('hidden');
      return;
    }

    card.classList.remove('hidden');
    listEl.innerHTML = rows.map((row, idx) => `
      <button ${row.id ? `id="${esc(row.id)}"` : ''} class="r-toggle-row ${row.active ? 'active' : ''}" type="button" data-toggle-idx="${idx}">
        <div class="r-toggle-meta">
          ${icon(row.icon)}
          <div>
            <div class="r-toggle-title">${esc(row.title)}</div>
            ${row.sub ? `<div class="r-toggle-sub">${esc(row.sub)}</div>` : ''}
          </div>
        </div>
        <span class="r-switch" aria-hidden="true"></span>
      </button>
    `).join('');

    listEl.querySelectorAll('[data-toggle-idx]').forEach((btn) => {
      btn.onclick = () => {
        const row = rows[Number(btn.dataset.toggleIdx)];
        if (row && typeof row.onClick === 'function') row.onClick();
      };
    });
  }

  function renderShortcuts() {
    const card = $('r-shortcuts-card');
    const grid = $('r-shortcuts-grid');
    if (!card || !grid) return;

    const cfg = state.config;
    const mods = cfg.modules || {};
    const shortcuts = [];

    if (mods.gaming) {
      const gamingTitle = cfg.gaming?.title || tr('remote.gaming', 'Game Streaming');
      shortcuts.push({
        icon: 'gamepad',
        label: gamingTitle,
        onClick: () => {
          sendCmd('launch_app', { app: 'gaming' });
          showToast(`TV: ${gamingTitle}`, false, 'gamepad');
        },
      });
      shortcuts.push({
        icon: 'stop',
        label: tr('remote.exit_gaming', 'Exit Gaming'),
        onClick: () => {
          sendCmd('kyber_exit', { stop_container: Boolean(cfg.gaming?.has_container_control) });
          showToast(tr('remote.gaming_stopped', 'Gaming session stopped'), false, 'stop');
        },
      });
    }

    if (mods.immich_kiosk) {
      shortcuts.push({
        icon: 'image',
        label: tr('remote.photo_kiosk', 'Photo Kiosk'),
        onClick: () => {
          sendCmd('immich_kiosk_open');
          showToast(tr('remote.photo_kiosk_opened', 'Photo Kiosk opened'), false, 'image');
        },
      });
    }

    if (mods.airplay) {
      shortcuts.push({
        icon: 'airplay',
        label: 'AirPlay',
        onClick: () => {
          sendCmd('launch_app', { app: 'airplay' });
          showToast('TV: AirPlay', false, 'airplay');
        },
      });
    }

    if (mods.photos) {
      const photosLbl = tr('remote.photos', 'Photos');
      shortcuts.push({
        icon: 'image',
        label: photosLbl,
        onClick: () => {
          sendCmd('launch_app', { app: 'photos' });
          showToast(`TV: ${photosLbl}`, false, 'image');
        },
      });
    }

    if (mods.camera) {
      const camLbl = cfg.camera?.title || tr('remote.camera', 'Camera');
      shortcuts.push({
        icon: 'camera',
        label: camLbl,
        onClick: () => {
          sendCmd('launch_app', { app: 'camera' });
          showToast(`TV: ${camLbl}`, false, 'camera');
        },
      });
    }

    if (!shortcuts.length) {
      card.classList.add('hidden');
      return;
    }

    card.classList.remove('hidden');
    grid.style.gridTemplateColumns = shortcuts.length === 1 ? '1fr' : 'repeat(2, minmax(0, 1fr))';
    grid.innerHTML = shortcuts.map((s, idx) => `
      <button class="r-shortcut-btn" type="button" data-shortcut-idx="${idx}">
        ${icon(s.icon)}
        <span>${esc(s.label)}</span>
      </button>
    `).join('');

    grid.querySelectorAll('[data-shortcut-idx]').forEach((btn) => {
      btn.onclick = () => {
        const s = shortcuts[Number(btn.dataset.shortcutIdx)];
        if (s && typeof s.onClick === 'function') s.onClick();
      };
    });
  }

  function renderSleepTimer() {
    const chipsEl = $('r-sleep-chips');
    const valEl = $('r-sleep-val');
    if (!chipsEl) return;

    const mins = Number(state.tv.sleep_timer_minutes || 0);
    const endEp = Boolean(state.tv.sleep_at_end_of_episode);

    if (valEl) {
      if (endEp) {
        valEl.textContent = tr('remote.end_of_episode', 'End of Episode');
      } else if (mins > 0) {
        valEl.textContent = `${mins} min`;
      } else {
        valEl.textContent = tr('remote.off', 'Off');
      }
    }

    const presets = [
      { mins: 0, ep: false, label: tr('remote.off', 'Off') },
      { mins: 15, ep: false, label: '15m' },
      { mins: 30, ep: false, label: '30m' },
      { mins: 60, ep: false, label: '60m' },
      { mins: 90, ep: false, label: '90m' },
      { mins: 0, ep: true, label: tr('remote.end_of_episode', 'End of Episode') },
    ];

    chipsEl.innerHTML = presets.map((p, idx) => {
      const isAct = p.ep ? endEp : (!endEp && mins === p.mins);
      return `<button class="r-chip ${isAct ? 'active' : ''}" type="button" data-sleep-idx="${idx}">${esc(p.label)}</button>`;
    }).join('');

    chipsEl.querySelectorAll('[data-sleep-idx]').forEach((btn) => {
      btn.onclick = () => {
        const p = presets[Number(btn.dataset.sleepIdx)];
        if (!p) return;
        sendCmd('set_sleep_timer', { minutes: p.mins, end_of_episode: p.ep });
        if (p.ep) {
          showToast(tr('remote.end_of_episode', 'End of Episode'), false, 'alarm');
        } else if (p.mins > 0) {
          showToast(tr('remote.sleep_set', `Sleep in ${p.mins} min`, { mins: p.mins }), false, 'alarm');
        } else {
          showToast(tr('remote.sleep_off', 'Sleep timer off'), false, 'alarm');
        }
      };
    });
  }

  function screensaverLabel(rawMode) {
    const low = String(rawMode || '').toLowerCase();
    if (low.includes('immich') || low.includes('souvenir') || low.includes('memor')) {
      return tr('remote.screensaver_immich', 'Immich Memories');
    }
    if (low.includes('poster') || low.includes('affiche') || low.includes('cin')) {
      return tr('remote.screensaver_posters', 'Cinema Posters');
    }
    if (low.includes('clock') || low.includes('horloge') || low.includes('ambient')) {
      return tr('remote.screensaver_clock', 'Ambient Clock');
    }
    if (low.includes('fire') || low.includes('chemin')) {
      return tr('remote.screensaver_fireplace', 'Fireplace');
    }
    return String(rawMode || '');
  }

  function isImmichScreensaverMode(mode) {
    const low = String(mode || '').toLowerCase();
    return low.includes('immich') || low.includes('souvenir') || low.includes('memor');
  }

  function renderScreensaver() {
    const chipsEl = $('r-screensaver-chips');
    if (!chipsEl) return;

    const mods = state.config.modules || {};
    const rawModes = state.screensaverModes.length
      ? state.screensaverModes.slice()
      : ['Immich Memories', 'Cinema Posters', 'Ambient Clock', 'Fireplace'];

    const modes = rawModes.filter((m) => mods.photos || !isImmichScreensaverMode(m));
    const current = String(state.tv.screensaver_mode || modes[0] || '');

    chipsEl.innerHTML = modes.map((mode) => `
      <button class="r-chip ${mode === current ? 'active' : ''}" type="button" data-ss-mode="${esc(mode)}">
        ${esc(screensaverLabel(mode))}
      </button>
    `).join('');

    chipsEl.querySelectorAll('[data-ss-mode]').forEach((btn) => {
      btn.onclick = () => {
        const mode = btn.dataset.ssMode;
        sendCmd('set_screensaver_mode', { mode });
        showToast(screensaverLabel(mode), false, 'image');
      };
    });
  }

  function renderHome() {
    renderLights();
    renderModes();
    renderScenes();
    renderToggles();
    renderShortcuts();
    renderSleepTimer();
    renderScreensaver();
  }

  // =========================================================================
  // Tab 1: Siri Remote Touchpad Gestures + Right Volume Rail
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
        hint.textContent = tr('remote.touch_hint', 'Swipe · Tap OK · 2× Play/Pause');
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
        flashHint(tr('remote.play_pause', 'Play / Pause'));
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

    // Mode Toggle (Touch vs D-Pad)
    function setPadMode(mode) {
      const isDpad = mode === 'dpad';
      $('r-mode-touch').classList.toggle('active', !isDpad);
      $('r-mode-dpad').classList.toggle('active', isDpad);
      $('r-touchpad').classList.toggle('hidden', isDpad);
      $('r-dpad').classList.toggle('hidden', !isDpad);
      $('r-pad-stage').classList.toggle('dpad-mode', isDpad);
      try {
        localStorage.setItem('tvhub_remote_pad_mode', isDpad ? 'dpad' : 'touch');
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
      if (localStorage.getItem('tvhub_remote_pad_mode') === 'dpad') {
        setPadMode('dpad');
      }
    } catch (_) {}
  }

  // =========================================================================
  // Tab 1: Physical Keys, Home Long-Press, Seek & Zapping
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
        if (label) showToast(`TV: ${label}`);
      };
    });

    $('r-cc-btn').onclick = () => sendCmd('control_center');
    $('r-power-btn').onclick = () => sendCmd('power_toggle');
    $('r-ch-down').onclick = () => sendCmd('channel_down');
    $('r-ch-up').onclick = () => sendCmd('channel_up');
    $('r-vol-down').onclick = () => sendCmd('volume_down', { delta: -5 });
    $('r-vol-up').onclick = () => sendCmd('volume_up', { delta: 5 });
    $('r-mute-btn').onclick = () => sendCmd('mute');

    $('r-pip-btn').onclick = toggleCameraPip;
    $('r-quick-pip-btn').onclick = toggleCameraPip;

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
        showToast(tr('remote.control_center', 'Control Center'), false, 'sliders');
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
  // Tab 2: Media (Live TV, YouTube, Cinema, Radios)
  // =========================================================================
  function channelMonogram(ch) {
    if (ch && ch.monogram) return String(ch.monogram).toUpperCase().slice(0, 4);
    const words = String(ch?.name || 'TV')
      .replace(/[^A-Za-z0-9\s]/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (words.length >= 2) {
      const compact = words.map((w) => (/^\d+$/.test(w) ? w : w[0])).join('').toUpperCase();
      if (compact.length >= 2) return compact.slice(0, 4);
    }
    const clean = String(ch?.name || 'TV').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    return clean.slice(0, 4) || 'TV';
  }

  async function loadCatalog(force = false) {
    if (state.catalogLoading) return;
    if (state.catalogLoaded && !force) return;
    state.catalogLoading = true;

    const mods = state.config.modules || {};
    const refreshBtn = $('r-media-refresh');
    if (refreshBtn) refreshBtn.innerHTML = icon('loader', 'ico-spin');

    let catalog = null;
    try {
      catalog = await apiJson('/api/remote/catalog');
    } catch (_) {
      catalog = null;
    }

    if (catalog) {
      if (mods.iptv && Array.isArray(catalog.channels)) state.channels = catalog.channels;
      if (mods.music && Array.isArray(catalog.radios)) state.radios = catalog.radios;
      if (mods.jellyfin && Array.isArray(catalog.resume)) state.resume = catalog.resume;
      if (mods.youtube && Array.isArray(catalog.youtube_trending) && catalog.youtube_trending.length) {
        const firstCat = state.ytCategories.find((c) => !c.isHistory);
        if (firstCat) state.ytCache[firstCat.id] = catalog.youtube_trending;
      }
    }

    const fallbacks = [];
    if (mods.iptv && !state.channels.length) {
      fallbacks.push(
        apiJson('/api/iptv/channels')
          .then((d) => { if (Array.isArray(d.channels)) state.channels = d.channels; })
          .catch(() => {})
      );
    }
    if (mods.music && !state.radios.length) {
      fallbacks.push(
        apiJson('/api/music/overview')
          .then((d) => { if (Array.isArray(d.radios)) state.radios = d.radios; })
          .catch(() => {})
      );
    }
    if (mods.jellyfin && !state.resume.length) {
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

    if (mods.iptv) renderChannels();
    if (mods.music) renderRadios();
    if (mods.jellyfin) renderResume();

    if (state.activeMediaTab === 'youtube' && mods.youtube) {
      loadYouTubeCategory(state.ytCategory, force);
    } else if (state.activeMediaTab === 'cinema' && mods.jellyfin && (!state.jfLoaded || force)) {
      const qEl = $('r-jf-query');
      searchJellyfin(qEl ? qEl.value.trim() : '');
    }
  }

  function renderChannels() {
    const catsEl = $('r-tv-cats');
    const gridEl = $('r-tv-grid');
    if (!catsEl || !gridEl) return;

    const filter = ($('r-tv-filter').value || '').trim().toLowerCase();
    $('r-tv-filter-clear').classList.toggle('hidden', !filter);

    const catSet = new Set([ALL_CAT]);
    state.channels.forEach((c) => {
      if (c.category) catSet.add(c.category);
    });
    const cats = Array.from(catSet);
    if (!catSet.has(state.tvCategory)) state.tvCategory = ALL_CAT;

    catsEl.innerHTML = cats.map((cat) => `
      <button class="r-chip ${cat === state.tvCategory ? 'active' : ''}" type="button" data-tv-cat="${esc(cat)}">
        ${esc(cat === ALL_CAT ? tr('remote.all', 'All') : cat)}
      </button>
    `).join('');
    catsEl.querySelectorAll('[data-tv-cat]').forEach((b) => {
      b.onclick = () => {
        haptic(8);
        state.tvCategory = b.dataset.tvCat;
        renderChannels();
      };
    });

    const filtered = state.channels.filter((ch) => {
      if (state.tvCategory !== ALL_CAT && ch.category !== state.tvCategory) return false;
      if (!filter) return true;
      const hay = `${ch.name || ''} ${ch.category || ''} ${ch.id || ''}`.toLowerCase();
      return hay.includes(filter);
    });

    if (!filtered.length) {
      gridEl.innerHTML = `<div class="r-empty" style="grid-column:1/-1;">${icon('tv')}<span>${esc(tr('remote.no_channels', 'No channels found'))}</span></div>`;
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
            <div class="r-ch-meta">${esc(ch.category || tr('remote.live', 'Live'))}${ch.quality ? ` · ${esc(ch.quality)}` : ''}</div>
          </div>
        </button>
      `;
    }).join('');

    gridEl.querySelectorAll('[data-ch-id]').forEach((btn) => {
      btn.onclick = () => {
        const chId = btn.dataset.chId;
        const chName = btn.dataset.chName;
        sendCmd('play_iptv', { channel_id: chId });
        showToast(`${tr('remote.live_tv', 'Live TV')}: ${chName}`, false, 'tv');
      };
    });
  }

  async function loadYouTubeCategory(cat, force = false) {
    if (!cat && state.ytCategories.length) cat = state.ytCategories[0].id;
    state.ytCategory = cat;
    const catsWrap = $('r-yt-cats');
    if (catsWrap) {
      catsWrap.querySelectorAll('[data-yt-cat]').forEach((b) => {
        b.classList.toggle('active', b.dataset.ytCat === cat);
      });
    }

    if (!force && cat !== 'history' && Array.isArray(state.ytCache[cat]) && state.ytCache[cat].length) {
      state.ytItems = state.ytCache[cat];
      renderYouTubeGrid();
      return;
    }

    const grid = $('r-yt-grid');
    if (grid) {
      grid.innerHTML = `<div class="r-empty" style="grid-column:1/-1;">${icon('loader', 'ico-spin')}<span>${esc(tr('remote.loading_youtube', 'Loading YouTube…'))}</span></div>`;
    }

    let items = [];
    if (cat === 'history') {
      try {
        const data = await apiJson('/api/youtube/history');
        items = data.items || data.videos || (Array.isArray(data) ? data : []);
      } catch (_) {
        items = [];
      }
    } else {
      try {
        const data = await apiJson(`/api/youtube/feed?category=${encodeURIComponent(cat)}&limit=16`);
        items = data.items || data.videos || (Array.isArray(data) ? data : []);
      } catch (_) {
        items = [];
      }

      if (!items.length) {
        const catObj = state.ytCategories.find((c) => c.id === cat);
        const fallbackQ = (catObj && catObj.query) || cat;
        try {
          const data = await apiJson(`/api/youtube/search?q=${encodeURIComponent(fallbackQ)}&limit=12`);
          items = data.items || data.videos || (Array.isArray(data) ? data : []);
        } catch (_) {
          items = [];
        }
      }
      state.ytCache[cat] = items;
    }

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
    if (grid) {
      grid.innerHTML = `<div class="r-empty" style="grid-column:1/-1;">${icon('loader', 'ico-spin')}<span>${esc(tr('remote.searching', `Searching "${clean}"…`, { q: clean }))}</span></div>`;
    }
    const catsWrap = $('r-yt-cats');
    if (catsWrap) catsWrap.querySelectorAll('[data-yt-cat]').forEach((b) => b.classList.remove('active'));

    try {
      const data = await apiJson(`/api/youtube/search?q=${encodeURIComponent(clean)}&limit=12`);
      state.ytItems = data.items || data.videos || (Array.isArray(data) ? data : []);
    } catch (err) {
      state.ytItems = [];
      showToast(err.message || tr('remote.youtube_error', 'YouTube search unavailable'), true);
    }
    renderYouTubeGrid();
  }

  function renderYouTubeGrid() {
    const grid = $('r-yt-grid');
    if (!grid) return;
    if (!state.ytItems.length) {
      grid.innerHTML = `<div class="r-empty" style="grid-column:1/-1;">${icon('youtube')}<span>${esc(tr('remote.no_videos', 'No videos found'))}</span></div>`;
      return;
    }

    grid.innerHTML = state.ytItems.map((v, idx) => {
      const thumb = safeUrl(v.thumbnail || (v.id ? `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg` : ''));
      const dur = Number(v.duration || 0);
      const url = v.webpage_url || v.url || (v.id ? `https://www.youtube.com/watch?v=${v.id}` : '');
      const title = v.title || 'YouTube';
      return `
        <button class="r-yt-card" type="button" data-yt-idx="${idx}" data-yt-url="${esc(url)}" data-yt-title="${esc(title)}">
          <div class="r-yt-thumb">
            ${thumb ? `<img src="${esc(thumb)}" loading="lazy" alt="" />` : ''}
            ${dur > 0 ? `<span class="r-yt-dur">${esc(fmtDur(dur))}</span>` : ''}
          </div>
          <div class="r-yt-meta">
            <div class="r-yt-title">${esc(title)}</div>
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
        : (item.year ? String(item.year) : (item.runtime_minutes ? `${item.runtime_minutes} min` : tr('remote.continue_watching', 'Continue Watching')));
      const name = item.name || tr('remote.untitled', 'Untitled');
      return `
        <button class="r-resume-card" type="button" data-jf-play="${esc(item.id)}" data-jf-title="${esc(name)}">
          <div class="r-resume-img">
            ${img ? `<img src="${esc(img)}" loading="lazy" alt="" />` : ''}
            ${pct > 1 ? `<div class="r-prog-bar"><span style="width:${pct}%"></span></div>` : ''}
          </div>
          <div class="r-resume-meta">
            <div class="r-resume-title">${esc(name)}</div>
            <div class="r-resume-sub">${esc(sub)}</div>
          </div>
        </button>
      `;
    }).join('');

    row.querySelectorAll('[data-jf-play]').forEach((btn) => {
      btn.onclick = () => {
        sendCmd('play_jellyfin', { item_id: btn.dataset.jfPlay });
        showToast(tr('remote.playing_named', `Playing on TV: ${btn.dataset.jfTitle}`, { title: btn.dataset.jfTitle }), false, 'film');
      };
    });
  }

  async function searchJellyfin(query) {
    const grid = $('r-jf-grid');
    const lbl = $('r-jf-list-lbl');
    if (!grid) return;

    const clean = (query || '').trim();
    const clearBtn = $('r-jf-clear');
    if (clearBtn) clearBtn.classList.toggle('hidden', !clean);
    if (lbl) {
      lbl.innerHTML = clean
        ? `${icon('search')} ${esc(tr('remote.results_for', `Results "${clean}"`, { q: clean }))}`
        : `${icon('film')} ${esc(tr('remote.library', 'Library'))}`;
    }
    grid.innerHTML = `<div class="r-empty">${icon('loader', 'ico-spin')}<span>${esc(tr('remote.loading_library', 'Loading library…'))}</span></div>`;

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
      showToast(err.message || tr('remote.library_unavailable', 'Media library unavailable'), true);
    }
    renderJellyfinList();
  }

  function renderJellyfinList() {
    const grid = $('r-jf-grid');
    if (!grid) return;
    if (!state.jfItems.length) {
      grid.innerHTML = `<div class="r-empty">${icon('film')}<span>${esc(tr('remote.no_titles', 'No titles found'))}</span></div>`;
      return;
    }

    const detailTitle = tr('remote.open_details_tv', 'Open details on TV');
    const playTitle = tr('remote.play_on_tv', 'Play on TV');

    grid.innerHTML = state.jfItems.map((item) => {
      const img = safeUrl(item.poster_url || item.series_poster_url || item.backdrop_url);
      const typeLbl = item.type === 'Series'
        ? tr('remote.series', 'Series')
        : (item.type === 'Episode' ? tr('remote.episode', 'Episode') : tr('remote.movie', 'Movie'));
      const metaParts = [typeLbl];
      if (item.year) metaParts.push(String(item.year));
      if (item.runtime_minutes) metaParts.push(`${item.runtime_minutes} min`);
      const name = item.name || tr('remote.untitled', 'Untitled');
      return `
        <div class="r-jf-item">
          <button class="r-jf-main" type="button" data-jf-play="${esc(item.id)}" data-jf-title="${esc(name)}">
            <div class="r-jf-poster">
              ${img ? `<img src="${esc(img)}" loading="lazy" alt="" />` : icon('film')}
            </div>
            <div class="r-jf-info">
              <div class="r-jf-title">${esc(name)}</div>
              <div class="r-jf-sub">
                <span>${esc(metaParts.join(' · '))}</span>
                ${item.rating ? `<span>·</span>${icon('star')}<span>${esc(item.rating)}</span>` : ''}
              </div>
            </div>
          </button>
          <div class="r-jf-actions">
            <button class="r-jf-detail-btn" type="button" title="${esc(detailTitle)}" aria-label="${esc(detailTitle)}" data-jf-detail="${esc(item.id)}" data-jf-title="${esc(name)}">
              ${icon('list', 'ico-sm')}
            </button>
            <button class="r-jf-play-btn" type="button" title="${esc(playTitle)}" aria-label="${esc(playTitle)}" data-jf-play="${esc(item.id)}" data-jf-title="${esc(name)}">
              ${icon('play', 'ico-sm')}
            </button>
          </div>
        </div>
      `;
    }).join('');

    grid.querySelectorAll('[data-jf-play]').forEach((btn) => {
      btn.onclick = () => {
        sendCmd('play_jellyfin', { item_id: btn.dataset.jfPlay });
        showToast(tr('remote.playing_named', `Playing on TV: ${btn.dataset.jfTitle}`, { title: btn.dataset.jfTitle }), false, 'film');
      };
    });

    grid.querySelectorAll('[data-jf-detail]').forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        sendCmd('open_detail', { item_id: btn.dataset.jfDetail });
        showToast(tr('remote.details_toast', `TV Details: ${btn.dataset.jfTitle}`, { title: btn.dataset.jfTitle }), false, 'list');
      };
    });
  }

  function renderRadios() {
    const grid = $('r-radios-grid');
    if (!grid) return;
    if (!state.radios.length) {
      grid.innerHTML = `<div class="r-empty">${icon('music')}<span>${esc(tr('remote.no_radios', 'No stations available'))}</span></div>`;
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
            <div class="r-radio-sub">${esc(r.subtitle || r.genre || tr('remote.hifi_stream', 'Hi-Fi Stream'))}</div>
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
          subtitle: r.subtitle || r.genre || tr('remote.hifi_stream', 'Hi-Fi Stream'),
        });
        showToast(`Radio: ${r.name}`, false, 'music');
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
        switchMediaTab(btn.dataset.mediaTab, true);
      };
    });

    $('r-media-refresh').onclick = () => {
      haptic(10);
      loadCatalog(true);
    };

    // Live TV Filter
    $('r-tv-filter').addEventListener('input', () => renderChannels());
    $('r-tv-filter-clear').onclick = () => {
      $('r-tv-filter').value = '';
      renderChannels();
    };

    // YouTube Search & URL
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

    // Cinema Live Search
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
  // Tab 3: Home Static Handlers (All Lights Off, Screensaver Start)
  // =========================================================================
  function initHomeTab() {
    const allOffBtn = $('r-lights-off-btn');
    if (allOffBtn) {
      allOffBtn.onclick = () => {
        const ids = state.renderedLightIds.filter((id) => !isEntityIdBlocked(id));
        if (!ids.length) return;
        callHA('light', 'turn_off', { entity_id: ids }, tr('remote.all_lights_off', 'All lights turned off'));
      };
    }

    const ssStartBtn = $('r-screensaver-start-btn');
    if (ssStartBtn) {
      ssStartBtn.onclick = () => {
        sendCmd('screensaver');
        showToast(tr('remote.screensaver_started', 'Screensaver started'), false, 'image');
      };
    }
  }

  // =========================================================================
  // Tab 4: Live TV Keyboard + Cinema Search + URL + Home Assistant AI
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
    renderAIReply(clean, tr('remote.ai_thinking', 'Thinking…'));

    const askBtn = $('r-ask-btn');
    if (askBtn) askBtn.disabled = true;
    try {
      const res = await apiJson('/api/ha/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: clean }),
      });
      renderAIReply(clean, res.reply || tr('remote.ai_done', 'Command executed.'));
    } catch (err) {
      renderAIReply(clean, err.message || tr('remote.ai_unavailable', 'Assistant unavailable'));
    } finally {
      if (askBtn) askBtn.disabled = false;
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
      showToast(tr('remote.confirm_sent', 'Confirm sent'), false, 'check');
    };

    $('r-kbd-clear').onclick = () => {
      haptic(10);
      kbdInput.value = '';
      sendLiveText('');
      kbdInput.focus();
    };

    const cinemaSearchForm = $('r-input-cinema-form');
    if (cinemaSearchForm) {
      cinemaSearchForm.addEventListener('submit', (e) => {
        e.preventDefault();
        if (!state.config.modules?.jellyfin) return;
        const q = ($('r-input-cinema-query').value || '').trim();
        haptic(10);
        switchTab('media');
        switchMediaTab('cinema', false);
        const jfInput = $('r-jf-query');
        if (jfInput) jfInput.value = q;
        searchJellyfin(q);
      });
    }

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

    const micBtn = $('r-mic-btn');
    const micLbl = $('r-mic-label');

    micBtn.onclick = () => {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) {
        $('r-ai-input').focus();
        showToast(tr('remote.voice_unsupported', 'Voice dictation is not supported in this browser'), true, 'mic');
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
      rec.lang = state.lang === 'fr' ? 'fr-FR' : 'en-US';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      state.speechRec = rec;
      micBtn.classList.add('listening');
      micLbl.textContent = tr('remote.listening', 'Listening…');

      rec.onresult = (ev) => {
        const transcript = ev.results && ev.results[0] && ev.results[0][0] ? ev.results[0][0].transcript : '';
        if (transcript) {
          $('r-ai-input').value = transcript;
          askAI(transcript);
        }
      };
      rec.onerror = () => {
        showToast(tr('remote.mic_interrupted', 'Microphone interrupted'), true, 'mic');
      };
      rec.onend = () => {
        state.speechRec = null;
        micBtn.classList.remove('listening');
        micLbl.textContent = tr('remote.dictate', 'Dictate');
      };
      try {
        rec.start();
      } catch (_) {
        state.speechRec = null;
        micBtn.classList.remove('listening');
        micLbl.textContent = tr('remote.dictate', 'Dictate');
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
        switchTab(target);
      };
    });
  }

  // =========================================================================
  // Boot
  // =========================================================================
  async function boot() {
    hydrateIcons(document);
    initTabs();
    initTouchpad();
    initRemoteKeys();
    initMediaTab();
    initHomeTab();
    initInputTab();
    await loadInitialBootData();
    connectWS();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
