"""YouTube & Web Video search, stream resolution (yt-dlp), and SponsorBlock skip segments."""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import json
import os
import re
import time
from collections.abc import AsyncIterator
from contextlib import suppress
from secrets import token_hex
from typing import Any
from urllib.parse import parse_qs, urlencode, urlsplit

import httpx
from anyio import CancelScope

from .config import load_state, save_state
from .iptv_client import CHUNK_SIZE, is_playlist_url

VIDEO_ID = re.compile(r"[A-Za-z0-9_-]{11}")
DIRECT_PATH = re.compile(r"\.(mp4|m4v|webm|m3u8)$", re.IGNORECASE)
DEFAULT_SIGNING_SECRET = token_hex(32)
YOUTUBE_CATEGORIES_EN = {
    "trending": ("Trending", "trending videos this week"),
    "documentaries": ("Documentaries", "full documentary in English"),
    "tech": ("Tech", "technology and science news"),
    "music": ("Music", "new music releases"),
    "cinema": ("Cinema", "new movie trailers"),
    "gaming": ("Gaming", "video game news and gameplay"),
    "chill": ("Chill", "lofi chill relaxing music"),
}
YOUTUBE_CATEGORIES_FR = {
    "tendances": ("Tendances", "tendances YouTube France cette semaine"),
    "documentaires": ("Documentaires", "documentaire complet en français"),
    "tech": ("Tech", "actualité tech et sciences en français"),
    "musique": ("Musique", "nouveautés musique française"),
    "cinema": ("Cinéma", "nouveautés cinéma bande annonce VF"),
    "gaming": ("Gaming", "gaming jeux vidéo en français"),
    "chill": ("Chill", "lofi chill détente France"),
}
_FEED_CACHE: dict[str, tuple[float, list[dict[str, Any]]]] = {}
YOUTUBE_CATEGORIES = YOUTUBE_CATEGORIES_EN
_FEED_LOCKS: dict[str, asyncio.Lock] = {}
_LEGACY_CATEGORY_IDS = {"tendances": "trending", "documentaires": "documentaries", "musique": "music"}
_YOUTUBE_FORMAT = (
    "best[protocol^=m3u8][vcodec^=avc1][height<=1080]/"
    "bestvideo[protocol^=http][ext=mp4][vcodec^=avc1][height<=1080]+"
    "bestaudio[protocol^=http][ext=m4a]/"
    "best[ext=mp4][vcodec^=avc1][height<=1080]/best[ext=mp4][height<=1080]/best"
)


def _is_valid_url(url: str) -> bool:
    try:
        parts = urlsplit(url)
        return parts.scheme in ("https", "http") and bool(parts.hostname)
    except ValueError:
        return False


def extract_youtube_id(target: str) -> str:
    if VIDEO_ID.fullmatch(target):
        return target
    if not _is_valid_url(target):
        return ""
    parts = urlsplit(target)
    host = parts.hostname or ""
    if host in ("youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com",
                "youtube-nocookie.com", "www.youtube-nocookie.com"):
        if parts.path == "/watch":
            candidate = parse_qs(parts.query).get("v", [""])[0]
        else:
            match = re.fullmatch(r"/(?:shorts|live|embed)/([^/]+)/?", parts.path)
            candidate = match[1] if match else ""
    elif host in ("youtu.be", "www.youtu.be"):
        candidate = parts.path.strip("/")
    else:
        return ""
    return candidate if VIDEO_ID.fullmatch(candidate) else ""


def _is_youtube_media_url(url: str) -> bool:
    if not _is_valid_url(url):
        return False
    parts = urlsplit(url)
    host = parts.hostname or ""
    try:
        return (
            (host == "googlevideo.com" or host.endswith(".googlevideo.com"))
            and parts.username is None and parts.password is None
            and parts.port in (None, 443 if parts.scheme == "https" else 80)
            and not any(ord(char) <= 32 or ord(char) == 127 for char in url)
        )
    except ValueError:
        return False


def sign_youtube_url(signing_secret: str, *urls: str) -> str:
    message = json.dumps(urls, separators=(",", ":"), ensure_ascii=False)
    return hmac.new(signing_secret.encode(), message.encode(), hashlib.sha256).hexdigest()


