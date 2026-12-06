"""Live French TV (IPTV) catalog and CORS-free HLS stream proxy."""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import ipaddress
import re
import time
from collections.abc import AsyncIterator, Callable
from contextlib import AsyncExitStack
from secrets import token_hex
from typing import Any
from urllib.parse import quote, urljoin, urlparse

import httpx

CURATED_CHANNELS: list[dict[str, Any]] = [
    {"id": "tf1", "name": "TF1", "short": "TF1", "category": "Généraliste", "quality": "1080p", "accent": "#2563eb", "urls": ["https://r.eu.cdn-redge.media/livehls/oeu/mt/live/tf1/live.livx/playlist.m3u8"]},
    {"id": "france2", "name": "France 2", "short": "F2", "category": "Généraliste", "quality": "1080p", "accent": "#e11d48", "urls": ["https://r.eu.cdn-redge.media/livehls/oeu/mt/live/france_2/live.livx/playlist.m3u8"]},
    {"id": "france3", "name": "France 3", "short": "F3", "category": "Généraliste", "quality": "1080p", "accent": "#0284c7", "urls": ["https://r.eu.cdn-redge.media/livehls/oeu/mt/live/france_3/live.livx/playlist.m3u8"]},
    {"id": "france4", "name": "France 4", "short": "F4", "category": "Culture & Jeunesse", "quality": "1080p", "accent": "#9333ea", "urls": ["https://r.eu.cdn-redge.media/livehls/oeu/mt/live/france_4/live.livx/playlist.m3u8"]},
    {"id": "france5", "name": "France 5", "short": "F5", "category": "Découverte", "quality": "1080p", "accent": "#16a34a", "urls": ["https://r.eu.cdn-redge.media/livehls/oeu/mt/live/france_5/live.livx/playlist.m3u8"]},
    {"id": "m6", "name": "M6", "short": "M6", "category": "Généraliste", "quality": "1080p", "accent": "#ef4444", "urls": ["https://n-5-2.eu.cdn-redge.media/livehls/oeu/mt/live/m6_fr/live.livx/playlist.m3u8"]},
    {"id": "arte", "name": "Arte", "short": "ARTE", "category": "Culture", "quality": "1080p", "accent": "#f97316", "urls": ["https://r.eu.cdn-redge.media/livehls/oeu/mt/live/arte_fr/live.livx/playlist.m3u8"]},
    {"id": "w9", "name": "W9", "short": "W9", "category": "Divertissement", "quality": "1080p", "accent": "#db2777", "urls": ["https://r.eu.cdn-redge.media/livehls/oeu/mt/live/w9_fr/live.livx/playlist.m3u8"]},
    {"id": "tmc", "name": "TMC", "short": "TMC", "category": "Divertissement", "quality": "1080p", "accent": "#7c3aed", "urls": ["https://r.eu.cdn-redge.media/livehls/oeu/mt/live/tmc_fr/live.livx/playlist.m3u8"]},
    {"id": "tf1series", "name": "TF1 Séries Films", "short": "TF1S", "category": "Cinéma & Séries", "quality": "1080p", "accent": "#4f46e5", "urls": ["https://r.eu.cdn-redge.media/livehls/oeu/mt/live/tf1_series_films/live.livx/playlist.m3u8"]},
    {"id": "franceinfo", "name": "Franceinfo", "short": "FINFO", "category": "Info", "quality": "720p", "accent": "#eab308", "urls": ["https://r.eu.cdn-redge.media/livehls/oeu/mt/live/france_info/live.livx/playlist.m3u8"]},
    {"id": "france24", "name": "France 24", "short": "F24", "category": "Info", "quality": "1080p", "accent": "#0284c7", "urls": ["https://live.france24.com/hls/live/2037179-b/F24_FR_HI_HLS/master_5000.m3u8", "https://live.france24.com/hls/live/2037179/F24_FR_HI_HLS/master_5000.m3u8"]},
    {"id": "euronews", "name": "Euronews FR", "short": "EURO", "category": "Info", "quality": "720p", "accent": "#0ea5e9", "urls": ["https://cdn-euronews.akamaized.net/live/eds/euronews-fr/25026/index.m3u8"]},
    {"id": "bfmtv", "name": "BFM TV", "short": "BFM", "category": "Info", "quality": "1080p", "accent": "#1d4ed8", "urls": ["https://live-cdn-stream-euw1.bfmtv.bct.nextradiotv.com/master.m3u8"]},
    {"id": "lequipe", "name": "L'Équipe", "short": "LEQ", "category": "Sport", "quality": "1080p", "accent": "#dc2626", "urls": ["https://r.eu.cdn-redge.media/livehls/oeu/mt/live/l_equipe/live.livx/playlist.m3u8"]},
    {"id": "rmcdecouverte", "name": "RMC Découverte", "short": "RMCD", "category": "Documentaires", "quality": "1080p", "accent": "#0d9488", "urls": ["https://d16zzycxcd0m0r.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-hixvx5kymecr9/RMC_Decouverte_FR.m3u8"]},
    {"id": "rmcstory", "name": "RMC Story", "short": "RMCS", "category": "Découverte", "quality": "1080p", "accent": "#7c3aed", "urls": ["https://d15aro46bnpfm8.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-fqkqiax1078up/RMC_Story_FR.m3u8"]},
    {"id": "lcp", "name": "LCP", "short": "LCP", "category": "Débats", "quality": "720p", "accent": "#4f46e5", "urls": ["https://n-5-2.eu.cdn-redge.media/livehls/oeu/mt/live/lcp/live.livx/playlist.m3u8"]},
    {"id": "m6music", "name": "M6 Music", "short": "M6M", "category": "Musique", "quality": "1080p", "accent": "#ec4899", "urls": ["https://r.eu.cdn-redge.media/livehls/oeu/mt/live/m6_music_hits/live.livx/playlist.m3u8"]},
    {"id": "tv5monde", "name": "TV5Monde", "short": "TV5", "category": "Francophonie", "quality": "720p", "accent": "#2563eb", "urls": ["https://n-5-2.eu.cdn-redge.media/livehls/oeu/mt/live/tv5_monde_fbs/live.livx/playlist.m3u8"]},
]


