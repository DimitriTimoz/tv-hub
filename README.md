# TV Hub

A modular, self-hosted Smart TV OS with an iOS-style PWA remote, designed with an Obsidian & Platinum aesthetic (zero emojis). Fully Dockerized, it is deeply integrated with **Jellyfin** and **Home Assistant** and ships adaptive IPTV / YouTube HLS playback.

The TV interface runs as a fullscreen kiosk (Chromium on a Wayland `labwc` session with VA-API hardware decoding), backed by a FastAPI container on port `8099`. A companion mobile web app served at `/remote` acts as a touch remote with haptic feedback, D-Pad, live keyboard, voice dictation and video-URL casting.

## Modular by Design

Every feature is an independent module you can enable or disable in `config.yaml`. The core only requires Jellyfin; everything else is opt-in.

| Module | Config section | What it does |
| --- | --- | --- |
| Jellyfin (core) | `jellyfin:` | Full cinema library, resume playback, audio/subtitle tracks, trickplay thumbnails, 1080p transcoding, local AI recommendations |
| IPTV | `iptv:` | Live TV over adaptive HLS, built-in presets or your own M3U playlist, no CORS issues |
| YouTube + SponsorBlock | `youtube:` | Ad-free 1080p playback via `yt-dlp` with automatic sponsor-segment skipping |
| Music / Radios / Music Assistant | `music:`, `music_assistant:` | Internet radios, Music Assistant players, synchronized lyrics (LRCLIB) |
| Immich / Kiosk | `immich:` | Photo albums, Ken Burns slideshow and a dedicated photo-frame mode via Immich Kiosk |
| Seerr | `seerr:` | Trending movies/shows and one-click requests to Radarr/Sonarr |
| Game Streaming | `gaming:` | Wake/stop a remote gaming host over SSH and stream it fullscreen at 1080p60 |
| Camera | `camera:` | Live camera view (Frigate or HTTP snapshot) with automatic picture-in-picture on alerts |
| AirPlay | `airplay:` | Audio receiver (Shairport Sync) and screen mirroring (UxPlay) on the TV |
| Ollama AI | `ollama:` | Local LLM assistant and media recommendations, no cloud required |
| Home Assistant | `home_assistant:` | Real-time WebSocket bridge, auto-discovered entities vs. curated custom entities |

## Quick Start (2 minutes, Jellyfin only)

```bash
# 1. Clone and enter the project
git clone <your-repo-url> tv-hub && cd tv-hub

# 2. Create your configuration from the example
cp config.example.yaml config.yaml
#    then edit config.yaml and fill in at least:
#      jellyfin.url / username / password (or api_key)

# 3. Prepare the data directory and start
mkdir -p data
cp config.yaml data/config.yaml
docker compose up -d --build
```

Open `http://localhost:8099` on the TV (or in any browser) and `http://localhost:8099/remote` on your phone for the remote control.

## Optional Docker Profiles

Companion services are opt-in via Compose profiles:

```bash
# Immich Kiosk photo frame (requires immich.enabled + immich.kiosk_enabled)
docker compose --profile kiosk up -d

# AirPlay audio receiver (host network mode, advertises as "TV Hub")
docker compose --profile airplay up -d
```

## Configuration (`config.yaml` & i18n EN/FR)

All settings live in `config.yaml` (see [`config.example.yaml`](config.example.yaml) for the fully commented reference). The UI language is selected with `app.language: "en"` or `"fr"` — the interface ships with English and French i18n, and the on-screen keyboard layout follows `app.keyboard_layout` (`qwerty` / `azerty`).

Point the container at your config with environment variables (already set in `docker-compose.yml`):

| Variable | Default | Purpose |
| --- | --- | --- |
| `TV_HUB_BASE_DIR` | `/data` | Base directory for runtime data |
| `TV_HUB_CONFIG_PATH` | `/data/config.yaml` | Path to the YAML configuration |
| `TV_HUB_WEB_DIR` | `/srv/app/web` | Directory of the static web UI |
| `TV_HUB_SECRETS_PATH` | `/data/secrets.json` | Optional secrets file (never exposed to clients) |
| `TV_HUB_STATE_PATH` | `/data/state.json` | Persisted TV preferences |
| `TV_HUB_CACHE_DIR` | `/data/cache` | Image/metadata cache |

## Home Assistant Integration Setup

The custom component in [`integrations/homeassistant/custom_components/timoz_tv`](integrations/homeassistant/custom_components/timoz_tv) exposes `media_player`, `remote`, `switch`, `select`, `number` and `sensor` entities plus the `timoz_tv.*` services (`show_toast`, `show_camera_pip`, `launch_app`, `play_url`, `ask_ai`).

1. Copy the `timoz_tv` folder into your Home Assistant `config/custom_components/` directory and restart HA.
2. Create `.timoz_tv_bridge.json` in your HA `config/` directory:

```json
{
  "bridge_token": "change-me",
  "ws_url": "ws://tv-hub.local:8099/ws/ha-bridge",
  "http_url": "http://tv-hub.local:8099",
  "blocked_entities": ["switch.server_plug"]
}
```

3. Set the same `bridge_token` in `config.yaml` under `home_assistant:`.

`blocked_entities` lists the entities the TV is **never** allowed to read or control — each user protects their own sensitive entities there. The bridge token authenticates the WebSocket connection at `/ws/ha-bridge`.

## Linux Wayland Kiosk Setup

For a dedicated TV box, the repo ships a `labwc` Wayland session that launches Chromium in kiosk mode against the TV UI:

- [`systemd/timoz-tv-session.service`](systemd/timoz-tv-session.service) — systemd unit starting the kiosk session on tty1 (runs as the `app-tv` kiosk user, configurable via `KIOSK_USER`).
- [`wayland/labwc/rc.xml`](wayland/labwc/rc.xml) — labwc configuration (undecorated, maximized windows).
- [`wayland/labwc/autostart`](wayland/labwc/autostart) — starts the launcher.
- [`wayland/labwc/timoz-tv-launch.sh`](wayland/labwc/timoz-tv-launch.sh) — configures the display output (`TV_HUB_DISPLAY_OUTPUT`, default `HDMI-A-1`), selects the HDMI audio sink, waits for the TV Hub backend, then runs the kiosk browser loop plus the AirPlay mirroring receiver and the extra-window watcher (`OPEN_KYBER` / `OPEN_KIOSK` / `CLOSE_EXTRA` commands).

Install on the TV box:

```bash
sudo cp systemd/timoz-tv-session.service /etc/systemd/system/
sudo mkdir -p /home/app-tv/.config/labwc
sudo cp wayland/labwc/rc.xml wayland/labwc/autostart /home/app-tv/.config/labwc/
sudo cp wayland/labwc/timoz-tv-launch.sh /usr/local/bin/
sudo systemctl daemon-reload
sudo systemctl enable --now timoz-tv-session.service
```

Useful environment overrides: `TV_HUB_CHROMIUM_LANG` (Chromium `--lang`, default `en-US`), `TV_HUB_DISPLAY_OUTPUT`, `AUDIO_MODE`.

## Running Tests

```bash
python3 -m unittest discover -s tests -v
```
