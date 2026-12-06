"""Sensor entity reporting the active Timoz TV app/view."""

from __future__ import annotations

from homeassistant.components.sensor import SensorEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import APP_TO_SOURCE, DOMAIN
from .coordinator import TimozTvCoordinator


async def async_setup_entry(
    hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback
) -> None:
    coordinator: TimozTvCoordinator = hass.data[DOMAIN][entry.entry_id]
    async_add_entities([TimozTvCurrentAppSensor(coordinator)])


class TimozTvCurrentAppSensor(CoordinatorEntity[TimozTvCoordinator], SensorEntity):
    """Active view/app on Timoz TV."""

    _attr_has_entity_name = False
    _attr_name = "Timoz TV Application"
    _attr_unique_id = "timoz_tv_current_app"
    _attr_icon = "mdi:apps"

    def __init__(self, coordinator: TimozTvCoordinator) -> None:
        super().__init__(coordinator)
        self._attr_device_info = coordinator.device_info

    @property
    def native_value(self) -> str:
        if self.coordinator.data.get("power") == "standby":
            return "Veille"
        app = str(self.coordinator.data.get("active_app") or "home")
        return APP_TO_SOURCE.get(app, app)
