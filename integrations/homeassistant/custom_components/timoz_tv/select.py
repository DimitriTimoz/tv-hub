"""Select entities for TV Hub (Audio Output & Screensaver mode)."""

from __future__ import annotations

from homeassistant.components.select import SelectEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import DOMAIN, SCREENSAVER_OPTIONS, normalize_screensaver_mode
from .coordinator import TimozTvCoordinator

DEFAULT_AUDIO_LABEL = "TV (HDMI)"


async def async_setup_entry(
    hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback
) -> None:
    coordinator: TimozTvCoordinator = hass.data[DOMAIN][entry.entry_id]
    async_add_entities([
        TimozTvAudioOutputSelect(coordinator),
        TimozTvScreensaverSelect(coordinator),
    ])


class TimozTvAudioOutputSelect(CoordinatorEntity[TimozTvCoordinator], SelectEntity):
    """Selects the active audio output (HDMI or Bluetooth sink)."""

    _attr_has_entity_name = False
    _attr_name = "TV Hub Audio Output"
    _attr_unique_id = "timoz_tv_audio_output"
    _attr_icon = "mdi:speaker-wireless"

    def __init__(self, coordinator: TimozTvCoordinator) -> None:
        super().__init__(coordinator)
        self._attr_device_info = coordinator.device_info

    @property
    def options(self) -> list[str]:
        sinks = self.coordinator.data.get("audio_sinks") or []
        labels = [str(s["label"]) for s in sinks if s.get("label")]
        return labels or [DEFAULT_AUDIO_LABEL]

    @property
    def current_option(self) -> str | None:
        cur = str(self.coordinator.data.get("active_audio_label") or DEFAULT_AUDIO_LABEL)
        if cur not in self.options:
            return self.options[0]
        return cur

    async def async_select_option(self, option: str) -> None:
        await self.coordinator.async_send_command("set_audio_output", {"sink": option})


class TimozTvScreensaverSelect(CoordinatorEntity[TimozTvCoordinator], SelectEntity):
    """Selects the Apple TV style screensaver."""

    _attr_has_entity_name = False
    _attr_name = "TV Hub Screensaver"
    _attr_unique_id = "timoz_tv_screensaver"
    _attr_icon = "mdi:image-multiple-outline"
    _attr_options = list(SCREENSAVER_OPTIONS)

    def __init__(self, coordinator: TimozTvCoordinator) -> None:
        super().__init__(coordinator)
        self._attr_device_info = coordinator.device_info

    @property
    def current_option(self) -> str | None:
        cur = normalize_screensaver_mode(str(self.coordinator.data.get("screensaver_mode") or SCREENSAVER_OPTIONS[0]))
        return cur if cur in SCREENSAVER_OPTIONS else SCREENSAVER_OPTIONS[0]

    async def async_select_option(self, option: str) -> None:
        await self.coordinator.async_send_command("set_screensaver_mode", {"mode": option})