class IPTVClient:
    """Provides curated live channels and an HMAC-signed HLS proxy to prevent CORS & SSRF."""

    def __init__(self, signing_secret: str) -> None:
        self._secret = (signing_secret or token_hex(32)).encode("utf-8")
        self._health_lock = asyncio.Lock()
        self._health_cache: dict[str, Any] | None = None
        self._health_expires = 0.0
        self._by_id = {c["id"]: c for c in CURATED_CHANNELS}
        self._http = httpx.AsyncClient(
            timeout=httpx.Timeout(12.0, connect=5.0),
            follow_redirects=True,
            headers={"User-Agent": "Mozilla/5.0"},
            event_hooks={"request": [validate_iptv_request]},
        )

    async def close(self) -> None:
        await self._http.aclose()

    def list_channels(self) -> list[dict[str, Any]]:
        return [
            {
                "id": c["id"],
                "name": c["name"],
                "short": c["short"],
                "category": c["category"],
                "quality": c["quality"],
                "accent": c["accent"],
                "stream_url": f"/api/iptv/channel/{c['id']}.m3u8",
            }
            for c in CURATED_CHANNELS
        ]

    def get_channel(self, channel_id: str) -> dict[str, Any] | None:
        return self._by_id.get(channel_id)

    def _sign(self, url: str) -> str:
        return hmac.new(self._secret, url.encode("utf-8"), hashlib.sha256).hexdigest()[:24]

    def verify_signed(self, url: str, sig: str) -> bool:
        return (
            is_safe_iptv_url(url)
            and bool(re.fullmatch(r"[a-f0-9]{24}", sig))
            and hmac.compare_digest(self._sign(url), sig)
        )

    def make_proxy_url(self, target_url: str) -> str:
        sig = self._sign(target_url)
        return f"/api/iptv/proxy?url={quote(target_url, safe='')}&sig={sig}"

    async def fetch_playlist_rewritten(self, target_url: str) -> tuple[bytes, str]:
        for attempt in range(2):
            try:
                async with self._http.stream("GET", target_url) as upstream:
                    upstream.raise_for_status()
                    body = await read_playlist(upstream.aiter_bytes(chunk_size=CHUNK_SIZE))
                    return rewrite_playlist(body, str(upstream.url), self.make_proxy_url), PLAYLIST_TYPE
            except httpx.HTTPStatusError as exc:
                if attempt or exc.response.status_code not in (408, 429, 500, 502, 503, 504):
                    raise
            except httpx.TransportError:
                if attempt:
                    raise
            await asyncio.sleep(0.15)
        raise RuntimeError("Playlist indisponible")

    async def get_channel_playlist(self, channel_id: str) -> tuple[bytes, str]:
        urls = self._by_id[channel_id]["urls"]
        for index, url in enumerate(urls):
            try:
                async with asyncio.timeout(4 if len(urls) > 1 else 12):
                    return await self.fetch_playlist_rewritten(url)
            except (httpx.HTTPError, TimeoutError, ValueError):
                if index == len(urls) - 1:
                    raise
        raise RuntimeError("Aucune source pour cette chaîne")

    async def stream_proxy_response(
        self, target_url: str, range_header: str | None = None,
    ) -> tuple[str, dict[str, str], ProxyBody]:
        return await open_proxy_stream(self._http, target_url, self.make_proxy_url, range_header)

    async def _probe(self, channel: dict[str, Any]) -> dict[str, Any]:
        start = time.monotonic()
        online = False
        urls = channel["urls"]
        for url in urls:
            try:
                async with asyncio.timeout(4 / len(urls)):
                    async with self._http.stream("GET", url) as response:
                        response.raise_for_status()
                        first = await anext(response.aiter_bytes(chunk_size=256), b"")
                        online = has_playlist_magic(first)
            except (httpx.HTTPError, TimeoutError):
                continue
            if online:
                break
        return {"id": channel["id"], "online": online, "latency_ms": round((time.monotonic() - start) * 1000)}

    async def check_health(self, force: bool = False) -> dict[str, Any]:
        async with self._health_lock:
            if force or self._health_cache is None or time.monotonic() >= self._health_expires:
                channels = await asyncio.gather(*(self._probe(channel) for channel in CURATED_CHANNELS))
                self._health_cache = {"channels": channels}
                self._health_expires = time.monotonic() + 300
            return self._health_cache


