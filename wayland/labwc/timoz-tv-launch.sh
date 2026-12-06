#!/usr/bin/env bash
set -uo pipefail

export XDG_RUNTIME_DIR="/run/user/$(id -u)"
export PULSE_SERVER="unix:${XDG_RUNTIME_DIR}/pulse/native"
AIRPLAY_STATE="${XDG_RUNTIME_DIR}/timoz-tv-airplay.json"
WIN_CMD="${XDG_RUNTIME_DIR}/timoz-tv-window.cmd"

# 1. Configure 1080p60 on HDMI-A-1 and ensure display is awake
wlr-randr --output HDMI-A-1 --mode 1920x1080@60Hz >/dev/null 2>&1 || true
wlopm --on HDMI-A-1 >/dev/null 2>&1 || true

# 2. Wait for PipeWire/WirePlumber and select Toshiba HDMI audio sink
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

# 3. Wait for timoz-tv Docker backend to become healthy
for _ in $(seq 1 60); do
    if python3 -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8099/api/health', timeout=2)" >/dev/null 2>&1; then
        break
    fi
    sleep 1
done

# 4. AirPlay Mirroring receiver (UxPlay on port 7100, non-conflicting with shairport-sync RAOP)
run_airplay() {
    while true; do
        printf '{"service_name":"Timoz TV","ready":true,"connected":false,"client_name":"","mode":"idle"}\n' > "$AIRPLAY_STATE"
        uxplay -n "Timoz TV" -p 7100 -vs waylandsink -as pulsesink -nohold 2>&1 | while IFS= read -r line; do
            if [[ "$line" == *"raop_rtp_mirror starting"* ]] || [[ "$line" == *"Connection"* ]]; then
                printf '{"service_name":"Timoz TV","ready":true,"connected":true,"client_name":"Apple AirPlay","mode":"mirror"}\n' > "$AIRPLAY_STATE"
            elif [[ "$line" == *"raop_rtp_mirror stopping"* ]] || [[ "$line" == *"Disconnected"* ]] || [[ "$line" == *"teardown"* ]]; then
                printf '{"service_name":"Timoz TV","ready":true,"connected":false,"client_name":"","mode":"idle"}\n' > "$AIRPLAY_STATE"
            fi
        done
        sleep 3
    done
}

# 5. Extra Wayland fullscreen window manager (Kyber Gaming / Immich Kiosk)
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
                    --lang=fr-FR \
                    --ozone-platform=wayland \
                    --enable-features=VaapiVideoDecodeLinuxGL,VaapiVideoEncoder \
                    --disable-features=Translate,TranslateUI \
                    --ignore-certificate-errors \
                    --autoplay-policy=no-user-gesture-required \
                    --no-first-run \
                    --no-default-browser-check \
                    --disable-infobars \
                    --user-data-dir="/srv/docker/timoz-tv/chromium-profile/extra" \
                    "$ARG" >"${XDG_RUNTIME_DIR}/chromium-extra.log" 2>&1 &
                EXTRA_PID=$!
            fi
        fi
        sleep 0.4
    done
}

# 6. Primary Timoz TV Kiosk browser loop
run_kiosk() {
    rm -f /srv/docker/timoz-tv/chromium-profile/main/Singleton* /srv/docker/timoz-tv/chromium-profile/extra/Singleton* 2>/dev/null || true
    while true; do
        chromium \
            --kiosk \
            --start-fullscreen \
            --window-size=1920,1080 \
            --password-store=basic \
            --lang=fr-FR \
            --ozone-platform=wayland \
            --enable-features=VaapiVideoDecodeLinuxGL,VaapiVideoEncoder \
            --disable-features=Translate,TranslateUI \
            --autoplay-policy=no-user-gesture-required \
            --no-first-run \
            --no-default-browser-check \
            --disable-infobars \
            --disable-session-crashed-bubble \
            --overscroll-history-navigation=0 \
            --user-agent="Timoz-TV-Kiosk/2.0 (Wayland)" \
            --user-data-dir="/srv/docker/timoz-tv/chromium-profile/main" \
            "http://127.0.0.1:8099/tv" >"${XDG_RUNTIME_DIR}/chromium-kiosk.log" 2>&1 || true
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
