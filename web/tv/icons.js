(function () {
  'use strict';

  const FILLED_ICONS = new Set(['play', 'pause', 'stop', 'star']);

  const PATHS = {
    tv: '<rect x="2" y="7" width="20" height="14" rx="2.5"/><polyline points="17 2 12 7 7 2"/>',
    film: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><line x1="7" y1="4" x2="7" y2="20"/><line x1="17" y1="4" x2="17" y2="20"/><line x1="3" y1="9.5" x2="7" y2="9.5"/><line x1="3" y1="14.5" x2="7" y2="14.5"/><line x1="17" y1="9.5" x2="21" y2="9.5"/><line x1="17" y1="14.5" x2="21" y2="14.5"/>',
    music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 16l-5.2-5.2a1.5 1.5 0 0 0-2.1 0L7 17.5"/>',
    gamepad: '<rect x="2" y="6" width="20" height="12" rx="4"/><line x1="6.5" y1="12" x2="10.5" y2="12"/><line x1="8.5" y1="10" x2="8.5" y2="14"/><circle cx="15.5" cy="10.5" r="1" fill="currentColor" stroke="none"/><circle cx="17.5" cy="13.5" r="1" fill="currentColor" stroke="none"/>',
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5.5 9.5V20a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V9.5"/><path d="M9.5 21v-6a2.5 2.5 0 0 1 5 0v6"/>',
    camera: '<path d="M15 10l5-3v10l-5-3z"/><rect x="3" y="6.5" width="12" height="11" rx="2.5"/>',
    youtube: '<rect x="2.5" y="5.5" width="19" height="13" rx="3.5"/><polygon points="10 9.5 16 12 10 14.5" fill="currentColor" stroke="none"/>',
    airplay: '<path d="M5 17H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-1"/><polygon points="12 14 17 20 7 20" fill="currentColor" stroke="none"/>',
    globe: '<circle cx="12" cy="12" r="9.5"/><line x1="2.5" y1="12" x2="21.5" y2="12"/><path d="M12 2.5a14.5 14.5 0 0 1 0 19a14.5 14.5 0 0 1 0-19"/>',
    sparkles: '<path d="m12 3-1.6 4.4L6 9l4.4 1.6L12 15l1.6-4.4L18 9l-4.4-1.6Z"/><path d="M5 16l-.8 2.2L2 19l2.2.8L5 22l.8-2.2L8 19l-2.2-.8Z"/><path d="M19 3l-.6 1.6L17 5.2l1.4.6L19 7.4l.6-1.6L21 5.2l-1.4-.6Z"/>',
    layout: '<rect x="3" y="3" width="18" height="18" rx="2.5"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="9" y1="21" x2="9" y2="9"/>',
    pip: '<rect x="3" y="4" width="18" height="14" rx="2.5"/><rect x="12" y="10" width="7" height="5.5" rx="1" fill="currentColor" fill-opacity="0.35"/>',
    captions: '<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M7 11h4m-4 4h6m3-4h1.5m-1.5 4h1.5"/>',
    star: '<polygon points="12 2.5 14.9 8.4 21.4 9.3 16.7 13.9 17.8 20.4 12 17.3 6.2 20.4 7.3 13.9 2.6 9.3 9.1 8.4 12 2.5"/>',
    play: '<polygon points="6.5 4.5 19.5 12 6.5 19.5"/>',
    pause: '<rect x="6" y="4.5" width="4" height="15" rx="1"/><rect x="14" y="4.5" width="4" height="15" rx="1"/>',
    'play-pause': '<polygon points="4.5 5.5 12.5 12 4.5 18.5" fill="currentColor" stroke="none"/><line x1="15.5" y1="5.5" x2="15.5" y2="18.5"/><line x1="19.5" y1="5.5" x2="19.5" y2="18.5"/>',
    stop: '<rect x="5.5" y="5.5" width="13" height="13" rx="2"/>',
    'skip-back': '<polygon points="19 20 9 12 19 4 19 20" fill="currentColor" stroke="none"/><line x1="5" y1="19" x2="5" y2="5"/>',
    'skip-forward': '<polygon points="5 4 15 12 5 20 5 4" fill="currentColor" stroke="none"/><line x1="19" y1="5" x2="19" y2="19"/>',
    rewind: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><polyline points="3 3 3 8 8 8"/>',
    forward: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><polyline points="21 3 21 8 16 8"/>',
    'arrow-left': '<line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>',
    'chevron-up': '<polyline points="18 15 12 9 6 15"/>',
    'chevron-down': '<polyline points="6 9 12 15 18 9"/>',
    'chevron-left': '<polyline points="15 18 9 12 15 6"/>',
    'chevron-right': '<polyline points="9 18 15 12 9 6"/>',
    x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    power: '<path d="M12 2.5v9.5"/><path d="M18.4 6.6a9 9 0 1 1-12.8 0"/>',
    refresh: '<polyline points="23 4 23 10 17 10"/><path d="M20.5 15a9 9 0 1 1-2.6-9.6L23 10"/>',
    loader: '<path d="M21 12a9 9 0 1 1-6.2-8.56"/>',
    send: '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
    mic: '<rect x="9" y="2.5" width="6" height="11" rx="3"/><path d="M5 10.5a7 7 0 0 0 14 0"/><line x1="12" y1="17.5" x2="12" y2="21.5"/>',
    'volume-2': '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5.5a9.5 9.5 0 0 1 0 13"/>',
    'volume-1': '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/>',
    'volume-x': '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="22" y1="9.5" x2="16" y2="15.5"/><line x1="16" y1="9.5" x2="22" y2="15.5"/>',
    lightbulb: '<path d="M9 18h6"/><path d="M10 21.5h4"/><path d="M12 2.5a6.5 6.5 0 0 0-3.5 12c.7.6 1.2 1.4 1.3 2.5h4.4c.1-1.1.6-1.9 1.3-2.5A6.5 6.5 0 0 0 12 2.5Z"/>',
    bed: '<path d="M2 18V7"/><path d="M2 14h20v4"/><path d="M22 18v-5a2 2 0 0 0-2-2h-9v3"/><circle cx="6.5" cy="10.5" r="1.5"/>',
    moon: '<path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z"/>',
    sofa: '<path d="M4 11V7.5A2.5 2.5 0 0 1 6.5 5h11A2.5 2.5 0 0 1 20 7.5V11"/><path d="M2 12a2 2 0 0 1 2-2h1a2 2 0 0 1 2 2v2h10v-2a2 2 0 0 1 2-2h1a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-4Z"/><line x1="5" y1="18" x2="5" y2="20"/><line x1="19" y1="18" x2="19" y2="20"/>',
    wine: '<path d="M8 22h8"/><path d="M12 14v8"/><path d="M7 3h10l1 6a6 6 0 0 1-12 0l1-6Z"/>',
    zap: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
    waves: '<path d="M2 7c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2 2-2 4-2"/><path d="M2 12.5c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2 2-2 4-2"/><path d="M2 18c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2 2-2 4-2"/>',
    flame: '<path d="M12 2.5c2.8 3.2 5.5 6.2 5.5 10A5.5 5.5 0 1 1 6.5 12.5c0-1.6.7-3.2 1.7-4.5.3 1.4 1.3 2.3 2.3 2.3 0-2.6.6-5.2 1.5-7.8Z"/>',
    book: '<path d="M2 4.5h6.5a3.5 3.5 0 0 1 3.5 3.5v12a2.5 2.5 0 0 0-2.5-2.5H2Z"/><path d="M22 4.5h-6.5A3.5 3.5 0 0 0 12 8v12a2.5 2.5 0 0 1 2.5-2.5H22Z"/>',
    palette: '<circle cx="12" cy="12" r="9.5"/><circle cx="9" cy="9" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="9" r="1.2" fill="currentColor" stroke="none"/><circle cx="8" cy="14" r="1.2" fill="currentColor" stroke="none"/><circle cx="14.5" cy="15.5" r="1.7" fill="currentColor" stroke="none"/>',
    shield: '<path d="M12 2.5 4.5 5.5v6c0 4.8 3.2 8.7 7.5 10 4.3-1.3 7.5-5.2 7.5-10v-6Z"/>',
    eye: '<path d="M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
    'eye-off': '<path d="M9.9 5.2A10.6 10.6 0 0 1 12 5.5c6.2 0 10 6.5 10 6.5a17.6 17.6 0 0 1-3.3 4.1"/><path d="M6.6 6.6A17.7 17.7 0 0 0 2 12s3.8 6.5 10 6.5a10 10 0 0 0 4.8-1.2"/><line x1="3" y1="3" x2="21" y2="21"/>',
    calendar: '<rect x="3" y="4.5" width="18" height="16.5" rx="2.5"/><line x1="16" y1="2.5" x2="16" y2="6.5"/><line x1="8" y1="2.5" x2="8" y2="6.5"/><line x1="3" y1="9.5" x2="21" y2="9.5"/>',
    alarm: '<circle cx="12" cy="13" r="8"/><polyline points="12 9 12 13 14.8 14.8"/><line x1="5" y1="3.5" x2="2.5" y2="6"/><line x1="19" y1="3.5" x2="21.5" y2="6"/>',
    bot: '<rect x="4" y="7" width="16" height="12" rx="3.5"/><line x1="12" y1="3" x2="12" y2="7"/><circle cx="12" cy="2.5" r="1" fill="currentColor" stroke="none"/><circle cx="9" cy="12.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="12.5" r="1.2" fill="currentColor" stroke="none"/><line x1="9" y1="16" x2="15" y2="16"/>',
    'bar-chart': '<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>',
    server: '<rect x="3" y="3.5" width="18" height="7" rx="2"/><rect x="3" y="13.5" width="18" height="7" rx="2"/><circle cx="7" cy="7" r="1" fill="currentColor" stroke="none"/><circle cx="7" cy="17" r="1" fill="currentColor" stroke="none"/>',

    // --- Search, keyboard, live TV & player utilities ---
    search: '<circle cx="11" cy="11" r="7"/><line x1="20.5" y1="20.5" x2="16" y2="16"/>',
    keyboard: '<rect x="2" y="5.5" width="20" height="13" rx="2.5"/><path d="M6 9.5h.01M10 9.5h.01M14 9.5h.01M18 9.5h.01M6 12.5h.01M10 12.5h.01M14 12.5h.01M18 12.5h.01"/><line x1="7.5" y1="15.5" x2="16.5" y2="15.5"/>',
    history: '<path d="M3 12a9 9 0 1 0 2.64-6.36L3 8.3"/><polyline points="3 3.5 3 8.3 7.8 8.3"/><polyline points="12 7.5 12 12 15 14"/>',
    clock: '<circle cx="12" cy="12" r="9.5"/><polyline points="12 6.5 12 12 15.5 14"/>',
    list: '<line x1="9" y1="6" x2="21" y2="6"/><line x1="9" y1="12" x2="21" y2="12"/><line x1="9" y1="18" x2="21" y2="18"/><circle cx="4" cy="6" r="1.1" fill="currentColor" stroke="none"/><circle cx="4" cy="12" r="1.1" fill="currentColor" stroke="none"/><circle cx="4" cy="18" r="1.1" fill="currentColor" stroke="none"/>',
    sliders: '<line x1="21" y1="4" x2="14" y2="4"/><line x1="10" y1="4" x2="3" y2="4"/><line x1="21" y1="12" x2="12" y2="12"/><line x1="8" y1="12" x2="3" y2="12"/><line x1="21" y1="20" x2="16" y2="20"/><line x1="12" y1="20" x2="3" y2="20"/><line x1="14" y1="2" x2="14" y2="6"/><line x1="8" y1="10" x2="8" y2="14"/><line x1="16" y1="18" x2="16" y2="22"/>',
    'alert-circle': '<circle cx="12" cy="12" r="9.5"/><line x1="12" y1="7.5" x2="12" y2="12.5"/><line x1="12" y1="16.3" x2="12.01" y2="16.3"/>',
    trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 13.5a2 2 0 0 1-2 1.5H8a2 2 0 0 1-2-1.5L5 6"/><path d="M9.5 6V4a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/>',
    'corner-down-left': '<polyline points="9 10 4 15 9 20"/><path d="M20 4v7a4 4 0 0 1-4 4H4"/>',
    'chevrons-up': '<polyline points="17 11 12 6 7 11"/><polyline points="17 18 12 13 7 18"/>',
    'chevrons-down': '<polyline points="7 13 12 18 17 13"/><polyline points="7 6 12 11 17 6"/>',
    wifi: '<path d="M2 8.8a15 15 0 0 1 20 0"/><path d="M5 12.6a10 10 0 0 1 14 0"/><path d="M8.5 16.3a5 5 0 0 1 7 0"/><line x1="12" y1="20" x2="12.01" y2="20"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
  };

  function svg(name, extraClass) {
    const body = PATHS[name] || PATHS.tv;
    const fillAttr = FILLED_ICONS.has(name) ? 'currentColor' : 'none';
    const cls = ['ico', extraClass || ''].filter(Boolean).join(' ');
    return `<svg class="${cls}" viewBox="0 0 24 24" fill="${fillAttr}" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  }

  function hydrate(root) {
    const scope = root || document;
    scope.querySelectorAll('i[data-ico]').forEach((el) => {
      const name = el.getAttribute('data-ico') || 'tv';
      const extra = el.getAttribute('class') || '';
      const wrap = document.createElement('span');
      wrap.innerHTML = svg(name, extra);
      if (wrap.firstElementChild) {
        el.replaceWith(wrap.firstElementChild);
      }
    });
  }

  window.TimozIcons = { svg, hydrate, PATHS };
  window.ico = svg;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => hydrate(document));
  } else {
    hydrate(document);
  }
})();
