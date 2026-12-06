"""Music Assistant client, curated live radio stations, ambient streams, and LRCLIB lyrics."""

from __future__ import annotations

import asyncio
import re
from typing import Any
from urllib.parse import urlencode

import httpx

CURATED_RADIOS: list[dict[str, Any]] = [
    {
        "id": "radio_fip",
        "name": "FIP",
        "subtitle": "Eclectic music from Radio France",
        "genre": "Eclectic",
        "stream_url": "https://icecast.radiofrance.fr/fip-hifi.aac",
        "accent": "#e2187b",
        "badge": "HI-FI",
    },
    {
        "id": "radio_fip_jazz",
        "name": "FIP Jazz",
        "subtitle": "Modern jazz and classics",
        "genre": "Jazz",
        "stream_url": "https://icecast.radiofrance.fr/fipjazz-hifi.aac",
        "accent": "#d97706",
        "badge": "JAZZ",
    },
    {
        "id": "radio_fip_electro",
        "name": "FIP Électro",
        "subtitle": "Electronic and downtempo",
        "genre": "Electronic",
        "stream_url": "https://icecast.radiofrance.fr/fipelectro-hifi.aac",
        "accent": "#06b6d4",
        "badge": "ELECTRONIC",
    },
    {
        "id": "radio_fip_groove",
        "name": "FIP Groove",
        "subtitle": "Soul, Funk, Hip-Hop",
        "genre": "Groove",
        "stream_url": "https://icecast.radiofrance.fr/fipgroove-hifi.aac",
        "accent": "#a855f7",
        "badge": "GROOVE",
    },
    {
        "id": "radio_france_inter",
        "name": "France Inter",
        "subtitle": "News, culture and comedy",
        "genre": "General interest",
        "stream_url": "https://icecast.radiofrance.fr/franceinter-hifi.aac",
        "accent": "#e11d48",
        "badge": "LIVE",
    },
    {
        "id": "radio_nova",
        "name": "Radio Nova",
        "subtitle": "A global music mix",
        "genre": "Groove and world music",
        "stream_url": "https://novazz.ice.infomaniak.ch/novazz-128.mp3",
        "accent": "#f97316",
        "badge": "MIX",
    },
    {
        "id": "radio_tsf_jazz",
        "name": "TSF Jazz",
        "subtitle": "Jazz around the clock",
        "genre": "Jazz",
        "stream_url": "https://tsfjazz.ice.infomaniak.ch/tsfjazz-high.mp3",
        "accent": "#eab308",
        "badge": "JAZZ",
    },
    {
        "id": "radio_groove_salad",
        "name": "SomaFM Groove Salad",
        "subtitle": "Ambient & Chillout Beats",
        "genre": "Chill / Lo-Fi",
        "stream_url": "https://ice2.somafm.com/groovesalad-256-mp3",
        "accent": "#10b981",
        "badge": "CHILL",
    },
    {
        "id": "radio_drone_zone",
        "name": "SomaFM Drone Zone",
        "subtitle": "Deep atmospheric ambient",
        "genre": "Ambient",
        "stream_url": "https://ice2.somafm.com/dronezone-256-mp3",
        "accent": "#3b82f6",
        "badge": "AMBIENT",
    },
    {
        "id": "radio_nightride",
        "name": "Nightride FM",
        "subtitle": "Synthwave & Retrowave",
        "genre": "Synthwave",
        "stream_url": "https://stream.nightride.fm/nightride.m4a",
        "accent": "#ec4899",
        "badge": "SYNTH",
    },
]