def verify_youtube_sig(signing_secret: str, sig: str, *urls: str) -> bool:
    return (
        bool(signing_secret and urls)
        and bool(re.fullmatch(r"[a-f0-9]{64}", sig))
        and all(_is_youtube_media_url(url) for url in urls)
        and hmac.compare_digest(sign_youtube_url(signing_secret, *urls), sig)
    )


def make_youtube_proxy_url(signing_secret: str, url: str) -> str:
    if not _is_youtube_media_url(url):
        raise ValueError("Invalid YouTube video origin")
    query = urlencode({"url": url, "sig": sign_youtube_url(signing_secret, url)})
    return f"/api/youtube/proxy?{query}"


async def validate_youtube_media_request(request: httpx.Request) -> None:
    # HTTPX calls this hook for the initial request and every redirect.
    if not _is_youtube_media_url(str(request.url)):
        raise ValueError("Invalid YouTube video origin")


async def get_sponsorblock_segments(video_id: str) -> list[dict[str, Any]]:
    """Fetch SponsorBlock skip segments (sponsor, selfpromo, interaction, intro, outro)."""
    clean_id = re.sub(r"[^A-Za-z0-9_-]", "", video_id or "")
    if not clean_id:
        return []
    categories = json.dumps(["sponsor", "selfpromo", "interaction", "intro", "outro"])
    try:
        async with httpx.AsyncClient(timeout=3.5) as client:
            resp = await client.get(
                "https://sponsor.ajay.app/api/skipSegments",
                params={"videoID": clean_id, "categories": categories},
            )
            if resp.status_code != 200:
                return []
            raw = resp.json()
            if not isinstance(raw, list):
                return []
            segments: list[dict[str, Any]] = []
            for item in raw:
                seg = item.get("segment")
                if isinstance(seg, list) and len(seg) == 2:
                    start, end = float(seg[0]), float(seg[1])
                    if end > start:
                        segments.append({
                            "start": round(start, 2),
                            "end": round(end, 2),
                            "category": str(item.get("category") or "sponsor"),
                        })
            return sorted(segments, key=lambda s: s["start"])
    except Exception:
        return []


async def _run_yt_dlp(*args: str, timeout: float) -> dict[str, Any]:
    binary = "/usr/local/bin/yt-dlp" if os.access("/usr/local/bin/yt-dlp", os.X_OK) else "yt-dlp"
    options = [
        "--ignore-config", "--dump-single-json", "--no-warnings", "--skip-download",
    ]
    runtime = ["--js-runtimes", "node"]
    while True:
        proc = await asyncio.create_subprocess_exec(
            binary, *options, *runtime, *args,
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
        )
        try:
            stdout, stderr = await asyncio.wait_for(proc.communicate(), timeout)
        except TimeoutError as exc:
            raise RuntimeError("Video resolution timed out") from exc
        finally:
            if proc.returncode is None:
                with CancelScope(shield=True):
                    with suppress(ProcessLookupError):
                        proc.kill()
                    await proc.communicate()
        if proc.returncode == 0 and stdout:
            return json.loads(stdout)
        error = stderr.decode("utf-8", errors="replace")
        if runtime and "no such option: --js-runtimes" in error.lower():
            runtime = []
            continue
        raise RuntimeError(error.strip().splitlines()[-1] if error.strip() else "Could not resolve the video")


def _video_metadata(info: dict[str, Any], video_id: str, webpage_url: str) -> dict[str, Any]:
    thumbnails = info.get("thumbnails") or []
    thumbnail = info.get("thumbnail") or (thumbnails[-1].get("url") if thumbnails else "")
    if not thumbnail and VIDEO_ID.fullmatch(video_id):
        thumbnail = f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"
    return {
        "id": video_id,
        "title": info.get("title") or "Video",
        "channel": info.get("channel") or info.get("uploader") or "",
        "duration": int(info.get("duration") or 0),
        "thumbnail": thumbnail or "",
        "webpage_url": webpage_url,
    }


def _watch_url(video_id: str) -> str:
    return f"https://www.youtube.com/watch?v={video_id}"


