"""Constants for the Timoz TV Home Assistant integration."""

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

BLOCKED_ENTITIES = frozenset({
    "switch.lit",
    "select.lit_comportement_au_demarrage",
    "button.lit_identifier",
})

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

SOURCE_TO_APP = {
    "À la une": "home",
    "TV Direct": "livetv",
    "Cinéma": "cinema",
    "Musique": "music",
    "Photos": "photos",
    "Jeux RTX": "gaming",
    "Maison": "maison",
    "Caméra": "camera",
    "YouTube": "youtube",
    "AirPlay": "airplay",
}

APP_TO_SOURCE = {v: k for k, v in SOURCE_TO_APP.items()}

SCREENSAVER_OPTIONS = [
    "Souvenirs Immich",
    "Affiches Cinéma",
    "Horloge Ambiante",
    "Cheminée",
]