class MusicClient:
    """Async Music Assistant API wrapper + radio & LRCLIB lyrics helper."""

    def __init__(self, cfg: dict[str, Any], radios: list[dict[str, Any]] | None = None) -> None:
        self.base_url = (cfg.get("url") or "").rstrip("/")
        self.token = cfg.get("token") or ""
        self.radios = CURATED_RADIOS
        if isinstance(radios, list):
            self.radios = []
            for radio in radios:
                if not isinstance(radio, dict):
                    continue
                name = radio.get("name")
                url = radio.get("stream_url") or radio.get("url")
                if isinstance(name, str) and isinstance(url, str) and url:
                    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
                    self.radios.append({
                        **radio, "id": radio.get("id") or f"radio_{slug}", "name": name, "stream_url": url,
                        "subtitle": radio.get("subtitle") or "", "genre": radio.get("genre") or "Radio",
                        "artwork_url": radio.get("artwork_url") or radio.get("logo") or "",
                        "accent": radio.get("accent") or "#2563eb", "badge": radio.get("badge") or "LIVE",
                    })
        self._http = httpx.AsyncClient(
            timeout=httpx.Timeout(10.0, connect=4.0),
            follow_redirects=True,
        )

    async def close(self) -> None:
        await self._http.aclose()

    async def _ma_cmd(self, command: str, args: dict[str, Any] | None = None) -> Any:
        if not self.base_url or not self.token:
            return None
        headers = {"Authorization": f"Bearer {self.token}", "Content-Type": "application/json"}
        payload: dict[str, Any] = {"command": command}
        if args:
            payload["args"] = args
        resp = await self._http.post(f"{self.base_url}/api", json=payload, headers=headers)
        resp.raise_for_status()
        return resp.json()

    async def get_overview(self) -> dict[str, Any]:
        players: list[dict[str, Any]] = []
        playlists: list[dict[str, Any]] = []
        tracks: list[dict[str, Any]] = []
        ma_online = False

        try:
            res_players, res_playlists, res_tracks = await asyncio.gather(
                self._ma_cmd("players/all"),
                self._ma_cmd("music/playlists/library_items", {"limit": 12}),
                self._ma_cmd("music/tracks/library_items", {"limit": 20}),
                return_exceptions=True,
            )
            if isinstance(res_players, list):
                ma_online = True
                for p in res_players:
                    cm = p.get("current_media") or {}
                    players.append({
                        "player_id": p.get("player_id"),
                        "name": p.get("display_name") or p.get("name"),
                        "available": bool(p.get("available")),
                        "state": p.get("state", "idle"),
                        "volume": p.get("volume_level", 50),
                        "muted": bool(p.get("volume_muted")),
                        "title": cm.get("title") or "",
                        "artist": cm.get("artist") or "",
                        "album": cm.get("album") or "",
                        "image_url": cm.get("image_url") or "",
                        "duration": cm.get("duration") or 0,
                        "elapsed_time": p.get("elapsed_time") or 0,
                    })
            if isinstance(res_playlists, list):
                for pl in res_playlists:
                    playlists.append({
                        "uri": pl.get("uri"),
                        "name": pl.get("name"),
                        "owner": pl.get("owner") or "Music Assistant",
                    })
            if isinstance(res_tracks, list):
                for tr in res_tracks:
                    artists = ", ".join(a.get("name", "") for a in (tr.get("artists") or []) if a.get("name"))
                    tracks.append({
                        "uri": tr.get("uri"),
                        "name": tr.get("name"),
                        "artist": artists,
                        "duration": tr.get("duration") or 0,
                    })
        except Exception:
            pass

        return {
            "ma_online": ma_online,
            "players": players,
            "playlists": playlists,
            "tracks": tracks,
            "radios": self.radios,
        }

    async def player_command(self, player_id: str, action: str, value: Any = None) -> Any:
        if action == "play_pause":
            return await self._ma_cmd("players/cmd/play_pause", {"player_id": player_id})
        if action == "next":
            return await self._ma_cmd("players/cmd/next", {"player_id": player_id})
        if action == "previous":
            return await self._ma_cmd("players/cmd/previous", {"player_id": player_id})
        if action == "stop":
            return await self._ma_cmd("players/cmd/stop", {"player_id": player_id})
        if action == "volume":
            return await self._ma_cmd("players/cmd/volume_set", {"player_id": player_id, "volume_level": int(value)})
        if action == "play_media":
            return await self._ma_cmd("player_queues/play_media", {"queue_id": player_id, "media": value})
        return None

    async def get_lyrics(self, artist: str, title: str, album: str = "", duration: int = 0) -> dict[str, Any]:
        if not title:
            return {"found": False, "synced": [], "plain": ""}
        params: dict[str, Any] = {"track_name": title}
        if artist:
            params["artist_name"] = artist
        if album:
            params["album_name"] = album
        if duration and duration > 0:
            params["duration"] = int(duration)
        try:
            resp = await self._http.get(
                f"https://lrclib.net/api/get?{urlencode(params)}",
                headers={"User-Agent": "TVHub/1.0"},
                timeout=4.5,
            )
            if resp.status_code != 200:
                return {"found": False, "synced": [], "plain": ""}
            data = resp.json()
            synced_raw = data.get("syncedLyrics") or ""
            synced_lines: list[dict[str, Any]] = []
            for line in synced_raw.splitlines():
                if line.startswith("[") and "]" in line:
                    ts_part, txt = line[1:].split("]", 1)
                    try:
                        mm, ss = ts_part.split(":", 1)
                        t_sec = int(mm) * 60 + float(ss)
                        synced_lines.append({"time": round(t_sec, 2), "text": txt.strip()})
                    except Exception:
                        continue
            return {
                "found": bool(synced_lines or data.get("plainLyrics")),
                "synced": synced_lines,
                "plain": data.get("plainLyrics") or "",
            }
        except Exception:
            return {"found": False, "synced": [], "plain": ""}