async def search_youtube(query: str, limit: int = 12) -> list[dict[str, Any]]:
    clean = query.strip()
    if not clean:
        return []
    safe_limit = max(1, min(limit, 18))
    try:
        data = await _run_yt_dlp("--flat-playlist", f"ytsearch{safe_limit}:{clean}", timeout=16)
    except (OSError, RuntimeError, TimeoutError, ValueError):
        return []
    results = []
    for entry in data.get("entries") or []:
        if not entry:
            continue
        video_id = entry.get("id") or ""
        url = entry.get("url") or ""
        if VIDEO_ID.fullmatch(video_id) and not _is_valid_url(url):
            url = _watch_url(video_id)
        results.append(_video_metadata(entry, video_id, url))
    return results


def get_youtube_categories(language: str = "en", custom: Any = None) -> dict[str, tuple[str, str]]:
    defaults = YOUTUBE_CATEGORIES_FR if language == "fr" else YOUTUBE_CATEGORIES_EN
    categories = {}
    if isinstance(custom, dict):
        custom = [
            {"id": key, **value} if isinstance(value, dict) else {"id": key, "label": value}
            for key, value in custom.items()
        ]
    if isinstance(custom, list):
        for entry in custom:
            if not isinstance(entry, dict):
                continue
            label = entry.get("label") or entry.get("name")
            category = entry.get("id") or (
                re.sub(r"[^a-z0-9]+", "-", label.lower()).strip("-") if isinstance(label, str) else ""
            )
            if not isinstance(category, str) or not re.fullmatch(r"[a-z0-9_-]+", category):
                continue
            default_label, default_query = defaults.get(category, (category, category))
            label = label if isinstance(label, str) and label.strip() else default_label
            query = entry.get("query") or entry.get("search_query")
            if not isinstance(query, str) or not query.strip():
                query = default_query if category in defaults else label
            categories[category] = (label, query)
    return categories or defaults


def resolve_youtube_category(category: str, categories: dict[str, tuple[str, str]]) -> str:
    category = category.strip().lower()
    if not category:
        return next(iter(categories))
    if category in categories:
        return category
    for legacy, english in _LEGACY_CATEGORY_IDS.items():
        alternate = english if category == legacy else legacy if category == english else ""
        if alternate in categories:
            return alternate
    raise ValueError("Unknown YouTube category")


async def get_youtube_feed(
    category: str = "", limit: int = 16, categories: dict[str, tuple[str, str]] | None = None,
) -> list[dict[str, Any]]:
    categories = categories or YOUTUBE_CATEGORIES_EN
    query = categories[resolve_youtube_category(category, categories)][1]
    async with _FEED_LOCKS.setdefault(query, asyncio.Lock()):
        cached = _FEED_CACHE.get(query)
        if cached and time.monotonic() < cached[0]:
            return cached[1][:limit]
        items = await search_youtube(query, 18)
        if items:
            _FEED_CACHE[query] = (time.monotonic() + 900, items)
        elif cached:
            items = cached[1]
        return items[:limit]


def get_youtube_history() -> list[dict[str, Any]]:
    history = load_state().get("youtube_history")
    if not isinstance(history, list):
        return []
    return [item for item in history if isinstance(item, dict) and item.get("id")][:20]


def _remember_youtube_video(metadata: dict[str, Any]) -> None:
    history = [item for item in get_youtube_history() if item["id"] != metadata["id"]]
    save_state({"youtube_history": [metadata, *history[:19]]})


