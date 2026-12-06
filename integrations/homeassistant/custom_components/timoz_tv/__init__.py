"""Timoz TV custom integration for Home Assistant."""

from __future__ import annotations

import voluptuous as vol

from homeassistant.config_entries import SOURCE_IMPORT, ConfigEntry
from homeassistant.core import HomeAssistant, ServiceCall
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.typing import ConfigType

from .const import DOMAIN, PLATFORMS
from .coordinator import TimozTvCoordinator

CONFIG_SCHEMA = vol.Schema({DOMAIN: vol.Schema({}, extra=vol.ALLOW_EXTRA)}, extra=vol.ALLOW_EXTRA)


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    hass.data.setdefault(DOMAIN, {})
    if DOMAIN in config and not hass.config_entries.async_entries(DOMAIN):
        hass.async_create_task(
            hass.config_entries.flow.async_init(
                DOMAIN, context={"source": SOURCE_IMPORT}, data={}
            )
        )
    return True


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    hass.data.setdefault(DOMAIN, {})
    coordinator = TimozTvCoordinator(hass, entry)
    hass.data[DOMAIN][entry.entry_id] = coordinator
    await coordinator.async_start()
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)

    if not hass.services.has_service(DOMAIN, "show_toast"):
        async def _svc_toast(call: ServiceCall) -> None:
            await coordinator.async_send_command("show_toast", dict(call.data))

        async def _svc_pip(call: ServiceCall) -> None:
            await coordinator.async_send_command("show_camera_pip", dict(call.data))

        async def _svc_launch(call: ServiceCall) -> None:
            app = str(call.data.get("app") or "home")
            if app == "gaming":
                await coordinator.async_send_command("kyber_launch")
            else:
                await coordinator.async_send_command("launch_app", {"app": app})

        async def _svc_play_url(call: ServiceCall) -> None:
            await coordinator.async_send_command("play_url", {"url": str(call.data.get("url") or "")})

        async def _svc_ask_ai(call: ServiceCall) -> None:
            await coordinator.async_send_command("ask_ai", {"text": str(call.data.get("text") or "")})

        hass.services.async_register(
            DOMAIN,
            "show_toast",
            _svc_toast,
            schema=vol.Schema({
                vol.Required("title"): cv.string,
                vol.Optional("message", default=""): cv.string,
                vol.Optional("color", default="teal"): cv.string,
                vol.Optional("duration", default=6): vol.Coerce(int),
            }),
        )
        hass.services.async_register(
            DOMAIN,
            "show_camera_pip",
            _svc_pip,
            schema=vol.Schema({
                vol.Optional("show", default=True): cv.boolean,
                vol.Optional("duration", default=18): vol.Coerce(int),
                vol.Optional("title", default="Caméra Salon"): cv.string,
            }),
        )
        hass.services.async_register(
            DOMAIN,
            "launch_app",
            _svc_launch,
            schema=vol.Schema({vol.Required("app"): cv.string}),
        )
        hass.services.async_register(
            DOMAIN,
            "play_url",
            _svc_play_url,
            schema=vol.Schema({vol.Required("url"): cv.string}),
        )
        hass.services.async_register(
            DOMAIN,
            "ask_ai",
            _svc_ask_ai,
            schema=vol.Schema({vol.Required("text"): cv.string}),
        )

    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    unload_ok = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    coordinator: TimozTvCoordinator = hass.data[DOMAIN].pop(entry.entry_id)
    await coordinator.async_stop()
    return unload_ok
