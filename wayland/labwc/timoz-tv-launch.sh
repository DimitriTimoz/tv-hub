#!/usr/bin/env bash
# TV Hub kiosk launcher (labwc Wayland session).
#
# Configurable via environment variables:
#   TV_HUB_DISPLAY_OUTPUT   DRM/Wayland output name   (default: HDMI-A-1)
#   TV_HUB_URL              Backend base URL          (default: http://127.0.0.1:8099)
#   TV_HUB_CHROMIUM_LANG    Chromium --lang value     (default: en-US)
#   TV_HUB_AIRPLAY_NAME     AirPlay service name      (default: TV Hub)
#   AUDIO_MODE              "hdmi" = force HDMI sink, "auto" = keep default (default: hdmi)
#   TV_HUB_PROFILE_DIR      Chromium profile directory
#                           (default: /var/lib/tv-hub/chromium-profile)
#
# The session is meant to run as a dedicated kiosk user, e.g.:
#   KIOSK_USER=app-tv
set -uo pipefail

export XDG_RUNTIME_DIR="/run/user/$(id -u)"
export PULSE_SERVER="unix:${XDG_RUNTIME_DIR}/pulse/native"

DISPLAY_OUTPUT="${TV_HUB_DISPLAY_OUTPUT:-HDMI-A-1}"
TV_HUB_URL="${TV_HUB_URL:-http://127.0.0.1:8099}"
CHROMIUM_LANG="${TV_HUB_CHROMIUM_LANG:-en-US}"
AIRPLAY_NAME="${TV_HUB_AIRPLAY_NAME:-TV Hub}"
AUDIO_MODE="${AUDIO_MODE:-hdmi}"
PROFILE_DIR="${TV_HUB_PROFILE_DIR:-/var/lib/tv-hub/chromium-profile}"

AIRPLAY_STATE="${TV_HUB_AIRPLAY_STATUS:-${XDG_RUNTIME_DIR}/tv-hub-airplay.json}"
WIN_CMD="${TV_HUB_WINDOW_CMD:-${XDG_RUNTIME_DIR}/tv-hub-window.cmd}"

# 1. Configure 1080p60 on the display output and ensure the display is awake
wlr-randr --output "$DISPLAY_OUTPUT" --mode 1920x1080@60Hz >/dev/null 2>&1 || true
wlopm --on "$DISPLAY_OUTPUT" >/dev/null 2>&1 || true

# 2. Wait for PipeWire/WirePlumber and select the HDMI audio sink
if [[ "$AUDIO_MODE" == "hdmi" ]]; then
    for _ in $(seq 1 20); do
        if pactl info >/dev/null 2>&1; then
            HDMI_SINK="$(pactl list short sinks 2>/dev/null | awk '/hdmi/{print $2; exit}')"
            if [[ -n "${HDMI_SINK:-}" ]]; then
                pactl set-default-sink "$HDMI_SINK" >/dev/null 2>&1 || true
                pactl set-sink-mute "$HDMI_SINK" 0 >/dev/null 2>&1 || true
                VOL_PCT="$(pactl get-sink-volume "$HDMI_SINK" 2>/dev/null | grep -oE '[0-9]+%' | head -n1 | tr -d '%' || echo 60)"
                if [[ "${VOL_PCT:-0}" -eq 0 ]]; then
                    pactl set-sink-volume "$HDMI_SINK" 60% >/dev/null 2>&1 || true
                fi
                break
            fi
        fi
        sleep 0.5
    done
fi

# 3. Wait for the TV Hub Docker backend to become healthy
for _ in $(seq 1 60); do
    if python3 -c "import urllib.request; urllib.request.urlopen('${TV_HUB_URL}/api/health', timeout=2)" >/dev/null 2>&1; then
        break
    fi
    sleep 1
done

