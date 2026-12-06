"""Jellyfin SyncPlay (Watch Party) client & WebSocket coordinator for TV Hub."""

from __future__ import annotations

import asyncio
import contextlib
import json
from datetime import datetime, timezone
from typing import Any
from urllib.parse import quote

import websockets

from .jellyfin_client import JellyfinClient, _ticks_to_seconds


def _iso_utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")


class SyncPlayManager:
    """Manages Jellyfin SyncPlay session, WebSocket events, and TV playback synchronization."""

    def __init__(self, jellyfin: JellyfinClient, hub: Any) -> None:
        self.jellyfin = jellyfin
        self.hub = hub
        self._lock = asyncio.Lock()
        self._ws: Any = None
        self._ws_task: asyncio.Task[Any] | None = None
        self._ping_task: asyncio.Task[Any] | None = None
        self._active: bool = False
        self._group_id: str = ""
        self._group_name: str = ""
        self._participants: list[str] = []
        self._is_playing: bool = False
        self._item_id: str = ""
        self._playlist_item_id: str = ""
        self._last_error: str = ""

    def get_public_state(self) -> dict[str, Any]:
        return {
            "active": self._active and bool(self._group_id),
            "group_id": self._group_id,
            "group_name": self._group_name,
            "participants": list(self._participants),
            "is_playing": self._is_playing,
            "item_id": self._item_id,
            "last_error": self._last_error,
        }

    async def _publish_state(self) -> None:
        await self.hub.update_tv_state({"syncplay": self.get_public_state()})

    def _current_tv_jellyfin_item_id(self) -> str:
        if self.hub and isinstance(getattr(self.hub, "tv_state", None), dict):
            if self.hub.tv_state.get("source_type") == "jellyfin":
                return str(self.hub.tv_state.get("media_content_id") or "")
        return ""

    async def _jf_post(self, path: str, body: dict[str, Any] | None = None) -> Any:
        _, _ = await self.jellyfin.ensure_auth()
        url = f"{self.jellyfin.base_url}{path}"
        headers = {
            "Authorization": self.jellyfin._auth_header(),
            "Accept": "application/json",
        }
        kwargs: dict[str, Any] = {"headers": headers}
        if body is not None:
            kwargs["json"] = body
        resp = await self.jellyfin._http.post(url, **kwargs)
        if resp.status_code == 401 and not self.jellyfin.api_key:
            await self.jellyfin.ensure_auth(force=True)
            headers["Authorization"] = self.jellyfin._auth_header()
            resp = await self.jellyfin._http.post(url, **kwargs)
        resp.raise_for_status()
        if not resp.content:
            return {}
        try:
            return resp.json()
        except Exception:
            return {}

    async def list_groups(self) -> list[dict[str, Any]]:
        try:
            raw = await self.jellyfin.get_json("/SyncPlay/List")
        except Exception as exc:
            self._last_error = str(exc)
            return []
        if not isinstance(raw, list):
            return []
        groups: list[dict[str, Any]] = []
        for g in raw:
            if not isinstance(g, dict):
                continue
            gid = str(g.get("GroupId") or "")
            if not gid:
                continue
            groups.append({
                "group_id": gid,
                "group_name": str(g.get("GroupName") or "Watch Party"),
                "participants": [str(p) for p in (g.get("Participants") or []) if p],
                "state": str(g.get("State") or "Idle"),
                "playing_item_id": str(g.get("PlayingItemId") or ""),
                "last_updated": str(g.get("LastUpdatedAt") or ""),
            })
        return groups

    async def _declare_capabilities(self) -> None:
        with contextlib.suppress(Exception):
            await self._jf_post(
                "/Sessions/Capabilities/Full",
                {
                    "PlayableMediaTypes": ["Video"],
                    "SupportedCommands": [
                        "Play",
                        "PlayState",
                        "PlayMediaSource",
                        "SetAudioStreamIndex",
                        "SetSubtitleStreamIndex",
                    ],
                    "SupportsMediaControl": True,
                    "SupportsPersistentIdentifier": True,
                },
            )

    def _ws_url(self, token: str) -> str:
        base = self.jellyfin.base_url.rstrip("/")
        if base.startswith("https://"):
            ws_base = "wss://" + base[len("https://"):]
        elif base.startswith("http://"):
            ws_base = "ws://" + base[len("http://"):]
        else:
            ws_base = f"wss://{base}"
        return f"{ws_base}/socket?api_key={quote(token)}&deviceId={quote(self.jellyfin.device_id)}"

    async def _ensure_ws(self) -> None:
        if self._ws is not None and self._ws_task is not None and not self._ws_task.done():
            return
        _, token = await self.jellyfin.ensure_auth()
        url = self._ws_url(token)
        headers = {"Authorization": self.jellyfin._auth_header()}
        try:
            self._ws = await websockets.connect(
                url,
                additional_headers=headers,
                ping_interval=25,
                ping_timeout=20,
                open_timeout=10,
            )
        except Exception as exc:
            status = getattr(getattr(exc, "response", None), "status_code", None)
            if status in (401, 403) and not self.jellyfin.api_key:
                _, token = await self.jellyfin.ensure_auth(force=True)
                url = self._ws_url(token)
                headers = {"Authorization": self.jellyfin._auth_header()}
                self._ws = await websockets.connect(
                    url,
                    additional_headers=headers,
                    ping_interval=25,
                    ping_timeout=20,
                    open_timeout=10,
                )
            else:
                raise
        await self._declare_capabilities()
        self._ws_task = asyncio.create_task(self._ws_loop())
        self._ping_task = asyncio.create_task(self._keepalive_loop())

    async def _stop_ws(self) -> None:
        if self._ping_task:
            self._ping_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._ping_task
            self._ping_task = None
        if self._ws_task:
            self._ws_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._ws_task
            self._ws_task = None
        if self._ws is not None:
            with contextlib.suppress(Exception):
                await self._ws.close()
            self._ws = None

    async def _keepalive_loop(self) -> None:
        try:
            while self._ws is not None:
                await asyncio.sleep(25)
                if self._ws is not None:
                    with contextlib.suppress(Exception):
                        await self._ws.send(json.dumps({"MessageType": "KeepAlive"}))
                    if self._active and self._group_id:
                        with contextlib.suppress(Exception):
                            await self._jf_post("/SyncPlay/Ping", {"Ping": 40})
        except asyncio.CancelledError:
            raise

    async def _ws_loop(self) -> None:
        ws = self._ws
        if ws is None:
            return
        try:
            async for raw in ws:
                try:
                    msg = json.loads(raw)
                except Exception:
                    continue
                if isinstance(msg, dict):
                    await self._handle_ws_message(msg)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            self._last_error = str(exc)

    async def _handle_ws_message(self, msg: dict[str, Any]) -> None:
        mtype = msg.get("MessageType")
        data = msg.get("Data")
        if mtype == "ForceKeepAlive":
            if self._ws is not None:
                with contextlib.suppress(Exception):
                    await self._ws.send(json.dumps({"MessageType": "KeepAlive"}))
            return

        if mtype == "SyncPlayGroupUpdate" and isinstance(data, dict):
            utype = str(data.get("Type") or "")
            gid = str(data.get("GroupId") or self._group_id)
            gdata = data.get("Data")

            if utype in ("GroupDoesNotExist", "GroupLeft"):
                self._active = False
                self._group_id = ""
                self._group_name = ""
                self._participants = []
                self._is_playing = False
                await self._publish_state()
                return

            if gid:
                self._group_id = gid
                self._active = True

            if isinstance(gdata, dict):
                if gdata.get("GroupName"):
                    self._group_name = str(gdata["GroupName"])
                if isinstance(gdata.get("Participants"), list):
                    self._participants = [str(p) for p in gdata["Participants"] if p]
                if "State" in gdata:
                    self._is_playing = str(gdata.get("State") or "").lower() == "playing"

                # Handle PlayQueue / GroupJoined playlist payload
                playlist = gdata.get("Playlist")
                if isinstance(playlist, list) and playlist:
                    pos_idx = int(gdata.get("PlayingItemIndex") or 0)
                    pos_idx = max(0, min(pos_idx, len(playlist) - 1))
                    entry = playlist[pos_idx] if isinstance(playlist[pos_idx], dict) else {}
                    next_item_id = str(entry.get("ItemId") or "")
                    self._playlist_item_id = str(entry.get("PlaylistItemId") or self._playlist_item_id)
                    start_pos = _ticks_to_seconds(gdata.get("StartPositionTicks"))
                    if next_item_id and next_item_id != self._item_id:
                        self._item_id = next_item_id
                        if self._current_tv_jellyfin_item_id() != next_item_id:
                            with contextlib.suppress(Exception):
                                stream_info = await self.jellyfin.get_playback_session(next_item_id)
                                await self.hub.broadcast_to_tv({
                                    "type": "syncplay_load",
                                    "session": stream_info,
                                    "position_sec": start_pos,
                                    "is_playing": self._is_playing,
                                })

            # Fallback refresh participants/name from /SyncPlay/List if missing
            if self._group_id and (not self._group_name or not self._participants):
                groups = await self.list_groups()
                for g in groups:
                    if g["group_id"] == self._group_id:
                        self._group_name = g["group_name"]
                        self._participants = g["participants"]
                        break

            await self._publish_state()
            return

        if mtype == "SyncPlayCommand" and isinstance(data, dict):
            cmd = str(data.get("Command") or "").strip().lower()
            pos_sec = _ticks_to_seconds(data.get("PositionTicks"))
            playlist_item_id = str(data.get("PlaylistItemId") or self._playlist_item_id)
            if playlist_item_id:
                self._playlist_item_id = playlist_item_id
            if cmd == "unpause" or cmd == "play":
                self._is_playing = True
            elif cmd in ("pause", "stop"):
                self._is_playing = False
            await self._publish_state()
            await self.hub.broadcast_to_tv({
                "type": "syncplay_command",
                "command": "play" if cmd == "unpause" else cmd,
                "position_sec": pos_sec,
                "when": str(data.get("When") or ""),
                "playlist_item_id": playlist_item_id,
            })

    async def create_group(
        self,
        group_name: str = "Salon Watch Party",
        current_item_id: str = "",
        position_sec: float = 0.0,
    ) -> dict[str, Any]:
        async with self._lock:
            self._last_error = ""
            try:
                await self._ensure_ws()
                name = (group_name or "Salon Watch Party").strip()[:60]
                created = await self._jf_post("/SyncPlay/New", {"GroupName": name})
                self._group_id = ""
                self._group_name = name
                self._participants = []
                if isinstance(created, dict) and created.get("GroupId"):
                    self._group_id = str(created["GroupId"])
                    self._group_name = str(created.get("GroupName") or name)
                    self._participants = [str(p) for p in (created.get("Participants") or []) if p]
                if not self._group_id:
                    groups = await self.list_groups()
                    matched = next((g for g in groups if g["group_name"] == name), groups[-1] if groups else None)
                    if matched:
                        self._group_id = matched["group_id"]
                        self._group_name = matched["group_name"]
                        self._participants = matched["participants"]
                if not self._group_id:
                    self._active = False
                    raise RuntimeError("Jellyfin did not return a SyncPlay group")
                self._active = True
                if current_item_id:
                    self._item_id = current_item_id
                    with contextlib.suppress(Exception):
                        await self._jf_post(
                            "/SyncPlay/SetNewQueue",
                            {
                                "PlayingQueue": [current_item_id],
                                "PlayingItemPosition": 0,
                                "StartPositionTicks": int(max(0.0, position_sec) * 10_000_000),
                            },
                        )
                await self._publish_state()
                return self.get_public_state()
            except Exception as exc:
                self._last_error = str(exc)
                await self._publish_state()
                raise

    async def join_group(self, group_id: str) -> dict[str, Any]:
        async with self._lock:
            self._last_error = ""
            try:
                await self._ensure_ws()
                await self._jf_post("/SyncPlay/Join", {"GroupId": group_id})
                self._active = True
                self._group_id = group_id
                groups = await self.list_groups()
                matched = next((g for g in groups if g["group_id"] == group_id), None)
                if matched:
                    self._group_name = matched["group_name"]
                    self._participants = matched["participants"]
                    if matched["playing_item_id"] and self._current_tv_jellyfin_item_id() != matched["playing_item_id"]:
                        self._item_id = matched["playing_item_id"]
                        with contextlib.suppress(Exception):
                            stream_info = await self.jellyfin.get_playback_session(matched["playing_item_id"])
                            await self.hub.broadcast_to_tv({
                                "type": "syncplay_load",
                                "session": stream_info,
                                "position_sec": 0.0,
                                "is_playing": matched["state"].lower() == "playing",
                            })
                await self._publish_state()
                return self.get_public_state()
            except Exception as exc:
                self._last_error = str(exc)
                await self._publish_state()
                raise

    async def leave_group(self) -> dict[str, Any]:
        async with self._lock:
            if self._active:
                with contextlib.suppress(Exception):
                    await self._jf_post("/SyncPlay/Leave")
            self._active = False
            self._group_id = ""
            self._group_name = ""
            self._participants = []
            self._is_playing = False
            self._item_id = ""
            self._playlist_item_id = ""
            self._last_error = ""
            await self._stop_ws()
            await self._publish_state()
            return self.get_public_state()

    async def send_action(
        self,
        action: str,
        position_sec: float = 0.0,
        item_id: str = "",
    ) -> dict[str, Any]:
        if not self._active:
            return self.get_public_state()
        act = action.strip().lower()
        ticks = int(max(0.0, position_sec) * 10_000_000)
        try:
            if act == "play":
                await self._jf_post("/SyncPlay/Unpause")
                self._is_playing = True
            elif act == "pause":
                await self._jf_post("/SyncPlay/Pause")
                self._is_playing = False
            elif act == "seek":
                await self._jf_post("/SyncPlay/Seek", {"PositionTicks": ticks})
            elif act == "stop":
                await self._jf_post("/SyncPlay/Stop")
                self._is_playing = False
            elif act == "queue" and item_id:
                self._item_id = item_id
                await self._jf_post(
                    "/SyncPlay/SetNewQueue",
                    {
                        "PlayingQueue": [item_id],
                        "PlayingItemPosition": 0,
                        "StartPositionTicks": ticks,
                    },
                )
            elif act == "ready":
                await self._jf_post(
                    "/SyncPlay/Ready",
                    {
                        "When": _iso_utc_now(),
                        "PositionTicks": ticks,
                        "IsPlaying": self._is_playing,
                        "PlaylistItemId": self._playlist_item_id or "00000000-0000-0000-0000-000000000000",
                    },
                )
        except Exception as exc:
            self._last_error = str(exc)
            await self._publish_state()
            raise
        await self._publish_state()
        return self.get_public_state()

    async def close(self) -> None:
        await self.leave_group()
