"""Configuration, secrets loading, persistent TV preferences, and safety guardrails."""

from __future__ import annotations

import argparse
import json
import os
import sys
import threading
import tomllib
from collections.abc import Iterable
from itertools import chain
from pathlib import Path
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import yaml


def env_path(name: str, default: str | Path) -> Path:
    return Path(os.environ.get(f"TV_HUB_{name}") or os.environ.get(f"TIMOZ_TV_{name}") or default)


BASE_DIR = env_path("BASE_DIR", "/data" if Path("/data").is_dir() else "/srv/docker/tv-hub")


def _default_config_path() -> Path:
    explicit = os.environ.get("TV_HUB_CONFIG_PATH") or os.environ.get("TIMOZ_TV_CONFIG_PATH")
    if explicit:
        return Path(explicit)
    for filename in ("config.yaml", "config.yml", "config.toml"):
        candidate = BASE_DIR / filename
        if candidate.exists():
            return candidate
    return BASE_DIR / "config.yaml"


CONFIG_PATH = _default_config_path()
SCHEMA_PATH = Path(__file__).resolve().parents[1] / "config.schema.json"
SECRETS_PATH = env_path("SECRETS_PATH", BASE_DIR / "secrets.json")
STATE_PATH = env_path("STATE_PATH", BASE_DIR / "state.json")
CACHE_DIR = env_path("CACHE_DIR", BASE_DIR / "cache")
IMAGE_CACHE_DIR = CACHE_DIR / "images"
WEB_DIR = env_path("WEB_DIR", BASE_DIR / "web")
if not WEB_DIR.is_dir() and not (os.environ.get("TV_HUB_WEB_DIR") or os.environ.get("TIMOZ_TV_WEB_DIR")):
    WEB_DIR = Path(__file__).resolve().parents[1] / "web"

