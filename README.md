# TV Hub

Orchestrateur **Wayland (`labwc`) + Chromium VA-API + Télécommande Web mobile** pour transformer un mini-PC / NUC Linux branché en HDMI en Smart TV domotique légère, sans installer d'environnement de bureau lourd.

## Ce que ça gère
- **Modes plein écran** : Dashboard Home Assistant, **Jellyfin**, **Kyber Gaming** (WebTransport/HTTPS), **Immich Kiosk**, **Kodi**, ou toute URL à la volée (`POST /url`).
- **Télécommande Web mobile-first** (`http://<ip-nuc>:8765/`) : changement de mode, lecture/pause (`playerctl`), volume PipeWire (`wpctl`/`pactl`), mise en veille/réveil HDMI (`wlopm`).
- **Intégration Home Assistant** : [tv_hub_package.yaml](integrations/homeassistant/tv_hub_package.yaml) pour piloter la TV depuis l'app Home Assistant Companion ou des automatisations (mode Cinéma, veille la nuit, pop-up caméra).
- **Contrôle curseur/clavier téléphone** : compatible **KDE Connect** dans la session `labwc`.

## Structure
- `tv_hub/` : serveur HTTP Python (stdlib pure, zéro dépendance pip) et contrôleur Wayland.
- `config/config.example.json` : configuration des modes et sortie HDMI (`HDMI-A-1`).
- `wayland/labwc/` : configuration et autostart Wayland minimal.
- `systemd/tv-hub-session.service` : unité systemd pour démarrer la session TV isolée sous l'utilisateur `tv`.
- `scripts/install-debian.sh` : installation idempotente sur Debian 12/13.

## Développement & Tests
```bash
python3 -m tv_hub.server --dry-run --config config/config.example.json
python3 -m unittest discover -s tests -v
```
