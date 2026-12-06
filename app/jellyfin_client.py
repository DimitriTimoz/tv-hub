"""Asynchronous Jellyfin API client and token-free proxy helpers."""

from __future__ import annotations

import asyncio
import hashlib
import re
import time
from pathlib import Path
from typing import Any
from urllib.parse import quote, urlencode

import httpx

from .config import IMAGE_CACHE_DIR

MAX_IMAGE_CACHE_BYTES = 450 * 1024 * 1024  # 450 MiB cap


def _ticks_to_minutes(ticks: int | None) -> int:
    if not ticks:
        return 0
    return max(0, int(round(ticks / 600_000_000)))


def _ticks_to_seconds(ticks: int | None) -> float:
    if not ticks:
        return 0.0
    return max(0.0, float(ticks) / 10_000_000.0)


def _format_item(item: dict[str, Any]) -> dict[str, Any]:
    item_id = item.get("Id", "")
    item_type = item.get("Type", "")
    user_data = item.get("UserData") or {}
    runtime_ticks = item.get("RunTimeTicks") or 0
    pos_ticks = user_data.get("PlaybackPositionTicks") or 0
    pct = float(user_data.get("PlayedPercentage") or 0.0)
    if not pct and runtime_ticks and pos_ticks:
        pct = min(100.0, round((pos_ticks / runtime_ticks) * 100.0, 1))

    # Resolve best backdrop and poster references
    backdrop_item_id = item_id
    backdrop_tag = ""
    if item.get("BackdropImageTags"):
        backdrop_tag = item["BackdropImageTags"][0]
    elif item.get("ParentBackdropImageTags") and item.get("ParentBackdropItemId"):
        backdrop_item_id = item["ParentBackdropItemId"]
        backdrop_tag = item["ParentBackdropImageTags"][0]

    poster_item_id = item_id
    poster_tag = (item.get("ImageTags") or {}).get("Primary", "")
    if item_type == "Episode" and item.get("SeriesId") and item.get("SeriesPrimaryImageTag"):
        series_poster_id = item["SeriesId"]
        series_poster_tag = item["SeriesPrimaryImageTag"]
    else:
        series_poster_id = item_id
        series_poster_tag = poster_tag

    logo_tag = (item.get("ImageTags") or {}).get("Logo", "")
    if not logo_tag and item.get("ParentLogoImageTag") and item.get("ParentLogoItemId"):
        logo_id = item["ParentLogoItemId"]
        logo_tag = item["ParentLogoImageTag"]
    else:
        logo_id = item_id

    poster_url = f"/api/jellyfin/image/{poster_item_id}/Primary?w=520&tag={poster_tag}" if poster_tag else (
        f"/api/jellyfin/image/{series_poster_id}/Primary?w=520&tag={series_poster_tag}" if series_poster_tag else ""
    )
    series_poster_url = f"/api/jellyfin/image/{series_poster_id}/Primary?w=520&tag={series_poster_tag}" if series_poster_tag else poster_url
    backdrop_url = f"/api/jellyfin/image/{backdrop_item_id}/Backdrop?w=1920&tag={backdrop_tag}" if backdrop_tag else poster_url
    logo_url = f"/api/jellyfin/image/{logo_id}/Logo?w=700&tag={logo_tag}" if logo_tag else ""

    return {
        "id": item_id,
        "name": item.get("Name", ""),
        "original_title": item.get("OriginalTitle", ""),
        "type": item_type,
        "year": item.get("ProductionYear"),
        "overview": (item.get("Overview") or "").strip(),
        "rating": round(float(item["CommunityRating"]), 1) if item.get("CommunityRating") else None,
        "critic_rating": item.get("CriticRating"),
        "official_rating": item.get("OfficialRating", ""),
        "genres": item.get("Genres") or [],
        "runtime_minutes": _ticks_to_minutes(runtime_ticks),
        "runtime_seconds": _ticks_to_seconds(runtime_ticks),
        "position_seconds": _ticks_to_seconds(pos_ticks),
        "position_ticks": pos_ticks,
        "runtime_ticks": runtime_ticks,
        "played_percentage": round(pct, 1),
        "played": bool(user_data.get("Played")),
        "favorite": bool(user_data.get("IsFavorite")),
        "series_id": item.get("SeriesId"),
        "series_name": item.get("SeriesName"),
        "season_number": item.get("ParentIndexNumber"),
        "episode_number": item.get("IndexNumber"),
        "poster_url": poster_url,
        "series_poster_url": series_poster_url,
        "backdrop_url": backdrop_url,
        "logo_url": logo_url,
    }


