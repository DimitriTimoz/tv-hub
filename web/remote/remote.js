/* Timoz TV Mobile PWA Remote */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const state = { ws: null, tv: {}, ha: {}, seeking: false };

  function haptic(ms = 14) {
    if (navigator.vibrate) navigator.vibrate(ms);
  }

  function fmtDur(seconds) {
    const s = Math.max(0, Math.floor(seconds || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
    return `${m}:${String(sec).padStart(2, '0')}`;
  }

  function sendCmd(command, data = {}) {
    haptic();
    if (state.ws && state.ws.readyState === WebSocket.OPEN) {
      state.ws.send(JSON.stringify({ type: 'command', command, data }));
    } else {
      fetch('/api/tv/command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command, data }),
      }).catch(() => {});
    }
  }

  function connectWS() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}/ws/remote`);
    state.ws = ws;

    ws.onopen = () => {
      $('r-conn-dot').classList.add('ok');
      $('r-status-sub').textContent = 'Connectée en direct';
    };

    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        if (msg.type === 'init') {
          state.tv = msg.state || {};
          state.ha = msg.ha_entities || {};
          render();
        } else if (msg.type === 'tv_state') {
          state.tv = msg.state || {};
          render();
        } else if (msg.type === 'ha_entities') {
          state.ha = msg.entities || {};
          renderLight();
        } else if (msg.type === 'ai_overlay') {
          const box = $('r-ai-reply');
          box.classList.remove('hidden');
          box.textContent = msg.state === 'thinking' ? 'Réflexion…' : (msg.reply || '');
        }
      } catch (_) {}
    };

    ws.onclose = () => {
      $('r-conn-dot').classList.remove('ok');
      $('r-status-sub').textContent = 'Reconnexion…';
      setTimeout(connectWS, 2500);
    };
  }

  function render() {
    const tv = state.tv;
    const isStandby = tv.power === 'standby';
    $('r-status-sub').textContent = isStandby
      ? 'TV en veille'
      : `${tv.active_audio_label || 'HDMI'} · ${tv.ha_connected ? 'HA lié' : 'Mode local'}`;

    $('r-np-title').textContent = tv.title || 'Timoz TV';
    $('r-np-sub').textContent = tv.subtitle || (isStandby ? 'Veille' : 'Prêt');
    const art = $('r-np-art');
    if (tv.artwork_url) {
      art.style.backgroundImage = `url('${tv.artwork_url}')`;
      art.innerHTML = '';
    } else {
      art.style.backgroundImage = '';
      art.innerHTML = ico(tv.source_type === 'radio' ? 'music' : 'tv', 'ico-lg');
    }

    const dur = Number(tv.duration || 0);
    const pos = Number(tv.position || 0);
    if (dur > 0 && !state.seeking) {
      $('r-seek-row').classList.remove('hidden');
      $('r-seek-slider').max = String(Math.floor(dur));
      $('r-seek-slider').value = String(Math.floor(pos));
      $('r-pos-txt').textContent = fmtDur(pos);
      $('r-dur-txt').textContent = fmtDur(dur);
    } else if (dur <= 0) {
      $('r-seek-row').classList.add('hidden');
    }

    const vol = Number(tv.volume ?? 60);
    $('r-vol-slider').value = String(vol);
    $('r-vol-val').textContent = tv.muted ? 'Muet' : `${vol}%`;

    $('r-ambilight-btn').classList.toggle('active', Boolean(tv.ambilight_hue));
    $('r-pip-btn').classList.toggle('active', Boolean(tv.pip_active));

    const sinks = tv.audio_sinks || [];
    $('r-sink-chips').innerHTML = sinks.map((s) => `
      <button class="r-pill-btn ${s.is_default ? 'active' : ''}" data-sink="${s.name}">${s.label}</button>
    `).join('');
    $('r-sink-chips').querySelectorAll('[data-sink]').forEach((b) => {
      b.onclick = () => sendCmd('set_audio_output', { sink: b.dataset.sink });
    });

    renderLight();
  }

  function renderLight() {
    const salon = state.ha['light.lampe'];
    if (!salon) return;
    const isOn = salon.state === 'on';
    const bri = isOn ? Math.round(((salon.attributes?.brightness || 255) / 255) * 100) : 0;
    $('r-light-slider').value = String(bri);
    $('r-light-val').textContent = isOn ? `${bri}%` : 'Off';
  }

  // Touchpad Gestures (Swipe -> D-pad, Tap -> OK)
  const pad = $('r-touchpad');
  let startX = 0, startY = 0, moved = false;
  pad.addEventListener('pointerdown', (e) => {
    startX = e.clientX;
    startY = e.clientY;
    moved = false;
    pad.setPointerCapture(e.pointerId);
  });
  pad.addEventListener('pointermove', (e) => {
    if (!startX && !startY) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    const thresh = 42;
    if (Math.abs(dx) > thresh || Math.abs(dy) > thresh) {
      moved = true;
      if (Math.abs(dx) > Math.abs(dy)) {
        sendCmd(dx > 0 ? 'right' : 'left');
      } else {
        sendCmd(dy > 0 ? 'down' : 'up');
      }
      startX = e.clientX;
      startY = e.clientY;
    }
  });
  pad.addEventListener('pointerup', () => {
    if (!moved) sendCmd('select');
    startX = 0; startY = 0;
  });

  // Touchpad vs D-Pad Mode Toggle
  $('r-mode-touch').onclick = () => {
    $('r-mode-touch').classList.add('active');
    $('r-mode-dpad').classList.remove('active');
    $('r-touchpad').classList.remove('hidden');
    $('r-dpad').classList.add('hidden');
  };
  $('r-mode-dpad').onclick = () => {
    $('r-mode-dpad').classList.add('active');
    $('r-mode-touch').classList.remove('active');
    $('r-dpad').classList.remove('hidden');
    $('r-touchpad').classList.add('hidden');
  };
  $('r-cc-btn').onclick = () => sendCmd('control_center');

  // Buttons
  document.querySelectorAll('[data-cmd]').forEach((btn) => {
    btn.onclick = () => {
      const cmd = btn.dataset.cmd;
      const delta = btn.dataset.delta ? Number(btn.dataset.delta) : undefined;
      sendCmd(cmd, delta !== undefined ? { delta } : {});
    };
  });

  $('r-power-btn').onclick = () => sendCmd('power_toggle');
  $('r-pip-btn').onclick = () => sendCmd('show_camera_pip', { show: !state.tv.pip_active, duration: 22 });
  $('r-vol-down').onclick = () => sendCmd('volume_down', { delta: -5 });
  $('r-vol-up').onclick = () => sendCmd('volume_up', { delta: 5 });
  $('r-mute-btn').onclick = () => sendCmd('mute');
  $('r-ambilight-btn').onclick = () => sendCmd('set_ambilight', { enabled: !state.tv.ambilight_hue });

  // Home button: short press Home, long press Control Center
  let homeHold = null;
  $('r-home-btn').addEventListener('pointerdown', () => {
    homeHold = setTimeout(() => {
      homeHold = null;
      sendCmd('control_center');
    }, 520);
  });
  $('r-home-btn').addEventListener('pointerup', () => {
    if (homeHold) {
      clearTimeout(homeHold);
      homeHold = null;
      sendCmd('home');
    }
  });

  // Sliders
  $('r-vol-slider').addEventListener('change', (e) => sendCmd('volume_set', { volume: Number(e.target.value) }));
  $('r-seek-slider').addEventListener('pointerdown', () => { state.seeking = true; });
  $('r-seek-slider').addEventListener('change', (e) => {
    state.seeking = false;
    sendCmd('seek', { position: Number(e.target.value) });
  });
  $('r-light-slider').addEventListener('change', (e) => {
    const pct = Number(e.target.value);
    fetch('/api/ha/service', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(
        pct === 0
          ? { domain: 'light', service: 'turn_off', service_data: { entity_id: 'light.lampe' } }
          : { domain: 'light', service: 'turn_on', service_data: { entity_id: 'light.lampe', brightness_pct: pct } }
      ),
    }).catch(() => {});
  });

  // Live Keyboard & AI Voice/Text
  $('r-text-input').addEventListener('input', (e) => {
    if (state.ws && state.ws.readyState === WebSocket.OPEN) {
      state.ws.send(JSON.stringify({ type: 'text_input', text: e.target.value }));
    }
  });
  $('r-text-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') sendCmd('select');
  });

  async function askAI(text) {
    const clean = text.trim();
    if (!clean) return;
    haptic();
    const box = $('r-ai-reply');
    box.classList.remove('hidden');
    box.textContent = 'Réflexion avec Ollama Maison…';
    const res = await fetch('/api/ha/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: clean }),
    }).then((r) => r.json()).catch((e) => ({ reply: e.message }));
    box.textContent = res.reply || 'Fait.';
  }

  $('r-ask-btn').onclick = () => askAI($('r-text-input').value);

  $('r-mic-btn').onclick = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      $('r-text-input').focus();
      $('r-text-input').placeholder = 'Tapez votre demande IA puis cliquez IA';
      return;
    }
    const rec = new SR();
    rec.lang = 'fr-FR';
    rec.interimResults = false;
    $('r-mic-btn').innerHTML = `${ico('mic')} Écoute…`;
    rec.onresult = (ev) => {
      const txt = ev.results[0][0].transcript;
      $('r-text-input').value = txt;
      askAI(txt);
    };
    rec.onend = () => { $('r-mic-btn').innerHTML = `${ico('mic')} IA Maison`; };
    rec.start();
  };

  $('r-url-btn').onclick = async () => {
    const url = $('r-url-input').value.trim();
    if (!url) return;
    haptic();
    await fetch('/api/youtube/play', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    }).catch(() => {});
    $('r-url-input').value = '';
  };

  document.querySelectorAll('[data-app]').forEach((b) => {
    b.onclick = () => sendCmd('launch_app', { app: b.dataset.app });
  });
  $('r-kiosk-btn').onclick = () => sendCmd('immich_kiosk_open');
  $('r-kyber-exit-btn').onclick = () => sendCmd('kyber_exit', { stop_container: true });
  document.querySelectorAll('[data-ha-script]').forEach((b) => {
    b.onclick = () => {
      haptic();
      fetch('/api/ha/service', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domain: 'script', service: b.dataset.haScript, service_data: {} }),
      }).catch(() => {});
    };
  });

  connectWS();
})();