CHUNK_SIZE = 64 * 1024
PLAYLIST_TYPE = "application/vnd.apple.mpegurl"
URI_ATTRIBUTE = re.compile(r'(\bURI=")([^"]+)(")')
_BLOCKED_HOST_SUFFIXES = (".local", ".internal", ".lan", ".home.arpa", ".localhost", ".timoz.fr")
_CGNAT_NET = ipaddress.ip_network("100.64.0.0/10")


def is_safe_iptv_url(url: str) -> bool:
    """Validate an IPTV origin/segment URL to prevent SSRF via playlists or redirects."""
    if not url or any(ord(ch) <= 32 or ord(ch) == 127 for ch in url):
        return False
    try:
        parsed = urlparse(url)
        port = parsed.port
    except ValueError:
        return False
    if parsed.scheme not in ("http", "https") or parsed.username is not None or parsed.password is not None:
        return False
    if port not in (None, 80, 443):
        return False
    host = (parsed.hostname or "").rstrip(".").lower()
    if not host or "." not in host or any(host.endswith(suffix) for suffix in _BLOCKED_HOST_SUFFIXES):
        return False
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        return True
    if getattr(ip, "ipv4_mapped", None) is not None:
        ip = ip.ipv4_mapped
    return not (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
        or (ip.version == 4 and ip in _CGNAT_NET)
    )


async def validate_iptv_request(request: httpx.Request) -> None:
    """Enforce SSRF guard on initial requests and every HTTP redirect."""
    if not is_safe_iptv_url(str(request.url)):
        raise ValueError("Origine IPTV invalide")