class JellyfinClient:
    """Async Jellyfin client with automatic token refresh and bounded image cache."""

    def __init__(self, cfg: dict[str, Any]) -> None:
        self.base_url = (cfg.get("url") or "").rstrip("/")
        self.username = cfg.get("username") or ""
        self.password = cfg.get("password") or ""
        self.device_id = cfg.get("device_id") or cfg.get("client_device_id") or "tv-hub-01"
        device_name = cfg.get("device_name") or "TV Hub"
        self._client_header = (
            f'MediaBrowser Client="TV Hub", Device="{quote(device_name, safe=" ")}", '
            f'DeviceId="{quote(self.device_id, safe=" ")}", Version="1.0.0"'
        )
        self.api_key = cfg.get("api_key") or ""
        self._user_id: str | None = cfg.get("user_id") if self.api_key else None
        self._token: str | None = self.api_key or None
        self._auth_lock = asyncio.Lock()
        self._http = httpx.AsyncClient(
            timeout=httpx.Timeout(20.0, connect=6.0),
            follow_redirects=True,
        )
        IMAGE_CACHE_DIR.mkdir(parents=True, exist_ok=True)

    async def close(self) -> None:
        await self._http.aclose()

    def _auth_header(self) -> str:
        if self._token:
            return f'{self._client_header}, Token="{self._token}"'
        return self._client_header

    async def ensure_auth(self, force: bool = False) -> tuple[str, str]:
        if not self.base_url:
            raise ConnectionError("Jellyfin is not configured")
        if self._user_id and self._token and (self.api_key or not force):
            return self._user_id, self._token
        async with self._auth_lock:
            if self._user_id and self._token and (self.api_key or not force):
                return self._user_id, self._token
            if self.api_key:
                resp = await self._http.get(f"{self.base_url}/Users", headers={"Authorization": self._auth_header()})
                resp.raise_for_status()
                self._user_id = next((
                    user["Id"] for user in resp.json()
                    if user.get("Id") and not (user.get("Policy") or {}).get("IsDisabled")
                    and (not self.username or (user.get("Name") or "").casefold() == self.username.casefold())
                ), None)
                if self._user_id is None:
                    raise RuntimeError("No matching Jellyfin user found for the API key")
                return self._user_id, self.api_key

            resp = await self._http.post(
                f"{self.base_url}/Users/AuthenticateByName",
                json={"Username": self.username, "Pw": self.password},
                headers={"Authorization": self._client_header, "Accept": "application/json"},
            )
            resp.raise_for_status()
            data = resp.json()
            self._user_id = data["User"]["Id"]
            self._token = data["AccessToken"]
            return self._user_id, self._token

    async def _request(self, method: str, path: str, **kwargs: Any) -> httpx.Response:
        await self.ensure_auth()
        headers = dict(kwargs.pop("headers", {}) or {})
        headers["Authorization"] = self._auth_header()
        resp = await self._http.request(method, f"{self.base_url}{path}", headers=headers, **kwargs)
        if resp.status_code == 401 and not self.api_key:
            await self.ensure_auth(force=True)
            headers["Authorization"] = self._auth_header()
            resp = await self._http.request(method, f"{self.base_url}{path}", headers=headers, **kwargs)
        resp.raise_for_status()
        return resp

    async def get_json(self, path: str, params: dict[str, Any] | None = None) -> Any:
        resp = await self._request("GET", path, params=params)
        return resp.json()

    async def post_json(self, path: str, body: dict[str, Any] | None = None, params: dict[str, Any] | None = None) -> Any:
        resp = await self._request("POST", path, json=body, params=params)
        if not resp.content:
            return {}
        return resp.json()

    async def get_home(self) -> dict[str, Any]:
        uid, _ = await self.ensure_auth()
        common_fields = "Overview,Genres,BackdropImageTags,ParentBackdropImageTags,CommunityRating,CriticRating,OfficialRating,ProductionYear,RunTimeTicks,UserData"

        resume_task = self.get_json(f"/Users/{uid}/Items/Resume", {
            "Limit": 16,
            "MediaTypes": "Video",
            "Fields": common_fields,
            "ImageTypeLimit": 1,
            "EnableImageTypes": "Primary,Backdrop,Thumb,Logo",
        })
        nextup_task = self.get_json("/Shows/NextUp", {
            "UserId": uid,
            "Limit": 16,
            "Fields": common_fields,
            "ImageTypeLimit": 1,
            "EnableImageTypes": "Primary,Backdrop,Thumb,Logo",
        })
        latest_movies_task = self.get_json(f"/Users/{uid}/Items", {
            "Recursive": "true",
            "IncludeItemTypes": "Movie",
            "SortBy": "DateCreated,SortName",
            "SortOrder": "Descending",
            "Limit": 20,
            "Fields": common_fields,
        })
        latest_series_task = self.get_json(f"/Users/{uid}/Items", {
            "Recursive": "true",
            "IncludeItemTypes": "Series",
            "SortBy": "DateCreated,SortName",
            "SortOrder": "Descending",
            "Limit": 20,
            "Fields": common_fields,
        })
        hero_task = self.get_json(f"/Users/{uid}/Items", {
            "Recursive": "true",
            "IncludeItemTypes": "Movie,Series",
            "SortBy": "Random",
            "Limit": 14,
            "Fields": common_fields,
            "HasOverview": "true",
        })

        resume_res, nextup_res, movies_res, series_res, hero_res = await asyncio.gather(
            resume_task, nextup_task, latest_movies_task, latest_series_task, hero_task
        )

        resume_items = [_format_item(i) for i in resume_res.get("Items", [])]
        nextup_items = [_format_item(i) for i in nextup_res.get("Items", [])]
        recent_movies = [_format_item(i) for i in movies_res.get("Items", [])]
        recent_series = [_format_item(i) for i in series_res.get("Items", [])]

        # Prefer items with real backdrops for Hero Billboard
        hero_candidates = [_format_item(i) for i in hero_res.get("Items", []) if i.get("BackdropImageTags")]
        if not hero_candidates:
            hero_candidates = recent_movies[:6] + recent_series[:4]
        # Prepend resume items that have backdrops so active content shines on Home
        seen_ids = set()
        hero: list[dict[str, Any]] = []
        for item in resume_items[:2] + hero_candidates:
            if item["id"] not in seen_ids and item.get("backdrop_url"):
                seen_ids.add(item["id"])
                hero.append(item)
            if len(hero) >= 8:
                break

        return {
            "hero": hero,
            "resume": resume_items,
            "next_up": nextup_items,
            "recent_movies": recent_movies,
            "recent_series": recent_series,
        }

    async def get_library(
        self,
        media_type: str = "All",
        filter_mode: str = "all",
        genre: str = "",
        query: str = "",
        limit: int = 60,
        start: int = 0,
    ) -> dict[str, Any]:
        uid, _ = await self.ensure_auth()
        common_fields = "Overview,Genres,BackdropImageTags,CommunityRating,OfficialRating,ProductionYear,RunTimeTicks,UserData"
        if filter_mode == "resume":
            res = await self.get_json(f"/Users/{uid}/Items/Resume", {
                "Limit": limit,
                "MediaTypes": "Video",
                "Fields": common_fields,
            })
            items = [_format_item(i) for i in res.get("Items", [])]
            return {"items": items, "total": res.get("TotalRecordCount", len(items))}

        params: dict[str, Any] = {
            "Recursive": "true",
            "Limit": limit,
            "StartIndex": start,
            "Fields": common_fields,
        }
        if media_type == "Movie":
            params["IncludeItemTypes"] = "Movie"
        elif media_type == "Series":
            params["IncludeItemTypes"] = "Series"
        else:
            params["IncludeItemTypes"] = "Movie,Series"

        if filter_mode == "top":
            params["SortBy"] = "CommunityRating,SortName"
            params["SortOrder"] = "Descending"
        elif filter_mode == "unwatched":
            params["IsPlayed"] = "false"
            params["SortBy"] = "DateCreated,SortName"
            params["SortOrder"] = "Descending"
        elif filter_mode == "alpha":
            params["SortBy"] = "SortName"
            params["SortOrder"] = "Ascending"
        else:
            params["SortBy"] = "DateCreated,SortName"
            params["SortOrder"] = "Descending"

        if genre:
            params["Genres"] = genre
        if query:
            params["SearchTerm"] = query
            params["SortBy"] = "SortName"
            params["SortOrder"] = "Ascending"

        res = await self.get_json(f"/Users/{uid}/Items", params)
        items = [_format_item(i) for i in res.get("Items", [])]
        return {"items": items, "total": res.get("TotalRecordCount", len(items))}

    async def get_genres(self) -> list[str]:
        uid, _ = await self.ensure_auth()
        res = await self.get_json("/Genres", {
            "UserId": uid,
            "Recursive": "true",
            "IncludeItemTypes": "Movie,Series",
        })
        return [g.get("Name") for g in res.get("Items", []) if g.get("Name")]

    async def get_item_detail(self, item_id: str) -> dict[str, Any]:
        uid, _ = await self.ensure_auth()
        item = await self.get_json(f"/Users/{uid}/Items/{item_id}")
        formatted = _format_item(item)
        formatted["tagline"] = (item.get("Taglines") or [""])[0] if item.get("Taglines") else ""
        formatted["studios"] = [s.get("Name") for s in (item.get("Studios") or []) if s.get("Name")]
        formatted["people"] = [
            {
                "id": p.get("Id"),
                "name": p.get("Name"),
                "role": p.get("Role") or p.get("Type"),
                "type": p.get("Type"),
            }
            for p in (item.get("People") or [])[:12]
        ]

        # Extract streams for playable items
        sources = item.get("MediaSources") or []
        audio_tracks: list[dict[str, Any]] = []
        subtitle_tracks: list[dict[str, Any]] = []
        if sources:
            src = sources[0]
            formatted["media_source_id"] = src.get("Id")
            formatted["container"] = src.get("Container", "")
            for st in src.get("MediaStreams") or []:
                if st.get("Type") == "Audio":
                    audio_tracks.append({
                        "index": st.get("Index"),
                        "language": st.get("Language") or "und",
                        "title": st.get("DisplayTitle") or st.get("Title") or st.get("Language") or f"Audio {st.get('Index')}",
                        "codec": st.get("Codec"),
                        "channels": st.get("Channels"),
                        "default": bool(st.get("IsDefault")),
                    })
                elif st.get("Type") == "Subtitle":
                    subtitle_tracks.append({
                        "index": st.get("Index"),
                        "language": st.get("Language") or "und",
                        "title": st.get("DisplayTitle") or st.get("Title") or st.get("Language") or f"Sous-titre {st.get('Index')}",
                        "codec": st.get("Codec"),
                        "is_text": st.get("Codec") not in ("pgssub", "dvdsub", "hdmv_pgs_subtitle", "dvbsub"),
                        "default": bool(st.get("IsDefault")),
                    })
        formatted["audio_tracks"] = audio_tracks
        formatted["subtitle_tracks"] = subtitle_tracks

        # Seasons and episodes if Series
        if formatted["type"] == "Series":
            seasons_res = await self.get_json(f"/Shows/{item_id}/Seasons", {"UserId": uid})
            eps_res = await self.get_json(f"/Shows/{item_id}/Episodes", {
                "UserId": uid,
                "Fields": "Overview,RunTimeTicks,UserData,MediaSources",
            })
            seasons = []
            ep_by_season: dict[str, list[dict[str, Any]]] = {}
            for ep in eps_res.get("Items", []):
                ep_fmt = _format_item(ep)
                sid = ep.get("SeasonId") or str(ep.get("ParentIndexNumber", 1))
                ep_by_season.setdefault(sid, []).append(ep_fmt)
            for s in seasons_res.get("Items", []):
                sid = s.get("Id")
                seasons.append({
                    "id": sid,
                    "name": s.get("Name"),
                    "index": s.get("IndexNumber", 1),
                    "episodes": ep_by_season.get(sid, []),
                })
            formatted["seasons"] = seasons
            # Determine best episode to play (first in-progress or first unwatched or first)
            all_eps = [_format_item(ep) for ep in eps_res.get("Items", [])]
            target_ep = next((e for e in all_eps if e["position_seconds"] > 10), None)
            if not target_ep:
                target_ep = next((e for e in all_eps if not e["played"]), None)
            if not target_ep and all_eps:
                target_ep = all_eps[0]
            formatted["recommended_episode"] = target_ep

        # Similar items
        try:
            sim_res = await self.get_json(f"/Items/{item_id}/Similar", {"UserId": uid, "Limit": 10, "Fields": "Overview,Genres,ProductionYear,CommunityRating"})
            formatted["similar"] = [_format_item(i) for i in sim_res.get("Items", [])]
        except Exception:
            formatted["similar"] = []

        return formatted

    async def get_playback_session(
        self,
        item_id: str,
        audio_index: int | None = None,
        subtitle_index: int | None = None,
    ) -> dict[str, Any]:
        uid, _ = await self.ensure_auth()
        item = await self.get_json(f"/Users/{uid}/Items/{item_id}")
        if item.get("Type") == "Series":
            detail = await self.get_item_detail(item_id)
            if detail.get("recommended_episode"):
                item_id = detail["recommended_episode"]["id"]
                item = await self.get_json(f"/Users/{uid}/Items/{item_id}")

        formatted = _format_item(item)
        sources = item.get("MediaSources") or []
        source = sources[0] if sources else {}
        wrapper = source.get("Container") == "strm"
        if wrapper:
            # STRM entries can advertise only video until Jellyfin probes the source.
            try:
                playback = await self.get_json(f"/Items/{item_id}/PlaybackInfo", {"UserId": uid})
            except httpx.HTTPError:
                playback = {}
            source = next((candidate for candidate in playback.get("MediaSources") or []
                           if any(stream.get("Type") == "Audio" for stream in candidate.get("MediaStreams") or [])), source)
        source_id = source.get("Id") or item_id
        play_session_id = hashlib.sha1(f"{item_id}-{time.time()}".encode()).hexdigest()[:16]

        # Extract streams
        audio_tracks: list[dict[str, Any]] = []
        subtitle_tracks: list[dict[str, Any]] = []
        video_codec = ""
        audio_codec = ""
        container = ""
        if source:
            container = (source.get("Container") or "").lower()
            for st in source.get("MediaStreams") or []:
                if st.get("Type") == "Video" and not video_codec:
                    video_codec = (st.get("Codec") or "").lower()
                elif st.get("Type") == "Audio":
                    if audio_index is None and st.get("IsDefault"):
                        audio_index = st.get("Index")
                    if audio_index == st.get("Index"):
                        audio_codec = (st.get("Codec") or "").lower()
                    audio_tracks.append({
                        "index": st.get("Index"),
                        "language": st.get("Language") or "und",
                        "title": st.get("DisplayTitle") or st.get("Title") or st.get("Language") or f"Audio {st.get('Index')}",
                        "codec": st.get("Codec"),
                        "channels": st.get("Channels"),
                        "default": bool(st.get("IsDefault")),
                    })
                elif st.get("Type") == "Subtitle":
                    codec = (st.get("Codec") or "").lower()
                    is_text = codec not in ("pgssub", "dvdsub", "hdmv_pgs_subtitle", "dvbsub")
                    if is_text:
                        subtitle_tracks.append({
                            "index": st.get("Index"),
                            "language": st.get("Language") or "und",
                            "title": st.get("DisplayTitle") or st.get("Title") or st.get("Language") or f"Sous-titre {st.get('Index')}",
                            "codec": st.get("Codec"),
                            "url": f"/api/jellyfin/subtitles/{item_id}/{source_id}/{st.get('Index')}.vtt",
                            "forced": bool(st.get("IsForced")),
                            "default": bool(st.get("IsDefault")),
                        })

        default_audio_idx = next(
            (t["index"] for t in audio_tracks if t.get("default")),
            audio_tracks[0]["index"] if audio_tracks else None,
        )
        if audio_index is None and audio_tracks:
            audio_index = default_audio_idx
            audio_codec = next(
                ((t.get("codec") or "").lower() for t in audio_tracks if t["index"] == audio_index),
                "",
            )

        # Prefer lossless Direct Play whenever container + codecs are browser-native and default audio is used;
        # otherwise use high-bitrate HLS with stream copy (remux) enabled before falling back to transcoding.
        is_default_audio = audio_index is None or audio_index == default_audio_idx
        direct_ok = (
            not wrapper
            and container in ("mp4", "m4v", "webm", "mkv", "matroska")
            and video_codec in ("h264", "avc1", "hevc", "h265", "vp9", "av1")
            and audio_codec in ("aac", "mp3", "opus", "flac", "vorbis")
            and (len(audio_tracks) <= 1 or is_default_audio)
        )

        copy_audio = audio_codec in ("aac", "mp3", "opus")
        hls_params = {
            "MediaSourceId": source_id,
            "DeviceId": self.device_id,
            "PlaySessionId": play_session_id,
            "VideoCodec": "h264,hevc",
            "AudioCodec": "aac,mp3,opus" if copy_audio else "aac",
            "AllowVideoStreamCopy": "true",
            "AllowAudioStreamCopy": "true" if copy_audio else "false",
            "MaxStreamingBitrate": "120000000",
            "MaxWidth": "3840",
            "MaxHeight": "2160",
            "TranscodingMaxAudioChannels": "2",
            "SegmentContainer": "mp4",
            "MinSegments": "2",
            "BreakOnNonKeyFrames": "True",
        }
        if audio_index is not None:
            hls_params["AudioStreamIndex"] = str(audio_index)

        hls_url = f"/api/jellyfin/hls/{item_id}/master.m3u8?{urlencode(hls_params)}"
        direct_url = f"/api/jellyfin/direct/{item_id}?MediaSourceId={source_id}" if direct_ok else hls_url

        # Find next episode if currently playing an Episode
        next_episode = None
        if formatted["type"] == "Episode" and formatted.get("series_id"):
            try:
                eps_res = await self.get_json(f"/Shows/{formatted['series_id']}/Episodes", {
                    "UserId": uid,
                    "Fields": "Overview,RunTimeTicks,UserData",
                })
                eps = [_format_item(e) for e in eps_res.get("Items", [])]
                for idx, ep in enumerate(eps):
                    if ep["id"] == item_id and idx + 1 < len(eps):
                        next_episode = eps[idx + 1]
                        break
            except Exception:
                pass

        # Extract trickplay info if available for timeline scrub previews
        trickplay_info = None
        tp_map = item.get("Trickplay") or {}
        if source_id in tp_map and isinstance(tp_map[source_id], dict) and tp_map[source_id]:
            best_w = sorted(tp_map[source_id].keys(), key=lambda x: int(x) if str(x).isdigit() else 0)[-1]
            meta = tp_map[source_id][best_w]
            trickplay_info = {
                "width": int(meta.get("Width") or best_w),
                "height": int(meta.get("Height") or 180),
                "tile_width": int(meta.get("TileWidth") or 10),
                "tile_height": int(meta.get("TileHeight") or 10),
                "interval_ms": int(meta.get("Interval") or 10000),
                "url_template": f"/api/jellyfin/trickplay/{item_id}/{best_w}/{{index}}.jpg",
            }

        return {
            "item": formatted,
            "media_source_id": source_id,
            "play_session_id": play_session_id,
            "mode": "direct" if direct_ok else "hls",
            "stream_url": direct_url if direct_ok else hls_url,
            "hls_url": hls_url,
            "audio_index": audio_index,
            "subtitle_index": subtitle_index,
            "audio_tracks": audio_tracks,
            "subtitle_tracks": subtitle_tracks,
            "trickplay": trickplay_info,
            "next_episode": next_episode,
        }

    async def proxy_hls(self, item_id: str, subpath: str, query_string: str) -> tuple[bytes, str]:
        await self.ensure_auth()
        target = f"{self.base_url}/Videos/{item_id}/{subpath}"
        if query_string:
            target = f"{target}?{query_string}"
        resp = await self._http.get(target, headers={"Authorization": self._auth_header()})
        if resp.status_code == 401 and not self.api_key:
            await self.ensure_auth(force=True)
            resp = await self._http.get(target, headers={"Authorization": self._auth_header()})
        resp.raise_for_status()
        content_type = resp.headers.get("content-type", "application/octet-stream")
        body = resp.content
        if subpath.endswith(".m3u8") or "mpegurl" in content_type.lower():
            text = body.decode("utf-8", errors="replace")
            # Strip any embedded Jellyfin api_key query param so tokens stay server-side
            text = re.sub(r"([?&])api_key=[^&\s\r\n]+", r"\1", text)
            text = text.replace("?&", "?").replace("&&", "&")
            text = text.replace(f"/Videos/{item_id}/", f"/api/jellyfin/hls/{item_id}/")
            body = text.encode("utf-8")
            content_type = "application/vnd.apple.mpegurl"
        return body, content_type

    async def stream_direct(self, item_id: str, media_source_id: str, range_header: str | None) -> httpx.Response:
        await self.ensure_auth()
        headers = {"Authorization": self._auth_header()}
        if range_header:
            headers["Range"] = range_header
        url = f"{self.base_url}/Videos/{item_id}/stream?Static=true&MediaSourceId={media_source_id}&DeviceId={self.device_id}"
        req = self._http.build_request("GET", url, headers=headers)
        resp = await self._http.send(req, stream=True)
        if resp.status_code == 401 and not self.api_key:
            await resp.aclose()
            await self.ensure_auth(force=True)
            headers["Authorization"] = self._auth_header()
            req = self._http.build_request("GET", url, headers=headers)
            resp = await self._http.send(req, stream=True)
        return resp

    async def get_subtitles_vtt(self, item_id: str, source_id: str, index: int) -> bytes:
        resp = await self._request("GET", f"/Videos/{item_id}/{source_id}/Subtitles/{index}/0/Stream.vtt")
        return resp.content

    async def report_progress(
        self,
        item_id: str,
        media_source_id: str,
        play_session_id: str,
        position_seconds: float,
        is_paused: bool,
        event: str = "progress",
    ) -> None:
        ticks = max(0, int(position_seconds * 10_000_000))
        payload = {
            "ItemId": item_id,
            "MediaSourceId": media_source_id,
            "PlaySessionId": play_session_id,
            "PositionTicks": ticks,
            "IsPaused": is_paused,
            "CanSeek": True,
            "PlayMethod": "Transcode",
        }
        if event == "start":
            await self.post_json("/Sessions/Playing", payload)
        elif event == "stop":
            await self.post_json("/Sessions/Playing/Stopped", payload)
        else:
            await self.post_json("/Sessions/Playing/Progress", payload)

    async def get_image(self, item_id: str, img_type: str = "Primary", width: int = 800, tag: str = "") -> tuple[bytes, str]:
        safe_type = re.sub(r"[^A-Za-z]", "", img_type) or "Primary"
        safe_tag = re.sub(r"[^A-Za-z0-9_-]", "", tag or "")
        cache_key = f"{item_id}_{safe_type}_{width}_{safe_tag}"
        cache_file = IMAGE_CACHE_DIR / f"{cache_key}.bin"
        meta_file = IMAGE_CACHE_DIR / f"{cache_key}.ct"
        if cache_file.exists() and meta_file.exists():
            return cache_file.read_bytes(), meta_file.read_text(encoding="utf-8").strip()

        params: dict[str, Any] = {"maxWidth": width, "quality": 88}
        if tag:
            params["tag"] = tag
        resp = await self._request("GET", f"/Items/{item_id}/Images/{safe_type}", params=params)
        ct = resp.headers.get("content-type", "image/jpeg")
        data = resp.content
        cache_file.write_bytes(data)
        meta_file.write_text(ct, encoding="utf-8")
        self._prune_image_cache_bg()
        return data, ct

    async def get_trickplay_tile(self, item_id: str, width: int, index: int) -> tuple[bytes, str]:
        resp = await self._request("GET", f"/Videos/{item_id}/Trickplay/{width}/{index}.jpg")
        return resp.content, resp.headers.get("content-type", "image/jpeg")

    async def get_unwatched_sample(self, limit: int = 35) -> list[dict[str, Any]]:
        uid, _ = await self.ensure_auth()
        res = await self.get_json(f"/Users/{uid}/Items", {
            "Recursive": "true",
            "IncludeItemTypes": "Movie,Series",
            "IsPlayed": "false",
            "SortBy": "Random",
            "Limit": limit,
            "Fields": "Overview,Genres,CommunityRating,ProductionYear,RunTimeTicks",
        })
        return [_format_item(i) for i in res.get("Items", [])]

    def _prune_image_cache_bg(self) -> None:
        try:
            files = sorted(IMAGE_CACHE_DIR.glob("*.bin"), key=lambda p: p.stat().st_mtime)
            total = sum(f.stat().st_size for f in files)
            while total > MAX_IMAGE_CACHE_BYTES and files:
                victim = files.pop(0)
                sz = victim.stat().st_size
                victim.unlink(missing_ok=True)
                victim.with_suffix(".ct").unlink(missing_ok=True)
                total -= sz
        except Exception:
            pass
