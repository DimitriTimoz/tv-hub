"""WebSocket & HTTP coordinator connecting Home Assistant to the TV Hub container."""

from __future__ import annotations

import asyncio
import json
import logging
import math
from pathlib import Path
from typing import Any

import aiohttp

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import EVENT_STATE_CHANGED
from homeassistant.core import Event, HomeAssistant, callback
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator

from .const import (
    BLOCKED_ENTITIES,
    BRIDGE_CONFIG_PATH,
    DEFAULT_HTTP_URL,
    DEFAULT_WS_URL,
    DOMAIN,
    SYNCED_DOMAINS,
)

_LOGGER = logging.getLogger(__name__)


def _contains_blocked(value: Any, blocked: frozenset[str]) -> str | None:
    if isinstance(value, str):
        low = value.strip().lower()
        for blk in blocked:
            if low == blk or blk in low:
                return blk
        return None
    if isinstance(value, list | tuple | set):
        for item in value:
            hit = _contains_blocked(item, blocked)
            if hit:
                return hit
    elif isinstance(value, dict):
        for item in value.values():
            hit = _contains_blocked(item, blocked)
            if hit:
                return hit
    return None


def _to_json_value(val: Any) -> Any:
    if val is None or isinstance(val, (str, bool, int)):
        return val
    if isinstance(val, float):
        return val if math.isfinite(val) else str(val)
    if isinstance(val, (list, tuple, set)):
        return [_to_json_value(x) for x in val]
    if isinstance(val, dict):
        return {str(k): _to_json_value(v) for k, v in val.items()}
    if hasattr(val, "items"):
        return {str(k): _to_json_value(v) for k, v in val.items()}
    if hasattr(val, "isoformat"):
        return val.isoformat()
    return str(val)


def _serialize_state(state_obj: Any) -> dict[str, Any]:
    return {
        "entity_id": state_obj.entity_id,
        "state": state_obj.state,
        "attributes": _to_json_value(dict(state_obj.attributes)),
        "last_changed": state_obj.last_changed.isoformat() if state_obj.last_changed else "",
    }


def load_bridge_config() -> dict[str, Any]:
    """Read .timoz_tv_bridge.json (URLs, bridge token, protected entities)."""
    cfg: dict[str, Any] = {
        "ws_url": DEFAULT_WS_URL,
        "http_url": DEFAULT_HTTP_URL,
        "bridge_token": "",
        "blocked_entities": BLOCKED_ENTITIES,
    }
    p = Path(BRIDGE_CONFIG_PATH)
    if p.exists():
        try:
            data = json.loads(p.read_text(encoding="utf-8"))
            cfg["ws_url"] = str(data.get("ws_url") or DEFAULT_WS_URL)
            cfg["http_url"] = str(data.get("http_url") or DEFAULT_HTTP_URL)
            cfg["bridge_token"] = str(data.get("bridge_token") or "")
            blocked = data.get("blocked_entities") or []
            if isinstance(blocked, (list, tuple, set)):
                cfg["blocked_entities"] = frozenset(str(e).strip().lower() for e in blocked if str(e).strip())
        except Exception as err:
            _LOGGER.warning("Unable to read %s: %s", BRIDGE_CONFIG_PATH, err)
    return cfg