def is_playlist_url(url: str, content_type: str = "") -> bool:
    return urlparse(url).path.lower().endswith(".m3u8") or "mpegurl" in content_type.lower()


def has_playlist_magic(body: bytes) -> bool:
    return body.removeprefix(b"\xef\xbb\xbf").lstrip().startswith(b"#EXTM3U")


async def read_playlist(chunks: AsyncIterator[bytes], first: bytes = b"") -> bytes:
    body = bytearray(first)
    async for chunk in chunks:
        if len(body) + len(chunk) > 16 * 1024 * 1024:
            raise ValueError("Playlist trop volumineuse")
        body.extend(chunk)
    return bytes(body)


def rewrite_playlist(body: bytes, final_url: str, proxy_url: Callable[[str], str]) -> bytes:
    if not has_playlist_magic(body):
        raise ValueError("Playlist HLS invalide")

    def rewrite_uri(uri: str) -> str:
        absolute = urljoin(final_url, uri)
        if urlparse(absolute).scheme not in ("http", "https"):
            return uri
        if not is_safe_iptv_url(absolute):
            raise ValueError("URI IPTV invalide")
        return proxy_url(absolute)

    lines = []
    for line in body.decode("utf-8-sig").splitlines():
        stripped = line.strip()
        if stripped.startswith("#EXT"):
            line = URI_ATTRIBUTE.sub(lambda m: m[1] + rewrite_uri(m[2]) + m[3], line)
        elif stripped and not stripped.startswith("#"):
            line = rewrite_uri(stripped)
        lines.append(line)
    return ("\n".join(lines) + "\n").encode()


class ProxyBody(AsyncIterator[bytes]):
    """An HTTP response body whose connection can be closed before iteration starts."""

    def __init__(self, status_code: int, chunks: AsyncIterator[bytes], resources: AsyncExitStack):
        self.status_code = status_code
        self._chunks = chunks
        self._resources = resources

    async def __anext__(self) -> bytes:
        return await anext(self._chunks)

    async def aclose(self) -> None:
        await self._resources.aclose()


async def open_proxy_stream(
    http: httpx.AsyncClient,
    url: str,
    proxy_url: Callable[[str], str],
    range_header: str | None = None,
) -> tuple[str, dict[str, str], ProxyBody]:
    request_headers = {"Accept-Encoding": "identity"}
    if range_header:
        request_headers["Range"] = range_header
    async with AsyncExitStack() as resources:
        upstream = await resources.enter_async_context(http.stream("GET", url, headers=request_headers))
        if upstream.status_code != 416:
            upstream.raise_for_status()
        final_url = str(upstream.url)
        content_type = upstream.headers.get("content-type", "application/octet-stream")
        chunks = upstream.aiter_bytes(chunk_size=CHUNK_SIZE)
        first = await anext(chunks, b"")
        is_playlist = upstream.status_code == 200 and (
            is_playlist_url(url, content_type) or is_playlist_url(final_url) or has_playlist_magic(first)
        )
        if is_playlist:
            first = rewrite_playlist(await read_playlist(chunks, first), final_url, proxy_url)
            return PLAYLIST_TYPE, {"Cache-Control": "no-store"}, ProxyBody(200, _prepend(first), AsyncExitStack())

        headers = {
            name: upstream.headers[name]
            for name in ("content-range", "accept-ranges")
            if name in upstream.headers
        }
        if upstream.headers.get("content-encoding", "identity") == "identity" and "content-length" in upstream.headers:
            headers["content-length"] = upstream.headers["content-length"]
        headers["Cache-Control"] = "no-store"
        return content_type, headers, ProxyBody(upstream.status_code, _prepend(first, chunks), resources.pop_all())


async def _prepend(first: bytes, chunks: AsyncIterator[bytes] | None = None) -> AsyncIterator[bytes]:
    if first:
        yield first
    if chunks is not None:
        async for chunk in chunks:
            yield chunk
