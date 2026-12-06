"""Constants for the TV Hub Home Assistant integration."""

from homeassistant.const import Platform

DOMAIN = "timoz_tv"
BRIDGE_CONFIG_PATH = "/config/.timoz_tv_bridge.json"
DEFAULT_WS_URL = "ws://127.0.0.1:8099/ws/ha-bridge"
DEFAULT_HTTP_URL = "http://127.0.0.1:8099"

PLATFORMS: list[Platform] = [
    Platform.MEDIA_PLAYER,
    Platform.REMOTE,
    Platform.SWITCH,
    Platform.SELECT,
    Platform.NUMBER,
    Platform.SENSOR,
]

# Entities the TV is never allowed to read or control. Empty by default:
# each user lists their own sensitive entities under "blocked_entities" in
# .timoz_tv_bridge.json (see load_bridge_config() in coordinator.py).
BLOCKED_ENTITIES: frozenset[str] = frozenset()

SYNCED_DOMAINS = frozenset({
    "light",
    "scene",
    "script",
    "switch",
    "input_boolean",
    "input_select",
    "input_number",
    "input_text",
    "person",
    "weather",
    "sensor",
    "binary_sensor",
    "camera",
    "media_player",
})

# Canonical English source labels exposed to Home Assistant.
SOURCE_OPTIONS = [
    "Home",
    "Live TV",
    "Cinema",
    "Music",
    "Photos",
    "Gaming",
    "Home Assistant",
    "Camera",
    "YouTube",
    "AirPlay",
]

_SOURCE_TO_APP_EN = {
    "Home": "home",
    "Live TV": "livetv",
    "Cinema": "cinema",
    "Music": "music",
    "Photos": "photos",
    "Gaming": "gaming",
    "Home Assistant": "maison",
    "Camera": "camera",
    "YouTube": "youtube",
    "AirPlay": "airplay",
}

# Legacy French labels, still accepted when selecting a source.
_SOURCE_TO_APP_LEGACY_FR = {
    "À la une": "home",
    "TV Direct": "livetv",
    "Cinéma": "cinema",
    "Musique": "music",
    "Jeux RTX": "gaming",
    "Maison": "maison",
    "Caméra": "camera",
}

SOURCE_TO_APP = {**_SOURCE_TO_APP_EN, **_SOURCE_TO_APP_LEGACY_FR}

# Reverse map using the canonical English labels only.
APP_TO_SOURCE = {v: k for k, v in _SOURCE_TO_APP_EN.items()}

SCREENSAVER_OPTIONS = [
    "Immich Memories",
    "Cinema Posters",
    "Ambient Clock",
    "Fireplace",
]

# Legacy French screensaver mode names, mapped to the English options.
_LEGACY_SCREENSAVER_FR = {
    "Souvenirs Immich": "Immich Memories",
    "Affiches Cinéma": "Cinema Posters",
    "Horloge Ambiante": "Ambient Clock",
    "Cheminée": "Fireplace",
}


def normalize_screensaver_mode(mode: str) -> str:
    """Map a legacy (French) screensaver mode name to its English option."""
    return _LEGACY_SCREENSAVER_FR.get(mode, mode)
