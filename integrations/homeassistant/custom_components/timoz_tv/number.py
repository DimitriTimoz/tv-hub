"""Number entity for Timoz TV sleep timer."""

from __future__ import annotations

from homeassistant.components.number import NumberEntity, NumberMode
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import UnitOfTime
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import DOMAIN
from .coordinator import TimozTvCoordinator


async def async_setup_entry(
    hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback
) -> None:
    coordinator: TimozTvCoordinator = hass.data[DOMAIN][entry.entry_id]
    async_add_entities([TimozTvSleepTimerNumber(coordinator)])


class TimozTvSleepTimerNumber(CoordinatorEntity[TimozTvCoordinator], NumberEntity):
    """Sleep timer in minutes (0 = disabled)."""

    _attr_has_entity_name = False
    _attr_name = "Timoz TV Minuterie Veille"
    _attr_unique_id = "timoz_tv_sleep_timer"
    _attr_icon = "mdi:timer-outline"
    _attr_native_min_value = 0
    _attr_native_max_value = 240
    _attr_native_step = 5
    _attr_native_unit_of_measurement = UnitOfTime.MINUTES
    _attr_mode = NumberMode.BOX

    def __init__(self, coordinator: TimozTvCoordinator) -> None:
        super().__init__(coordinator)
        self._attr_device_info = coordinator.device_info

    @property
    def native_value(self) -> float | None:
        return float(self.coordinator.data.get("sleep_timer_minutes") or 0)

    async def async_set_native_value(self, value: float) -> None:
        await self.coordinator.async_send_command("set_sleep_timer", {"minutes": int(value)})