# 4. AirPlay mirroring receiver (UxPlay on port 7100, non-conflicting with
#    the Shairport Sync RAOP port)
run_airplay() {
    while true; do
        printf '{"service_name":"%s","ready":true,"connected":false,"client_name":"","mode":"idle"}\n' "$AIRPLAY_NAME" > "$AIRPLAY_STATE"
        uxplay -n "$AIRPLAY_NAME" -p 7100 -vs waylandsink -as pulsesink -nohold 2>&1 | while IFS= read -r line; do
            if [[ "$line" == *"raop_rtp_mirror starting"* ]] || [[ "$line" == *"Connection"* ]]; then
                printf '{"service_name":"%s","ready":true,"connected":true,"client_name":"Apple AirPlay","mode":"mirror"}\n' "$AIRPLAY_NAME" > "$AIRPLAY_STATE"
            elif [[ "$line" == *"raop_rtp_mirror stopping"* ]] || [[ "$line" == *"Disconnected"* ]] || [[ "$line" == *"teardown"* ]]; then
                printf '{"service_name":"%s","ready":true,"connected":false,"client_name":"","mode":"idle"}\n' "$AIRPLAY_NAME" > "$AIRPLAY_STATE"
            fi
        done
        sleep 3
    done
}

# 5. Extra fullscreen Wayland window watcher (game streaming / photo kiosk).
#    Commands are written as a single line to $WIN_CMD:
#      OPEN_KYBER <url> | OPEN_KIOSK <url>  -> open URL in a kiosk window
#      CLOSE_EXTRA                          -> close the extra window
EXTRA_PID=""
close_extra() {
    if [[ -n "${EXTRA_PID:-}" ]] && kill -0 "$EXTRA_PID" 2>/dev/null; then
        kill "$EXTRA_PID" 2>/dev/null || true
        wait "$EXTRA_PID" 2>/dev/null || true
    fi
    EXTRA_PID=""
}

run_window_watcher() {
    rm -f "$WIN_CMD"
    while true; do
        if [[ -s "$WIN_CMD" ]]; then
            CMD_LINE="$(head -n 1 "$WIN_CMD" 2>/dev/null || true)"
            rm -f "$WIN_CMD"
            ACTION="${CMD_LINE%% *}"
            ARG="${CMD_LINE#* }"
            if [[ "$ACTION" == "CLOSE_EXTRA" ]]; then
                close_extra
            elif [[ "$ACTION" == "OPEN_KYBER" || "$ACTION" == "OPEN_KIOSK" ]] && [[ -n "$ARG" ]]; then
                close_extra
                chromium \
                    --kiosk \
                    --start-fullscreen \
                    --window-size=1920,1080 \
                    --password-store=basic \
                    --lang="$CHROMIUM_LANG" \
                    --ozone-platform=wayland \
                    --enable-features=VaapiVideoDecodeLinuxGL,VaapiVideoEncoder \
                    --disable-features=Translate,TranslateUI \
                    --ignore-certificate-errors \
                    --autoplay-policy=no-user-gesture-required \
                    --no-first-run \
                    --no-default-browser-check \
                    --disable-infobars \
                    --user-data-dir="${PROFILE_DIR}/extra" \
                    "$ARG" >"${XDG_RUNTIME_DIR}/chromium-extra.log" 2>&1 &
                EXTRA_PID=$!
            fi
        fi
        sleep 0.4
    done
}

# 6. Primary TV Hub kiosk browser loop
run_kiosk() {
    rm -f "${PROFILE_DIR}/main/Singleton"* "${PROFILE_DIR}/extra/Singleton"* 2>/dev/null || true
    while true; do
        chromium \
            --kiosk \
            --start-fullscreen \
            --window-size=1920,1080 \
            --password-store=basic \
            --lang="$CHROMIUM_LANG" \
            --ozone-platform=wayland \
            --enable-features=VaapiVideoDecodeLinuxGL,VaapiVideoEncoder \
            --disable-features=Translate,TranslateUI \
            --autoplay-policy=no-user-gesture-required \
            --no-first-run \
            --no-default-browser-check \
            --disable-infobars \
            --disable-session-crashed-bubble \
            --overscroll-history-navigation=0 \
            --user-agent="TV-Hub-Kiosk/2.0 (Wayland)" \
            --user-data-dir="${PROFILE_DIR}/main" \
            "${TV_HUB_URL}/tv" >"${XDG_RUNTIME_DIR}/chromium-kiosk.log" 2>&1 || true
        sleep 2
    done
}

cleanup() {
    close_extra
    pkill -P $$ 2>/dev/null || true
}
trap cleanup EXIT TERM INT

run_airplay &
run_window_watcher &
run_kiosk
