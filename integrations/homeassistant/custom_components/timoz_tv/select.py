"""Select entities for Timoz TV (Audio output & Screensaver mode)."""

from __future__ import annotations

from homeassistant.components.select import SelectEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import DOMAIN, SCREENSAVER_OPTIONS
from .coordinator import TimozTvCoordinator


async def async_setup_entry(
    hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback
) -> None:
    coordinator: TimozTvCoordinator = hass.data[DOMAIN][entry.entry_id]
    async_add_entities([
        TimozTvAudioOutputSelect(coordinator),
        TimozTvScreensaverSelect(coordinator),
    ])


class TimozTvAudioOutputSelect(CoordinatorEntity[TimozTvCoordinator], SelectEntity):
    """Selects HDMI or Bluetooth audio sink on the NUC."""

    _attr_has_entity_name = False
    _attr_name = "Timoz TV Sortie Audio"
    _attr_unique_id = "timoz_tv_audio_output"
    _attr_icon = "mdi:speaker-wireless"

    def __init__(self, coordinator: TimozTvCoordinator) -> None:
        super().__init__(coordinator)
        self._attr_device_info = coordinator.device_info

    @property
    def options(self) -> list[str]:
        sinks = self.coordinator.data.get("audio_sinks") or []
        labels = [str(s["label"]) for s in sinks if s.get("label")]
        return labels or ["TV Toshiba (HDMI)"]

    @property
    def current_option(self) -> str | None:
        cur = str(self.coordinator.data.get("active_audio_label") or "TV Toshiba (HDMI)")
        if cur not in self.options:
            return self.options[0]
        return cur

    async def async_select_option(self, option: str) -> None:
        await self.coordinator.async_send_command("set_audio_output", {"sink": option})


class TimozTvScreensaverSelect(CoordinatorEntity[TimozTvCoordinator], SelectEntity):
    """Selects the Apple TV screensaver style."""

    _attr_has_entity_name = False
    _attr_name = "Timoz TV Économiseur"
    _attr_unique_id = "timoz_tv_screensaver"
    _attr_icon = "mdi:image-multiple-outline"
    _attr_options = list(SCREENSAVER_OPTIONS)

    def __init__(self, coordinator: TimozTvCoordinator) -> None:
        super().__init__(coordinator)
        self._attr_device_info = coordinator.device_info

    @property
    def current_option(self) -> str | None:
        cur = str(self.coordinator.data.get("screensaver_mode") or SCREENSAVER_OPTIONS[0])
        return cur if cur in SCREENSAVER_OPTIONS else SCREENSAVER_OPTIONS[0]

    async def async_select_option(self, option: str) -> None:
        await self.coordinator.async_send_command("set_screensaver_mode", {"mode": option})
