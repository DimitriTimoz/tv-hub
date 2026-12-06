"""Real-time Home Assistant WebSocket bridge and TV/Remote client state hub."""

from __future__ import annotations

import asyncio
import json
import secrets
import time
from typing import Any

from fastapi import WebSocket

from .config import contains_blocked_entity, get_public_config, load_state, normalize_screensaver_mode, save_state
from .system_control import get_airplay_status, get_audio_status, read_hdmi_dpms


class BridgeHub:
    """Coordinates bidirectional state sync between Home Assistant, TV UI, and Mobile Remote."""

    def __init__(self, bridge_token: str, public_config: dict[str, Any] | None = None) -> None:
        public_config = public_config if public_config is not None else get_public_config({})
        self.blocked_entities = public_config["home_assistant"]["blocked_entities"]
        self.photos_enabled = public_config["modules"]["photos"]
        self.bridge_token = bridge_token
        self.ha_ws: WebSocket | None = None
        self.ha_entities: dict[str, dict[str, Any]] = {}
        self.tv_clients: set[WebSocket] = set()
        self.remote_clients: set[WebSocket] = set()
        self.audio_lock = asyncio.Lock()
        self._pending_rpc: dict[str, asyncio.Future[Any]] = {}

        persisted = load_state()
        self.tv_state: dict[str, Any] = {
            "power": "on" if read_hdmi_dpms() != "Off" else "standby",
            "playback_state": "idle",  # idle | playing | paused | buffering
            "active_app": "home",
            "source_type": "home",  # home | jellyfin | music | radio | photos | youtube | camera | airplay
            "title": public_config["app"]["name"],
            "subtitle": "Home · Ready",
            "series_name": "",
            "season_number": None,
            "episode_number": None,
            "media_content_id": "",
            "artwork_url": "",
            "duration": 0.0,
            "position": 0.0,
            "audio_index": None,
            "subtitle_index": None,
            "audio_tracks": [],
            "subtitle_tracks": [],
            "volume": 60,
            "muted": False,
            "audio_output": persisted.get("audio_output", "auto"),
            "active_audio_label": public_config["app"]["audio_hdmi_label"],
            "audio_sinks": [],
            "ambilight_hue": bool(persisted.get("ambilight_hue", False)),
            "ambilight_profile": str(persisted.get("ambilight_profile") or public_config.get("ambilight", {}).get("profile") or "vivid"),
            "screensaver_mode": normalize_screensaver_mode(persisted["screensaver_mode"], self.photos_enabled),
            "screensaver_active": False,
            "sleep_timer_minutes": int(persisted.get("sleep_timer_minutes", 0)),
            "sleep_timer_end_ts": float(persisted.get("sleep_timer_end_ts", 0.0)),
            "sleep_at_end_of_episode": bool(persisted.get("sleep_at_end_of_episode", False)),
            "airplay": get_airplay_status(),
            "pip_active": False,
            "ha_connected": False,
            "updated_at": time.time(),
        }
        self.ambilight_config: dict[str, Any] = dict(public_config.get("ambilight") or {})
        self._ambilight_active = False
        self._ambilight_snapshot: dict[str, dict[str, Any]] = {}
        self._ambilight_last_sent: dict[str, tuple[float, int, int, int, int]] = {}

    def get_public_ha_entities(self) -> dict[str, dict[str, Any]]:
        """Return cached HA entities excluding any strictly blocked entities."""
        return {
            eid: data
            for eid, data in self.ha_entities.items()
            if not contains_blocked_entity(eid, self.blocked_entities)
        }

    async def refresh_system_telemetry(self) -> None:
        async with self.audio_lock:
            audio = await get_audio_status()
            self.tv_state.update(
                volume=audio["volume"], muted=audio["muted"],
                active_audio_label=audio["active_label"], audio_output=audio["active_label"],
                audio_sinks=audio["sinks"],
            )
        airplay = get_airplay_status()
        dpms = read_hdmi_dpms()
        self.tv_state["airplay"] = airplay
        if dpms == "Off":
            self.tv_state["power"] = "standby"
        elif dpms == "On" and self.tv_state["power"] == "standby":
            self.tv_state["power"] = "on"
        self.tv_state["ha_connected"] = self.ha_ws is not None
        self.tv_state["updated_at"] = time.time()

    async def update_tv_state(self, patch: dict[str, Any]) -> None:
        persist_keys = {
            "ambilight_hue",
            "ambilight_profile",
            "screensaver_mode",
            "sleep_timer_minutes",
            "sleep_timer_end_ts",
            "sleep_at_end_of_episode",
            "audio_output",
        }
        to_persist = {k: v for k, v in patch.items() if k in persist_keys}
        if to_persist:
            save_state(to_persist)
        self.tv_state.update(patch)
        self.tv_state["ha_connected"] = self.ha_ws is not None
        self.tv_state["updated_at"] = time.time()
        await self.broadcast_state()

    async def broadcast_state(self) -> None:
        msg = {"type": "tv_state", "state": self.tv_state}
        await asyncio.gather(
            self._broadcast(self.tv_clients, msg),
            self._broadcast(self.remote_clients, msg),
            self._send_ha({"type": "tv_state", "state": self.tv_state}),
            return_exceptions=True,
        )

    async def broadcast_to_tv(self, payload: dict[str, Any]) -> None:
        await self._broadcast(self.tv_clients, payload)

    async def broadcast_to_remotes(self, payload: dict[str, Any]) -> None:
        await self._broadcast(self.remote_clients, payload)

    async def _broadcast(self, pool: set[WebSocket], payload: dict[str, Any]) -> None:
        if not pool:
            return
        text = json.dumps(payload, ensure_ascii=False, default=str)
        dead: list[WebSocket] = []
        for ws in list(pool):
            try:
                await ws.send_text(text)
            except Exception:
                dead.append(ws)
        for ws in dead:
            pool.discard(ws)

    async def apply_ambilight_frame(self, zones: list[dict[str, Any]], active: bool = True) -> None:
        """Apply HyperHDR-style per-zone RGB+brightness frames directly over the HA WebSocket."""
        if not active or not self.tv_state.get("ambilight_hue"):
            await self.restore_ambilight()
            return
        if self.ha_ws is None or not isinstance(zones, list) or not zones:
            return

        if not self._ambilight_active:
            self._ambilight_active = True
            self._ambilight_snapshot = {}
            for z in zones:
                eid = str(z.get("entity_id") or "").strip() if isinstance(z, dict) else ""
                if not eid or not eid.startswith("light.") or contains_blocked_entity(eid, self.blocked_entities):
                    continue
                cur = self.ha_entities.get(eid)
                if isinstance(cur, dict):
                    attrs = cur.get("attributes") or {}
                    self._ambilight_snapshot[eid] = {
                        "state": cur.get("state", "off"),
                        "brightness": attrs.get("brightness"),
                        "rgb_color": attrs.get("rgb_color"),
                        "color_temp_kelvin": attrs.get("color_temp_kelvin"),
                        "color_mode": attrs.get("color_mode"),
                    }

        now = time.monotonic()
        min_interval = max(0.1, float(self.ambilight_config.get("min_interval_ms", 220)) / 1000.0)
        default_tr = max(0.0, min(5.0, float(self.ambilight_config.get("transition_s", 0.25))))

        for z in zones:
            if not isinstance(z, dict):
                continue
            eid = str(z.get("entity_id") or "").strip()
            rgb = z.get("rgb")
            if (
                not eid
                or not eid.startswith("light.")
                or contains_blocked_entity(eid, self.blocked_entities)
                or not isinstance(rgb, (list, tuple))
                or len(rgb) != 3
            ):
                continue
            r, g, b = (max(0, min(255, int(c))) for c in rgb)
            bri = max(1, min(100, int(z.get("brightness_pct", 50))))
            tr = max(0.0, min(5.0, float(z.get("transition", default_tr))))
            prev = self._ambilight_last_sent.get(eid)
            if prev is not None:
                pts, pr, pg, pb, pbri = prev
                if (now - pts) < min_interval:
                    continue
                if (abs(r - pr) + abs(g - pg) + abs(b - pb)) < 14 and abs(bri - pbri) < 4:
                    continue
            self._ambilight_last_sent[eid] = (now, r, g, b, bri)
            await self._send_ha({
                "type": "call_service",
                "id": f"ambi-{secrets.token_hex(6)}",
                "domain": "light",
                "service": "turn_on",
                "service_data": {
                    "entity_id": eid,
                    "rgb_color": [r, g, b],
                    "brightness_pct": bri,
                    "transition": tr,
                },
                "return_response": False,
            })

    async def restore_ambilight(self) -> None:
        """Restore light states captured before Ambilight started."""
        if not self._ambilight_active:
            return
        self._ambilight_active = False
        self._ambilight_last_sent.clear()
        snapshot = dict(self._ambilight_snapshot)
        self._ambilight_snapshot.clear()
        if not self.ambilight_config.get("restore_on_stop", True) or self.ha_ws is None:
            return

        for eid, snap in snapshot.items():
            if contains_blocked_entity(eid, self.blocked_entities):
                continue
            if snap.get("state") == "off":
                await self._send_ha({
                    "type": "call_service",
                    "id": f"ambi-{secrets.token_hex(6)}",
                    "domain": "light",
                    "service": "turn_off",
                    "service_data": {"entity_id": eid, "transition": 1.2},
                    "return_response": False,
                })
            elif snap.get("state") == "on":
                svc_data: dict[str, Any] = {"entity_id": eid, "transition": 1.2}
                if snap.get("brightness") is not None:
                    svc_data["brightness"] = int(snap["brightness"])
                if snap.get("color_mode") == "color_temp" and snap.get("color_temp_kelvin"):
                    svc_data["color_temp_kelvin"] = int(snap["color_temp_kelvin"])
                elif isinstance(snap.get("rgb_color"), (list, tuple)) and len(snap["rgb_color"]) == 3:
                    svc_data["rgb_color"] = [int(c) for c in snap["rgb_color"]]
                await self._send_ha({
                    "type": "call_service",
                    "id": f"ambi-{secrets.token_hex(6)}",
                    "domain": "light",
                    "service": "turn_on",
                    "service_data": svc_data,
                    "return_response": False,
                })

    async def _send_ha(self, payload: dict[str, Any]) -> None:
        if self.ha_ws is None:
            return
        try:
            await self.ha_ws.send_text(json.dumps(payload, ensure_ascii=False, default=str))
        except Exception:
            self.ha_ws = None
            self.tv_state["ha_connected"] = False

    async def call_ha_service(
        self,
        domain: str,
        service: str,
        service_data: dict[str, Any] | None = None,
        return_response: bool = False,
    ) -> Any:
        data = service_data or {}
        blocked = contains_blocked_entity([f"{domain}.{service}", data], self.blocked_entities)
        if blocked:
            raise PermissionError(f"Protected entity: {blocked}")
        if self.ha_ws is None:
            raise ConnectionError("Home Assistant bridge is disconnected")

        req_id = secrets.token_hex(8)
        loop = asyncio.get_running_loop()
        fut: asyncio.Future[Any] = loop.create_future()
        self._pending_rpc[req_id] = fut
        try:
            await self._send_ha({
                "type": "call_service",
                "id": req_id,
                "domain": domain,
                "service": service,
                "service_data": data,
                "return_response": return_response,
            })
            return await asyncio.wait_for(fut, timeout=14.0)
        finally:
            self._pending_rpc.pop(req_id, None)

    def handle_ha_rpc_result(self, req_id: str, ok: bool, result: Any = None, error: str = "") -> None:
        fut = self._pending_rpc.get(req_id)
        if fut and not fut.done():
            if ok:
                fut.set_result(result)
            else:
                fut.set_exception(RuntimeError(error or "Home Assistant service failed"))

    async def update_ha_entities(self, entities: dict[str, dict[str, Any]], replace: bool = False) -> None:
        if replace:
            self.ha_entities = {
                eid: data
                for eid, data in entities.items()
                if not contains_blocked_entity(eid, self.blocked_entities)
            }
        else:
            for eid, data in entities.items():
                if not contains_blocked_entity(eid, self.blocked_entities):
                    self.ha_entities[eid] = data
        msg = {"type": "ha_entities", "entities": self.get_public_ha_entities()}
        await asyncio.gather(
            self._broadcast(self.tv_clients, msg),
            self._broadcast(self.remote_clients, msg),
            return_exceptions=True,
        )
