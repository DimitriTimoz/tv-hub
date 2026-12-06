# Timoz TV

Système Smart TV ultra-moderne style **Apple tvOS Liquid Glass** (100 % Dockerisé + session Wayland `labwc` VA-API), profondément interconnecté avec **Home Assistant** et l'écosystème Homelab.

## Architecture
- **Conteneur principal `timoz-tv` (`app/server.py`, port `8099`)** :
  - **Cinéma (Jellyfin)** : bibliothèque complète, reprise, pistes Audio/Sous-titres VTT, Trickplay, transcodage NVENC 1080p, recommandations IA locales (`Qwen3.5`).
  - **Découvrir & Demander (Seerr)** : tendances & demandes en 1 clic vers Radarr / Sonarr.
  - **TV Direct (IPTV FR)** : chaînes françaises publiques & gratuites en direct HLS sans CORS.
  - **YouTube + SponsorBlock** : lecture 1080p sans publicité via `yt-dlp` avec saut automatique des sponsors.
  - **Musique (Music Assistant + Radios Hi-Fi + LRCLIB)** : radios françaises/world, lecteurs Music Assistant, paroles synchronisées.
  - **Photos (Immich + Immich Kiosk)** : albums, diaporama Ken Burns et mode cadre photo dédié.
  - **Jeux (Kyber Gaming RTX 4060)** : démarrage/arrêt à la demande du conteneur Ryzen et streaming 1080p60 plein écran.
  - **Maison & Sécurité (Home Assistant + Frigate)** : pont WebSocket temps réel `/ws/ha-bridge`, contrôle Hue + Ambilight dynamique, météo, climat, santé Garmin, briefing IA, caméra salon live + PiP automatique sur alerte, assistant vocal IA style Siri.
  - **AirPlay** : `tv-airplay` (Shairport-Sync audio vers HDMI) + `uxplay` (recopie d'écran macOS/iOS).
- **Télécommande Mobile PWA (`/remote`)** : pavé tactile Apple TV avec retour haptique, D-Pad, clavier live, dictée vocale IA Maison, envoi d'URL vidéo et contrôle luminaire/audio.
- **Intégration Native HA (`integrations/homeassistant/custom_components/timoz_tv`)** : expose `media_player.timoz_tv`, `remote.timoz_tv`, `switch.timoz_tv_*`, `select.timoz_tv_*`, `number.timoz_tv_sleep_timer`, `sensor.timoz_tv_current_app` et les services `timoz_tv.*`.

## Tests
```bash
python3 -m unittest discover -s tests -v
```
