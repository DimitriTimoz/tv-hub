"""Switch entities for Timoz TV (Ambilight Hue & Kyber Gaming RTX 4060)."""

from __future__ import annotations

from typing import Any

from homeassistant.components.switch import SwitchEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import DOMAIN
from .coordinator import TimozTvCoordinator


async def async_setup_entry(
    hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback
) -> None:
    coordinator: TimozTvCoordinator = hass.data[DOMAIN][entry.entry_id]
    async_add_entities([
        TimozTvAmbilightSwitch(coordinator),
        TimozTvKyberGamingSwitch(coordinator),
    ])


class TimozTvAmbilightSwitch(CoordinatorEntity[TimozTvCoordinator], SwitchEntity):
    """Toggles Ambilight Hue sync on the TV player."""

    _attr_has_entity_name = False
    _attr_name = "Timoz TV Ambilight Hue"
    _attr_unique_id = "timoz_tv_ambilight_hue"
    _attr_icon = "mdi:television-ambient-light"

    def __init__(self, coordinator: TimozTvCoordinator) -> None:
        super().__init__(coordinator)
        self._attr_device_info = coordinator.device_info

    @property
    def is_on(self) -> bool:
        return bool(self.coordinator.data.get("ambilight_hue", False))

    async def async_turn_on(self, **kwargs: Any) -> None:
        await self.coordinator.async_send_command("set_ambilight", {"enabled": True})

    async def async_turn_off(self, **kwargs: Any) -> None:
        await self.coordinator.async_send_command("set_ambilight", {"enabled": False})


class TimozTvKyberGamingSwitch(CoordinatorEntity[TimozTvCoordinator], SwitchEntity):
    """Starts/stops Kyber Gaming on Ryzen RTX 4060 and launches fullscreen on TV."""

    _attr_has_entity_name = False
    _attr_name = "Timoz TV Kyber Gaming"
    _attr_unique_id = "timoz_tv_kyber_gaming"
    _attr_icon = "mdi:controller"

    def __init__(self, coordinator: TimozTvCoordinator) -> None:
        super().__init__(coordinator)
        self._attr_device_info = coordinator.device_info

    @property
    def is_on(self) -> bool:
        return self.coordinator.data.get("source_type") == "gaming"

    async def async_turn_on(self, **kwargs: Any) -> None:
        await self.coordinator.async_send_command("kyber_launch")

    async def async_turn_off(self, **kwargs: Any) -> None:
        await self.coordinator.async_send_command("kyber_exit", {"stop_container": True})