async def resolve_video_url(target: str, signing_secret: str = DEFAULT_SIGNING_SECRET) -> dict[str, Any]:
    clean = target.strip()
    video_id = extract_youtube_id(clean)
    if video_id:
        clean = _watch_url(video_id)
    elif not _is_valid_url(clean):
        raise ValueError("HTTP or HTTPS is required" if clean else "Empty URL")

    info: dict[str, Any] = {}
    if not video_id and DIRECT_PATH.search(urlsplit(clean).path):
        info = {
            "url": clean,
            "title": urlsplit(clean).path.rsplit("/", 1)[-1],
            "channel": "Direct stream",
        }
    else:
        selector = _YOUTUBE_FORMAT if video_id else "best[ext=mp4][height<=1080]/best[height<=1080]/best"
        try:
            info = await _run_yt_dlp("--no-playlist", "-f", selector, "--", clean, timeout=18)
        except (OSError, RuntimeError, TimeoutError, ValueError):
            if not video_id:
                raise

    metadata = _video_metadata(info, video_id or info.get("id") or "", clean if video_id else info.get("webpage_url") or clean)
    stream_url = info.get("url") or ""
    selected = info
    if not stream_url and not info.get("requested_formats"):
        for fmt in reversed(info.get("formats") or []):
            if fmt.get("url") and fmt.get("vcodec") not in (None, "none") and fmt.get("acodec") not in (None, "none"):
                selected = fmt
                stream_url = fmt["url"]
                break

    proxy_url = mux_video_url = mux_audio_url = ""
    if video_id:
        hls_fmt = next(
            (
                fmt for fmt in (info.get("formats") or [])
                if (fmt.get("protocol") or "").startswith("m3u8")
                and _is_youtube_media_url(fmt.get("manifest_url") or "")
            ),
            None,
        )
        if hls_fmt is not None:
            selected = hls_fmt
            stream_url = hls_fmt["manifest_url"]
        if _is_youtube_media_url(stream_url):
            proxy_url = make_youtube_proxy_url(signing_secret, stream_url)
        else:
            stream_url = ""
            formats = info.get("requested_formats") or []
            for fmt in formats:
                format_url = fmt.get("url") or ""
                if not _is_youtube_media_url(format_url) or not (fmt.get("protocol") or "").startswith("http"):
                    continue
                if fmt.get("vcodec") not in (None, "none") and fmt.get("acodec") == "none":
                    mux_video_url = format_url
                if fmt.get("vcodec") == "none" and fmt.get("acodec") not in (None, "none"):
                    mux_audio_url = format_url
            if mux_video_url and mux_audio_url:
                query = urlencode({
                    "v": mux_video_url, "a": mux_audio_url,
                    "sig": sign_youtube_url(signing_secret, mux_video_url, mux_audio_url),
                })
                proxy_url = stream_url = f"/api/youtube/mux?{query}"
            else:
                mux_video_url = mux_audio_url = ""
        _remember_youtube_video(metadata)
    elif not stream_url:
        raise RuntimeError("No compatible video stream found")

    embed_url = ""
    if video_id:
        embed_url = (
            f"https://www.youtube-nocookie.com/embed/{video_id}"
            "?autoplay=1&rel=0&modestbranding=1&iv_load_policy=3&enablejsapi=1"
        )
    return {
        **metadata,
        "stream_url": stream_url,
        "proxy_url": proxy_url,
        "mux_video_url": mux_video_url,
        "mux_audio_url": mux_audio_url,
        "embed_url": embed_url,
        "is_hls": bool(stream_url and not mux_video_url and (
            is_playlist_url(stream_url) or (selected.get("protocol") or "").startswith("m3u8")
        )),
        "needs_embed": bool(video_id and not stream_url),
        "sponsorblock": await get_sponsorblock_segments(video_id) if video_id else [],
    }


async def stream_ffmpeg_mux(video_url: str, audio_url: str) -> AsyncIterator[bytes]:
    # Reconnect and restrict protocols for each HTTP input.
    def http_input(url: str) -> list[str]:
        tls = ["-tls_verify", "1"] if urlsplit(url).scheme == "https" else []
        return [
            "-protocol_whitelist", "http,https,tcp,tls", "-rw_timeout", "12000000",
            "-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_delay_max", "3",
            *tls, "-f", "mov", "-i", url,
        ]

    with CancelScope(shield=True):
        proc = await asyncio.create_subprocess_exec(
            "ffmpeg", "-nostdin", "-loglevel", "error",
            *http_input(video_url), *http_input(audio_url),
            "-map", "0:v:0", "-map", "1:a:0", "-c", "copy", "-f", "mp4",
            "-movflags", "frag_keyframe+empty_moov+default_base_moof", "pipe:1",
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL,
        )
    try:
        while chunk := await proc.stdout.read(CHUNK_SIZE):
            yield chunk
        if await proc.wait():
            raise RuntimeError("Video remuxing failed")
    finally:
        if proc.returncode is None:
            with CancelScope(shield=True):
                with suppress(ProcessLookupError):
                    proc.kill()
                # Drain the pipe so the subprocess transport can finish after a disconnect.
                await proc.communicate()
