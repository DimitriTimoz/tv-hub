"""Config flow for Timoz TV (auto-imported from configuration.yaml)."""

from __future__ import annotations

from typing import Any

from homeassistant import config_entries
from homeassistant.data_entry_flow import FlowResult

from .const import DOMAIN


class TimozTvConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    """Handle config flow for Timoz TV."""

    VERSION = 1

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        await self.async_set_unique_id(DOMAIN)
        self._abort_if_unique_id_configured()
        if user_input is not None:
            return self.async_create_entry(title="Timoz TV", data={})
        return self.async_show_form(step_id="user")

    async def async_step_import(self, import_info: dict[str, Any]) -> FlowResult:
        await self.async_set_unique_id(DOMAIN)
        self._abort_if_unique_id_configured()
        return self.async_create_entry(title="Timoz TV", data=import_info or {})
