"""Configuration loader for TV Hub."""

from __future__ import annotations

from dataclasses import dataclass, field
import json
import os
from pathlib import Path
from typing import Any


DEFAULT_MODES: dict[str, dict[str, Any]] = {
    "dashboard": {
        "label": "Dashboard",
        "icon": "home",
        "type": "chromium",
        "url": "http://127.0.0.1:8123",
    },
}


@dataclass(frozen=True)
class ModeConfig:
    """Single TV Hub mode definition."""

    name: str
    label: str
    icon: str
    kind: str
    url: str | None = None
    command: list[str] = field(default_factory=list)


@dataclass(frozen=True)
class HubConfig:
    """Top-level TV Hub configuration."""

    host: str = "0.0.0.0"
    port: int = 8765
    display_output: str = "HDMI-A-1"
    default_mode: str = "dashboard"
    chromium_bin: str = "chromium"
    chromium_profile_dir: str = "~/.local/share/tv-hub/chromium"
    modes: dict[str, ModeConfig] = field(default_factory=dict)


def _parse_modes(raw_modes: dict[str, Any]) -> dict[str, ModeConfig]:
    parsed: dict[str, ModeConfig] = {}
    for name, item in raw_modes.items():
        if not isinstance(item, dict):
            continue
        kind = str(item.get("type", "chromium"))
        parsed[name] = ModeConfig(
            name=name,
            label=str(item.get("label", name.title())),
            icon=str(item.get("icon", "tv")),
            kind=kind,
            url=item.get("url"),
            command=[str(arg) for arg in item.get("command", [])],
        )
    return parsed


def resolve_config_path(explicit: str | Path | None = None) -> Path | None:
    """Return the first existing configuration file path, if any."""
    candidates: list[Path] = []
    if explicit:
        candidates.append(Path(explicit).expanduser())
    env_path = os.environ.get("TV_HUB_CONFIG")
    if env_path:
        candidates.append(Path(env_path).expanduser())
    candidates.extend(
        [
            Path("~/.config/tv-hub/config.json").expanduser(),
            Path("/etc/tv-hub/config.json"),
        ]
    )
    for candidate in candidates:
        if candidate.is_file():
            return candidate
    return None


def load_config(path: str | Path | None = None) -> HubConfig:
    """Load configuration from JSON file or fall back to defaults."""
    resolved = resolve_config_path(path)
    raw: dict[str, Any] = {}
    if resolved is not None:
        raw = json.loads(resolved.read_text(encoding="utf-8"))

    raw_modes = raw.get("modes") or DEFAULT_MODES
    modes = _parse_modes(raw_modes)
    default_mode = str(raw.get("default_mode", next(iter(modes), "idle")))

    return HubConfig(
        host=str(raw.get("host", "0.0.0.0")),
        port=int(raw.get("port", 8765)),
        display_output=str(raw.get("display_output", "HDMI-A-1")),
        default_mode=default_mode,
        chromium_bin=str(raw.get("chromium_bin", "chromium")),
        chromium_profile_dir=str(
            raw.get("chromium_profile_dir", "~/.local/share/tv-hub/chromium")
        ),
        modes=modes,
    )