SCREENSAVER_MODES = ("Cinema Posters", "Ambient Clock", "Fireplace")
PHOTO_SCREENSAVER_MODE = "Immich Memories"
_LEGACY_SCREENSAVER_MODES = {
    "Affiches Cinéma": "Cinema Posters",
    "Horloge Ambiante": "Ambient Clock",
    "Cheminée": "Fireplace",
    "Souvenirs Immich": PHOTO_SCREENSAVER_MODE,
}
DEFAULT_STATE: dict[str, Any] = {
    "ambilight_hue": False,
    "ambilight_profile": "vivid",
    "screensaver_mode": SCREENSAVER_MODES[0],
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
_STATE_LOCK = threading.Lock()
_BLOCKED_HA_ENTITIES: tuple[str, ...] = ()


def screensaver_modes(photos_enabled: bool) -> tuple[str, ...]:
    return (*SCREENSAVER_MODES, PHOTO_SCREENSAVER_MODE) if photos_enabled else SCREENSAVER_MODES


def normalize_screensaver_mode(mode: Any, photos_enabled: bool) -> str:
    mode = _LEGACY_SCREENSAVER_MODES.get(mode, mode) if isinstance(mode, str) else ""
    return mode if mode in screensaver_modes(photos_enabled) else SCREENSAVER_MODES[0]


def _merge(base: dict[str, Any], overrides: dict[str, Any]) -> dict[str, Any]:
    merged = dict(base)
    for key, value in overrides.items():
        current = merged.get(key)
        merged[key] = _merge(current, value) if isinstance(current, dict) and isinstance(value, dict) else value
    return merged


def _section(cfg: dict[str, Any], name: str) -> dict[str, Any]:
    value = cfg.get(name)
    return value if isinstance(value, dict) else {}


def _with_legacy_keys(cfg: dict[str, Any]) -> dict[str, Any]:
    aliases: dict[str, Any] = {}
    if "language" in cfg:
        aliases["app"] = {"language": cfg["language"]}
    if "frigate_url" in cfg:
        aliases["camera"] = {"type": "frigate", "url": cfg["frigate_url"]}
    ha = _section(cfg, "home_assistant")
    if "bridge_token" in ha:
        aliases["bridge_token"] = ha["bridge_token"]
    if "ollama_url" in cfg:
        aliases["ollama"] = {"url": cfg["ollama_url"]}
    legacy_gaming = _section(cfg, "kyber")
    if legacy_gaming:
        aliases["gaming"] = {**legacy_gaming, "ssh_host": legacy_gaming.get("ssh_host") or legacy_gaming.get("host")}
    return _merge(aliases, cfg)


def _parse_config_file(path: Path) -> dict[str, Any]:
    if path.suffix.lower() == ".toml":
        with path.open("rb") as fh:
            data = tomllib.load(fh)
    else:
        with path.open(encoding="utf-8") as fh:
            data = yaml.safe_load(fh)
        if data is None:
            data = {}
    if not isinstance(data, dict):
        raise ValueError(f"{path.name} must contain a mapping")
    return data


def _apply_env_overrides(cfg: dict[str, Any]) -> dict[str, Any]:
    env_map: tuple[tuple[str, tuple[str, str]], ...] = (
        ("TV_HUB_LANGUAGE", ("app", "language")),
        ("TV_HUB_NAME", ("app", "name")),
        ("TV_HUB_KEYBOARD_LAYOUT", ("app", "keyboard_layout")),
        ("TV_HUB_JELLYFIN_URL", ("jellyfin", "url")),
        ("TV_HUB_JELLYFIN_API_KEY", ("jellyfin", "api_key")),
        ("TV_HUB_JELLYFIN_USER_ID", ("jellyfin", "user_id")),
        ("TV_HUB_HA_URL", ("home_assistant", "url")),
        ("TV_HUB_HA_TOKEN", ("home_assistant", "token")),
        ("TV_HUB_IPTV_PRESET", ("iptv", "preset")),
        ("TV_HUB_OLLAMA_URL", ("ollama", "url")),
        ("TV_HUB_OLLAMA_MODEL", ("ollama", "model")),
    )
    overrides: dict[str, Any] = {}
    for env_key, (section, field) in env_map:
        val = os.environ.get(env_key)
        if val:
            overrides.setdefault(section, {})[field] = val
    return _merge(cfg, overrides) if overrides else cfg


def load_app_config(config_path: Path | None = None) -> dict[str, Any]:
    """Read private JSON settings and overlay the YAML/TOML configuration and env vars."""
    secrets = {}
    if SECRETS_PATH.exists():
        with SECRETS_PATH.open(encoding="utf-8") as fh:
            secrets = json.load(fh)
        if not isinstance(secrets, dict):
            raise ValueError("secrets.json must contain an object")

    target_path = config_path or CONFIG_PATH
    configuration = _parse_config_file(target_path) if target_path.exists() else {}

    cfg = _apply_env_overrides(_merge(_with_legacy_keys(secrets), _with_legacy_keys(configuration)))
    global _BLOCKED_HA_ENTITIES
    _BLOCKED_HA_ENTITIES = tuple(get_blocked_entities(cfg))
    return cfg


def load_secrets() -> dict[str, Any]:
    """Load merged private configuration through the legacy entry point."""
    return load_app_config()


def get_blocked_entities(cfg: dict[str, Any]) -> list[str]:
    entities = _section(cfg, "home_assistant").get("blocked_entities")
    if not isinstance(entities, (list, tuple)):
        return []
    return [entity.strip().lower() for entity in entities if isinstance(entity, str) and entity.strip()]


def _sensitive_key(key: str) -> bool:
    key = key.lower().replace("-", "_")
    return any(part in key for part in ("password", "passwd", "secret", "token", "authorization", "cookie", "credential", "signature", "api_key")) or key in {
        "api_key", "apikey", "access_key", "ssh_key", "ssh_key_path", "username", "ssh_user", "signature",
    }


def _public_url(value: Any) -> str:
    if not isinstance(value, str) or not value:
        return ""
    try:
        parts = urlsplit(value)
        if parts.scheme not in ("http", "https") or not parts.hostname or parts.username is not None:
            return ""
        query = urlencode([
            (key, val) for key, val in parse_qsl(parts.query, keep_blank_values=True)
            if not _sensitive_key(key) and key.lower() not in ("auth", "key", "sig")
        ])
        return urlunsplit((parts.scheme, parts.netloc, parts.path, query, ""))
    except ValueError:
        return ""


def _public_value(value: Any) -> Any:
    if isinstance(value, dict):
        return {key: _public_value(item) for key, item in value.items() if isinstance(key, str) and not _sensitive_key(key)}
    if isinstance(value, list):
        return [_public_value(item) for item in value]
    if isinstance(value, str) and value.startswith(("http://", "https://")):
        return _public_url(value)
    return value if value is None or isinstance(value, (str, bool, int, float)) else ""


def _public_fields(cfg: dict[str, Any], defaults: dict[str, Any]) -> dict[str, Any]:
    fields = {}
    for key, default in defaults.items():
        value = cfg.get(key)
        fields[key] = _public_value(value if isinstance(value, type(default)) else default)
    return fields


def _build_ambilight_config(cfg: dict[str, Any], blocked_entities: list[str]) -> dict[str, Any]:
    amb = _section(cfg, "ambilight")
    ha = _section(cfg, "home_assistant")
    legacy_entity = str(ha.get("ambilight_entity") or "").strip()

    raw_zones = amb.get("zones")
    zones: list[dict[str, Any]] = []
    if isinstance(raw_zones, list):
        for item in raw_zones:
            if not isinstance(item, dict):
                continue
            eid = str(item.get("entity_id") or "").strip()
            if not eid or contains_blocked_entity(eid, blocked_entities):
                continue
            region = str(item.get("region") or "all").lower()
            if region not in ("all", "top", "bottom", "left", "right", "center"):
                region = "all"
            zones.append({
                "entity_id": eid,
                "region": region,
                "min_brightness_pct": max(1, min(100, int(item.get("min_brightness_pct", amb.get("min_brightness_pct", 8))))),
                "max_brightness_pct": max(1, min(100, int(item.get("max_brightness_pct", amb.get("max_brightness_pct", 90))))),
            })
    elif legacy_entity and not contains_blocked_entity(legacy_entity, blocked_entities):
        zones.append({
            "entity_id": legacy_entity,
            "region": "all",
            "min_brightness_pct": max(1, min(100, int(amb.get("min_brightness_pct", 8)))),
            "max_brightness_pct": max(1, min(100, int(amb.get("max_brightness_pct", 90)))),
        })

    profile = str(amb.get("profile") or "vivid").lower()
    if profile not in ("cinema", "vivid", "gaming"):
        profile = "vivid"
    return {
        "enabled": bool(amb.get("enabled", bool(zones))) and bool(zones),
        "profile": profile,
        "min_interval_ms": max(100, min(2000, int(amb.get("min_interval_ms", 220)))),
        "transition_s": max(0.0, min(5.0, float(amb.get("transition_s", 0.25)))),
        "saturation_boost": max(0.5, min(2.5, float(amb.get("saturation_boost", 1.35)))),
        "min_brightness_pct": max(1, min(100, int(amb.get("min_brightness_pct", 8)))),
        "max_brightness_pct": max(1, min(100, int(amb.get("max_brightness_pct", 90)))),
        "restore_on_stop": bool(amb.get("restore_on_stop", True)),
        "zones": zones,
    }


def get_public_config(cfg: dict[str, Any]) -> dict[str, Any]:
    from .youtube_client import get_youtube_categories

    cfg = _with_legacy_keys(cfg)
    app = _section(cfg, "app")
    system = _section(cfg, "system")
    ha = _section(cfg, "home_assistant")
    assistant = _section(ha, "assistant")
    jellyfin = _section(cfg, "jellyfin")
    seerr = _section(cfg, "seerr")
    music_assistant = _section(cfg, "music_assistant")
    immich = _section(cfg, "immich")
    photos = _section(cfg, "photos")
    gaming = _section(cfg, "gaming")
    camera = _section(cfg, "camera")
    airplay = _section(cfg, "airplay")
    ollama = _section(cfg, "ollama")
    cinema = _section(cfg, "cinema")
    screensaver = _section(cfg, "screensaver")
    language = "fr" if app.get("language") == "fr" else "en"
    public_app = _public_fields(app, {
        "name": "TV Hub",
        "keyboard_layout": "azerty" if language == "fr" else "qwerty",
        "audio_hdmi_label": system.get("hdmi_label") or "TV (HDMI)",
    })
    public_app["language"] = language
    modules = {
        "jellyfin": bool(jellyfin.get("url") and jellyfin.get("enabled", True)),
        "iptv": bool(_section(cfg, "iptv").get("enabled", True)),
        "youtube": bool(_section(cfg, "youtube").get("enabled", True)),
        "seerr": bool(seerr.get("url") and seerr.get("enabled", True)),
        "music": bool(_section(cfg, "music").get("enabled", True)),
        "music_assistant": bool(music_assistant.get("url") and music_assistant.get("enabled", True)),
        "photos": bool(immich.get("url") and immich.get("api_key") and immich.get("enabled", True)),
        "gaming": bool(gaming.get("enabled") and (gaming.get("stream_url") or gaming.get("ssh_host"))),
        "camera": bool(camera.get("enabled") and (camera.get("url") or camera.get("snapshot_url"))),
        "airplay": bool(airplay.get("enabled", False)),
        "home_assistant": bool(ha.get("enabled", True)),
        "ai_recommender": bool(ollama.get("url") and ollama.get("enabled", True)),
    }
    modules["immich_kiosk"] = bool(modules["photos"] and immich.get("kiosk_enabled", photos.get("kiosk_enabled", False)))
    modules["ai_assistant"] = bool(modules["home_assistant"] and assistant.get("conversation_agent"))
    categories = get_youtube_categories(language, _section(cfg, "youtube").get("categories"))
    prompts = assistant.get("quick_prompts")
    if isinstance(prompts, list):
        assistant = {**assistant, "quick_prompts": [
            {"label": prompt, "prompt": prompt} if isinstance(prompt, str) else prompt
            for prompt in prompts
        ]}

    return {
        "app": public_app,
        "modules": modules,
        "cinema": {
            **_public_fields(cinema, {"transcode_label": "Jellyfin"}),
            "seerr_url": _public_url(cinema.get("seerr_url", seerr.get("url"))),
        },
        "youtube": {"categories": [{"id": key, "label": label} for key, (label, _) in categories.items()]},
        "gaming": {
            **_public_fields(gaming, {
                "title": "Game Streaming", "subtitle": "Remote PC Console",
                "description": "Play games streamed from a remote computer.", "cards": [],
            }),
            "stream_url": _public_url(gaming.get("stream_url")),
            "has_container_control": bool(gaming.get("ssh_host")),
        },
        "camera": {
            **_public_fields(camera, {"title": "Camera", "privacy_entity": ""}),
            "sensors": _public_fields(_section(camera, "sensors"), {
                "person_count": "", "last_face": "", "description": "", "description_attr": "", "acoustic": "",
            }),
        },
        "airplay": _public_fields(airplay, {"service_name": "TV Hub"}),
        "screensaver": {"fireplace_video_url": _public_url(screensaver.get("fireplace_video_url"))},
        "ambilight": _build_ambilight_config(cfg, get_blocked_entities(cfg)),
        "music": {"music_assistant_url": _public_url(music_assistant.get("url"))},
        "home_assistant": {
            **_public_fields(ha, {
                "ambilight_entity": "", "lights": [], "scenes": [], "toggles": [], "scripts": [], "status_cards": [],
            }),
            "blocked_entities": get_blocked_entities(cfg),
            "modes": _public_fields(_section(ha, "modes"), {"entity_id": "", "label": "Home Mode", "options": []}),
            "climate": _public_fields(_section(ha, "climate"), {
                "label": "Climate", "temperature_entity": "", "humidity_entity": "", "weather_entity": "",
                "comfort_entity": "", "comfort_advice_attr": "",
            }),
            "briefing": _public_fields(_section(ha, "briefing"), {
                "entity_id": "", "summary_attr": "", "next_event_entity": "", "next_alarm_entity": "", "refresh_script": "",
            }),
            "assistant": _public_fields(assistant, {"title": "Home Assistant AI", "subtitle": "", "quick_prompts": []}),
        },
    }


def load_state() -> dict[str, Any]:
    """Load persisted TV Hub settings merged with defaults."""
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
    """Atomically merge and persist TV Hub settings."""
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


def contains_blocked_entity(value: Any, blocked_entities: Iterable[str] | None = None) -> str | None:
    """Recursively detect references to protected HA entities."""
    entities = _BLOCKED_HA_ENTITIES if blocked_entities is None else tuple(
        entity.strip().lower() for entity in blocked_entities if isinstance(entity, str) and entity.strip()
    )

    def find(item: Any) -> str | None:
        if isinstance(item, str):
            normalized = item.strip().lower()
            return next((entity for entity in entities if entity in normalized), None)
        if isinstance(item, dict):
            items = chain(item, item.values())
        elif isinstance(item, (list, tuple, set)):
            items = item
        else:
            return None
        return next((hit for child in items if (hit := find(child))), None)

    return find(value)


def get_config_schema() -> dict[str, Any]:
    """Return the formal JSON Schema describing config.yaml / config.toml."""
    if SCHEMA_PATH.exists():
        with SCHEMA_PATH.open(encoding="utf-8") as fh:
            return json.load(fh)
    return {"type": "object"}


def validate_config(cfg: dict[str, Any]) -> dict[str, Any]:
    """Validate a TV Hub configuration mapping (YAML or TOML) for agents and operators."""
    errors: list[str] = []
    warnings: list[str] = []
    if not isinstance(cfg, dict):
        return {"valid": False, "errors": ["Root configuration must be a mapping/table."], "warnings": []}

    norm = _with_legacy_keys(cfg)
    app = _section(norm, "app")
    if "language" in app and app["language"] not in ("en", "fr"):
        errors.append("app.language must be 'en' or 'fr'.")
    if "keyboard_layout" in app and app["keyboard_layout"] not in ("qwerty", "azerty"):
        errors.append("app.keyboard_layout must be 'qwerty' or 'azerty'.")

    iptv = _section(norm, "iptv")
    if "preset" in iptv and iptv["preset"] not in ("international", "fr", "custom", ""):
        errors.append("iptv.preset must be 'international' or 'fr'.")

    url_checks = (
        ("jellyfin.url", _section(norm, "jellyfin").get("url")),
        ("seerr.url", _section(norm, "seerr").get("url")),
        ("immich.url", _section(norm, "immich").get("url")),
        ("music_assistant.url", _section(norm, "music_assistant").get("url")),
        ("ollama.url", _section(norm, "ollama").get("url")),
        ("camera.url", _section(norm, "camera").get("url")),
        ("camera.snapshot_url", _section(norm, "camera").get("snapshot_url")),
        ("home_assistant.url", _section(norm, "home_assistant").get("url")),
        ("gaming.stream_url", _section(norm, "gaming").get("stream_url")),
        ("screensaver.fireplace_video_url", _section(norm, "screensaver").get("fireplace_video_url")),
    )
    for label, val in url_checks:
        if val is not None and val != "" and not _public_url(val):
            errors.append(f"{label} must be a valid http(s) URL without embedded credentials.")

    ha = _section(norm, "home_assistant")
    for list_key in ("blocked_entities", "lights", "scenes", "toggles", "scripts", "status_cards"):
        if list_key in ha and not isinstance(ha[list_key], list):
            errors.append(f"home_assistant.{list_key} must be a list.")

    amb = _section(norm, "ambilight")
    if "profile" in amb and amb["profile"] not in ("cinema", "vivid", "gaming"):
        errors.append("ambilight.profile must be 'cinema', 'vivid', or 'gaming'.")
    if "zones" in amb and not isinstance(amb["zones"], list):
        errors.append("ambilight.zones must be a list.")

    jf = _section(norm, "jellyfin")
    if jf.get("enabled", True) and not jf.get("url"):
        warnings.append("jellyfin.url is not set; cinema module will be disabled.")

    return {"valid": not errors, "errors": errors, "warnings": warnings}


def _main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="TV Hub configuration validator & schema helper")
    parser.add_argument("--validate", metavar="PATH", help="Validate a YAML or TOML config file")
    parser.add_argument("--schema", action="store_true", help="Print the JSON Schema to stdout")
    args = parser.parse_args(argv)

    if args.schema:
        print(json.dumps(get_config_schema(), indent=2))
        return 0

    if args.validate:
        path = Path(args.validate)
        if not path.exists():
            print(json.dumps({"valid": False, "errors": [f"File not found: {path}"], "warnings": []}))
            return 1
        try:
            data = _parse_config_file(path)
        except Exception as exc:
            print(json.dumps({"valid": False, "errors": [str(exc)], "warnings": []}))
            return 1
        result = validate_config(data)
        print(json.dumps(result, indent=2))
        return 0 if result["valid"] else 1

    parser.print_help()
    return 0


if __name__ == "__main__":
    sys.exit(_main())
