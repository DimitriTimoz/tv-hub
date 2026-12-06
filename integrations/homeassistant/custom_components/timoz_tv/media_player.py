"""Media Player platform for Timoz TV."""

from __future__ import annotations

from typing import Any

from homeassistant.components.media_player import (
    MediaPlayerDeviceClass,
    MediaPlayerEntity,
    MediaPlayerEntityFeature,
    MediaPlayerState,
    MediaType,
)
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import APP_TO_SOURCE, DOMAIN, SOURCE_TO_APP
from .coordinator import TimozTvCoordinator


async def async_setup_entry(
    hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback
) -> None:
    coordinator: TimozTvCoordinator = hass.data[DOMAIN][entry.entry_id]
    async_add_entities([TimozTvMediaPlayer(coordinator)])


class TimozTvMediaPlayer(CoordinatorEntity[TimozTvCoordinator], MediaPlayerEntity):
    """Represents the NUC Smart TV connected via HDMI to the Toshiba TV."""

    _attr_has_entity_name = False
    _attr_name = "Timoz TV"
    _attr_unique_id = "timoz_tv_media_player"
    _attr_device_class = MediaPlayerDeviceClass.TV
    _attr_supported_features = (
        MediaPlayerEntityFeature.PAUSE
        | MediaPlayerEntityFeature.SEEK
        | MediaPlayerEntityFeature.VOLUME_SET
        | MediaPlayerEntityFeature.VOLUME_MUTE
        | MediaPlayerEntityFeature.VOLUME_STEP
        | MediaPlayerEntityFeature.TURN_ON
        | MediaPlayerEntityFeature.TURN_OFF
        | MediaPlayerEntityFeature.PLAY
        | MediaPlayerEntityFeature.STOP
        | MediaPlayerEntityFeature.NEXT_TRACK
        | MediaPlayerEntityFeature.PREVIOUS_TRACK
        | MediaPlayerEntityFeature.SELECT_SOURCE
        | MediaPlayerEntityFeature.SELECT_SOUND_MODE
        | MediaPlayerEntityFeature.PLAY_MEDIA
    )

    def __init__(self, coordinator: TimozTvCoordinator) -> None:
        super().__init__(coordinator)
        self._attr_device_info = coordinator.device_info
        self._attr_source_list = list(SOURCE_TO_APP.keys())

    @property
    def state(self) -> MediaPlayerState:
        tv = self.coordinator.data
        if tv.get("power") == "standby":
            return MediaPlayerState.OFF
        pb = tv.get("playback_state")
        if pb == "playing":
            return MediaPlayerState.PLAYING
        if pb == "paused":
            return MediaPlayerState.PAUSED
        if pb == "buffering":
            return MediaPlayerState.BUFFERING
        return MediaPlayerState.IDLE

    @property
    def volume_level(self) -> float | None:
        vol = self.coordinator.data.get("volume")
        return max(0.0, min(1.0, float(vol) / 100.0)) if vol is not None else None

    @property
    def is_volume_muted(self) -> bool | None:
        return bool(self.coordinator.data.get("muted", False))

    @property
    def media_title(self) -> str | None:
        return self.coordinator.data.get("title") or "Timoz TV"

    @property
    def media_series_title(self) -> str | None:
        return self.coordinator.data.get("series_name") or None

    @property
    def media_season(self) -> str | None:
        s = self.coordinator.data.get("season_number")
        return str(s) if s is not None else None

    @property
    def media_episode(self) -> str | None:
        e = self.coordinator.data.get("episode_number")
        return str(e) if e is not None else None

    @property
    def media_duration(self) -> int | None:
        d = float(self.coordinator.data.get("duration") or 0)
        return int(d) if d > 0 else None

    @property
    def media_position(self) -> int | None:
        return int(float(self.coordinator.data.get("position") or 0))

    @property
    def media_content_type(self) -> MediaType | str:
        st = self.coordinator.data.get("source_type")
        if st in ("music", "radio"):
            return MediaType.MUSIC
        if st == "jellyfin":
            return MediaType.MOVIE
        return MediaType.VIDEO

    @property
    def media_image_url(self) -> str | None:
        art = self.coordinator.data.get("artwork_url") or ""
        if art.startswith("/"):
            return f"{self.coordinator.cfg['http_url']}{art}"
        return art or None

    @property
    def source(self) -> str | None:
        app = self.coordinator.data.get("active_app") or "home"
        return APP_TO_SOURCE.get(app, "À la une")

    @property
    def sound_mode(self) -> str | None:
        return self.coordinator.data.get("active_audio_label")

    @property
    def sound_mode_list(self) -> list[str] | None:
        sinks = self.coordinator.data.get("audio_sinks") or []
        return [str(s["label"]) for s in sinks if s.get("label")] or ["TV Toshiba (HDMI)"]

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        tv = self.coordinator.data
        return {
            "source_type": tv.get("source_type"),
            "subtitle": tv.get("subtitle"),
            "screensaver_active": tv.get("screensaver_active"),
            "screensaver_mode": tv.get("screensaver_mode"),
            "ambilight_hue": tv.get("ambilight_hue"),
            "sleep_timer_minutes": tv.get("sleep_timer_minutes"),
            "pip_active": tv.get("pip_active"),
            "airplay_connected": (tv.get("airplay") or {}).get("connected", False),
        }

    async def async_turn_on(self) -> None:
        await self.coordinator.async_send_command("power_on")

    async def async_turn_off(self) -> None:
        await self.coordinator.async_send_command("power_off")

    async def async_media_play(self) -> None:
        await self.coordinator.async_send_command("play")

    async def async_media_pause(self) -> None:
        await self.coordinator.async_send_command("pause")

    async def async_media_play_pause(self) -> None:
        await self.coordinator.async_send_command("play_pause")

    async def async_media_stop(self) -> None:
        await self.coordinator.async_send_command("stop")

    async def async_media_next_track(self) -> None:
        await self.coordinator.async_send_command("next")

    async def async_media_previous_track(self) -> None:
        await self.coordinator.async_send_command("previous")

    async def async_media_seek(self, position: float) -> None:
        await self.coordinator.async_send_command("seek", {"position": position})

    async def async_set_volume_level(self, volume: float) -> None:
        await self.coordinator.async_send_command("volume_set", {"volume": round(volume * 100)})

    async def async_mute_volume(self, mute: bool) -> None:
        await self.coordinator.async_send_command("mute", {"muted": mute})

    async def async_volume_up(self) -> None:
        await self.coordinator.async_send_command("volume_up", {"delta": 5})

    async def async_volume_down(self) -> None:
        await self.coordinator.async_send_command("volume_down", {"delta": -5})

    async def async_select_source(self, source: str) -> None:
        app = SOURCE_TO_APP.get(source, source.lower())
        if app == "gaming":
            await self.coordinator.async_send_command("kyber_launch")
        else:
            await self.coordinator.async_send_command("launch_app", {"app": app})

    async def async_select_sound_mode(self, sound_mode: str) -> None:
        await self.coordinator.async_send_command("set_audio_output", {"sink": sound_mode})

    async def async_play_media(self, media_type: MediaType | str, media_id: str, **kwargs: Any) -> None:
        if media_id.startswith(("http://", "https://")):
            await self.coordinator.async_send_command("play_url", {"url": media_id})
        else:
            await self.coordinator.async_send_command("play_jellyfin", {"item_id": media_id})
