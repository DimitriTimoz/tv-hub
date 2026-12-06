"""Remote entity platform for Timoz TV (D-Pad, Home, Back, Control Center)."""

from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from homeassistant.components.remote import RemoteEntity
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
    async_add_entities([TimozTvRemote(coordinator)])


class TimozTvRemote(CoordinatorEntity[TimozTvCoordinator], RemoteEntity):
    """Remote controller for Timoz TV."""

    _attr_has_entity_name = False
    _attr_name = "Timoz TV Remote"
    _attr_unique_id = "timoz_tv_remote"

    def __init__(self, coordinator: TimozTvCoordinator) -> None:
        super().__init__(coordinator)
        self._attr_device_info = coordinator.device_info

    @property
    def is_on(self) -> bool:
        return self.coordinator.data.get("power") != "standby"

    async def async_turn_on(self, **kwargs: Any) -> None:
        await self.coordinator.async_send_command("power_on")

    async def async_turn_off(self, **kwargs: Any) -> None:
        await self.coordinator.async_send_command("power_off")

    async def async_send_command(self, command: Iterable[str], **kwargs: Any) -> None:
        for cmd in command:
            await self.coordinator.async_send_command(str(cmd))
