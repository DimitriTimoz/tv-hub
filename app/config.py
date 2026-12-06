"""Configuration, secrets loading, persistent TV preferences, and safety guardrails."""

from __future__ import annotations

import json
import os
import threading
from pathlib import Path
from typing import Any

BASE_DIR = Path(os.environ.get("TIMOZ_TV_BASE_DIR", "/srv/docker/timoz-tv"))
SECRETS_PATH = Path(os.environ.get("TIMOZ_TV_SECRETS_PATH", str(BASE_DIR / "secrets.json")))
STATE_PATH = Path(os.environ.get("TIMOZ_TV_STATE_PATH", str(BASE_DIR / "state.json")))
CACHE_DIR = Path(os.environ.get("TIMOZ_TV_CACHE_DIR", str(BASE_DIR / "cache")))
IMAGE_CACHE_DIR = CACHE_DIR / "images"
WEB_DIR = Path(os.environ.get("TIMOZ_TV_WEB_DIR", str(BASE_DIR / "web")))

# Strict protection: never allow TV UI or bridge to inspect/toggle the server rack plug
BLOCKED_HA_ENTITIES = frozenset({
    "switch.lit",
    "select.lit_comportement_au_demarrage",
    "button.lit_identifier",
})

DEFAULT_STATE: dict[str, Any] = {
    "ambilight_hue": False,
    "screensaver_mode": "Souvenirs Immich",
    "screensaver_timeout_s": 300,
    "standby_timeout_s": 1800,
    "cinema_auto_mode": True,
    "audio_output": "auto",
    "sleep_timer_minutes": 0,
    "sleep_timer_end_ts": 0.0,
    "sleep_at_end_of_episode": False,
    "last_app": "home",
    "music_background_photos": False,
}

SCREENSAVER_MODES = (
    "Souvenirs Immich",
    "Affiches Cinéma",
    "Horloge Ambiante",
    "Cheminée",
)

_STATE_LOCK = threading.Lock()


def load_secrets() -> dict[str, Any]:
    """Load local secrets from secrets.json without exposing them to clients."""
    if not SECRETS_PATH.exists():
        return {
            "jellyfin": {"url": "https://stream.timoz.fr", "username": "", "password": "", "client_device_id": "timoz-tv-nuc-01"},
            "immich": {"url": "https://photos.timoz.fr", "api_key": ""},
            "music_assistant": {"url": "http://127.0.0.1:8095", "token": ""},
            "seerr": {"url": "https://seerr.timoz.fr", "api_key": ""},
            "kyber": {"host": "192.168.1.14", "stream_url": "https://192.168.1.14:8080", "api_url": "https://192.168.1.14:8081"},
            "frigate_url": "http://192.168.1.14:5000",
            "ollama_url": "https://ollama.timoz.fr",
            "bridge_token": "",
        }
    with SECRETS_PATH.open("r", encoding="utf-8") as fh:
        data = json.load(fh)
    data.setdefault("frigate_url", "http://192.168.1.14:5000")
    data.setdefault("ollama_url", "https://ollama.timoz.fr")
    data.setdefault("seerr", {"url": "https://seerr.timoz.fr", "api_key": ""})
    data.setdefault("kyber", {"host": "192.168.1.14", "stream_url": "https://192.168.1.14:8080", "api_url": "https://192.168.1.14:8081"})
    return data


def load_state() -> dict[str, Any]:
    """Load persisted Timoz TV settings merged with defaults."""
    with _STATE_LOCK:
        state = dict(DEFAULT_STATE)
        if STATE_PATH.exists():
            try:
                with STATE_PATH.open("r", encoding="utf-8") as fh:
                    stored = json.load(fh)
                if isinstance(stored, dict):
                    state.update(stored)
            except Exception:
                pass
        return state


def save_state(patch: dict[str, Any]) -> dict[str, Any]:
    """Atomically merge and persist Timoz TV settings."""
    with _STATE_LOCK:
        state = dict(DEFAULT_STATE)
        if STATE_PATH.exists():
            try:
                with STATE_PATH.open("r", encoding="utf-8") as fh:
                    stored = json.load(fh)
                if isinstance(stored, dict):
                    state.update(stored)
            except Exception:
                pass
        state.update(patch)
        STATE_PATH.parent.mkdir(parents=True, exist_ok=True)
        tmp_path = STATE_PATH.with_suffix(".tmp")
        with tmp_path.open("w", encoding="utf-8") as fh:
            json.dump(state, fh, ensure_ascii=False, indent=2)
        os.chmod(tmp_path, 0o600)
        tmp_path.replace(STATE_PATH)
        return state


def contains_blocked_entity(value: Any) -> str | None:
    """Recursively detect if any payload field references a protected HA entity."""
    if isinstance(value, str):
        norm = value.strip().lower()
        for blocked in BLOCKED_HA_ENTITIES:
            if norm == blocked or blocked in norm:
                return blocked
        return None
    if isinstance(value, list | tuple | set):
        for item in value:
            hit = contains_blocked_entity(item)
            if hit:
                return hit
    elif isinstance(value, dict):
        for item in value.values():
            hit = contains_blocked_entity(item)
            if hit:
                return hit
    return None
