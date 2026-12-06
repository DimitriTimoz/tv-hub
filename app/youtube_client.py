"""YouTube & Web Video search, stream resolution (yt-dlp), and SponsorBlock skip segments."""

from __future__ import annotations

import asyncio
import json
import re
from typing import Any

import httpx

SAFE_DIRECT_EXT = re.compile(r"\.(mp4|m4v|webm|m3u8)(\?.*)?$", re.IGNORECASE)


def _is_valid_url(url: str) -> bool:
    return url.startswith("https://") or url.startswith("http://")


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


async def search_youtube(query: str, limit: int = 12) -> list[dict[str, Any]]:
    """Search YouTube without API keys using yt-dlp flat playlist extraction."""
    clean_q = query.strip()
    if not clean_q:
        return []
    safe_limit = max(1, min(limit, 18))
    proc = await asyncio.create_subprocess_exec(
        "yt-dlp",
        "--dump-single-json",
        "--flat-playlist",
        "--no-warnings",
        "--skip-download",
        f"ytsearch{safe_limit}:{clean_q}",
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    try:
        stdout, _ = await asyncio.wait_for(proc.communicate(), timeout=16.0)
    except asyncio.TimeoutError:
        proc.kill()
        return []
    if proc.returncode != 0 or not stdout:
        return []
    try:
        data = json.loads(stdout.decode("utf-8", errors="replace"))
    except Exception:
        return []

    results = []
    for e in data.get("entries") or []:
        vid = e.get("id") or ""
        url = e.get("url") or (f"https://www.youtube.com/watch?v={vid}" if vid else "")
        thumbs = e.get("thumbnails") or []
        thumb = thumbs[-1].get("url") if thumbs else (f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg" if vid else "")
        results.append({
            "id": vid,
            "title": e.get("title") or "Vidéo",
            "channel": e.get("channel") or e.get("uploader") or "",
            "duration": int(e.get("duration") or 0),
            "thumbnail": thumb,
            "webpage_url": url,
        })
    return results


async def resolve_video_url(target: str) -> dict[str, Any]:
    """Resolve a YouTube/video URL into a playable 1080p stream + SponsorBlock segments."""
    clean = target.strip()
    if not clean:
        raise ValueError("URL vide")
    if re.fullmatch(r"[A-Za-z0-9_-]{11}", clean):
        clean = f"https://www.youtube.com/watch?v={clean}"
    if not _is_valid_url(clean):
        raise ValueError("Protocole HTTP/HTTPS requis")

    if SAFE_DIRECT_EXT.search(clean) and "youtube.com" not in clean and "youtu.be" not in clean:
        return {
            "id": "",
            "title": clean.rsplit("/", 1)[-1].split("?")[0] or "Flux direct",
            "channel": "Flux direct",
            "duration": 0,
            "stream_url": clean,
            "thumbnail": "",
            "webpage_url": clean,
            "is_hls": clean.lower().split("?")[0].endswith(".m3u8"),
            "sponsorblock": [],
        }

    proc = await asyncio.create_subprocess_exec(
        "yt-dlp",
        "--dump-single-json",
        "--no-playlist",
        "--no-warnings",
        "-f",
        "best[ext=mp4][vcodec^=avc1][height<=1080]/best[ext=mp4][height<=1080]/best[height<=1080]/best",
        clean,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    try:
        stdout, stderr = await asyncio.wait_for(proc.communicate(), timeout=18.0)
    except asyncio.TimeoutError as exc:
        proc.kill()
        raise RuntimeError("Délai dépassé lors de la résolution vidéo") from exc

    if proc.returncode != 0 or not stdout:
        err_txt = (stderr or b"").decode("utf-8", errors="replace").strip().splitlines()[-1:]
        raise RuntimeError(err_txt[0] if err_txt else "Impossible de résoudre la vidéo")

    info = json.loads(stdout.decode("utf-8", errors="replace"))
    stream_url = info.get("url") or ""
    if not stream_url:
        for fmt in reversed(info.get("formats") or []):
            if fmt.get("url") and fmt.get("vcodec") != "none" and fmt.get("acodec") != "none":
                stream_url = fmt["url"]
                break
    if not stream_url:
        raise RuntimeError("Aucun flux vidéo compatible trouvé")

    vid = info.get("id") or ""
    sb = await get_sponsorblock_segments(vid) if vid and "youtube" in (info.get("extractor_key") or "").lower() else []

    return {
        "id": vid,
        "title": info.get("title") or "Vidéo Web",
        "channel": info.get("channel") or info.get("uploader") or "",
        "duration": int(info.get("duration") or 0),
        "stream_url": stream_url,
        "thumbnail": info.get("thumbnail") or "",
        "webpage_url": info.get("webpage_url") or clean,
        "is_hls": ".m3u8" in stream_url.lower(),
        "sponsorblock": sb,
    }