class TimozTvCoordinator(DataUpdateCoordinator[dict[str, Any]]):
    """Manages bidirectional real-time WebSocket communication with TV Hub."""

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry) -> None:
        super().__init__(hass, _LOGGER, name="TV Hub")
        self.entry = entry
        self.cfg: dict[str, Any] = {
            "ws_url": DEFAULT_WS_URL,
            "http_url": DEFAULT_HTTP_URL,
            "bridge_token": "",
            "blocked_entities": BLOCKED_ENTITIES,
        }
        self.blocked_entities: frozenset[str] = BLOCKED_ENTITIES
        self.session = async_get_clientsession(hass)
        self._ws: aiohttp.ClientWebSocketResponse | None = None
        self._bg_task: asyncio.Task[None] | None = None
        self._unsub_bus: Any = None
        self._stop_event = asyncio.Event()
        self.connected = False
        self.data: dict[str, Any] = {
            "power": "on",
            "playback_state": "idle",
            "active_app": "home",
            "source_type": "home",
            "title": "TV Hub",
            "subtitle": "Home · Ready",
            "volume": 60,
            "muted": False,
            "active_audio_label": "TV (HDMI)",
            "audio_sinks": [],
            "ambilight_hue": False,
            "screensaver_mode": "Immich Memories",
            "sleep_timer_minutes": 0,
            "duration": 0.0,
            "position": 0.0,
            "artwork_url": "",
        }
        self.device_info = DeviceInfo(
            identifiers={(DOMAIN, "timoz_tv")},
            name="TV Hub",
            manufacturer="TV Hub",
            model="Linux Wayland Smart TV",
        )

    async def async_start(self) -> None:
        self._stop_event.clear()
        self.cfg = await self.hass.async_add_executor_job(load_bridge_config)
        self.blocked_entities = self.cfg.get("blocked_entities") or BLOCKED_ENTITIES
        self._unsub_bus = self.hass.bus.async_listen(EVENT_STATE_CHANGED, self._handle_state_changed)
        self._bg_task = self.entry.async_create_background_task(
            self.hass, self._ws_loop(), "timoz_tv_ws_bridge"
        )

    async def async_stop(self) -> None:
        self._stop_event.set()
        if self._unsub_bus:
            self._unsub_bus()
            self._unsub_bus = None
        if self._ws and not self._ws.closed:
            await self._ws.close()
        if self._bg_task:
            self._bg_task.cancel()

    def _build_snapshot(self) -> dict[str, dict[str, Any]]:
        out: dict[str, dict[str, Any]] = {}
        for st in self.hass.states.async_all():
            if st.domain not in SYNCED_DOMAINS:
                continue
            if st.entity_id in self.blocked_entities:
                continue
            out[st.entity_id] = _serialize_state(st)
        return out

    @callback
    def _handle_state_changed(self, event: Event) -> None:
        entity_id = event.data.get("entity_id")
        new_state = event.data.get("new_state")
        if not entity_id or not new_state or entity_id in self.blocked_entities:
            return
        if new_state.domain not in SYNCED_DOMAINS:
            return
        if self._ws and not self._ws.closed and self.connected:
            self.hass.async_create_task(
                self._send_ws({
                    "type": "ha_state_changed",
                    "entity_id": entity_id,
                    "state": _serialize_state(new_state),
                })
            )

    async def _send_ws(self, payload: dict[str, Any]) -> None:
        if self._ws and not self._ws.closed:
            try:
                await self._ws.send_str(json.dumps(payload, ensure_ascii=False, default=str))
            except Exception as err:
                _LOGGER.warning("TV Hub WS send failed: %s", err)

    async def async_send_command(self, command: str, data: dict[str, Any] | None = None) -> None:
        if self._ws and not self._ws.closed and self.connected:
            await self._send_ws({"type": "ha_command", "command": command, "data": data or {}})
            return
        try:
            async with self.session.post(
                f"{self.cfg['http_url']}/api/tv/command",
                json={"command": command, "data": data or {}},
                timeout=aiohttp.ClientTimeout(total=10),
            ) as resp:
                if resp.status >= 400:
                    _LOGGER.warning("TV Hub HTTP command %s returned %s", command, resp.status)
        except Exception as err:
            _LOGGER.warning("TV Hub command %s failed: %s", command, err)

    async def async_http_get(self, path: str) -> dict[str, Any]:
        async with self.session.get(
            f"{self.cfg['http_url']}{path}",
            timeout=aiohttp.ClientTimeout(total=8),
        ) as resp:
            resp.raise_for_status()
            return await resp.json()

    async def async_http_post(self, path: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
        async with self.session.post(
            f"{self.cfg['http_url']}{path}",
            json=payload or {},
            timeout=aiohttp.ClientTimeout(total=25),
        ) as resp:
            resp.raise_for_status()
            return await resp.json()

    async def _handle_call_service(self, msg: dict[str, Any]) -> None:
        req_id = str(msg.get("id") or "")
        domain = str(msg.get("domain") or "")
        service = str(msg.get("service") or "")
        service_data = dict(msg.get("service_data") or {})
        return_response = bool(msg.get("return_response", False))

        blocked = _contains_blocked(service_data, self.blocked_entities)
        if blocked:
            await self._send_ws({
                "type": "rpc_result",
                "id": req_id,
                "ok": False,
                "error": f"Protected entity blocked: {blocked}",
            })
            return

        try:
            res = await self.hass.services.async_call(
                domain,
                service,
                service_data,
                blocking=True,
                return_response=return_response,
            )
            await self._send_ws({"type": "rpc_result", "id": req_id, "ok": True, "result": res})
        except Exception as err:
            await self._send_ws({"type": "rpc_result", "id": req_id, "ok": False, "error": str(err)})

    async def _ws_loop(self) -> None:
        while not self._stop_event.is_set():
            try:
                self.cfg = await self.hass.async_add_executor_job(load_bridge_config)
                self.blocked_entities = self.cfg.get("blocked_entities") or BLOCKED_ENTITIES
                async with self.session.ws_connect(self.cfg["ws_url"], heartbeat=25.0) as ws:
                    self._ws = ws
                    await ws.send_json({"type": "auth", "token": self.cfg["bridge_token"]})
                    async for raw_msg in ws:
                        if raw_msg.type != aiohttp.WSMsgType.TEXT:
                            continue
                        msg = json.loads(raw_msg.data)
                        mtype = msg.get("type")
                        if mtype == "auth_ok":
                            self.connected = True
                            if isinstance(msg.get("state"), dict):
                                self.async_set_updated_data(msg["state"])
                            await self._send_ws({"type": "ha_snapshot", "entities": self._build_snapshot()})
                        elif mtype == "tv_state":
                            if isinstance(msg.get("state"), dict):
                                self.async_set_updated_data(msg["state"])
                        elif mtype == "call_service":
                            self.hass.async_create_task(self._handle_call_service(msg))
            except asyncio.CancelledError:
                raise
            except Exception as err:
                _LOGGER.debug("TV Hub WS bridge reconnect: %s", err)
            finally:
                self.connected = False
                self._ws = None

            if not self._stop_event.is_set():
                await asyncio.sleep(3.0)
