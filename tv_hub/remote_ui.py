"""Mobile-first web remote UI served at GET /."""

from __future__ import annotations

import html
import json

from .config import HubConfig


def render_remote_html(config: HubConfig) -> str:
    """Render a lightweight, zero-dependency mobile remote web page."""
    modes_payload = [
        {"name": m.name, "label": m.label, "icon": m.icon}
        for m in config.modes.values()
    ]
    modes_json = json.dumps(modes_payload, ensure_ascii=False)
    output_label = html.escape(config.display_output)

    return f"""<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
  <title>TV Hub · Télécommande</title>
  <style>
    :root {{
      --bg: #0f1115;
      --card: #181c24;
      --card-active: #2563eb;
      --text: #f3f4f6;
      --muted: #9ca3af;
      --danger: #dc2626;
      --border: #262b36;
    }}
    * {{ box-sizing: border-box; }}
    body {{
      margin: 0;
      padding: 16px;
      font-family: system-ui, -apple-system, sans-serif;
      background: var(--bg);
      color: var(--text);
      max-width: 480px;
      margin-inline: auto;
    }}
    header {{
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 16px;
    }}
    h1 {{ font-size: 1.15rem; margin: 0; }}
    .badge {{
      font-size: 0.78rem;
      padding: 4px 10px;
      border-radius: 999px;
      background: var(--card);
      border: 1px solid var(--border);
      color: var(--muted);
    }}
    .grid {{
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 10px;
      margin-bottom: 16px;
    }}
    button {{
      appearance: none;
      border: 1px solid var(--border);
      background: var(--card);
      color: var(--text);
      border-radius: 14px;
      padding: 16px 12px;
      font-size: 0.95rem;
      font-weight: 600;
      cursor: pointer;
      transition: transform 0.08s ease, background 0.15s ease;
    }}
    button:active {{ transform: scale(0.97); }}
    button.active {{
      background: var(--card-active);
      border-color: #3b82f6;
    }}
    button.danger {{
      background: rgba(220, 38, 38, 0.15);
      border-color: rgba(220, 38, 38, 0.45);
      color: #fca5a5;
    }}
    .row {{
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 10px;
      margin-bottom: 12px;
    }}
    .url-box {{
      display: flex;
      gap: 8px;
      margin-top: 8px;
    }}
    input[type="url"] {{
      flex: 1;
      padding: 12px;
      border-radius: 12px;
      border: 1px solid var(--border);
      background: var(--card);
      color: var(--text);
      font-size: 0.9rem;
    }}
    .section-title {{
      font-size: 0.75rem;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--muted);
      margin: 14px 0 8px;
    }}
  </style>
</head>
<body>
  <header>
    <h1>TV Hub · {output_label}</h1>
    <span class="badge" id="status-badge">chargement...</span>
  </header>

  <div class="section-title">Sources & Modes</div>
  <div class="grid" id="modes-grid"></div>

  <div class="section-title">Lecture & Volume</div>
  <div class="row">
    <button onclick="api('/media/previous')">⏮ Préc.</button>
    <button onclick="api('/media/play-pause')">⏯ Lecture</button>
    <button onclick="api('/media/next')">Suiv. ⏭</button>
  </div>
  <div class="row">
    <button onclick="api('/volume/down')">🔉 -5%</button>
    <button onclick="api('/volume/mute')">🔇 Mute</button>
    <button onclick="api('/volume/up')">🔊 +5%</button>
  </div>

  <div class="section-title">Écran HDMI</div>
  <div class="grid">
    <button onclick="api('/display/on')">☀️ Allumer écran</button>
    <button class="danger" onclick="api('/display/off')">🌙 Veille écran</button>
  </div>

  <div class="section-title">Ouvrir une URL sur la TV</div>
  <form class="url-box" onsubmit="openUrl(event)">
    <input id="custom-url" type="url" placeholder="https://..." required />
    <button type="submit">Ouvrir</button>
  </form>

  <script>
    const MODES = {modes_json};
    const grid = document.getElementById('modes-grid');
    const badge = document.getElementById('status-badge');

    function renderModes(activeMode) {{
      grid.innerHTML = '';
      for (const mode of MODES) {{
        const btn = document.createElement('button');
        btn.textContent = mode.label;
        if (mode.name === activeMode) btn.classList.add('active');
        btn.onclick = () => api('/mode/' + encodeURIComponent(mode.name));
        grid.appendChild(btn);
      }}
    }}

    async function refreshStatus() {{
      try {{
        const res = await fetch('/health');
        const data = await res.json();
        badge.textContent = data.display_power === 'off' ? 'veille' : data.active_mode;
        renderModes(data.active_mode);
      }} catch (e) {{
        badge.textContent = 'hors ligne';
      }}
    }}

    async function api(path, body) {{
      await fetch(path, {{
        method: 'POST',
        headers: body ? {{'Content-Type': 'application/json'}} : {{}},
        body: body ? JSON.stringify(body) : undefined,
      }});
      await refreshStatus();
    }}

    async function openUrl(e) {{
      e.preventDefault();
      const input = document.getElementById('custom-url');
      await api('/url', {{ url: input.value }});
      input.value = '';
    }}

    refreshStatus();
    setInterval(refreshStatus, 5000);
  </script>
</body>
</html>
"""
