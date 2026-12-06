#!/usr/bin/env bash
set -euo pipefail

# Installation idempotente de TV Hub sur Debian 12/13 (sans bureau lourd)
# À exécuter avec sudo sur le NUC ou mini-PC branché en HDMI.

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
INSTALL_DIR="/opt/tv-hub"
CONFIG_DIR="/etc/tv-hub"
TV_USER="tv"

echo "[1/5] Installation des paquets Wayland, Chromium VA-API, audio et contrôle..."
apt-get update -qq
apt-get install -y --no-install-recommends \
  labwc \
  wlopm \
  chromium \
  intel-media-va-driver \
  pipewire \
  pipewire-pulse \
  wireplumber \
  playerctl \
  kdeconnect \
  python3 \
  ca-certificates

echo "[2/5] Création de l'utilisateur dédié '$TV_USER' (groupes video, render, input, audio)..."
if ! id "$TV_USER" >/dev/null 2>&1; then
  useradd -m -s /bin/bash -G video,render,input,audio "$TV_USER"
else
  usermod -aG video,render,input,audio "$TV_USER"
fi

echo "[3/5] Déploiement de tv-hub dans $INSTALL_DIR..."
mkdir -p "$INSTALL_DIR" "$CONFIG_DIR"
cp -r "$REPO_DIR/tv_hub" "$INSTALL_DIR/"
if [ ! -f "$CONFIG_DIR/config.json" ]; then
  cp "$REPO_DIR/config/config.example.json" "$CONFIG_DIR/config.json"
fi

echo "[4/5] Configuration labwc pour $TV_USER..."
TV_HOME="$(eval echo "~$TV_USER")"
mkdir -p "$TV_HOME/.config/labwc"
cp "$REPO_DIR/wayland/labwc/rc.xml" "$TV_HOME/.config/labwc/rc.xml"
cp "$REPO_DIR/wayland/labwc/autostart" "$TV_HOME/.config/labwc/autostart"
chmod +x "$TV_HOME/.config/labwc/autostart"
chown -R "$TV_USER:$TV_USER" "$TV_HOME/.config"

echo "[5/5] Installation du service systemd tv-hub-session..."
TV_UID="$(id -u "$TV_USER")"
sed "s|/run/user/1060|/run/user/$TV_UID|g; s|ExecStart=/usr/bin/labwc|ExecStart=/usr/bin/env PYTHONPATH=$INSTALL_DIR /usr/bin/labwc|g" \
  "$REPO_DIR/systemd/tv-hub-session.service" > /etc/systemd/system/tv-hub-session.service

systemctl daemon-reload
echo "Installation terminée. Vérifie $CONFIG_DIR/config.json puis lance :"
echo "  sudo systemctl enable --now tv-hub-session"
